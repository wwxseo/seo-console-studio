'use client';
import { useText } from './i18n';
import { ChevronDown, ChevronRight, ChartNoAxesCombined, TriangleAlert, ArrowUpRight } from 'lucide-react';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  useWork,
  useRead,
  useAsync,
  useUpdates,
  day,
  dateZH,
  path,
  num,
  compact,
  change,
  fixed,
  pct,
  previous,
  rawArgs,
  byDay,
  countDays,
  aggregate,
  csv,
  loadData,
  grantId,
  errorText,
  pair,
  type Obj,
} from './data';
import {
  Seg,
  Table,
  Btn,
  Arrow,
  TotalStrip,
  Bar,
  Problem,
  Wait,
  Export,
  Input,
  Empty,
  Notice,
  Dot,
  Busy,
  IconBtn,
  colors,
} from './ui';
import { ImpactChart } from './impact-chart';
import { largestChanges } from './impact-model';
import { Lazy } from './dashboard';
import { buildMonthRows, collectMonths, heatLevel, monthIdentity, monthPath, monthSpans } from './monthly';
export function calendarMonths(end: string, n = 12) {
  const d = new Date(end.slice(0, 7) + '-01T00:00:00Z');
  return Array.from({ length: n }, (_, i) => {
    const t = new Date(d);
    t.setUTCMonth(d.getUTCMonth() + i - n);
    return t.toISOString().slice(0, 7);
  });
}
export function Decay() {
  const tx = useText(),
    w = useWork();
  const [field, mode] = useState('clicks'),
    [search, set] = useState(''),
    [n, expand] = useState(50),
    [sort, by] = useState('total'),
    [asc, reverse] = useState(false);
  const calendar = day(0).slice(0, 7);
  const months = useMemo(() => calendarMonths(calendar), [calendar]);
  const [ready, progress] = useState(0);
  const stamp = useRef(0);
  const locale = w.profile.localeDecay ?? false;
  const sitemap = w.profile.sitemapDecay ?? true;
  const base = useRead('@baseline', { kind: 'history', site: w.site }, !w.user.reader);
  const paths = useMemo(() => {
    const recorded: string[][] = base.data?.rows || [];
    if (!recorded.length) return null;
    return new Set(recorded.map((r) => monthIdentity(r[0])));
  }, [base.data]);
  const state = useAsync('decay' + w.site + w.type + months[0], async () => {
    const job = ++stamp.current;
    progress(0);
    const packs = new Map<number, Promise<any>>();
    const batches = await Promise.allSettled(
      months.map(async (m, index) => {
        const d = new Date(m + '-01T00:00:00Z');
        d.setUTCMonth(d.getUTCMonth() + 1);
        try {
          if (w.user.independent && !w.user.reader && !grantId()) {
            const offset = index - (index % 4);
            if (!packs.has(offset))
              packs.set(
                offset,
                loadData('@month-pack', {
                  site: w.site,
                  type: w.type,
                  months: months.slice(offset, offset + 4),
                }),
              );
            const pack = await packs.get(offset);
            const item = pack.items[index - offset];
            if (item.error) throw Error(item.error);
            return {
              has_more: item.has_more,
              rows: item.rows.map(([page, clicks, impressions]: [string, number, number]) => ({
                page,
                clicks,
                impressions,
              })),
            };
          }
          return await loadData('query_gsc', {
            site_url: w.site,
            start_date: m + '-01',
            end_date: day(-1, d.toISOString().slice(0, 10)),
            search_type: w.type,
            dimensions: ['page'],
            row_limit: 25000,
          });
        } finally {
          if (job === stamp.current) progress((x) => x + 1);
        }
      }),
    );
    const failed = batches.flatMap((b, i) =>
      b.status === 'rejected' ? [months[i] + ' ' + errorText(b.reason)] : [],
    );
    if (failed.length === months.length) throw Error(failed[0]);
    return {
      list: collectMonths(
        months,
        batches.map((b) => (b.status === 'fulfilled' ? b.value.rows || [] : null)),
      ),
      missing: months.filter((m, i) => batches[i].status === 'rejected'),
      truncated: months.filter((m, i) => {
        const b = batches[i];
        return b.status === 'fulfilled' && b.value.has_more;
      }),
      failed,
    };
  });
  const partial: string[] = state.data?.failed || [];
  const entries = useMemo(
    () =>
      buildMonthRows(
        state.data?.list || [],
        months,
        state.data?.missing || [],
        field,
        sitemap ? paths : null,
        locale,
      ),
    [state.data, months, field, sitemap, paths, locale],
  );
  const list = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = needle
      ? entries.filter((r) => decodeSafe(r.page).toLowerCase().includes(needle))
      : [...entries];
    return filtered.sort(
      (a, b) =>
        (asc ? 1 : -1) * (sort === 'page' ? a.page.localeCompare(b.page) : (a[sort] ?? -1) - (b[sort] ?? -1)),
    );
  }, [entries, search, sort, asc]);
  const tail = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null);
  const pending = state.loading || base.loading;
  const incomplete = !!(partial.length || state.data?.truncated?.length || base.error);
  useEffect(() => {
    expand(50);
    if (viewport.current) {
      viewport.current.scrollTop = 0;
      viewport.current.scrollLeft = 0;
    }
  }, [list]);
  useEffect(() => {
    const el = tail.current;
    if (pending || !el || n >= list.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) expand((active) => Math.min(list.length, Math.max(active, n + 50)));
      },
      { rootMargin: '180px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [list, n, pending]);
  const download = <Export name={'内容衰退-' + field} rows={list} loading={pending} partial={incomplete} />;
  const sorter = (key: string, name: string) => (
    <button
      onClick={() => {
        reverse(sort === key ? !asc : false);
        by(key);
      }}
    >
      {tx(name)}
      {sort === key && key !== 'total' ? (asc ? ' ↑' : ' ↓') : ''}
    </button>
  );
  return (
    <div className="stack monthly-report">
      <div className="toolsbar month-tools">
        <Seg
          options={[
            ['clicks', '点击'],
            ['impressions', '展示'],
          ]}
          value={field}
          onChange={mode}
        />
        <div className="row right">
          <Input value={search} onChange={set} placeholder={tx('搜索页面路径…')} />
          {download}
        </div>
      </div>
      {base.error && <Problem message={base.error} retry={base.retry} />}
      {partial.length > 0 && (
        <Problem message={tx('部分月份未载入，已保留空位。') + partial[0]} retry={state.retry} />
      )}
      <section className="panel month-panel">
        {pending ? (
          <div className="month-wait centered stack">
            <Busy text={tx('正在读取月度数据 ') + ready + ' / 12'} />
            <Bar v={ready} max={12} />
          </div>
        ) : (
          <Wait state={state}>
            <div
              className="tablebox scroll-table heatmap"
              ref={viewport}
              data-metric={field}
              onScroll={(e) => {
                const t = e.currentTarget;
                if (t.scrollHeight - t.scrollTop - t.clientHeight < 180 && n < list.length)
                  expand((active) => Math.max(active, n + 50));
              }}
            >
              <table>
                <colgroup>
                  <col className="month-url" />
                  {months.map((m) => (
                    <col key={m} />
                  ))}
                  <col className="month-total" />
                </colgroup>
                <thead>
                  <tr>
                    <th>{sorter('page', '页面')}</th>
                    {monthSpans(months).map(({ year, span }) => (
                      <th key={year} colSpan={span} scope="colgroup">
                        {year}
                      </th>
                    ))}
                    <th>{sorter('total', '总计')}</th>
                  </tr>
                  <tr>
                    <th aria-hidden="true" />
                    {months.map((m) => (
                      <th key={m} scope="col">
                        {sorter(m, Number(m.slice(5)) + '月')}
                      </th>
                    ))}
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, n).map((r: Obj) => {
                    const positive = months.reduce((count, m) => count + Number(r[m] > 0), 0);
                    return (
                      <tr key={r.page} className="action" onClick={() => w.detail('page', r.page)}>
                        <td title={r.page}>
                          <button className="clip sensitive text-left wfull">{monthPath(r.page)}</button>
                        </td>
                        {months.map((m) => {
                          const c = heatLevel(r[m], r.total, positive);
                          return (
                            <td
                              key={m}
                              title={
                                r[m] == null
                                  ? tx(state.data.missing.includes(m) ? '数据不完整' : '这个月还没有展示')
                                  : num(r[m])
                              }
                            >
                              {r[m] == null ? (
                                <span className="muted">—</span>
                              ) : (
                                <button
                                  aria-label={m + ' · ' + num(r[m])}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const d = new Date(m + '-01T00:00:00Z');
                                    d.setUTCMonth(d.getUTCMonth() + 1);
                                    const end = day(-1, d.toISOString().slice(0, 10));
                                    w.nav({
                                      tab: '',
                                      start: m + '-01',
                                      end,
                                      days: Number(end.slice(8)),
                                      filters: [
                                        { dimension: 'page', operator: 'equals', expression: r.page },
                                      ],
                                    });
                                  }}
                                  data-heat={c}
                                >
                                  {r[m] ? compact(r[m]) : ''}
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td>
                          <b>{num(r.total)}</b>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {n < list.length && <div className="month-tail" ref={tail} aria-hidden="true" />}
              {!list.length && <div className="busy">{tx('暂无匹配的页面')}</div>}
            </div>
          </Wait>
        )}
      </section>
      <div className="between wrap fine month-more">
        <div className="month-export">{download}</div>
        <span>
          {months[0]} – {months.at(-1)}　{num(list.length)}
          {tx(' 个页面')}
          {state.data?.truncated.length ? tx(' · 部分月份达到 25,000 行上限') : ''}
        </span>
        {paths && (
          <label className="row" title={tx('使用本属性已导入的站点地图快照')}>
            <input
              type="checkbox"
              checked={sitemap}
              onChange={() => w.setProfile({ sitemapDecay: !sitemap })}
            />
            {tx('仅站点地图')}
          </label>
        )}
        <label className="row">
          <input type="checkbox" checked={locale} onChange={() => w.setProfile({ localeDecay: !locale })} />
          {tx('排除语言前缀')}
        </label>
      </div>
      <Lazy>
        <Declines />
      </Lazy>
    </div>
  );
}
function decodeSafe(s: string) {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
}
function Declines() {
  const tx = useText();
  const w = useWork();
  const state = useRead('get_decay_map', {
    site_url: w.site,
    months: 12,
    sitemap_only: w.profile.sitemapDecay ?? true,
    exclude_locale_prefix: w.profile.localeDecay ?? false,
    min_first_clicks: 5,
    limit: 500,
    search_type: w.type,
  });
  const list: Obj[] = state.data?.declining_pages || [];
  return (
    <div className="panel">
      <div className="headrow">
        <h3>{tx('衰退页面')}</h3>
        <span className="right" />
        <Export rows={list} name="衰退页面" small />
      </div>
      <Wait state={state}>
        <Table
          rows={list}
          cols={[
            { key: 'page', w: '45%' },
            'first_month_clicks',
            'last_month_clicks',
            'clicks_lost',
            'drop_pct',
          ]}
          click={(r) => w.detail('row', r)}
          empty={tx('当前条件下没有持续衰退的页面')}
        />
      </Wait>
    </div>
  );
}
export function windowImpact(all: Obj[], start: string, end: string, span = 28, latest = day(-2)) {
  const from = day(-span, start),
    base = day(-2 * span, start),
    finish = end ? day(span, end) : latest;
  const a = all.filter((d) => d.date >= base && d.date < from),
    b = all.filter((d) => d.date >= from && d.date < start),
    c = all.filter((d) => d.date > end && d.date <= finish);
  const before = aggregate(b),
    after = aggregate(c),
    baseline = aggregate(a);
  const wait = end ? Math.max(0, countDays(latest, finish) - 1) : -1;
  const expected =
      baseline.clicks >= 20 && a.length >= span - 2
        ? Math.max(-50, Math.min(50, change(before.clicks, baseline.clicks) ?? 0))
        : null,
    actual = change(after.clicks, before.clicks);
  const score = actual == null ? null : actual - (expected || 0);
  const small = Math.max(before.clicks, after.clicks) < 30 || b.length < span - 2 || c.length < span - 2;
  const status = !end
    ? '进行中'
    : wait
      ? '差 ' + wait + ' 天'
      : small
        ? '样本偏小'
        : score != null && score >= 15
          ? '可能受益'
          : score != null && score <= -15
            ? '可能受损'
            : '无明显变化';
  const rows = all
    .filter((d) => d.date >= base && d.date <= finish)
    .map((d: Obj) => ({
      ...d,
      prev_clicks:
        d.date < from
          ? baseline.clicks / span
          : d.date < start
            ? before.clicks / span
            : d.date > end && end
              ? (before.clicks * (1 + (expected || 0) / 100)) / span
              : null,
    }));
  return {
    expected,
    actual,
    score,
    status,
    waiting: !end || !!wait,
    wait,
    before,
    after,
    base,
    from,
    start,
    end,
    finish,
    rows,
    small,
  };
}
export const statusColor = (v: string) =>
  v === '可能受益' ? 'good' : v === '可能受损' ? 'bad' : v === '进行中' ? 'blue' : '';
export function Signed({ v, unit = '%' }: { v: number | null; unit?: string }) {
  return v == null ? (
    <>—</>
  ) : (
    <>
      {v > 0 ? '+' : ''}
      {Math.round(v)}
      {unit}
    </>
  );
}

export function GoogleUpdates() {
  const tx = useText();
  const w = useWork(),
    events = useUpdates().filter((x) => x.start >= day(-422) && x.start <= day(0));
  const daily = useRead('query_gsc', {
    site_url: w.site,
    search_type: w.type,
    days: 480,
    dimensions: ['date'],
    row_limit: 500,
  });
  const all = byDay(daily.data?.rows || [], daily.data?.start_date, daily.data?.end_date);
  const list = events.map((e) => ({
    ...e,
    ...windowImpact(all, e.start, e.end, 28, daily.data?.end_date || day(-2)),
  }));
  const [selection, open] = useState<string | null>(null),
    active = selection ?? list.find((e) => !e.waiting)?.start;
  const tally = (s: string) => list.filter((e) => e.status === s).length;
  return (
    <div className="stack core-report">
      <Wait state={daily} table>
        <TotalStrip
          items={[
            ['范围内更新', list.length],
            ['可能受损', tally('可能受损'), 'bad'],
            ['可能受益', tally('可能受益'), 'good'],
            ['无明显变化', tally('无明显变化') + tally('样本偏小'), 'muted'],
          ]}
        />
        <section className="panel updates-panel">
          <div className="between fine p16">
            <span>
              {tx('Google 算法更新 · 共 ')}
              {list.length}
              {tx(' 次')}
            </span>
            <span>{tx('点击任意行展开每日曲线与受影响明细')}</span>
          </div>
          {list.map((e) => (
            <React.Fragment key={e.start}>
              <button
                aria-expanded={active === e.start}
                className="change-row"
                onClick={() => open(active === e.start ? '' : e.start)}
              >
                <span className="row medium">
                  {active === e.start ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="clip">{e.name}</span>
                </span>
                <span className="fine clip">
                  {tx(dateZH(e.start))} –{' '}
                  {e.end
                    ? tx(dateZH(e.end, false)) + ' · ' + countDays(e.start, e.end) + tx(' 天')
                    : tx('进行中')}
                </span>
                <b>{e.waiting ? '—' : compact(e.after.clicks)}</b>
                <b className={e.waiting || e.small ? 'muted' : statusColor(e.status)}>
                  {e.waiting || e.small ? (
                    '—'
                  ) : (
                    <Signed v={e.score} unit={e.expected == null ? '%' : ' pts'} />
                  )}
                </b>
                <span className={'impact-badge' + (!e.waiting && !statusColor(e.status) ? ' neutral' : '')}>
                  <span className={'pill ' + statusColor(e.status)}>
                    {(!e.waiting || statusColor(e.status)) && <Dot color="currentColor" />}
                    {e.wait > 0 && w.profile.lang === 'en' ? e.wait + ' days left' : tx(e.status)}
                  </span>
                </span>
              </button>
              {e.start === active && <ImpactDetails e={e} />}
            </React.Fragment>
          ))}
          {!list.length && <div className="busy">{tx('可用时间内尚无更新记录')}</div>}
        </section>
      </Wait>
    </div>
  );
}
export function BeforeAfter({ r }: { r: Obj }) {
  const tx = useText();
  const w = useWork(),
    end = r.end || r.start;
  return (
    <div className="stack">
      <div className="row end">
        <Btn
          sm
          primary
          disabled={r.waiting}
          onClick={() =>
            w.nav({
              tab: '',
              days: 28,
              compare: 'custom',
              start: day(1, end),
              end: r.finish,
              prevStart: r.from,
              prevEnd: day(-1, r.start),
              filters: r.filters || [],
            })
          }
        >
          {tx('在仪表盘对比')}
        </Btn>
      </div>
      <div className="grid3 impact-summary">
        <div className="panel p12">
          <small>{tx('更新后点击')}</small>
          <div className="row">
            <h2>{compact(r.after.clicks)}</h2>
            <small>
              vs {compact(r.before.clicks)} ({r.after.clicks > r.before.clicks ? '+' : ''}
              {compact(r.after.clicks - r.before.clicks)})
            </small>
          </div>
        </div>
        {r.expected != null ? (
          <>
            <div className="panel p12">
              <small>{tx('更新前趋势预期')}</small>
              <div className="row">
                <h2>
                  <Signed v={r.expected} />
                </h2>
                <small>
                  {tx(dateZH(r.base))} – {tx(dateZH(day(-1, r.from), false))}
                </small>
              </div>
            </div>
            <div className="panel p12">
              <small>{tx('相对趋势净差值')}</small>
              <div className="row">
                <h2 className={statusColor(r.status)}>
                  <Signed v={r.score} unit=" pts" />
                </h2>
                <small>
                  {tx('实际 ')}
                  <Signed v={r.actual} />
                </small>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="panel p12">
              <small>{tx('点击变化')}</small>
              <div className="row">
                <h2 className={statusColor(r.status)}>
                  <Signed v={r.actual} />
                </h2>
              </div>
            </div>
            <div className="panel p12">
              <small>{tx('更新后展示')}</small>
              <div className="row">
                <h2>{compact(r.after.impressions)}</h2>
                <small>vs {compact(r.before.impressions)}</small>
              </div>
            </div>
          </>
        )}
      </div>
      <ImpactChart event={r} />
    </div>
  );
}
function ImpactDetails({ e }: { e: Obj }) {
  const tx = useText(),
    w = useWork();
  const [dim, select] = useState('page');
  const results = useAsync(
    'impact' + w.site + w.type + dim + e.start + e.end,
    async () => {
      const base = { site_url: w.site, search_type: w.type, dimensions: [dim], row_limit: 10000 };
      const [after, before] = await Promise.all([
        loadData('query_gsc', { ...base, start_date: day(1, e.end), end_date: e.finish }),
        loadData('query_gsc', { ...base, start_date: e.from, end_date: day(-1, e.start) }),
      ]);
      return largestChanges(after.rows, before.rows, dim);
    },
    !e.waiting,
  );
  const rows: Obj[] = results.data || [],
    max = Math.max(1, ...rows.map((x) => Math.abs(x.impact)));
  return (
    <div className="update-details stack p16">
      {e.waiting ? (
        <>
          <div className="fine waiting-note">
            {!e.end
              ? tx('更新尚在进行中，结束后满 14 天可对比。')
              : w.profile.lang === 'en'
                ? e.wait + ' days until the complete 28-day comparison.'
                : '更新结束后还差 ' + e.wait + ' 天满 28 天完整对比窗口。'}
          </div>
          <ImpactChart event={e} />
        </>
      ) : (
        <>
          <BeforeAfter r={e} />
          <section className="panel swings">
            <div className="between">
              <b>{tx('波动最大的页面与词')}</b>
              <Seg
                small
                options={[
                  ['page', '页面'],
                  ['query', '查询词'],
                ]}
                value={dim}
                onChange={select}
              />
            </div>
            <Wait state={results}>
              <div className="swings-list">
                {rows.map((item) => (
                  <button className="swing" key={item.key} onClick={() => w.detail(dim, item.key)}>
                    <span title={item.key} className="sensitive clip">
                      {dim === 'page' ? path(item.key) : item.key}
                    </span>
                    <span>
                      {compact(item.prev_clicks)} → {compact(item.clicks)}
                    </span>
                    <b className={item.impact > 0 ? 'good' : 'bad'}>
                      {item.impact > 0 ? '+' : '−'}
                      {compact(Math.abs(item.impact))}
                    </b>
                    <span className="swing-bar">
                      <i
                        className={item.impact > 0 ? 'plus' : 'minus'}
                        style={{ width: 'max(1px,calc((50% - 3px) * ' + Math.abs(item.impact) / max + '))' }}
                      />
                    </span>
                  </button>
                ))}
                {!rows.length && <div className="busy fine">{tx('暂无数据')}</div>}
              </div>
            </Wait>
          </section>
        </>
      )}
    </div>
  );
}
