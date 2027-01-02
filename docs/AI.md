# Search Console Studio · AI quickstart

Use this guide with a local checkout or a deployed self-hosted instance. This release is v2.42.2. Read [the full MCP catalog](MCP.md) for exact schemas, [REST](API.md) for shared endpoints, and [operations](OPERATIONS.md) for collection and retention.

## Connect and discover

1. Obtain the instance origin from its owner. Use the owner's approved MCP client connection or its dedicated MCP bearer secret in the client's secret store. The third-party endpoint is `/api/mcp`. Self-hosted instances also support `/mcp`. REST keys belong to `/api/v1/tools/` and are separate.
2. Initialize the connection, check `serverInfo.version`, then call `tools/list` and `prompts/list`. The self-hosted catalog contains 64 tools, including 32 shared with REST. Client access can be narrower. Check `/api/v1/mcp-tools` for the published schema and `/api/v1/mcp.md` for the matching guide. Reconnect if the client caches an older list.
3. Call `list_sites`. Copy an authorized `site_url` exactly, including the scheme, path and trailing slash when present. Ask which property to use if several fit. Never send credentials in a prompt, URL, issue or log.
4. Use the read-only tools below for analysis. Creating notes, changing tracking lists or clusters, and modifying private notes require separate permission. URL inspection can consume quota. Do not infer permission for those operations from a request for a report.

## A reproducible triage sequence

The example uses a fictional property from the demo. Substitute the actual property returned by `list_sites`. Each row gives the tool name and the arguments to pass to `tools/call`. For full JSON-RPC envelopes, see [the examples](MCP.md).

| Order | Tool | Arguments |
| --- | --- | --- |
| 1 | `get_site_digest` | `{"site_url":"https://trailatlas.example/","days":28,"include_ga4":true}` |
| 2 | `get_action_queue` | `{"site_url":"https://trailatlas.example/","days":28,"limit":10,"offset":0}` |
| 3 | `get_page_360` | `{"site_url":"https://trailatlas.example/","page_url":"/gear/hiking-backpack","days":28,"behavior_days":7}` |
| 4 | `get_friction_sessions` | `{"site_url":"https://trailatlas.example/","reason":"form_error","limit":5}` |
| 5 | `get_note_reviews` | `{"site_url":"https://trailatlas.example/","only_due":true,"include_strategy":true}` |

Use the page returned in step 2 for step 3. Step 4 inspects a single day from the most recent 15 days. Select the relevant date and check the path of each observation before associating it with a page. A landing page and a page visited later have different meanings. Query `get_visitor_sources` with `group_by` set to `host` to inspect sanitized referral domains.

Available diagnostic prompts include `weekly_action_review`, `page_360_audit` and `note_retrospective`. All take `site_url`. The page audit also requires `page_url`. The prompts guide an investigation. They do not perform edits.

## Interpret results

- Read `data_quality.warnings` and the coverage of each source before comparing periods. Preserve `null` and missing dates. Never turn partial coverage into a zero or extrapolate an unsampled total. Deduplicate overlapping date windows. State the metric, source, observed dates, denominator and filter set.
- GSC and GA4 windows in the page report end two days ago. Visit and behavior windows include today. GA4 ratios use a 0–1 scale. A Search Console click, a GA4 session and a first-party visit are distinct measurements. Preserve language prefixes.
- The queue uses P0–P3 priorities. A score ranks evidence within the queue. It does not predict revenue. Recent edits are excluded by default for 28 days. Use `include_cooldown=true` only when explicitly inspecting that period. Check `evidence.referral` to distinguish referral traffic from AI-origin traffic in the growth category.
- High AI engagement alone cannot establish a growth rate. A contact click, email copy or missing submit event cannot prove an inquiry or abandonment. Repeated zero-second visits are a possible monitoring signal. Use aggregated findings and avoid attempts to identify individual visitors.
- Report up to three recommended checks with page, observed value, comparison window, uncertainty and one verification metric each. If the evidence is missing, name the missing archive. Do not silently run a collection job.

## Working in the repository

Use Node.js 24. Run `npm ci` and `npm run demo` for synthetic data. For a separate persistent instance follow [deployment instructions](DEPLOY.md). The executable demo uses an in-memory database and does not contact providers.

| Change | Read first | Tests |
| --- | --- | --- |
| Transport, roles and argument checks | [backend](../lib/seo/backend.ts), [catalog](../lib/seo/mcp-reports.ts), [schema](../lib/seo/schema.json) | [read-only access](../tests/ai-phase1.test.cjs) |
| Ranking, thresholds or cooldowns | [diagnostics](../lib/seo/ai-diagnostics.ts), [search windows](../lib/seo/ai-search.ts), [evidence](../lib/seo/mcp-evidence.ts) | [diagnostics](../tests/ai-phase2.test.cjs) |
| Browser telemetry | [capture](../examples/behavior-signals.js), [validation](../lib/seo/behavior.ts), [visitor filters](../components/console/visit-analysis.ts) | [behavior](../tests/behavior.test.cjs), [privacy and compatibility](../tests/ai-phase3.test.cjs) |

Run `npm run check` and `npm test`. When changing telemetry, finish with `npm run build:behavior` and verify older payloads. When changing tools, keep [prompts](../lib/seo/prompts.ts), [the guide generator](../lib/seo/mcp-guide.ts) and [the checked-in guide](MCP.md) consistent. Keep production data and secrets out of fixtures and screenshots.

## Action Center and review workflow

Read `get_site_digest` and `get_action_queue`. Check `cooldown_summary` and coverage. Cooldown excludes only relevant P1–P3 page tasks. Always inspect P0 conversion and indexing issues. Each due review has a stable `note_due:<note_id>` ID, a single `note_id`, and `page_urls` (empty for site-wide notes). Use `get_note_reviews` with its `note_id` for the full review. Use `auto_drilldown` only for supported reads on the selected site. Treat diagnostic labels as hypotheses. Keep contact clicks separate from verified inquiries.

After an authorized change is live, link `create_note` to the exact `source_action_id`. Record a hypothesis and metric. Read `get_note_reviews` with `include_strategy` and check the control and coverage. Only with write authorization, call `record_note_review` and read back that note ID. The prompt `autonomous_optimization_flywheel` grants no permissions and schedules no jobs.
