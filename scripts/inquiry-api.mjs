import { open, readFile, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { prepareArchive, saveArchive, privateInquiryDirectory, selectedProductCode, uploadLimit } from './inquiry-archive.mjs';
import { prepareInquiry } from '../src/assets/inquiry-payload.js';

import { publicOrigin } from '../src/identity.mjs';

const defaultInquiryEndpoint = 'https://q.scyllatech.cn/quant/machiapi/saveInquiry';
const defaultUploadEndpoint = 'https://q.scyllatech.cn/quant/machiapi/upload';
const publicHost = new URL(publicOrigin).host;
const javaSuccess = '保存留言信息成功';
const acceptedCodes = new Set([0, 200, '0', '200', 'success', 'SUCCESS']);
const acceptedStatuses = new Set([...acceptedCodes, 'ok']);
const requestLimit = 12000;
const tooLarge = Symbol('tooLarge');
const retryableUploadErrors = new Set(['upload_failed', 'upload_auth', 'upload_unconfigured']);

function acknowledged(body) {
  const text = body.trim();
  if (!text) return true;

  let result;
  try {
    result = JSON.parse(text);
  } catch {
    return text === javaSuccess || /^(ok|success)$/i.test(text);
  }

  if (result === true || result === javaSuccess || result === 'success' || result === 'OK') return true;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
  if ([false, 'false'].includes(result.success) || [false, 'false'].includes(result.result) || result.error) return false;
  if (Object.hasOwn(result, 'code') && !acceptedCodes.has(result.code)) return false;
  if (Object.hasOwn(result, 'status') && !acceptedStatuses.has(result.status)) return false;
  return result.success === true || result.result === true || Object.hasOwn(result, 'code') || Object.hasOwn(result, 'status');
}

function json(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(JSON.stringify(body));
}

function validateEndpoint(endpoint) {
  const url = new URL(endpoint);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('The Java endpoint must be an HTTP(S) URL without embedded credentials.');
  }
}

async function readOptional(path) {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return '';
  }
}

function uploadReference(body, endpoint) {
  const text = body.trim();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    result = text;
  }

  const candidates = [];
  for (const entry of [result, result?.data, result?.result]) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      if (entry.error || [false, 'false'].includes(entry.success) || [false, 'false'].includes(entry.result) ||
          (Object.hasOwn(entry, 'code') && !acceptedCodes.has(entry.code)) ||
          (Object.hasOwn(entry, 'status') && !acceptedStatuses.has(entry.status))) return '';
      candidates.push(entry.file, entry.path, entry.url, entry.fileUrl, entry.downloadUrl);
    } else {
      candidates.push(entry);
    }
  }

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const reference = candidate.trim();
    if (/[<>\\\p{Cc}]/u.test(reference)) continue;
    const absoluteUrl = /^https?:\/\/[^/\s?#]/i.test(reference);
    const path = reference.split(/[?#]/, 1)[0];
    const relativePath = /^(?:\/[^/]|[^\s/:]+\/[^/])/.test(path);
    const fileName = /^[^\s/:]+\.(?:jpe?g|png|webp|xlsx?|csv)$/i.test(path);
    if ((!absoluteUrl && !relativePath && !fileName) || !URL.canParse(reference, endpoint)) continue;
    const url = new URL(reference, endpoint);
    if (!url.username && !url.password) return reference;
  }
  return '';
}

async function readBody(request, limit = requestLimit) {
  if (Number(request.headers['content-length']) > limit) return tooLarge;

  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) return tooLarge;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createInquiryHandler({ production = false, env = process.env } = {}) {
  const base = env.API_BASE_URL?.trim() || env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const configuredEndpoint = env.INQUIRY_API_URL?.trim() || (base && base.replace(/\/+$/, '') + '/machiapi/saveInquiry');
  const configuredUpload = env.INQUIRY_UPLOAD_API_URL?.trim() ||
    (configuredEndpoint && new URL('./upload', configuredEndpoint).href);
  const siteOrigin = env.SITE_URL?.trim().replace(/\/+$/, '') || (production ? publicOrigin : '');
  const token = env.INQUIRY_API_TOKEN;
  const uploadToken = env.INQUIRY_UPLOAD_API_TOKEN?.trim();
  const configuredArchive = env.INQUIRY_DATA_DIR?.trim();
  const stateHome = env.XDG_STATE_HOME?.trim() || '';
  const defaultArchive = join(isAbsolute(stateHome) ? stateHome : join(homedir(), '.local', 'state'),
    'machinery100', 'inquiries');

  let directory;
  if (configuredEndpoint) validateEndpoint(configuredEndpoint);
  if (configuredUpload) validateEndpoint(configuredUpload);

  async function notify(endpoint, payload) {
    if (!endpoint) return 'unconfigured';
    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        return 'delivery_failed';
      }

      const body = await upstream.text();
      const emptyHtml = !body.trim() && upstream.headers.get('content-type')?.includes('text/html');
      if (emptyHtml || !acknowledged(body)) {
        console.warn('[inquiries] unconfirmed response from Java', upstream.status);
        return 'unconfirmed';
      }
      return 'submitted';
    } catch {
      // A connection drop or timeout can occur after Java accepted the request.
      console.warn('[inquiries] Java did not return an acknowledgement');
      return 'unconfirmed';
    }
  }

  async function uploadFiles(endpoint, saveEndpoint, files, destination) {
    if (!endpoint) return { error: 'upload_unconfigured' };
    const uploadUrl = new URL(endpoint);
    uploadUrl.searchParams.set('uploadPath', 'machinery100');
    const credential = uploadToken || (uploadUrl.origin === new URL(saveEndpoint).origin ? token : '');
    const references = [];
    for (const file of files) {
      const receipt = join(destination, file.storedName + '.uploaded');
      const saved = await readOptional(receipt);
      if (saved) {
        references.push(saved);
        continue;
      }
      const form = new FormData();
      form.set('file', new Blob([file.buffer], { type: file.contentType }), file.originalName);
      let reference;
      try {
        const result = await fetch(uploadUrl, {
          method: 'POST',
          redirect: 'error',
          headers: credential ? { Authorization: 'Bearer ' + credential, token: credential } : {},
          body: form,
          signal: AbortSignal.timeout(15000)
        });
        if (!result.ok) {
          await result.body?.cancel();
          return { error: [401, 403].includes(result.status) ? 'upload_auth' : 'upload_failed' };
        }
        reference = uploadReference(await result.text(), uploadUrl);
        if (!reference) {
          console.warn('[inquiries] Java upload response did not contain a recognized file path', result.status);
          return { error: 'upload_failed' };
        }
      } catch {
        return { error: 'upload_failed' };
      }
      await writeFile(receipt, reference + '\n', { mode: 0o600 });
      references.push(reference);
    }
    const filepath = references.length === 1 ? references[0] : references.map((url) => url.replaceAll(',', '%2C')).join(',');
    return { filepath };
  }

  async function deliverArchive(stored, archive, endpoint, uploadEndpoint) {
    const notification = join(stored.destination, 'notification.txt');
    const previous = await readOptional(notification);
    if (!stored.created && !retryableUploadErrors.has(previous)) {
      return previous || (archive.files.length ? 'upload_in_progress' : 'pending');
    }

    const lockPath = join(stored.destination, 'delivery.lock');
    let lock;
    try {
      lock = await open(lockPath, 'wx', 0o600);
    } catch (error) {
      if (error.code === 'EEXIST') return archive.files.length ? 'upload_in_progress' : 'pending';
      throw error;
    }
    try {
      const latest = await readOptional(notification);
      if (latest && !retryableUploadErrors.has(latest)) return latest;
      let payload = archive.payload;
      if (archive.files.length) {
        const upload = endpoint
          ? await uploadFiles(uploadEndpoint, endpoint, archive.files, stored.destination)
          : { error: 'upload_unconfigured' };
        if (upload.error) {
          await writeFile(notification, upload.error + '\n', { mode: 0o600 });
          return upload.error;
        }
        payload = { ...payload, memo: upload.filepath };
      }
      // Record that saving may have started before calling Java. Retries must not repeat an ambiguous save.
      await writeFile(notification, 'pending\n', { mode: 0o600 });
      const delivery = await notify(endpoint, payload);
      await writeFile(notification, delivery + '\n', { mode: 0o600 }).catch(() => {
        console.warn('[inquiries] Could not save notification status for', archive.reference);
      });
      return delivery;
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
  }

  async function archiveInquiry(response, body, contentType, endpoint, uploadEndpoint, archivePath) {
    try {
      const archive = await prepareArchive(body, contentType);
      if (archive.error) return json(response, 400, { error: archive.error });
      if (!archivePath) return json(response, 503, { error: 'storage_unavailable' });
      directory ??= privateInquiryDirectory(archivePath);
      const privateDirectory = await directory;
      const stored = await saveArchive(privateDirectory, archive);
      if (stored.conflict) return json(response, 409, { error: 'submission_conflict' });

      const delivery = await deliverArchive(stored, archive, endpoint, uploadEndpoint);
      if (retryableUploadErrors.has(delivery) || delivery === 'upload_in_progress') {
        const status = delivery === 'upload_in_progress' ? 409 : delivery === 'upload_unconfigured' ? 503 : 502;
        return json(response, status, { error: delivery });
      }
      return json(response, 201, {
        success: true, reference: archive.reference, delivery: delivery === 'submitted' ? 'submitted' : 'saved'
      });
    } catch (error) {
      directory = undefined;
      console.warn('[inquiries] Could not save inquiry archive:', error.code ?? error.name);
      return json(response, 503, { error: 'storage_unavailable' });
    }
  }

  return async function inquiryHandler(request, response) {
    if (request.method !== 'POST') return json(response, 405, { error: 'method' }, { Allow: 'POST' });
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    const publicSiteRequest = origin === publicOrigin &&
      (fetchSite === 'same-origin' || request.headers.host === publicHost);
    const expectedOrigin = siteOrigin || (publicSiteRequest ? publicOrigin : 'http://' + request.headers.host);
    // The browser compares public origins before TLS termination or proxy host rewriting.
    if (fetchSite === 'cross-site' || fetchSite === 'same-site' ||
        (fetchSite !== 'same-origin' && origin && origin !== expectedOrigin)) {
      return json(response, 403, { error: 'origin' });
    }
    const liveSite = production || publicSiteRequest;
    const endpoint = configuredEndpoint || (liveSite ? defaultInquiryEndpoint : '');
    const contentType = request.headers['content-type'] ?? '';
    const mime = contentType.split(';')[0].trim().toLowerCase();
    const multipart = mime === 'multipart/form-data';
    if (!multipart && mime !== 'application/json') return json(response, 415, { error: 'content_type' });

    let body, data;
    try {
      body = await readBody(request, multipart ? uploadLimit : requestLimit);
      if (!multipart && body !== tooLarge) data = JSON.parse(body.toString('utf8'));
    } catch {
      return json(response, 400, { error: multipart ? 'invalid_body' : 'invalid_json' });
    }
    if (body === tooLarge) return json(response, 413, { error: 'too_large' }, { Connection: 'close' });
    if (multipart) {
      const uploadEndpoint = configuredUpload || (liveSite ? defaultUploadEndpoint : '');
      const archivePath = configuredArchive || (liveSite ? defaultArchive : '');
      return archiveInquiry(response, body, contentType, endpoint, uploadEndpoint, archivePath);
    }

    const code = selectedProductCode(data);
    if (code === null) return json(response, 400, { error: 'invalid_fields' });
    const { payload, error } = prepareInquiry(data, code ? [code] : []);
    if (error) return json(response, 400, { error });
    const delivery = await notify(endpoint, payload);
    if (delivery === 'unconfigured') return json(response, 503, { error: delivery });
    if (delivery !== 'submitted') return json(response, 502, { error: delivery });
    return json(response, 201, { success: true, delivery });
  };
}
