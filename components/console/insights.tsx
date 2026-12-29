'use client';
import { createPortal } from 'react-dom';
import { Restore } from './recover';
import { useText } from './i18n';
import React, { useMemo, useState, useRef, useEffect } from 'react';
import {
  Plus,
  Upload,
  Check,
  ChevronDown,
  ChevronRight,
  Search,
  Trash2,
  Info,
  ArrowUpRight,
  ExternalLink,
  Settings2,
} from 'lucide-react';
import {
  day,
  dateZH,
  domain,
  rawArgs,
  path,
  loadData,
  grantId,
  compact,
  num,
  pct,
  fixed,
  useRead,
  usePref,
  request,
  useWork,
  useAsync,
  useDelayed,
  split,
  mutate,
  csv,
  byDay,
  errorText,
  type Obj,
  type State,
} from './data';
import {
  Btn,
  IconBtn,
  Bar,
  Dot,
  Seg,
  Export,
  Input,
  Wait,
  Problem,
  Notice,
  Busy,
  Modal,
  Ext,
  Table,
  Arrow,
  colors,
} from './ui';
import { RowSpark, inks } from './chart';
import {
  addCandidate,
  leader,
  recentImpressions,
  exactRE,
  escapeRE,
  newTrend,
  insightCSV,
  insightColumns,
  reportDecimal,
  dailyChanges,
} from './discovery';
import { useNewPageList, useQueryPool, PartialRows } from './more-insights';
export { exactRE, escapeRE } from './discovery';
export function NumBox({
  value,
  set,
  min = 1,
  max = 10000000,
  label,
  width = 64,
}: {
  value: number;
  min?: number;
  max?: number;
  label: string;
  set: (n: number) => void;
  width?: number;
}) {
  const tx = useText();
  const [input, show] = useState(String(value));
  useEffect(() => show(String(value)), [value]);
  return (
    <input
      className="textctl center-num"
      aria-label={tx(label)}
      type="number"
      min={min}
      max={max}
      style={{ width }}
      value={input}
      onChange={(e) => {
        const t = e.target.value;
        show(t);
        if (t && Number(t) >= min && Number(t) <= max) set(Math.floor(+t));
      }}
      onBlur={() => show(String(value))}
    />
  );
}
export function LabelBar({
  r,
  k,
  metric,
  max,
  color = inks[0],
  wrap = false,
}: {
  r: Obj;
  k: string;
  metric: string;
  max: number;
  color?: string;
  wrap?: boolean;
}) {
  return (
    <div
      className="sensitive medium"
      title={k === 'page' ? insightPath(r.page) : k === 'query' ? undefined : r[k]}
    >
      <div className={wrap ? 'break' : 'clip'}>{k === 'page' ? insightPath(r.page) : r[k]}</div>
      <Bar v={r[metric]} max={max} min={['keyword', 'page', 'query'].includes(k) ? 3 : 0} color={color} />
    </div>
  );
}
function insightPath(s: string) {
  try {
    return decodeURI(new URL(s).pathname);
  } catch {
    return path(s);
  }
}
function SearchExport({
  value,
  onChange,
  name,
  rows,
  loading,
  partial,
  page = false,
}: {
  loading?: boolean;
  partial?: boolean;
  value: string;
  onChange: (s: string) => void;
  name: string;
  rows: Obj[];
  page?: boolean;
}) {
  const tx = useText();
  const mode = name === '排名机会' ? 'strike' : name === '新晋页面' ? 'new' : 'canni';
  return (
    <div className="row right search-export">
      <Input placeholder={page ? tx('搜索页面路径…') : tx('搜索查询词…')} value={value} onChange={onChange} />
      <Export
        name={name}
        loading={loading}
        partial={partial}
        rows={rows}
        onClick={() => csv(tx(name), insightCSV(mode, rows), insightColumns[mode])}
      />
    </div>
  );
}
export function NewPages() {
  const tx = useText();
  const w = useWork(),
    [search, set] = useState('');
  const data = useRead('get_new_pages', {
    site_url: w.site,
    days: 90,
    limit: 100,
    exclude_locale_prefix: w.profile.localeNew ?? true,
    sitemap_only: !!w.profile.sitemapOnly,
    search_type: w.type,
  });
  const full = useNewPageList(data.data);
  const [order, setOrder] = useState<[string, boolean]>(['impressions', true]);
  const rows: Obj[] = full.rows.filter((r: Obj) =>
    insightPath(r.page).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const max = Math.max(1, ...rows.map((r) => r.impressions));
  const [sortKey, desc] = order;
  const exported = [...rows].sort((a, b) => {
    const v = a[sortKey],
      t = b[sortKey];
    if (v == null || t == null) return v == null ? (t == null ? 0 : 1) : -1;
    return (desc ? -1 : 1) * (typeof v === 'number' ? v - t : String(v).localeCompare(String(t)));
  });
  const missing = full.extra.loading ? [] : full.rows.filter((r) => !r.daily);
  const trend = useTrends(missing, 'page');
  return (
    <div className="stack insights-screen">
      <div className="toolsbar">
        <SearchExport
          value={search}
          onChange={set}
          name="新晋页面"
          page
          rows={exported}
          loading={data.loading || full.extra.loading}
          partial={full.rows.length < data.data?.new_pages}
        />
      </div>
      <section className="panel">
        <Wait table state={data}>
          <Table
            sticky
            classname="insight new-pages"
            cap={50}
            resetKey={search}
            onOrder={setOrder}
            rows={rows}
            defaultSort="impressions"
            click={(r) => w.detail('page', r.page)}
            cols={[
              {
                key: 'page',
                sort: false,
                w: '43%',
                render: (r) => <LabelBar r={r} k="page" metric="impressions" max={max} color="#5e35b1" />,
              },
              {
                key: 'first_seen',
                align: 'left',
                render: (r) => <span className="muted">{tx(dateZH(r.first_seen))}</span>,
              },
              { key: 'impressions', w: 90, render: (r) => <strong>{compact(r.impressions)}</strong> },
              { key: 'clicks', w: 70 },
              { key: 'position', w: 80 },
              {
                key: 'trend_pct',
                sort: false,
                tip: tx(
                  '首次展示以来的每日展示。近 7 天比前 7 天涨 10% 以上为绿、跌 10% 以上为红；不满 14 天或近 14 天展示不到 20 次为灰。',
                ),
                w: 112,
                label: '展示趋势',
                align: 'center',
                render: (r) => {
                  const daily = (r.daily || trend.series[r.page]?.map((a: Obj) => a.impressions))?.slice(
                    -r.days_live,
                  );
                  const values = daily || r.impressions_weekly || [];
                  if (!daily && trend.error)
                    return (
                      <button
                        className="fine"
                        onClick={(e) => {
                          e.stopPropagation();
                          trend.retry();
                        }}
                      >
                        {tx('重试')}
                      </button>
                    );
                  const hint = newTrend(r, daily || []);
                  return (
                    <span className="daily-new" title={hint.title}>
                      <RowSpark values={values} {...hint} />
                    </span>
                  );
                },
              },
            ]}
          />
        </Wait>
      </section>
      {data.data && (
        <p className={full.rows.length >= data.data.new_pages ? 'sr-only' : 'fine muted'}>
          {tx('近 90 天 · ')}
          {num(data.data.new_pages)}
          {tx(' 个新晋页面 · ')}
          {num(data.data.with_clicks)}
          {tx(' 个获得点击 · 新增')} {num(data.data.new_clicks)}
          {tx(' 次点击')}
          <PartialRows extra={full.extra} shown={full.rows.length} all={data.data.new_pages} />
        </p>
      )}
    </div>
  );
}
function useLeaderWindow(enabled: boolean, scope: string) {
  const [batch, setBatch] = useState<{ scope: string; rows: Obj[] }>();
  const visible = batch?.scope === scope ? batch.rows : [];
  const last = useRef('');
  const windowChange = (list: Obj[]) => {
    if (!enabled) return;
    const signature = JSON.stringify([scope, list.map((r) => r.query)]);
    if (last.current !== signature) {
      last.current = signature;
      setBatch({ scope, rows: list });
    }
  };
  const trend = useTrends(enabled ? visible : [], 'query', true);
  return { ...trend, awaitingWindow: !visible.length, windowChange: enabled ? windowChange : undefined };
}
function useTrends(rows: Obj[], key: string, owners = false) {
  const w = useWork();
  const args = {
    site_url: w.site,
    days: owners || key === 'page' ? 90 : 30,
    search_type: w.type,
    dimensions: owners ? ['query', 'page', 'date'] : [key, 'date'],
    row_limit: 25000,
  };
  const expressions = useMemo(() => {
    const result: string[][] = [];
    for (const item of rows) {
      const last = result.at(-1);
      if (last && last.length < (owners ? 40 : 100) && exactRE([...last, item[key]]).length < 3850)
        last.push(item[key]);
      else result.push([item[key]]);
    }
    return result;
  }, [rows.map((x) => x[key]).join('\n'), owners, key]);
  const state = useAsync(
    'sparks' + JSON.stringify(args) + JSON.stringify(expressions),
    async () => {
      const map: Obj = Object.create(null);
      let start = '',
        end = '';
      for (const group of expressions) {
        for (let page = 0; page < 4; page++) {
          const result = await loadData('query_gsc', {
            ...args,
            start_row: page * 25000,
            dimension_filter_groups: [
              { filters: [{ dimension: key, operator: 'includingRegex', expression: exactRE(group) }] },
            ],
          });
          start = result.start_date;
          end = result.end_date;
          for (const row of result.rows || []) {
            const dict = (map[row[key]] ??= Object.create(null));
            if (owners) addCandidate((dict[row.date] ??= new Map()), row);
            else dict[row.date] = row;
          }
          if (!result.has_more) break;
        }
      }
      return Object.fromEntries(
        Object.entries(map).map(([k, v]) => [
          k,
          byDay(owners ? Object.keys(v).map((date) => leader(date, v[date])) : Object.values(v), start, end),
        ]),
      );
    },
    !!expressions.length,
    !grantId(),
  );
  const memo = useRef<{ key: string; series: Obj }>({ key: '', series: Object.create(null) });
  const identity = JSON.stringify([w.site, w.type, w.revision, key, owners]);
  if (memo.current.key !== identity || Object.keys(memo.current.series).length > 900)
    memo.current = { key: identity, series: Object.create(null) };
  if (state.data) Object.assign(memo.current.series, state.data);
  return { ...state, series: memo.current.series };
}
export function Striking() {
  const tx = useText();
  const w = useWork(),
    [from, setA] = useState(3),
    [to, setB] = useState(20),
    [search, set] = useState(''),
    lo = useDelayed(from),
    hi = useDelayed(to);
  const data = useRead(
    'get_striking_distance',
    {
      site_url: w.site,
      days: 90,
      limit: 100,
      min_position: lo,
      max_position: hi,
      exclude_locale_prefix: !!w.profile.locale,
      sitemap_only: !!w.profile.sitemapOnly,
      search_type: w.type,
    },
    lo <= hi,
  );
  const full = useQueryPool(data.data, 'opportunity', lo, hi);
  const all = full.rows;
  const top = useMemo(
    () => full.trendQueries ?? new Set(all.slice(0, 50).map((r) => r.query)),
    [full.trendQueries, all],
  );
  const trend = useTrends(
    full.loading || data.loading ? [] : Array.from(top, (query) => ({ query })),
    'query',
  );
  const rows = useMemo(
    () =>
      all
        .filter((r) => r.query.toLowerCase().includes(search.trim().toLowerCase()))
        .map(
          (r): Obj => ({ ...r, ctr: r.impressions ? reportDecimal((100 * r.clicks) / r.impressions) : null }),
        ),
    [all, search],
  );
  const max = rows.reduce((v, r) => Math.max(v, r.clicks || 0), 1);
  const matched = full.complete ? all.length : data.data?.striking_query_count;
  return (
    <div className="stack insights-screen">
      <div className="toolsbar">
        <div className="row gap12 medium">
          {tx('排名')}
          <NumBox value={from} set={setA} label={tx('排名起点')} />
          <span className="muted">{tx('至')}</span>
          <NumBox value={to} set={setB} label={tx('排名终点')} />
        </div>
        <SearchExport
          value={search}
          onChange={set}
          name="排名机会"
          rows={rows}
          loading={data.loading || full.extra.loading || lo !== from || hi !== to}
          partial={all.length < matched || (all.length > 0 && !all[0].urls)}
        />
      </div>
      {lo > hi ? (
        <Problem message={tx('起始排名不能大于结束排名。')} />
      ) : (
        <section className="panel">
          <Wait table state={data}>
            <Table
              sticky
              classname="insight striking"
              cap={50}
              resetKey={JSON.stringify([search, lo, hi])}
              rows={rows}
              click={(r) => w.detail('query', r.query)}
              cols={[
                {
                  key: 'query',
                  sort: false,
                  w: '46%',
                  render: (r) => <LabelBar r={r} k="query" metric="clicks" max={max} color="#4285f4" />,
                },
                { key: 'clicks', sort: false, w: '9.1%', render: (r) => <b>{num(r.clicks)}</b> },
                { key: 'impressions', sort: false, w: '11.5%' },
                { key: 'position', sort: false, w: '10.25%' },
                { key: 'ctr', sort: false },
                {
                  key: '',
                  w: 112,
                  label: '展示趋势',
                  align: 'center',
                  render: (r) =>
                    top.has(r.query) ? <DailyTrend state={trend} values={trend.series[r.query]} /> : null,
                },
              ]}
            />
          </Wait>
        </section>
      )}
      {data.data && (
        <p className={all.length >= matched ? 'sr-only' : 'fine'}>
          {tx('近 90 天 · ')}
          {num(matched)}
          {tx(' 个匹配查询词')}
          <PartialRows extra={full.extra} all={matched} shown={all.length} />
        </p>
      )}
    </div>
  );
}
function DailyTrend({ state, values }: { state: State; values?: Obj[] }) {
  const tx = useText();
  const daily = values && recentImpressions(values);
  if (state.loading && !values?.length) return <div className="pulse" style={{ height: 16 }} />;
  if (state.error)
    return (
      <button
        className="fine"
        title={state.error}
        onClick={(e) => {
          e.stopPropagation();
          state.retry();
        }}
      >
        {tx('重试')}
      </button>
    );
  return daily && daily.length > 1 ? (
    <RowSpark values={daily} color="#5e35b1" title={tx('近 30 天展示趋势')} />
  ) : (
    <span className="spark-blank" />
  );
}
const pageColors = ['#2563eb', '#ea580c', '#16a34a', '#9333ea', '#0891b2', '#db2777'];
type Spot = { x: number; y: number };
function point(e: React.MouseEvent): Spot {
  return { x: Math.floor(e.clientX), y: Math.floor(e.clientY) };
}
function GridTip({ at, children }: { at: Spot; children: React.ReactNode }) {
  const [h, size] = useState(100);
  const x = at.x + 296 > innerWidth ? Math.max(8, at.x - 276) : at.x + 14;
  const y = at.y + 18 + h > innerHeight ? Math.max(8, at.y - h - 12) : at.y + 14;
  return createPortal(
    <div
      ref={(e) => {
        if (e && e.offsetHeight !== h) size(e.offsetHeight);
      }}
      className="insight-tip"
      role="tooltip"
      style={{ left: Math.min(x, Math.max(8, innerWidth - 288)), top: y }}
    >
      {children}
    </div>,
    document.body,
  );
}
function Estimate({ row: r }: { row: Obj }) {
  const tx = useText();
  const [at, place] = useState<Spot | null>(null);
  return (
    <span
      className={'pill loss ' + (r.potential > 0 ? 'bad' : '')}
      onMouseEnter={(e) => place(point(e))}
      onMouseMove={(e) => place(point(e))}
      onMouseLeave={() => place(null)}
    >
      {r.potential > 0 ? '+' + num(r.potential) : '0'}
      {at && (
        <GridTip at={at}>
          <div className="estimate-heading">
            {tx('预计可新增 +')}
            {num(r.potential)}
            {tx(' 点击')}
          </div>
          <div className="muted">
            {tx('按合并页面聚焦至最佳竞争页（排名 ')}
            {fixed(r.topRank)}
            {tx('）并小幅提升后的预期点击估算。')}
          </div>
        </GridTip>
      )}
    </span>
  );
}
function Leaders({ row: r, trend }: { row: Obj; trend: any }) {
  const tx = useText();
  const daily: Obj[] = trend.series[r.query] || [];
  const [spot, move] = useState<(Spot & { i: number }) | null>(null);
  const changes = dailyChanges(r, daily);
  const index = (d?: Obj) => (d?.page ? r.pages.findIndex((p: Obj) => p.url === d.page) : -1);
  const d = spot && daily[spot.i],
    k = d ? index(d) : -1;
  const display = (i: number, e: React.MouseEvent) => move({ ...point(e), i });
  return trend.loading && !daily.length ? (
    <div className="pulse" style={{ height: 14 }} />
  ) : trend.error && !daily.length ? (
    <button
      className="fine"
      title={trend.error}
      onClick={(e) => {
        e.stopPropagation();
        trend.retry();
      }}
    >
      {tx('重试')}
    </button>
  ) : daily.length ? (
    <div className="leaders" aria-label={tx('每天排名最高的页面')} onMouseLeave={() => move(null)}>
      <div>
        {daily.map((d, i) => {
          const id = index(d);
          return (
            <i
              key={i}
              data-leader={id >= 0 ? 'yes' : undefined}
              onMouseEnter={(e) => display(i, e)}
              onMouseMove={(e) => display(i, e)}
              onClick={(e) => {
                if (id >= 0) {
                  e.stopPropagation();
                  display(i, e);
                }
              }}
              style={{
                backgroundColor: id >= 0 ? pageColors[id % pageColors.length] : undefined,
                cursor: id >= 0 ? 'pointer' : 'inherit',
              }}
            />
          );
        })}
      </div>
      <small>{changes ? changes + tx(' 次换主') : tx('无换主')}</small>
      {spot && d && (
        <GridTip at={spot}>
          <div>{d.date}</div>
          {k >= 0 ? (
            <>
              <div className="winner-url">
                <span style={{ background: pageColors[k % pageColors.length] }} />
                {path(d.page)}
              </div>
              <div className="muted">
                {tx('当天排第一 · 排名 ')}
                {fixed(d.position)}
                {tx(' · 展示 ')}
                {num(d.impressions)}
              </div>
            </>
          ) : (
            <div className="muted">{tx('当天无展示数据')}</div>
          )}
        </GridTip>
      )}
    </div>
  ) : (
    <>—</>
  );
}
export function Cannibal() {
  const tx = useText();
  const w = useWork(),
    [minimum, m] = useState(10),
    min = useDelayed(minimum),
    [pages, s] = useState(2),
    [search, set] = useState(''),
    [opened, change] = useState<Map<string, boolean>>(() => new Map());
  const data = useRead('get_cannibalization', {
    site_url: w.site,
    days: 90,
    min_impressions: min,
    limit: 100,
    exclude_locale_prefix: !!w.profile.locale,
    sitemap_only: !!w.profile.sitemapOnly,
    search_type: w.type,
  });
  const full = useQueryPool(data.data, 'cannibal', min);
  const total = full.rows,
    trend = useLeaderWindow(
      !full.loading && !data.loading,
      JSON.stringify([w.site, w.type, search, min, pages]),
    );
  const rows = useMemo(
    () =>
      total
        .filter((r) => r.page_count >= pages && r.query.toLowerCase().includes(search.trim().toLowerCase()))
        .map((r): Obj => {
          const changes = dailyChanges(r, trend.series[r.query]);
          return { ...r, changes, changeCount: changes ?? 0 };
        }),
    [total, pages, search, trend.data, trend.series],
  );
  const first = useMemo(
    () =>
      total.reduce<Obj | undefined>(
        (prev, r) =>
          !prev ||
          r.potential > prev.potential ||
          (r.potential === prev.potential && r.total_impressions > prev.total_impressions)
            ? r
            : prev,
        undefined,
      )?.query,
    [total],
  );
  const isOpen = (r: Obj) => opened.get(r.query) ?? r.query === first;
  const toggle = (r: Obj) => change((old) => new Map(old).set(r.query, !isOpen(r)));
  return (
    <div className="stack insights-screen">
      <div className="toolsbar gap16">
        <label className="row medium">
          {tx('最小展示数')}
          <NumBox label={tx('最小展示数')} value={minimum} set={m} width={80} />
        </label>
        <label className="row medium">
          {tx('最小页数')}
          <NumBox label={tx('最小页数')} value={pages} min={2} set={s} width={80} />
        </label>
        <SearchExport
          name="蚕食检测"
          loading={
            data.loading ||
            full.loading ||
            trend.loading ||
            (rows.length > 0 && trend.awaitingWindow) ||
            min !== minimum
          }
          partial={total.length < data.data?.cannibalized_query_count || !!trend.error}
          value={search}
          onChange={set}
          rows={rows}
        />
      </div>
      <div className="stack tight">
        {pages <= 2 && !!data.data?.product_article_excluded && (
          <p className="fine">
            {tx('另有 ')}
            {data.data.product_article_excluded}
            {tx(
              ' 个查询词的竞争页面是一个产品页加一个文章页（按网址里的 /product/、/blog/、/news/ 等目录判断），不算蚕食',
            )}
          </p>
        )}
        <section className="panel">
          <Wait state={data} table>
            <Table
              rows={rows}
              sticky
              defaultSort="potential"
              classname="insight canni"
              cap={50}
              resetKey={JSON.stringify([search, min, pages])}
              onWindow={trend.windowChange}
              click={toggle}
              cols={[
                {
                  key: 'query',
                  render: (r) => (
                    <div className="row medium sensitive">
                      {isOpen(r) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <span className="clip text-left" title={r.query}>
                        {r.query}
                      </span>
                    </div>
                  ),
                },
                { key: 'page_count', label: '页面数', w: 80 },
                { key: 'total_clicks', w: 96 },
                { key: 'total_impressions', w: 112 },
                { key: 'avg_position', w: 80 },
                {
                  key: 'changeCount',
                  label: '谁排第一',
                  w: 176,
                  align: 'center',
                  render: (r) => <Leaders row={r} trend={trend} />,
                },
                {
                  key: 'potential',
                  label: '潜在损失',
                  w: 112,
                  render: (r) => <Estimate row={r} />,
                },
              ]}
              expand={(r) =>
                isOpen(r)
                  ? r.pages.map((p: Obj, i: number) => (
                      <tr
                        className={
                          'childpage action' +
                          (i === 0 ? ' top-child' : '') +
                          (i === r.pages.length - 1 ? ' last-child' : '')
                        }
                        key={p.url}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') w.detail('page', p.url);
                        }}
                        onClick={() => w.detail('page', p.url)}
                      >
                        <td>
                          <div className="indent">
                            <Dot color={pageColors[i % pageColors.length]} />
                            <div className="grow">
                              <div title={path(p.url)} className="clip medium sensitive">
                                {path(p.url)}
                              </div>
                              <small>
                                {tx('占 ')}
                                {pct((100 * p.impressions) / r.total_impressions, 0)}
                                {tx(' 展示 · 核心词：')}
                                {p.core || r.query}
                              </small>
                              <small className="child-numbers">
                                <span>
                                  {num(p.clicks)} {tx('点击')}
                                </span>
                                <span>
                                  {compact(p.impressions)} {tx('展示')}
                                </span>
                                <span>#{fixed(p.position)}</span>
                              </small>
                              <Bar
                                v={Math.round((p.impressions * 100) / r.total_impressions)}
                                max={100}
                                color={pageColors[i % pageColors.length]}
                              />
                            </div>
                          </div>
                        </td>
                        <td />
                        <td>{num(p.clicks)}</td>
                        <td>{compact(p.impressions)}</td>
                        <td>{fixed(p.position)}</td>
                        <td />
                        <td />
                      </tr>
                    ))
                  : null
              }
            />
          </Wait>
        </section>
        {data.data && (
          <p className={total.length >= data.data.cannibalized_query_count ? 'sr-only' : 'fine'}>
            {tx('近 90 天 · ')}
            {num(data.data.cannibalized_query_count)}
            {tx(' 个查询词')}
            <PartialRows extra={full.extra} all={data.data.cannibalized_query_count} shown={total.length} />
          </p>
        )}
      </div>
    </div>
  );
}

const trackStatus: Obj = {
  new: ['新进', 'blue'],
  ranking: ['在榜', 'good'],
  lost: ['跌出', 'bad'],
  dropped: ['跌出', 'bad'],
  none: ['暂无排名', ''],
  unranked: ['未上榜', ''],
  not_ranking: ['未上榜', ''],
  no_data: ['无展示', ''],
};
export function tracked(site: string, query = '', view = 'all', type = 'web') {
  return {
    site_url: site,
    days: 90,
    limit: 100,
    view,
    ...(query ? { search: query } : {}),
    search_type: type,
  };
}
export function RankTracking() {
  const tx = useText();
  const w = useWork(),
    [view, mode] = useState('all'),
    [term, set] = useState(''),
    [chosen, choose] = useState<string[]>([]);
  const search = useDelayed(term.trim()),
    args = tracked(w.site, search, view, w.type);
  const data = useRead('get_rank_tracking', args);
  const changes = useRead('@changes', { site: w.site, action: 'list' });
  const [manage, openManage] = useState<'rank' | 'remove' | ''>('');
  const known = useRead(
    '@baseline',
    { site: w.site, kind: 'tracking' },
    !!data.data && data.data.matched > data.data.keywords?.length,
  );
  const missing = useAsync(
    'extend' + JSON.stringify([args, known.data?.date, known.data?.updated, data.data?.matched]),
    async () => {
      const source: string[] = known.data?.tracked || [],
        map = new Map<string, Obj>(data.data.keywords.map((r: Obj) => [r.keyword, r]));
      const left = new Set(
        source.filter((v) => !map.has(v) && v.toLowerCase().includes(search.toLowerCase())),
      );
      for (let i = 0; i < 9 && left.size && map.size < data.data.matched; i++) {
        const possible = new Map<string, number>();
        for (const name of left) {
          for (const t of new Set(
            name
              .toLowerCase()
              .replace(/[^\p{L}\p{N} ]/gu, '')
              .split(/\s+/)
              .flatMap((x) => [x, ...x])
              .filter(Boolean),
          )) {
            if (source.reduce((n, x) => n + Number(x.toLowerCase().includes(t)), 0) <= 98)
              possible.set(t, (possible.get(t) || 0) + 1);
          }
        }
        const q = Array.from(possible.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || [...left][0];
        const r = await loadData('get_rank_tracking', tracked(w.site, q, view, w.type));
        for (const row of r.keywords) {
          if (!row.keyword.toLowerCase().includes(search.toLowerCase())) continue;
          left.delete(row.keyword);
          map.set(row.keyword, row);
        }
        if (r.matched <= r.keywords.length)
          for (const name of left) if (name.toLowerCase().includes(q)) left.delete(name);
      }
      return Array.from(map.values());
    },
    !!known.data?.tracked && !!data.data,
  );
  const all: Obj[] = missing.data || data.data?.keywords || [],
    rows = all.filter((r) => r.keyword.toLowerCase().includes(term.toLowerCase().trim()));
  const max = Math.max(1, ...rows.map((r) => r.clicks)),
    selection = rows.filter((r) => chosen.includes(r.keyword)),
    input = useRef<HTMLInputElement>(null);
  const toggle = (s: string) => choose((l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]));
  const file = async (f: File) => {
    try {
      if (f.size > 1024 * 1024) throw new Error('文件大小应小于 1 MB。');
      const words = split((await f.text()).replace(/^\ufeff/, '')).map(
        (s) => /^\s*"((?:[^"]|"")*)"/.exec(s)?.[1].replace(/""/g, '"') || s.split(/[,\t]/)[0].trim(),
      );
      if (/^(keyword|query|关键词|查询词)$/i.test(words[0])) words.shift();
      w.detail('rankImport', { keywords: words });
    } catch (e) {
      w.notify(errorText(e));
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  const importAction = (
    <Btn onClick={() => input.current?.click()} icon={<Upload />}>
      {tx('导入 CSV / TXT')}
    </Btn>
  );
  const exportAction = (
    <Export
      name="排名追踪"
      loading={
        data.loading || search !== term.trim() || (!selection.length && (known.loading || missing.loading))
      }
      partial={!selection.length && all.length < data.data?.matched}
      rows={selection.length ? selection : rows}
    />
  );
  return (
    <div className="stack tracking-view">
      {manage && (
        <Restore
          items={manage === 'remove' ? selection.map((x) => x.keyword) : changes.data?.removed || []}
          version={changes.data?.updated}
          mode={manage}
          close={() => {
            openManage('');
            choose([]);
          }}
        />
      )}
      {changes.error && <Problem message={changes.error} retry={changes.retry} />}
      <div className="toolsbar rank-tools">
        <Btn
          icon={<Plus />}
          primary
          onClick={() =>
            w.detail(
              'rankAdd',
              all.map((x) => x.keyword),
            )
          }
        >
          {tx('添加关键词')}
        </Btn>
        <div className="rank-import">{importAction}</div>
        <input
          type="file"
          hidden
          accept=".csv,.txt"
          ref={input}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) file(f);
          }}
        />
        <Seg
          options={[
            ['all', '全部'],
            ['improved', '排名上升'],
            ['declined', '排名下降'],
          ]}
          value={view}
          onChange={mode}
        />
        <Input value={term} onChange={set} placeholder={tx('筛选已追踪的词')} />
        <div className="right">{exportAction}</div>
      </div>
      {selection.length > 0 && (
        <div className="row wrap">
          <span>
            {tx('已选择 ')}
            {selection.length}
            {tx(' 个关键词')}
          </span>
          <Btn sm onClick={() => choose([])}>
            {tx('取消选择')}
          </Btn>
          <Btn
            sm
            onClick={() =>
              w.detail('cluster', { rules: selection.map((r) => ({ type: 'exact', value: r.keyword })) })
            }
          >
            {tx('新建关键词分组')}
          </Btn>
          <Btn
            sm
            icon={<Trash2 />}
            className="bad"
            onClick={() => openManage('remove')}
            disabled={!changes.data}
          >
            {tx('取消追踪')}
          </Btn>
        </div>
      )}
      <section className="panel">
        <Wait state={data} table>
          <Table
            sticky
            key={w.site + w.type + view + search}
            cap={50}
            classname="insight rank"
            rows={rows}
            defaultSort="position"
            desc={false}
            selected={(r) => chosen.includes(r.keyword)}
            click={(r) => w.detail('query', r.keyword)}
            cols={[
              {
                key: '',
                label: (
                  <input
                    type="checkbox"
                    aria-label={tx('全选')}
                    checked={rows.length > 0 && selection.length === rows.length}
                    onChange={() =>
                      choose(selection.length === rows.length ? [] : rows.map((r) => r.keyword))
                    }
                  />
                ),
                w: 38,
                render: (r) => (
                  <input
                    type="checkbox"
                    aria-label={tx('选择 ') + r.keyword}
                    checked={chosen.includes(r.keyword)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggle(r.keyword)}
                  />
                ),
              },
              {
                key: 'keyword',
                render: (r) => <LabelBar k="keyword" r={r} max={max} metric="clicks" wrap />,
              },
              { key: 'position', render: (r) => fixed(r.position) },
              {
                key: 'position_change',
                label: '变化',
                render: (r) => <Arrow opposite precision={1} n={r.position_change} />,
              },
              {
                key: '',
                label: '排名走势',
                align: 'center',
                render: (r) => (
                  <RowSpark values={r.trend || []} color="#f59e0b" title={tx('排名走势')} rank />
                ),
              },
              { key: 'clicks' },
              { key: 'impressions' },
              {
                key: 'ctr',
                render: (r) => (r.ctr == null ? '—' : Number(Number(r.ctr).toFixed(2)) + '%'),
              },
              {
                key: 'page',
                label: '排名页面',
                render: (r) => (
                  <div className="row">
                    <button
                      title={r.page}
                      className="muted clip sensitive text-left"
                      onClick={(e) => {
                        if (r.page) {
                          e.stopPropagation();
                          w.detail('page', r.page);
                        }
                      }}
                    >
                      {path(r.page)}
                    </button>
                    {r.prev_page && r.page && r.prev_page !== r.page && (
                      <span className="pill orange" title={tx('上期 ') + r.prev_page}>
                        {tx('换页')}
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: 'status',
                align: 'center',
                label: '状态',
                render: (r) => (
                  <span className={'pill ' + (trackStatus[r.status]?.[1] || '')}>
                    {tx(trackStatus[r.status]?.[0] || r.status)}
                  </span>
                ),
              },
            ]}
            empty={search ? tx('没有匹配的关键词') : tx('暂无追踪关键词')}
          />
        </Wait>
      </section>
      {known.error && <Problem message={known.error} retry={known.retry} />}
      {missing.error && <Problem message={missing.error} retry={missing.retry} />}
      {data.data && (
        <div className="between wrap fine rank-caption">
          <span>
            {tx('共追踪 ')}
            {num(data.data.tracked_keywords)}
            {tx(' 个关键词 · 已显示 ')}
            {rows.length} / {num(data.data.matched)}
            {search === term.trim() && data.data.matched > rows.length
              ? tx(' · 输入关键词可在全部记录中检索')
              : ''}
          </span>
          {known.data?.tracked && data.data.matched > rows.length && search === term.trim() && (
            <Btn sm disabled={missing.loading} title={missing.error || ''} onClick={missing.retry}>
              {missing.loading ? tx('正在补齐…') : tx('读取其余追踪词')}
            </Btn>
          )}
          {!!changes.data?.removed?.length && (
            <Btn sm onClick={() => openManage('rank')}>
              {tx('已移除的关键词')} ({changes.data.removed.length})
            </Btn>
          )}
        </div>
      )}
      <div className="rank-mobile-files row wrap">
        {importAction}
        {exportAction}
      </div>
      {data.data?.distribution && (
        <div className="panel p16 stack">
          <h3>{tx('排名分布')}</h3>
          <div className="rank-bars">
            {Object.entries({ ...data.data.distribution, 无展示: data.data.no_impressions }).map(
              ([k, v], i) => (
                <div key={k}>
                  <small>{tx(k)}</small>
                  <h2>{num(v)}</h2>
                  <Bar v={v as number} max={data.data.tracked_keywords} color={colors[i]} />
                </div>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export function AddTracking({
  close,
  initial,
  imported,
}: {
  close: () => void;
  initial: string[];
  imported?: boolean;
}) {
  const tx = useText();
  const w = useWork(),
    [search, set] = useState(''),
    [input, edit] = useState(imported ? initial.join('\n') : ''),
    [busy, run] = useState(false),
    [err, fail] = useState(''),
    [done, add] = useState<string[]>(imported ? [] : initial);
  const delayed = useDelayed(search.trim());
  const info = useRead(
    'query_gsc',
    rawArgs(
      {
        ...w,
        days: 90,
        start: '',
        end: '',
        filters: [{ dimension: 'query', operator: 'contains', expression: delayed }],
      },
      ['query'],
      { row_limit: 25000 },
    ),
    !!delayed && !imported,
  );
  const trackedKeys = useRead(
    'get_rank_tracking',
    tracked(w.site, delayed, 'all', w.type),
    !!delayed && !imported,
  );
  const changes = useRead('@changes', { site: w.site, action: 'list' });
  const existing = new Set(
    [...done, ...(trackedKeys.data?.keywords || []).map((k: Obj) => k.keyword)].map((key: string) =>
      key.trim().toLowerCase(),
    ),
  );
  const term = search.trim();
  const searching = !!term && (term !== delayed || trackedKeys.loading || info.loading);
  const isTracked = (key: string) => existing.has(key.trim().toLowerCase());
  const results: Obj[] = [...(info.data?.rows || [])]
    .filter((r) => typeof r.query === 'string' && r.query.toLowerCase().includes(delayed.toLowerCase()))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 50);
  const list = split(input);
  async function save(words: string[]) {
    if (busy || !words.length) return;
    if (words.length > 100 || words.some((x) => x.length > 200)) {
      fail('每次最多添加 100 个关键词，单个关键词最多 200 字。');
      return;
    }
    run(true);
    fail('');
    try {
      const removed = new Set<string>((changes.data?.removed || []).map((s: string) => s.toLowerCase()));
      const revive = words.filter((word) => removed.has(word.toLowerCase()));
      const fresh = words.filter((word) => !removed.has(word.toLowerCase()));
      if (revive.length)
        await request('changes', {
          site: w.site,
          action: 'rank.restore',
          keywords: revive,
          confirmed: true,
          updated: changes.data?.updated,
        });
      const result = fresh.length
        ? await mutate('add_rank_tracking_keywords', { site_url: w.site, keywords: fresh })
        : {};
      const skipped = result.skipped || [];
      const skippedSet = new Set(Array.isArray(skipped) ? skipped.map((s: any) => s.keyword || s) : []);
      add((prev) => [...prev, ...words.filter((x) => !skippedSet.has(x))]);
      w.refresh();
      if (skippedSet.size) {
        fail('未添加 ' + [...skippedSet].join('、'));
        if (imported) edit([...skippedSet].join('\n'));
      } else {
        w.notify('已保存到排名追踪' + (result.total_tracked ? ' · 共 ' + result.total_tracked + ' 个' : ''));
        if (imported) close();
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      close={busy ? () => {} : close}
      title={imported ? tx('导入 CSV / TXT') : tx('添加关键词')}
      width={576}
      klass="rank-editor"
      footer={
        <>
          {imported && (
            <Btn disabled={busy} onClick={close}>
              {tx('取消')}
            </Btn>
          )}
          <Btn
            primary
            disabled={busy || (!!imported && (!list.length || list.length > 100 || !changes.data))}
            onClick={() => (imported ? save(list) : close())}
          >
            {busy ? tx('保存中…') : imported ? tx('添加 ') + list.length + tx(' 个关键词') : tx('完成')}
          </Btn>
        </>
      }
    >
      <div className="stack tight">
        {imported ? (
          <>
            <textarea
              className="textctl"
              rows={12}
              placeholder={tx('每行一个关键词')}
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
            <small>{tx('每行一个关键词，已去重。确认后写入账号的排名追踪，每次最多 100 个。')}</small>
          </>
        ) : (
          <>
            <input
              autoFocus
              className="textctl"
              placeholder={tx('搜索本站的查询词')}
              aria-label={tx('搜索本站的查询词')}
              value={search}
              disabled={busy}
              onChange={(e) => {
                set(e.target.value);
                fail('');
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text/plain');
                if (pasted.trim().includes('\n')) {
                  e.preventDefault();
                  w.detail('rankImport', { keywords: split(pasted) });
                }
              }}
            />
            <small>{tx('所选周期内包含这段文字的查询词，按展示量排序，最多 50 个。')}</small>
            {term &&
              (searching ? (
                <Busy />
              ) : (
                <Wait state={info}>
                  {trackedKeys.error && <Problem message={trackedKeys.error} retry={trackedKeys.retry} />}
                  <div className="panel search-results">
                    {results.map((r) => (
                      <div className="row" key={r.query}>
                        <span className="grow sensitive">{r.query}</span>
                        <small>
                          {tx('排名 ')}
                          {fixed(r.position)}
                        </small>
                        <small>
                          {tx('展示 ')}
                          {compact(r.impressions)}
                        </small>
                        {isTracked(r.query) ? (
                          <small className="row">
                            <Check size={13} />
                            {tx('已追踪')}
                          </small>
                        ) : (
                          <Btn
                            sm
                            disabled={busy || !changes.data || !!trackedKeys.error}
                            onClick={() => save([r.query])}
                            icon={<Plus />}
                          >
                            {tx('添加')}
                          </Btn>
                        )}
                      </div>
                    ))}
                    {!results.length && (
                      <div className="no-match fine">{tx('所选周期内没有包含这段文字的查询词。')}</div>
                    )}
                    {!isTracked(term) &&
                      !results.some((row) => row.query.toLowerCase() === term.toLowerCase()) && (
                        <div className="row manual-term">
                          <div className="grow">
                            <div className="clip sensitive" title={term}>
                              {tx('添加')}「{term}」
                            </div>
                            <small>{tx('GSC 里暂时没有这个词的数据，有展示后就会显示。')}</small>
                          </div>
                          <Btn
                            sm
                            disabled={busy || !changes.data || !!trackedKeys.error}
                            onClick={() => save([term])}
                            icon={<Plus />}
                          >
                            {tx('添加')}
                          </Btn>
                        </div>
                      )}
                  </div>
                </Wait>
              ))}
          </>
        )}
        {changes.error && <Problem message={changes.error} retry={changes.retry} />}
        {err && <Problem message={err} />}
      </div>
    </Modal>
  );
}
