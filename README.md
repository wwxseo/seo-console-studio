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
  <p><a href="#快速体验">快速体验</a> · <a href="#自己部署">自己部署</a> · <a href="#界面截图">16 张截图</a> · <a href="#连接自己的站点">接入平台</a> · <a href="docs/API.md">32 项工具</a> · <a href="#star-趋势">Star 趋势</a></p>
</div>

![工作台总览，查看过去 28 天与上期的点击、展示、CTR、排名和分组趋势](docs/images/overview.png)

如果自然搜索点击下降了，先看哪些站点在跌，再定位到查询词和页面。展开关键词详情，检查排名变化、展示量和对应 URL。最后回到变更笔记，对照近期改版前后的数据。这些操作可以在一个工作台里完成。

- **自己保管历史**。用官方接口采集 Google Search Console、Bing Webmaster Tools 和 Yandex Webmaster 数据。日指标落到 SQLite，明细按时段存档，支持导出和迁移。
- **用同一套数据查报表、写脚本**。网页、REST API 和 MCP 共用分析逻辑。可以只查本地历史，也能在授权后读实时接口。
- **分开管理不同项目**。在头像菜单选择「添加账号 → 独立账号」，输入名称即可创建空白账号。站点列表、授权、历史、成员和应用密钥分别管理，不需要其他平台的账号。
- **按站点协作**。给成员分配可见站点，记录内容更新、实验、迁移和复盘日期。可撤销成员、分享链接和应用密钥。
- **独立启动**。无需 ChatGPT Sites、FuckSEO 账号、外部数据库或 AI 模型密钥。演示环境提供 6 个虚构站点。正式部署以空数据库启动。

> 文档全部截图来自本项目的演示模式。示例网址、账号、搜索词、流量和笔记均由 [演示程序](server/seed.ts) 生成。仓库不附带生产站点、登录凭据或用户历史。示例中的流量不代表任何真实网站的效果。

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
| `FSEO_API_KEY` | 可选的旧服务迁移接口 | 默认留空。只有明确需要读取旧账号时才配置 |

`npm run setup` 不会重写已有 `.env`。请用本机编辑器查看它，避免把文件内容打印到共享日志。更换 `SITE_VAULT_KEY` 前先安排迁移，单独替换会导致原有密文无法解密。

## 连接自己的站点

打开 **设置 → 数据中心**。首次使用先登记一个属性，再按需授权对应平台。站点地址请与平台验证的属性完全一致，例如 `https://www.example.com/` 或 `sc-domain:example.com`。域名属性和网址前缀属性应分别登记。

| 数据源 | 在工作台填写 | 可读数据 |
| --- | --- | --- |
| [Google Search Console](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) | 拥有该属性读取权的服务账号 JSON，或有效的 OAuth 访问令牌 | 查询词、页面、设备、国家、日期、站点地图及 [URL 索引检查](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) |
| [Bing Webmaster Tools](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) | 拥有已验证站点权限的 API Key | 搜索表现、页面和关键词、抓取、问题及站点地图 |
| [Yandex Webmaster](https://yandex.com/dev/webmaster/doc/en/concepts/getting-started) | 已验证站点的 OAuth 读取令牌 | [搜索表现](https://yandex.com/dev/webmaster/doc/en/reference/host-search-queries-history-all)、索引事件、外部链接和诊断 |
| Cloudflare、Google Merchant Center | 分别配置有权读取对应区域或商家账号的凭据 | 可用的爬虫访问统计和商品报表，取决于账户功能 |
| Resend | 邮件 API Key 和已验证发件人 | 按已配置的条件发送提醒。默认不发送邮件 |

**Google 接入步骤**

1. 在自己的 Google Cloud 项目启用 Search Console API。创建服务账号并按组织的密钥管理要求生成 JSON。
2. 在 Search Console 对应属性的「设置 → 用户和权限」中，把服务账号的 `client_email` 添加为有权读取数据的用户。只授予所需权限。
3. 回到数据中心，选择 Google Search Console，提交服务账号 JSON。工作台核对属性后保存加密凭据。短期测试也可使用访问令牌，令牌失效后需重新授权。
4. 选择已经出数的结束日，点击「一键采集已连接平台」。批量执行期间保持页面打开。查看每项任务的状态、行数和日期范围。
5. 需要分析内容衰退时，点「补采 12 个整月的页面数据」。需要精细筛选时，按日期补采匹配的维度组合。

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

| 用途 | 建议先采集 | 如何理解结果 |
| --- | --- | --- |
| 比较自然流量 | Google 每日表现，前后两期的查询词、页面、国家和设备 | 日总量与明细分组口径可能不同。用每日表现算总量 |
| 识别优化机会 | 查询词、查询词 × 页面 | 同词多页值得复核。先判断页面意图是否重叠，再决定是否合并 |
| 跟踪日排名 | 查询词 × 日期 | 用展示量加权计算平均排名。排名数值下降表示位置改善 |
| 复盘改版 | 每日表现，指定页面另需页面 × 日期 | 独立模式按已保存的日期取变更前后各最多 28 天，去掉变更当天。缺少完整样本时不计算变化 |
| 看季节性和衰退 | 过去 12 个整月的页面报表 | 将缺月和零点击分开看。先确认数据覆盖，再判断下滑 |
| 站点迁移 | 新旧属性、迁移日期、对应时段的页面或查询词 | 按相同窗口和前缀核对。只在有对应数据时比较 |
| 多语言分析 | 页面、国家 × 页面 | 路径分组可辅助判断语言目录的表现，不能代替实际语言和 canonical 检查 |

日序列按站点、平台数据集、搜索类型和日期保存。同维度同区间明细保留一个当前版本。含日期的明细支持拆分、拼接连续窗口。其他维度需要匹配采集区间。一个报表标记为 `partial` 或 `truncated` 时，说明有缺日、数据源限制或明细达到采集上限，不能按全量推断。

**按需在服务器采集**

除了网页按钮，管理员还可以在项目根目录执行一次采集。命令默认使用主账号已绑定的官方凭据。独立账号可通过 `--account` 指定。采集命令不使用迁移接口。先预览将要请求的窗口。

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

Docker 用户可在运行中的服务上执行 `docker compose exec studio npm run collect -- --site https://example.com/ --plan core`。命令顺序执行，遇到授权失败或限流时停止后续请求。没有预置定时任务。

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

MCP 使用 `/mcp`。在「设置 → MCP 服务」另建一枚应用密钥。两种密钥不能互换。32 项工具中有 3 项会写入数据，网址检查会使用平台配额，这 4 项都需要读写级别的应用密钥。

- [32 项工具的中文说明、REST 示例和 MCP 接入](docs/API.md)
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
- `FSEO_API_KEY` 仅用于选择性迁移和兼容。接入后，原账号的相关查询与写入可能由该接口处理。完成核对后可在数据中心切回独立模式。两种模式的写入不会自动双向同步。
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
