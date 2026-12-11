import { access, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { brand, publicOrigin } from '../src/identity.mjs';
import { catalogGuides } from '../src/catalog-guides.mjs';
import { content } from '../src/content.mjs';
import { capabilityImages, equipment, manufacturingVideos, workshop } from '../src/media.mjs';
import { inquiryLimits } from '../src/assets/inquiry-payload.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const catalog = JSON.parse(await readFile(new URL('../src/catalog.json', import.meta.url), 'utf8'));
const groups = JSON.parse(await readFile(new URL('../src/catalog-groups.json', import.meta.url), 'utf8'));
const entries = Object.entries(catalog).flatMap(([type, items]) => items.map((item) => ({ ...item, type })));
const listedEntries = entries.filter((item) => !item.archived && !item.variantOf);
const itemsById = new Map(entries.map((item) => [item.id, item]));
const variantsByParent = new Map();
const forkliftGroups = new Set(['electric-forklifts', 'internal-combustion-forklifts', 'warehouse-equipment']);
const rollerSpecUnits = { operatingWeightKg: 'kg', drumWidthMm: 'mm', excitationForceKn: 'kN' };
const localCatalogImage = /^\/assets\/catalog\/[a-z0-9-]+\.(?:avif|jpe?g|png|webp)$/;
if (itemsById.size !== entries.length || entries.some((item) =>
  !/^[MAS]\d{2}$/.test(item.id) || !item.en?.trim() || !item['zh-CN']?.trim() || !groups[item.group])) {
  throw new Error('Catalog entries must have unique IDs, bilingual names and a valid group');
}
for (const variant of entries.filter((item) => item.variantOf)) {
  const parent = itemsById.get(variant.variantOf);
  if (!parent?.numbered || parent.variantOf || parent.archived || !variant.numbered ||
      variant.type !== parent.type || variant.group !== parent.group) {
    throw new Error('Invalid catalog configuration ' + variant.id);
  }
  const options = variantsByParent.get(parent.id) ?? [];
  options.push(variant);
  variantsByParent.set(parent.id, options);
}
for (const { id, imageUrl } of entries) {
  if (imageUrl === undefined || localCatalogImage.test(imageUrl)) continue;
  try {
    const external = new URL(imageUrl);
    if (external.protocol === 'https:' && !external.username && !external.password) continue;
  } catch {
    // Report the catalog item that needs correction.
  }
  throw new Error('Invalid imageUrl for catalog item ' + id + '. Use /assets/catalog/ or a public HTTPS image URL.');
}

const locales = Object.keys(content);
const routes = {
  home: '',
  equipment: 'equipment/',
  attachments: 'attachments/',
  parts: 'parts/',
  manufacturing: 'manufacturing/',
  delivery: 'delivery/',
  contact: 'contact/'
};
const email = process.env.CONTACT_EMAIL?.trim() || 'machinery100.china@gmail.com';
const whatsapp = process.env.WHATSAPP_NUMBER?.trim() || '8618949813729';
const siteUrl = process.argv.includes('--preview') ? '' : (process.env.SITE_URL?.trim() ?? publicOrigin);
for (const [id, guide] of Object.entries(catalogGuides)) {
  const item = itemsById.get(id);
  if (!item || guide.related.some((related) => !itemsById.has(related))) {
    throw new Error('Unknown catalog guide reference: ' + id);
  }
  routes[id] = routes[item.type] + guide.slug + '/';
}
const navPages = ['equipment', 'attachments', 'parts', 'manufacturing', 'delivery', 'contact'];
const facebook = process.env.FACEBOOK_URL?.trim() || '';
if (facebook) {
  const url = new URL(facebook);
  if (url.protocol !== 'https:' || !['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(url.hostname) ||
      url.username || url.password || url.pathname === '/') {
    throw new Error('FACEBOOK_URL must point to an HTTPS Facebook profile or page');
  }
}

if (email && !/^[^\s<>@?&]+@[^\s<>@?&]+\.[^\s<>@?&]+$/.test(email)) {
  throw new Error('CONTACT_EMAIL must be a valid public email address');
}
if (whatsapp && !/^[1-9]\d{6,14}$/.test(whatsapp)) {
  throw new Error('WHATSAPP_NUMBER must contain the international number using digits only');
}
if (siteUrl) {
  const url = new URL(siteUrl);
  if (url.protocol !== 'https:' || url.origin !== siteUrl) {
    throw new Error('SITE_URL must be an HTTPS origin without a trailing slash');
  }
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const pathFor = (locale, page = 'home') => '/' + locale + '/' + routes[page];
const contactFor = (locale, type) => pathFor(locale, 'contact') + (type ? '?type=' + type : '');
const asset = (file) => '/assets/' + file;
const stylesheets = '<link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/headings.css">';
const button = (href, label, variant = 'primary') =>
  '<a class="button button--' + variant + '" href="' + escapeHtml(href) + '">' + escapeHtml(label) + '</a>';
const whatsappLink = (className, content) =>
  '<a class="' + className + '" href="https://wa.me/' + whatsapp + '" target="_blank" rel="noopener">' + content + '</a>';

function wordmark(locale) {
  return '<a class="wordmark" href="' + pathFor(locale) + '"><span class="brand-icon" aria-hidden="true">CED</span><span class="brand-name">' + brand + '</span></a>';
}

function header(locale, page, t) {
  const other = locale === 'en' ? 'zh-CN' : 'en';
  const navLinks = ['home', ...navPages].map((key) =>
    '<a href="' + pathFor(locale, key) + '"' + (page === key ? ' aria-current="page"' : itemsById.get(page)?.type === key ? ' data-current' : '') + '>' + t.nav[key] + '</a>'
  ).join('');
  return '<header class="site-header"><div class="utility-bar"><div class="wrap utility-inner">' + wordmark(locale) +
    '<span class="utility-description">' + t.brandLine +
    '</span>' + whatsappLink('utility-whatsapp', 'WhatsApp <span>+' + whatsapp + '</span>') +
    '<a href="mailto:' + escapeHtml(email) + '">' + escapeHtml(email) + '</a></div></div><div class="wrap header-inner">' +
    '<nav class="site-nav" id="site-nav" aria-label="' + (locale === 'en' ? 'Main navigation' : '主导航') + '">' + navLinks + '</nav>' +
    '<div class="header-actions"><a class="language-link" data-language-switch href="' + pathFor(other, page) + '" lang="' + other + '" hreflang="' + other + '">' + content[other].language + '</a>' +
    '<a class="header-search" href="' + pathFor(locale, t.search[page] ? page : 'home') + '#catalog-search">' +
    t.search.action + '</a><a class="header-list" href="' + pathFor(locale, 'contact') + '#quote-list">' +
    t.purchase.list + '<span data-quote-count></span></a>' + button(contactFor(locale), t.request) +
    '</div></div></header>';
}

function footer(locale, t) {
  const nav = navPages.map((key) =>
    '<a href="' + pathFor(locale, key) + '">' + t.nav[key] + '</a>'
  ).join('');
  return '<footer class="site-footer"><div class="wrap footer-inner"><div>' + wordmark(locale) +
    '<br><a class="footer-email" href="mailto:' + escapeHtml(email) + '">' + escapeHtml(email) + '</a></div><nav aria-label="' + (locale === 'en' ? 'Footer navigation' : '页脚导航') + '">' + nav + '</nav></div></footer>';
}

function contactDock(locale) {
  const label = locale === 'en' ? 'Contact' : '联系';
  return '<aside class="contact-dock" aria-label="' + label + '">' +
    whatsappLink('dock-wa', 'WhatsApp') +
    '<details><summary>' + label + ' <span aria-hidden="true">＋</span></summary><div class="dock-links">' +
    '<a href="mailto:' + escapeHtml(email) + '">' + escapeHtml(email) + '</a>' +
    (facebook ? '<a href="' + escapeHtml(facebook) + '">Facebook</a>' : '') +
    '<a href="' + contactFor(locale) + '">' + content[locale].request + '</a></div></details></aside>';
}

function photoGallery(locale, photos) {
  const cards = photos.map((photo) =>
    '<figure class="media-card"><img loading="lazy" decoding="async" src="' + asset(photo.file) + '" alt="' + photo[locale] + '">' +
    '<figcaption>' + photo[locale] + '</figcaption></figure>'
  ).join('');
  return '<div class="gallery-grid">' + cards + '</div>';
}

function checklist(title, entries) {
  return '<section class="section wrap list-section"><h2 class="heading-2">' + title + '</h2><ul class="detail-list">' +
    entries.map(([label, description]) => '<li><h3 class="heading-3">' + label + '</h3><p>' + description + '</p></li>').join('') +
    '</ul></section>';
}

function callToAction(locale, t, type, label = t.request) {
  return '<section class="section cta-section"><div class="wrap cta-inner"><div><h2 class="heading-2">' + t.ctaTitle + '</h2>' +
    '<p>' + t.ctaText + '</p></div>' + button(contactFor(locale, type), label) + '</div></section>';
}

function lead(t, extra = '') {
  return '<section class="page-lead"><div class="wrap page-lead-inner"><div><h1 class="heading-1">' + t.title + '</h1><p>' +
    t.description + '</p>' + extra + '</div></div></section>';
}

function capabilitySection(locale, t) {
  const topic = t.capabilities;
  const cards = Object.entries(topic.items).map(([key, item]) => {
    const photo = capabilityImages[key];
    return '<article class="capability-card"><img src="' + asset(photo.file) + '" width="' +
      photo.width + '" height="' + photo.height + '" alt="' + escapeHtml(item.alt) + '" loading="lazy" decoding="async">' +
      '<div><h3 class="heading-3 heading--card">' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(item.description) + '</p></div></article>';
  }).join('');
  return '<section class="section capability-section" id="capabilities" aria-labelledby="capabilities-title"><div class="wrap">' +
    '<div class="capability-overview"><div><h2 class="heading-2 heading--home-section" id="capabilities-title">' + escapeHtml(topic.title) +
    '</h2><p>' + escapeHtml(topic.intro) + '</p><div class="button-row">' +
    button(pathFor(locale, 'manufacturing'), t.factoryLink, 'outline') +
    '<a class="text-link" href="' + contactFor(locale) + '">' + escapeHtml(topic.action) + '</a></div></div>' +
    '<figure><img loading="lazy" decoding="async" src="' + asset('workshop-machinery.webp') +
    '" width="1200" height="900" alt="' + escapeHtml(t.photoCredit) +
    '"><figcaption>' + escapeHtml(t.photoCredit) + '</figcaption></figure></div>' +
    '<div class="capability-grid">' + cards + '</div></div></section>';
}

const homeCatalogCovers = { equipment: 'M07', attachments: 'A25', parts: 'S22' };

function homeCatalog(locale, t) {
  const cards = Object.entries(homeCatalogCovers).map(([key, id]) =>
    '<a class="sourcing-tile" href="' + pathFor(locale, key) + '" aria-labelledby="catalog-' + key + '" aria-describedby="catalog-' + key + '-note">' +
    catalogImage(locale, itemsById.get(id), true) + '<div class="sourcing-tile-copy"><h3 class="heading-3" id="catalog-' + key + '">' +
    escapeHtml(t[key].title) + '<span aria-hidden="true">→</span></h3><p id="catalog-' + key + '-note">' +
    escapeHtml(t.home.categoryNotes[key]) + '</p></div></a>'
  ).join('');
  return '<section class="section wrap sourcing" id="catalog" aria-labelledby="catalog-title">' +
    '<h2 class="heading-2 heading--home-section" id="catalog-title">' + escapeHtml(t.home.sourcing) +
    '</h2><div class="sourcing-grid">' + cards + '</div></section>';
}

function homeInquiries(locale, t) {
  const audiences = t.audiences.map((item) =>
    '<a class="buyer-card" href="' + contactFor(locale, item.type) + '"><h3 class="heading-3">' +
    escapeHtml(item.action) + '<span aria-hidden="true"> →</span></h3><p>' + escapeHtml(item.detail) + '</p></a>'
  ).join('');
  return '<section class="section wrap home-inquiries" aria-labelledby="home-inquiry-title"><div class="home-inquiry-panel">' +
    '<div class="home-inquiry-heading"><div><h2 class="heading-2 heading--home-section" id="home-inquiry-title">' +
    escapeHtml(t.home.quoteTitle) + '</h2><p>' + escapeHtml(t.home.quoteText) + '</p></div>' +
    button(contactFor(locale), t.request) + '</div><div class="buyer-grid">' + audiences + '</div></div></section>';
}

function catalogSearch(locale, t, page, searchableItems) {
  const { label, placeholder, terms } = t.search[page];
  const isHome = page === 'home';
  const results = searchableItems.map((item) => {
    const group = groups[item.group];
    const options = [item, ...(variantsByParent.get(item.id) ?? [])];
    const optionTerms = options.flatMap((option) => {
      const tiers = (option.ratedCapacities ?? []).flatMap((value) => [value + ' t', value + ' ton', value + ' 吨']);
      const roller = option.rollerSpecs;
      const rollerTerms = roller ? [
        roller.operatingWeightKg + ' kg', roller.operatingWeightKg.toLocaleString('en') + ' kg',
        roller.operatingWeightKg / 1000 + ' t', roller.operatingWeightKg / 1000 + ' 吨',
        roller.drumWidthMm + ' mm', roller.drumWidthMm.toLocaleString('en') + ' mm', roller.drumWidthMm + ' 毫米'
      ] : [];
      return [option.en, option['zh-CN'], option.id,
        content.en.purchase.batteryLabels[option.battery], content['zh-CN'].purchase.batteryLabels[option.battery],
        ...tiers, ...rollerTerms];
    });
    const collection = forkliftGroups.has(item.group)
      ? [content.en.equipment.forkliftCollection, content['zh-CN'].equipment.forkliftCollection]
      : [];
    const searchTerms = [item.partNumber, ...(item.aliases ?? []),
      ...(item.verifiedCrossReferences ?? []), ...(item.models ?? []), group.en, group['zh-CN'],
      ...optionTerms, ...collection].filter(Boolean);
    const href = isHome ? pathFor(locale, item.type) : '#' + item.id;
    return '<li data-search-id="' + item.id + '" data-search-terms="' + escapeHtml(JSON.stringify(searchTerms)) +
      '"><a href="' + href + '">' + escapeHtml(item[locale]) + '</a></li>';
  }).join('');
  const shortcuts = terms.map((term) =>
    '<button type="button" data-search-term="' + escapeHtml(term) + '">' + escapeHtml(term) + '</button>'
  ).join('');
  return '<form class="catalog-search" id="catalog-search" role="search" data-catalog-search="' + page + '" hidden>' +
    '<div class="search-heading"><label for="catalog-query">' + escapeHtml(label) + '</label>' +
    '<button type="reset" class="button button--outline" aria-label="' + escapeHtml(isHome ? t.search.resetSearch : t.search.resetFilters) + '">' +
    escapeHtml(t.search.reset) + '</button></div>' +
    '<div class="search-field"><div class="search-bar"><input type="search" id="catalog-query" autocomplete="off" required maxlength="100"' +
    ' aria-controls="catalog-search-results" placeholder="' + escapeHtml(placeholder) + '">' +
    '<button type="submit" class="button button--primary">' + t.search.action + '</button></div>' +
    '<div class="search-results" id="catalog-search-results" hidden><ul>' + results + '</ul><p data-no-match>' + t.search.empty +
    ' <a href="' + contactFor(locale, isHome ? 'parts' : page) + '">' + t.search.inquire + '</a></p></div></div>' +
    '<div class="search-shortcuts">' + shortcuts + '</div></form>';
}

function home(locale, t) {
  return '<section class="hero"><div class="wrap hero-inner"><div class="hero-copy"><h1 class="heading-1 heading--home-hero">' +
    escapeHtml(t.home.headline) + '</h1><p class="hero-intro">' + escapeHtml(t.home.intro) + '</p>' +
    catalogSearch(locale, t, 'home', listedEntries) +
    '<div class="hero-links"><a href="#catalog" class="text-link">' + t.home.sourcing + ' ↓</a>' +
    button(contactFor(locale), t.request, 'outline') +
    '</div></div><figure class="hero-photo"><img src="' + asset('mini-excavator.webp') +
    '" srcset="' + asset('mini-excavator-small.webp') + ' 600w, ' + asset('mini-excavator.webp') +
    ' 1200w" sizes="(max-width: 780px) calc(100vw - 56px), (max-width: 1200px) 46vw, 552px" width="1200" height="800" alt="' + t.home.caption +
    '" fetchpriority="high"><figcaption>' + t.home.caption + '</figcaption></figure></div></section>' +
    homeCatalog(locale, t) + capabilitySection(locale, t) + homeInquiries(locale, t);
}

const itemPath = (locale, item) => catalogGuides[item.id]
  ? pathFor(locale, item.id)
  : pathFor(locale, item.type) + '#' + item.id;
const quotePath = (locale, item) => contactFor(locale, item.type) + '&item=' + item.id;

function breadcrumbTrail(locale, page) {
  const item = itemsById.get(page);
  const type = item?.type ?? page;
  const nav = content[locale].nav;
  const trail = [['home', nav.home], [type, nav[type]]];
  if (item) trail.push([page, item[locale]]);
  return trail;
}

function breadcrumb(locale, page) {
  const trail = breadcrumbTrail(locale, page);
  return '<nav class="breadcrumb" aria-label="' + (locale === 'en' ? 'Breadcrumb' : '当前位置') + '">' +
    trail.map(([key, name], i) => i === trail.length - 1
      ? '<span aria-current="page">' + escapeHtml(name) + '</span>'
      : '<a href="' + pathFor(locale, key) + '">' + escapeHtml(name) + '</a>'
    ).join('<span aria-hidden="true"> / </span>') + '</nav>';
}

function itemActions(locale, item, distinguishCode = false) {
  const t = content[locale];
  const suffix = distinguishCode ? ' ' + item.id : '';
  return '<div class="button-row">' + button(quotePath(locale, item), t.request + suffix, 'outline') +
    '<button type="button" class="button button--outline" data-add-quote="' + item.id + '" hidden>' +
    t.purchase.add + suffix + '</button></div>';
}

function itemDetails(t, locale, item) {
  const code = item.numbered ? '<p><strong>' + t.purchase.productCode + '</strong> ' + item.id + '</p>' : '';
  const capacity = item.ratedCapacities
    ? '<p><strong>' + t.purchase.ratedCapacity + '</strong> ' + item.ratedCapacities.join(' / ') + ' ' + t.purchase.tonnes + '</p>'
    : '';
  const battery = item.battery ? '<p>' + escapeHtml(t.purchase.batteryLabels[item.battery]) + '</p>' : '';
  const application = item.application ? '<p>' + escapeHtml(item.application[locale]) + '</p>' : '';
  const roller = item.rollerSpecs ? '<p>' + Object.entries(rollerSpecUnits).map(([key, unit]) =>
    '<strong>' + t.purchase.rollerSpecs[key] + '</strong> ' +
    escapeHtml(item.rollerSpecs[key].toLocaleString(locale)) + ' ' + unit
  ).join(' · ') + '</p>' : '';
  return code + capacity + battery + roller + application;
}

function catalogImage(locale, item, lazy = false) {
  if (!item?.imageUrl) return '';
  return '<img class="category-image" src="' + escapeHtml(item.imageUrl) +
    '" width="768" height="576" decoding="async"' + (lazy ? ' loading="lazy"' : '') +
    ' alt="' + escapeHtml(item[locale]) + '">';
}

function sourcing(locale, page, t) {
  const topic = t[page];
  const items = listedEntries.filter((item) => item.type === page);
  const filter = (name, values, label) => '<label>' + label + '<select name="' + name + '"><option value="">' +
    t.purchase.all + '</option>' + Object.entries(values).map(([value, text]) =>
      '<option value="' + value + '">' + escapeHtml(text) + '</option>').join('') + '</select></label>';
  const groupOptions = Object.fromEntries([...new Set(items.map((item) => item.group))].map((key) => [key, groups[key][locale]]));
  const filters = filter('group', groupOptions, t.purchase.category) + (page === 'equipment'
    ? filter('travel', t.purchase.travelLabels, t.purchase.travel) +
      filter('weightBand', Object.fromEntries(items.filter((item) => item.weightBand).map((item) =>
        [item.weightBand, item.weightBand + ' t'])), t.purchase.weight)
    : '');
  const cards = items.map((item) => {
    const guide = catalogGuides[item.id];
    const category = groups[item.group][locale];
    const title = escapeHtml(item[locale]);
    const heading = guide ? '<a class="text-link" href="' + itemPath(locale, item) + '">' + title + '</a>' : title;
    const variants = variantsByParent.get(item.id);
    const options = variants
      ? [item, ...variants].map((option) => '<div class="catalog-quote-option"' +
        (option.variantOf ? ' id="' + option.id + '"' : '') + '>' +
        itemDetails(t, locale, option) + itemActions(locale, option, true) + '</div>').join('')
      : itemDetails(t, locale, item) + itemActions(locale, item);
    return '<li id="' + item.id + '" tabindex="-1" data-group="' + item.group + '" data-travel="' + (item.travel ?? '') +
      '" data-weight-band="' + (item.weightBand ?? '') + '">' + catalogImage(locale, item, true) + '<div class="category-card">' +
      '<p>' + escapeHtml(category) + '</p><h2 class="heading-2 heading--card">' + heading + '</h2>' +
      (item.travel ? '<p>' + t.purchase.travelLabels[item.travel] + (item.weightBand ? ' · ' + item.weightBand + ' t' : '') + '</p>' : '') +
      options + '</div></li>';
  }).join('');
  return '<section class="section wrap catalog-page">' + breadcrumb(locale, page) +
    '<h1 class="heading-1">' + topic.title + '</h1><p class="catalog-intro">' + topic.description + '</p>' +
    '<p class="catalog-image-note">' + t.purchase.imageNote + '</p>' +
    catalogSearch(locale, t, page, items) +
    '<form class="catalog-filters" data-filters hidden>' + filters + '<output aria-live="polite">' +
    items.length + ' / ' + items.length + '</output></form><ul class="category-list">' + cards + '</ul>' +
    '<p class="filter-empty" data-filter-empty hidden>' + t.purchase.noResults + '</p></section>' +
    checklist(topic.checklistTitle, topic.checklist);
}

function guidePage(locale, item, t) {
  const guide = catalogGuides[item.id];
  const [intro, ...facts] = guide[locale];
  const photo = item.imageUrl ? '<figure>' + catalogImage(locale, item) +
    '<figcaption>' + t.purchase.imageNote + '</figcaption></figure>' : '';
  return '<section class="section wrap catalog-page">' + breadcrumb(locale, item.id) +
    '<div class="guide-layout"><div><h1 class="heading-1">' + escapeHtml(item[locale]) + '</h1><p class="catalog-intro">' + intro +
    '</p><dl>' + facts.map(([label, value]) => '<div><dt>' + escapeHtml(label) + '</dt><dd>' +
      escapeHtml(value) + '</dd></div>').join('') + '</dl>' + itemActions(locale, item) + '</div>' + photo +
    '</div><div class="guide-related"><h2 class="heading-2 heading--related">' + t.purchase.related + '</h2><ul class="category-list">' +
    guide.related.map((id) => {
      const related = itemsById.get(id);
      return '<li><div class="category-card"><a class="text-link" href="' + itemPath(locale, related) + '">' +
        escapeHtml(related[locale]) + '</a>' + itemActions(locale, related) + '</div></li>';
    }).join('') + '</ul></div></section>';
}

function manufacturing(locale, t) {
  const topic = t.manufacturing;
  const gallery = (items, title) =>
    '<section class="gallery-section"><h2 class="heading-2">' + title + '</h2>' + photoGallery(locale, items) + '</section>';
  const videos = Object.entries(manufacturingVideos).map(([key, { file, poster, width, height }]) => {
    const text = topic.videos[key];
    return '<article class="tour-card"><h2 class="heading-2">' + escapeHtml(text.title) +
      '</h2><p>' + escapeHtml(text.note) + '</p>' +
      '<noscript><a href="' + asset(file) + '">' + escapeHtml(text.fallback) + '</a></noscript>' +
      '<figure class="tour-figure"><img src="' + asset(poster) + '" width="' + width + '" height="' + height +
      '" loading="lazy" decoding="async" alt="">' +
      '<button type="button" class="button button--dark tour-play" data-video="' + asset(file) +
      '" data-video-label="' + escapeHtml(text.label) + '" hidden>' + escapeHtml(text.play) + '</button>' +
      '<div class="video-slot" data-video-slot hidden></div></figure></article>';
  }).join('');
  return lead(topic) +
    '<div class="section wrap tour-section">' + videos + '</div>' +
    '<div class="section wrap gallery-stack">' +
    gallery(equipment, topic.equipmentTitle) +
    gallery(workshop, topic.workshopTitle) + '</div>' +
    '<section class="section cta-section"><div class="wrap cta-inner"><div><h2 class="heading-2">' + topic.qualityTitle + '</h2><p>' +
    topic.qualityText + '</p></div>' + button(contactFor(locale), t.request) + '</div></section>';
}

function delivery(locale, t) {
  const topic = t.delivery;
  const steps = topic.steps.map(([title, description]) =>
    '<li class="delivery-card"><h3 class="heading-3">' + escapeHtml(title) + '</h3><p>' + escapeHtml(description) + '</p></li>'
  ).join('');
  const shipping = topic.shipping.map(([title, description]) =>
    '<article class="delivery-card"><h3 class="heading-3">' + escapeHtml(title) + '</h3><p>' + escapeHtml(description) + '</p></article>'
  ).join('');
  return lead(topic, button(contactFor(locale), t.request)) +
    '<section class="section wrap delivery-section"><h2 class="heading-2">' + escapeHtml(topic.processTitle) +
    '</h2><ol class="delivery-grid delivery-steps">' + steps + '</ol></section>' +
    '<section class="section delivery-band"><div class="wrap delivery-section"><h2 class="heading-2">' + escapeHtml(topic.shippingTitle) +
    '</h2><div class="delivery-grid">' + shipping + '</div><p>' + escapeHtml(topic.shippingNote) + '</p></div></section>' +
    checklist(topic.termsTitle, topic.terms) +
    '<section class="section delivery-band"><div class="wrap cta-inner"><div><h2 class="heading-2">' + escapeHtml(topic.inspectionTitle) +
    '</h2><p>' + escapeHtml(topic.inspectionDescription) + '</p></div>' +
    button(pathFor(locale, 'manufacturing'), t.factoryLink, 'outline') + '</div></section>';
}

function contact(locale, t) {
  const c = t.contact;
  const options = Object.entries(c.types).map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('');
  const hints = Object.entries(c.hints).map(([key, text]) => ' data-hint-' + key + '="' + escapeHtml(text) + '"').join('');
  const messages = Object.entries({ ...c.messages, invalidFiles: t.purchase.invalidFiles,
    storageError: t.purchase.storageError, pending: t.purchase.pending, received: t.purchase.received })
    .map(([key, text]) => ' data-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()) +
      '="' + escapeHtml(text) + '"').join('');
  const requiredLabel = (key) => '<span class="inquiry-required-label">' + escapeHtml(c.labels[key]) + '</span>';
  const field = (key, type, autocomplete, required = true) =>
    '<label>' + (required ? requiredLabel(key) : escapeHtml(c.labels[key])) + '<input name="' + key + '" type="' + type + '" autocomplete="' + autocomplete +
    '" maxlength="' + inquiryLimits[key] + '"' + (required ? ' required' : '') + '></label>';
  const config = email ? ' data-contact-email="' + escapeHtml(email) + '"' : '';
  const channels = '<div class="button-row">' +
    (email ? button('mailto:' + email, c.emailContact, 'dark-outline') : '') +
    (whatsapp ? whatsappLink('button button--dark-outline', escapeHtml(c.whatsapp)) : '') + '</div>';
  return lead(c) + '<section class="section wrap inquiry-layout"><div><h2 class="heading-2">' + c.formTitle + '</h2><p>' + c.note + '</p>' +
    channels + '</div><div><noscript><p>' + c.noScript + '</p></noscript><form class="inquiry-form" method="post" data-inquiry' +
    config + ' data-subject="' + escapeHtml(c.briefLabel) + '">' +
    '<fieldset class="inquiry-fields"><p class="inquiry-required-note">' + escapeHtml(c.requiredNote) + '</p><div class="form-grid">' +
    field('name', 'text', 'name') + field('email', 'email', 'email') +
    field('phoneNumber', 'tel', 'tel', false) + field('country', 'text', 'country-name') +
    '<label>' + requiredLabel('type') + '<select name="type" required><option value="">' + c.select + '</option>' +
    options + '</select></label></div>' +
    '<p class="form-hint" data-selected-product hidden>' + t.purchase.productCode + ' <strong></strong></p>' +
    '<label>' + c.labels.requirements + '<textarea name="requirements" required maxlength="' +
    inquiryLimits.message + '" rows="5" aria-describedby="inquiry-hint inquiry-budget"></textarea></label>' +
    '<section id="quote-list" class="quote-list" hidden><h3 class="heading-3 heading--inquiry-list">' + t.purchase.list + '</h3><p data-quote-empty>' +
    t.purchase.empty + '</p><div data-quote-lines data-remove="' + t.purchase.remove + '" data-quantity="' +
    t.purchase.quantity + '"></div></section>' +
    '<label data-inquiry-files hidden>' + t.purchase.files + '<input type="file" name="files" multiple ' +
    'accept=".jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv" aria-describedby="file-hint"></label>' +
    '<p class="form-hint" id="file-hint" hidden>' + t.purchase.fileHint + '</p>' +
    '<p class="form-hint" id="inquiry-hint"' + hints + '>' + c.hints.default + '</p>' +
    '<p class="form-hint" id="inquiry-budget">' + c.budget + ' <span data-budget></span></p>' +
    '<label hidden>Website<input name="website" type="text" tabindex="-1" autocomplete="off"></label>' +
    '<label class="inquiry-consent"><input type="checkbox" name="consent" value="yes" required><span>' + c.consent + '</span></label>' +
    '<div class="button-row"><button type="submit" class="button button--dark" disabled>' + c.submit +
    '</button><button type="button" class="button button--dark-outline" data-prepare-draft disabled>' + c.prepare +
    '</button></div></fieldset><p data-inquiry-status role="status" tabindex="-1"' + messages + '></p>' +
    '<section class="draft" data-draft hidden><p role="status" tabindex="-1">' + c.draftNote + '</p><pre tabindex="0" aria-label="' +
    c.briefLabel + '" data-draft-preview></pre><div class="button-row"><a class="button button--dark" download="machinery100-inquiry.txt" data-download>' +
    c.download + '</a>' + (email ? '<a class="button button--dark-outline" data-email-draft>' + c.emailAction + '</a>' : '') +
    '</div></section></form></div></section>';
}

const pageRenderers = {
  home,
  equipment: (locale, t) => sourcing(locale, 'equipment', t),
  attachments: (locale, t) => sourcing(locale, 'attachments', t),
  parts: (locale, t) => sourcing(locale, 'parts', t),
  manufacturing,
  delivery,
  contact
};

function alternateUrls(key) {
  return [...locales, 'x-default'].map((language) => [language, siteUrl + pathFor(language === 'x-default' ? 'en' : language, key)]);
}

function pageImage(locale, key, t) {
  const item = itemsById.get(key) ?? itemsById.get(homeCatalogCovers[key]);
  if (item?.imageUrl) return { url: new URL(item.imageUrl, siteUrl).href, alt: item[locale] };
  if (key === 'home') return { url: siteUrl + asset('mini-excavator.webp'), alt: t.home.caption };
  if (key === 'manufacturing') return { url: siteUrl + asset(manufacturingVideos.workshop.poster), alt: t.photoCredit };
  return null;
}

function structuredData(locale, key) {
  const graph = [];
  if (key === 'home') {
    const organization = { '@id': siteUrl + '/#organization' };
    graph.push({
      '@type': 'Organization', ...organization, name: brand, url: siteUrl + '/', logo: siteUrl + asset('favicon.png'),
      email, telephone: '+' + whatsapp, ...(facebook ? { sameAs: [facebook] } : {})
    }, {
      '@type': 'WebSite', '@id': siteUrl + '/#website', url: siteUrl + '/', name: brand,
      alternateName: 'Machinery100', inLanguage: locales, publisher: organization
    });
  } else if (Object.hasOwn(catalog, key) || itemsById.has(key)) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbTrail(locale, key).map(([route, name], i) => ({
        '@type': 'ListItem', position: i + 1, name, item: siteUrl + pathFor(locale, route)
      }))
    });
  }
  if (!graph.length) return '';
  return '<script type="application/ld+json">' +
    JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c') + '</script>';
}

function head(locale, key, t) {
  const guide = catalogGuides[key];
  const title = (guide ? guide.seoTitle[locale] : t[key].seoTitle ?? t[key].title) + ' | ' + brand;
  const description = guide ? guide[locale][0] : t[key].seoDescription ?? t[key].description;
  let discovery = '<meta name="robots" content="noindex,nofollow">';
  if (siteUrl) {
    const canonical = siteUrl + pathFor(locale, key);
    const image = pageImage(locale, key, t);
    const og = { type: 'website', site_name: brand, title, description, url: canonical,
      ...(image ? { image: image.url, 'image:alt': image.alt } : {}) };
    discovery = '<link rel="canonical" href="' + canonical + '">' +
      alternateUrls(key).map(([lang, url]) => '<link rel="alternate" hreflang="' + lang + '" href="' + url + '">').join('') +
      '<meta name="robots" content="max-image-preview:large">' +
      Object.entries(og).map(([key, value]) => '<meta property="og:' + key + '" content="' + escapeHtml(value) + '">').join('') +
      structuredData(locale, key);
  }
  return '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escapeHtml(title) + '</title><meta name="description" content="' + escapeHtml(description) + '">' +
    discovery + '<link rel="icon" href="/assets/favicon.png">' + stylesheets +
    '<script src="/assets/site.js" type="module"></script>';
}

function sitemap() {
  const entries = siteUrl ? locales.flatMap((locale) => Object.keys(routes).map((key) => {
    const image = pageImage(locale, key, content[locale]);
    return '<url><loc>' + siteUrl + pathFor(locale, key) + '</loc>' +
      alternateUrls(key).map(([lang, url]) => '<xhtml:link rel="alternate" hreflang="' + lang + '" href="' + url + '"/>').join('') +
      (image ? '<image:image><image:loc>' + escapeHtml(image.url) + '</image:loc></image:image>' : '') + '</url>';
  })) : [];
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" ' +
    'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + entries.join('\n') + '\n</urlset>\n';
}

async function render() {
  await Promise.all([
    ...Object.values(capabilityImages).map(({ file }) => access(join(root, 'src/assets', file))),
    ...workshop.map(({ file }) => access(join(root, 'src/assets', file))),
    ...equipment.map(({ file }) => access(join(root, 'src/assets', file))),
    ...Object.values(manufacturingVideos).flatMap(({ file, poster }) =>
      [file, poster].map((name) => access(join(root, 'src/assets', name)))),
    ...entries.filter(({ imageUrl }) => localCatalogImage.test(imageUrl))
      .map(({ imageUrl }) => access(join(root, 'src', imageUrl.slice(1))))
  ]);
  await mkdir(dist, { recursive: true });
  await cp(join(root, 'src/assets'), join(dist, 'assets'), { recursive: true });

  for (const locale of locales) {
    const t = content[locale];
    for (const key of Object.keys(routes)) {
      const directory = join(dist, locale, routes[key]);
      await mkdir(directory, { recursive: true });
      const lookup = '<script type="application/json" id="inquiry-items">' +
        JSON.stringify(Object.fromEntries(entries.map((item) => [item.id, {
          name: item[locale], type: item.type, ...(item.numbered ? { code: item.id } : {})
        }])))
          .replaceAll('<', '\\u003c') + '</script>';
      const doc = '<!doctype html><html lang="' + locale + '"><head>' + head(locale, key, t) +
        '</head><body><a class="skip" href="#content">' + t.skip + '</a>' + header(locale, key, t) +
        '<main id="content" tabindex="-1">' + (pageRenderers[key]?.(locale, t) ?? guidePage(locale, itemsById.get(key), t)) +
        '</main>' + footer(locale, t) + contactDock(locale) + lookup + '</body></html>\n';
      await writeFile(join(directory, 'index.html'), doc);
    }
  }
  await writeFile(join(dist, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,follow"><meta http-equiv="refresh" content="0;url=/en/"><title>China Equipment Direct</title><p><a href="/en/">English</a> · <a lang="zh-CN" href="/zh-CN/">简体中文</a></p></html>\n');
  await writeFile(join(dist, '404.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' + stylesheets + '<title>Page not found | China Equipment Direct</title><main class="section wrap"><h1 class="heading-1">' + content.en.notFound + ' / ' + content['zh-CN'].notFound + '</h1><p><a href="/en/">Home</a> · <a lang="zh-CN" href="/zh-CN/">首页</a></p></main></html>\n');
  const robots = siteUrl ? 'User-agent: *\nAllow: /\nSitemap: ' + siteUrl + '/sitemap.xml\n' : 'User-agent: *\nDisallow: /\n';
  await writeFile(join(dist, 'robots.txt'), robots);
  await writeFile(join(dist, 'sitemap.xml'), sitemap());
  const assets = await readdir(join(dist, 'assets'), { recursive: true, withFileTypes: true });
  console.log('Built ' + locales.length * Object.keys(routes).length + ' pages into dist/ with ' + assets.filter((entry) => entry.isFile()).length + ' assets.');
}

await render();
