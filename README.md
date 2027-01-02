<div align="center">
  <img src="public/wordmark.svg" width="196" alt="SEO Studio">
  <h1>Search Console Studio</h1>
  <p>自托管的多站点 SEO 工作台 · 搜索趋势、访客行为与改动复盘</p>
  <p>Self-hosted search analytics for teams and AI agents. Explore traffic changes, inspect landing pages and review outcomes with local data.</p>
  <p><a href="https://github.com/wwxseo/seo-console-studio/releases/tag/v2.42.2">v2.42.2</a> · Node.js 24 · React · SQLite · <a href="LICENSE">MIT</a></p>
  <p><a href="#快速体验">快速体验</a> · <a href="#自己部署">自己部署</a> · <a href="#界面截图">31 张截图</a> · <a href="docs/MCP.md">MCP 手册</a> · <a href="docs/API.md">REST API</a> · <a href="docs/AI.md">AI quickstart</a></p>
</div>

[![演示站点过去 28 天的点击、展示、点击率、排名、对比曲线与主题分组](docs/images/overview.png)](docs/images/overview.png)

**哪篇文章的点击在下降？读完的人有没有继续看产品？上次改标题后发生了什么？** 选中一个站点，从查询词下钻到页面，再把搜索表现、访问路径和改动记录放在一起看。你也可以让支持 MCP 的 AI 使用同一批归档，给出证据和下一步检查建议。

工作台可接入 Google Search Console、Google Analytics 4、Bing Webmaster Tools、Yandex Webmaster、Cloudflare 和 Merchant Center。按需连接各平台。自托管版在本机保存历史，支持多个独立账号、按站点授权、导出和恢复。

## 快速体验

安装 [Node.js 24](https://nodejs.org/en/download)，在终端运行以下命令。

```bash
git clone https://github.com/wwxseo/seo-console-studio.git
cd seo-console-studio
npm ci
npm run demo
```

打开 [演示工作台](http://127.0.0.1:3471/app)，选择 `trailatlas.example`。演示使用 6 个虚构站点和内存数据库，免登录、禁用服务端出网。停止进程后数据清空。请只在本机使用，不要输入真实凭据。

| 想回答的问题 | 从这里开始 | 需要核对的证据 |
| --- | --- | --- |
| 哪些页面最值得更新？ | 内容衰退 → 页面明细 | 分开看点击和展示，检查最近是否在恢复 |
| 同一个词有几个页面在排？ | 排名机会 → 查询词详情 → 蚕食检测 | 核对实际 URL、搜索意图和语言，再决定是否合并 |
| 流量来自哪些市场？ | 语言分析 → 分组趋势 | 语言路径和访问国家分别统计 |
| 哪些访客有联系动作？ | 访客分析 → 实时访客 | 点击“当前在线”“AI 来源”“高意向”筛选，再看路径和事件。需先接入访客采集 |
| 改版后有没有改善？ | 笔记 → 网址时间线 → 策略效果 | 固定观察期，检查数据缺口、同期变更和对照样本 |

## 用 AI 做一次有依据的排查

**v2.42.0** 在「洞察 → 行动中心」按优先级查找待办，从任务、GA4 落地页、访客或笔记打开单页 360° 诊断。GA4 新增分时、交叉筛选与两套转化漏斗。笔记可记录假设，复盘时分别查看 GSC、GA4 和站内访客。参见 [更新记录](CHANGELOG.md) 与 [AI 接入流程](docs/AI.md#action-center-and-review-workflow)。

v2.41.0 新增五个只读工具、三个诊断模板，以及 `get_visitor_sources` 的引荐域名分组。五项诊断只读已保存的数据，不触发抓取、发信、提交网址或改写页面。旧版采集脚本仍可用。启用新的字段分类与校验原因请参阅 [行为采集升级说明](docs/OPERATIONS.md#行为采集升级)。

**连接步骤**　正式部署后，在“设置 → MCP 服务”创建只读应用密钥，用客户端的密钥管理器保存。第三方客户端连接 `https://studio.example.com/api/mcp`，把示例域名替换成自己的地址。自托管版也支持 `/mcp`。先调用 `tools/list` 和 `list_sites` 核对权限和站点标识。

> 请检查这个站点过去 28 天的表现。先说明哪些数据完整，再给出三项最值得检查的问题。每项附上网址、观测值、时间范围和验证指标。跳过 28 天内刚改过的页面。缺数据时说明缺什么，联系点击不要计为有效询盘。

| 工具 | 适合回答 | 使用时注意 |
| --- | --- | --- |
| [`get_site_digest`](docs/images/mcp-site-digest.png) | 哪些指标值得追查？ | 选择 7 或 28 天，先读各来源的覆盖与警告 |
| [`get_action_queue`](docs/images/mcp-action-queue.png) | 本周先检查哪些页面？ | P0 始终保留，其他页面任务默认避开 28 天观察期，到期复盘按笔记合并 |
| [`get_page_360`](docs/images/mcp-page-360.png) | 某页流量和转化的证据一致吗？ | 对照 GSC、GA4、访客、行为、索引和笔记，保留语言路径 |
| [`get_friction_sessions`](docs/images/mcp-friction-sessions.png) | 用户在哪一步遇到困难？ | 匿名步骤可提示表单校验、死点击和连续点击，不返回输入值 |
| [`get_note_reviews`](docs/images/mcp-note-reviews.png) | 有哪些改动到期该复盘？ | 查看前后窗口、可比样本和干扰因素，避免推断因果 |

支持 `prompts/list` 的客户端还可以选用 `weekly_action_review`、`page_360_audit` 、`note_retrospective` 和 `autonomous_optimization_flywheel`。通过读写权限使用 `record_note_review` 写回结论。自托管版完整目录共 **64 个 MCP 工具**，其中 **32 个 REST 通用工具**使用独立 API 密钥。两种密钥不能混用。连接实际可见范围取决于用户权限。

[给 AI 的英文操作指南](docs/AI.md) · [完整参数与 JSON 请求示例](docs/MCP.md) · [REST 调用与错误处理](docs/API.md)

## 自己部署

### 方式一 · Node.js

在上面的项目目录中执行。首次启动前用本机编辑器检查 `.env`，妥善保管管理员密码，单独备份 `SITE_VAULT_KEY`。

```bash
npm ci
npm run setup
npm run build
npm start
```

### 方式二 · Docker Compose

在已安装 Docker 和 Compose 的主机上进入项目根目录。首次部署先生成配置，再核对 `ADMIN_EMAIL` 和 `PUBLIC_ORIGIN`。已有配置的项目先做备份。

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/setup.mjs
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

访问 [本机工作台](http://127.0.0.1:3470/app)。正式实例从空数据库开始，用 `.env` 中的管理员账号登录，添加站点后再接入平台。Node 默认保存到 `data/studio.sqlite`，Compose 使用 `studio-data` 卷。远程部署请按 [HTTPS 与反向代理说明](docs/DEPLOY.md#使用自己的域名) 配置。

### 连接自己的站点

1. 在“数据中心”授权平台，确认选择的属性、域名与语言路径。参阅 [Google、Bing 与 Yandex 接入](docs/OPERATIONS.md#连接自己的站点)。
2. [首次采集](docs/OPERATIONS.md#全站采集) 后，使用相同日期和搜索类型对照平台原始报表。没有保存的历史明细无法由汇总值还原。
3. 如需访客、表单与热力图，按 [访客采集说明](docs/OPERATIONS.md#访客录像与热力图) 单独接入。先核对访问同意、内部流量排除和隐私设置。
4. 升级或迁移前，备份数据、配置和密钥，先在独立目录验证恢复。参阅 [部署与恢复](docs/DEPLOY.md) 和 [功能与运维手册](docs/OPERATIONS.md)。

## 界面截图

以下两张为 v2.42.0 的行动中心与 GA4 总览，使用本地模拟任务和示例报表。

![行动中心的任务、证据与策略统计](docs/images/action-center.png)

![GA4 八项指标与对比趋势](docs/images/ga4-overview.png)

以下为 v2.41.0 界面，点击图片可查看原图。搜索报表来自 [演示程序](server/seed.ts)，访客页使用独立模拟会话。仓库图片均不含生产站点数据。顶部总览和上表的五张 MCP 参数截图也包含在 31 张截图中。

<details>
<summary><b>多站点与搜索表现</b> · 4 张</summary>

| 按标签和趋势选择站点 | 比较各站点的点击涨跌 |
| --- | --- |
| [![按标签和趋势选择站点](docs/images/properties.png)](docs/images/properties.png) | [![比较各站点的点击涨跌](docs/images/portfolio.png)](docs/images/portfolio.png) |

| 按日期和对比周期筛选 | 查看 Bing 卡片与搜索趋势 |
| --- | --- |
| [![按日期和对比周期筛选](docs/images/date-compare.png)](docs/images/date-compare.png) | [![查看 Bing 卡片与搜索趋势](docs/images/bing.png)](docs/images/bing.png) |

</details>

<details open>
<summary><b>从流量变化定位到具体页面</b> · 8 张</summary>

| 按点击查看月度热力图 | 切换到展示量检查需求变化 |
| --- | --- |
| [![按点击查看月度热力图](docs/images/decay.png)](docs/images/decay.png) | [![切换到展示量检查需求变化](docs/images/decay-impressions.png)](docs/images/decay-impressions.png) |

| 查找有机会提高排名的词 | 展开查询词详情核对关联页面 |
| --- | --- |
| [![查找有机会提高排名的词](docs/images/opportunities.png)](docs/images/opportunities.png) | [![展开查询词详情核对关联页面](docs/images/query-detail.png)](docs/images/query-detail.png) |

| 跟踪关键词的排名分布 | 检查同一查询覆盖的多个页面 |
| --- | --- |
| [![跟踪关键词的排名分布](docs/images/tracking.png)](docs/images/tracking.png) | [![检查同一查询覆盖的多个页面](docs/images/cannibal.png)](docs/images/cannibal.png) |

| 对比不同语言路径的趋势 | 按预设和主题查看词组表现 |
| --- | --- |
| [![对比不同语言路径的趋势](docs/images/international.png)](docs/images/international.png) | [![按预设和主题查看词组表现](docs/images/groups.png)](docs/images/groups.png) |

</details>

<details>
<summary><b>访客和改动复盘</b> · 6 张</summary>

| 查看来源、访问路径和联系事件 | 点击 AI 来源缩小会话范围 |
| --- | --- |
| [![查看来源、访问路径和联系事件](docs/images/visitors.png)](docs/images/visitors.png) | [![点击 AI 来源缩小会话范围](docs/images/visitors-ai.png)](docs/images/visitors-ai.png) |

| 查看高意向会话 | 创建变更笔记并选定复盘日期 |
| --- | --- |
| [![查看高意向会话](docs/images/visitors-intent.png)](docs/images/visitors-intent.png) | [![创建变更笔记并选定复盘日期](docs/images/notes-editor.png)](docs/images/notes-editor.png) |

| 对照改动前后的点击变化 | 按网址回看多次改动 |
| --- | --- |
| [![对照改动前后的点击变化](docs/images/notes.png)](docs/images/notes.png) | [![按网址回看多次改动](docs/images/notes-timeline.png)](docs/images/notes-timeline.png) |

</details>

<details>
<summary><b>策略、数据和接口</b> · 4 张</summary>

| 比较不同策略的可比样本 | 筛选查询词和页面并导出 |
| --- | --- |
| [![比较不同策略的可比样本](docs/images/notes-strategy.png)](docs/images/notes-strategy.png) | [![筛选查询词和页面并导出](docs/images/export.png)](docs/images/export.png) |

| 管理数据连接和采集任务 | 在工具页运行只读站点列表 |
| --- | --- |
| [![管理数据连接和采集任务](docs/images/warehouse.png)](docs/images/warehouse.png) | [![在工具页运行只读站点列表](docs/images/tools.png)](docs/images/tools.png) |

</details>

<details>
<summary><b>手机端搜索表现</b> · 1 张</summary>

<p align="center"><a href="docs/images/mobile.png"><img width="320" src="docs/images/mobile.png" alt="手机端的四张搜索指标卡片及趋势图"></a></p>

</details>

## 给贡献者和代码助手

先读 [AI quickstart](docs/AI.md) 和 [安全约定](SECURITY.md)。自托管版由 Node.js 提供 HTTP 服务，SQLite 保存本地数据，React 渲染界面。提交前执行 `npm run check` 和 `npm test`。变更行为脚本时再执行 `npm run build:behavior`。

| 任务 | 代码入口 | 验证位置 |
| --- | --- | --- |
| 增加报表或指标 | [分析逻辑](lib/seo/) · [界面组件](components/console/) | [模拟数据](server/seed.ts) · [测试](tests/) |
| 修改诊断与排序 | [规则](lib/seo/ai-diagnostics.ts) · [搜索归档](lib/seo/ai-search.ts) · [访客](lib/seo/ai-audience.ts) | [单页和队列测试](tests/ai-phase2.test.cjs) |
| 修改 MCP 参数和说明 | [工具定义](lib/seo/mcp-reports.ts) · [证据说明](lib/seo/mcp-evidence.ts) · [手册生成器](lib/seo/mcp-guide.ts) | [授权与只读测试](tests/ai-phase1.test.cjs) · [MCP.md](docs/MCP.md) |
| 调整行为采集 | [浏览器脚本](examples/) · [服务端校验](lib/seo/behavior.ts) | [匿名信号测试](tests/ai-phase3.test.cjs) |
| 调整采集计划或存储 | [后台任务](server/) · [SQL 迁移](drizzle/) | [运维手册](docs/OPERATIONS.md) · [变更记录](CHANGELOG.md) |

请使用模拟数据复现问题。不要公开真实域名、查询词、日志、令牌、`.env`、访客标识、录屏或数据库。已授权的数据连接也应遵守站点范围和采集限制。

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
