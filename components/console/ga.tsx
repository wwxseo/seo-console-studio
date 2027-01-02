'use client';
import { CountryFlag } from './country-flag';
import { useEffect, useRef, useState } from 'react';
import { AnalyticsTiles, AnalyticsTrend, AnalyticsLegend } from './ga-ink';
import { gaCalendar } from './ga-trend';
import { request, useAsync, useWork, day, type Obj, num } from './data';
import { Select, Table, Problem, Export, Btn, Seg } from './ui';
import { countryName } from './filter-model';
import regions from '../../lib/seo/regions.json';
import { useText } from './i18n';
import {
  Dates,
  Chips,
  dim,
  navigation,
  AnalyticsFunnel,
  Highlights,
  useGaRange,
  eventLabels,
  sections,
} from './ga-controls';
import { aggregateRows } from '../../lib/seo/ga-model';
// GA4 stores the English label, including in previously collected rows.
const countryCodes = new Map<string, string>(
  Object.entries({
    'Hong Kong': 'HK',
    Macao: 'MO',
    Macau: 'MO',
    Palestine: 'PS',
    Kosovo: 'XK',
    Turkey: 'TR',
    Türkiye: 'TR',
    'Czech Republic': 'CZ',
    'United States': 'US',
    'South Korea': 'KR',
    'North Korea': 'KP',
    'Ivory Coast': 'CI',
  }),
);
for (const code of Object.values(regions)) {
  countryCodes.set(countryName(code, 'en'), code);
}

const views: Record<string, string> = {
  overview: '流量概览',
  seo: 'SEO 联合分析',
  landing: '落地页',
  channels: '渠道',
  sources: '来源 / 媒介',
  ai: 'AI 来源',
  aiPages: 'AI 落地页',
  events: '事件',
  countries: '国家',
  devices: '设备',
  languages: '语言',
  funnel: '转化漏斗',
  realtime: '30 分钟实时',
  archive: '历史归档',
};
const detailOptions: Record<string, string> = {
  overview: '每日汇总',
  ...Object.fromEntries(Object.entries(views).filter(([k]) => !['overview', 'archive'].includes(k))),
  seo: 'Google 自然搜索落地页',
  realtime: '实时快照',
};
const names: Record<string, string> = {
  sessions: '会话',
  activeUsers: '活跃用户',
  totalUsers: '用户',
  newUsers: '新用户',
  screenPageViews: '浏览量',
  engagedSessions: '互动会话',
  bounceRate: '跳出率',
  avgSeconds: '每次会话互动秒数',
  keyEvents: '关键事件',
  sessionKeyEventRate: '会话关键事件率',
  whatsapp_click: 'WhatsApp 点击',
  generate_lead: '线索转化 (generate_lead)',
  form_start: '开始填表',
  form_submit: '提交表单',
  email_click: '点击邮箱',
  email_copy: '复制邮箱',
  engagementRate: '互动率',
  contact_events: '联系事件',
  clicks: '点击',
  impressions: '展示',
  position: '平均排名',
  ctr: '点击率',
  opportunity: '优化建议',
  eventCount: '事件次数',
  funnelStepCompletionRate: '完成率',
  funnelStepAbandonments: '放弃人数',
};
const fmt = (k: string, n: any) =>
  n == null ? '—' : /Rate$|^ctr$/.test(k) ? (100 * n).toFixed(2) + '%' : num(Math.round(n * 100) / 100);
export function GA() {
  const w = useWork();
  return <Panel key={w.site} site={w.site} />;
}
function Panel({ site }: { site: string }) {
  const w = useWork();
  const t = useText();
  const [source, S] = useState('auto'),
    [funnel, F] = useState('contact'),
    [filters, setFilters] = useState<Obj>({}),
    [minimum, setMinimum] = useState('all'),
    [locale, L] = useState('all'),
    [family, H] = useState('all'),
    [tag, A] = useState('all'),
    [progress, setProgress] = useState(0);
  const [view, V] = useState(
      () =>
        sections.find(
          (x) => typeof location !== 'undefined' && x === new URLSearchParams(location.search).get('gaView'),
        ) || 'overview',
    ),
    [property, P] = useState(''),
    [msg, M] = useState(''),
    [busy, B] = useState(false),
    [query, Q] = useState(''),
    [metric, T] = useState('sessions'),
    [rev, R] = useState(0);
  const [coverage, C] = useState<string[]>([]);
  const [group, setGroup] = useState('core');
  const [manage, setManage] = useState(false);
  const [detail, D] = useState('overview');
  const history = view === 'archive' && detail !== 'overview';
  const mode = history ? detail : view;
  const file = useRef<HTMLInputElement>(null);
  const binding = useAsync('ga-bind' + site, () => request('connect', { site, action: 'list' }));
  const link = binding.data?.providers?.ga4;
  const connected = !!link?.connected;
  const clock = useAsync(
    'gaClock' + site + rev,
    () => request('ga4', { site_url: site, action: 'clock' }),
    connected,
  );
  const enabled = connected && !!clock.data;
  const range = useGaRange(clock.data?.today || day(0), view, enabled);
  const { start, end } = range;
  useEffect(() => C([]), [start, end]);
  const trend = !history && ['overview', 'archive'].includes(view);
  const read = (view: string, dates: Obj) => request('ga4', { site_url: site, view, ...dates });
  const dates = { start_date: start, end_date: end };
  const comparing = range.compare !== 'off' && !['archive', 'realtime'].includes(view);
  const args = { ...dates, source, filters };
  const compareArgs = comparing
    ? { compare: range.compare, prev_start_date: range.prev.start, prev_end_date: range.prev.end }
    : {};
  const id = JSON.stringify([site, binding.data?.updated, view, detail, args, rev, compareArgs, funnel]);
  const data = useAsync(
    id,
    async () => {
      if (view !== 'archive')
        return read(
          view,
          view === 'realtime'
            ? {}
            : { ...args, ...compareArgs, ...(view === 'funnel' ? { funnel_type: funnel } : {}) },
        );
      if (!history) return read(view, dates);
      const result = await read(view, { ...dates, detail });
      while (result.limited) {
        const page = await read(view, { ...dates, detail, offset: result.rows.length });
        if (!page.rows.length || page.count !== result.count) throw Error('归档已更新，请刷新');
        result.rows.push(...page.rows);
        result.limited = page.limited;
      }
      return result;
    },
    enabled,
  );
  const totals = useAsync(
    id + 'totals',
    () => read('totals', { ...args, ...compareArgs }),
    enabled && view === 'overview',
  );
  const hourly = data.data?.granularity === 'hour';
  const series = (values: Obj[] = [], start: string, end: string) =>
    hourly ? values.map((r) => ({ ...r, date: r.date + ' ' + r.name })) : gaCalendar(values, start, end);
  const days = trend ? series(data.data?.rows, start, end) : [];
  const paths = ['landing', 'seo', 'aiPages'].includes(view);
  function clear() {
    Q('');
    H('all');
    L('all');
    A('all');
    setMinimum('all');
    setGroup('core');
  }
  function go(v: string) {
    V(v);
    clear();
  }
  function drill(v: string, name: string) {
    if (dim[v]) {
      setFilters({ ...filters, [dim[v]]: name });
      go('landing');
    } else if (name.startsWith('/')) w.detail('page360', name);
  }
  function reset() {
    clear();
    S('auto');
    setFilters({});
    range.pick(28);
    range.setCmp('previous');
  }
  async function action(action: string) {
    B(true);
    M('');
    try {
      if (action === 'check') {
        C([]);
        const result: string[] = [];
        for (const [key, label] of Object.entries(detailOptions)) {
          if (key === 'overview') continue;
          const r = await read('archive', { ...dates, detail: key, summary: true });
          result.push(
            label +
              '　' +
              r.covered +
              ' 天 · ' +
              r.count +
              ' 条 · 空结果 ' +
              r.empty +
              ' 天 · 缺失 ' +
              r.missing.length +
              ' 天',
          );
          C([...result]);
        }
      } else if (action === 'collect') {
        setProgress(0);
        C([]);
        let d = clock.data.first,
          n = 0;
        while (d <= day(-1, range.today)) {
          const until = day(365, d) < day(-1, range.today) ? day(365, d) : day(-1, range.today);
          const x = await request('ga4', {
            site_url: site,
            action,
            confirmed: true,
            start_date: d,
            end_date: until,
          });
          n += x.count;
          d = day(1, until);
        }
        setGroup('core');
        Q('');
        let failures = 0,
          done = 0;
        const jobs: { detail: string; start_date: string; end_date: string }[] = [];
        for (const key of Object.keys(detailOptions).filter((k) => !['realtime', 'overview'].includes(k))) {
          for (let start = clock.data.first; start <= day(-1, range.today); ) {
            const monthEnd = day(-1, day(32, start.slice(0, 7) + '-01').slice(0, 7) + '-01');
            const end = [
              day(-1, range.today),
              monthEnd,
              key === 'funnel' ? day(6, start) : monthEnd,
            ].sort()[0];
            jobs.push({ detail: key, start_date: start, end_date: end });
            start = day(1, end);
          }
        }
        async function worker(queue: typeof jobs) {
          for (;;) {
            const j = queue.shift();
            if (!j) return;
            try {
              const r = await request('ga4', {
                site_url: site,
                action: 'backfillDetail',
                confirmed: true,
                ...j,
              });
              if (r.kept) failures++;
            } catch {
              failures++;
            }
            done++;
            setProgress(done / total);
            M('明细补采 ' + done + ' / ' + total + ' · 待复查 ' + failures);
          }
        }
        const total = jobs.length;
        // Keep all chunks for a single dimension in order to avoid concurrent monthly writes.
        await Promise.all(
          [0, 1].map((n) =>
            worker(jobs.filter((j) => Object.keys(detailOptions).indexOf(j.detail) % 2 === n)),
          ),
        );
        D('overview');
        M(
          '汇总 ' +
            n +
            ' 天 · 明细批次 ' +
            done +
            ' · 待复查 ' +
            failures +
            (failures ? '，可再次补采缺失日期' : ''),
        );
        R((x) => x + 1);
      } else {
        if (action === 'disconnect' && !confirm('断开 GA4 连接并停止采集？')) return;
        const token = action === 'connect' ? await file.current?.files?.[0]?.text() : undefined;
        await request('connect', {
          site,
          action,
          confirmed: true,
          provider: 'ga4',
          property,
          token,
          updated: binding.data.updated,
        });
        binding.retry();
        P('');
        V('overview');
      }
    } catch (e) {
      M((e as Error).message);
    } finally {
      B(false);
    }
  }
  if (binding.loading) return <div role="status">正在读取…</div>;
  if (binding.error) return <Problem message={binding.error} retry={binding.retry} />;
  if (clock.error) return <Problem message={clock.error} retry={clock.retry} />;
  if (connected && !enabled) return <div role="status">{t('正在读取…')}</div>;
  if (!connected)
    return (
      <div className="panel p20 stack">
        <strong>Google Analytics 4</strong>
        <div className="fine">
          选择当前站点的 GA4 属性及 analytics.readonly 授权文件。连接后每天自动归档。
        </div>
        <div className="row wrap">
          <input
            className="textctl"
            placeholder="GA4 属性 ID"
            value={property}
            onChange={(e) => P(e.target.value)}
          />
          <input aria-label="GA4 只读授权" ref={file} type="file" accept=".json" />
          <Btn disabled={busy || !property} onClick={() => action('connect')}>
            连接 GA4
          </Btn>
        </div>
        {msg}
      </div>
    );
  const all: Obj[] = trend ? days.filter((d) => !d.missing) : data.data?.rows || [];
  const actionable = ['高流量无联系', '高曝光低CTR', '高跳出需优化', '仅GSC无GA4', '仅GA4无GSC'];
  const subset = all.filter(
    (r) =>
      (family === 'all' || r.page_type === family) &&
      (locale === 'all' || r.locale === locale) &&
      (minimum === 'all' || (minimum === 'imp' ? r.impressions >= 100 : r.sessions >= Number(minimum))) &&
      [r.name, r.date, r.opportunity, t(eventLabels[r.name] || '')]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const rows = subset.filter((r) => tag === 'all' || r.opportunity === tag);
  const sum = aggregateRows(rows);
  const locales = [...new Set(all.map((r) => r.locale).filter(Boolean))].sort();
  const badge = (d: Obj) =>
    d?.data_source === 'archive'
      ? t('本地归档') + ' · ' + d.covered + '/' + (d.days || rangeDays) + ' ' + t('天')
      : t('GA4 实时 API');
  const rangeDays = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const keys =
    mode === 'events'
      ? ['eventCount', 'totalUsers', 'keyEvents']
      : mode === 'funnel'
        ? ['activeUsers', 'funnelStepCompletionRate', 'funnelStepAbandonments']
        : mode === 'realtime'
          ? ['activeUsers', 'screenPageViews']
          : [
              ...(view === 'seo' ? ['clicks', 'impressions', 'ctr', 'position', 'opportunity'] : []),
              ...Object.keys(names).slice(0, 18),
            ];
  const grouped = keys.length > 3;
  const groups: Record<string, string[]> = {
    core:
      view === 'seo'
        ? ['clicks', 'impressions', 'ctr', 'position', 'sessions', 'keyEvents', 'opportunity']
        : ['sessions', 'activeUsers', 'newUsers', 'screenPageViews', 'bounceRate', 'keyEvents'],
    engagement: ['sessions', 'engagementRate', 'totalUsers', 'engagedSessions', 'bounceRate', 'avgSeconds'],
    conversion: [
      'keyEvents',
      'sessionKeyEventRate',
      'whatsapp_click',
      'generate_lead',
      'form_start',
      'form_submit',
      'email_click',
      'email_copy',
    ],
    all: keys,
  };
  const visible = grouped ? groups[group] : keys;
  return (
    <div className="stack ga-report">
      <div className="panel p16 stack">
        <div className="ga-bar">
          <div className="row wrap">{navigation(view, views, go)}</div>
          <div className="row wrap">
            {!['archive', 'realtime', 'funnel'].includes(view) && (
              <Select
                aria-label={t('数据源')}
                options={{ auto: '自动', archive: '优先归档', live: '实时直连' }}
                value={source}
                onChange={S}
              />
            )}
            <Btn onClick={() => R((x) => x + 1)}>{t('刷新')}</Btn>
            <Btn aria-expanded={manage} onClick={() => setManage(!manage)}>
              {t('数据管理与归档')}
            </Btn>
          </div>
        </div>
        {view !== 'realtime' && <Dates range={range} reset={reset} />}
        {view !== 'archive' && view !== 'realtime' && (paths || Object.keys(filters).length > 0) && (
          <Chips filters={filters} set={setFilters} paths={paths} />
        )}
        <div className="row wrap fine">
          <span>{clock.data.zone}</span>
          {data.data && <span className="ga-chip">{badge(data.data)}</span>}
          {data.data?.previous && data.data.previous.data_source !== data.data.data_source && (
            <span>
              {t('对比期')} · {badge(data.data.previous)}
            </span>
          )}
          {data.data?.includes_today && <span>{t('含今日未完结数据')}</span>}
          {(data.data?.archive_aggregation || data.data?.previous?.archive_aggregation) && (
            <span>{t('跨日归档不累计用户数，关键事件率按事件数除以会话数估算。')}</span>
          )}
          {view === 'overview' && <span>{t('区间去重用户由 GA4 直连提供')}</span>}
          {view === 'seo' && end > day(-2) && (
            <>
              <span>{t('GSC 建议截至前天')}</span>
              <Btn onClick={() => range.setRange(day(1 - rangeDays, day(-2)), day(-2))}>{t('对齐 GSC')}</Btn>
            </>
          )}
          {view === 'realtime' && <Btn onClick={() => w.nav({ tab: 'visitors' })}>{t('查看访客明细')}</Btn>}
        </div>
        {view === 'funnel' && <AnalyticsFunnel rows={data.data?.rows || []} type={funnel} choose={F} />}
        {['funnel', 'realtime'].includes(mode) && (
          <div className="fine">
            整个属性 · {mode === 'realtime' ? '最近 30 分钟' : '按顺序完成步骤的用户'}
          </div>
        )}
        {manage && (
          <div className="row wrap fine ga-tools">
            {link.display} · {data.data?.zone} {!['funnel', 'realtime'].includes(mode) && '按站点主机名筛选'}
            <Select
              value={view === 'archive' ? detail : 'none'}
              aria-label={t('归档维度')}
              options={{ none: '浏览原始归档', ...detailOptions }}
              onChange={(v) => {
                if (v !== 'none') {
                  D(v);
                  go('archive');
                } else go('overview');
              }}
            />
            {busy && <progress max={1} value={progress} />}
            {
              <Btn disabled={busy} onClick={() => action('check')}>
                核对明细覆盖
              </Btn>
            }
            <Btn disabled={busy || !clock.data.first} onClick={() => action('collect')}>
              {busy ? '采集中…' : '补采全部历史'}
            </Btn>
            <Btn disabled={busy} onClick={() => action('disconnect')}>
              断开 GA4
            </Btn>
          </div>
        )}
        {msg && <div role="status">{msg}</div>}
        {coverage.length > 0 && (
          <div className="fine">
            {coverage.map((x) => (
              <div key={x}>{x}</div>
            ))}
          </div>
        )}
      </div>
      <div className="panel p20 stack ga-summary">
        {data.loading ? (
          <div role="status">正在读取…</div>
        ) : data.error ? (
          <Problem message={data.error} retry={data.retry} />
        ) : (
          <>
            {view === 'overview' &&
              (totals.error ? (
                <Problem message={totals.error} retry={totals.retry} />
              ) : (
                <AnalyticsTiles
                  days={days}
                  totals={totals.data?.rows?.[0]}
                  prior={totals.data?.previous?.rows?.[0]}
                  metric={metric}
                  choose={T}
                  names={names}
                  compare={comparing}
                />
              ))}

            {trend && (
              <>
                <div className="ga-bar">
                  <AnalyticsLegend metric={metric} compare={comparing} />
                  <select
                    className="textctl"
                    aria-label="趋势指标"
                    value={metric}
                    onChange={(e) => T(e.target.value)}
                  >
                    {Object.entries(
                      keys.reduce<Record<string, string[]>>((out, k) => {
                        const g = [
                          'sessions',
                          'totalUsers',
                          'newUsers',
                          'activeUsers',
                          'screenPageViews',
                        ].includes(k)
                          ? '流量'
                          : ['engagedSessions', 'bounceRate', 'avgSeconds'].includes(k)
                            ? '互动'
                            : ['clicks', 'impressions', 'position', 'ctr', 'opportunity'].includes(k)
                              ? '搜索表现'
                              : '转化与事件';
                        (out[g] ??= []).push(k);
                        return out;
                      }, {}),
                    ).map(([g, items]) => (
                      <optgroup key={g} label={g}>
                        {items.map((k) => (
                          <option key={k} value={k}>
                            {names[k] || k}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {view === 'archive' && (
                    <span>
                      {all.length} 天 · {all[0]?.date} — {all.at(-1)?.date}
                    </span>
                  )}
                </div>

                <AnalyticsTrend
                  days={days}
                  prior={comparing ? series(data.data?.previous?.rows, range.prev.start, range.prev.end) : []}
                  priorStart={range.prev.start}
                  notes={data.data?.markers || []}
                  compare={comparing}
                  metric={metric}
                  fmt={fmt}
                />
              </>
            )}
            {history && (
              <div className="fine">
                已归档 {data.data.covered} 天 · {data.data.count} 条 · 无记录 {data.data.empty} 天 · 缺失{' '}
                {data.data.missing.length} 天{' '}
                {data.data.missing.length > 0 && (
                  <details>
                    <summary>查看缺失日期</summary>
                    {data.data.missing.join(' · ')}
                  </details>
                )}
                {detail === 'realtime'
                  ? '每天采集时最近 30 分钟，时间为 UTC。'
                  : detail === 'funnel'
                    ? '每天独立计算封闭漏斗。'
                    : '逐日数据，跨天用户及会话请查看区间报表。'}
              </div>
            )}
            {view === 'seo' && (
              <div className="fine">
                GSC 网页搜索与 GA4 google / organic
                按落地页路径关联，忽略查询参数。两侧日期时区和归因不同，缺失值显示为 —。
              </div>
            )}
            {view.startsWith('ai') && (
              <div className="fine">仅统计可识别的 AI 来源域名，无法识别的直接访问未计入。</div>
            )}
            <div className="fine">
              联系事件不代表有效询盘。{data.data?.limited ? '存在抽样、阈值或行数限制。' : ''}
            </div>
          </>
        )}
      </div>
      {view === 'overview' && <Highlights args={args} go={drill} codes={countryCodes} revision={rev} />}
      {!data.loading && !data.error && (
        <div className="panel ga-details">
          <div className="ga-bar">
            <div className="row wrap">
              {grouped ? (
                <Seg
                  small
                  aria="指标分组"
                  options={[
                    ['core', '核心指标'],
                    ['engagement', '互动'],
                    ['conversion', '转化'],
                    ['all', '全部指标'],
                  ]}
                  value={group}
                  onChange={setGroup}
                />
              ) : (
                <strong>{history ? detailOptions[detail] : views[view]}</strong>
              )}
              <span className="fine">{num(rows.length)} 项</span>
            </div>
            <div className="row wrap">
              <input
                className="textctl"
                aria-label="搜索明细"
                placeholder={trend ? '搜索日期' : view === 'seo' ? '搜索路径或建议' : '搜索名称或日期'}
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              <Export rows={rows} name={'GA4-' + mode} />
            </div>
          </div>
          <div className="ga-slice">
            {paths && (
              <>
                <Seg
                  small
                  value={family}
                  onChange={H}
                  options={[
                    ['all', '全部'],
                    ['product', '产品页'],
                    ['blog', '博客'],
                    ['collection', '系列页'],
                    ['page', '独立页'],
                    ['home', '首页'],
                    ['other', '其他'],
                  ]}
                />
                <Select
                  aria-label={t('语种目录')}
                  value={locale}
                  onChange={L}
                  options={{
                    all: '语种目录',
                    ...Object.fromEntries(locales.map((k) => [k, k === 'en' ? t('默认 (en)') : k])),
                  }}
                />
              </>
            )}
            {!trend && !history && !['realtime', 'funnel', 'events'].includes(view) && (
              <Select
                aria-label={t('最小流量')}
                options={{
                  all: '全部流量',
                  5: '会话 ≥ 5',
                  20: '会话 ≥ 20',
                  ...(view === 'seo' ? { imp: '展示 ≥ 100' } : {}),
                }}
                value={minimum}
                onChange={setMinimum}
              />
            )}
            {view === 'seo' && (
              <Seg
                small
                value={tag}
                onChange={A}
                options={['all', ...actionable].map((k) => [
                  k,
                  t(k === 'all' ? '全部' : k) +
                    ' ' +
                    subset.filter((r) => k === 'all' || r.opportunity === k).length,
                ])}
              />
            )}
            {view === 'seo' && Object.keys(filters).length > 0 && (
              <span>{t('筛选仅作用于 GA4，GSC 显示对应路径全部搜索数据。')}</span>
            )}
            {rows.length > 0 && !history && !['funnel', 'realtime'].includes(view) && (
              <div className="fine">
                {t('筛选合计')}　
                {(view === 'events'
                  ? ['eventCount', 'keyEvents']
                  : ['sessions', 'screenPageViews', 'keyEvents', 'bounceRate', 'avgSeconds']
                )
                  .map((k) => t(names[k]) + ' ' + fmt(k, sum[k]))
                  .join(' · ')}
              </div>
            )}
          </div>
          <Table
            key={[view, detail, group, hourly].join('-')}
            sticky
            classname="ga-grid"
            rows={rows}
            cols={[
              ...(history
                ? [
                    { key: 'date', label: '日期' },
                    ...(detail === 'realtime' ? [{ key: 'captured', label: '采集时间 UTC' }] : []),
                  ]
                : []),
              {
                key: 'name',
                align: 'left',
                label:
                  view === 'seo' ? '落地页' : trend ? '日期' : history ? detailOptions[detail] : views[view],
                render: (r) =>
                  trend ? (
                    r.date
                  ) : (
                    <div className="ga-cell">
                      {!history && (dim[mode] || (paths && r.name.startsWith('/'))) ? (
                        <button className="ga-path" title={r.name} onClick={() => drill(mode, r.name)}>
                          {mode === 'countries' && <CountryFlag value={countryCodes.get(r.name)} />}
                          {r.name}
                        </button>
                      ) : (
                        <span className="ga-path" title={r.name}>
                          {['events', 'funnel'].includes(mode)
                            ? t(eventLabels[r.name.replace(/^\d+[. ]+/, '')] || r.name)
                            : r.name}
                        </span>
                      )}
                      {r.share_pct != null && (
                        <div className="row fine">
                          <div className="ga-meter">
                            <i style={{ width: r.share_pct + '%' }} />
                          </div>
                          {r.share_pct.toFixed(1)}%
                        </div>
                      )}
                    </div>
                  ),
              },
              ...visible.map((key) => ({
                key,
                label: t(names[key]),
                render: (r: Obj) =>
                  key === 'opportunity' ? (
                    r[key] ? (
                      <span className="ga-tag">{t(r[key])}</span>
                    ) : (
                      '—'
                    )
                  ) : (
                    <>
                      {fmt(key, r[key])}
                      {comparing && r[key + '_delta_pct'] != null && (
                        <small
                          className={'ga-delta ' + (r[key + '_delta_pct'] >= 0 ? 'positive' : 'negative')}
                          title={t('对比期') + ' ' + num(r['prev_' + key])}
                        >
                          {r[key + '_delta_pct'] > 0 ? '+' : ''}
                          {r[key + '_delta_pct'].toFixed(1)}%
                        </small>
                      )}
                    </>
                  ),
              })),
            ]}
            defaultSort={history ? 'date' : trend ? 'name' : mode === 'funnel' ? '' : visible[0]}
          />
        </div>
      )}
    </div>
  );
}
