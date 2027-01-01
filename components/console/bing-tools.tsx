'use client';
import {IndexCenter} from './indexnow-center';
import React, { useState, useEffect } from 'react';
import { ArrowLeftRight, Calendar, ChevronDown, RefreshCw, Upload, ExternalLink, Send } from 'lucide-react';
import {
  useWork,
  grantId,
  day,
  countDays,
  previous,
  aggregate,
  pair,
  usePref,
  request,
  num,
  type Obj,
} from './data';
import { useText } from './i18n';
import { Select, Seg, Export, Btn, useOutside } from './ui';
import { RangeCalendar } from './calendar';
import { parseBingReport, monthsInDays, type PerformanceRow } from './bing-import';
import { KPIs, Chart } from './chart';
import { useMetrics } from './dashboard';
import { PlatformTiles } from './platform-tiles';

const channels: Record<string, string> = {
  all: '全部',
  web: 'Web 和聊天',
  news: '资讯',
  images: '图片',
  video: '视频',
  panel: '知识面板',
  crawl: '爬网和索引',
};
export function BingTools({
  channel,
  setChannel,
  end,
  rows,
  children,
}: {
  channel: string;
  setChannel: (s: string) => void;
  end: string;
  rows: Obj[];
  children?: React.ReactNode;
}) {
  const tx = useText(),
    w = useWork(),
    [pop, show] = useState('');
  const ref = useOutside(!!pop, () => show(''));
  const last = w.end || end || day(-1),
    start = w.start || day(1 - w.days, last),
    selected = channel === 'indexnow';
  const presets: [string, string][] = [
    ['7', '7 天'],
    ['28', '28 天'],
    ['30', '30 天'],
    ...[3, 6, 12, 18, 24].map(
      (n) => [String(monthsInDays(end || day(-1), n)), n + ' 个月'] as [string, string],
    ),
  ];
  const toggle = (s: string) => show(pop === s ? '' : s);
  const compareTitle: Record<string, string> = {
    previous: '对比上期',
    year: '去年同期',
    off: '比较',
    custom: '自定义对比',
  };
  const change = (v: Obj) => {
    w.nav(v);
    show('');
  };
  const prior = previous(w, last);
  return (
    <div className="filter-space">
      <div ref={ref} className="panel filter-bar gsc-bar bing-bar">
        {!selected && (
          <>
            <div className="bing-presets">
              <Seg
                small
                className="gsc-fast"
                value={w.start ? '' : String(w.days)}
                options={presets}
                aria="日期范围"
                onChange={(v) =>
                  change({
                    days: Number(v),
                    start: '',
                    end: '',
                    prevStart: '',
                    prevEnd: '',
                    compare: w.compare === 'custom' ? 'previous' : w.compare,
                  })
                }
              />
            </div>
            <div className="relative date-anchor gsc-more">
              <button
                type="button"
                className={'bare ' + (w.start ? 'chosen' : '')}
                aria-expanded={pop === 'date'}
                onClick={() => toggle('date')}
              >
                <Calendar />
                {w.start ? start.slice(5) + ' – ' + last.slice(5) : tx('自定义')}
                <ChevronDown size={13} />
              </button>
              {pop === 'date' && (
                <RangeCalendar
                  limit={732}
                  title={tx('自定义范围')}
                  initialStart={start}
                  initialEnd={last}
                  onBack={() => show('')}
                  onApply={(start, end) => change({ start, end, days: countDays(start, end) })}
                />
              )}
            </div>
            {channel !== 'crawl' && (
              <div className="relative date-anchor">
                <button
                  type="button"
                  className={'bare ' + (w.compare !== 'off' ? 'chosen' : '')}
                  aria-expanded={pop === 'compare' || pop === 'prior'}
                  onClick={() => toggle('compare')}
                >
                  <ArrowLeftRight />
                  {tx(compareTitle[w.compare] || '比较')}
                  <ChevronDown size={13} />
                </button>
                {pop === 'compare' && (
                  <div className="menu bing-comparison">
                    {Object.entries(compareTitle).map(([id, title]) => (
                      <button
                        type="button"
                        key={id}
                        className={'menuitem ' + (w.compare === id ? 'active' : '')}
                        onClick={() =>
                          id === 'custom'
                            ? show('prior')
                            : change({ compare: id, prevStart: '', prevEnd: '' })
                        }
                      >
                        {tx(id === 'off' ? '不比较' : title)}
                      </button>
                    ))}
                  </div>
                )}
                {pop === 'prior' && (
                  <RangeCalendar
                    limit={732}
                    title={tx('自定义对比')}
                    initialStart={prior.start_date}
                    initialEnd={prior.end_date}
                    onBack={() => show('compare')}
                    onApply={(prevStart, prevEnd) => change({ compare: 'custom', prevStart, prevEnd })}
                  />
                )}
              </div>
            )}
            <span className="divider" />
            <Select
              aria-label={tx('搜索来源')}
              value={channel}
              options={grantId() ? { all: '全部', crawl: '爬网和索引' } : channels}
              onChange={(v) => {
                show('');
                setChannel(v);
              }}
            />
          </>
        )}
        {selected && (
          <button className="bare" onClick={() => setChannel('all')}>
            ← {tx('必应搜索表现')}
          </button>
        )}
        <span className="right" />
        {children}
        {channel === 'all' && (
          <Export
            small
            name="Bing"
            rows={rows
              .filter((r) => !r.missing)
              .map(({ date, clicks, impressions, ctr, position, position_impressions }) => ({
                date,
                clicks,
                impressions,
                ctr,
                position,
                position_impressions,
              }))}
          />
        )}
        {!grantId() && (
          <button
            type="button"
            className={'bare ' + (selected ? 'chosen' : '')}
            aria-pressed={selected}
            onClick={() => {
              show('');
              setChannel(selected ? 'all' : 'indexnow');
            }}
          >
            <Send size={14} />
            IndexNow
          </button>
        )}
      </div>
    </div>
  );
}
async function parseFile(file: File) {
  if (file.size > 8000000) throw Error('size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decode = (buf: Uint8Array) =>
    new TextDecoder(buf[0] === 255 && buf[1] === 254 ? 'utf-16le' : 'utf-8').decode(buf);
  if (bytes[0] !== 80 || bytes[1] !== 75) return parseBingReport(decode(bytes));
  const { unzipSync } = await import('fflate');
  let total = 0;
  const entries = unzipSync(bytes, {
    filter: (info) => /\.csv$/i.test(info.name) && (total += info.originalSize) <= 12000000,
  });
  const hits = [];
  for (const v of Object.values(entries)) {
    try {
      hits.push(parseBingReport(decode(v)));
    } catch {}
  }
  if (hits.length !== 1) throw Error('ambiguous');
  return hits[0];
}
export function VerticalReport({ channel, host, synced=[] }: { channel: string; host: string; synced?: PerformanceRow[] }) {
  const w = useWork(),
    tx = useText(),
    m = useMetrics();
  const history = usePref<PerformanceRow[]>(
    'history:bing-vertical:' + channel + ':' + w.site + '|' + host,
    [],
  );
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const all = Array.from(new Map([...history.value,...synced].map(r=>[r.date,r])).values()).sort((a,b)=>a.date.localeCompare(b.date)),
    end = w.end || day(-1),
    start = w.start || day(1 - w.days, end);
  const prior = previous(w, end),
    compare = w.compare !== 'off';
  const current = all.filter((r) => r.date >= start && r.date <= end);
  const priorRows = all.filter((r) => r.date >= prior.start_date && r.date <= prior.end_date);
  const index = new Map(all.map((r) => [r.date, r]));
  const rows = Array.from({ length: w.days }, (_, i) => {
    const date = day(i, start),
      prev_date = day(i, prior.start_date);
    const before = prev_date <= prior.end_date ? index.get(prev_date) : undefined;
    return {
      ...pair(
        index.get(date) || {
          date,
          clicks: null,
          impressions: null,
          position: null,
          ctr: null,
          missing: true,
        },
        before,
      ),
      prev_date: before?.date,
    };
  });
  const complete =
    current.length === w.days && priorRows.length === countDays(prior.start_date, prior.end_date);
  const summary: Obj = pair(aggregate(current), complete ? aggregate(priorRows) : {});
  const active = summary.position==null?m.active.filter(k=>k!=='position'):m.active;
  async function upload(file: File) {
    setBusy(true);
    setError('');
    try {
      const added = await parseFile(file);
      await history.save(
        Array.from(new Map([...history.value, ...added].map((r) => [r.date, r])).values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-1500),
      );
    } catch {
      setError(tx('请使用包含日期、点击和展示的单一来源日报 CSV，或包含该文件的 ZIP。'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack loose bing-report">
      <section className="panel p20 stack">
        <div className="row">
          <h3>{tx(channels[channel])}</h3>
          <span className="right" />
          <a
            className="bare"
            target="_blank"
            rel="noreferrer"
            href={'https://www.bing.com/webmasters/searchperf?siteUrl=' + encodeURIComponent(host)}
          >
            {tx('打开必应报表')}
            <ExternalLink size={14} />
          </a>
          <label className="bare bing-upload">
            <Upload size={15} />
            {tx('导入日报')}
            <input
              type="file"
              accept=".csv,.zip,.tsv"
              disabled={busy || history.loading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = '';
              }}
            />
          </label>
          <Export small rows={current} name={'Bing-' + channel} />
        </div>
        <div className="fine">
          {tx(synced.length?'优先使用核对通过的日报，历史导入仅补充缺失日期。':'等待自动同步，历史导入仍可查看。')}
          {' · '}{tx(channel==='web'?'按 Web 和聊天的有效展示加权计算排名。':'此来源没有官方排名。')}
        </div>
        <div className="fine">
          {all.length
            ? all[0].date +
              ' – ' +
              all.at(-1)?.date +
              ' · ' +
              tx('所选区间') +
              ' ' +
              current.length +
              ' / ' +
              w.days +
              ' ' +
              tx('天')
            : tx('暂无来源记录')}
        </div>
        {compare && current.length > 0 && !complete && (
          <div className="fine">{tx('数据未覆盖两个完整周期，暂不计算变化。')}</div>
        )}
        {(error || history.error) && <div role="alert">{history.error || error}</div>}
      </section>
      {!!current.length && (
        <div className="stack platform-search">
          <KPIs
            data={summary}
            trendRows={rows}
            active={m.active}
            toggle={m.toggle}
            compare={compare && complete}
            disabled={summary.position == null ? ['position'] : []}
          />
          <section className="panel gsc-plot">
            <h3>
              {tx(channels[channel])} · {start} – {end}
            </h3>
            <Chart rows={rows} dither bing keys={active.length?active:['clicks']} compare={compare && complete} />
          </section>
        </div>
      )}
    </div>
  );
}
const states: Record<string, string> = {
  baseline: '已建立基线，未提交',
  idle: '没有变化',
  preview: '预览，未提交',
  accepted: '已接收',
  pending: '待验证',
  error: '提交失败',
  map: '站点地图读取失败',
  verify: '验证文件读取失败',
  unknown: '回执不明，已阻止重发',
};
export function IndexNowPanel() {
  const w = useWork(),
    tx = useText(),
    [status, setStatus] = useState<Obj>({}),
    [key, setKey] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run(action: string) {
    setBusy(true);
    setError('');
    try {
      const next = await request('indexnow', {
        site: w.site,
        action,
        confirmed: action !== 'status',
        ...(action === 'enable' && key ? { key: key.trim() } : {}),
      });
      setStatus(next);
      setKey('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run('status');
  }, [w.site]);
  const fmt = (n: number) => (n ? new Date(n).toLocaleString() : '—');
  const locked = busy || status.busy;
  useEffect(() => {
    if (!status.busy || busy) return;
    const timer = setTimeout(() => run('status'), 5000);
    return () => clearTimeout(timer);
  }, [status, busy]);
  return (
    <div className="stack loose bing-report">
      <section className="panel p20 stack">
        <div className="row">
          <h3>IndexNow</h3>
          <span className="fine">
            {tx(status.busy ? '扫描中' : status.enabled ? '自动推送已开启' : '自动推送已暂停')}
          </span>
          <span className="right" />
          <Btn sm disabled={busy} icon={<RefreshCw />} onClick={() => run('status')}>
            {tx('刷新')}
          </Btn>
          {status.enabled && (
            <Btn sm disabled={locked} onClick={() => run('pause')}>
              {tx('暂停自动推送')}
            </Btn>
          )}
          {status.configured && (
            <Btn sm disabled={locked} onClick={() => run(status.baseline ? 'scan' : 'baseline')}>
              {tx(status.baseline ? (status.enabled ? '扫描并推送增量' : '预览增量') : '建立基线')}
            </Btn>
          )}
        </div>
        <div className="fine">
          {tx(
            '仅跟踪文章、独立页面及其语言版本。首次扫描只建基线，之后每小时检查新增网址和 lastmod 变化，每批最多 100 条。商品和集合由 Shopify 处理。',
          )}
        </div>
        <PlatformTiles
          rows={[]}
          items={[
            { title: tx('跟踪网址'), value: num(status.total), color: '#4382fa' },
            { title: tx('文章'), value: num(status.articles), color: '#6434af' },
            { title: tx('语言目录（含默认）'), value: num(status.languages), color: '#f59e0b' },
            { title: tx('待推送'), value: num(status.pending), color: '#18b869' },
          ]}
        />
        <div className="fine">
          {tx('最近检查')} {fmt(status.checked)}　{tx('文件验证')} {fmt(status.verified)}　
          {status.enabled && (
            <>
              {tx('下次检查不早于')} {fmt(status.next)}
            </>
          )}
        </div>
        <details open={!status.configured || undefined}>
          <summary>{tx('配置验证文件')}</summary>
          <p className="fine">
            {tx('将密钥写入站点根目录同名 .txt 文件，使用已验证的 HTTPS 站点。密钥只保存在服务端。')}
          </p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!locked && key.trim()) void run('enable');
            }}
          >
            <input
              type="password"
              value={key}
              autoComplete="off"
              aria-label="IndexNow key"
              placeholder="IndexNow key"
              onChange={(e) => setKey(e.target.value)}
            />
            <Btn sm disabled={locked || !key.trim()} type="submit">
              {tx('验证并启用')}
            </Btn>
          </form>
        </details>
        {status.configured && !status.enabled && (
          <div className="row">
            <Btn sm disabled={locked} onClick={() => run('enable')}>
              {tx('恢复自动推送')}
            </Btn>
          </div>
        )}
        {error && <div role="alert">{error}</div>}
      </section>
      <IndexCenter enabled={status.enabled} refresh={status.history} scan={()=>run('scan')} locked={locked}/>
      <section className="panel p20 stack">
        <h3>{tx('扫描与推送记录')}</h3>
        <div className="fine">{tx('已接收或待验证不代表已收录。')}</div>
        {status.history?.map((r: Obj, i: number) => (
          <div className="bing-job" key={i}>
            <span>{fmt(r.at)}</span>
            <strong>
              {tx(states[r.state] || r.state)} {r.status || ''}
            </strong>
            <span>
              {r.count} {tx('条')}
            </span>
            {r.paths?.length > 0 && (
              <details>
                <summary>{tx('示例路径')}</summary>
                {r.paths.map((p: string) => (
                  <div key={p}>{p}</div>
                ))}
              </details>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
