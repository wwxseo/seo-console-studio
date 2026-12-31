'use client';
import React, { useMemo, useState } from 'react';
import { Stacks } from './column-chart';
import { toggleBand } from './axes';
import { Info, Maximize2 } from 'lucide-react';
import { useText } from './i18n';
import {
  useAsync,
  useWork,
  usePref,
  compact,
  num,
  pct,
  fixed,
  loadData,
  loadBreakdown,
  keyOf,
  rawArgs,
  previous,
  change,
  dateZH,
  type State,
  type ContextType,
  type Obj,
} from './data';
import {
  Arrow,
  Bar,
  Btn,
  Busy,
  IconBtn,
  Input,
  Export,
  Notice,
  Problem,
  Seg,
  Table,
  Wait,
  Modal,
} from './ui';
import { BrandAccess, useConnections } from './connections';
import { brandDim, deviceLabel, escapeRx } from './filter-model';
import {
  brandAliases,
  brandHistoryKey,
  eligibleHistory,
  aliasRule,
  coveredDays,
  withHistory,
  historicalList,
  type BrandHistory,
} from './brand-history';
import {
  readSearchPeriods,
  type Observations,
  compileSummary,
  rankCandidates,
  applyPositions,
  splitResidual,
  splitBrand,
  type Movement,
  type Summary,
  type DailyBar,
} from './search-summary';

const rankColors = ['#f59e0b', '#2563eb', '#60a5fa', '#bfdbfe'];
const sourceColors = ['#5e35b1', '#4285f4', '#94a3b8'];
const brandColors = ['var(--ink)', 'rgba(143,143,143,.6)', '#eb5e3d'];
const movementLabels = ['前 10', '11–20', '21–50', '51+'];
const rankLabels = ['1–3 名', '4–10 名', '11–20 名', '21+ 名'];
const sum = (v: number[]) => v.reduce((n, x) => n + x, 0);
const totals = (data: DailyBar[], count: number) =>
  Array.from({ length: count }, (_, i) => data.reduce((s, d) => s + (d.values[i] || 0), 0));
function Stripes({ values, colors, labels }: { values: number[]; colors: string[]; labels: string[] }) {
  const total = sum(values);
  return (
    <div className="source-stripe">
      {values.map((v, i) =>
        v > 0 ? (
          <span
            key={i}
            title={labels[i] + ' ' + pct((v / total) * 100)}
            style={{ flexGrow: v, background: colors[i] }}
          />
        ) : null,
      )}
    </div>
  );
}

async function observations(w: ContextType, through?: string) {
  const scope = keyOf('dashboard-queries', {});
  const { current, before } = await readSearchPeriods(
    (params) => {
      if (keyOf('dashboard-queries', {}) !== scope) throw Error('已刷新');
      return loadData('query_gsc', params);
    },
    rawArgs(w, ['query', 'date']),
    w.compare !== 'off' && w.days <= 242 ? (end) => previous(w, end) : undefined,
    through,
  );

  const refine = async (range: Observations) => {
    if (
      !range.boundary.size ||
      w.filters.some((f) => f.dimension === brandDim) ||
      scope !== keyOf('dashboard-queries', {})
    )
      return;
    const queries = [...new Set(Array.from(range.boundary.values(), (v) => v.query))];
    const terms: string[] = [];
    let bytes = 5;
    for (const term of queries) {
      const escaped = escapeRx(term);
      const size = new TextEncoder().encode(escaped).length + 1;
      if (bytes + size > 3600) continue;
      terms.push(escaped);
      bytes += size;
    }
    if (!terms.length) return;
    const filters = [
      ...w.filters,
      { dimension: 'query', operator: 'includingRegex', expression: '^(' + terms.join('|') + ')$' },
    ];
    const params = rawArgs(
      { ...w, filters, start: range.start, end: range.end },
      ['query', 'date', 'country', 'device'],
      { row_limit: 25000 },
    );
    const result = await loadData('query_gsc', params);
    if (scope === keyOf('dashboard-queries', {})) range.refine(result.rows ?? []);
  };
  await Promise.allSettled([refine(current), ...(before ? [refine(before)] : [])]);
  const result = compileSummary(current, before);
  if (!before || w.filters.some((f) => f.dimension === brandDim)) return result;
  const adjust = async (m: Movement, window: Observations) => {
    if (scope !== keyOf('dashboard-queries', {})) return;
    const terms: string[] = [];
    let bytes = 6;
    for (const row of rankCandidates(m)) {
      const escaped = escapeRx(row.query);
      const length = new TextEncoder().encode(escaped).length + 1;
      if (bytes + length > 3600) continue;
      bytes += length;
      terms.push(escaped);
    }
    if (!terms.length) return;
    const f = { dimension: 'query', operator: 'includingRegex', expression: '^(' + terms.join('|') + ')$' };
    const params = rawArgs(
      { ...w, filters: [...w.filters, f], start: window.start, end: window.end },
      ['query'],
      { row_limit: terms.length },
    );
    const summary = await loadData('query_gsc', params);
    applyPositions(m, summary.rows || []);
  };
  // The daily series remains usable if a second breakdown is unavailable.
  await Promise.allSettled([adjust(result.gains, current), adjust(result.losses, before)]);
  return result;
}
export function SearchBreakdown({ time }: { time: State }) {
  const w = useWork();
  const through = w.end || time.data?.end;
  const key =
    'search-counts:' +
    keyOf('summary', {
      ...rawArgs(w, ['query', 'date']),
      compare: w.compare,
      prevStart: w.prevStart,
      prevEnd: w.prevEnd,
      through,
    });
  const state = useAsync(
    key,
    () => loadBreakdown(key, () => observations(w, through)),
    !!through || !time.loading,
  );

  const d: Summary | undefined = state.data;
  return (
    <>
      {w.compare !== 'off' && w.days <= 242 && (
        <div className="grid2 report-pair movement-pair">
          {[true, false].map((gain) => (
            <div key={String(gain)} className="panel movement">
              <Wait state={state}>
                {d && (
                  <Flow
                    data={gain ? d.gains : d.losses}
                    gain={gain}
                    days={d.daily.length}
                    limited={d.capped}
                  />
                )}
              </Wait>
            </div>
          ))}
        </div>
      )}
      <div className="grid2 report-pair breakdown-pair">
        <div className="panel breakdown-counts">
          <Wait state={state}>{d && <RangeStats data={d} time={time} />}</Wait>
        </div>
        <DeviceOverview />
      </div>
    </>
  );
}
function RangeStats({ data, time }: { data: Summary; time: State }) {
  const tx = useText();
  const [mode, setMode] = useState('rank'),
    [hide, setHide] = useState<number[]>([]);
  const isRank = mode === 'rank';
  const anonymous = useMemo(
    () => splitResidual(time.data?.rows || [], data.visible, 'clicks'),
    [data, time.data],
  );
  const rows = isRank ? data.daily : anonymous;
  const counts = isRank ? data.counts : totals(anonymous, 2);
  const labels = isRank ? rankLabels : ['查询词点击', '匿名查询点击'];
  const colors = isRank ? rankColors : ['#4285f4', 'rgba(143,143,143,0.5)'];
  const toggle = (i: number) => setHide((h) => toggleBand(h, i, labels.length));
  return (
    <>
      <div className="between">
        <h3
          title={tx(
            data.capped
              ? '每个周期按前 50,000 条查询词和日期记录统计。'
              : '同一个词可以在不同日期进入多个排名区间。',
          )}
        >
          {tx('查询统计')}
        </h3>
        <Seg
          options={[
            ['rank', '排名区间'],
            ['anon', '匿名查询'],
          ]}
          value={mode}
          onChange={(n) => {
            setMode(n);
            setHide([]);
          }}
        />
      </div>
      {mode === 'anon' && time.error ? (
        <Problem message={time.error} retry={time.retry} />
      ) : (
        <>
          <div className={'range-tiles' + (isRank ? '' : ' anonymous-tiles')}>
            {counts.map((n, i) => (
              <button
                key={i}
                aria-pressed={!hide.includes(i)}
                onClick={() => toggle(i)}
                title={data.comparison && isRank ? tx('上期') + ' ' + num(data.previous[i]) : num(n)}
              >
                <span>
                  <i style={{ background: colors[i] }} />
                  {tx(labels[i])}
                </span>
                <b>{compact(n)}</b>
                {isRank ? (
                  data.comparison ? (
                    <Arrow n={change(n, data.previous[i])} percent empty="" />
                  ) : null
                ) : (
                  <small>
                    {tx('占总点击')} {pct((n * 100) / (sum(counts) || 1))}
                  </small>
                )}
              </button>
            ))}
          </div>
          <Stacks labels={labels} colors={colors} hide={hide} rows={rows} axis />
        </>
      )}
    </>
  );
}

export function Flow({
  bing = false,
  data,
  gain,
  days,
  limited,
}: {
  bing?: boolean;
  data: Movement;
  gain: boolean;
  days: number;
  limited: boolean;
}) {
  const w = useWork(),
    tx = useText();
  const colors = gain
    ? ['#15803d', '#22c55e', '#86efac', '#bbf7d0']
    : ['#b91c1c', '#ef4444', '#fca5a5', '#fecaca'];
  const title = gain ? '新进排名' : '丢失排名';
  const lastColumn = gain ? 'impressions' : 'clicks';
  const [full, expand] = useState(false),
    [q, search] = useState('');
  const all = full
    ? data.rows.filter((r) => r.query.toLowerCase().includes(q.trim().toLowerCase()))
    : data.rows;
  const open = (row: Obj) => {
    expand(false);
    if (bing) w.detail('row', row);
    else w.detail('query', row.query);
  };
  const renderTable = (expanded: boolean) => (
    <Table
      rows={expanded ? all : data.rows.slice(0, 200)}
      cap={expanded ? 100 : 50}
      cols={[
        {
          key: 'query',
          label: expanded ? '查询词' : gain ? '按展示最高的新进词' : '按点击损失最多',
          w: expanded ? '48%' : '56%',
          sort: expanded,
          render: (r) => (
            <span className="movement-term sensitive" title={r.query}>
              <span className="clip">{r.query}</span>
              <i className={gain ? 'is-new' : 'is-lost'}>{tx(gain ? '新进' : '丢失')}</i>
            </span>
          ),
        },
        {
          key: 'date',
          label: gain ? '首次出现' : '最后出现',
          w: '20%',
          sort: expanded,
          render: (r) => <span className="muted">{tx(dateZH(r.date, false))}</span>,
        },
        { key: 'position', label: '排名', sort: expanded, render: (r) => fixed(r.position) },
        {
          key: lastColumn,
          label: gain ? '展示' : '点击',
          sort: expanded,
          render: (r) => <strong>{compact(r[lastColumn])}</strong>,
        },
      ]}
      click={open}
      classname={
        expanded ? 'detail-table' : bing ? 'movement-table bing-movement' : 'movement-table gsc-movement'
      }
    />
  );
  return (
    <>
      <div className="movement-top">
        <div className="between">
          <h3
            title={tx(
              limited
                ? '每个周期按前 50,000 条查询词和日期记录统计。'
                : gain
                  ? '本期有排名、上期未出现的查询词。'
                  : '上期和本期都出现过，但最近七天没有排名的查询词。',
            )}
          >
            {tx(title)}
          </h3>
          <IconBtn title={tx('展开完整表格')} className="table-enlarge" onClick={() => expand(true)}>
            <Maximize2 />
          </IconBtn>
        </div>
        <div className="movement-numbers">
          <div className="movement-total">
            <strong title={num(data.rows.length)}>{compact(data.rows.length)}</strong>
            <small>{tx(gain ? '个词开始获得排名' : '个词停止排名')}</small>
          </div>
          <div>
            <b title={num(data.counts[0])}>{compact(data.counts[0])}</b>
            <small>{tx(gain ? '进入前 10' : '曾进入前 10')}</small>
          </div>
          <div>
            <b>{gain ? fixed(data.rows.length / Math.max(1, days)) : compact(data.clicks)}</b>
            <small>{tx(gain ? '每天新进词' : '原周期点击')}</small>
          </div>
        </div>
        <div className="movement-hist">
          <Stacks
            bing={bing}
            rows={data.days}
            colors={colors}
            labels={movementLabels}
            group="movement-graph"
          />
          <div className="movement-caption">
            {data.days.length > 0 && <small>{tx(dateZH(data.days[0].date, false))}</small>}
            <div>
              {data.counts.map((n, i) => (
                <small key={i}>
                  <i style={{ background: colors[i] }} />
                  {tx(movementLabels[i])} <b title={num(n)}>{compact(n)}</b>
                </small>
              ))}
            </div>
            {data.days.length > 0 && <small>{tx(dateZH(data.days.at(-1)!.date, false))}</small>}
          </div>
        </div>
      </div>
      {renderTable(false)}
      {full && (
        <Modal width={920} title={tx(title) + ' · ' + num(all.length)} close={() => expand(false)}>
          <div className="between wrap">
            <Input value={q} onChange={search} placeholder={tx('搜索查询词…')} />
            <Export
              small
              rows={all}
              name={title}
              columns={{
                query: '查询词',
                date: gain ? '首次出现' : '最后出现',
                position: '排名',
                impressions: '展示',
                clicks: '点击',
              }}
            />
          </div>
          {limited && <p className="fine">{tx('每个周期按前 50,000 条查询词和日期记录统计。')}</p>}
          {renderTable(true)}
        </Modal>
      )}
    </>
  );
}

export function DeviceOverview({ initial }: { initial?: Obj[] }) {
  const w = useWork(),
    tx = useText();
  const state = useAsync(
    'device-overview' +
      keyOf('device', { ...rawArgs(w, ['device']), compare: w.compare, start: w.prevStart, end: w.prevEnd }),
    async () => {
      const params = rawArgs(w, ['device'], { row_limit: 500 });
      const a = await loadData('query_gsc', params);
      const b =
        w.compare !== 'off' && w.days <= 242
          ? await loadData('query_gsc', { ...params, ...previous(w, a.end_date) })
          : null;
      const old = new Map<string, Obj>((b?.rows || []).map((r: Obj) => [r.device, r]));
      return (a.rows || []).map((r: Obj) => ({ ...r, old: old.get(r.device), range: b }));
    },
  );
  const data: Obj[] = state.data || initial || [];
  const counts = data.map((d) => Number(d.clicks) || 0),
    total = sum(counts),
    labels = data.map((d) => tx(deviceLabel(d.device)));
  const colors = data.map((d) => sourceColors[({ MOBILE: 0, DESKTOP: 1, TABLET: 2 } as Obj)[d.device] ?? 2]);
  const [hover, setHover] = useState('');
  const active = data.findIndex(d => d.device === hover);
  const selectDevice = (device: string) =>
    w.nav({
      filters: [
        ...w.filters.filter(f => f.dimension !== 'device'),
        { dimension: 'device', operator: 'equals', expression: device },
      ],
    });
  const positive = counts.filter(n => n > 0).length;
  return (
    <div className="panel device-overview">
      <div className="between">
        <h3>{tx('设备')}</h3>
      </div>
      <div className="gsc-device-ring" onMouseLeave={() => setHover('')}>
        <svg viewBox="0 0 144 144" aria-hidden="true">
          {!total && <circle cx="72" cy="72" r="59" fill="none" stroke="var(--line)" strokeWidth="18" />}
          {counts.map((n, i) => {
            if (!n || !total) return null;
            const share = n / total * 100;
            const gap = positive > 1 ? Math.min(0.45, share * 0.15) : 0;
            const start = sum(counts.slice(0, i)) / total * 100;
            return (
              <circle key={data[i].device} cx="72" cy="72" r="59" fill="none"
                transform="rotate(-90 72 72)" pathLength="100"
                stroke={colors[i]} strokeWidth={active === i ? 22 : 18}
                strokeDasharray={share - gap + ' 100'} strokeDashoffset={-start - gap / 2}
                opacity={active < 0 || active === i ? 1 : 0.55}
                onMouseEnter={() => setHover(data[i].device)} onMouseLeave={() => setHover('')}
                onClick={() => selectDevice(data[i].device)}>
                <title>{labels[i]} · {num(n)} {tx('点击')} · {pct(share)}</title>
              </circle>
            );
          })}
        </svg>
        <div>
          <b>{active < 0 ? (total < 100000 ? num(total) : compact(total)) : pct(counts[active] * 100 / (total || 1))}</b>
          <small>{active < 0 ? tx('点击') : labels[active] + ' · ' + compact(counts[active])}</small>
        </div>
      </div>
      {state.error && <Problem message={state.error} retry={state.retry} />}
      {!data.length && state.loading && <Busy />}
      {data.map((d, i) => {
        const before = d.old;
        const tooltip =
          before && d.range
            ? tx(dateZH(d.range.start_date)) + ' – ' + tx(dateZH(d.range.end_date)) + ' · '
            : '';
        return (
          <button
            type="button"
            className="device-line"
            key={d.device}
            onClick={() => selectDevice(d.device)}
            onMouseEnter={() => setHover(d.device)}
            onMouseLeave={() => setHover('')}
            onFocus={() => setHover(d.device)}
            onBlur={() => setHover('')}
            data-highlight={active === i}
          >
            <i style={{ background: colors[i] }} />
            <div className="grow">
              <div>
                <b>{labels[i]}</b> <small>{pct((d.clicks * 100) / (total || 1))}</small>
              </div>
              <small>
                {tx('展示')} {compact(d.impressions)} · CTR {pct(d.ctr)}
              </small>
            </div>
            <div className="device-value" title={before ? tooltip + compact(before.clicks) : num(d.clicks)}>
              <b>{compact(d.clicks)}</b>
              {before && <Arrow n={d.clicks - before.clicks} empty="" />}
            </div>
            {d.position != null && (
              <div
                className="device-value"
                title={before ? tooltip + fixed(before.position) : fixed(d.position)}
              >
                <span>{fixed(d.position)}</span>
                {before?.position != null && (
                  <Arrow opposite n={d.position - before.position} precision={1} empty="" />
                )}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
function brandRules(native: boolean, alias: string) {
  return ['NON_BRANDED', 'BRANDED'].map((label, i) =>
    native ? { dimension: brandDim, operator: 'equals', expression: label } : aliasRule(alias, i === 1),
  );
}

async function brandPart(w: ContextType, f: Obj, dates: Obj) {
  const scope = keyOf('brand-part', {});
  const filters = [...w.filters.filter((a) => a.dimension !== brandDim), f as any];
  const read = async (range: Obj, dims: string[], limit: number) => {
    if (keyOf('brand-part', {}) !== scope) throw Error('已刷新');
    return (
      (await loadData('query_gsc', rawArgs({ ...w, filters }, dims, { ...range, row_limit: limit }))).rows ||
      []
    );
  };
  const now = { start_date: dates.start, end_date: dates.end };
  const prev = previous(w, dates.end);
  const [daily, was, list, old] = await Promise.all([
    read(now, ['date'], 500),
    dates.hasCompare ? read(prev, ['date'], 500) : [],
    read(now, ['query'], 6),
    dates.hasCompare ? read(prev, ['query'], 500) : [],
  ]);
  const before = new Map<string, Obj>(old.map((x: Obj) => [x.query, x]));
  return {
    daily,
    was,
    list: list.map((x: Obj) => ({ ...x, change: change(x.clicks, before.get(x.query)?.clicks) })),
  };
}
export function BrandOverview({ time }: { time: State }) {
  const w = useWork(),
    tx = useText();
  const reader = !!w.user.reader;
  const config = useConnections(reader ? '' : w.site);
  const imported = usePref<BrandHistory | null>(brandHistoryKey(w.site), null, !reader);
  const custom = w.profile.brand?.[w.site];
  const alias = brandAliases(w.site, custom, imported.value);

  const [edit, show] = useState(false),
    [text, enter] = useState(alias),
    [manual, override] = useState(false);
  const blocked = w.filters.some((f) => f.dimension === 'query');
  const onFilter = w.filters.find((f) => f.dimension === brandDim);
  const available = !!config.saved?.providers?.gsc?.connected || !!onFilter;
  const native = available && !blocked && !manual;
  const options = brandRules(native, alias);
  const history = reader || native || manual || custom ? null : eligibleHistory(imported.value, w);
  React.useEffect(() => {
    if (!edit) enter(alias);
  }, [alias, edit]);
  const labels = ['非品牌词', '匿名 / 隐藏词', '品牌词'];
  const d = time.data;
  const state = useAsync(
    'brand-split' +
      keyOf('chart', {
        ...rawArgs(w, []),
        options,
        until: d?.end,
        compare: w.compare,
        prevStart: w.prevStart,
        prevEnd: w.prevEnd,
        updated: config.saved?.updated,
        imported: history ? [history.rows.length, history.rows.at(-1), history.panels?.length] : null,
      }),
    async () => {
      const savedNow = coveredDays(history, d.rows);
      const savedPrev = coveredDays(history, d.rows, true);
      const nowCovered =
        savedNow.size > 0 && d.rows.every((r: Obj) => r.clicks === 0 || savedNow.has(r.date));
      const full =
        nowCovered &&
        (!d.hasCompare || d.rows.every((r: Obj) => r.prev_clicks === 0 || savedPrev.has(r.prev_date)));
      const list = nowCovered ? historicalList(history, d, w.compare) : null;
      const empty = { daily: [], was: [], list: [] };
      const [left, right] = await Promise.all(
        options.map((f) =>
          (full && list) || (onFilter && f.expression !== onFilter.expression) ? empty : brandPart(w, f, d),
        ),
      );
      const rows = withHistory(splitBrand(d.rows, right.daily, left.daily), savedNow);
      const prev = withHistory(
        splitBrand(
          d.rows.map((v: Obj) => ({ date: v.prev_date, clicks: v.prev_clicks })),
          right.was,
          left.was,
        ),
        savedPrev,
      );
      const now = totals(rows, 3),
        before = totals(prev, 3);
      return {
        rows,
        now,
        total: sum(now),
        before,
        top: list || [left.list, right.list],
        verified: !!(list && full),
        usedHistory: savedNow.size > 0 || savedPrev.size > 0,
      };
    },
    !!d && (reader || (!config.state.loading && !imported.loading)),
  );
  const result = state.data;
  const choose = (i: number) => {
    if (i === 1) return;
    const rule = options[i === 0 ? 0 : 1];
    if (!native) w.notify(tx('已按品牌别名筛选公开的查询词。'));
    w.nav({
      filters: [
        ...w.filters.filter(
          (f) =>
            f.dimension !== brandDim && !(f.dimension === rule.dimension && f.expression === rule.expression),
        ),
        rule,
      ],
    });
  };
  const details = result?.verified
    ? '来自该时段的 Google 品牌分类历史记录，已按日期核对总点击。筛选明细按别名匹配，连接 Google 后可实时读取分类。'
    : result?.usedHistory
      ? '已收录的日期采用 Google 品牌分类历史。其他日期或缺失的查询词列表按品牌别名匹配。'
      : native
        ? '基于 Google 原生品牌分类，将点击拆分为非品牌词、匿名隐藏词与品牌词。'
        : '按品牌别名匹配已公开查询词，其余点击归入匿名或隐藏词。';
  return (
    <section className="panel brand-overview">
      <div className="between">
        <h3 className="row">
          {tx('品牌词 vs 非品牌词')}
          <button
            type="button"
            className="brand-info"
            title={tx(details)}
            aria-label={tx('品牌分类设置')}
            onClick={() => !reader && show(true)}
          >
            <Info size={14} />
          </button>
        </h3>
        <div className="row">
          {!native && result && !result.verified && (
            <button className="brand-manual" disabled={reader} title={tx(details)} onClick={() => show(true)}>
              {tx(result?.usedHistory ? '部分按别名' : '别名匹配')}
            </button>
          )}
          <small>{tx('点击')}</small>
        </div>
      </div>
      <Wait state={time}>
        <Wait state={state}>
          {result && (
            <>
              <div className="brand-triad">
                {result.now.map((v: number, i: number) => (
                  <button key={i} onClick={() => choose(i)} disabled={i === 1} title={num(v)}>
                    <label>{tx(labels[i])}</label>
                    <b>{compact(v)}</b>
                    <small>
                      {pct((v * 100) / (result.total || 1))}
                      {d?.hasCompare && result.before[i] > 0 && v !== result.before[i] && (
                        <>
                          {' '}
                          · <Arrow n={change(v, result.before[i])} percent signed empty="" />
                        </>
                      )}
                    </small>
                  </button>
                ))}
              </div>
              <Stripes values={result.now} colors={brandColors} labels={labels.map((l) => tx(l))} />
              <div className="between brand-index">
                <small>{tx('每日点击')}</small>
                <div>
                  {labels.map((label, i) => (
                    <small key={i}>
                      <i style={{ background: brandColors[i] }} />
                      {tx(label)}
                    </small>
                  ))}
                </div>
              </div>
              <Stacks rows={result.rows} labels={labels} colors={brandColors} group="brand-columns" />
              <div className="brand-keywords">
                {result.top.map((list: Obj[], i: number) => (
                  <div key={i}>
                    <small>{tx(i ? '品牌词' : 'Top 非品牌词')}</small>
                    {list.map((row) => (
                      <button
                        key={row.query}
                        type="button"
                        title={row.query}
                        onClick={() =>
                          w.nav({
                            filters: [
                              ...w.filters.filter((f) => f.dimension !== brandDim && f.dimension !== 'query'),
                              { dimension: 'query', operator: 'equals', expression: row.query },
                            ],
                          })
                        }
                      >
                        <div className="row">
                          <span className="clip sensitive grow">{row.query}</span>
                          <b>{compact(row.clicks)}</b>
                          {!!row.change && <Arrow n={row.change} signed percent />}
                        </div>
                        <Bar
                          thin
                          v={row.clicks}
                          max={Math.max(list[0]?.clicks || 0, 1)}
                          color={i ? '#ff5638' : 'var(--muted)'}
                        />
                      </button>
                    ))}
                    {!list.length && <p className="fine">{tx('暂无数据')}</p>}
                  </div>
                ))}
              </div>
            </>
          )}
        </Wait>
      </Wait>
      {edit && !reader && (
        <Modal title={tx('品牌分类')} width={520} close={() => show(false)}>
          <div className="stack brand-dialog">
            <p className="fine">{tx(details)}</p>
            {blocked && <Notice>{tx('品牌分类不能与查询词筛选同时使用。')}</Notice>}
            {imported.value?.rows?.length && !native ? (
              <div className="stack tight">
                <p className="fine">
                  {tx('品牌历史')} · {imported.value.rows[0][0]} – {imported.value.rows.at(-1)?.[0]}
                </p>
                {!!custom && (
                  <Btn
                    onClick={() => {
                      const brand = { ...w.profile.brand };
                      delete brand[w.site];
                      w.setProfile({ brand });
                      override(false);
                      show(false);
                    }}
                  >
                    {tx('恢复分类历史和默认别名')}
                  </Btn>
                )}
              </div>
            ) : null}
            <BrandAccess c={config} />
            {available && !blocked && !onFilter && (
              <Seg
                value={native ? 'native' : 'manual'}
                onChange={(v) => override(v === 'manual')}
                options={[
                  ['native', 'Google 品牌分类'],
                  ['manual', '别名匹配'],
                ]}
              />
            )}
            {!native && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const value = text.trim();
                  if (value && value.split(/[,，\n]/).some((v: string) => v.trim())) {
                    w.setProfile({ brand: { ...w.profile.brand, [w.site]: value } });
                    show(false);
                  }
                }}
              >
                <label>{tx('品牌名称或别名')}</label>
                <input
                  type="text"
                  className="textctl"
                  maxLength={900}
                  value={text}
                  placeholder={tx('品牌名称或别名')}
                  onChange={(e) => enter(e.target.value)}
                />
                <div className="row end">
                  <Btn primary type="submit" disabled={!text.trim()}>
                    {tx('应用')}
                  </Btn>
                </div>
              </form>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
