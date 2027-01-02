'use client';
import { useText } from './i18n';
import { useMemo, useState, useRef, useEffect } from 'react';
import {
  Play,
  RotateCcw,
  Download,
  ArrowUpRight,
  Info,
  Search,
  ChevronDown,
  SquareTerminal,
  Check,
} from 'lucide-react';
import schema from '@/lib/seo/schema.json';
import {
  loadData,
  request,
  mutate,
  download,
  num,
  domain,
  split,
  day,
  useWork,
  type Obj,
  errorText,
  uniq,
  searchTypes,
  blankView,
  compact,
  queryless,
} from './data';
import {
  Btn,
  Copy,
  Busy,
  Arrow,
  Problem,
  Select,
  Input,
  Modal,
  Seg,
  Table,
  TotalStrip,
  Export,
  Wait,
  Favicon,
  labels,
  Empty,
  Ext,
} from './ui';
const common = new Set(schema.map(t => t.name));
const writes = new Set(['create_note', 'add_rank_tracking_keywords', 'save_topic_clusters']);
const restricted = new Set([...writes,'apply_note_change','refresh_search_history','inspect_urls']);
export const titles: Record<string, string> = {
  get_live_visitors: '实时访客', get_page_behavior: '页面行为与漏斗',
  get_indexnow_status: 'IndexNow 自动推送状态', get_indexnow_receipts: 'IndexNow 提交回执',
  get_bing_history: 'Bing 历史明细', get_yandex_history: 'Yandex 历史明细',
  get_yandex_search: 'Yandex 搜索趋势', get_index_coverage: '索引检查样本',
  get_cloudflare_crawlers: '爬虫请求', get_merchant_report: 'Merchant Center 报告',
  get_ga4_report: 'Google Analytics 报告', get_visitor_summary:'每日访客',
  get_visitor_sessions:'访客会话',get_visitor_sources:'进站来源',get_visitor_countries:'访客地区',
  get_visitor_paths:'访问路径',get_landing_page_performance:'落地页表现',get_visitor_conversions:'联系行为',
  get_visitor_hours:'分时访客',get_visitor_quality:'访客质量',compare_visitor_periods:'访客周期对比',
  get_cloudflare_status:'采集与备份状态',get_cloudflare_runs:'定时任务记录',get_cloudflare_backup:'备份与容量',
  preview_note_change:'预览笔记变更',apply_note_change:'应用笔记变更',refresh_search_history:'刷新采集',
  list_sites: '站点列表',
  get_dashboard: 'GSC 总览',
  get_site_sparkline: '站点流量趋势',
  get_query_changes: '查询词变化',
  get_query_counting: '查询词计数',
  get_international_seo: '语言分析',
  get_query_detail: '查询词详情',
  get_page_detail: '页面详情',
  get_decay_map: '内容衰退',
  get_core_update_impact: 'Google 更新影响',
  get_cannibalization: '蚕食检测',
  get_striking_distance: '排名机会',
  get_rank_tracking: '排名追踪',
  get_migration_compare: '网站迁移',
  get_new_pages: '新晋页面',
  get_segment_trends: '分组趋势',
  get_notes: '笔记列表',
  inspect_urls: '实时检查索引',
  get_bing_search: 'Bing 搜索表现',
  get_bing_crawl: 'Bing 抓取情况',
  get_yandex_links: 'Yandex 外链',
  get_yandex_indexing: 'Yandex 索引',
  get_yandex_diagnostics: 'Yandex 诊断',
  create_note: '创建笔记',
  add_rank_tracking_keywords: '添加排名追踪',
  get_topic_clusters: '关键词分组',
  save_topic_clusters: '保存或删除关键词分组',
  query_gsc: '自定义 GSC 查询',
  get_portfolio_summary: '跨站流量汇总',
  get_portfolio_rank_tracking: '跨站排名追踪',
  get_portfolio_notes: '跨站笔记',
  get_portfolio_decay_overview: '跨站内容衰退',
};
const fields: Obj = {
  ...labels,
  days: '天数',
  limit: '返回条数',
  exclude_locale_prefix: '排除语言前缀',
  sitemap_only: '仅含站点地图内页面',
  search_type: '搜索类型',
  months: '月数',
  min_first_clicks: '基准最低点击',
  min_clicks_lost: '最少流失点击',
  tag: '标签',
  update_name: '更新名称',
  update_date: '更新开始',
  update_end: '更新结束',
  site_urls: '站点范围',
  sort_by: '排序字段',
  order: '顺序',
  only_due: '仅到期提醒',
  include_metrics: '附带效果数据',
  max_sites: '最多站点数',
  top_pages: '页面数',
  counting_type: '统计方式',
  min_impressions: '最低展示',
  page_url: '页面完整网址',
  min_position: '排名起点',
  max_position: '排名终点',
  view: '视图',
  search: '搜索',
  old_site: '旧站点',
  migration_date: '迁移日期',
  old_prefix: '旧网址前缀',
  new_prefix: '新网址前缀',
  groups: '分组名',
  include_daily: '按天显示',
  urls: '完整网址',
  end_date: '截止日期',
  bing_site: 'Bing 属性',
  yandex_site: 'Yandex 属性',
  include_absent: '含未发现的问题',
  note_date: '笔记日期',
  page_scope: '页面范围',
  page_urls: '指定页面',
  shared: '团队可见',
  keywords: '关键词',
  include_queries: '附带查询词',
  unclustered_limit: '未分组查询词条数',
  clusters: '分组规则',
  delete_names: '要删除的分组名',
  start_date: '开始日期',
  dimensions: '维度',
  dimension_filter_groups: '维度筛选条件',
  row_limit: '每批行数',
  start_row: '起始行',
  aggregation_type: '汇总方式',
  data_state: '数据状态',
};
const examples: Obj = {
  dimension_filter_groups: '[{"filters":[{"dimension":"page","operator":"contains","expression":"/blog/"}]}]',
  clusters: '[{"name":"示例","rules":[{"type":"contains","value":"example"}]}]',
};
const isDate = (k: string) => /(_date|update_end|remind_on)$/.test(k);
const rowsOf = (v: any) =>
  !Array.isArray(v) ? [] : v.map((t) => (typeof t === 'object' && t && !Array.isArray(t) ? t : { value: t }));
export function ToolsPanel() {
  const tx = useText();
  const [catalog, setCatalog] = useState<Obj[]>(schema);
  const [error, setError] = useState(false);
  const writeCount = catalog.filter((t) => restricted.has(t.name)).length;
  useEffect(() => {
    let active = true;
    request('v1/mcp-tools')
      .then((data) => {
        if (!active) return;
        setCatalog(data.tools);
        const target = new URLSearchParams(location.search).get('tool');
        if (target && data.tools.some((t: Obj) => t.name === target)) selectTool(target);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const w = useWork(),
    [q, set] = useState(''),
    [name, selectTool] = useState(() => {
      const target =
        typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('tool');
      return catalog.find((t) => t.name === target)?.name || 'list_sites';
    }),
    [mode, view] = useState('all');
  useEffect(() => {
    const node = document.querySelector<HTMLElement>('.api-list [data-tool][aria-current="true"]');
    const box = node?.parentElement;
    if (!node || !box) return;
    const relative = node.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (relative < 0 || relative + node.clientHeight > box.clientHeight)
      box.scrollTop += relative - Math.max(0, (box.clientHeight - node.clientHeight) / 2);
  }, [name, mode]);
  const pick = (id: string) => {
    selectTool(id);
    const url = new URL(location.href);
    url.searchParams.set('tool', id);
    history.replaceState(history.state, '', url);
  };
  const matches = catalog.filter(
    (t) =>
      (mode === 'all' || restricted.has(t.name) === (mode === 'write')) &&
      (titles[t.name] + ' ' + tx(titles[t.name] || t.name) + ' ' + t.name)
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <div className="stack">
      <div className="toolsbar">
        <h1>{tx('MCP 工具')}</h1>
        <span className="pill">{catalog.length}</span>
        <a className="link" href="/api/v1/mcp.md" download>
          Markdown
        </a>
        {error && <span className="fine">完整目录暂不可用，仅展示通用工具</span>}
        <div className="grow" />
        <Seg
          options={[
            ['all', '全部'],
            ['read', '只读 ' + (catalog.length - writeCount)],
            ['write', '写入或消耗配额 ' + writeCount],
          ]}
          value={mode}
          onChange={(m) => {
            view(m);
            set('');
            if (m === 'write' && !restricted.has(name)) pick('create_note');
            if (m === 'read' && restricted.has(name)) pick('list_sites');
          }}
        />
      </div>
      <div className="api-layout">
        <div className="panel api-list">
          <Input value={q} onChange={set} placeholder={tx('搜索工具或功能…')} />
          <div className="api-items">
            {matches.map((t) => (
              <button
                key={t.name}
                data-tool={t.name}
                aria-current={t.name === name ? 'true' : undefined}
                className={t.name === name ? 'chosen' : ''}
                onClick={() => pick(t.name)}
              >
                <div className="between">
                  <span>{tx(titles[t.name] || t.name)}</span>
                  {restricted.has(t.name) && (
                    <span className="orange fine">{tx(t.name === 'inspect_urls' ? '消耗配额' : '写入')}</span>
                  )}
                </div>
                <code>{t.name}</code>
              </button>
            ))}
            {!matches.length && <p className="p16 fine">{tx('没有匹配的工具')}</p>}
          </div>
        </div>
        <div className="stack">
          {common.has(name) ? (
            <ToolForm key={name + w.site} spec={catalog.find((t) => t.name === name)!} />
          ) : (
            <section className="card p16 stack">
              <h2>{tx(titles[name] || name)}</h2>
              <code>{name}</code>
              <p>{catalog.find((t) => t.name === name)?.description}</p>
              <p className="fine">MCP 专用工具，请在已授权客户端调用。实际可用范围以 tools/list 为准。</p>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {JSON.stringify(catalog.find((t) => t.name === name)?.inputSchema, null, 2)}
              </pre>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
function initialValues(spec: Obj, w: ReturnType<typeof useWork>) {
  const v: Obj = {};
  for (const [key, prop] of Object.entries<Obj>(spec.inputSchema.properties || {})) {
    if (key === 'site_url')
      v[key] = w.site || w.profile.pins?.find((s: string) => w.sites.includes(s)) || w.sites[0] || '';
    else if (key === 'search_type' && prop.enum?.includes(w.type) && w.type !== 'web') v[key] = w.type;
  }
  return v;
}
function parseParams(values: Obj, props: Obj) {
  const data: Obj = {};
  for (const [k, val] of Object.entries(values)) {
    if (val == null || val === '') continue;
    const type = props[k]?.type;
    if (type === 'array') {
      if (Array.isArray(val)) data[k] = val;
      else if (val.trim().startsWith('[') || props[k].items?.type === 'object') {
        try {
          data[k] = JSON.parse(val);
        } catch {
          throw new Error(fields[k] + ' 需要有效的 JSON 数组。');
        }
      } else data[k] = split(val);
    } else if (type === 'boolean') data[k] = !!val;
    else if (type === 'integer' || type === 'number') data[k] = Number(val);
    else data[k] = typeof val === 'string' ? val.trim() : val;
  }
  return data;
}
function ToolForm({ spec }: { spec: Obj }) {
  const tx = useText();
  const w = useWork(),
    { name, description, inputSchema: input } = spec;
  const [values, update] = useState<Obj>(() => initialValues(spec, w)),
    [showJson, toggle] = useState(false),
    [raw, setRaw] = useState(''),
    [busy, run] = useState(false),
    [error, fail] = useState(''),
    [result, setResult] = useState<any>(undefined),
    [confirm, ask] = useState<Obj | null>(null);
  const rid = useRef<ReturnType<typeof crypto.randomUUID> | undefined>(undefined);
  const props = input.properties || {},
    write = writes.has(name);
  function reset() {
    update(initialValues(spec, w));
    toggle(false);
    setRaw('');
    fail('');
    setResult(undefined);
    rid.current = undefined;
  }
  function set(k: string, v: any) {
    update({ ...values, [k]: v });
    rid.current = undefined;
  }
  function switchForm() {
    try {
      if (showJson) {
        const obj = JSON.parse(raw);
        if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw Error('请填写参数对象。');
        if (Object.keys(obj).some((k) => !Object.hasOwn(props, k))) throw Error('请先移除未知参数。');
        update(obj);
      } else setRaw(JSON.stringify(parseParams(values, props), null, 2));
      fail('');
      toggle(!showJson);
    } catch (e) {
      fail(errorText(e));
    }
  }
  async function call(args: Obj) {
    run(true);
    ask(null);
    fail('');
    setResult(undefined);
    try {
      if (write && !rid.current) rid.current = crypto.randomUUID();
      const answer = write ? await mutate(name, args, rid.current) : await loadData(name, args, true);
      setResult(answer);
      rid.current = undefined;
      if (write) w.notify('已提交到当前数据源');
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  function submit() {
    try {
      const args = showJson ? JSON.parse(raw) : parseParams(values, props);
      if (!args || Array.isArray(args) || typeof args !== 'object') throw Error('请填写参数对象。');
      if (write || name === 'inspect_urls') ask(args);
      else call(args);
    } catch (e) {
      fail(errorText(e));
    }
  }
  return (
    <>
      <form
        className="panel p20 stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="toolsbar">
          <h2>{tx(titles[name])}</h2>
          <span className={'pill ' + (write ? 'orange' : 'good')}>{write ? tx('写入') : tx('只读')}</span>
          <span className="grow" />
          <Copy value={name} label={tx('复制名称')} />
          <Seg
            className="form-mode"
            small
            options={[
              ['form', '表单'],
              ['json', 'JSON'],
            ]}
            value={showJson ? 'json' : 'form'}
            onChange={(s) => {
              if ((s === 'json') !== showJson) switchForm();
            }}
          />
        </div>
        <details className="api-help">
          <summary className="fine">
            <code>{name}</code> <Info size={13} />
          </summary>
          <p className="fine">{description}</p>
        </details>
        {showJson ? (
          <textarea
            className="textctl mono"
            rows={10}
            value={raw}
            spellCheck={false}
            onChange={(e) => {
              setRaw(e.target.value);
              rid.current = undefined;
            }}
          />
        ) : (
          <div className="grid2 api-fields">
            {Object.entries<Obj>(props).map(([k, p]) => {
              const v = values[k],
                req = input.required?.includes(k),
                multi = p.type === 'array' || k === 'description',
                place = String(p.default ?? ''),
                numeric = ['integer', 'number'].includes(p.type);
              const field = (selected: any) => set(k, selected);
              const opt = p.enum
                ? Object.fromEntries(p.enum.map((e: string) => [e, k === 'search_type' ? searchTypes[e] || e : e]))
                : null;
              const desc = p.description || '';
              return (
                <div
                  key={k}
                  className={'field ' + (multi || ['site_url', 'title', 'page_url'].includes(k) ? 'fullspan' : '')}
                >
                  <label htmlFor={'param-' + k} title={desc} className="label-row wrap">
                    {tx(fields[k] || k)}
                    {req && <span className="bad">*</span>}
                    <small>{k}</small>
                    {desc && <Info size={12} className="muted" />}
                  </label>
                  {p.type === 'boolean' ? (
                    <label className="label-row">
                      <input
                        id={'param-' + k}
                        type="checkbox"
                        checked={v ?? p.default ?? false}
                        onChange={(e) => field(e.target.checked)}
                      />
                      {(v ?? p.default) ? tx('是') : tx('否')}
                    </label>
                  ) : k === 'site_url' || k === 'old_site' ? (
                    <select
                      id={'param-' + k}
                      value={v ?? ''}
                      className="textctl sensitive"
                      onChange={(e) => field(e.target.value)}
                      required={req}
                    >
                      <option value="">{req ? tx('请选择站点') : tx('按已保存的配置')}</option>
                      {w.sites.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : opt ? (
                    <select
                      id={'param-' + k}
                      className="textctl"
                      value={v ?? p.default ?? ''}
                      required={req}
                      onChange={(e) => field(e.target.value)}
                    >
                      {p.default == null && <option value="">{tx('默认')}</option>}
                      {Object.entries<string>(opt).map(([a, b]) => (
                        <option key={a} value={a}>
                          {tx(b)}
                        </option>
                      ))}
                    </select>
                  ) : multi ? (
                    <textarea
                      id={'param-' + k}
                      className={'textctl ' + (examples[k] ? 'mono' : '')}
                      rows={examples[k] ? 5 : 3}
                      required={req}
                      placeholder={
                        examples[k] ||
                        (p.items?.enum
                          ? tx('每行一个，可选 ') + p.items.enum.join('、')
                          : p.type === 'array'
                            ? tx('每行一个，或粘贴 JSON 数组')
                            : tx('选填'))
                      }
                      value={Array.isArray(v) ? JSON.stringify(v, null, 2) : (v ?? '')}
                      onChange={(e) => field(e.target.value)}
                    />
                  ) : (
                    <input
                      id={'param-' + k}
                      className="textctl"
                      type={numeric ? 'number' : isDate(k) ? 'date' : 'text'}
                      required={req}
                      min={p.minimum}
                      max={p.maximum}
                      step={p.type === 'number' ? 'any' : 1}
                      maxLength={p.maxLength}
                      placeholder={place}
                      value={v ?? ''}
                      onChange={(e) => field(e.target.value)}
                    />
                  )}
                  {numeric && (p.minimum != null || p.maximum != null) && (
                    <small>
                      {p.minimum ?? '−∞'} – {p.maximum ?? '∞'}
                    </small>
                  )}
                  {p.type === 'array' && examples[k] && (
                    <button
                      type="button"
                      className="blue text-left"
                      onClick={() => field(JSON.stringify(JSON.parse(examples[k]), null, 2))}
                    >
                      {tx('填入示例格式')}
                    </button>
                  )}
                </div>
              );
            })}
            {!Object.keys(props).length && (
              <p className="fine fullspan">{tx('无需输入参数。运行后列出已授权的站点。')}</p>
            )}
          </div>
        )}
        {error && <Problem message={error} />}
        <div className="toolsbar">
          <Btn type="button" icon={<RotateCcw />} disabled={busy} onClick={reset}>
            {tx('重置')}
          </Btn>
          <Btn primary type="submit" disabled={busy} icon={<Play />} className="right">
            {busy ? tx('执行中…') : write ? tx('检查并提交') : tx('运行')}
          </Btn>
        </div>
      </form>
      {busy ? <Busy /> : result !== undefined && <ToolResult name={name} result={result} />}
      {confirm && (
        <Modal
          title={write ? tx('确认写入当前数据源') : tx('确认实时检查')}
          close={() => ask(null)}
          footer={
            <>
              <Btn onClick={() => ask(null)}>{tx('取消')}</Btn>
              <Btn primary onClick={() => call(confirm)}>
                {write ? tx('确认写入') : tx('开始检查')}
              </Btn>
            </>
          }
        >
          <div className="stack">
            <p>
              {write
                ? tx('将直接更新账号中的') +
                  tx(titles[name]) +
                  tx('数据。') +
                  (confirm.delete_names?.length ? tx('删除操作不可撤销。') : '')
                : tx('每个网址将使用一次 Google URL Inspection 配额。')}
            </p>
            <pre className="api-data">{JSON.stringify(confirm, null, 2)}</pre>
          </div>
        </Modal>
      )}
    </>
  );
}
function ToolResult({ name, result }: { name: string; result: any }) {
  const tx = useText();
  const w = useWork();
  const lists = useMemo(
    () =>
      Array.isArray(result)
        ? ([['data', result]] as [string, any[]][])
        : Object.entries<any[]>(result || {}).filter(([, v]) => Array.isArray(v)),
    [result],
  );
  const [key, choose] = useState(lists[0]?.[0] || '@json');
  const rows = rowsOf(lists.find(([k]) => k === key)?.[1]);
  const keys = uniq(rows.slice(0, 40).flatMap((r) => Object.keys(r)));
  const raw = useMemo(() => JSON.stringify(result, null, 2), [result]);
  return (
    <div className="panel stack">
      <div className="toolsbar p16">
        <h2>{tx('结果')}</h2>
        <Select
          options={{
            ...Object.fromEntries(lists.map(([k, v]) => [k, k + ' · ' + num(v.length)])),
            '@json': 'JSON',
          }}
          value={key}
          onChange={choose}
        />
        <div className="grow" />
        {!!rows.length && <Export name={name} rows={rows} small />}
        <Btn sm icon={<Download />} onClick={() => download(name + '.json', raw, 'application/json')}>
          JSON
        </Btn>
        <Copy value={raw} />
      </div>
      {key === '@json' ? (
        <pre className="api-data sensitive">
          {raw.length > 330000 ? raw.slice(0, 330000) + tx('\n… 完整结果请下载 JSON。') : raw}
        </pre>
      ) : (
        <div className="api-rows" style={{ '--count': keys.length } as React.CSSProperties}>
          <Table
            rows={rows}
            cols={keys.map((k) => ({
              key: k,
              label: labels[k] || k,
              render: (r: Obj) => (
                <div
                  className="clip sensitive"
                  title={typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k] ?? '')}
                >
                  {typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k] ?? '—')}
                </div>
              ),
            }))}
            sticky
            click={(r) => w.detail('row', r)}
          />
        </div>
      )}
    </div>
  );
}

import { useRead } from './data';
export function Across() {
  const tx = useText();
  const w = useWork(),
    [mode, view] = useState('summary'),
    [term, set] = useState(''),
    [days, pick] = useState('28'),
    [months, setMonths] = useState('6'),
    [due, setDue] = useState(false),
    [type, choose] = useState('web'),
    [scope, select] = useState<string[]>([]),
    [show, list] = useState(false);
  const rank = mode === 'rank_tracking',
    notes = mode === 'notes',
    decay = mode === 'decay_overview';
  const args: Obj = {
    ...(scope.length ? { site_urls: scope } : {}),
    ...(notes
      ? { only_due: due, limit: 200 }
      : {
          search_type: type,
          ...(decay
            ? { months: +months, max_sites: 50, top_pages: 100 }
            : { days: +days, limit: rank ? 100 : 200 }),
        }),
  };
  const state = useRead('get_portfolio_' + mode, args);
  const d = state.data || {},
    t = d.totals || {};
  const col = {
    key: 'site_url',
    w: '29%',
    render: (r: Obj) => (
      <span className="row sensitive" title={r.site_url}>
        <Favicon site={r.site_url} />
        <span className="clip">{domain(r.site_url)}</span>
      </span>
    ),
  };
  const tables: [string, string, any[]][] = rank
    ? [
        [
          '站点汇总',
          'sites',
          [col, 'tracked_keywords', 'with_impressions', 'avg_position', 'improved', 'declined'],
        ],
        ...['top_improved', 'top_declined', 'url_changed_keywords'].map(
          (k, i) =>
            [
              ['排名上升', '排名下降', '排名页面更换'][i],
              k,
              [col, { key: 'keyword', w: '27%' }, 'position', 'prev_position', 'clicks', 'impressions'],
            ] as [string, string, any[]],
        ),
      ]
    : notes
      ? [
          [
            '全部笔记',
            'notes',
            [
              col,
              { key: 'title', w: '35%' },
              'date',
              {
                key: 'remind_on',
                render: (r: Obj) => <span className={r.remind_due ? 'orange' : ''}>{r.remind_on || '—'}</span>,
              },
            ],
          ],
        ]
      : decay
        ? [
            [
              '站点汇总',
              'sites',
              [col, 'decaying_pages', 'lost_clicks', { key: 'top_page', label: '流失最多的页面', w: '32%' }],
            ],
            [
              '衰退页面',
              'top_decaying_pages',
              [
                col,
                { key: 'page', w: '30%' },
                'first_month_clicks',
                'last_month_clicks',
                'clicks_lost',
                'drop_pct',
              ],
            ],
          ]
        : [
            [
              '站点汇总',
              'sites',
              [
                col,
                'current_clicks',
                'previous_clicks',
                { key: 'clicks_change_pct', render: rArrow('clicks_change_pct') },
                'current_impressions',
                { key: 'impressions_change_pct', render: rArrow('impressions_change_pct') },
              ],
            ],
          ];
  const selected = useRef<HTMLDivElement>(null);
  return (
    <div className="stack">
      <div className="toolsbar">
        <h1>{tx('跨站分析')}</h1>
        <span className="grow" />
        <Seg
          value={mode}
          onChange={(s) => {
            view(s);
            set('');
            if (s === 'rank_tracking' && queryless(type)) choose('web');
          }}
          options={[
            ['summary', '概览'],
            ['rank_tracking', '排名追踪'],
            ['notes', '笔记'],
            ['decay_overview', '内容衰退'],
          ]}
        />
      </div>
      <div className="panel p16 toolsbar">
        <Btn icon={<ChevronDown />} onClick={() => list(true)}>
          {scope.length ? tx('已选 ') + scope.length + tx(' 个站点') : tx('全部站点')}
        </Btn>
        {notes ? (
          <label className="label-row">
            <input type="checkbox" checked={due} onChange={(e) => setDue(e.target.checked)} />
            {tx('仅到期提醒')}
          </label>
        ) : (
          <>
            <Select
              options={
                decay
                  ? { '3': '3 个月', '6': '6 个月', '9': '9 个月', '12': '12 个月', '15': '15 个月' }
                  : { '7': '7 天', '14': '14 天', '28': '28 天', '90': '90 天', '180': '180 天' }
              }
              value={decay ? months : days}
              onChange={decay ? setMonths : pick}
            />
            <Select
              options={Object.fromEntries(Object.entries(searchTypes).filter(([k]) => !rank || !queryless(k)))}
              value={type}
              onChange={choose}
            />
          </>
        )}
        <div className="grow" />
        <Input value={term} onChange={set} placeholder={tx('搜索站点或内容…')} />
      </div>
      <Wait state={state}>
        <TotalStrip
          items={
            rank
              ? [
                  ['追踪关键词', num(t.tracked_keywords)],
                  ['有展示', num(t.with_impressions)],
                  ['排名上升', num(t.improved), 'good'],
                  ['排名下降', num(t.declined), 'bad'],
                ]
              : notes
                ? [
                    ['包含笔记的站点', num(t.sites_with_notes)],
                    ['笔记总数', num(t.total_notes)],
                    ['到期提醒', num(t.due_reminders), 'orange'],
                  ]
                : decay
                  ? [
                      ['已分析站点', num(t.sites_evaluated)],
                      ['发生衰退', num(t.sites_with_decay)],
                      ['衰退页面', num(t.total_decaying_pages)],
                      ['流失点击', num(t.total_lost_clicks), 'bad'],
                    ]
                  : [
                      ['点击', num(t.current_clicks), '', <Arrow n={t.clicks_change_pct} percent />],
                      ['展示', compact(t.current_impressions), '', <Arrow n={t.impressions_change_pct} percent />],
                      ['上升站点', num(t.sites_up), 'good'],
                      ['下降站点', num(t.sites_down), 'bad'],
                    ]
          }
        />
        {(d.truncated || t.sites_truncated) && (
          <p className="fine">{tx('站点数量超出一次分析上限，请缩小范围。')}</p>
        )}
        {tables.map(([heading, k, cols]) => {
          const rows = (d[k] || []).filter(
            (r: Obj) =>
              !term ||
              Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(term.toLowerCase())),
          );
          if (!rows.length && k === 'url_changed_keywords') return null;
          return (
            <section className="panel across" key={k}>
              <div className="toolsbar p16">
                <h3>{heading}</h3>
                <span className="fine">{num(rows.length)}</span>
                <div className="grow" />
                <Export rows={rows} name={'跨站分析-' + heading} small />
              </div>
              <Table
                rows={rows}
                cols={cols}
                click={(r) =>
                  w.nav({
                    ...blankView,
                    site: r.site_url,
                    tab: notes ? 'notes' : rank ? 'rank_tracking' : decay ? 'content_decay' : '',
                    days: +days,
                    type,
                  })
                }
              />
            </section>
          );
        })}
      </Wait>
      {show && (
        <Modal
          title={tx('选择站点')}
          close={() => list(false)}
          footer={
            <>
              <Btn
                onClick={() => {
                  select([]);
                  list(false);
                }}
              >
                {tx('全部站点')}
              </Btn>
              <Btn
                primary
                onClick={() => {
                  select(
                    Array.from(selected.current?.querySelectorAll<HTMLInputElement>('input:checked') || []).map(
                      (t) => t.value,
                    ),
                  );
                  list(false);
                }}
              >
                {tx('应用')}
              </Btn>
            </>
          }
        >
          <div ref={selected} className="stack">
            {w.sites.map((s) => (
              <label className="row sensitive" key={s}>
                <input type="checkbox" defaultChecked={scope.includes(s)} value={s} />
                <Favicon site={s} />
                {s}
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
const rArrow = (key: string) => (r: Obj) => <Arrow n={r[key]} percent />;
