'use client';
import {IndexLink, linkPage} from './index-health';
import React, { useMemo, useState } from 'react';
import { ChevronRight, ArrowUpRight } from 'lucide-react';
import {
  useWork,
  useRead,
  useAsync,
  loadData,
  day,
  path,
  num,
  pct,
  fixed,
  grantId,
  activeAccount,
  type Obj,
} from './data';
import { Export, Seg, Wait } from './ui';
import {
  assess,
  validPoint,
  ctrOf,
  pctChange,
  queryLoss,
  loadRecentPeriods,
  recentMetrics,
  type DecayPeriod as Period,
  type Point,
  type Trend,
  type Level,
} from '../../lib/seo/decay-model';

const monthRange = (m: string): Period => {
  const next = new Date(m + '-01T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start_date: m + '-01', end_date: day(-1, next.toISOString().slice(0, 10)) };
};
const spanLabel = (range: Period) => range.start_date + ' – ' + range.end_date;
const partial = (result: Obj) => !!(result.has_more || result.truncated);
const points = (result: Obj, field = 'page') => {
  const map = new Map<string, Point>();
  for (const r of result.rows || []) {
    const point = validPoint(r);
    if (r[field] && point) map.set(r[field], point);
  }
  return map;
};
const levels: Record<Level, [string, string]> = {
  severe: ['严重衰退', 'Severe'],
  continuous: ['持续衰退', 'Sustained'],
  decline: ['明显下降', 'Declining'],
  mild: ['轻微下降', 'Mild'],
  sudden: ['突降预警', 'Sudden drop'],
  recovering: ['月度回升', 'Monthly rebound'],
  insufficient: ['数据不足', 'Insufficient data'],
  stable: ['未触发', 'Below threshold'],
};
const signals: Record<NonNullable<ReturnType<typeof assess>['signal']>, [string, string]> = {
  ranking: ['平均排名下滑', 'Position fell'],
  visibility: ['展示减少', 'Fewer impressions'],
  ctr: ['点击率下降', 'Lower CTR'],
  mixed: ['需进一步核查', 'Review changes'],
};
const followUp: typeof signals = {
  ranking: [
    '对照流失词的排名变化，检查搜索意图和站内竞争。',
    'Review losing queries, search intent and competing pages.',
  ],
  visibility: [
    '检查收录、季节性和搜索需求，再决定是否更新。',
    'Check indexing, seasonality and search demand before editing.',
  ],
  ctr: ['查看搜索结果中的标题、摘要和结果版式。', 'Inspect titles, snippets and the search results layout.'],
  mixed: [
    '按国家、设备和查询词拆分，排查流量结构变化。',
    'Break down searches by country, device and query.',
  ],
};
type Translator = (zh: string, en: string) => string;
const change = (n: number | null) => (n == null ? '—' : (n > 0 ? '+' : '') + pct(n));
type Result = {
  page: string;
  series: Trend;
  yoy: number | null;
  now: Point | null;
  baseline: string;
} & ReturnType<typeof assess> &
  ReturnType<typeof recentMetrics>;

function Mini({ series, level }: { series: Trend; level: Level }) {
  const max = Math.max(1, ...series.map((p) => p?.clicks || 0));
  const xy = series.map((p, i) =>
    p ? { x: 3 + (i * 82) / (series.length - 1), y: 23 - (19 * p.clicks) / max } : null,
  );
  return (
    <svg className={'dec-spark ' + level} viewBox="0 0 88 27" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        d={xy.map((p, i) => (p ? (xy[i - 1] ? 'L' : 'M') + p.x + ' ' + p.y : '')).join(' ')}
      />
      {xy.map(
        (p, i) =>
          p && <circle key={i} cx={p.x} cy={p.y} r={i === xy.length - 1 ? 2.6 : 1.65} fill="currentColor" />,
      )}
    </svg>
  );
}

function LostTerms({ page, ranges, t }: { page: string; ranges: Period[]; t: Translator }) {
  const w = useWork();
  const args = {
    site_url: w.site,
    search_type: w.type,
    dimensions: ['query'],
    row_limit: 25000,
    dimension_filter_groups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: page }] }],
  };
  const state = useAsync(
    JSON.stringify(['decay-queries', activeAccount(), grantId(), args, ranges]),
    async () => {
      const parts = await Promise.all(ranges.map((range) => loadData('query_gsc', { ...args, ...range })));
      return { ...queryLoss(parts.map((x) => points(x, 'query'))), partial: parts.some(partial) };
    },
  );
  return (
    <div className="dec-terms">
      <b>{t('流失查询词 · 前 5 项', 'Top 5 losing queries')}</b>
      <Wait state={state}>
        {state.data && (
          <>
            {state.data.items.length ? (
              state.data.items.slice(0, 5).map((q: Obj) => (
                <div className="dec-term" key={q.query}>
                  <span title={q.query}>{q.query}</span>
                  <span>
                    {num(q.base.clicks)} → {num(q.now.clicks)}
                  </span>
                  <strong>−{num(q.lost)}</strong>
                  <span>
                    {t('排名', 'Pos.')} {fixed(q.base.position)} → {fixed(q.now.position)}
                  </span>
                </div>
              ))
            ) : (
              <p>{t('没有可核实的流失查询词。', 'No comparable queries with a verified loss.')}</p>
            )}
            <p className="fine">
              {state.data.partial ? t('部分查询词被截断。', 'Query results truncated. ') : ''}
              {t(
                '仅比较两期均可见的词。匿名词和缺失词不计入，合计可能与页面不同。',
                'Only comparable visible queries are shown. Hidden and missing terms are excluded, so totals may differ.',
              )}
            </p>
          </>
        )}
      </Wait>
    </div>
  );
}
const isRecent = (r: Result) => r.recent_status === 'recently_recovering';
const recentLabel = (t: Translator) => t('近期正在恢复', 'Recovering recently');
function Detail({
  r,
  ranges,
  comparison,
  t,
}: {
  r: Result;
  ranges: Period[];
  comparison?: Period[];
  t: Translator;
}) {
  const w = useWork();
  const base = r.base,
    now = r.now;
  return (
    <div className="dec-detail">
      <div>
        <button type="button" className="dec-link" onClick={() => w.detail('row', { page: r.page })}>
          {t('查看页面详情', 'Page details')} <ArrowUpRight size={14} />
        </button>
        <IndexLink url={r.page} />
        {!w.user.reader&&<div className="rv-bar"><button className="dec-link" type="button" onClick={()=>w.detail('note',{page:r.page,title:'内容更新 · '+new URL(r.page).pathname,description:['内容衰退 · '+r.baseline,r.previous_28d_clicks!=null&&r.clicks_28d!=null?'前 28 天 '+r.previous_28d_clicks+' 点击，近 28 天 '+r.clicks_28d+' 点击':'',base?'基准点击 '+base.clicks+'，展示 '+base.impressions:'',now?'当前点击 '+now.clicks+'，展示 '+now.impressions:''].filter(Boolean).join(' ｜ ')})}>{t('记录优化与基线','Create note with baseline')}</button>
        <button className="dec-link" type="button" onClick={()=>{linkPage(w.site,'notes',r.page);w.nav({tab:'notes'})}}>{t('变更时间线','Change timeline')}</button></div>}
        {comparison && (
          <p className={isRecent(r) ? 'dec-recent' : ''}>
            {t('前 28 天', 'Previous 28 days')} · {spanLabel(comparison[0])}　{num(r.previous_28d_clicks)}
            <br />
            {t('近 28 天', 'Last 28 days')} · {spanLabel(comparison[1])}　{num(r.clicks_28d)}
            {r.delta_28d_clicks != null
              ? ' (' + (r.delta_28d_clicks > 0 ? '+' : '') + num(r.delta_28d_clicks) + ')'
              : t(' · 缺少可比记录', ' · Missing data')}
          </p>
        )}
        {base && now ? (
          <>
            <p>
              {r.baseline} → {spanLabel(ranges.at(-1)!)}
            </p>
            <p>
              {t('展示', 'Impressions')}　{num(base.impressions)} → {num(now.impressions)}
              {'　'}CTR　{pct(ctrOf(base), 2)} → {pct(ctrOf(now), 2)}
            </p>
            <p>
              {t('平均排名', 'Position')}　{fixed(base.position)} → {fixed(now.position)}
            </p>
            <p className="fine">
              {isRecent(r)
                ? r.delta_28d_clicks! <= 2
                  ? t(
                      '仅增加 1–2 次点击，增量较小，建议再观察一周期。',
                      'Only 1–2 extra clicks. Check again next period.',
                    )
                  : t(
                      '近期点击已增长，保留月度等级，暂不列入待排查。',
                      'Clicks are up. Keep the monthly grade and monitor before editing.',
                    )
                : r.signal
                  ? t(...followUp[r.signal])
                  : t('近期已有反弹，建议观察下一周期。', 'Watch the rebound over the next period.')}
            </p>
          </>
        ) : (
          <p>
            {t(
              '缺少连续记录或基准点击不足 5 次，不估算流失。',
              'Not enough observations or fewer than 5 baseline clicks. No loss estimated.',
            )}
          </p>
        )}
      </div>
      {base &&
        now &&
        (['discover', 'genai'].includes(w.type) ? (
          <p>{t('此渠道不支持查询词。', 'Queries unavailable for this search type.')}</p>
        ) : (
          <LostTerms
            page={r.page}
            t={t}
            ranges={[...ranges.slice(r.start, r.start + r.width), ranges.at(-1)!]}
          />
        ))}
    </div>
  );
}

export function DecayPanel({
  raw,
  visible,
  months,
  missing,
  truncated,
}: {
  raw: Obj[];
  visible: Obj[];
  months: string[];
  missing: string[];
  truncated: string[];
}) {
  const w = useWork(),
    t: Translator = (zh, en) => (w.profile.lang === 'en' ? en : zh);
  const [windowSize, setWindow] = useState('3'),
    [minimum, setMin] = useState(5);
  const [group, select] = useState('action'),
    [expanded, open] = useState(''),
    [count, show] = useState(30);
  const rolling = windowSize === '28d',
    cutoff = day(-2);
  const selected = useMemo(
    () => months.filter((m) => monthRange(m).end_date <= cutoff).slice(-Number(rolling ? '3' : windowSize)),
    [months, windowSize, rolling, cutoff],
  );
  const last = selected.at(-1)!;
  const eligible = useMemo(() => {
    const urls = new Set(visible.map((row) => row.page));
    return raw.filter((row) => urls.has(row.page));
  }, [raw, visible]);
  const args = { site_url: w.site, search_type: w.type, row_limit: 25000 };
  const priorMonth = String(Number(last.slice(0, 4)) - 1) + last.slice(4);
  const year = useRead('query_gsc', { ...args, dimensions: ['page'], ...monthRange(priorMonth) }, !rolling);
  const yearMap = useMemo(() => (year.data ? points(year.data) : new Map<string, Point>()), [year.data]);
  const recent = useAsync(
    JSON.stringify(['decay-28', activeAccount(), grantId(), args, cutoff]),
    async () => {
      const pair = await loadRecentPeriods(cutoff, (dimension, range) =>
        loadData('query_gsc', { ...args, data_state: 'final', dimensions: [dimension], ...range }),
      );
      return pair ?? { gap: true };
    },
  );
  const ranges: Period[] = useMemo(
    () => (rolling ? recent.data?.ranges || [] : selected.map(monthRange)),
    [rolling, selected, recent.data],
  );
  const alerts = useMemo(
    () =>
      recent.data?.values
        ? eligible.filter(
            (row) =>
              assess(
                recent.data.values.map((m: Map<string, Point>) => m.get(row.page) || null),
                minimum,
                true,
              ).level === 'sudden',
          ).length
        : null,
    [eligible, recent.data, minimum],
  );
  const results = useMemo(() => {
    const items: Result[] = [];
    if (!ranges.length) return items;
    for (const row of eligible) {
      const series: Trend = rolling
        ? recent.data.values.map((m: Map<string, Point>) => m.get(row.page) || null)
        : selected.map((m, i) =>
            missing.includes(m) || ranges[i].end_date > cutoff ? null : validPoint(row[m]),
          );
      const model = assess(series, minimum, rolling);
      if (model.level === 'stable') continue;
      const now = series.at(-1)!,
        prev = yearMap.get(row.page);
      const baseline = model.base
        ? rolling
          ? spanLabel(ranges[0])
          : selected.slice(model.start, model.start + model.width).join(' / ')
        : '—';
      items.push({
        page: row.page,
        series,
        now,
        baseline,
        ...model,
        ...recentMetrics(model.priority, row.page, rolling || !recent.data?.values ? null : recent.data),
        yoy: !rolling && now && prev ? pctChange(now.clicks, prev.clicks) : null,
      });
    }
    return items.sort(
      (a, b) =>
        b.priority - a.priority ||
        (b.clicks_lost || 0) - (a.clicks_lost || 0) ||
        a.page.localeCompare(b.page),
    );
  }, [eligible, selected, minimum, rolling, missing, ranges, cutoff, recent.data, yearMap]);
  const action = results.filter((r) => r.priority > 0);
  const recovered = results.filter(isRecent);
  const rows =
    group === 'action' ? action : group === 'recent' ? recovered : results.filter((r) => r.level === group);
  const recentPending = !rolling && !recent.data?.values;
  const groups: Level[] = rolling
    ? ['sudden', 'decline', 'mild', 'insufficient']
    : ['severe', 'continuous', 'decline', 'mild', 'recovering', 'insufficient'];
  function reset(next = 'action') {
    select(next);
    open('');
    show(30);
  }
  const clipped = rolling
    ? !!recent.data?.partial
    : selected.some((m) => missing.includes(m) || truncated.includes(m)) || ranges.at(-1)!.end_date > cutoff;
  const exportRows = rows.map((r) => ({
    page: r.page,
    status: t(...levels[r.level]),
    baseline: r.baseline,
    baseline_clicks: r.base?.clicks ?? null,
    current_period: rolling ? spanLabel(ranges[1]) : last,
    last_month_clicks: r.now?.clicks ?? null,
    clicks_lost: r.clicks_lost,
    drop_pct: r.drop_pct,
    priority: r.priority,
    signal: r.signal ? t(...signals[r.signal]) : null,
    ...(rolling
      ? {}
      : {
          yoy_pct: r.yoy == null ? null : +r.yoy.toFixed(1),
          recent_status: isRecent(r) ? recentLabel(t) : r.recent_status,
          previous_28d_clicks: r.previous_28d_clicks,
          clicks_28d: r.clicks_28d,
          delta_28d_clicks: r.delta_28d_clicks,
          change_28d_pct: r.change_28d_pct == null ? null : +r.change_28d_pct.toFixed(1),
          previous_start_28d: recent.data?.ranges?.[0].start_date ?? null,
          previous_end_28d: recent.data?.ranges?.[0].end_date ?? null,
          start_28d: recent.data?.ranges?.[1].start_date ?? null,
          end_28d: recent.data?.ranges?.[1].end_date ?? null,
        }),
  }));
  const view = (
    <>
      <div className="dec-meta">
        {ranges.length > 0 && (
          <span>{rolling ? ranges.map(spanLabel).join(' → ') : selected[0] + ' – ' + last}</span>
        )}
        <span>
          {t('待排查', 'Review')} <b>{num(action.length)}</b>　{t('较基准少', 'Below baseline by')}{' '}
          <b>{num(action.reduce((n, r) => n + (r.clicks_lost || 0), 0))}</b> {t('次点击', 'clicks')}
        </span>
        <span>
          {group === 'recent'
            ? t('保留原月度等级，暂不列入待排查', 'Monthly grades retained. Excluded from review.')
            : t('按优化优先级排序', 'Ordered by priority')}
        </span>
        <label>
          {t('最少流失点击', 'Min. loss')}{' '}
          <select
            value={minimum}
            onChange={(e) => {
              setMin(+e.target.value);
              reset();
            }}
          >
            {[1, 5, 10, 20, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="dec-groups">
        {['action', ...(rolling ? [] : ['recent']), ...groups].map((g) => (
          <button type="button" key={g} className={g} aria-pressed={group === g} onClick={() => reset(g)}>
            {g === 'action'
              ? t('待排查', 'Review')
              : g === 'recent'
                ? recentLabel(t)
                : t(...levels[g as Level])}
            <b>
              {g === 'recent'
                ? recentPending
                  ? recent.loading
                    ? '…'
                    : '—'
                  : num(recovered.length)
                : num(g === 'action' ? action.length : results.filter((r) => r.level === g).length)}
            </b>
          </button>
        ))}
      </div>
      {!rolling && recent.data?.ranges && (
        <p className="dec-note">
          {t(
            '近期恢复按点击增加判断，保留在原月度分组。',
            'Pages gaining clicks remain in their monthly groups. ',
          )}
          {recent.data.ranges.map(spanLabel).join(' → ')}
        </p>
      )}
      {clipped && (
        <p className="dec-note">
          {t(
            '部分日期缺失、尚未结算或达到行数上限。仅分析已返回的可比记录。',
            'Some data is pending, missing or truncated. Only comparable records are assessed.',
          )}
        </p>
      )}
      {!rolling && (recent.error || recent.data?.gap || recent.data?.partial) && (
        <p className="dec-note">
          {t(
            '近 28 天对比数据不完整，可切换到近 28 天查看。',
            'Recent comparisons are incomplete. See the 28-day tab.',
          )}
        </p>
      )}
      {!rolling && (year.error || (year.data && partial(year.data))) && (
        <p className="dec-note">
          {t(
            '去年同期数据不完整，缺失同比以 — 表示。',
            'Year-ago data is incomplete. Missing comparisons show —.',
          )}
        </p>
      )}
      {group === 'recent' && recentPending ? (
        <div className="busy">
          {recent.loading
            ? t('正在比较近 28 天…', 'Comparing the latest 28 days…')
            : t('近期记录不完整，暂不判断恢复。', 'Recovery cannot be assessed without recent data.')}
        </div>
      ) : !rows.length ? (
        <div className="busy">
          {group === 'action' && results.length > 0 && results.every((r) => r.level === 'insufficient')
            ? t('当前页面均缺少可比数据，请查看「数据不足」。', 'No comparable pages. See Insufficient data.')
            : t('当前条件下没有匹配的页面', 'No matching pages')}
        </div>
      ) : (
        <div className="dec-scroll">
          <table className="dec-table">
            <thead>
              <tr>
                {[
                  t('页面', 'Page'),
                  t('状态', 'Status'),
                  t('趋势', 'Trend'),
                  t('基准点击', 'Baseline'),
                  t('本期点击', 'Current'),
                  t('流失点击', 'Loss'),
                  t('跌幅', 'Drop'),
                  ...(rolling ? [] : [t('同比', 'YoY'), t('28 天变化', '28d change')]),
                  t('排查线索', 'Signal'),
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, count).map((r) => {
                const active = expanded === r.page;
                return (
                  <React.Fragment key={r.page}>
                    <tr className={'dec-entry ' + r.level} onClick={() => open(active ? '' : r.page)}>
                      <td>
                        <button type="button" aria-expanded={active} title={r.page}>
                          <ChevronRight size={14} />
                          <span>{path(r.page)}</span>
                        </button>
                      </td>
                      <td>
                        <span className="dec-status">{t(...levels[r.level])}</span>
                        {isRecent(r) && <span className="dec-recent">{recentLabel(t)}</span>}
                      </td>
                      <td title={r.series.map((p) => num(p?.clicks)).join(' → ')}>
                        <Mini series={r.series} level={r.level} />
                      </td>
                      <td title={r.baseline}>{num(r.base?.clicks)}</td>
                      <td>{num(r.now?.clicks)}</td>
                      <td>
                        <strong>{num(r.clicks_lost)}</strong>
                      </td>
                      <td>{pct(r.drop_pct)}</td>
                      {!rolling && (
                        <>
                          <td>{year.loading ? '…' : change(r.yoy)}</td>
                          <td title={recent.data?.ranges?.map(spanLabel).join(' → ')}>
                            {recent.loading ? (
                              '…'
                            ) : r.delta_28d_clicks == null ? (
                              '—'
                            ) : (
                              <span className={isRecent(r) ? 'dec-recent' : ''}>
                                {num(r.previous_28d_clicks)} → {num(r.clicks_28d)}
                                {r.change_28d_pct != null ? ' (' + change(r.change_28d_pct) + ')' : ''}
                              </span>
                            )}
                          </td>
                        </>
                      )}
                      <td>
                        {isRecent(r)
                          ? r.delta_28d_clicks! <= 2
                            ? t('增量较小，观察', 'Small gain, monitor')
                            : t('继续观察', 'Monitor')
                          : r.signal
                            ? t(...signals[r.signal])
                            : '—'}
                      </td>
                    </tr>
                    {active && (
                      <tr>
                        <td colSpan={rolling ? 8 : 10}>
                          <Detail
                            r={r}
                            ranges={ranges}
                            comparison={rolling ? undefined : recent.data?.ranges}
                            t={t}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > count && (
        <button type="button" className="dec-more" onClick={() => show(count + 30)}>
          {t('显示更多', 'Show more')} ({count} / {num(rows.length)})
        </button>
      )}
    </>
  );
  return (
    <section className="panel dec-panel">
      <div className="headrow">
        <h3>{t('衰退页面', 'Content decay')}</h3>
        <Seg
          small
          options={['3', '6', '12']
            .map((n) => [n, n + t(' 个月', ' mo')] as [string, string])
            .concat([['28d', t('近 28 天', 'Last 28 days')]])}
          aria={t('衰退观察期', 'Decay window')}
          value={windowSize}
          onChange={(v) => {
            setWindow(v);
            reset();
          }}
        />
        {!rolling && alerts != null && (
          <button
            type="button"
            className="dec-alert"
            onClick={() => {
              setWindow('28d');
              reset('sudden');
            }}
          >
            {t('28 天突降', '28-day alerts')} · {alerts}
          </button>
        )}
        <span className="right" />
        <Export
          rows={exportRows}
          name={t('衰退页面', 'Content decay')}
          small
          partial={
            clipped ||
            (!rolling &&
              !!(
                recent.error ||
                recent.data?.gap ||
                recent.data?.partial ||
                year.error ||
                (year.data && partial(year.data))
              ))
          }
          loading={recent.loading || (!rolling && year.loading)}
        />
      </div>
      {rolling ? (
        <Wait state={recent}>
          {recent.data?.gap ? (
            <div className="busy">
              {t(
                '近期缺少连续 56 天的站点记录，暂不判断突降。',
                '56 consecutive days of recent site data are required.',
              )}
            </div>
          ) : (
            view
          )}
        </Wait>
      ) : (
        view
      )}
      <details className="dec-method">
        <summary>{t('如何判断衰退与优先级？', 'How are declines and priorities calculated?')}</summary>
        <p>
          {t(
            '沿用上方页面筛选，始终比较点击量。近 3 个月以首月为基准。6 / 12 个月取末月前连续记录中最高的相邻两月均值，两月点击最多相差一倍。无合适组合时用最近三个月的首月。同比比较末月和去年同月。',
            'Uses the filtered pages above and compares clicks. The 3-month baseline is the first month. Longer windows use the highest adjacent two-month average before the latest month within uninterrupted history (ratio up to 2), falling back to the first of the latest three. YoY compares matching calendar months.',
          )}
        </p>
        <p>
          {t(
            '基准至少 5 次点击，缺记录不补零。达到最少流失量后，跌幅 ≥50% 为严重，连续两次下降且累计 ≥20% 为持续，其余 ≥20% 为明显，10% 至不足 20% 为轻微。前一次下跌 ≥20% 且达到最少流失量，随后增长 ≥10% 列为回升，单独观察。',
            'At least 5 baseline clicks are required. Missing records stay unknown. After the loss minimum, ≥50% is severe, two consecutive drops totaling ≥20% are sustained, other drops ≥20% are declining and 10–20% are mild. A qualifying drop ≥20% followed by a rebound ≥10% is tracked separately.',
          )}
        </p>
        <p>
          {t(
            '近期正在恢复只看达到月度衰退门槛的页面。站点须有连续 56 天已结算记录，两期同一网址均有展示，近 28 天点击多于前 28 天即标记。前期为零时仅列次数。增加 1–2 次仍需观察。恢复页保留原月度等级，移出待排查，未必已回到历史水平。月度回升另按自然月判断。',
            'Only monthly declines qualify. Require 56 consecutive finalized site days and impressions for the same URL in both windows. More clicks in the latest 28 days moves the page out of review but retains its monthly grade. Zero baselines show counts only. Gains of 1–2 clicks need more observation. Monthly rebounds are assessed separately.',
          )}
        </p>
        <p>
          {t(
            '近 28 天与此前 28 天比较，跌幅 ≥40% 触发突降。按流失点击加权排序，严重和突降 ×1.5，持续 ×1.25，其余 ×1。排查线索只反映指标变化，不能证明内容过时。',
            'The latest 28 days are compared with the preceding 28. A drop ≥40% triggers an alert. Priority is clicks lost ×1.5 for severe drops and alerts, ×1.25 for sustained drops, ×1 otherwise. Signals do not establish a cause.',
          )}
        </p>
      </details>
    </section>
  );
}
