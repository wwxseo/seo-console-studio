'use client';
import { bySourceHost, sourceHost, exclusion } from '@/lib/seo/yandex';
import { useText } from './i18n';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { aggregatePair, collectBing } from './bing-analysis';
import { Flow } from './search-panels';
import { PlatformTiles } from './platform-tiles';
import { BingSync } from './bing-sync';
import { BingInsights } from './bing-insights';
import { withWebRanking } from './bing-signals';
import { BingTools, IndexNowPanel, VerticalReport } from './bing-tools';
import { BingCrawl } from './bing-crawl';
import {
  Globe,
  ShoppingBag,
  Cloud,
  Settings,
  ExternalLink,
  AlertTriangle,
  Check,
  Ellipsis,
  ChevronRight,
} from 'lucide-react';
import {
  request,
  useWork,
  keyOf,
  grantId,
  useRead,
  usePref,
  useAsync,
  day,
  countDays,
  dateZH,
  num,
  compact,
  pct,
  fixed,
  change,
  aggregate,
  byDay,
  rawArgs,
  loadData,
  pair,
  path,
  domain,
  previous,
  type Obj,
} from './data';
import {
  Select,
  Seg,
  Table,
  Wait,
  Empty,
  Problem,
  Input,
  Arrow,
  Export,
  Dot,
  Btn,
  Bar,
  Ext,
  TotalStrip,
  labels,
  colors,
} from './ui';
import { FilterBar } from './filters';
import { KPIs, Chart, metrics } from './chart';
import { useMetrics, DimensionPanel, Lazy } from './dashboard';
export { PlatformPanel as ConnectPanel } from './connections';

export function Bing() {
  const tx = useText();
  const w = useWork(),
    [source, choose] = useState(''),
    [channel, setChannel] = useState('all'),
    m = useMetrics();
  const shared = {
    site_url: w.site,
    ...(source ? { bing_site: source } : {}),
    days: Math.min(w.days, 732),
    limit: 100,
    include_daily: true,
  };
  const data = useRead('get_bing_search', { ...shared, end_date: w.end || day(-1) },channel!=='indexnow');
  const host=source||data.data?.bing_site;
  const syncArgs={site_url:w.site,bing_site:host,kind:'read'};
  const sync=useAsync(keyOf('bing-channels',syncArgs),()=>request('bing-sources',syncArgs),!!host&&!grantId()&&!['indexnow','crawl'].includes(channel));
  const channels=sync.data?.snapshot?.channels;
  const d = withWebRanking(data.data,channels?.web),
    compare = w.compare !== 'off';
  const range = d?.period ? previous(w, d.period.end) : null;
  const priorRead = useRead(
    'get_bing_search',
    {
      ...shared,
      ...(range ? { end_date: range.end_date, days: countDays(range.start_date, range.end_date) } : {}),
    },
    !!range && compare && channel==='all',
  );
  const prev={...priorRead,data:withWebRanking(priorRead.data,channels?.web)};
  const scope={site_url:w.site,bing_site:host,start:d?.period?.start,end:d?.period?.end};
  const fullKey = keyOf('bing-summary', {
    site: w.site,
    source,
    days: w.days,
    current: d?.period,
    prior: prev.data?.period,
    compare,
    revision: w.revision,
  });
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [fullKey],
  );
  const complete = useAsync(
    fullKey,
    async () => {
      const round = ++generation.current;
      return collectBing(
        d,
        compare ? prev.data : null,
        (date) => loadData('get_bing_search', { ...shared, days: 1, end_date: date }),
        () => round !== generation.current,
      );
    },
    !!d && channel==='all' && !d.position_source && d.source !== 'history' && (!compare || !!prev.data) && !grantId(),
  );
  const bundle = complete.data;
  const custom = w.compare === 'custom' || w.compare === 'year';
  const fallback = (key: 'queries' | 'pages') =>
    custom && d
      ? aggregatePair(d, prev.data || null, key)
      : { rows: d?.[key] || [], lost: d?.['lost_' + key] || [], total: d?.['total_lost_' + key] };
  const notes = useRead('get_notes', { site_url: w.site, limit: 500 });
  const performance = (v: Obj) => ({
    ...v.summary,
    ctr: v.summary.impressions ? (100 * v.summary.clicks) / v.summary.impressions : v.summary.ctr,
    position: v.summary.position ?? aggregate(v.daily || []).position,
  });
  const incomplete = d?.traffic_days!=null && (d.traffic_days<w.days || (compare && prev.data?.traffic_days<prev.data?.period?.days));
  const latest=d?.daily?.filter((r:Obj)=>r.impressions!=null).at(-1)?.date;
  const comparableRank = !prev.data || !d?.position_source || d.position_source===prev.data.position_source;
  const sampled = d?.position_source!=='web' && (['pages','queries'].includes(d?.position_source)||d?.daily?.some((r:Obj)=>r.position_impressions>0)&&d?.position_source!=='traffic');
  const summary = d
    ? pair(
        performance(d),
        prev.data
          ? {...performance(prev.data),...(!comparableRank?{position:null}:{})}
          : custom || d.position_source==='web'
            ? {}
            : {
                clicks: d.summary.prev_clicks,
                impressions: d.summary.prev_impressions,
                position: d.summary.prev_position,
                ctr: d.summary.prev_impressions
                  ? (100 * d.summary.prev_clicks) / d.summary.prev_impressions
                  : d.summary.prev_ctr,
              },
      )
    : {};
  const priorDates = new Map<string, Obj>((prev.data?.daily || []).map((r: Obj) => [r.date, r]));
  const calendar = reportDays(d);
  const rows:Obj[] = calendar.map((r: Obj) => {
    const priorDate = prev.data?.period?.start
      ? day(countDays(d!.period.start, r.date) - 1, prev.data.period.start)
      : '';
    const old = priorDates.get(priorDate);
    const before = old && !comparableRank?{...old,position:null}:old;
    return { ...pair(r, before), prev_date: before?.date };
  });
  const header=<BingTools channel={channel} setChannel={setChannel} rows={rows} end={d?.period?.end}>
    {channel!=='indexnow' && d?.bing_sites?.length>1&&
      <Select value={source||d?.bing_site} options={d.bing_sites} onChange={choose}/>}
  </BingTools>;
  const bar=host&&!grantId()&&!['crawl','indexnow'].includes(channel)?<BingSync key={w.site+host} host={host} state={sync} choose={setChannel} channel={channel}/>:null;
  if(channel!=='all')return <>{header}{bar}{channel==='crawl'?<BingCrawl source={source}/>:channel==='indexnow'?
    <IndexNowPanel key={w.site}/>:<VerticalReport key={[w.site,source||d?.bing_site,channel].join('|')} channel={channel} host={host||w.site} synced={channels?.[channel]}/>}</>;
  return (
    <>
      {header}
      {bar}
      {data.error ? (
        <ConnectionError label="Bing Webmaster Tools" message={data.error} retry={data.retry} />
      ) : (
        <Wait state={data} table>
          <div className="stack loose bing-report">
            {d?.source === 'history' && (
              <div className="fine">
                {tx('本站历史')} · {d.period.start} – {d.period.end}
                {d.daily_only && ' · ' + tx('仅有日趋势，未采集同一时段的查询词和页面明细。')}
                {d.truncated && ' · ' + tx('部分明细未载入')}
              </div>
            )}
            <div className="stack platform-search">
              <KPIs positionLabel={d?.position_source==='web'?tx('Web 排名'):sampled?tx('样本排名'):undefined} trendRows={rows} data={summary} active={m.active} toggle={m.toggle} compare={compare && !incomplete} />
              <div className="fine bing-scope">
                <span>{d?.period?.start} – {d?.period?.end} · {rows.filter(r=>r.impressions!=null).length} / {w.days} {tx('天')}{latest&&latest!==d?.period?.end&&' · '+tx('数据截至')+' '+latest}</span>
                {incomplete&&<span>{tx('仅汇总有记录的日期，已隐藏不完整周期的变化。')}</span>}
                {d?.position_source==='web'&&<span>{tx('Web 和聊天')} · {d.position_days} {tx('个报告日')} · {tx('排名按该来源的展示加权，其他指标为全部来源')}{!comparableRank&&' · '+tx('两期来源不同，排名不比较')}</span>}
                {sampled?<span>{tx(d?.position_source==='queries'?'查询词样本':'页面样本')} · {d?.position_days??rows.filter(r=>r.position!=null).length} {tx('个报告日')} · {tx('按样本展示加权，非全站排名')}{!comparableRank&&' · '+tx('两期来源不同，排名不比较')}</span>:
                  d?.summary?.position==null&&<span>{tx('所选区间没有有效排名记录')}</span>}
              </div>
              <section className="panel gsc-plot">
                <h3>{tx('必应搜索表现')}</h3>
                <Chart
                  rows={rows}
                  dither
                  markers
                  keys={m.active}
                  compare={compare}
                  notes={notes.data?.notes}
                  bing
                  onPoint={(r, notes) => w.detail(notes.length ? 'notesAt' : 'note', { date: r.date, notes })}
                />
              </section>
              {prev.error &&
                (d?.source === 'history' ? (
                  <div className="fine">{tx('未保存上期日趋势。请在数据中心补采对比时段。')}</div>
                ) : (
                  <Problem message={prev.error} retry={prev.retry} />
                ))}
            </div>
            {complete.error && <Problem message={complete.error} retry={complete.retry} />}
            {(bundle?.partial || bundle?.pagesPartial) && (
              <div className="fine">{tx('部分日期的排名明细不完整，仅显示接口返回的记录。')}</div>
            )}
            {!grantId()&&host&&d?.period&&<BingInsights key={JSON.stringify(scope)} scope={scope} prior={compare&&range?{start:range.start_date,end:range.end_date}:undefined}/>}
            <div className="grid2 report-pair">
              <DimensionPanel
                initial={bundle?.queries || fallback('queries').rows}
                bing bingScope={!grantId()&&host?scope:undefined}
                dimension="query"
                preparing={complete.loading}
              />
              <DimensionPanel
                initial={bundle?.pages || fallback('pages').rows}
                bing bingScope={!grantId()&&host?scope:undefined}
                dimension="page"
                preparing={complete.loading}
              />
            </div>
            {compare &&
              d?.source !== 'history' &&
              !grantId() &&
              !prev.error &&
              !complete.error &&
              !d?.position_source && !bundle?.partial && (
                <div className="grid2 report-pair movement-pair">
                  {[true, false].map((gain) => (
                    <div className="panel movement" key={String(gain)}>
                      <Wait state={complete}>
                        {bundle?.movements && (
                          <Flow
                            bing
                            data={gain ? bundle.movements.gains : bundle.movements.losses}
                            gain={gain}
                            days={w.days}
                            limited={false}
                          />
                        )}
                      </Wait>
                    </div>
                  ))}
                </div>
              )}
            <details className="panel bing-previous-only">
              <summary>{tx('上期出现、本期未出现的查询词和页面')}</summary>
              <div className="grid2 report-pair">
                {(['queries', 'pages'] as const).map((k, i) => (
                  <section key={k}>
                    <div className="headrow">
                      <h3>{i ? tx('丢失页面') : tx('丢失查询词')}</h3>
                      <small>
                        {tx('共 ')}
                        {num(
                          (i ? bundle?.pagesPartial : bundle?.partial) === false
                            ? bundle?.['lost_' + k]?.length
                            : fallback(k).total,
                        )}
                        {tx(' 条')}
                      </small>
                      <span className="right" />
                      <Export
                        rows={bundle?.['lost_' + k] || fallback(k).lost || []}
                        name={'Bing-lost-' + k}
                        small
                      />
                    </div>
                    <Table
                      classname="minitable"
                      rows={bundle?.['lost_' + k] || fallback(k).lost}
                      cols={[{ key: i ? 'page' : 'query', w: '50%' }, 'prev_position', 'prev_clicks']}
                      click={(r) => w.detail('row', r)}
                    />
                  </section>
                ))}
              </div>
            </details>
            <Lazy>
              <BingCrawl source={source} />
            </Lazy>
          </div>
        </Wait>
      )}
      {!grantId() && (
        <div style={{ marginTop: 20 }}>
          <DetailHistory
            bing
            key={JSON.stringify([w.site, source, w.start, w.end, w.days, w.compare, w.prevStart, w.prevEnd])}
            site={{ site_url: w.site, bing_site: source || undefined }}
            start={w.days>480?day(-479,w.end||d?.period?.end||day(-1)):w.start||d?.period?.start||day(1-w.days,w.end||day(-1))}
            end={w.end || d?.period?.end || day(-2)}
            prior={compare && w.days<=480 && range && countDays(range.start_date,range.end_date)<=480 ? { start: range.start_date, end: range.end_date } : undefined}
          />
        </div>
      )}
    </>
  );
}
function ConnectionError({ label, message, retry }: { label: string; message: string; retry: () => void }) {
  const tx = useText();
  const w = useWork();
  return (
    <Empty icon={<Globe size={34} />} title={tx(label)} text={tx(message)}>
      <div className="row">
        <Btn onClick={retry}>{tx('重试')}</Btn>
        {!w.user.reader && (
          <Btn primary onClick={() => w.nav({ tab: 'settings_general' })}>
            {tx('管理连接')}
          </Btn>
        )}
      </div>
    </Empty>
  );
}
const severity: Obj = {
  FATAL: '致命',
  CRITICAL: '严重',
  POSSIBLE_PROBLEM: '潜在问题',
  RECOMMENDATION: '建议',
};
const diagnostics: Obj = {
  BIG_FAVICON_ABSENT: '缺少 SVG 或 120×120 Favicon',
  NOT_IN_SPRAV: '未登记到 Yandex Business',
  NO_REGIONS: '未设置站点地区',
  ROBOTS_TXT_ERROR: 'robots.txt 错误',
  SITEMAP_ERROR: 'Sitemap 错误',
  SSL_CERTIFICATE_ERROR: 'SSL 证书错误',
  NO_FAVICON: '缺少网站图标',
  NO_SITEMAP: '缺少 Sitemap',
};

// Plot against the requested days even when the provider returns a sparse history.
function reportDays(report?: Obj | null): Obj[] {
  const rows = report?.daily || [];
  const period = report?.period;
  if (!rows.length || !period?.start || !period.end) return rows;
  const length=countDays(period.start,period.end);
  if (length>490) {
    if(length>732)return rows;
    const byDate=new Map(rows.map((r:Obj)=>[r.date,r]));
    return Array.from({length},(_,i)=>{const date=day(i,period.start);return byDate.get(date)||{date,missing:true,clicks:null,impressions:null,ctr:null,position:null}});
  }
  return byDay(rows, period.start, period.end);
}

const yandexSeries: Record<string, [string, string]> = {
  IN_SEARCH: ['在搜页数', '#2563eb'],
  LINKS_TOTAL_COUNT: ['外链总数', '#2563eb'],
  APPEARED_IN_SEARCH: ['新收录', '#16a34a'],
  REMOVED_FROM_SEARCH: ['被移除', '#ef4444'],
  HTTP_2XX: ['2xx 正常', '#16a34a'],
  HTTP_3XX: ['3xx 重定向', '#2563eb'],
  HTTP_4XX: ['4xx 客户端错误', '#f59e0b'],
  HTTP_5XX: ['5xx 服务器错误', '#ef4444'],
  OTHER: ['其他', '#9ca3af'],
};
function YandexPlot({ rows, keys, links = false }: { rows: Obj[]; keys: string[]; links?: boolean }) {
  const tx = useText(),
    [hidden, setHidden] = useState<string[]>([]);
  const custom = Object.fromEntries(
    keys.map((k) => [k, { title: tx(yandexSeries[k][0]), color: yandexSeries[k][1] }]),
  );
  const available = keys.filter((k) => rows.some((r) => r[k] != null));
  const shown = available.filter((k) => !hidden.includes(k));
  const active = shown.length ? shown : available;
  const legend = (k: string) => (
    <>
      <i style={{ background: custom[k].color }} />
      {custom[k].title}
    </>
  );
  return (
    <div className={'yandex-plot' + (links ? ' link-history' : '')}>
      {links && <div className="ya-legend">{legend(keys[0])}</div>}
      {available.length ? (
        <Chart
          rows={rows}
          keys={active}
          custom={custom}
          seriesLayout={links ? 'links' : 'events'}
          height={224}
          shared
          compare={false}
          dither
        />
      ) : (
        <div className="busy" style={{ height: 224 }}>
          {tx('当前时段没有趋势数据')}
        </div>
      )}
      {keys.length > 1 && (
        <div className="ya-legend wrap centered">
          {keys.map((k) => (
            <button
              key={k}
              aria-pressed={active.includes(k)}
              aria-disabled={!available.includes(k)}
              onClick={() => {
                if (!available.includes(k)) return;
                if (!active.includes(k)) setHidden(hidden.filter((h) => h !== k));
                else if (active.length > 1)
                  setHidden(available.filter((h) => !active.includes(h) || h === k));
              }}
            >
              {legend(k)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function YandexPerformance({ site }: { site: Obj }) {
  const w = useWork(),
    tx = useText(),
    m = useMetrics();
  const end = w.end || day(-3),
    start = w.start || day(1 - Math.min(w.days, 480), end);
  const compare = w.compare !== 'off',
    range = previous(w, end);
  const current = useRead('@yandex-report', { ...site, kind: 'search', start, end });
  const prior = useRead(
    '@yandex-report',
    { ...site, kind: 'search', start: range.start_date, end: range.end_date },
    compare,
  );
  const a = current.data,
    b = compare ? prior.data : null;
  const rows = (a?.daily || []).map((r: Obj, i: number) => {
    const p = b?.daily[i];
    return { ...pair(r, p), prev_date: p?.date };
  });
  const complete = a && b && a.observed === a.days && b.observed === b.days;
  const period = (d: Obj) => d.start + ' – ' + d.end + ' (' + d.observed + '/' + d.days + ')';
  return (
    <div className="stack platform-search">
      <div className="between wrap gap8">
        <h3>{tx('Yandex 搜索表现')}</h3>
        <Export small rows={rows} name="Yandex-search" />
      </div>
      <Wait state={current} table>
        {a?.observed ? (
          <>
            <KPIs
              trendRows={rows}
              data={pair(a.summary, b?.summary)}
              active={m.active}
              toggle={m.toggle}
              compare={!!complete}
            />
            <section className="panel gsc-plot">
              <div className="fine">
                {period(a)} {b && ' · ' + tx('对比') + ' ' + period(b)}
                {(a.observed < a.days || (b && b.observed < b.days)) &&
                  ' · ' + tx('只统计已返回日期，缺失日不计为零，暂停计算涨跌幅。')}
              </div>
              <Chart rows={rows} keys={m.active} compare={!!b?.observed} dither />
            </section>
          </>
        ) : (
          <Empty title={tx('当前时段没有趋势数据')} />
        )}
      </Wait>
      {compare && prior.error && <Problem message={prior.error} retry={prior.retry} />}
      <DetailHistory
        key={JSON.stringify([site, start, end, range, compare])}
        site={site}
        start={start}
        end={end}
        prior={compare ? { start: range.start_date, end: range.end_date } : undefined}
      />
    </div>
  );
}
function DetailHistory({
  site,
  start,
  end,
  prior,
  bing = false,
}: {
  bing?: boolean;
  site: Obj;
  start: string;
  end: string;
  prior?: Obj;
}) {
  const tx = useText(),
    [dimension, setDimension] = useState('QUERY'),
    [mode, setMode] = useState('all'),
    [term, filter] = useState(''),
    [focus, select] = useState(''),
    [busy, setBusy] = useState(false),
    [message, notify] = useState(''),
    [revision, bump] = useState(0);
  const [recent, quick] = useState('period');
  const query = dimension === 'QUERY',
    label = query ? '搜索词' : '页面';
  const args = {
    ...site,
    kind: 'history',
    ...(bing ? {signals:true} : {}),
    dimension,
    ...(recent === 'week' ? { recent: true } : { start, end, prior }),
  };
  const read = (a: Obj) => request(bing ? 'bing-history' : 'yandex-report', a);
  const result = useAsync(JSON.stringify(args) + revision, () => read(args));
  const detail = useAsync(JSON.stringify([args, focus, revision]), () => read({ ...args, focus }), !!focus);
  const d = result.data;
  const rows = (d?.rows || []).filter(
    (r: Obj) =>
      (!d.complete ||
        mode === 'all' ||
        (d.complete &&
          (mode === 'up'
            ? r.gain > 0
            : mode === 'down'
              ? r.gain < 0
              : mode === 'grow'
                ? r.delta > 0
                : mode === 'fall'
                  ? r.delta < 0
                  : r.status === mode))) &&
      (r.text + ' ' + r.related).toLowerCase().includes(term.trim().toLowerCase()),
  );
  const series = (detail.data?.daily || []).map((v: Obj, i: number) => ({
    ...pair(v, detail.data?.previous?.[i]),
    prev_date: detail.data?.previous?.[i]?.date,
  }));
  const [metric, switchMetric] = useState('position');
  async function sync() {
    setBusy(true);
    notify('');
    const messages = [];
    for (const dimension of ['QUERY', 'URL']) {
      try {
        const r = await read({ ...site, kind: 'collectDetails', dimension, confirmed: true });
        messages.push(
          tx(dimension === 'QUERY' ? '搜索词' : '页面') +
            ' ' +
            r.coverage +
            (bing ? ' ' + tx('个报告日') : '/14 ' + tx('天')) +
            ' · ' +
            num(r.count) +
            ' ' +
            tx('条'),
        );
      } catch (e: any) {
        messages.push(tx(dimension === 'QUERY' ? '搜索词' : '页面') + ' · ' + e.message);
      }
    }
    notify(messages.join(' / '));
    bump((v) => v + 1);
    setBusy(false);
  }
  const period = (v: Obj) =>
    bing
      ? v.start +
        ' – ' +
        v.end +
        ' · ' +
        v.observed +
        ' ' +
        tx('个报告日') +
        (v.last ? ' (' + v.first + ' – ' + v.last + ')' : '')
      : v.start +
        ' – ' +
        v.end +
        ' (' +
        v.observed +
        '/' +
        v.days +
        ')' +
        (v.observed && v.observed < v.days ? ' · ' + tx('已归档') + ' ' + v.first + ' – ' + v.last : '');
  const options = [
    ['all', tx('全部')],
    ['up', tx('排名上升')],
    ['down', tx('排名下降')],
    ['new', tx('新增')],
    ['lost', tx('流失')],
    ['grow', tx('点击增长')],
    ['fall', tx('点击下降')],
  ] as [string, string][];
  return (
    <section className="panel p20 stack">
      {bing && (
        <>
          <h3>{tx('Bing 历史明细')}</h3>
          <div className="fine">
            {tx('每日检查 Bing 热门明细，按报告日期保存。通常每周更新，未上榜不代表零流量。')}
          </div>
        </>
      )}
      <div className="between wrap gap8">
        <Seg
          small
          aria={bing ? 'Bing' : 'Yandex'}
          options={[
            ['QUERY', tx('搜索词')],
            ['URL', tx('页面')],
          ]}
          value={dimension}
          onChange={(k) => {
            setDimension(k);
            filter('');
            setMode('all');
            select('');
          }}
        />
        <Seg
          small
          options={[
            ['period', tx('跟随日期')],
            ['week', tx('最近两周对比')],
          ]}
          value={recent}
          onChange={(k) => {
            quick(k);
            setMode('all');
          }}
        />
        <Btn sm aria-busy={busy} disabled={busy} onClick={sync}>
          {tx(busy ? '正在采集…' : bing ? '补采可用报告' : '补采最近 14 天')}
        </Btn>
      </div>
      {message && (
        <div className="fine" role="status">
          {message}
        </div>
      )}
      <Wait state={result} table>
        {d && (
          <>
            <div className="fine">
              {period(d)} {d.prior && ' · ' + tx('对比') + ' ' + period(d.prior)}
            </div>
            {!d.complete && (
              <div className="fine">
                {tx(
                  bing
                    ? '对比关闭或报告周数不匹配，仅显示已归档数据。'
                    : '对比关闭或归档未覆盖完整周期，仅显示已采集数据。',
                )}
              </div>
            )}
            <div className="between wrap gap8">
              {d.complete && <Seg small options={options} value={mode} onChange={setMode} />}
              <Input value={term} onChange={filter} placeholder="搜索明细…" />
              <Export
                small
                rows={rows}
                name={(bing ? 'Bing-' : 'Yandex-') + dimension + '-' + d.start + '-' + d.end}
                columns={{
                  text: tx(label),
                  related: tx(query ? '关联页面' : '关联搜索词'),
                  clicks: tx('点击'),
                  impressions: tx('展示'),
                  ctr: 'CTR (%)',
                  position: tx('排名'),
                  prev_clicks: tx('上期点击'),
                  prev_impressions: tx('上期展示'),
                  prev_ctr: tx('上期点击率'),
                  prev_position: tx('上期排名'),
                  gain: tx('排名提升'),
                  delta: tx('点击变化'),
                  status: tx('状态'),
                }}
              />
            </div>
            {d.complete && (
              <div className="fine">{tx('新增和流失按两个周期内是否有展示判断，仅限接口返回的明细。')}</div>
            )}
            {focus && (
              <>
                <div className="between wrap gap8">
                  <strong className="sensitive" style={{ overflowWrap: 'anywhere' }}>
                    {focus}
                  </strong>
                  <Seg
                    small
                    value={metric}
                    onChange={switchMetric}
                    options={[
                      ['position', tx('排名')],
                      ['clicks', tx('点击')],
                      ['impressions', tx('展示')],
                      ['ctr', 'CTR'],
                    ]}
                  />
                  <Export small rows={series} name={(bing ? 'Bing-trend-' : 'Yandex-trend-') + d.end} />
                  <Btn sm onClick={() => select('')}>
                    {tx('收起')}
                  </Btn>
                </div>
                <Wait state={detail} table>
                  {series.length > 0 && (
                    <Chart
                      rows={series}
                      keys={[metric]}
                      compare={bing ? d.complete : !!d.prior}
                      dither
                    />
                  )}
                </Wait>
              </>
            )}
            <Table
              key={dimension + mode + term + d.start}
              rows={rows}
              defaultSort={
                mode === 'up' || mode === 'down'
                  ? 'gain'
                  : mode === 'grow' || mode === 'fall'
                    ? 'delta'
                    : mode === 'lost'
                      ? 'prev_clicks'
                      : 'clicks'
              }
              desc={mode !== 'down' && mode !== 'fall'}
              cap={30}
              cols={[
                {
                  key: 'text',
                  label,
                  w: '32%',
                  render: (r) => (
                    <div className="sensitive" style={{ overflowWrap: 'anywhere' }}>
                      <button
                        type="button"
                        className="link"
                        style={{ textAlign: 'left', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                        onClick={() => select(r.text)}
                        dir="auto"
                      >
                        {r.text}
                      </button>
                      {r.status && (
                        <span className="fine"> · {tx(r.status === 'new' ? '新增' : '流失')}</span>
                      )}
                      {r.related && (
                        <div className="fine" dir="auto">
                          {tx(query ? '关联页面' : '关联搜索词')} · {r.related}
                        </div>
                      )}
                    </div>
                  ),
                },
                { key: 'clicks', label: '点击', render: (r) => num(r.clicks) },
                { key: 'prev_clicks', label: '上期点击', render: (r) => num(r.prev_clicks) },
                {
                  key: 'delta',
                  label: '点击变化',
                  render: (r) => (r.delta == null ? '—' : (r.delta > 0 ? '+' : '') + num(r.delta)),
                },
                { key: 'impressions', label: '展示', render: (r) => num(r.impressions) },
                { key: 'ctr', label: 'CTR', render: (r) => bing && r.anomaly ? <span className="bs-flag" title={pct(r.ctr,2)}>{tx('异常')}</span> : pct(r.ctr, 2) },
                { key: 'position', label: '排名', render: (r) => fixed(r.position, 2) },
                { key: 'prev_position', label: '上期排名', render: (r) => fixed(r.prev_position, 2) },
                {
                  key: 'gain',
                  label: '排名提升',
                  render: (r) =>
                    r.gain == null ? (
                      '—'
                    ) : (
                      <span style={{ color: r.gain > 0 ? '#059669' : r.gain < 0 ? '#ef4444' : undefined }}>
                        {r.gain > 0 ? '↑ ' : r.gain < 0 ? '↓ ' : ''}
                        {fixed(Math.abs(r.gain), 2)}
                      </span>
                    ),
                },
              ]}
            />
          </>
        )}
      </Wait>
    </section>
  );
}

export function Yandex() {
  const tx = useText();
  const w = useWork(),
    [view, set] = useState('total'),
    [event, kind] = useState('all'),
    [term, filter] = useState(''),
    [showAll, more] = useState(false),
    [level, select] = useState('all'),
    [host, choose] = useState('');
  const site = { site_url: w.site, ...(host ? { yandex_site: host } : {}) };
  const args = {
    ...site,
    days: Math.min(480, w.days),
    ...(w.end ? { end_date: w.end } : {}),
    include_daily: true,
    limit: 100,
  };
  const index = useRead(grantId() ? 'get_yandex_indexing' : '@yandex-report', args);
  const limited = (index.data?.events?.length || 0) < (index.data?.total_matching_samples || 0);
  const eventPage = useRead(
    grantId() ? 'get_yandex_indexing' : '@yandex-report',
    { ...args, event },
    limited && event !== 'all',
  );
  const selected = limited && event !== 'all' ? eventPage : index;
  const diag = useRead('get_yandex_diagnostics', { ...site, include_absent: true });
  const s = index.data,
    d = diag.data;
  const list: Obj[] = (d?.problems || []).filter(
    (p: Obj) => (showAll || p.state === 'PRESENT') && (level === 'all' || p.severity === level),
  );
  const needle = term.toLowerCase().trim();
  const filtered: Obj[] = (selected.data?.events || []).filter(
    (r: Obj) =>
      (event === 'all' || r.event === event) &&
      [r.url, r.title, r.target_url, r.excluded_status, tx(exclusion(r))].some((t) =>
        t?.toLowerCase().includes(needle),
      ),
  );
  const exportRows = filtered.map((r) => ({
    url: r.url,
    title: r.title || '',
    event: tx(r.event === 'APPEARED_IN_SEARCH' ? '新收录' : '被移除'),
    reason: tx(exclusion(r)),
    event_date: r.event_date,
    last_access: r.last_access,
    target_url: r.target_url || '',
  }));
  const downloadEvents = (
    <Export
      rows={exportRows}
      columns={{
        url: 'URL',
        title: '标题',
        event: '事件',
        reason: '排除原因',
        event_date: '发生日期',
        last_access: '最近抓取',
        target_url: '目标网址',
      }}
      name="Yandex-索引变动"
      small
    />
  );
  const keys =
    view === 'total'
      ? ['IN_SEARCH']
      : view === 'events'
        ? ['APPEARED_IN_SEARCH', 'REMOVED_FROM_SEARCH']
        : ['HTTP_2XX', 'HTTP_3XX', 'HTTP_4XX', 'HTTP_5XX', 'OTHER'];
  const data = reportDays(s);
  const problems = d?.problem_counts || {},
    status = s?.events_totals || {};
  return (
    <>
      <FilterBar basic />
      <div className="stack yandex-report">
        {s?.yandex_sites?.length > 1 && (
          <div className="row">
            <Select options={s.yandex_sites} value={host || s.yandex_site} onChange={choose} />
          </div>
        )}
        {!grantId() && <YandexPerformance site={site} />}
        {index.error ? (
          <ConnectionError message={index.error} label="Yandex Webmaster" retry={index.retry} />
        ) : (
          <Wait state={index} table>
            <section className="panel p20 stack yandex-panel">
              <div className="between wrap gap8">
                <h3>{tx('Yandex 索引趋势与抓取状态')}</h3>
                <Seg
                  small
                  value={view}
                  onChange={set}
                  options={[
                    ['total', '在搜总页数'],
                    ['events', '新增 / 移除'],
                    ['crawl', '抓取状态码'],
                  ]}
                />
              </div>
              <PlatformTiles rows={data} items={[
                { title: tx('在搜页面数'), metric: 'IN_SEARCH', color: yandexSeries.IN_SEARCH[1],
                  value: num(s?.in_search_total?.value ?? s?.summary?.searchable_pages_count),
                  hint: <Arrow n={s?.in_search_total?.change_pct} percent /> },
                { title: tx('当前被排除页面'), value: num(s?.summary?.excluded_pages_count) },
                ...['APPEARED_IN_SEARCH', 'REMOVED_FROM_SEARCH'].map(key => ({
                  title: tx(yandexSeries[key][0]), value: num(status[key]?.value),
                  metric: key, color: yandexSeries[key][1],
                })),
                { title: tx('诊断异常项'), value: num(problems.total_present),
                  hint: Object.keys(severity).filter(k => problems[k])
                    .map(k => tx(severity[k]) + ' ' + problems[k]).join(' · ') },
              ]} />
              <YandexPlot key={view} rows={data} keys={keys} />
            </section>
          </Wait>
        )}
        <section className="panel p20 stack yandex-diagnosis">
          <div className="between wrap gap8">
            <h3>{tx('全站技术诊断')}</h3>
            <div className="row wrap gap8">
              <Seg
                small
                value={level}
                options={[
                  ['all', '全部'],
                  ...Object.keys(severity)
                    .filter((s) => problems[s] || showAll)
                    .map((s) => [s, severity[s]] as [string, string]),
                ]}
                onChange={select}
              />
              <button
                className="fine ya-all"
                onClick={() => {
                  more(!showAll);
                  select('all');
                }}
              >
                {showAll ? tx('只看异常') : tx('展开全部 ') + (d?.problems?.length || '') + tx(' 项检查')}
              </button>
            </div>
          </div>
          <Wait state={diag}>
            <div className="diagnoses">
              {list.map((p, i) => (
                <button className="row wrap" key={p.code + i} onClick={() => w.detail('row', p)}>
                  <span
                    className={
                      'pill ' +
                      (p.state !== 'PRESENT' ? 'good' : p.severity === 'RECOMMENDATION' ? 'blue' : 'bad')
                    }
                  >
                    {p.state === 'PRESENT' ? tx(severity[p.severity] || p.severity) : tx('正常')}
                  </span>
                  <b>{tx(diagnostics[p.code] || p.title || p.code)}</b>
                  <code className="fine">{p.code}</code>
                  <small className="right">{tx(dateZH(p.last_state_update))}</small>
                </button>
              ))}
              {!list.length && <p className="fine">{tx('当前没有符合条件的诊断项。')}</p>}
            </div>
          </Wait>
        </section>
        <section className="panel platform-table">
          <div className="headrow wrap">
            <Seg
              small
              value={event}
              options={[
                ['all', '全部变动'],
                ['APPEARED_IN_SEARCH', '新收录'],
                ['REMOVED_FROM_SEARCH', '被移除'],
              ]}
              onChange={kind}
            />

            <small className="ya-limits">
              {tx('Yandex 总计 ')}
              {num(s?.total_events_reported)}
              {s?.total_events_reported > s?.events?.length && (
                <>
                  {tx(' 条，这里只显示前 ')}
                  {num(s?.events?.length)}
                </>
              )}
              {tx(' 条')}
            </small>
            <div className="row right">
              <Input value={term} onChange={filter} placeholder={tx('搜索 URL、标题或原因...')} />
              {downloadEvents}
            </div>
          </div>
          <Wait state={selected}>
            <Table
              key={JSON.stringify([host, w.site, w.days, w.end, event, needle])}
              classname="yandex-events"
              cap={50}
              rows={filtered}
              click={(r) => w.detail('row', r)}
              sticky
              cols={[
                {
                  key: 'url',
                  label: '页面',
                  w: '49.1%',
                  render: (r) => (
                    <div className="ya-page">
                      <div className="clip sensitive" title={r.url}>
                        {path(r.url)}
                      </div>
                      {(r.title || r.target_url) && (
                        <div className="clip fine sensitive" dir="auto" title={r.title || r.target_url}>
                          {r.title || r.target_url}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'event',
                  label: '事件',
                  w: '10.63%',
                  align: 'left',
                  render: (r) =>
                    r.event === 'APPEARED_IN_SEARCH' ? (
                      <span className="pill good">{tx('新收录')}</span>
                    ) : (
                      <span className="pill bad">{tx('被移除')}</span>
                    ),
                },
                {
                  key: 'excluded_status',
                  label: '排除原因',
                  w: '11.45%',
                  align: 'left',
                  render: (r) => (
                    <span className="ya-reason" title={tx(exclusion(r))}>
                      {tx(exclusion(r))}
                    </span>
                  ),
                },
                {
                  key: 'event_date',
                  label: '发生日期',
                  w: '13.89%',
                  render: (r) => <time>{r.event_date || '—'}</time>,
                },
                {
                  key: 'last_access',
                  label: '最近抓取',
                  w: '14.93%',
                  render: (r) => <time>{r.last_access || '—'}</time>,
                },
              ]}
            />
            <div className="ya-mobile-export">{downloadEvents}</div>
            {selected.data?.events_imported > 0 && (
              <div className="fine ya-provenance">
                {tx('实时返回 ')}
                {num(selected.data.events.length - selected.data.events_imported)}
                {tx(' 条，另有 ')}
                {num(selected.data.events_imported)}
                {tx(' 条来自 ')}
                {selected.data.events_as_of}
                {tx(' 的历史列表。')}
              </div>
            )}
          </Wait>
        </section>
        <Lazy>
          <Links key={JSON.stringify(args)} args={args} />
        </Lazy>
      </div>
    </>
  );
}
function Links({ args }: { args: Obj }) {
  const tx = useText(),
    w = useWork(),
    [mode, switchTo] = useState('links'),
    [extra, show] = useState(false),
    [search, set] = useState(''),
    [source, focus] = useState('');
  const res = useRead(
    grantId() ? 'get_yandex_links' : '@yandex-report',
    grantId() ? args : { ...args, kind: 'links' },
  );
  const d = res.data,
    linkDays = reportDays(d),
    all: Obj[] = d?.links || [],
    hosts = bySourceHost(all),
    query = search.trim().toLowerCase();
  const list = all.filter(
    (row) =>
      (!source || sourceHost(row.source) === source) &&
      [row.source, row.destination].some((url) => url?.toLowerCase().includes(query)),
  );
  const grouped = mode === 'hosts',
    entries = hosts.filter((row) => row.host.includes(query));
  const link = (url: string) => (
    <div className="sensitive ya-link-url" title={url}>
      {url}
    </div>
  );
  const downloadLinks = grouped ? (
    <Export
      name="Yandex-来源站点"
      rows={entries}
      columns={{ host: '来源站点', count: '链接数', discovered: '最近发现' }}
    />
  ) : (
    <Export
      name="Yandex-外链"
      rows={list}
      columns={{
        source: '来源页面',
        destination: '目标页面',
        discovered: '发现日期',
        last_access: '最近抓取',
      }}
    />
  );
  return (
    <Wait state={res} table>
      <section className="panel p20 stack ya-link-panel">
        <h3>{tx('Yandex 知道的指向这个站的外链')}</h3>
        <PlatformTiles rows={linkDays} items={[
          { title: tx('外链总数'), value: num(d?.total_links), metric: 'LINKS_TOTAL_COUNT',
            color: yandexSeries.LINKS_TOTAL_COUNT[1], hint: <Arrow n={d?.history_total?.change_pct} percent /> },
          { title: tx('来源站点'), value: num(hosts.length) },
        ]} />
        <YandexPlot rows={linkDays} keys={['LINKS_TOTAL_COUNT']} links />
      </section>
      <section className="panel p20 ya-link-details">
        <div className="row gap8 wrap ya-link-tools">
          <Seg
            options={[
              ['links', '按链接'],
              ['hosts', '按来源站点'],
            ]}
            value={mode}
            onChange={(m) => {
              switchTo(m);
              focus('');
              set('');
            }}
          />
          <small>
            {tx('共 ')}
            {num(source || query ? (grouped ? entries.length : list.length) : all.length)}
            {tx(' 条')}
          </small>
          {source && (
            <button className="pill" onClick={() => focus('')}>
              {source} ×
            </button>
          )}
          <button
            type="button"
            className="iconbtn ya-more"
            title={tx('更多选项')}
            aria-label={tx('更多选项')}
            aria-expanded={extra}
            onClick={() => {
              if (extra) set('');
              show(!extra);
            }}
          >
            <Ellipsis size={15} />
          </button>
          <div className="right">{downloadLinks}</div>
        </div>
        {extra && (
          <div className="ya-link-footer">
            <div className="ya-link-search">
              <Input
                value={search}
                onChange={set}
                placeholder={tx(grouped ? '搜索来源站点…' : '搜索来源或目标网址...')}
              />
            </div>
            <div className="ya-mobile-export">{downloadLinks}</div>
          </div>
        )}
        {grouped ? (
          <Table
            key="hosts"
            classname="ya-hosts"
            rows={entries}
            defaultSort="count"
            click={(row) => {
              focus(row.host);
              set('');
              switchTo('links');
            }}
            cols={[
              { key: 'host', label: '来源站点', w: '46.04%', render: (r) => link(r.host) },
              { key: 'count', label: '链接数', w: '23.24%' },
              { key: 'discovered', label: '最近发现' },
            ]}
          />
        ) : (
          <Table
            key={source + '-' + search}
            classname="ya-links"
            defaultSort="discovered"
            rows={list}
            cols={[
              { key: 'source', label: '来源网址', w: '51.06%', render: (r) => link(r.source) },
              {
                key: 'destination',
                label: '指向的页面',
                w: '23.44%',
                render: (r) => link(path(r.destination)),
              },
              { key: 'discovered', label: '发现日期', w: '13.58%' },
              { key: 'last_access', label: '最后抓取' },
            ]}
            click={(r) => w.detail('row', r)}
          />
        )}
      </section>
    </Wait>
  );
}
