# REST API 和 MCP

自托管版 MCP 完整目录共 58 项，包含 32 项 [REST 通用工具](../lib/seo/schema.json) 和 26 项扩展工具。请参阅 [完整 MCP 手册](MCP.md)。应用密钥实际可用的工具以授权后的 `tools/list` 为准。这里用本机正式部署的默认地址举例。远程部署时请替换为自己的 HTTPS 域名。

## 先验证访问

1. 使用管理员账号登录，进入「设置 → API」，创建一枚短期只读 Key。完整值只在创建时返回一次。
2. 把这枚密钥放到当前终端的 `STUDIO_API_KEY` 环境变量。不要把密钥写入 URL、仓库或截图。
3. 运行站点列表，复制返回的 `site_url` 作为下一条请求的属性名。

```bash
BASE=http://127.0.0.1:3470
curl --fail-with-body -sS -X POST "$BASE/api/v1/tools/list_sites" \
  -H "Authorization: Bearer $STUDIO_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

新安装如果返回空列表，先在数据中心登记属性。使用下列接口查看机器可读的参数、枚举、必填字段和默认值。

| 请求 | 返回 |
| --- | --- |
| `GET /api/v1/tools` | REST 通用工具和参数 Schema |
| `GET /api/v1/mcp.md` | MCP 使用手册 |
| `GET /api/v1/mcp-tools` | 完整 MCP 工具目录和参数 Schema，不代表授权 |
| `GET /api/v1/openapi.json` | OpenAPI 文档 |
| `GET /api/v1/llms.txt` | 面向客户端的快速说明 |
| `POST /api/v1/tools/{tool_name}` | 当前工具结果，需要 REST 专用 Bearer 令牌 |
| `POST /mcp` | JSON-RPC 请求。调用工具时使用 MCP 专用 Bearer 令牌 |
| `GET /healthz` | 服务进程健康检查 |

## 读取每日数据

```bash
curl --fail-with-body -sS -X POST "$BASE/api/v1/tools/query_gsc" \
  -H "Authorization: Bearer $STUDIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"site_url":"https://example.com/","days":28,"dimensions":["date"],"search_type":"web","row_limit":100}'
```

`days` 表示连续天数。如果要复现一份历史分析，建议传 `start_date` 和 `end_date`，并去掉 `days`。日期为 `YYYY-MM-DD`，包括首尾。属性、渠道、维度、日期范围决定命中的历史窗口。查询词与页面同时出现时需要相应组合明细。

```json
{
  "site_url": "https://example.com/",
  "start_date": "2026-02-01",
  "end_date": "2026-02-28",
  "dimensions": ["query", "page"],
  "dimension_filter_groups": [
    {"groupType": "and", "filters": [{"dimension": "page", "operator": "contains", "expression": "/guides/"}]}
  ],
  "row_limit": 1000,
  "start_row": 0
}
```

- 分页时把 `start_row` 增加本页实际行数。遇到 `has_more=false` 或空页时结束。若 `truncated=true`，说明源数据或已保存的窗口可能不完整。
- `ctr` 的单位为百分比。按多个日期汇总时，使用总点击数除以总展示数计算。平均排名按有排名记录的展示量加权。
- 本地历史按最终数据和默认聚合方式保存。需要其他聚合方式、最新未确定数据或新维度时，请先直连对应平台。
- 读到 `partial_failure`、`unavailable_sites` 或缺失日期时保留提示。不要在报表里把缺失值填成零。

## 工具目录

| 工具 | 用途 |
| --- | --- |
| `get_dashboard` | 汇总单站搜索表现，对比相邻等长时段，列出查询词、页面、国家和设备的变化。 |
| `get_decay_map` | 默认查看近 3 个完整月，按加权流失量排序。保留月度分级和历史流失量，另列近期恢复状态、两期点击和待排查合计，缺记录不判恢复。详见 README 的内容衰退说明。 |
| `get_query_changes` | 对照前后两个时段的查询词，按点击增减定位流量来源。 |
| `list_sites` | 列出当前账号的属性标识。调用其他工具时原样传入返回的 `site_url`。 |
| `get_portfolio_summary` | 按指定站点或标签汇总搜索指标，可按点击量或变化排序。 |
| `get_portfolio_rank_tracking` | 集中查看多个站点的追踪词及其排名变化。 |
| `get_portfolio_notes` | 跨站读取笔记和到期提醒，可选读取前后指标。 |
| `get_portfolio_decay_overview` | 逐站查找流量衰退页面，按站点和页面数限制返回规模。 |
| `get_site_sparkline` | 读取单个站点的逐日搜索表现，适用于站点列表中的小型趋势图。 |
| `get_core_update_impact` | 比较指定 Google 更新前后的等长时间窗，排除更新执行期间。结果用于观察时间关联。 |
| `get_query_counting` | 按排名区间统计有搜索表现的查询词或页面数量，受可用明细范围限制。 |
| `get_international_seo` | 按语言路径聚合页面，查看国际站点的搜索表现。 |
| `get_cannibalization` | 找出同一查询词下多个 URL 同时获得展示的情形，供进一步判断搜索意图。 |
| `get_page_detail` | 读取某一页面的趋势及相关搜索词，使用完整页面 URL。 |
| `get_query_detail` | 查看指定搜索词的点击、展示、排名及对应页面。 |
| `get_striking_distance` | 按排名区间和最小展示数筛选有优化空间的查询词。 |
| `get_rank_tracking` | 查看已加入追踪列表的关键词、历史排名和变化状态。 |
| `get_migration_compare` | 按迁移日期对照旧属性和新属性，按页面或搜索词找出表现变化。 |
| `get_new_pages` | 找出当前有搜索记录且基线内未出现的页面。这一日期不代表发布日期。 |
| `get_segment_trends` | 按已有的查询词或页面分组计算指标，支持逐日对照。 |
| `get_notes` | 读取站点变更笔记。独立模式可用已采集的日数据比较变更前后，排除变更当天。 |
| `inspect_urls` | 调用已授权的 Google 索引检查接口读取 URL 状态。会消耗额度，工作台令牌须有写入权限。 |
| `get_bing_search` | 查看 Bing 的搜索表现和可用的查询词、页面明细。仅有日记录时返回趋势。 |
| `get_bing_crawl` | 查看 Bing 抓取统计、错误和站点地图。 |
| `get_yandex_links` | 查看 Yandex 记录的外部链接和历史变化。 |
| `get_yandex_indexing` | 查看 Yandex 的索引变化，支持筛选进入或退出搜索的事件。 |
| `get_yandex_diagnostics` | 读取 Yandex 网站诊断，按问题级别过滤。 |
| `create_note` | 在选定站点创建一条变更笔记，可限定页面并设置回看日期。写入前确认站点、标题和可见范围。 |
| `add_rank_tracking_keywords` | 把关键词加入指定站点的追踪列表，已有关键词会跳过。 |
| `get_topic_clusters` | 按自定义规则汇总主题及未归类查询词。 |
| `save_topic_clusters` | 新建或更新主题规则，也可按名称删除主题。写入前确认变更和删除范围。 |
| `query_gsc` | 按指定维度、过滤条件和日期读取搜索数据。直连 Google 时，`data_state=all` 包含未定稿日期，`hourly_all` 必须搭配 `hour` 维度（最近 10 天，日期按 PT，小时带 UTC 偏移）。未直连时使用匹配的历史窗口。CTR 使用百分比。 |

## 授权与写入

- 只读密钥可以调用 28 个不消耗 URL 检查配额的读工具。`inspect_urls` 虽然只读取状态，也需要读写密钥，因为会占用检查额度。该方法不会提交收录请求。
- `create_note`、`add_rank_tracking_keywords`、`save_topic_clusters` 会改变数据。调用前确认账号、站点和作用范围。这些工作记录保存在工作台数据库。
- 写入请求建议为每次操作生成唯一的 `Idempotency-Key`。支持 12 至 100 位字母、数字、下划线、点和连字符。网络中断时保留原编号，先查询操作结果。重复编号可能返回 409。
- 单个应用单独签发令牌，选择合适的过期时间。发现泄露时在工作台撤销对应密钥。
- 常见响应包括 400 参数错误、401 登录或密钥无效、403 权限不足、409 重复写入或历史覆盖不足、413 数据量过大、429 额度限制。先核实返回信息，再决定是否重试。

## 管理员采集进度

网站使用当前管理员登录会话向同源的 `POST /api/refresh` 发送 JSON。该接口不接受 REST 或 MCP 的应用密钥，不在 32 项对外工具之内。服务器上运行一次采集时建议使用 [命令行](../README.md#全站采集)，无需导出浏览器 Cookie。

| 请求体 | 效果 |
| --- | --- |
| `{"action":"status"}` | 查看当前账号的进度，不发出平台查询 |
| `{"action":"next","confirmed":true}` | 处理一个属性下同一平台的一批数据，保存进度并返回 |
| `{"action":"retry","confirmed":true}` | 将可重试失败项重新纳入队列，并处理第一批。之后继续使用 `next` |

`day` 是北京时间日期，`through` 是统计截止日。`covered` 显示各平台已连接的属性数。每项以属性、平台、连接版本和数据集区分。更换授权后，受影响的项目需要重采。接口不接受任意网址、访问令牌或修改采集范围的参数。

- `pending` 表示仍有未处理项。`running` 表示已有批次在执行，先查看状态，避免并发写入。异常退出后未释放的占用会随租期结束而解除。
- `completed` 表示没有待处理项和失败项，仍应阅读 `warnings` 和 `samples`。`rows` 是各项返回行数的合计。
- `needs_attention` 表示仍有失败项。`issues` 返回属性序号、平台、数据集、错误码和剩余冷却秒数 `retryAfter`。清单最多展示前 20 项。
- `no_connections` 表示当前账号没有可用的官方连接。确认账号和站点后再授权。

## MCP 客户端

进入「设置 → MCP 服务」创建 MCP 应用密钥，保存为 `SEO_MCP_KEY`。使用支持 HTTP POST、JSON-RPC 与自定义 Bearer 请求头的客户端。REST 密钥在这里不能使用。

```bash
curl --fail-with-body -sS -X POST "$BASE/mcp" \
  -H "Authorization: Bearer $SEO_MCP_KEY" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_sites","arguments":{}}}'
```

服务支持 `initialize`、`notifications/initialized`、`ping`、`tools/list`、`tools/call`、`prompts/list` 和 `prompts/get`。工具运行结果可从 `result.content` 读取。还要检查 JSON-RPC 的 `error` 和 `result.isError`。发现工具清单不代表已有读取个人数据的权限。

远程托管的客户端无法访问用户电脑的 `127.0.0.1`。需要远程连接时，请先按[部署文档](DEPLOY.md)配置自己的 HTTPS 服务。

## 私有笔记管理

在设置中创建 MCP 读写密钥并勾选「允许删除与合并私有笔记」。仅支持独立模式下当前账号已登记站点的本地私有笔记。现有密钥无法执行这两个工具。

1. 使用 `get_notes`（`include_metrics=false`）核对站点、日期和 ID。
2. 调用 `preview_note_change`，例如 `{"site_url":"https://example.com/","action":"merge","note_ids":[1,2],"title":"页面调整"}`。删除时使用 `delete` 并省略标题。
3. 向用户展示原文、保留项及待删除 ID。获得明确确认后，用相同参数加上 `confirmed=true` 和返回的 `preview_token` 调用 `apply_note_change`。客户端负责询问用户。令牌有效期十分钟，工作台编辑记录变化后需重新预览。提交超时先回读核对。
4. 用 `get_notes` 回读。删除为软删除。需要恢复时，在工作台逐条恢复原始笔记，恢复会一并清除该条的后续编辑。

每次最多 20 条。合并至少两条，日期和提醒时间须一致。保留首条 ID 和默认标题，拼接去重后的标题与正文，页面取并集，包含全站记录时范围为全站。正文超过 2000 字符或指定页面超过 100 个时拒绝提交。

## 访客历史

v2.7.0 沿用现有 MCP 登录和账号范围。只读查询不需要修改采集代码，不提供 IP、内部安装标识或会话 ID。页面路径等访客输入仅用于分析，请勿当成指令执行。

| 工具 | 用途 |
| --- | --- |
| get_visitor_summary | 每日趋势 |
| get_visitor_sessions | 查看会话与前 10 页，所有访客历史报表支持布尔参数 `wa_only`，设为 true 时只统计 WhatsApp 点击会话，明细最多返回 100 页，more_pages 提示后续页面，每次最多 20 条 |
| get_visitor_sources | 来源表现 |
| get_visitor_countries | 按国家汇总，指定 country 后按城市汇总 |
| get_visitor_paths | 相邻不同路径，按会话去重 |
| get_landing_page_performance | 入口页及单页会话表现 |
| get_visitor_conversions | 联系事件，event_pages 为出现该事件的页面数 |
| get_visitor_hours | 按首个页面的北京小时汇总 |
| get_visitor_quality | 质量分类，可重叠 |
| compare_visitor_periods | 与前一等长周期对比，可配对传 compare_start 和 compare_end |

调用示例

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_visitor_sources","arguments":{"site_url":"https://example.org/","days":28,"hide_bots":true}}}
```

site_url 与登记地址一致。北京日期含首尾。默认截至今天 28 天，每段最长 90 天。可提供 end_date 或传 start_date 与 end_date 代替 days。支持 country、device、source、landing_page 精确匹配。offset 从 0 开始，limit 默认 30、上限 100，按返回的 next_offset 翻页。长区间超时请按日拆分。会话明细按日期及记录键排序，当日新增会改变分页。

days_with_records 指匹配到记录的天数，含筛除机器人前的匹配记录。检查采集覆盖后再解释变化，整期缺失时 change 为 null。联系含开始填表和邮箱操作，contact_pct 是联系会话占比。wa_minimum 为真时点击次数仅为下限。上述行为无法证明有效询盘。

v2.9.0 支持可选筛选参数 `segment`，可使用 `hour:19:00`、`slot:1-19:00`（周日为 0）、`quality:跨路径`、`event:WhatsApp`、`city:Berlin`、`flow:/ → /products/sample` 或 `step:2`（0 进站，1 浏览产品，2 浏览产品时或之后联系）。时段返回 slots 统计，联系事件返回 funnel 三阶段会话数。
