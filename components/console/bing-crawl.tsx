'use client';
import React, { useRef, useState, useMemo, useEffect } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { type Obj, useWork, useRead, grantId, num, dateZH, day } from './data';
import { Seg, Table, Wait, Export, Problem, Busy } from './ui';
import { PlatformTiles } from './platform-tiles';
import { InkStamp } from './ink-stamp';
import { Chart } from './chart';
import { useText } from './i18n';
import { crawlSeries, crawlTicks, responseGroups } from './bing-analysis';
const colors = ['#38bdf8', '#6366f1', '#f59e0b', '#ef4444', '#a1a1aa'];
const labels = ['301', '302', '4xx', '5xx', '其他'];
function StatusHistory({ rows, max }: { rows: Obj[]; max: number }) {
  const tx = useText(),
    el = useRef<HTMLDivElement>(null),
    [width, resize] = useState(0),
    [hover, inspect] = useState<number | null>(null),
    [off, hide] = useState<number[]>([]);
  useEffect(() => {
    const host = el.current;
    if (!host) return;
    const ro = new ResizeObserver(([e]) => resize(Math.round(e.contentRect.width)));
    ro.observe(host);
    return () => ro.disconnect();
  }, []);
  const stamp = 'status' + React.useId().replace(/[^a-z0-9]/gi, '');
  const n = rows.length,
    span = Math.max(width - 54, 1),
    stride = span / Math.max(1, n),
    bw = Math.min(10, Math.max(0.65, Math.floor(stride * 0.6)));
  const pos = (j: number) => 46 + stride * (j + 0.5),
    active = hover != null ? rows[hover] : null;
  return (
    <div className="bing-status">
      <div className="between wrap gap8">
        <b>{tx('非 2xx 状态码')}</b>
        <div className="row wrap">
          {labels.map((name, i) => (
            <button
              key={name}
              style={{ opacity: off.includes(i) ? 0.42 : 1 }}
              aria-pressed={!off.includes(i)}
              onClick={() =>
                hide(off.includes(i) ? off.filter((j) => j !== i) : off.length < 4 ? [...off, i] : off)
              }
            >
              <i style={{ background: colors[i] }} />
              {tx(name)}
            </button>
          ))}
        </div>
      </div>
      <div
        ref={el}
        className="plot"
        tabIndex={0}
        role="group"
        aria-label={tx('非 2xx 状态码')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') inspect(null);
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            inspect(Math.max(0, Math.min(n - 1, (hover ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
          }
        }}
        onBlur={() => inspect(null)}
        onPointerLeave={() => inspect(null)}
        onPointerMove={(e) =>
          inspect(
            Math.max(
              0,
              Math.min(
                n - 1,
                Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - 46) / stride),
              ),
            ),
          )
        }
      >
        <svg width="100%" height={144} role="img" aria-label={tx('非 2xx 状态码')}>
          <defs>{colors.map((ink, i) => <InkStamp key={i} id={stamp + i} ink={ink} solid />)}</defs>
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <line
                x1={46}
                x2={width - 8}
                y1={114 - 53 * i}
                y2={114 - 53 * i}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
              <text x={38} y={119.26 - 53 * i} textAnchor="end">
                {num((max * i) / 2)}
              </text>
            </g>
          ))}
          {width > 54 &&
            rows.map((r, j) => {
              let y = 114;
              return (
                <g key={r.date}>
                  {responseGroups.map((key, k) => {
                    const value = r[key];
                    if (off.includes(k) || !value || value < 0) return null;
                    const h = (106 * value) / max;
                    y -= h;
                    return (
                      <rect
                        key={key}
                        data-bars={key}
                        fill={'url(#' + stamp + k + ')'}
                        x={46 + stride * j + Math.max(0, Math.floor((stride - bw) / 2))}
                        y={y}
                        width={bw}
                        height={h}
                      />
                    );
                  })}
                </g>
              );
            })}
          {crawlTicks(n, width).map(({ index, position }) => (
            <text key={index} x={position} y={130.52} textAnchor="middle">
              {rows[index].date?.slice(5, 10).replace('-', '/')}
            </text>
          ))}
          {active && (
            <line
              x1={pos(hover!)}
              x2={pos(hover!)}
              y1={8}
              y2={114}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
          )}
        </svg>
        {active && (
          <div
            aria-live="polite"
            className="chart-tip"
            style={{
              top: 0,
              left: Math.max(0, Math.min(width - 194, pos(hover!) + (pos(hover!) > width / 2 ? -196 : 8))),
            }}
          >
            <b>{active.date}</b>
            {responseGroups.map((key, i) =>
              off.includes(i) ? null : (
                <div key={key}>
                  <i style={{ background: colors[i] }} />
                  {tx(labels[i])}
                  <b>{num(active[key])}</b>
                </div>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
function FeedRows({
  row,
  site,
  host,
  nested = false,
}: {
  row: Obj;
  site: string;
  host: string;
  nested?: boolean;
}) {
  const w = useWork(),
    tx = useText(),
    [open, toggle] = useState(false);
  const index = !nested && /index|索引/i.test(row.type || '') && !grantId();
  const result = useRead('@bing-feed', { site_url: site, bing_site: host, parent: row }, open && index);
  const ok = /^success$/i.test(row.status);
  const display = String(row.url || '').replace(/^https?:\/\//, '');
  const activate = () => (index ? toggle(!open) : w.detail('row', row));
  return (
    <>
      <tr
        className={(nested ? 'feed-child ' : '') + (index ? 'feed-index' : '')}
        aria-expanded={index ? open : undefined}
        onClick={activate}
      >
        <td>
          <button
            aria-label={display}
            aria-expanded={index ? open : undefined}
            onClick={(e) => {
              e.stopPropagation();
              activate();
            }}
          >
            {index ? open ? <ChevronDown /> : <ChevronRight /> : <i />}
            <span className="sensitive">{display}</span>
          </button>
        </td>
        <td>{tx(index ? 'Sitemap 索引' : row.type || 'Sitemap')}</td>
        <td>
          <span className={ok ? 'good' : 'bad'}>{tx(ok ? '成功' : row.status || '—')}</span>
        </td>
        <td>{num(row.url_count)}</td>
        <td>{tx(dateZH(row.last_crawled))}</td>
        <td>{tx(dateZH(row.submitted))}</td>
      </tr>
      {open && index && (
        <>
          {result.error || result.loading ? (
            <tr className="feed-notice">
              <td colSpan={6}>
                {result.error ? <Problem message={result.error} retry={result.retry} /> : <Busy />}
              </td>
            </tr>
          ) : (
            <>
              {result.data?.as_of && (
                <tr className="feed-notice">
                  <td colSpan={6}>
                    {tx('子地图历史记录')} · {result.data.as_of}
                    {result.data.changed ? ' · ' + tx('主地图已更新') : ''}
                  </td>
                </tr>
              )}
              {result.data?.children?.length ? (
                result.data.children.map((child: Obj, i: number) => (
                  <FeedRows key={child.url + i} row={child} site={site} host={host} nested />
                ))
              ) : (
                <tr className="feed-notice">
                  <td colSpan={6}>{tx('暂无数据')}</td>
                </tr>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
function FeedTable({ data }: { data: Obj }) {
  const tx = useText(),
    w = useWork();
  return (
    <section className="panel p20 webmaster-table">
      <div className="between">
        <h3>{tx('提交给必应的 sitemap')}</h3>
        <div className="bing-file">
          <Export rows={data.sitemaps} name="Bing-Sitemap" small />
        </div>
      </div>
      <div className="feed-list">
        <table>
          <thead>
            <tr>
              {['Sitemap', '类型', '状态', '网址数', '最近抓取', '提交日期'].map((v) => (
                <th key={v}>{tx(v)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.sitemaps?.map((row: Obj, i: number) => (
              <FeedRows key={data.bing_site + row.url + i} row={row} site={w.site} host={data.bing_site} />
            ))}
          </tbody>
        </table>
      </div>
      {!data.sitemaps?.length && <p className="fine">{tx('暂无数据')}</p>}
    </section>
  );
}
const metrics: [string, string][] = [
  ['crawled', '抓取的页面'],
  ['in_index', '已收录页面'],
  ['errors', '抓取错误'],
  ['robots', 'robots.txt 拦截'],
];
export function BingCrawl({ source }: { source: string }) {
  const tx = useText(),
    w = useWork(),
    [metric, choose] = useState('crawled');
  const res = useRead('get_bing_crawl', {
    site_url: w.site,
    ...(source ? { bing_site: source } : {}),
    limit: 100,
    include_daily: true,
  });
  const d = res.data, end=w.end||d?.latest_day?.date||day(-2), start=w.start||day(1-w.days,end);
  const dates=useMemo(()=>(d?.daily||[]).filter((r:Obj)=>r.date>=start&&r.date<=end),[d,start,end]);
  const latest=dates.at(-1);
  const { points, max } = useMemo(() => crawlSeries(dates, metric), [dates, metric]);
  const tones: Record<string, string> = {
    crawled: '#4285f4', in_index: '#16a34a', errors: '#ef4444', robots: '#f59e0b', malware: '#8059c8',
  };
  const tone = tones[metric];
  return (
    <Wait state={res}>
      <div className="stack bing-bot">
        <section className="panel p20">
          <h3>{tx('必应爬虫（Bingbot）的抓取')}</h3>
          <div className="fine">{dates.length?dates[0].date+' – '+latest.date+' · '+tx('最近报告日'):tx('所选日期暂无抓取记录')}</div>
          <PlatformTiles rows={points} items={[...metrics, ['malware', '含恶意软件']].map(([key, label]) => ({
            metric: key, title: tx(key === 'robots' ? '被 robots.txt 拦截' : label),
            value: num(latest?.[key]), color: tones[key],
            selected: key === metric, select: key === 'malware' ? undefined : () => choose(key),
          }))} />
          <div className="between gap8 wrap bot-choices">
            <Seg options={metrics} value={metric} onChange={choose} />
            <div className="ya-legend">
              <i style={{ background: tone, opacity: 0.34 }} />
              {tx('每天')}
              <i style={{ background: tone }} />
              {tx('7 天平均')}
            </div>
          </div>
          <Chart
            key={metric}
            rows={points}
            keys={['daily', 'avg']}
            custom={{
              daily: { title: tx('每天'), color: tone },
              avg: { title: tx('7 天平均'), color: tone },
            }}
            height={224}
            compare={false}
            shared
            dither
            seriesLayout="crawl"
          />
          {points.length > 0 && <StatusHistory rows={points} max={max} />}
        </section>
        {d && <FeedTable data={d} />}
        <section className="panel p20 webmaster-table">
          <div className="between">
            <h3>{tx('抓取问题')}</h3>
            <div className="bing-file">
              <Export rows={d?.issues || []} name="Bing-issues" small />
            </div>
          </div>
          {d?.issues?.length ? (
            <Table
              rows={d.issues}
              classname="bing-issues"
              defaultSort="inlinks"
              cols={[
                {
                  key: 'url',
                  w: '46%',
                  label: '网址',
                  render: (r) => <div className="break sensitive">{r.url}</div>,
                },
                { key: 'http_code', label: '状态码', align: 'left' },
                { key: 'issue', label: '问题', align: 'left' },
                { key: 'inlinks', label: '外链数' },
              ]}
              click={(r) => w.detail('row', r)}
            />
          ) : (
            <div className="busy">{tx('必应没有列出抓取问题')}</div>
          )}
        </section>
      </div>
    </Wait>
  );
}
