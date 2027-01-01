'use client';
import React, { useMemo, useState } from 'react';
import { CalendarDays, Target, Info } from 'lucide-react';
import {
  useRead,
  useWork,
  useUpdates,
  usePref,
  grantId,
  day,
  path,
  num,
  fixed,
  errorText,
  type Obj,
} from './data';
import { Btn, Modal, Select, Seg, Notice, Problem } from './ui';
import { RangeCalendar } from './calendar';
import { CountryFlag } from './country-flag';
import { countryName } from './filter-model';
import { linkPage } from './index-health';
import regions from '../../lib/seo/regions.json';
import {
  distance,
  rankBand,
  rankSignals,
  rankBuckets,
  bucketPoints,
  rankURL,
  type RankPoint,
} from '../../lib/seo/rank-model';
type T = (zh: string, en: string) => string;
const labels = (t: T): Record<string, string> => ({
  all: t('追踪关键词', 'Tracked'),
  three: 'Top 3',
  ten: 'Top 10',
  twenty: '11–20',
  fifty: '21–50',
  empty: t('无展示', 'No impressions'),
  entered: t('新进 Top 10', 'Entered top 10'),
  exited: t('跌出 Top 10', 'Left top 10'),
  near: t('接近首页', 'Near top 10'),
  quiet: t('高展示零点击', 'High views, no clicks'),
  mismatch: t('目标页异常', 'Off target'),
  competition: t('多页竞争待查', 'Check competing URLs'),
  switched: t('换页', 'URL change'),
  drop: t('下降 ≥3 位', 'Down ≥3'),
  gain: t('上升 ≥3 位', 'Up ≥3'),
  rising: t('持续上升', 'Sustained gains'),
  weak: t('小样本', 'Small samples'),
  unknownSample: t('缺少日数据', 'Missing days'),
  none: t('近期无展示', 'No recent impressions'),
  thin: t('样本不足', 'Sparse'),
  low: t('低样本', 'Low'),
  fair: t('可参考', 'Moderate'),
  high: t('较高样本', 'Higher'),
  off: t('非目标页', 'Off target'),
  takeover: t('目标页接管', 'Target took over'),
  on: t('命中目标页', 'On target'),
  changed: t('换页', 'URL change'),
  plain: '',
  unknown: t('暂无页面数据', 'No URL data'),
});
const bands = ['all', 'three', 'ten', 'twenty', 'fifty', 'empty'];
const checks = [
  'exited',
  'entered',
  'near',
  'quiet',
  'mismatch',
  'competition',
  'switched',
  'drop',
  'gain',
  'rising',
  'weak',
];
const count = (rows: Obj[], test: (r: Obj) => boolean) => rows.filter(test).length;
const when = (win: Obj) => win.start + (win.start === win.end ? '' : ' – ' + win.end);
const summary = (p: Obj, t: T) =>
  when(p) +
  ' · ' +
  (p.impressions
    ? t('均排 ', 'Avg. ') +
      fixed(p.position) +
      ' · ' +
      num(p.clicks) +
      t(' 点击', ' clicks') +
      ' · ' +
      num(p.impressions) +
      t(' 展示', ' impressions')
    : t('无记录', 'No data'));
function useLabels() {
  const en = useWork().profile.lang === 'en';
  return (zh: string, eng: string) => (en ? eng : zh);
}
export function useRankDesk(term: string, view: string, mode: (v: string) => void) {
  const w = useWork(),
    t = useLabels(),
    names = labels(t);
  const [period, setPeriod] = useState('28'),
    [custom, setCustom] = useState({ start: '', end: '' }),
    [calendar, show] = useState(false);
  const [country, market] = useState(''),
    [device, screen] = useState(''),
    [group, cluster] = useState('');
  const [band, setBand] = useState('all'),
    [flag, setFlag] = useState(''),
    [layout, display] = useState('table');
  const [focus, open] = useState(''),
    [rules, explain] = useState(false);
  const privateView = !w.user.reader && !grantId();
  const goals = usePref<Record<string, string>>('tracking:targets:v1:' + w.site, {}, privateView);
  const args = {
    site_url: w.site,
    search_type: w.type,
    insights: true,
    limit: 1000,
    ...(period === 'custom'
      ? { days: distance(custom.start, custom.end) + 1, end_date: custom.end }
      : period.endsWith('m')
        ? { months: parseInt(period) }
        : { days: Number(period) }),
    ...(country ? { country } : {}),
    ...(device ? { device } : {}),
  };
  const data = useRead('get_rank_tracking', args);
  const resp = data.data,
    win = resp?.window,
    prev = resp?.previous_window;
  const span = win ? distance(win.start, win.end) + 1 : 0;
  const incomplete = !!resp?.truncated || !!resp?.partial_failure?.length;
  const all: Obj[] = useMemo(
    () =>
      (resp?.keywords || []).map((r: Obj) =>
        rankSignals(
          { ...r, last_day: win.end },
          Object.hasOwn(goals.value, r.keyword) ? goals.value[r.keyword] : '',
          span,
          !!prev,
          !incomplete,
        ),
      ),
    [resp, goals.value, span, prev, incomplete, win],
  );
  const search = term.trim().toLowerCase();
  const pool = all.filter(
    (r) => (!group || r.groups?.includes(group)) && r.keyword.toLowerCase().includes(search),
  );
  const slice = pool.filter((r) => rankBand(r, band));
  const movement = (r: Obj) =>
    r.position_change == null
      ? 'unavailable'
      : r.position_change < 0
        ? 'improved'
        : r.position_change > 0
          ? 'declined'
          : 'stable';
  const distribution = [
    ['improved', t('上升', 'Improved'), '#119369'],
    ['declined', t('下降', 'Declined'), '#d05c6b'],
    ['stable', t('持平', 'Unchanged'), '#3974df'],
    ['unavailable', t('无对比', 'Unavailable'), '#97a5b8'],
  ].map(([key, label, color]) => ({ key, label, color, total: count(slice, (r) => movement(r) === key) }));
  const filtered = slice.filter((r) => view === 'all' || movement(r) === view);
  const rows = filtered.filter((r) => !flag || r.flags.includes(flag));
  const countries = useMemo(
    () =>
      Object.fromEntries([
        ['', t('全部国家 / 地区', 'All countries')],
        ...Object.keys(regions)
          .map((k) => [k, countryName(k, w.profile.lang) + ' · ' + k.toUpperCase()])
          .sort((a, b) => a[1].localeCompare(b[1], w.profile.lang === 'en' ? 'en' : 'zh')),
      ]),
    [w.profile.lang],
  );
  const inspect = all.find((r) => r.keyword === focus);
  const setView = (s: string) => {
    mode(s);
    setFlag('');
  };
  const controls = (
    <>
      <div className="panel rd-filters">
        <CalendarDays size={16} />
        <Select
          aria-label={t('追踪周期', 'Tracking period')}
          value={period}
          options={{
            7: t('7 天', '7 days'),
            28: t('28 天', '28 days'),
            90: t('90 天', '90 days'),
            '6m': t('6 个月', '6 months'),
            '12m': t('12 个月', '12 months'),
            custom: t('自定义', 'Custom'),
          }}
          onChange={(s) => (s === 'custom' ? show(true) : setPeriod(s))}
        />
        <button className="rd-dates" onClick={() => show(true)}>
          {win ? when(win) : t('自定义日期', 'Choose dates')}
        </button>
        <div className="row">
          {country && <CountryFlag value={country} />}
          <Select
            aria-label={t('国家或地区', 'Country')}
            options={countries}
            value={country}
            onChange={market}
          />
        </div>
        <Select
          aria-label={t('设备', 'Device')}
          options={{
            '': t('全部设备', 'All devices'),
            DESKTOP: t('桌面', 'Desktop'),
            MOBILE: t('移动', 'Mobile'),
            TABLET: t('平板', 'Tablet'),
          }}
          value={device}
          onChange={screen}
        />
        <Select
          aria-label={t('关键词分组', 'Keyword group')}
          value={group}
          onChange={cluster}
          options={Object.fromEntries([
            ['', t('全部分组', 'All groups')],
            ...(resp?.topic_names || [group]).filter(Boolean).map((s: string) => [s, s]),
          ])}
        />
        <button
          className="rd-info"
          title={t('查看排名与提醒规则', 'Ranking and signal rules')}
          aria-label={t('指标说明', 'Definitions')}
          onClick={() => explain(true)}
        >
          <Info size={17} />
        </button>
        <Seg
          options={[
            ['table', t('列表', 'List')],
            ['map', t('热力图', 'Heatmap')],
          ]}
          value={layout}
          onChange={display}
        />
      </div>
      {calendar && (
        <Modal
          title={t('自定义日期', 'Custom dates')}
          close={() => show(false)}
          klass="rd-picker"
          width={384}
        >
          <RangeCalendar
            title={t('追踪周期', 'Tracking period')}
            initialStart={win?.start || custom.start || day(-30)}
            initialEnd={win?.end || custom.end || day(-3)}
            onBack={() => show(false)}
            onApply={(start, end) => {
              if (resp?.latest_final && end > resp.latest_final) {
                w.notify(t('最新结算日为 ', 'Latest final day ') + resp.latest_final);
                return;
              }
              setCustom({ start, end });
              setPeriod('custom');
              show(false);
            }}
          />
        </Modal>
      )}
      {rules && (
        <Modal title={t('排名与提醒规则', 'Ranking and signal rules')} close={() => explain(false)}>
          <div className="stack rd-help">
            <p>
              {t(
                '排名为所选范围的 GSC 展示加权平均位置，越小越靠前。变化用上期均排减去本期均排表示提升幅度。对比区间等长且不重叠，超过 240 天或超出历史范围时关闭对比。',
                'Position is the impression-weighted GSC average. Lower is better. Improvement is previous minus current. Equal adjacent periods are compared for up to 240 days when available.',
              )}
            </p>
            <p>
              {t(
                '样本看区间末尾最多 28 天。1–9 次展示为样本不足，10–49 次为低样本，50–199 次可参考，200 次以上为较高样本。有展示天数不足 3 天或 7 天会降档，短区间以所选天数为上限。',
                'The last 28 days or shorter selection sets confidence. 1–9 impressions are sparse, 10–49 low, 50–199 moderate, 200+ higher. Fewer than 3 or 7 observed days lowers confidence, capped by the period length.',
              )}
            </p>
            <p>
              {t(
                '升降提醒要求可参考以上、上期至少 50 次展示且两期都有排名。持续上升需最近 3 个完整七天段各有至少 10 次展示，均排连续改善且合计提升至少 2 位。接近首页指均排大于 10 且不超过 15。高展示零点击限前 10，两项均需本期至少 100 次展示。',
                'Movement alerts need a moderate sample and at least 50 prior impressions. Sustained gains require 3 improving weeks with at least 10 impressions each and a 2-position gain overall. Near top 10 means (10,15]. Zero clicks checks top 10. Both require 100 impressions.',
              )}
            </p>
            <p>
              {t(
                '主要页面按点击、再按展示排序。页面记录合计至少 50 次展示且两个网址各占至少 25% 时提示复查。换页和更新日期只能提供排查线索。无展示表示该条件下没有可用记录。',
                'Leading pages sort by clicks then impressions. Review two URLs each taking at least 25% of 50+ page impressions. Changes and events are clues only. Missing rows have no recorded impressions.',
              )}
            </p>
          </div>
        </Modal>
      )}
      {resp && (
        <div className="rd-caption">
          <span>
            {t('GSC 平均排名', 'GSC average position')} ·{' '}
            {resp.source === 'history'
              ? t('历史存档', 'Archive')
              : t('已结算至 ', 'Final through ') + resp.latest_final}
          </span>
          <span>
            {prev
              ? t('对比 ', 'vs ') + when(prev)
              : t('无完整上期，已关闭对比', 'No full prior period for comparison')}
          </span>
        </div>
      )}
      {incomplete && (
        <Notice>
          {t('部分明细缺失或达到数据上限，已暂停自动提醒。', 'Partial results. Automated alerts paused.')}
        </Notice>
      )}
      {goals.error && <Problem message={goals.error} />}
      {resp && (
        <div className="rd-cards panel">
          {bands.map((key) => {
            const n = count(pool, (r) => rankBand(r, key)),
              delta = n - count(pool, (r) => rankBand(r, key, true));
            return (
              <button
                key={key}
                aria-pressed={band === key}
                onClick={() => {
                  setBand(band === key ? 'all' : key);
                  setView('all');
                }}
              >
                <span>{names[key]}</span>
                <strong>{num(n)}</strong>
                {key !== 'all' && prev && !incomplete && (
                  <small
                    title={t('上期 ', 'Previous ') + (n - delta)}
                    className={delta ? (delta > 0 !== (key === 'empty') ? 'good' : 'bad') : ''}
                  >
                    {delta > 0 ? '+' : ''}
                    {delta === 0 ? '—' : delta}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      )}
      {prev && !incomplete && slice.length > 0 && (
        <div className="rd-distribution">
          <div aria-hidden="true">
            {distribution.map((d) => (
              <i key={d.key} style={{ background: d.color, width: (100 * d.total) / slice.length + '%' }} />
            ))}
          </div>
          <div className="rd-alerts">
            {distribution.map((d) => (
              <button
                type="button"
                key={d.key}
                disabled={!d.total && view !== d.key}
                aria-pressed={view === d.key}
                onClick={() => setView(view === d.key ? 'all' : d.key)}
              >
                <i style={{ background: d.color }} />
                {d.label} {num(d.total)}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
  const alerts = resp && (
    <div className="rd-alerts">
      <button aria-pressed={!flag} onClick={() => setFlag('')}>
        {t('全部信号', 'All signals')} {filtered.length}
      </button>
      {checks
        .filter((k) => privateView || k !== 'mismatch')
        .map((k) => (
          <button key={k} aria-pressed={flag === k} onClick={() => setFlag(flag === k ? '' : k)}>
            {names[k]} <b>{count(filtered, (r) => r.flags.includes(k))}</b>
          </button>
        ))}
    </div>
  );
  const detail = inspect && (
    <RankInspector
      key={inspect.keyword}
      row={inspect}
      win={win}
      previous={prev}
      names={names}
      close={() => open('')}
      editable={privateView && !goals.loading && !goals.error}
      save={async (url) => {
        const next: Record<string, string> = { ...goals.value, [inspect.keyword]: url };
        if (!url) delete next[inspect.keyword];
        await goals.save(next);
      }}
    />
  );
  const csvRows = (list: Obj[]) =>
    list.map((r) => ({
      keyword: r.keyword,
      position: r.position,
      prev_position: r.prev_position,
      position_change: r.position_change,
      clicks: r.clicks,
      prev_clicks: r.prev_clicks,
      impressions: r.impressions,
      prev_impressions: r.prev_impressions,
      ctr: r.ctr,
      prev_ctr: r.prev_ctr,
      page: r.page,
      prev_page: r.prev_page,
      target: r.target,
      page_status: names[r.pageState],
      sample: names[r.level],
      observed_days: r.observed_days,
      recent_impressions: r.recent_impressions,
      groups: r.groups?.join(' | '),
      signals: r.flags.map((s: string) => names[s]).join(' | '),
      status: r.status,
      start: win.start,
      end: win.end,
      previous_start: prev?.start,
      previous_end: prev?.end,
      country,
      device,
      search_type: w.type,
    }));
  return {
    data,
    all,
    rows,
    pool,
    search,
    controls,
    alerts,
    detail,
    open,
    win,
    layout,
    names,
    t,
    setView,
    privateView,
    csvRows,
  };
}

export function RankLine({ row, win, wide = false }: { row: Obj; win: Obj; wide?: boolean }) {
  const t = useLabels(),
    points: RankPoint[] = row.daily || [];
  const [cursor, hover] = useState(-1);
  const length = distance(win.start, win.end) + 1;
  const width = wide ? 620 : 102,
    height = wide ? 80 : 29;
  const recorded = points.filter((p) => p[1] != null);
  if (!recorded.length) return <>—</>;
  const top = Math.max(2, ...recorded.map((p) => p[1] || 0));
  const x = (i: number) => (length <= 1 ? width / 2 : 2 + ((width - 4) * i) / (length - 1));
  const y = (n: number) => 2 + ((height - 4) * (n - 1)) / (top - 1);
  const list = recorded.map(([date, n]) => ({ i: distance(win.start, date), n: n! }));
  const date = day(Math.max(0, cursor), win.start);
  const hit = points.find((p) => p[0] === date);
  const tip = summary(
    { start: date, end: date, position: hit?.[1], clicks: hit?.[2], impressions: hit?.[3] },
    t,
  );
  return (
    <span
      className={'rd-line' + (wide ? ' wide' : '')}
      title={cursor >= 0 ? tip : undefined}
      role="img"
      tabIndex={0}
      aria-label={cursor >= 0 ? tip : t('排名走势，方向键逐日查看', 'Rank trend, use arrow keys')}
      onFocus={() => hover(length - 1)}
      onBlur={() => hover(-1)}
      onPointerLeave={() => hover(-1)}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        hover(
          Math.min(length - 1, Math.max(0, Math.round(((length - 1) * (e.clientX - box.left)) / box.width))),
        );
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          hover(Math.max(0, Math.min(length - 1, cursor + (e.key === 'ArrowLeft' ? -1 : 1))));
        }
      }}
    >
      <svg viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinejoin="round"
          d={list.map(({ i, n }, j) => (list[j - 1]?.i === i - 1 ? 'L' : 'M') + x(i) + ' ' + y(n)).join(' ')}
        />
        {list.map(({ i, n }, j) =>
          list[j - 1]?.i !== i - 1 && list[j + 1]?.i !== i + 1 ? (
            <circle key={i} cx={x(i)} cy={y(n)} r="1.8" fill="currentColor" />
          ) : null,
        )}
        {cursor >= 0 && (
          <line
            x1={x(cursor)}
            x2={x(cursor)}
            y1={0}
            y2={height}
            stroke="currentColor"
            strokeDasharray="3 2"
          />
        )}
      </svg>
      {wide && <small>{cursor >= 0 ? tip : when(win)}</small>}
    </span>
  );
}
const palette = ['#176b50', '#bce8d1', '#f8e3a3', '#fed0ae', '#f7bdbb'];
function shade(n: number | null) {
  return n == null ? -1 : n <= 3 ? 0 : n <= 10 ? 1 : n <= 20 ? 2 : n <= 50 ? 3 : 4;
}
export function RankMap({ rows, win, open }: { rows: Obj[]; win: Obj; open: (k: string) => void }) {
  const t = useLabels(),
    length = distance(win.start, win.end);
  const [scale, change] = useState(length >= 180 ? 'month' : length >= 35 ? 'week' : 'day'),
    [cap, more] = useState(50);
  const groups = rankBuckets(win.start, win.end, scale);
  const [hover, show] = useState('');
  return (
    <div className="rd-history">
      <div className="between wrap">
        <Seg
          value={scale}
          options={[
            ['day', t('日', 'Day')],
            ['week', t('周', 'Week')],
            ['month', t('月', 'Month')],
          ]}
          onChange={(s) => {
            show('');
            change(s);
          }}
        />
        <div className="rd-legend">
          {['1–3', '4–10', '11–20', '21–50', '50+', t('无记录', 'No data')].map((s, i) => (
            <span key={s}>
              <i style={{ background: palette[i] }} />
              {s}
            </span>
          ))}
        </div>
      </div>
      <small aria-live="polite">
        {hover ||
          t(
            '悬停查看排名、点击与展示，点击关键词查看详情。',
            'Hover for position, clicks and impressions. Select a keyword for details.',
          )}
      </small>
      <div className="rd-matrix">
        <table>
          <thead>
            <tr>
              <th>{t('关键词', 'Keyword')}</th>
              {groups.map((g) => (
                <th key={g.key} title={when(g)}>
                  {scale === 'month' ? g.start.slice(0, 7) : g.start.slice(5)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, cap).map((r) => (
              <tr key={r.keyword}>
                <th>
                  <button className="sensitive" onClick={() => open(r.keyword)}>
                    {r.keyword}
                  </button>
                </th>
                {bucketPoints(r.daily || [], groups).map((p) => {
                  const i = shade(p.position),
                    tip = summary(p, t);
                  return (
                    <td
                      key={p.start}
                      title={tip}
                      style={{
                        background: palette[i],
                        color: i === 0 ? 'white' : i === -1 ? 'var(--muted)' : '#23332f',
                      }}
                      onPointerEnter={() => show(tip)}
                      onPointerLeave={() => show('')}
                      onClick={() => show(tip)}
                    >
                      {fixed(p.position)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>{t('没有匹配的关键词', 'No matches')}</p>}
      {cap < rows.length && (
        <Btn sm onClick={() => more(cap + 50)}>
          {t('显示更多', 'Show more')}
        </Btn>
      )}
    </div>
  );
}
export function InspectButton({
  keyword,
  open,
  has,
}: {
  keyword: string;
  open: (s: string) => void;
  has: boolean;
}) {
  const t = useLabels();
  const title = t('排名详情与目标页', 'Details and target URL') + ' · ' + keyword;
  return (
    <button
      className={'rd-target' + (has ? ' active' : '')}
      aria-label={title}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        open(keyword);
      }}
    >
      <Target size={15} />
    </button>
  );
}
function RankInspector({
  row: r,
  win,
  previous,
  names,
  close,
  editable,
  save,
}: {
  row: Obj;
  win: Obj;
  previous?: Obj;
  names: Record<string, string>;
  close: () => void;
  editable: boolean;
  save: (url: string) => Promise<void>;
}) {
  const t = useLabels(),
    w = useWork(),
    updates = useUpdates(),
    [url, set] = useState(r.target),
    [err, issue] = useState(''),
    [pending, busy] = useState(false);
  const notes = useRead(
    'get_notes',
    { site_url: w.site, limit: 500, include_metrics: false },
    !w.user.reader && !grantId(),
  );
  const events = [
    ...updates
      .filter((x) => x.start <= win.end && (!x.end || x.end >= win.start))
      .map((x) => ({ date: x.start, title: x.name, kind: 'Google', end: x.end || t('进行中', 'Ongoing') })),
    ...(notes.data?.notes || [])
      .filter(
        (x: Obj) =>
          x.date >= win.start &&
          x.date <= win.end &&
          (!x.page_urls?.length ||
            x.page_urls.some((p: string) => [r.page, r.prev_page, r.target].includes(p.split('#')[0]))),
      )
      .map((x: Obj) => ({ date: x.date, title: x.title, kind: t('笔记', 'Note'), end: '' })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const commit = async () => {
    const value = rankURL(url, w.site);
    if (url.trim() && !value) {
      issue(t('请输入本站的完整网址或以 / 开头的路径。', 'Use a URL on this property or an absolute path.'));
      return;
    }
    busy(true);
    issue('');
    try {
      await save(value);
      w.notify(t('目标页已保存', 'Target saved'));
      close();
    } catch (e) {
      issue(errorText(e));
    } finally {
      busy(false);
    }
  };
  return (
    <Modal title={<span className="sensitive">{r.keyword}</span>} close={close} width={720}>
      <div className="rd-detail stack">
        <div className="between wrap">
          <strong>
            {t('GSC 平均排名', 'Average position')} {fixed(r.position)}
          </strong>
          <span>
            {previous ? t('上期 ', 'Previous ') + fixed(r.prev_position) + ' · ' : ''}
            {names[r.level]} · {r.observed_days ?? '—'}
            {t(' 天有展示', ' observed days')} · {num(r.recent_impressions)}
            {t(' 次近期展示', ' recent impressions')}
          </span>
        </div>
        <RankLine row={r} win={win} wide />
        <div className="rd-caption">
          <span>
            {when(win)} · {num(r.clicks)}
            {t(' 点击', ' clicks')} · {num(r.impressions)}
            {t(' 展示', ' views')}
          </span>
          {previous && (
            <span>
              {t('上期 ', 'Previous ')}
              {num(r.prev_clicks)}
              {t(' 点击', ' clicks')} · {num(r.prev_impressions)}
              {t(' 展示', ' views')}
            </span>
          )}
        </div>
        <div className="row wrap">
          {r.flags.map((k: string) => (
            <span key={k} className="pill">
              {names[k]}
            </span>
          ))}
        </div>
        <section>
          <h3>
            {t('主要排名页面', 'Leading URLs')} · {names[r.pageState] || t('按点击排序', 'By clicks')}
          </h3>
          {r.prev_page && (
            <small className="sensitive">
              {t('上期 ', 'Previous ')}
              {r.prev_page}
            </small>
          )}
          {(r.pages || []).map((p: Obj) => (
            <div key={p.page} className="rd-url">
              <button
                className="sensitive"
                title={p.page}
                onClick={() => {
                  close();
                  w.detail('page', p.page);
                }}
              >
                {path(p.page)}
              </button>
              <span>
                {num(p.clicks)}
                {t(' 点击', ' clicks')} · {num(p.impressions)}
                {t(' 展示', ' views')} · {Math.round((100 * p.impressions) / r.page_impressions)}%
              </span>
            </div>
          ))}
          {r.flags.includes('competition') && (
            <small>
              {t(
                '多个网址各占至少 25% 页面展示。请确认搜索意图和国家，再判断是否存在蚕食。',
                'Multiple URLs have 25%+ of page impressions. Check intent and country before inferring cannibalization.',
              )}
            </small>
          )}
        </section>
        {editable && (
          <section>
            <h3>{t('目标页', 'Target URL')}</h3>
            <form
              className="row wrap"
              onSubmit={(e) => {
                e.preventDefault();
                void commit();
              }}
            >
              <input
                aria-label={t('目标页', 'Target URL')}
                maxLength={2048}
                placeholder={t('本站网址或路径，留空可清除', 'URL or path, blank clears')}
                value={url}
                onChange={(e) => set(e.target.value)}
              />
              <Btn disabled={pending || url === r.target} primary type="submit">
                {t('保存', 'Save')}
              </Btn>
            </form>
            {err && <p className="bad">{err}</p>}
          </section>
        )}
        <section>
          <h3>{t('同期 Google 更新与相关笔记', 'Google updates and relevant notes')}</h3>
          {notes.error && <Problem message={notes.error} retry={notes.retry} />}
          {events.map((e, i) => (
            <div className="rd-event" key={i}>
              <small>
                {e.date}
                {e.end ? ' – ' + e.end : ''} · {e.kind}
              </small>
              <span>{e.title}</span>
            </div>
          ))}
          {!events.length && !notes.loading && (
            <small>{t('此区间暂无相关记录', 'No related events in this window')}</small>
          )}
        </section>
        <div className="row wrap">
          <Btn
            sm
            onClick={() => {
              close();
              w.detail('query', r.keyword);
            }}
          >
            {t('查询词详情', 'Query details')}
          </Btn>
          {r.competing && (
            <Btn
              sm
              onClick={() => {
                linkPage(w.site, 'cannibal', r.keyword);
                close();
                w.nav({ tab: 'cannibal' });
              }}
            >
              {t('蚕食检测', 'Cannibalization')}
            </Btn>
          )}
          {r.page && (
            <Btn
              sm
              onClick={() => {
                linkPage(w.site, 'content_decay', r.page);
                close();
                w.nav({ tab: 'content_decay' });
              }}
            >
              {t('查看该页内容衰退', 'Check page decay')}
            </Btn>
          )}
        </div>
      </div>
    </Modal>
  );
}
