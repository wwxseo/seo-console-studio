<div align="center">
  <img src="public/wordmark.svg" width="198" alt="SEO Studio">
  <h1>Search Console Studio</h1>
  <p><b>把多个网站的搜索表现、排名和变更记录放在自己的服务器上。</b></p>
  <p>
    <a href="https://github.com/wwxseo/seo-console-studio/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/wwxseo/seo-console-studio?style=flat-square&label=Stars&color=2459ee"></a>
    <a href="https://github.com/wwxseo/seo-console-studio"><img alt="主要语言" src="https://img.shields.io/github/languages/top/wwxseo/seo-console-studio?style=flat-square&color=3178c6"></a>
    <a href="#技术栈"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-38783a?style=flat-square"></a>
    <a href="#技术栈"><img alt="React 19" src="https://img.shields.io/badge/React-19-087ea4?style=flat-square"></a>
    <a href="#备份与迁移"><img alt="SQLite" src="https://img.shields.io/badge/SQLite-local-064e79?style=flat-square"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-161616?style=flat-square"></a>
  </p>
  <p><a href="#快速体验">快速体验</a> · <a href="#自己部署">自己部署</a> · <a href="#界面截图">16 张截图</a> · <a href="#连接自己的站点">接入平台</a> · <a href="#全站采集">全站采集</a> · <a href="docs/API.md">32 项工具</a> · <a href="#star-趋势">Star 趋势</a></p>
</div>

![工作台总览，查看过去 28 天与上期的点击、展示、CTR、排名和分组趋势](docs/images/overview.png)

如果自然搜索点击下降了，先看哪些站点在跌，再定位到查询词和页面。展开关键词详情，检查排名变化、展示量和对应 URL。最后回到变更笔记，对照近期改版前后的数据。这些操作可以在一个工作台里完成。

- **自己保管历史**。用官方接口采集 Google Search Console、Bing Webmaster Tools 和 Yandex Webmaster 数据。日指标落到 SQLite，明细按时段存档，支持导出和迁移。
- **用同一套数据查报表、写脚本**。网页、REST API 和 MCP 共用分析逻辑。可以只查本地历史，也能在授权后读实时接口。
- **分开管理不同项目**。在头像菜单选择「添加账号」，输入名称，点击「创建账号」即可获得一个空白账号。站点列表、授权、历史、成员和应用密钥分别管理，不需要其他平台的账号。
- **按站点协作**。给成员分配可见站点，记录内容更新、实验、迁移和复盘日期。可撤销成员、分享链接和应用密钥。
- **独立启动**。只需 Node.js 和本地存储。演示环境提供 6 个虚构站点。正式部署以空数据库启动。

> 文档全部截图来自本项目的演示模式。示例网址、账号、搜索词、流量和笔记均由 [演示程序](server/seed.ts) 生成。仓库不附带生产站点、登录凭据或用户历史。示例中的流量不代表任何真实网站的效果。

启用后台采集后，Yandex 搜索词和页面每天从[官方接口](https://yandex.ru/dev/webmaster/doc/ru/reference/host-query-analytics)滚动补采最近 14 天，按站点和日期加密保存。首次可在 Yandex 页点击「补采最近 14 天」。更长区间需要逐日积累，跟随日期查看或导出。关键词与页面分别统计，关联项来自最近一次快照。

Bing 历史明细每天检查 GetQueryStats 与 GetPageStats，按已验证站点隔离保存。可在 Bing 页点击「补采可用报告」导入接口当前可用的报告。热门明细通常按周更新，未上榜不代表没有流量。

同日补采保留未返回的历史条目，已返回的指标按新值更新。上一版加密快照保存于同账号的 @previous: 前缀下，解密时使用原键。定时邮件每天每种最多尝试三次，结果未知时先核对发件记录。

## 快速体验

安装 [Node.js 24](https://nodejs.org/en/download)，建议使用该系列最新补丁版本。克隆后直接运行演示。

```bash
git clone https://github.com/wwxseo/seo-console-studio.git
cd seo-console-studio
npm ci
npm run demo
```

打开 **[http://127.0.0.1:3471/app](http://127.0.0.1:3471/app)**，选择 `trailatlas.example`。第一次启动会生成 480 天的演示趋势。建议试试下面这条路径。

1. 打开「排名机会」，点一个查询词，看看哪些页面获得了点击。
2. 在「内容衰退」里查看过去 12 个整月的热力图，切换到展示量。
3. 打开「笔记」，展开变更前后对比，再到「MCP 工具」运行 `list_sites`。
4. 在「设置 → 数据中心」备份该演示站，试一次[恢复到新数据库](#备份与迁移)。

演示服务只监听本机回环地址，免登录，使用内存数据库并禁用服务端出网。用 `Ctrl+C` 停止后，演示数据丢弃。**不要把演示端口对外开放，也不要在演示页输入真实凭据。**

## 自己部署

### 方式一 · Docker Compose

以下命令适用于安装了 Docker 和 Compose 的 Linux 或 macOS 主机。请在项目根目录执行。第一条命令用临时 Node 容器生成本机专属配置，无需额外安装 Node。

```bash
git clone https://github.com/wwxseo/seo-console-studio.git
cd seo-console-studio
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/setup.mjs
# 首次启动前，用编辑器查看 .env 并按需修改 ADMIN_EMAIL 和 PUBLIC_ORIGIN
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

本机打开 **[http://127.0.0.1:3470/app](http://127.0.0.1:3470/app)**。使用 `.env` 中的 `ADMIN_EMAIL` 和 `ADMIN_PASSWORD` 登录。服务在容器内以普通用户运行，默认只把 3470 映射到宿主机回环地址。数据库保存在名为 `studio-data` 的 Compose 卷内。生产部署请使用 [HTTPS 反向代理](docs/DEPLOY.md#使用自己的域名)。

### 方式二 · Node.js

适用于 macOS、Linux 或 Windows。在已克隆的项目目录执行。已运行过演示的用户可复用依赖。

```bash
npm ci
npm run setup
npm run build
npm start
```

访问 [http://127.0.0.1:3470/app](http://127.0.0.1:3470/app)。首次启动会自动创建 `data/studio.sqlite` 并执行迁移。用 `Ctrl+C` 正常关闭，重新执行 `npm start` 后数据保留。

| 变量 | 作用 | 初次部署建议 |
| --- | --- | --- |
| `ADMIN_EMAIL` | 管理员登录名 | 默认 `admin@example.test`，可自行修改。登录不依赖邮件服务 |
| `ADMIN_PASSWORD` | 管理员密码 | 初始化时随机生成。自定义密码须为 16 至 256 个字符 |
| `SITE_VAULT_KEY` | 加密平台凭据和历史明细 | 随机生成的 32 字节密钥，使用 43 字符 Base64URL 编码。单独离线备份 |
| `PUBLIC_ORIGIN` | 浏览器实际打开的源地址 | 本机默认 `http://127.0.0.1:3470`。远程访问填完整 HTTPS 域名，不带路径 |
| `HOST`、`PORT` | Node 监听地址和端口 | 默认 `127.0.0.1` 和 `3470`。Compose 内部覆盖这两项 |
| `DATA_DIR` | 数据目录 | Node 默认 `./data`。Compose 使用 `/app/data` |
| `WEBMASTER_TUN_DNS` | 默认为 `0`，启用常规网络检查 | 仅限可信本机代理将官方域名解析到 `198.18.0.0/15` 时才设为 `1`。[查看限制](docs/DEPLOY.md#本机代理与网络) |

`npm run setup` 不会重写已有 `.env`。请用本机编辑器查看它，避免把文件内容打印到共享日志。更换 `SITE_VAULT_KEY` 前先安排迁移，单独替换会导致原有密文无法解密。

## 连接自己的站点

打开 **设置 → 数据中心**。首次使用先登记一个属性，再按需授权对应平台。站点地址请与平台验证的属性完全一致，例如 `https://www.example.com/` 或 `sc-domain:example.com`。域名属性和网址前缀属性应分别登记。

| 数据源 | 在工作台填写 | 可读数据 |
| --- | --- | --- |
| [Google Search Console](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) | 服务账号 JSON、只读 OAuth 续期 JSON 或短期访问令牌 | 查询词、页面、设备、国家、日期、站点地图及 [URL 索引检查](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) |
| [Bing Webmaster Tools](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) | 拥有已验证站点权限的 API Key | 搜索表现、页面和关键词、抓取、问题及站点地图 |
| [Yandex Webmaster](https://yandex.com/dev/webmaster/doc/en/concepts/getting-started) | 已验证站点的 OAuth 读取令牌 | [搜索表现](https://yandex.com/dev/webmaster/doc/en/reference/host-search-queries-history-all)、索引事件、外部链接和诊断 |
| Cloudflare、Google Merchant Center | 分别配置有权读取对应区域或商家账号的凭据 | 可用的爬虫访问统计和商品报表，取决于账户功能 |
| Gmail API | 自备桌面 OAuth 客户端和发信授权 | 每日异常提醒及每周报告 |
| Resend | 邮件 API Key 和已验证发件人 | 按已配置的条件发送提醒。默认不发送邮件 |

### Google 服务账号

1. 在自己的 Google Cloud 项目启用 Search Console API。创建服务账号并按组织的密钥管理要求生成 JSON。
2. 在 Search Console 对应属性的「设置 → 用户和权限」中，把服务账号的 `client_email` 添加为有权读取数据的用户。只授予所需权限。
3. 回到数据中心，选择 Google Search Console，提交服务账号 JSON。工作台核对属性后保存加密凭据。短期测试也可使用访问令牌，令牌失效后需重新授权。
4. 选择已经出数的结束日，点击「一键采集已连接平台」。批量执行期间保持页面打开。查看每项任务的状态、行数和日期范围。
5. 需要分析内容衰退时，点「补采 12 个整月的页面数据」。需要精细筛选时，按日期补采匹配的维度组合。

### Google OAuth 续期

有现成的只读 Google 授权时，可以直接选择「OAuth 续期」。先确认授权只包含 [Search Console 只读范围](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing)。若要获取可续期的凭据，需由用户完成 [Google 离线访问授权](https://developers.google.com/identity/protocols/oauth2/web-server#offline)。Google Cloud 下载的客户端配置一般只有客户端信息，完成授权并取得 `refresh_token` 后才能续期。

在自己控制的设备上准备一个 JSON 文件。下方各项仅说明格式，须替换成同一次授权对应的值。

```json
{
  "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com",
  "client_secret": "YOUR_CLIENT_SECRET",
  "refresh_token": "YOUR_REFRESH_TOKEN",
  "scope": "https://www.googleapis.com/auth/webmasters.readonly"
}
```

选择「只读 OAuth JSON 文件」，保存并确认看到「已直连 · 自动续期」。工作台核对换回的令牌权限，再读取目标属性。授权撤销、刷新令牌过期或权限不符时，需要重新连接。不要将 JSON 保存在源码目录或公开的静态文件目录。

### Bing 与 Yandex

1. 在 [Bing Webmaster Tools](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) 选择有权访问该站点的账号，在数据中心连接 Bing 并填写 API Key。先用搜索表现核对已出数日期，再看抓取和站点地图。
2. 在 [Yandex Webmaster](https://yandex.com/dev/webmaster/doc/en/concepts/getting-started) 确认站点已验证，用有权读取该站点的 OAuth 令牌连接。注意协议、子域和主机名。外链曲线只显示平台记录的变化日期。
3. 连接成功后，执行一次[全站采集](#全站采集)。将结果与相同属性、搜索类型和日期的官方报表对照。请分别比较各平台的指标，不要将三个平台的展示数当作去重用户数。

同一组授权覆盖多个属性时，可在目标站点选择已有连接。工作台会向平台再次核实目标属性的权限。**只在自己部署的工作台里配置密钥**，请勿把凭据贴在 GitHub Issue、截图或聊天记录中。

## 界面截图

下列图片可点击查看原图。点击数、展示量和平均排名都来自演示数据。

| 多站点概览 | 跨站表现与涨跌 |
| --- | --- |
| [![站点趋势卡片和标签筛选](docs/images/properties.png)](docs/images/properties.png) | [![按站点拆分本期与上期点击](docs/images/portfolio.png)](docs/images/portfolio.png) |
| **关键词排名追踪** | **排名机会** |
| [![关键词历史排名、对应页面和状态](docs/images/tracking.png)](docs/images/tracking.png) | [![寻找排名接近首页的关键词](docs/images/opportunities.png)](docs/images/opportunities.png) |
| **关键词详情** | **蚕食检测** |
| [![展开某个关键词的趋势和页面明细](docs/images/query-detail.png)](docs/images/query-detail.png) | [![一个查询对应的多个落地页](docs/images/cannibal.png)](docs/images/cannibal.png) |
| **内容衰退** | **语言分析** |
| [![逐页面逐月热力图](docs/images/decay.png)](docs/images/decay.png) | [![各语言目录的点击和趋势](docs/images/international.png)](docs/images/international.png) |
| **分组趋势** | **变更笔记** |
| [![按规则划分关键词和主题](docs/images/groups.png)](docs/images/groups.png) | [![记录变更并比较前后的指标](docs/images/notes.png)](docs/images/notes.png) |
| **Bing 搜索表现** | **导出数据** |
| [![读取已保存的 Bing 搜索表现](docs/images/bing.png)](docs/images/bing.png) | [![按查询词、页面和指标过滤后导出](docs/images/export.png)](docs/images/export.png) |
| **数据中心** | **MCP 工具调试** |
| [![授权、采集、备份和导入](docs/images/warehouse.png)](docs/images/warehouse.png) | [![站内运行 list_sites 的返回结果](docs/images/tools.png)](docs/images/tools.png) |

<details>
<summary>查看手机端的搜索表现</summary>

<p align="center"><img src="docs/images/mobile.png" width="320" alt="手机屏幕上的四项指标和趋势图"></p>

</details>

## 历史数据与分析

v1.5.0 在已连接 Google 的站点上，为工作台自动请求的常用报表加密保存服务端快照。每个账号最多保留 64 条，按站点、连接版本和查询条件隔离。普通命中限当天 6 小时内，过期结果仅可用于日趋势增量计算，快照写入时清理超过 7 天的条目。关闭浏览器后仍可复用。手动刷新、实时数据、共享访问和外部 API 不使用这些快照。

原有后台任务成功采集页面日数据且有剩余时间时，会尝试预读网页搜索的 28 天日趋势、总览、上一完整月及 90 天排名。预读会消耗额外的 Google API 配额，遇到错误即停止。连续的滚动日趋势按日期保留旧区间并重新查询最近 7 天，每周至少完整重查一次（以实际访问或预读为准）。历史缺失时改走完整查询。

独立工作台通过会话校验后，在同一浏览器的标签页之间复用加密的 GSC 查询、仪表盘、分组、历史基线和月度报表，最长 5 分钟。密钥仅保存在内存中。过期密文在后续读取或写入时清理。共享只读访问不使用该缓存。手动刷新会清理报表缓存。禁用本地存储时仍可在线查询。

内容衰退的月度结果另存于服务端，按账号、站点、数据源绑定、搜索类型和月份区分。刚结束的月份在月末后 5 天内缓存 5 分钟，之后最近完整月缓存 1 天，更早月份缓存 30 天。一次读取 12 个月分为 3 批，首次查询仍可能访问上游 12 次。

| 用途 | 建议先采集 | 如何理解结果 |
| --- | --- | --- |
| 比较自然流量 | Google 每日表现，前后两期的查询词、页面、国家和设备 | 日总量与明细分组口径可能不同。用每日表现算总量 |
| 识别优化机会 | 查询词、查询词 × 页面 | 同词多页值得复核。先判断页面意图是否重叠，再决定是否合并 |
| 跟踪日排名 | 查询词 × 日期 | 用展示量加权计算平均排名。排名数值下降表示位置改善 |
| 复盘改版 | 每日表现，指定页面另需页面 × 日期 | 按已保存的日期取变更前后各最多 28 天，去掉变更当天。缺少完整样本时不计算变化 |
| 看季节性和衰退 | 过去 12 个整月的页面报表 | 将缺月和零点击分开看。先确认数据覆盖，再判断下滑 |
| 站点迁移 | 新旧属性、迁移日期、对应时段的页面或查询词 | 按相同窗口和前缀核对。只在有对应数据时比较 |
| 多语言分析 | 页面、国家 × 页面 | 路径分组可辅助判断语言目录的表现，不能代替实际语言和 canonical 检查 |

日序列按站点、平台数据集、搜索类型和日期保存。同维度同区间明细保留一个当前版本。含日期的明细支持拆分、拼接连续窗口。其他维度需要匹配采集区间。一个报表标记为 `partial` 或 `truncated` 时，说明有缺日、数据源限制或明细达到采集上限，不能按全量推断。

## 全站采集

打开「设置 → 数据中心 → 全站采集」，先确认 Google、Bing、Yandex 的属性数量，点击「采集全部站点」。每完成一个数据集就保存一次进度。网页发起的采集需要保持页面打开，返回后可点「继续采集」。同一账号的网页和命令行共用进度。

在安装目录中也可以用命令行运行一次。请先完成构建，首次启动服务并连接平台。使用 Docker Compose 时，在命令前加 `docker compose exec -T studio`。

```bash
npm run refresh -- --status
npm run refresh
npm run refresh -- --retry
npm run refresh -- --account "示范项目"
```

- `--status` 只看进度。省略 `--account` 时使用主账号。没有可用连接时，状态为 `no_connections`。
- `npm run refresh` 处理当天未完成的项目。重复执行会跳过当日已完成的项目。需要重新采集指定时段时，使用下方的单站命令。
- `--retry` 重试允许重试的失败项，并继续处理未完成项。遇到 HTTP 429 时该平台暂停一小时。授权错误请先到数据中心核对连接。
- 日期按北京时间划分。默认统计到前天，重复采集近期数据以接收迟到的报表和修订。已存日期会按站点和数据集更新，窗口重叠时不能把行数直接相加。
- 命令只执行一轮。v1.2.0 正式服务默认在北京时间 09:00 起检查主账号，当天晚些启动也会补跑。每 5 分钟检查到期的邮件和未完成的任务。Demo 不启动后台任务。若已有外部调度，请在 .env 中设置 `STUDIO_BACKGROUND=0` 并重启。关闭浏览器不影响服务器，部署机器关机则暂停。需要全天运行时请部署在持续在线的服务器。
- Google 每日采集网页搜索，其他搜索类型可单独采集。独立子账号沿用手动或命令行采集。邮件需先配置 Gmail API 或 Resend，在每个站点确认收件人、每日波动提醒与周一报告。同站同类每天最多尝试一次，发送失败请检查设置中的错误提示。

### A/B 分析与浏览器扩展

在「A/B 测试」选择两组不重叠的页面，指定上线时间和缓冲期。净变化按实验组的前后变化减去对照组变化计算。预期曲线以对照组每日表现加基线差值估算。点击与展示使用日均，点击率与排名按展示加权。两期各至少 14 个有效配对日且估计方差非零时，按两期独立、期内 Bartlett HAC 近似计算 95% 区间与双尾 p 值。日序列存在缺口时不显示检验。基线相关不保证平行趋势，结果不能单独证明因果关系。

在「设置 → 浏览器插件」下载 ZIP，解压后在 Chrome 扩展管理中加载已解压的目录。保留一个已登录主账号的 /app 标签页，切换到已登记站点，点击扩展图标。仅在点击后读取去除参数和片段的当前地址，通过工作台标签页查询，扩展不保存令牌。更换部署域名后重新下载。

| 平台 | 每个已授权属性的采集范围 |
| --- | --- |
| Google | 网页搜索日指标 35 天，国家、设备各 28 天，逐日查询词、逐日页面各 7 天，后两项各最多 25,000 行 |
| Bing | 搜索表现 28 天，抓取 180 天 |
| Yandex | 搜索表现 90 天，索引和外链各 28 天，另取站点诊断。索引和外链每项最多读取 1,000 条样本 |

`complete` 是采集已结束的项目数。请另看 `failed` 和 `samples`。标记为 `empty` 时该次没有可保存的记录，`preserved` 表示保留了已有结果，`partial` 提示只取得部分数据。Yandex 索引事件和外链属于抽样数据，即使扩大窗口也可能拿不到全部明细。详见[状态与重试](docs/API.md#管理员采集进度)。

### 单站补采

除了网页按钮，管理员还可以在项目根目录执行一次采集。命令默认使用主账号已绑定的官方凭据。独立账号可通过 `--account` 指定。先预览将要请求的窗口。

```bash
npm run collect -- --site https://example.com/ --plan core --dry-run
npm run collect -- --site https://example.com/ --plan core
npm run collect -- --site https://example.com/ --source gsc --plan detail
npm run collect -- --site https://example.com/ --source gsc --plan months
# 在另一个已创建且已授权的独立账号中预览采集计划
npm run collect -- --account "示范项目" --site https://example.com/ --plan core --dry-run
```

| 参数 | 含义 |
| --- | --- |
| `--site` | 已登记的完整属性，支持 `sc-domain:example.com` |
| `--account` | 填写已启用独立账号的完整名称。省略时选择主账号。真实采集时检查账号、站点与授权 |
| `--source` | 指定 `gsc`、`bing` 或 `yandex`。默认 `all`，只采集已连接的平台 |
| `--end` | 最后一天，格式 `YYYY-MM-DD`，默认按 UTC+8 日历往前两天。应根据平台出数情况修改 |
| `--plan core` | Google 近 480 天日指标、两期 28 天明细和当期查询词 × 页面，另含已授权的 Bing 和 Yandex 报表 |
| `--plan detail` | Google 连续 8 周的逐日查询词与页面数据，按周划分 |
| `--plan months` | Google 过去 12 个完整自然月的页面数据 |
| `--dry-run` | 仅输出所选计划的请求范围，不访问平台，不打开数据库 |

Docker 用户可在运行中的服务上执行 `docker compose exec studio npm run collect -- --site https://example.com/ --plan core`。命令顺序执行，遇到授权失败或限流时停止后续请求。

## 备份与迁移

工作台提供三种备份用途。原始文件包含敏感业务数据，请保存在仓库外的受控目录。

| 需要做什么 | 应使用哪些文件 |
| --- | --- |
| 换机器，保留账号、权限和连接 | 正常停服，备份整个数据目录及单独保管的原始 `.env`。详见 [部署文档](docs/DEPLOY.md#整机备份与恢复) |
| 将已有历史导入另一套新工作台 | 在「数据中心」点击「备份此站全部搜索历史」，每个属性保存一份 `.jsonl`。恢复后重新授权平台 |
| 单独分析历史 | 将一份或多份 JSONL 转为新的分析用 SQLite，或在页面导出 CSV 和每日 JSON |

**从导出文件新建工作台**

在新安装的目录运行 `npm ci`、`npm run setup` 和 `npm run build`。在首次启动服务前执行以下命令。已经运行过服务时可将 `.env` 的 `DATA_DIR` 指向一个新目录。

```bash
npm run restore -- /secure/site-a.jsonl /secure/site-b.jsonl
npm start
```

恢复程序校验属性、日记录、窗口数量和压缩数据，在临时目录重建数据库，再用新安装的密钥加密明细。目标数据库已存在时会退出。支持迁移已备份的笔记、追踪词、主题、分组和对应编辑记录。工作台密码、平台令牌、成员权限和应用 Key 不在这类导出中。

**生成供分析工具使用的 SQLite**

```bash
npm run backup -- /secure/analysis.sqlite /secure/site-a.jsonl /secure/site-b.jsonl
```

`analysis.sqlite` 适合用 SQLite 客户端、Python 或 BI 工具读取，与运行中的 `studio.sqlite` 结构不同。例如按月读取 Google 网页搜索表现。

```sql
SELECT site, month, observed_days, clicks, impressions,
       round(ctr_pct, 2) AS ctr_pct, round(position, 2) AS position
FROM monthly
WHERE dataset = 'performance' AND channel = 'web'
ORDER BY site, month DESC;
```

`daily` 保存日序列，`windows` 是报表窗口，`search_rows` 是按窗口展开的明细，`properties` 保存工作记录。相同日期可能同时出现在多份窗口中。统计明细时先指定 `window_id`，避免重复计数。

## REST 与 MCP

进入「设置 → API」创建只读 REST 密钥，在客户端环境变量中保存为 `STUDIO_API_KEY`。调用站点列表的示例如下。

```bash
curl --fail-with-body -X POST http://127.0.0.1:3470/api/v1/tools/list_sites \
  -H "Authorization: Bearer $STUDIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

MCP 使用 `/mcp`。在「设置 → MCP 服务」另建一枚应用密钥。两种密钥不能互换。32 项通用工具中有 3 项会写入数据，网址检查会使用平台配额，这 4 项都需要读写级别的应用密钥。

MCP 另有两个私有笔记管理工具。使用应用密钥时需要在创建 MCP 读写密钥时勾选「允许删除与合并私有笔记」。已有密钥权限不变。

- [32 项通用工具的中文说明、REST 示例和 MCP 接入](docs/API.md)
- [本机工具结构](http://127.0.0.1:3470/api/v1/tools) · [本机 OpenAPI](http://127.0.0.1:3470/api/v1/openapi.json) · [本机客户端说明](http://127.0.0.1:3470/api/v1/llms.txt)

## 技术栈

| 部分 | 实现 |
| --- | --- |
| 主要语言 | TypeScript、TSX、CSS、SQL，配套 JavaScript 构建和测试脚本 |
| 前端 | React 19、Recharts、Lucide、cmdk，支持中英文界面 |
| 服务端 | Node.js 24、内置 HTTP 和 `node:sqlite`，单进程部署 |
| 数据 | SQLite 事务、WAL、分块压缩、服务端凭据与明细加密 |
| 交付 | esbuild、npm 锁文件、Dockerfile、Docker Compose |
| 开发验证 | TypeScript 类型检查、Node.js 测试运行器、真实本机 HTTP 回归测试 |

```text
app/                  网页入口、字体样式和布局
components/console/   仪表盘、报表、权限、连接和数据中心
components/public/    主题图谱与对比图谱
lib/seo/              平台适配、归档查询、分析计算、REST 和 MCP
server/               登录会话、SQLite 适配、采集、恢复与演示
drizzle/              按文件名顺序应用的 SQL 迁移
scripts/              配置、构建、查看者管理、健康检查、分析库转换
tests/                模拟平台响应和本机服务测试
docs/                 部署、接口和演示截图
```

本地修改后运行 `npm run check` 和 `npm test`。测试会重新构建，在临时目录启动独立服务，覆盖登录、重启、权限、REST、MCP、完整备份恢复和异常处理。外部平台测试使用模拟响应，不读取你的生产凭据。

## 功能边界与隐私

- 官方平台各自决定可用字段、留存期、权限和配额。授权前可以体验演示、导入已有历史，或使用站内笔记与分析。未采集的历史无法自动还原。
- Google URL 检查、最新站点地图、品牌分类、Cloudflare 和商家报表等按需联网。图谱和候选词功能可能请求 Wikipedia 或公开搜索建议，请勿把敏感资料用作查询词。
- 自 v1.1.0 起，三个搜索平台只走官方接口。曾经使用旧服务的用户请在升级前[核对已保存的数据并备份](docs/DEPLOY.md#升级)。
- 凭据和压缩明细使用服务端加密。日统计、部分工作记录、导出文件及配置仍需依靠系统目录权限和备份保护。不要向任何人公开数据目录、`.env` 或容器配置输出。
- 请参阅 [生产部署与故障排查](docs/DEPLOY.md) 和 [安全与贡献约定](SECURITY.md)。提交问题时用演示数据复现，删除账号、域名、查询词、密钥和原始日志。

## Star 趋势

[![GitHub 当前星标数](https://img.shields.io/github/stars/wwxseo/seo-console-studio?style=social)](https://github.com/wwxseo/seo-console-studio/stargazers)　[查看按日期变化的 Star History](https://www.star-history.com/#wwxseo/seo-console-studio&Date)

徽章显示仓库实际的 Star 数。下方的图表由 Star History 按公开记录生成，可能与实时数量有缓存差异。新仓库尚无星标时，图中没有增长曲线。

<details>
<summary>展开 Star 趋势图</summary>

<a href="https://www.star-history.com/#wwxseo/seo-console-studio&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wwxseo/seo-console-studio&amp;type=Date&amp;theme=dark">
    <img alt="Search Console Studio 的 GitHub Star 数随日期的变化" width="760" src="https://api.star-history.com/svg?repos=wwxseo/seo-console-studio&amp;type=Date">
  </picture>
</a>

</details>

## 许可

项目代码按 [MIT License](LICENSE) 发布。随项目分发的 Inter、IBM Plex Mono、Instrument Serif 字体遵循各自的 [SIL Open Font License](public/fonts)。第三方服务、名称和商标归各自所有。本项目是独立实现的社区工具。

### 邮件样式与授权期限

每日异常提醒和周报支持 HTML 与纯文本。点击、展示按相对变化显示，基数为零时显示新增数量。平均排名按位数显示，绿色向上表示排名改善。邮件预览和 EML 下载沿用同一版式。

服务端每次发送前使用刷新令牌换取短期访问令牌。外部应用在测试状态下申请 Gmail 发送权限时，刷新令牌通常只有 7 天有效期。正式版仍可能因撤销授权、修改密码、长期不用等原因失效。详情见 [Google OAuth 授权说明](https://developers.google.com/identity/protocols/oauth2#expiration)。切换到正式版后如旧授权失效，请重新生成授权文件并逐站确认。

### 使用 Gmail API 发送 SEO 提醒

1. 在自己的 Google Cloud 项目启用 Gmail API，配置 OAuth 同意屏幕，创建桌面应用客户端。若应用仍处于测试阶段，添加发信账号为测试用户。下载客户端 JSON 到仓库以外的个人目录。测试阶段授权可能短期失效，长期使用前请核对项目发布状态。
2. 在有浏览器的电脑上用 Node.js 运行下面的命令。请换成实际文件路径。macOS 自动打开浏览器，其他平台请在同一台机器打开终端显示的链接。选择发件账号，授予 [gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes) 权限。助手仅监听本机临时端口，20 分钟后超时，拒绝覆盖已有文件。

```sh
node scripts/gmail-authorize.mjs "$HOME/client_secret.json" "$HOME/gmail-grant.json"
```

3. 用 HTTPS 或本机回环地址登录自己的工作台。在设置的发件服务中选 Gmail API，填授权账号邮箱，导入生成的 gmail-grant.json 并保存。文件包含长期凭证，成功后从电脑删除或加密保管。不要提交到 Git、公开目录或问题反馈。
4. 逐站核对收件地址、监测对象与阈值，预览报告再试发，确认收到后开启每日异常提醒及每周报告。每天检查已追踪关键词、页面组与主题组，无异常时不发提醒。每周一独立发送周报。后台运行条件见每日采集说明。
5. 全账号共用一项发件配置。也可以选择 Resend，填写已验证域名的邮箱和发送密钥。更换后需要逐站重新确认。断开会删除本服务保存的发件配置，如需撤销 Google 授权请到 Google 账号管理第三方访问权限，留意同一项目下的其他授权。

## Google Analytics 4

在 Google Cloud 开启 Analytics Admin API 和 Analytics Data API，下载桌面应用 OAuth 客户端 JSON。在本机运行 `node scripts/ga4-authorize.mjs ~/client.json ~/ga4-readonly.json`，使用有权读取属性的账号同意单独的 `analytics.readonly` 权限。授权文件仅在自己的工作台导入，切勿提交到仓库。在已登记站点的「Google Analytics」输入数字属性 ID，选择授权文件并连接。断开会停止采集，归档仍加密保留。可在 Google 账号中撤销授权。

「补采全部历史」从属性创建日开始按最多 366 天分批查询到昨日。保持页面打开至结束。启用后台采集后每日复查最近 7 天，临近日期可能调整。同时按站点、属性、维度和月份压缩加密保存逐日明细。历史归档每次查看最多 480 天，缺失日期不会补零。实时和封闭漏斗按整个属性读取，漏斗顺序为 page_view → form_start → form_submit → generate_lead。其他报表按主机名筛选，按需查询 GA4。区间用户及会话以单独的区间报告为准。AI 引荐按已知来源域名识别。

MCP 新增只读 `get_ga4_report`，例如 `{"site_url":"https://example.org/","view":"seo"}`，可传 start_date 和 end_date，最多返回 500 行。联合分析去除查询参数，按路径匹配 GSC 网页搜索前 25,000 行和 GA4 google / organic。点击、会话及联系事件口径不同，不能按关键词归因或直接视为有效询盘。邮件设置可选 GA4，沿用点击变化阈值与最低基数。

### GA4 明细归档

「补采全部历史」会跳过已有明细日期。遇到中断可再次点击。每日任务复查最近 7 天，受限结果不会替换已有记录。打开「历史归档」选择维度，点击「核对明细覆盖」查看当期各维度有多少天已查询、返回空结果或尚未取得。实时快照仅从首次采集日起保存每天一次的最近 30 分钟。漏斗在属性范围内按日独立计算，无法恢复已超出留存范围的事件。不得把逐日用户相加当作区间去重人数。

调用 MCP `get_ga4_report` 时传 `detail` 读取归档，按 `offset` 每次最多取 500 行。可选 channels、sources、ai、aiPages、countries、languages、devices、landing、seo、events、funnel、realtime。seo 归档只包含 GA4 的 Google 自然搜索落地页，跨平台关联继续使用实时区间分析。

### 历史分析中心（v2.7.0）

实时访客明细新增历史分析中心。支持近 7、28、90 天、自定义日期、等长对比、国家与城市、落地页、页面流向、联系事件和访客质量。现有 MCP 新增 10 个只读工具，按账号与站点查询，不返回访客 IP，保留原始记录。展开面板后按需加载。详见 [访客工具](docs/API.md#访客历史)。

### 活跃时段（v2.6.0）

在实时访客明细展开「访客分析 → 活跃时段」，按所选日北京时间进站小时查看会话、意向和联系。绿色段为点击过 WhatsApp 的会话数，顶部为点击次数。历史仅记录点击标记的页面按至少一次显示。点击不代表询盘。先升级工作台，再更新访客片段，采集核心需提供页内累计动作。

### 来源诊断（v2.5.1）

在「实时访客明细 → 访客分析 → 来源诊断」查看依据和异常分组。识别率包含推测来源，可信度是规则分级，不代表实际概率。隐藏疑似机器人只影响当前视图和导出，短停留、直接访问、国家未知都不会单独触发标记。

升级访客片段后，允许分析时读取点击标记名称，不提交标记值。相同标签页、同源引荐、语言前缀外路径一致且间隔不超过 15 秒时可沿用缓存的首次来源。首次页面未运行脚本或浏览器未提供来源时无法恢复。服务端仅存自动化客户端提示，不存完整用户代理字符串。

### 进站来源（v2.5.0）

升级服务端后同步更新 `examples/studio-visitors.liquid`，保留自己的上报地址、安装 ID 和会话适配。首触对象可提供 referrer（仅主机名）、utmSource、utmMedium、clickIds 和 source。缺少来源时用 direct 表示无引荐的访问。采集需遵守用户同意状态，请勿在 UTM 中填写个人信息。

在「访客分析 → 进站来源」查看按会话首次上报归因的统计。优先使用 UTM，再看广告标识和来源域名。没有广告标记不能证明是自然流量。无法从直接访问还原未传递的来源。联系事件按页和类型去重，不能代表询盘。仅新增会话记录新依据，历史数据保留原分类。

### 实时访客定位（v2.4.1）

默认沿用浏览器定位。若已限制源站访问，且反向代理会清除外部传入的定位头，再用可信数据重写 CF-Connecting-IP、CF-IPCountry 和 CF-IPCity（可用百分号编码，缺失字段须删除），可将 VISIT_TRUSTED_PROXIES 设为直连代理的 IP 地址列表，以英文逗号分隔。无法保证这些条件时请留空。不要填访客地址。

服务端优先，浏览器可补充缺失字段。保存前将 IPv4 和 IPv6 分别截为 /24 和 /48 前缀。同一前缀可能对应不同访客。采集健康中的覆盖率表示新版会话中字段非空的比例，不能证明地理位置准确。历史会话不批量回填。

### 实时访客明细（v2.4.0）

展开「访客分析」查看所选日期及基础筛选中的访问深度、入口页续览率、相邻不同路径的流向、疑似机器人和采集健康。点击项目筛选明细和 CSV，顶部总览保留全日口径。重复打开计入浏览深度，跨路径另计。联系事件按会话去重，不能等同于询盘。

仅对 12 秒内至少 8 次浏览或 30 秒内连续 6 次打开相同路径的会话提示疑似机器人。定位缺失独立统计。仅有脱敏 IP 时不推断跨会话断链。所有诊断在工作台本地进行，不增加店铺请求、数据库字段或后台写入。已完全漏报的访问无法通过明细发现。


实时访客明细合并平台与终端图标，新增可调宽度的访问路径列。点击路径查看右侧时间线、页面可见时长、联系事件和来源依据，国家列仍可展开。 页面名称从路径推断，时间线按进入时间排列。来源依据仅适用于新版片段，无法追溯缺失数据。

新片段复用已有上下文的随机会话 ID（session.id、pages[].path 和 enteredAt），跨标签页依赖同源共享存储，缺少上下文则沿用核心快照 ID。来源按 UTM、广告点击标识、外部域名和直接访问判断，传递来源主机名、受限的 UTM 来源和媒介、广告平台标记及直接访问标志，不传完整引荐网址和广告 ID。

实时访客明细在终端和进站来源旁显示设备及平台图标，保留原始文字和来源分类。 图标随应用提供，无需请求第三方服务。

实时访客明细支持拖动表头右侧分隔线调整七列宽度，也可用左右方向键调整。当前浏览器记住列宽，点击「恢复默认列宽」可还原自动布局。

在「Google Analytics → GA4 实时概览」查看最近 30 分钟的属性汇总。点击「查看访客明细」可进入当前站点独立采集的会话列表。两处统计口径不同。

将 examples/studio-internal.liquid 中的 G-XXXXXXXXXX 改为实际 GA4 衡量 ID，放入主题 snippets 并在 layout/theme.liquid 的 head 开头、所有 Google 标签之前加入 `{% render 'studio-internal' %}`。同步更新下方访客片段。工作台「实时访客明细 → 采集设置 → 管理当前浏览器的内部访问」会在店铺打开本机设置。仅打开链接不会修改偏好。勾选后保存，在其他已打开的店铺标签页刷新。标记仅保存在该浏览器的店铺源，独立设备需分别设置。临时恢复仅适用于当前标签页，满 15 分钟后重新排除。清除站点数据会移除设置。历史不变。此方式覆盖同一页面的指定 Google 标签，独立沙箱、结账及服务端事件需另行验证。

先登记 HTTPS 根地址，在「实时访客明细 → 采集设置」启用接收。将 examples/studio-visitors.liquid 中的示例域名和 INSTALL_ID 替换为自部署地址和安装 ID，按已有跟踪脚本调整存储键与事件名。在主题副本的 body 结束前加入 `{% render 'studio-visitors' %}`。仅允许分析时发送，演示服务器禁用此入口。

示例适配已有采集器。由核心提供 `window.VisitCore.snapshot()`，按当前页面返回 {sid,pid,path,at,seconds,actions,device,geo}。sid、pid 为随机 UUID，at 为进入页面的毫秒时间戳，seconds 是页面累计可见秒数，actions 是事件名数组（whatsapp_click、email_click），device 为 Mobile、Desktop 或 Tablet，geo 可包含 countryCode、city、ip。未获得分析同意时返回 null。核心更新联系记录、切换可见性或离开页面时，在原通知入队之后用 `queueMicrotask(window.studioVisitUpdate)` 通知独立发送器（先判断回调存在）。不要传递通知地址、表单内容或完整通知。缺少页面记录不会上报。localStorage 的 lead_session_v1.firstTouch 提供 source、referrer、utmSource、utmMedium、clickIds，lead_visitor_v1.visitCount 提供访问次数。页面和会话 ID 不应包含个人资料。仅使用公开路径，排除账户、结账、查询参数和表单值。客户端将 IP 截断后再发送，另行检查反向代理访问日志及数据保留设置。

前台可见时约每分钟上报，工作台每 30 秒刷新，最近两分钟收到数据的会话计入在线。浏览两个不同产品、可见满三分钟或触发联系事件即标高意向，仅作筛选参考。每站每日约 5000 个会话，每会话最多 100 个页面，单页最长 30 分钟。按上海日期分桶，历史数据随库保存，当前无自动清理。屏蔽脚本、多标签、跨日和缺失同意均可能影响计数。

POST /api/visit 仅接收 2 KiB 内的上报，统一返回 204；在登录后查看列表确认入库。安装 ID 与 Origin 是公开的，请在代理层对此路径限流。浏览器提交的事件可伪造，不应用于计费或身份验证。暂停接收可保留历史；回滚时移除主题 render 行并恢复旧版工作台。

## Cloudflare 管理中心 v2.8.0

管理员可从平台 → Cloudflare 查看采集状态、运行记录、D1 归档和 Gmail 故障通知。爬虫分析仍使用单独的 Zone 只读授权。管理中心无需改变商店 DNS。

1. 为工作台与专用 Worker 配置相同的随机 STUDIO_CRON_SECRET（至少 40 字符），使用密钥存储。STUDIO_ORIGIN 指向工作台 HTTPS 源。勿提交任何密钥。仅启用一个采集调度器。
2. 准备专用 D1，执行 scripts/cloudflare/schema.sql，将其绑定为 Worker 的 DB。部署 scripts/cloudflare/worker.mjs，关闭公开路由。UTC Cron 分别设为 `0 1 * * *`、`10,25 1 * * *`、`2,7,12,17,22,27,32,37,42,47,52,57 * * * *`。第三项轮询手动任务，并在北京时间 09:00 后按日执行备份。首次连接会初始化，空库不会覆盖有效副本。失败约半小时后再试。
3. 通过签名 POST /api/daily-run 交换任务及密文。D1 容量为整库大小，读写统计仅计归档分片，不代表账单。按行号、采集时间与长度识别变更，回读校验密文，保留最近七个不同版本。仅含主账号 search_days、search_runs、search_windows。保管原 SITE_VAULT_KEY 与 STUDIO_OWNER_ID。使用 Wrangler 导出 studio_manifest 和 studio_archive 到隔离 SQLite 数据库后，在安全环境设置上述环境变量并执行 `node scripts/cloudflare/restore.mjs copy.sqlite recovered.json [revision]`（Node 24）。输出明文用于核验，禁止公开，不自动覆盖生产库。
4. 从工作台设置配置 Gmail 发件人。同类失败每日最多提醒管理员一次。Worker 停止、工作台失联或 Gmail 授权失效时通知可能无法送达。主账号 MCP 只读查询 get_cloudflare_status、get_cloudflare_runs、get_cloudflare_backup。回退时先恢复原 Worker 定时配置，再回退应用版本，保留独立归档。

### 访客可视化（v2.10.0）

进站来源双环联动，趋势支持六项指标与上期对照，周期对比新增差值、涨跌幅及日趋势。落地页新增转化散点图与样本提示，地区地图和时段热力图可切换指标。支持点击查看会话，保留桑基图和产品路径漏斗。

散点图按当前列表展示，不足 10 个会话标记为样本少。热力图按北京时间进站时段分组，空格代表无匹配记录。周期对比增加 daily，时段增加 slot_metrics，原 slots 保留。

桑基图按相邻页面展示跳转，绿色表示经过这条路径的会话中有联系事件。实时按跳转次数、历史按每条路径去重的会话数计算，节点为图中相连路径之和。漏斗同时展示占全部比例和上一步转化率。

展开访客分析或历史分析中心，切换图表与表格。点击来源、国家、路径和时段可查看对应数据。产品漏斗按会话统计进站、浏览产品、在产品页或其后发生联系，联系不等于有效询盘。历史时段按北京时间计算。地图仅在查看国家图表时加载本地简化底图（Natural Earth 1:110m，通过 world-atlas 转制），缺少的小区域可从排名进入。

### Cloudflare 可视化中心（v2.11.0）

Cloudflare 新增可视化运行概览、30 天任务日历、耗时与读写趋势、D1 记录分布及备份版本时间线。保留爬虫分析。

自托管用户请同步更新 scripts/cloudflare/worker.mjs，并启用 fetch_redirect_error 兼容标志。历史数据从实际采样开始，下载的版本信息不包含备份原文。

任务记录保留最近 240 次，日历统计其中近 30 天的采集、重试及邮件检查。读写量仅计归档分片，净增按相邻快照计算。恢复时按版本信息里的 revision 选择离线恢复点。

### WhatsApp 点击会话（v2.12.0）

在实时访客明细选择日期，勾选「仅看 WhatsApp 点击」。点击国家或进站来源可继续筛选，再点一次取消。展开国家旁的箭头查看逐页可见时间和绿色点击标记。导出 CSV 会附带点击次数和点击页面。国家与来源按会话统计，≥ 表示次数下限，点击不代表已发消息或有效询盘。

### 折叠侧边栏（v2.13.0）

桌面左侧导航支持折叠为图标栏，悬停查看名称，保留当前页高亮、分组和笔记提醒。使用 ⌘B 或 Ctrl+B 切换，当前浏览器记住选择。顶部导航与手机抽屉保持原样。

### 历史 WhatsApp 会话（v2.14.0）

历史分析中心新增「仅看 WhatsApp 点击」，支持近 7、28、90 天和自定义日期，与来源、地区、页面流向及会话明细联动。展开路径可查看每页可见时长和点击位置。 筛选以会话所属日期（北京时间）为准，每条最多展示 100 页。筛选后联系率仅针对已点击会话，不能用作全站转化率。

### 设备与国家（v2.16.0）

GSC 设备卡片用环形图展示各设备的点击占比，圆心显示总点击量。国家表格在名称前显示旗帜，无法识别的地区显示地球图标。点击圆环分段或设备行可筛选。

### 工作台动效（v2.15.0）

优化标签滑动、骨架屏、详情抽屉、筛选标签增删和按钮加载反馈。新增复制成功提示、表格排序过渡、提醒徽标和数字变化反馈，统一面板展开和菜单动效。 动效遵循系统的减少动态效果设置，无需安装额外运行时依赖。

### 蚕食检测（v2.16.1）

蚕食检测按查询词取全站总量，剔除页面锚点行，分语言、国家和设备核对竞争。新增风险分级、覆盖分类、四种每日趋势、历史点击率区间和主目标页。

- 网页端默认使用 90 天 GSC 查询词汇总，表内页面份额仅在达标的无锚点 URL 间计算。原始 MCP 初筛接口保持兼容。仅站点地图模式受该接口返回范围限制。GSC 可能省略长尾数据。
- 展开选择国家、设备和同语言对比页。目标页按账号和站点记录在当前浏览器。语言与意图按目录或子域初筛，需要人工核实。列表全站换主仅供参考，跨语言不合并比较。
- 每天至少两个候选各有 3 次展示且领先至少 1 位，连续两天才可计换主。按市场核对近 28 天和前 28 天，两期各至少有 14 天记录和 100 次展示。高风险要求同类页面、至少 7 天共同达标、6 对可比日期、换主至少 3 次且占比至少 25%，前期点击至少 10，近期展示保留至少 85%，点击下降至少 20% 且 CTR 下降。
- 仅在高风险且具备前 62 天同查询、同市场设备、相近排名的历史样本（至少 14 天、200 展示、10 点击）时，以历史 CTR 的 Wilson 区间乘近期展示再减实际点击，负数归零。仅为情景参考，无法证明因果关系。可信度按样本规模粗分。勿据此直接删除或合并页面。

### 内容衰退（v2.17.0）

上方保留 12 个自然月的热力图，可切换点击和展示。下方只分析点击，沿用热力图搜索、已导入的站点地图快照和语言筛选。默认比较最近 3 个完整月的首末月。6、12 个月窗口在末月前连续有记录的月份中，选择月均点击最高的相邻两月，两月点击之比不超过 2。没有合适组合时使用最近 3 个月的首月。较早月份尚无记录的新页面也能参与。跨月初结算时跳过未到数据截止日的月份。

- 默认基准不少于 5 次点击、最少流失 5 次，可调整流失门槛。有展示且零点击可比较，未返回记录、缺月和样本不足单列。上方热力图保留原来的空白显示规则。
- 跌幅达到 50% 为严重衰退。其余连续两次下跌、累计跌幅达到 20% 为持续衰退。其他跌幅达到 20% 为明显下降，10% 至不足 20% 为轻微下降。上一期跌幅达到 20% 且达到流失门槛、随后增长至少 10% 的页面优先列入回升观察。按流失量加权排序，严重衰退和突降乘 1.5，持续衰退乘 1.25，其他乘 1。
- 近 28 天与紧邻的前 28 天比较，站点需有最近连续 56 天的记录，跌幅达到 40% 且满足门槛触发预警。同比使用上一年同月。基准为两个月平均时，流失可能含半次点击，合计仅统计待排查页面相对各自基准的差值。
- 展开页面按需查询可比较的流失词，最多显示 5 项。匿名、未返回或被截断的词不能用于推算全部流失。排名、展示和点击率只提供排查线索，需结合搜索需求、收录和站内竞争核实原因。

`get_decay_map` 默认分析 3 个月，`baseline_months` 标识基准月份，`first_month_clicks` 表示基准月均点击。`clicks_lost` 和 `drop_pct` 为正向流失数和百分比，同时保留有符号的 `delta_clicks` 和 `delta_pct`。没有导入快照时返回 `not_configured` 并按全部页面分析。流失查询词由网页按需加载。

### GSC 小时视图（v2.22.0）

在 GSC 首页点 **24 小时**，或通过「更多日期」选择今天、昨天。直连 Google 的账号可用。近 24 小时从最新可用小时往前取 24 个时段，对比前 24 个时段。今天和昨天按浏览器本地日期、以小时起点归日，今天对比昨天相同时段。页面在前台每 15 分钟检查更新，Google 可能延迟或修订数据。

日视图按美国太平洋时间（PT）统计，默认包含最新数据，可切换为仅完整数据。短虚线为未定稿，浅色长虚线为对比期。缺失的时段留空，已上报的零仍为零。明细可能受 Google 返回行数限制。查询词变化、品牌分析、分享快照仍使用日视图。内容衰退等独立报告沿用原来的数据口径。

### GSC 与 Google Analytics 点阵图表

两个页面直接显示点阵图表。悬停小图，或用 Tab 聚焦卡片后按左右方向键，可同时查看四项指标在同一天或同一小时的数值。按 Esc 退出读数。卡片右上角实心圆表示已选中。曲线下的点阵会缓慢改变明暗，读数和曲线位置只随数据变化。卡片离开视口、页面进入后台或系统开启「减少动态效果」时，点阵会静止。

GSC 可同时选中多项指标，排名数字越小，曲线越高。Google Analytics 流量概览点击卡片可切换主图指标，趋势指标菜单保留其他指标。概览和历史归档的每日汇总按日期展示，虚线代表对比期。缺失日期留空，保留真实零值，明细和导出仍只包含实际返回的记录。

GA4 卡片取自整个区间的汇总。开启比较时额外读取对比期的区间汇总，避免将多天的活跃用户重复相加。对比期为零或缺少汇总时，变化百分比显示为「—」。关闭比较后只展示本期。

### Bing、Yandex 和 Cloudflare 点阵图表

Bing 和 Yandex 的搜索卡片可切换主图指标。Bingbot 抓取趋势保留每日值与移动平均线。Yandex 可切换在搜页数、新增与移除、抓取状态码，并查看外链历史。悬停卡片小图或聚焦后按左右方向键可联动查看同日读数，按 Esc 退出。

Cloudflare 运行概览、Workers、D1 数据库、备份中心和爬虫分析直接显示点阵效果。运维卡片按北京时间归集近 30 天的可用记录，同日多次采集取最新有效快照。爬虫访问按 UTC 自然日统计，4xx 单独计数，未返回的日期留空。仅有当前状态的卡片使用点阵底纹，不绘制推测的趋势。

### GSC 快捷筛选（v2.25.0）

- 顶栏可直接切换 24 小时、7 天、28 天、3 个月，保留兼容的维度条件。更多日期沿用原来的 14 天、6/12/16 个月、日历区间以及自定义选项。月预设仍分别按 90、180、365、480 天计算。
- 点击比较按钮选择范围和比较方式。近 24 小时可对比前 24 小时，或将每个小时向前移动 168 小时与上周对齐。夏令时切换时本地钟点可能相差 1 小时。超出可读取的 10 天时保留本期并提示。按日 7 天、28 天、3 个月可对比上期或去年同期，6 个月可对比上期。自定义对比先选择本期，点击「下一步」后选择对比期，再点「应用」生效。
- 搜索类型和筛选条件各有独立入口。清空只移除维度条件，重置将恢复网页搜索、28 天、对比上期和包含最新数据，保留当前站点。小时视图的缺失时段留空，最新数据可能修订。

### 采集与通知流程（v2.25.1）

在主账号的 Cloudflare 管理中心打开「运行概览」。点选 GSC、Bing、Yandex 或已绑定的 GA4 可查看当天各平台的任务数。Workers 显示心跳，Studio 汇总采集结果。点选 D1 或 Gmail 可查看备份或告警详情。

- 浅灰蓝光束每 5 秒缓慢流过一次，仅表示空闲连线。任务执行时显示明亮的蓝色快光束。成功后先显示一次绿色光束，再恢复慢速流动。橙色表示警告，红色表示失败。请以节点文字为准。
- 未连接、未配置、告警异常或 Worker 心跳超时的线路不播放空闲动画。系统开启「减少动态效果」时保留状态文字和静态连线。
- Gmail 的「已配置」表示已保存发件人配置。告警发送记录超过两分钟仍没有结果时显示「待确认」。点击节点只查看状态，不会触发采集、备份或发送邮件。
- 数据沿用北京时间和工作台范围。页面在前台时每 90 秒更新一次，可手动刷新。短任务可能直接显示最终结果。

### 排名追踪（v2.23.0）

- 在排名追踪顶部选择时间、国家、设备和已有关键词分组。概览统计当前筛选和搜索范围内的词数，Top 10 包含 Top 3，点击卡片可进一步筛选。日历以 GSC 日期为准，默认用站点最近有已结算数据的一天作终点。超过 240 天或可用历史不足时不显示上期比较。
- 排名来自 GSC 有展示记录的平均位置。趋势缺日留空，周一至周日和自然月按展示加权。最近最多 28 天展示少于 10 或有效日不足 3 天会提示样本不足，少于 50 或有效日不足 7 天会提示低样本。有效日门槛不超过选定天数。跨期提醒还要求上期至少 50 次展示。
- 点击关键词或靶标进入详情，可保存或清空目标页。设置按账号与属性独立保存，原追踪清单不变。点击数相同时以展示数选主页面。多个网址各占至少 25% 页面展示且合计展示达到 50 时提示复查。时间重叠、页面更替与排名变化只提供排查线索。
- 单站读取 `get_rank_tracking` 可传 `insights: true`、`limit: 1000`、`days: 28`、`country: "usa"`、`device: "MOBILE"`，也可用 `months`（6 或 12）替代天数。`end_date` 使用 YYYY-MM-DD。日序列依次为日期、排名、点击、展示。切换历史模式需要先采集对应维度。

### 日期选择器（v2.20.1）

- 日期选择器按翻月方向滑动，选中日期以圆形标记轻弹。系统开启减少动态效果后会关闭动画。
- 在「自定义范围」或「自定义对比」中，点一天即可应用单日，点两天可跨月、跨年选择，先后顺序不限。支持手动输入日期和键盘选日，保留原有快捷范围、日期限制和数据统计口径。
- 使用方向键按日或按周移动，Page Up / Page Down 翻月，回车选中。范围和对比均在点击「应用」后生效。

### 近期正在恢复（v2.20.0）

- 在 3、6、12 个月视图中，先按月度规则和最少流失量找出衰退页，再比较同一网址最新 28 天与紧邻的前 28 天。站点须有连续 56 天已结算记录，两期页面均须有展示。点击增加即标记「近期正在恢复」，增加 1–2 次时提示继续观察。前期零点击只显示次数，不计算增长百分比。
- 恢复页保留原月度等级和历史流失数据，从「待排查」和对应的流失合计中移出。月度分组与近期恢复筛选有重叠。点击持平或下降、缺少任一期记录时不移出。月度回升与近 28 天突降仍独立计算。
- 单站 `get_decay_map` 的 `declining_pages` 保留历史 `status` 和 `historical_priority`。近期恢复时 `recent_status` 为 `recently_recovering`，`priority` 为 0。返回两期范围 `recent_periods`、数据状态 `recent_data_status` 和每页的 `previous_28d_clicks`、`clicks_28d`、`delta_28d_clicks`、`change_28d_pct`。近期数据不可用时保留月度结果。
- `recent_recovering_count`、`review_count`、`review_clicks_lost` 按分页前结果统计。历史总数、历史流失量和多站点月报口径不变。

### D1 容量监测（v2.18.0）

D1 容量改为自动识别 Workers 套餐，新增单库剩余空间、预计可用天数和 Gmail 分级预警，取消手动填写。

预警阈值为 70%、85%、95%。需在独立 Worker 配置 Billing Read，未授权或套餐不明确时不推测额度。

部署 scripts/cloudflare/worker.mjs，为 Worker 设置与 D1 相同账号的 CF_ACCOUNT_ID 和仅限该账号 Billing Read 的密钥 CF_BILLING_TOKEN（使用 wrangler secret put，不写入配置文件）。每六小时查询一次 /accounts/{account_id}/subscriptions，仅回传套餐类别或失败状态。标准 Free 单库 500 MB，Paid 单库 10 GB，按十进制计算。无法识别、权限异常或超过 24 小时未同步时暂停额度判断。最近 30 天至少 3 个有效日期，按首尾容量净增与实际日期间距估算。无净增长不报天数。同级持续超限不重复发送，跨级取最高档，同日同档最多一次。仅通知已配置 Gmail 的管理员。回退先恢复旧 Worker 再恢复应用，不更改 D1 表。


### 索引监控与内容衰退（v2.19.0）

- 已发现按历史记录、单页检查和同步队列的 URL 去重。待检查单列。索引率以结果明确的 URL 为分母，状态不明或检查出错不算未索引。Google 明确返回“未知此 URL”算未索引。快照汇总各页最近一次检查，不能推断整站同日收录。早期快照仅存颜色时不补造原因。
- 同一 URL 两次明确结果发生变化才记录掉索引或转入索引，显示最近 30 天内最后一次观察到的变化。首次发现不计增长。持续未索引要求至少两次未索引结果相隔 14 天，结果不明中断连续期。超过 7 天未检查或缺少日期时提醒复查。
- 状态与原因筛选同步影响趋势图和表格。语言前缀与页面类型作用于概览和明细，预警作用于明细。掉索引页面优先展示近 28 天 Web 搜索点击较多的 URL，未返回的行不假设为零。点击明细可定位同一 URL 的内容衰退分析。展开衰退行可查看最近保存的索引结果，不发起新的 Google URL 检查。
- 轮转默认关闭，已有开关和限额不变。手动检查和自动轮转共用每站每日 1,800 次的站内上限，按北京时间重置。启用后台仅检查已有记录和已同步队列中的 URL。仍需主动同步新增网址。每批最多 10 个，多站点轮流执行，实际次数受授权、服务可用性及上游配额限制。
- 正式服务的主账号后台进程每分钟检查一次到期任务。Demo、关闭后台任务或停止服务时不会自动在后台轮转。打开相应页面可继续轮转。

### 笔记与策略复盘（v2.26.0）

笔记「变化」列的空心点是前期点击总数，实心点是后期总数，虚线标出起点。以 D+14 为例，每向右移动一天就移除最早一天的点击、加入后期一天的点击，始终统计 14 个观察日，跳过变更日。折线按行缩放，跨行比较请看百分比。无逐日记录或记录与快照不一致时，只连接两期总数。缺少可比数据时显示「—」。折线不额外请求 Google 数据，也不改变复盘结论。

- 独立站点按当前账号、站点与笔记编号保存复盘信息。原文、共享设置、回收站和仪表盘对比继续可用。按标题推断类型，按网址前缀识别语言，均为辅助信息。可修正变更类型、项目和关键词。项目折叠只改变显示。历史上仅展开过的到期记录会重新出现，完成或延后后更新提醒。
- 系统在打开笔记及已有后台任务轮询时按站点分批检查本地归档，在变更后第 3、7、14、28、56、90 天形成前后等长快照，跳过变更日。日期或网址集合改变后重新计算。完整快照优先保留，缺日或截断时不补零。补查只请求所选笔记的日期和网址，需要可用的搜索数据源。日趋势与外部指标按需读取，可能使用平台额度。
- 顶部按最新可用对比的实际点击次数分为增长、下降、持平，剩余笔记归入观察中。到期待复盘是独立提醒。列表按显示的涨跌幅分级，绝对值不足 10% 为基本稳定，10% 至不足 30% 为有所增长或下降，达到 30% 为明显增长或下降。例子中若从 100 次增至 104 次，顶部计作增长，列表显示基本稳定。前期为零或缺少数据时不计算百分比，新页保留首次展示和点击。
- 数据参考性按观察时长和样本量分级。D+28 或更长且两期各至少 100 次点击为高。其余达到 D+7、前期至少 10 次且至少一期达到 30 次为中，其他可比笔记为低。这个分级不能证明因果关系。点击表现独立于 CTR、实测指标和同期干扰，展开查看每个节点的日期、依据和重叠事件。转化入口需核对转化率与有效询盘，联系点击不能代替询盘。
- 全站或相同网址的同期改动、更新日历、已观察到的索引丢失、目标词竞争或手动确认的关键词蚕食会提示干扰。参考页来自有记录的候选集合，需语言和一级目录一致、28 天基线点击差异不超过 30%、期间无已知改动。缺少合适对象时不推算。URL 时间线支持 90、180 和 365 天。GA4 以当前选择的落地页或站点为范围，实时访客标明当日查询范围。
- 策略效果按当前筛选汇总，可使用最新可用节点或固定 D+3、7、14、28、56、90。可比笔记包括未复盘、样本小及有干扰的记录。增长占比为增长笔记数除以可比数，平均增减取每条后期与前期点击差值的算术平均，变化中位数按百分比计算。不同观察期和重叠范围不宜直接相加。跨策略比较建议统一节点。页数仅取指定网址的独立可比记录，批量笔记只用完整的逐页归档，排除和已存快照不符的批次。同一策略下同一网址按最新可比笔记计一次。全站笔记不折算为页数。
- 升级复用已有存储，无需修改数据库结构。回退时恢复上一应用版本，保留数据目录和复盘记录。旧版不显示新增字段。
