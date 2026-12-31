'use client';
import { canCompare } from './gsc-ranges';
import { pairQueries, seriesData } from './gsc-view';
import { gap, localHour } from './gsc-period';
export { pairQueries } from './gsc-view';
import { CountryFlag } from './country-flag';
import { BrandOverview, SearchBreakdown, DeviceOverview } from './search-panels';
import { dimensionReport, overviewLimit, contentCandidates } from './dimension-export';
import { shortRange, NoteIcon, type Comparison } from './timeline';
import { compareWindow, scopePages } from '@/lib/seo/compare';
import { useText } from './i18n';
import React, { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Plus,
  Info,
  Maximize2,
  Minimize2,
  Folder,
  Pencil,
  Sparkles,
  Expand as More,
  BookOpen,
  Tags,
  Search,
  Download,
  Smartphone,
  Monitor,
  Tablet,
} from 'lucide-react';
import {
  type Obj,
  type View,
  blankView,
  type ContextType,
  day,
  countDays,
  useWork,
  useRead,
  useAsync,
  useUpdates,
  usePref,
  download,
  rawArgs,
  aggregate,
  delta,
  change,
  compact,
  num,
  fixed,
  pct,
  path,
  split,
  queryless,
  dims,
  ops,
  pair,
  domain,
} from './data';
import {
  Btn,
  IconBtn,
  Busy,
  Problem,
  Wait,
  Table,
  Arrow,
  Seg,
  Input,
  Export,
  Expand,
  Modal,
  Bar,
  Dot,
  TotalStrip,
  labels,
  colors,
  valueText,
  Notice,
} from './ui';
import { KPIs, Chart, Google, metrics, RowSpark, Spark, inks } from './chart';
import { FilterBar, groupFilters, escapeRx } from './filters';
import { countryName, mergeGroups, isContent, brandLabel, brandDim } from './filter-model';
export { countryName };
export const defaultDates = (w: View) =>
  !w.gsc && w.days <= 90 && !w.start && w.compare !== 'year' && w.compare !== 'custom' && !w.filters.length;
export function alignRows(a: Obj, b: Obj | null, dim: string, includeLost = true) {
  const map = new Map<string, Obj>((b?.rows || []).map((r: Obj) => [r[dim], r]));
  const empty = { clicks: 0, impressions: 0 };
  const rows = (a.rows || []).map((r: Obj) => {
    const old = map.get(r[dim]);
    map.delete(r[dim]);
    return pair(r, old || (b?.rows?.length && !b.has_more ? empty : {}));
  });
  return {
    rows,
    lost: includeLost ? Array.from(map.values(), (r) => pair({ [dim]: r[dim], ...empty }, r)) : [],
  };
}
export function useMetrics() {
  const [active, set] = useState(['clicks', 'impressions']);
  return {
    active,
    toggle: (k: string) =>
      set((a) =>
        a.includes(k)
          ? a.length > 1
            ? a.filter((x) => x !== k)
            : a
          : metrics.filter((x) => a.includes(x) || x === k),
      ),
  };
}
export function useDaily(w: View) {
  return useAsync(
    'daily-' + JSON.stringify([rawArgs(w, ['date']), w.gsc, w.live]) + w.compare + w.prevStart + w.prevEnd,
    async () => {
      const { a, b } = await pairQueries(w, ['date'], 500);
      return seriesData(w, a, b);
    },
  );
}
export function Lazy({ children, height = 350 }: { children: ReactNode; height?: number }) {
  const [ok, set] = useState(false),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          set(true);
          obs.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    obs.observe(box);
    return () => obs.disconnect();
  }, []);
  return ok ? <>{children}</> : <div ref={ref} style={{ minHeight: height }} />;
}
function Freshness({ data }: { data?: Obj }) {
  const tx = useText(), w = useWork(), hours = w.gsc?.hours;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const range = hours ? hours.now.length
    ? localHour(hours.now[0]) + ' – ' + localHour(hours.now.at(-1)!) + ' · ' + zone
    : hours.latest != null ? tx('数据截至') + ' ' + localHour(hours.latest) + ' · ' + zone : ''
    : data?.start && data.end ? data.start + ' – ' + data.end + ' · PT' : '';
  return (
    <div className="gsc-freshness">
      <h3>{tx('搜索表现')}</h3>
      <small aria-live="polite">
        {range}
        {hours && <>{range && ' · '}{tx('每 15 分钟刷新')}</>}
        {w.gscClock?.data?.fallback && <> · {tx('仅完整数据')}</>}
        {data?.partial && <span className="preliminary"> · {tx('短虚线为未定稿数据')}</span>}
        {w.compare === 'week' && data && !data.hasCompare && <span> · {tx('上周同期超出小时数据范围')}</span>}
        {data?.missing && !data?.empty && <> · {tx('未返回的时段留空')}</>}
      </small>
    </div>
  );
}
export function Dashboard() {
  const w = useWork(), tx = useText(), clock = w.gscClock;
  const m = useMetrics();
  const [style, setStyle] = useState(() => {
    try { return localStorage.getItem('studio.gsc.chartStyle') === 'classic' ? 'classic' : 'ink'; }
    catch { return 'ink'; }
  });
  const picker = <Seg aria="图表样式" small className="gsc-style"
    options={[['classic', '原版'], ['ink', '点阵']]} value={style}
    onChange={next => {
      setStyle(next);
      try { localStorage.setItem('studio.gsc.chartStyle', next); } catch { /* Storage may be disabled. */ }
    }} />;
  if (clock?.loading || (clock?.error && w.live) || (w.gsc?.hours && !w.gsc.hours.now.length))
    return (
      <>
        <FilterBar extra={picker} />
        {clock?.loading ? <Busy /> : clock?.error ? <Problem message={clock.error} retry={clock.retry} /> :
          <section className="panel gsc-plot">
            <Freshness />
            <div className="gsc-wait">{tx('等待 Google 更新小时数据')}</div>
          </section>}
      </>
    );
  return <>
    <FilterBar extra={picker} />
    <GscDashboard key={w.live || 'calendar'} m={m} dither={style === 'ink'} />
  </>;
}
function GscDashboard({ m, dither }: { m: ReturnType<typeof useMetrics>; dither: boolean }) {
  const tx = useText();
  const w = useWork(),
    standard = defaultDates(w),
    noQuery = queryless(w.type);
  const native = useRead(
    'get_dashboard',
    { site_url: w.site, days: w.days, limit: 100, search_type: w.type },
    standard,
  );
  const time = useDaily(w),
    notes = useRead('get_notes', { site_url: w.site, limit: 500 }, !w.live),
    updates = useUpdates();
  const data = native.data,
    totals = data?.totals || time.data?.totals;
  const lastTotals = useRef<Obj | undefined>(undefined);
  useEffect(() => {
    if (totals) lastTotals.current = totals;
  }, [totals]);
  const [localEvent, save] = useState<{
    title: string;
    kind: string;
    count: number;
    before: View;
    end: string;
    update?: string;
  } | null>(null);
  const google = updates.find(
    (u) => u.start === (localEvent?.update || w.update) && u.end && day(1, u.end) === w.start,
  );
  const inNote = w.noteCompare;
  const comparedNote = inNote && notes.data?.notes?.find((n: Obj) => n.id === inNote.id);
  const event =
    localEvent ||
    (inNote && comparedNote && w.compare === 'custom' && w.start && w.end
      ? {
          title: comparedNote.title,
          kind: 'note',
          count: comparedNote.scope === 'specific' ? comparedNote.page_urls?.length || 0 : 0,
          before: inNote.before,
          end: w.end,
        }
      : null) ||
    (w.update && w.compare === 'custom' && w.start && w.end
      ? {
          title: google?.name || tx('自定义') + ' ' + w.update,
          kind: google ? 'google' : 'custom',
          count: 0,
          before: {
            ...blankView,
            site: w.site,
            tab: w.tab,
            type: w.type,
            update: undefined,
            prevStart: '',
            prevEnd: '',
          },
          end: w.end,
        }
      : null);
  const timeline: Comparison = (start, end, kind, title, urls = []) => {
    const win = compareWindow(start, end, w.user.asOf || day(-2));
    if (win.pending !== 0) return;
    const { pending, ...dates } = win;
    const before: View = {
      site: w.site,
      tab: w.tab,
      days: w.days,
      compare: w.compare,
      type: w.type,
      start: w.start,
      end: w.end,
      prevStart: w.prevStart,
      prevEnd: w.prevEnd,
      filters: w.filters,
      update: w.update,
    };
    try {
      const filters = scopePages(w.filters, urls);
      const update = kind === 'google' ? start : undefined;
      save({ title, kind, count: urls.length, before: event?.before || before, end: win.end, update });
      w.nav({ ...dates, compare: 'custom', filters, update });
    } catch (e: any) {
      w.notify(e.message);
    }
  };
  useEffect(() => {
    if (
      localEvent &&
      (localEvent.end !== w.end || w.compare !== 'custom' || localEvent.before.site !== w.site)
    )
      save(null);
  }, [w.end, w.compare, w.site, localEvent]);
  const liveKeys = m.active.filter((k) => k !== 'position' || !noQuery);
  const vs = w.compare !== 'off' && (standard || time.data?.hasCompare);
  return (
      <div className={'stack loose' + (dither ? ' gsc-dither' : '')}>
        {event && w.prevStart && w.prevEnd && (
          <div className={'panel time-compare' + (event.kind === 'note' ? ' time-note' : '')}>
            <div className="compare-description">
              {event.kind === 'google' && <Google size={16} />}
              {event.kind === 'note' && <NoteIcon />}
              <div>
                <b>
                  {event.title} ·{' '}
                  {tx(
                    event.kind === 'note'
                      ? '笔记前后 14 天对比'
                      : event.kind === 'google'
                        ? '更新前后 14 天对比'
                        : '前后 14 天对比',
                  ).replace('14', String(w.days))}
                </b>
                <p className="fine">
                  {tx(event.kind === 'google' ? '更新后' : '变更后')} {shortRange(w.start, w.end, tx)}{' '}
                  {tx('对比')} {tx(event.kind === 'google' ? '更新前' : '变更前')}{' '}
                  {shortRange(w.prevStart, w.prevEnd, tx)}{' '}
                  {event.count > 0 && (
                    <>
                      {' '}
                      · {tx('已自动筛选')} {event.count} {tx('个页面')}
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="row compare-actions">
              {event.kind === 'google' && google && (
                <a
                  className="muted"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    'https://status.search.google.com/' +
                    ('incident' in google && typeof google.incident === 'string' && google.incident
                      ? 'incidents/' + encodeURIComponent(google.incident)
                      : '')
                  }
                >
                  {tx('查看官方说明')}
                </a>
              )}
              <Btn
                sm
                onClick={() => {
                  w.nav({
                    ...event.before,
                    update: event.before.update,
                    noteCompare: undefined,
                    prevStart: event.before.prevStart,
                    prevEnd: event.before.prevEnd,
                  });
                  save(null);
                }}
              >
                {tx('恢复原周期')}
              </Btn>
            </div>
          </div>
        )}
        <div className="stack">
          {w.gscClock?.error && <Problem message={w.gscClock.error} retry={w.gscClock.retry} />}
          {native.error && <Problem message={native.error} retry={native.retry} />}
          {totals ? (
            <KPIs
              data={totals}
              trendRows={dither ? (time.data?.rows ?? []) : undefined}
              from={lastTotals.current}
              active={liveKeys}
              toggle={m.toggle}
              compare={vs}
              unavailable={w.compare !== 'off' && w.days > 242 && !vs}
              disabled={noQuery ? ['position'] : []}
            />
          ) : time.loading ? (
            <div className="panel pulse kpi-pulse" />
          ) : null}
          <section className="panel gsc-plot">
            <Freshness data={time.data} />
            <Wait state={time}>
              {time.data?.empty ? <div className="gsc-wait">{tx('当前范围暂无数据')}</div> :
              <Chart
                dither={dither}
                keys={liveKeys.length ? liveKeys : ['clicks']}
                rows={time.data?.rows}
                compare={vs}
                markers={!w.live}
                notes={w.live ? [] : notes.data?.notes}
                updates={w.live ? [] : updates}
                timeline={w.live ? undefined : timeline}
              />}
            </Wait>
          </section>
          {w.days > 242 && w.compare !== 'off' && !vs && (
            <Notice>{tx('当前时间范围超出可对比的历史窗口，仅展示当前周期。')}</Notice>
          )}
        </div>
        <div className="grid2 report-pair">
          {!noQuery ? <GroupPanel /> : <DeviceOverview initial={data?.devices} />}
          <PageGroupPanel initial={data?.top_pages || []} />
        </div>
        <Lazy>
          <div className="grid2 report-pair">
            {!noQuery && <DimensionPanel dimension="query" initial={data?.top_queries} />}
            <DimensionPanel dimension="page" initial={data?.top_pages} />
          </div>
        </Lazy>
        {!noQuery && !w.live && (
          <Lazy height={canCompare(w) ? 1010 : 396}>
            <SearchBreakdown time={time} />
          </Lazy>
        )}
        {w.live && !noQuery && <small className="fine">{tx('按日统计的查询词变化和品牌分析请切换到日视图查看。')}</small>}
        <Lazy height={640}>
          <div className="grid2 report-pair source-pair">
            {!noQuery && (w.live ? <DeviceOverview /> : <BrandOverview time={time} />)}
            <DimensionPanel dimension="country" initial={data?.top_countries} />
          </div>
        </Lazy>
      </div>
  );
}
export function Perspective({
  kind,
  subtitle,
  trend,
  setTrend,
  onNew,
  children,
  extra,
  full,
  hideModes = false,
}: {
  kind: string;
  subtitle?: string;
  trend: string;
  setTrend: (s: string) => void;
  onNew?: () => void;
  children: ReactNode;
  extra?: ReactNode;
  full?: ReactNode;
  hideModes?: boolean;
}) {
  const tx = useText();
  const [expanded, set] = useState(false);
  return (
    <section className="panel group-panel">
      <div className="headrow group-heading">
        <h3 title={subtitle}>{tx(kind)}</h3>
        {subtitle && <span className="sr-only">{subtitle}</span>}
        <Info className="muted" size={14}>
          <title>{tx(kind)}</title>
        </Info>
        <div className="row right gap6">
          {!hideModes && <Seg small options={['全部', '上升', '下降']} value={trend} onChange={setTrend} />}
          {onNew && (
            <IconBtn title={tx('新建')} className="bordered" onClick={onNew}>
              <Plus />
            </IconBtn>
          )}
          {full && (
            <IconBtn title={tx('展开完整表格')} className="bordered expand-group" onClick={() => set(true)}>
              <Maximize2 />
            </IconBtn>
          )}
          {extra}
        </div>
      </div>
      {children}
      {expanded && (
        <Modal title={tx(kind)} close={() => set(false)} width={960}>
          {full}
        </Modal>
      )}
    </section>
  );
}
const filterTrend = (rows: Obj[], mode: string) =>
  rows.filter(
    (r) =>
      mode === '全部' ||
      (r.prev_clicks != null && (mode === '上升' ? r.clicks > r.prev_clicks : r.clicks < r.prev_clicks)),
  );
function groupNum(r: Obj, k: string) {
  const n = r[k],
    d = change(n, r['prev_' + k]);
  return (
    <div className="figures stat-val">
      <b>{compact(n)}</b>
      <div>
        <Arrow n={d} percent signed empty={d === 0 ? '0%' : '—'} />
      </div>
    </div>
  );
}
function TrendMetric({ value, set }: { value: string; set: (v: string) => void }) {
  const tx = useText();
  return (
    <select
      aria-label={tx('趋势指标')}
      value={value}
      onChange={(e) => set(e.target.value)}
      style={{ background: 'transparent', color: 'inherit', fontSize: 12 }}
    >
      {Object.entries({ clicks: '点击', impressions: '展示', ctr: '点击率', position: '排名' }).map(
        ([k, v]) => (
          <option key={k} value={k}>
            {tx(v)}
          </option>
        ),
      )}
    </select>
  );
}
function GroupSpark({ g, metric }: { g: Obj; metric: string }) {
  const w = useWork();
  const filters = groupFilters(g);
  const view = { ...w, filters: [...w.filters, ...filters], compare: 'off' };
  const state = useAsync(
    'group-spark' + JSON.stringify([rawArgs(view, ['date']), w.gsc?.hours]),
    async () => {
      const { a } = await pairQueries(view, ['date'], 500);
      return seriesData(view, a, null).rows;
    },
    !!filters[0]?.expression && !g.daily,
  );
  const rows = g.daily || state.data;
  return state.error ? (
    <span className="fine" title={state.error}>
      —
    </span>
  ) : rows ? (
    <RowSpark
      values={rows.map((r: Obj) => r[metric] ?? null)}
      rank={metric === 'position'}
      width={66}
      height={24}
    />
  ) : (
    <div className="pulse" />
  );
}
export function groupsArgs(w: View) {
  return {
    site_url: w.site,
    days: Math.min(480, w.days),
    search_type: ['web', 'image', 'video', 'news'].includes(w.type) ? w.type : 'web',
    include_queries: true,
    unclustered_limit: 50,
  };
}
function GroupPanel() {
  const [trendMetric, setTrendMetric] = useState('clicks');
  const tx = useText();
  const w = useWork(),
    [mode, setMode] = useState('全部');
  const state = useRead('get_topic_clusters', groupsArgs(w));
  const performance = useAsync(
    'topics' + JSON.stringify([rawArgs(w, ['query']), w.gsc?.hours]) + w.compare + w.prevStart + w.prevEnd,
    () => pairQueries(w, ['query'], 25000),
    !defaultDates(w) && !!state.data?.clusters?.length,
  );
  const data = state.data;
  const all: Obj[] = useMemo(() => {
    if (!performance.data) return w.gsc && data?.clusters?.length ? [] : data?.clusters || [];
    return (data?.clusters || []).map((g: Obj) => {
      const tests = groupFilters(g).map((f) => {
        let re: RegExp;
        try {
          re = new RegExp(f.expression.replace(/^\(\?i\)/, ''), 'i');
        } catch {
          return () => false;
        }
        return (s: string) => re.test(s) !== (f.operator === 'excludingRegex');
      });
      const filter = (r: Obj) => tests.every((t) => t(r.query));
      const now = performance.data.a.rows.filter(filter),
        last = performance.data.b?.rows?.filter(filter) || [];
      return {
        ...g,
        ...pair(now.length ? aggregate(now) : gap, last.length ? aggregate(last) : gap),
        matched_queries: now,
        query_count: now.length,
        daily: now.length ? undefined : [],
      };
    });
  }, [data, performance.data, w.gsc]);
  const rows = filterTrend(all, mode),
    max = Math.max(...rows.map((r) => r.clicks), 0);
  const select = (g: Obj) =>
    w.nav({
      filters: [...w.filters.filter((x) => !['query', brandDim].includes(x.dimension)), ...groupFilters(g)],
    });
  const full = all.length ? (
    <div className="stack">
      <div className="row wrap">
        <Seg small options={['全部', '上升', '下降']} value={mode} onChange={setMode} />
        <span className="right" />
        <Btn sm icon={<Plus />} onClick={() => w.detail('cluster', {})}>
          {tx('新建')}
        </Btn>
        <Export rows={rows} name="关键词分组" small />
      </div>
      <Table
        rows={rows}
        click={select}
        cols={[
          { key: 'name', label: '关键词分组', w: '34%' },
          'query_count',
          'clicks',
          'impressions',
          'ctr',
          'position',
          {
            key: '',
            w: 48,
            render: (g) => (
              <IconBtn
                title={tx('编辑')}
                onClick={(e) => {
                  e.stopPropagation();
                  w.detail('cluster', g);
                }}
              >
                <Pencil />
              </IconBtn>
            ),
          },
        ]}
      />
    </div>
  ) : null;
  return (
    <Perspective
      kind="关键词分组"
      subtitle={data ? all.length + tx(' 个关键词分组') : ''}
      extra={<TrendMetric value={trendMetric} set={setTrendMetric} />}
      trend={mode}
      setTrend={setMode}
      onNew={() => w.detail('cluster', {})}
      full={full}
      hideModes={!all.length}
    >
      {performance.error && <Problem message={performance.error} retry={performance.retry} />}
      <Wait state={performance.loading ? performance : state}>
        {all.length ? (
          <Table
            rows={rows}
            classname="minitable"
            defaultSort="clicks"
            click={select}
            cols={[
              {
                key: 'name',
                label: '关键词分组',
                render: (r) => (
                  <div className="relative group-label">
                    <div className="clip sensitive" title={r.name}>
                      {r.name}
                    </div>
                    <Bar v={r.clicks} max={max} thin />
                    <IconBtn
                      title={tx('编辑')}
                      onClick={(e) => {
                        e.stopPropagation();
                        w.detail('cluster', r);
                      }}
                    >
                      <Pencil />
                    </IconBtn>
                  </div>
                ),
              },
              { key: 'clicks', w: 60, render: (r) => groupNum(r, 'clicks') },
              { key: 'impressions', w: 61, render: (r) => groupNum(r, 'impressions') },
              {
                key: '',
                label: <>{tx('趋势')}</>,
                w: 98,
                sort: false,
                render: (r) => <GroupSpark g={r} metric={trendMetric} />,
              },
            ]}
          />
        ) : (
          <div className="p16 stack">
            <p className="muted">{tx('把相关查询词放进同一个分组，比较点击、展示和排名。')}</p>
            <Btn onClick={() => w.detail('cluster', {})} icon={<Plus />}>
              {tx('新建关键词分组')}
            </Btn>
          </div>
        )}
      </Wait>
    </Perspective>
  );
}
export function PageGroupPanel({ initial }: { initial: Obj[] }) {
  const [trendMetric, setTrendMetric] = useState('clicks');
  const tx = useText();
  const w = useWork(),
    [mode, setMode] = useState('全部'),
    prefs = usePref<Obj[]>('groups:' + w.site, []);
  const native = useRead('get_segment_trends', {
    site_url: w.site,
    days: Math.min(480, w.days),
    include_daily: true,
    search_type: w.type,
  });
  const current = useAsync(
    'suggest-content' + JSON.stringify([rawArgs(w, ['page']), w.gsc?.hours]),
    async () => (await pairQueries({ ...w, compare: 'off' }, ['page'], 500)).a,
    !native.loading && !native.data?.groups?.length && !prefs.value?.length,
  );
  const rows: Obj[] = current.data?.rows || initial;
  const candidates = useMemo(() => contentCandidates(rows), [rows]);
  const groups = mergeGroups(native.data?.groups || [], prefs.value, w.profile.lang).filter(isContent);
  const create = (c: Obj[]) =>
    prefs
      .save([
        ...prefs.value,
        ...c
          .filter((x) => !groups.some((g) => g.name === x.name))
          .map((x) => ({
            kind: 'content',
            name: x.name,
            id: 'page-' + crypto.randomUUID(),
            dimension: 'page',
            operator: 'includingRegex',
            expression: '^https?://[^/]+/' + x.prefix + '(?:/|[?]|$)',
          })),
      ])
      .catch((e) => w.notify(e.message));
  return (
    <Perspective
      kind="内容分组"
      extra={<TrendMetric value={trendMetric} set={setTrendMetric} />}
      trend={mode}
      setTrend={setMode}
      onNew={() => w.detail('preset', { kind: 'content', dimension: 'page' })}
      hideModes={!groups.length}
    >
      {groups.length ? (
        <div className="group-list">
          {groups.map((g) => (
            <LocalGroup key={g.id} group={g} mode={mode} trendMetric={trendMetric} />
          ))}
        </div>
      ) : (
        <div className="p16 stack tight content-suggest">
          <p>{tx('按 URL 路径或规则（如 /blog/、/products/ 或首页）归类页面，对比各内容板块表现。')}</p>
          {!!candidates.length && (
            <>
              <div className="between">
                <span className="row gap4">
                  <Sparkles size={13} />
                  {tx('从当前数据一键添加')}
                </span>
                <button className="semibold" onClick={() => create(candidates)}>
                  {tx('一键添加全部（')}
                  {candidates.length}
                  {tx('）')}
                </button>
              </div>
              <div className="row wrap">
                {candidates.map((c) => (
                  <Btn sm key={c.name} onClick={() => create([c])}>
                    {c.name} <span className="muted">{compact(c.clicks)}</span>
                    <Plus />
                  </Btn>
                ))}
              </div>
            </>
          )}
          {current.error && <Problem message={current.error} retry={current.retry} />}
        </div>
      )}
    </Perspective>
  );
}
export function LocalGroup({
  group: g,
  trendMetric = 'clicks',
  mode = '全部',
  tile = false,
}: {
  group: Obj;
  trendMetric?: string;
  mode?: string;
  tile?: boolean;
}) {
  const tx = useText();
  const w = useWork(),
    f = groupFilters(g),
    ctx = { ...w, filters: w.gsc ? [...w.filters, ...f] : f };
  const state = useAsync(
    'localgroup' + JSON.stringify([rawArgs(ctx, ['date']), w.compare, w.prevStart, w.prevEnd, w.gsc?.hours]),
    async () => {
      const { a, b } = await pairQueries(ctx, ['date'], 500);
      const data = seriesData(ctx, a, b);
      return { ...g, ...data.totals, daily: data.rows };
    },
    (!!w.gsc || !g.daily) && !g.error,
  );
  const r = state.data || g;
  if (!state.loading && !filterTrend([r], mode).length) return null;
  return (
    <div className={tile ? 'panel preset-tile' : 'group-strip'}>
      <div className="between">
        <button className="clip text-left semibold sensitive" onClick={() => w.nav({ tab: '', filters: f })}>
          {g.name}
        </button>
        <IconBtn title={tx('编辑预设')} onClick={() => w.detail('preset', g)}>
          <Pencil />
        </IconBtn>
      </div>
      {tile && (
        <div className="clip fine" title={g.expression}>
          {tx(g.dimension === brandDim ? '品牌分类' : dims[g.dimension] || '查询词')} ·{' '}
          {tx(ops[g.operator] || '正则')} ·{' '}
          <span className="sensitive">
            {g.dimension === brandDim ? tx(brandLabel(g.expression)) : g.expression}
          </span>
          {g.more_conditions?.length ? ' +' + g.more_conditions.length : ''}
        </div>
      )}
      {tile && g.description && <small className="break sensitive">{g.description}</small>}
      <Wait state={g.error ? { ...state, error: g.error, retry: w.refresh } : state}>
        {tile ? (
          <div className="stack tight">
            <div className="grid4">
              {metrics.map((k, i) => (
                <div key={k}>
                  <small>{tx(labels[k])}</small>
                  <div className="semibold">{valueText(k, r[k])}</div>
                  {k !== 'ctr' && (
                    <small>
                      <Arrow
                        n={k === 'position' ? r.position_change : change(r[k], r['prev_' + k])}
                        percent={k !== 'position'}
                        opposite={k === 'position'}
                      />
                    </small>
                  )}
                </div>
              ))}
            </div>
            <Chart mini rows={r.daily} height={68} />
          </div>
        ) : (
          <div className="row">
            {groupNum(r, 'clicks')}
            {groupNum(r, 'impressions')}
            <Spark
              values={(r.daily || []).map((d: Obj) => d[trendMetric] ?? null)}
              reverse={trendMetric === 'position'}
              width={60}
            />
          </div>
        )}
      </Wait>
    </div>
  );
}

function MetricCell({ k, r }: { k: string; r: Obj }) {
  const v = r[k],
    prev = r['prev_' + k],
    dif = k === 'position' ? r.position_change : delta(v, prev);
  return (
    <div className="stat-val" title={prev != null ? 'vs ' + valueText(k, prev) : String(v ?? '')}>
      <b>{valueText(k, v)}</b>
      {dif != null && !!dif && (
        <div>
          <Arrow n={dif} precision={k === 'position' ? 1 : undefined} opposite={k === 'position'} />
        </div>
      )}
    </div>
  );
}
const devices: Obj = { MOBILE: '移动设备', DESKTOP: '桌面设备', TABLET: '平板电脑' };
export function StatsTable({
  dimension,
  rows,
  expanded = false,
  bing = false,
}: {
  dimension: string;
  rows: Obj[];
  expanded?: boolean;
  bing?: boolean;
}) {
  const w = useWork(),
    max = Math.max(0, ...rows.map((r) => r.clicks || r.prev_clicks || 0));
  const label = (s: string) =>
    dimension === 'page'
      ? path(s)
      : dimension === 'country'
        ? countryName(s, w.profile.lang)
        : dimension === 'device'
          ? devices[s] || s
          : s;
  const act = (r: Obj) => {
    if (bing) {
      w.detail('row', r);
      return;
    }
    if (expanded && ['query', 'page'].includes(dimension)) w.detail(dimension, r[dimension]);
    else
      w.nav({
        tab: '',
        filters: [
          ...w.filters.filter(
            (f) =>
              (f.dimension !== dimension || f.operator !== 'equals') &&
              !(dimension === 'query' && f.dimension === brandDim),
          ),
          { dimension, operator: 'equals', expression: r[dimension] },
        ],
      });
  };
  const cols = [
    {
      key: dimension,
      w: expanded ? '42%' : dimension === 'country' ? '40%' : '58%',
      render: (r: Obj) => (
        <div className="sensitive">
          <div
            title={label(r[dimension]) + ' · CTR ' + pct(r.ctr)}
            className={'medium ' + (expanded ? 'break' : 'clip')}
          >
            {!bing && dimension === 'country' && <CountryFlag value={r.country} />}
            {label(r[dimension])}
          </div>
          <Bar v={r.clicks || r.prev_clicks} max={max} thin />
        </div>
      ),
    },
    ...(expanded ? ['clicks', 'impressions', 'ctr', 'position'] : ['clicks', 'impressions', 'position'])
      .filter((k) => k !== 'position' || bing || !queryless(w.type))
      .map((k) => ({ key: k, render: (r: Obj) => <MetricCell r={r} k={k} /> })),
  ];
  return (
    <Table
      rows={rows}
      cols={cols}
      defaultSort="clicks"
      click={act}
      cap={expanded ? 150 : dimension === 'country' ? 20 : 50}
      classname={expanded ? 'detail-table' : bing ? 'minitable bing-dimension' : 'minitable gsc-dimension'}
    />
  );
}
export function DimensionPanel({
  dimension,
  initial,
  bing = false,
  preparing = false,
  title,
}: {
  dimension: string;
  initial?: Obj[];
  bing?: boolean;
  preparing?: boolean;
  title?: string;
}) {
  const tx = useText();
  const w = useWork(),
    [mode, set] = useState('全部'),
    [q, filter] = useState(''),
    [full, expand] = useState(false);
  const state = useAsync(
    'dim' + JSON.stringify([rawArgs(w, [dimension]), w.gsc?.hours]) + w.compare + w.prevStart + w.prevEnd,
    async () => {
      const { a, b } = await pairQueries(w, [dimension], overviewLimit(dimension));
      return { ...alignRows(a, b, dimension, false), partial: !!(a.has_more || b?.has_more) };
    },
    !bing,
  );
  const all: Obj[] = state.data?.rows || initial || [];
  const rows = useMemo(() => {
    const base = mode === '全部' ? all : filterTrend(all, mode);
    const needle = q.toLowerCase().trim();
    if (!needle) return base;
    return base.filter((r) =>
      (String(r[dimension]) + (dimension === 'country' ? ' ' + countryName(r.country, w.profile.lang) : ''))
        .toLowerCase()
        .includes(needle),
    );
  }, [all, mode, q, dimension, w.profile.lang]);
  const name = title || labels[dimension];
  const exportTable = (
    <Export
      rows={rows}
      name={name}
      small
      loading={!!preparing || state.loading}
      partial={!!state.error || !!state.data?.partial}
      onClick={
        !bing && rows.length
          ? () => {
              const { filename, text } = dimensionReport(dimension, rows, !queryless(w.type));
              download(filename, text, 'text/csv;charset=utf-8');
            }
          : undefined
      }
    />
  );
  const head = (
    <div className="headrow wrap">
      <h3>{tx(name)}</h3>
      <div className="right row wrap">
        <Seg value={mode} options={['全部', '上升', '下降']} onChange={set} />
        {exportTable}
        <IconBtn title={tx('展开完整表格')} className="table-enlarge" onClick={() => expand(true)}>
          <Maximize2 />
        </IconBtn>
      </div>
    </div>
  );
  const find = (
    <div className="lookup">
      <Input
        value={q}
        onChange={filter}
        placeholder={
          dimension === 'country'
            ? tx('搜索列表…')
            : dimension === 'page'
              ? tx('搜索页面路径…')
              : tx('搜索查询词…')
        }
      />
    </div>
  );
  return (
    <div className={'panel dashboard-dimension dim-' + dimension}>
      {head}
      {w.live && state.data?.partial && <p className="fine p12">{tx('按小时汇总，部分明细可能未返回。')}</p>}

      {(dimension === 'query' || dimension === 'page' || dimension === 'country') && find}
      {state.error && <Problem message={state.error} retry={state.retry} />}
      {state.loading && !initial ? (
        <Busy />
      ) : (
        <StatsTable
          key={[mode, q, dimension, w.site].join('|')}
          rows={rows}
          dimension={dimension}
          bing={bing}
        />
      )}
      {full && (
        <Modal width={1060} title={tx(name) + ' · ' + num(rows.length)} close={() => expand(false)}>
          <div className="between wrap">
            {find}
            {exportTable}
          </div>
          <StatsTable dimension={dimension} rows={rows} expanded bing={bing} />
        </Modal>
      )}
    </div>
  );
}
