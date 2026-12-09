# China Equipment Direct

工程机械出海采购站。中英文页面覆盖首页、小微整机、属具、配件、合作工厂、交付与支持和联系询盘。

## 本地预览

需要 Node.js 20 或以上版本。项目无需安装第三方依赖，宝塔的 Yarn 一键安装可以直接读取仓库中的 `yarn.lock`。

```sh
npm run dev
```

浏览器打开 http://127.0.0.1:4173/ 。默认进入英文版，语言入口对应同一页面。更改内容后重新运行 `npm run build` 即可刷新预览。

预览默认只生成草稿和显示未配置提示。测试在线发送时，通过 `INQUIRY_API_URL` 指定模拟接口。

## 内容与询盘

- `src/content.mjs` 保存中英文页面文案。`src/catalog.json` 单独维护两种语言的品类，初始数据来自《01_产品类目清单》。品类编号用于搜索结果定位和双语询价预填，具体型号与供货条件由业务核实。
- 目录图片统一存放在 `src/assets/catalog/`。每个品类在 `src/catalog.json` 中以 `imageUrl` 指定展示地址，以 `imageSource` 记录图片出处。迁移到 OSS 时，上传图片、把 `imageUrl` 换成可公开访问的 HTTPS 地址并重新构建即可。整机、属具和配件共用这套字段。
- 叉车与仓储搬运品类的额定载重和工况参考项目的产品型谱与内部选型资料。配图为无品牌的设备类型示意图。旧目录条目标记为 `archived` 时，仍可识别已保存的询价单编号。
- 叉车与仓储搬运产品的询价编号沿用 `src/catalog.json` 的 `id`，以 `numbered` 标记。全电动托盘搬运车和步行式堆垛车在同一张卡中展示各供货规格的独立编号，由 `variantOf` 关联。品牌对照数据由项目在公开仓库之外维护。
- [首页生产加工能力来源](docs/manufacturing-capability-sources.md)记录抖音作品标题分析、新材料工艺和首页图片出处。
- `src/media.mjs` 保存设备与场地实拍的双语描述和出处。首屏小挖使用标明为示意图的 AI 生成图。首页车间近景来自 `IMG_4768.HEIC`。巡览短片选自 `IMG_4760.MOV` 和 `IMG_4759.MOV`。
- Manufacturing 页的叉车装运视频选自 `叉车/1.mp4` 的 00:05 至片尾，以及 `叉车/2.mp4` 的 00:08 至 00:20。两段按此顺序拼接，封面从成片截取。
- [生产设备相册](https://www.yanxuxz.com/case/1/)与[厂房环境相册](https://www.yanxuxz.com/case/3/)的选用图片均保存在 `src/assets/`，页面浏览时从本站加载。合作工厂照片的公开使用范围由业务方在上线前确认。
- 询盘表单支持直接提交和下载草稿。网站通过同源 `POST /api/inquiries` 转发到 Scylla Light 使用的 Java 询盘接口。返回符合约定的确认后清空表单，发送失败或结果未确认时保留输入。草稿和可选的邮件、WhatsApp 联系渠道仍可使用。

## 构建

```sh
npm run build
```

输出为 `dist/`。生产环境可运行 `npm start`，由 Node.js 同时提供页面和询盘接口。首次启动时若缺少 `dist/index.html`，会先自动构建。更新代码或公开配置后，请执行 `npm run build` 再重启。

宝塔 Node 项目请选择 Node.js 20 或以上版本，项目目录使用含 `package.json` 的仓库根目录，启动脚本选择 `start`。进程默认监听 `127.0.0.1:4173`，宝塔反代端口需与 `PORT` 一致。若现有 Nginx 直接托管 `dist/`，把同源路径 `/api/inquiries` 转发到 Node.js 进程即可。

构建时可提供以下公开信息。

| 变量 | 用途 |
| --- | --- |
| `SITE_URL` | 正式 HTTPS 站点来源，默认 `https://www.machinery100.com`，用于双语 canonical、hreflang 和 sitemap。 |
| `CONTACT_EMAIL` | 公开联系邮箱，默认 `machinery100.china@gmail.com`。 |
| `WHATSAPP_NUMBER` | 公开号码，含国家区号且仅数字，默认 `8618949813729`。 |
| `FACEBOOK_URL` | 官方 Facebook 主页的 HTTPS 链接，配置并构建后出现在全站悬浮联系菜单。 |

## 海外搜索收录

- `npm run dev` 生成禁止索引的本地预览。生产使用 `npm run build`，确认正式站的 `robots.txt` 允许抓取，并指向正式站的 `sitemap.xml`。
- 搜索标题与描述维护在 `src/content.mjs` 和 `src/catalog-guides.mjs`。目录卡片链接到有独立选型内容的指南，指南和目录的结构化面包屑与页面一致。站点地图包含中英文对应关系和主要图片。筛选参数和询盘预填参数归并到对应的目录或联系页。
- 正式地址统一为 `https://www.machinery100.com`。在宝塔为 `machinery100.com` 配置有效的 HTTPS 证书，并将裸域和 HTTP 版本永久重定向到 HTTPS 的 `www` 域名，保留路径及查询参数。Node 服务将根路径和 `index.html` 入口归并到正式页面。若 Nginx 直接托管静态文件，在 Nginx 配置相同跳转。
- 部署后在已验证的 Google Search Console 和 Bing Webmaster Tools 提交 `https://www.machinery100.com/sitemap.xml`，并用 Google 的网址检查验证首页、目录页和新增选型页的可抓取状态。

## 生产询盘配置

浏览器提交到同源 `/api/inquiries`，Node 校验表单并转发到 `https://q.scyllatech.cn/quant/machiapi/saveInquiry`。生产模式和官网的同源请求默认使用该地址，无需设置 Java 接口变量。本地预览可通过 `INQUIRY_API_URL` 指向模拟接口。也支持 `API_BASE_URL` 和旧部署的 `NEXT_PUBLIC_API_BASE_URL` 覆盖 Java 根地址。上游需要认证时，在 Node.js 进程环境设置 `INQUIRY_API_TOKEN`。

官网与生产构建默认使用 `https://www.machinery100.com`，切换正式域名时才需要设置 `SITE_URL`。宝塔使用 `npm start` 启动生产服务。反向代理应传递原站 Host、Origin 和 Sec-Fetch-Site，保留同源路径。浏览器明确发出跨源请求时接口返回 `403 origin`。例如 Node.js 使用默认端口时可配置：

```nginx
location = /api/inquiries {
    proxy_set_header Host $host;
    proxy_pass http://127.0.0.1:4173;
}
```

Java 侧接收 `name`、`email`、`phoneNumber`、`message`、`productId`。合并留言包含 `[Machinery100]`、目的地、采购类型和语言。选中的产品编号由 Node 核验并写入留言的 `Product codes` 行，销售可按编号查阅内部品牌对照 JSON。`productId` 留空。姓名、邮箱和电话限制为 64 字符，包含来源及采购上下文的完整留言限制为 1024 字符。


## 询价单及附件

生产默认在 Node 运行账号的 `~/.local/state/machinery100/inquiries` 自动创建私有归档目录。若运行环境已设置绝对路径的 `XDG_STATE_HOME`，则使用其下的 `machinery100/inquiries`。可通过 `INQUIRY_DATA_DIR` 指定已有的持久绝对路径，例如 `/var/lib/machinery100/inquiries`。该路径优先使用，需位于公开站点目录之外且对服务账号可写。遇到 `503 storage_unavailable` 时，检查 Node 日志里的归档错误和该路径的写入权限。

宝塔反代将 `client_max_body_size 11m;` 配置到询盘接口所在的 location。站内允许最多 3 个文件，单个 5 MB，合计 10 MB。本地预览测试归档时使用单独的 `INQUIRY_DATA_DIR`。

带清单或附件的询盘先保存为 `CED-<编号>/inquiry.json` 和原文件。存在附件时，Node 逐个以 multipart 的 `file` 字段上传至 `https://q.scyllatech.cn/quant/machiapi/upload?uploadPath=machinery100`。全部上传成功后，把返回的文件路径写入 `saveInquiry` 请求 JSON 的顶层 `memo` 字段，对应 Java `InquiryInfoDTO.memo`（备注）。单个附件保留 Java 返回的完整路径及查询参数，多个地址按逗号拼接为字符串。

Java 上传接口需服务端凭证。上传与保存接口同源时默认复用 `INQUIRY_API_TOKEN`，也可用 `INQUIRY_UPLOAD_API_TOKEN` 单独配置。测试时可用 `INQUIRY_UPLOAD_API_URL` 指向模拟接口，保存接口则通过 `INQUIRY_API_URL` 配置。清单或附件触发本地归档时，同一编号重试会复用已上传文件的链接。`notification.txt` 记录上传或保存状态，便于销售按编号跟进。

报价时可使用 [销售报价表](ops/quotation-template.csv)。每次更新保留原询盘号并递增报价版本。正式报价应逐项复核适配、数量、币种、贸易条件、交期与有效期。
