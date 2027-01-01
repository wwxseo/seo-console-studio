import { useSlide } from './ui';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { Obj } from './data';
import { countryName } from './filter-model';
import { SourceIcon } from './visitor-icons';
const palette = ['#3974df', '#8395af', '#8c65db', '#de9339', '#d05c6b', '#258b93', '#6382bc'];
const color = (i: number) => palette[i % palette.length];
export function Switch({ chart, set }: { chart: boolean; set: (b: boolean) => void }) {
  const tabsRef = useSlide(chart, 2);
  return (
    <div ref={tabsRef} className="row vc-switch motion-tabs">
      {['图表', '表格'].map((v, i) => (
        <button key={v} type="button" aria-pressed={chart === !i} onClick={() => set(!i)}>
          {v}
        </button>
      ))}
    </div>
  );
}
type Row = { key: string; label: string; n: number; info?: string; contacts?: number };
type Props = {
  rows: Row[];
  pick: (r: Row) => void;
  active?: string;
  total?: number;
  scaleToTotal?: boolean;
  ring?: boolean;
  source?: boolean;
};
export function Rank({ rows, pick, active, total, ring, source, scaleToTotal }: Props) {
  const [hover, set] = useState(''),
    current = rows.find((r) => r.key === (hover || active));
  const max = scaleToTotal && total ? total : Math.max(1, ...rows.map((r) => r.n));
  let offset = 0;
  const percent = (r: Row) => (total ? ((100 * r.n) / total).toFixed(scaleToTotal ? 2 : 1) + '%' : '');
  const hint = (r: Row) =>
    [
      r.label,
      r.n + ' 会话',
      percent(r),
      r.info,
      r.contacts != null
        ? '联系 ' + r.contacts + ' 会话 · 联系率 ' + (r.n ? (100 * r.contacts) / r.n : 0).toFixed(2) + '%'
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
  const donut = ring && !!total && rows.length <= 10 && rows.reduce((n, r) => n + r.n, 0) === total;
  return (
    <div className={donut ? 'vc-split' : ''}>
      {donut && (
        <div className="vc-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {rows.map((r, i) => {
              const start = offset;
              offset += r.n;
              return r.n ? (
                <circle
                  key={r.key}
                  cx="60"
                  cy="60"
                  r="48"
                  fill="none"
                  stroke={color(i)}
                  strokeWidth={r === current ? 19 : 15}
                  pathLength={total}
                  strokeDasharray={r.n + ' ' + (total! - r.n)}
                  strokeDashoffset={-start}
                  transform="rotate(-90 60 60)"
                  onMouseEnter={() => set(r.key)}
                  onMouseLeave={() => set('')}
                  onClick={() => pick(r)}
                >
                  <title>{hint(r)}</title>
                </circle>
              ) : null;
            })}
          </svg>
          <div>
            <b>{current?.n ?? total}</b>
            {current ? percent(current) : '总会话'}
          </div>
        </div>
      )}
      <div className="vc-list">
        {rows.map((r, i) => (
          <button
            type="button"
            key={r.key}
            className={scaleToTotal ? 'vc-bar vc-event' : 'vc-bar'}
            title={hint(r)}
            aria-pressed={active === r.key}
            disabled={!r.n}
            onMouseEnter={() => set(r.key)}
            onMouseLeave={() => set('')}
            onFocus={() => set(r.key)}
            onBlur={() => set('')}
            onClick={() => pick(r)}
          >
            <span>
              {source && <SourceIcon source={r.label} />}
              {r.label}
            </span>
            <i>
              <i style={{ width: (100 * r.n) / max + '%', background: donut ? color(i) : color(0) }} />
            </i>
            <b>
              {r.n}
              {scaleToTotal && ' 会话 ·'} <small>{percent(r)}</small>
            </b>
            {r.contacts != null && (
              <strong>
                联系 {r.contacts} · {((100 * r.contacts) / (r.n || 1)).toFixed(1)}%
              </strong>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
function flowName(path: string) {
  const parts = path.split('/').filter(Boolean);
  const lang = /^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0] || '') ? parts.shift()!.toUpperCase() + ' · ' : '';
  const types: Record<string, string> = {
    products: '产品',
    collections: '系列',
    blogs: '博客',
    pages: '页面',
  };
  const type = Object.hasOwn(types, parts[0]) ? types[parts[0]] : '';
  const name = parts.length
    ? parts[parts.length - 1].replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase())
    : '首页';
  return (
    <span>
      <small>
        {lang}
        {type && type + ' · '}
      </small>
      {name}
    </span>
  );
}
function layoutFlow(rows: Row[]) {
  const edges = rows.map((r) => ({ r, ends: r.label.split(' → ') }));
  const sides = [0, 1].map((j) => [...new Set(edges.map((e) => e.ends[j]))]);
  const order = (j: number) => new Map(sides[j].map((name, i) => [name, i]));
  function crossings() {
    const [left, right] = [order(0), order(1)];
    let n = 0;
    for (const a of edges)
      for (const b of edges)
        if (left.get(a.ends[0])! < left.get(b.ends[0])! && right.get(a.ends[1])! > right.get(b.ends[1])!) n++;
    return n;
  }
  let best = crossings();
  // Alternate barycentric sweeps and retain only arrangements that improve the drawing.
  let saved = sides.map((side) => [...side]);
  for (let pass = 0; pass < 8 && best; pass++) {
    const j = 1 - (pass % 2),
      other = order(1 - j);
    const centers = new Map(
      sides[j].map((name) => {
        const links = edges.filter((e) => e.ends[j] === name);
        return [name, links.reduce((sum, e) => sum + other.get(e.ends[1 - j])!, 0) / links.length];
      }),
    );
    sides[j].sort((a, b) => centers.get(a)! - centers.get(b)!);
    const score = crossings();
    if (score < best) {
      best = score;
      saved = sides.map((side) => [...side]);
    }
  }
  const ports = [new Map<string, number>(), new Map<string, number>()];
  const nodes = saved.map((side, j) => {
    let y = 0;
    return side.map((name) => {
      const links = edges
        .filter((e) => e.ends[j] === name)
        .sort((a, b) => saved[1 - j].indexOf(a.ends[1 - j]) - saved[1 - j].indexOf(b.ends[1 - j]));
      const height = links.length * 22 + 22;
      links.forEach((e, i) => ports[j].set(e.r.key, y + 22 + i * 22));
      const center = y + height / 2;
      y += height;
      return { name, center, height, count: links.reduce((sum, e) => sum + e.r.n, 0) };
    });
  });
  const heights = nodes.map((side) => side.reduce((sum, node) => sum + node.height, 0));
  const height = Math.max(...heights);
  const shift = heights.map((h) => (height - h) / 2);
  return { edges, nodes, ports, height, shift };
}
export function Flow({ rows, pick, active, unit = '次' }: Props & { unit?: '次' | '会话' }) {
  const [hover, setHover] = useState('');
  const { edges, nodes, ports, height, shift } = useMemo(() => layoutFlow(rows), [rows]);
  if (!rows.some((r) => r.n)) return <p>暂无跨路径记录</p>;
  const focus = edges.find((e) => e.r.key === (hover || active));
  const hint = (r: Row) => r.label + ' · ' + r.n + ' ' + unit + (r.contacts ? ' · 含联系事件' : '');
  return (
    <>
      <div className="vc-scroll">
        <div className="vc-sankey">
          <div>上一页</div>
          <div>{unit === '次' ? '跳转次数' : '会话数'}</div>
          <div>下一页</div>
          {nodes.map((side, j) => (
            <div key={j} style={{ gridColumn: j ? 3 : 1, gridRow: 2, position: 'relative' }}>
              {side.map((node) => (
                <div
                  key={node.name}
                  className="vc-node"
                  title={node.name + ' · ' + node.count}
                  style={{
                    top: node.center + shift[j],
                    height: node.height - 12,
                    opacity: focus && focus.ends[j] !== node.name ? 0.36 : 1,
                  }}
                >
                  {flowName(node.name)}
                  <b>{node.count}</b>
                </div>
              ))}
            </div>
          ))}
          <svg width="280" height={height} style={{ gridColumn: 2, gridRow: 2 }}>
            {edges.map(({ r }) => {
              const y = ports[0].get(r.key)! + shift[0],
                z = ports[1].get(r.key)! + shift[1];
              const d = 'M0 ' + y + ' C136 ' + y + ' 136 ' + z + ' 272 ' + z;
              const width = Math.min(6, 1.5 + Math.log2(Math.max(1, r.n)));
              return (
                <g
                  key={r.key}
                  role="button"
                  tabIndex={0}
                  aria-label={hint(r)}
                  aria-pressed={active === r.key}
                  color={r.contacts ? '#12986b' : 'var(--blue)'}
                  opacity={focus ? (focus.r.key === r.key ? 1 : 0.12) : 0.82}
                  onMouseEnter={() => setHover(r.key)}
                  onMouseLeave={() => setHover('')}
                  onFocus={() => setHover(r.key)}
                  onBlur={() => setHover('')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pick(r);
                    }
                  }}
                  onClick={() => pick(r)}
                >
                  <title>{hint(r)}</title>
                  <path d={d} fill="none" stroke="transparent" strokeWidth="18" />
                  <path d={d} fill="none" stroke="currentColor" strokeWidth={width} />
                  <path d={'M270 ' + (z - 5) + ' l10 5 -10 5 Z'} fill="currentColor" />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      <div className="fine vc-flow-note">
        {focus
          ? hint(focus.r)
          : '绿色表示经过该流向的会话中有联系事件。节点数字为图中相连路径之和' +
            (unit === '会话' ? '，同一会话可能跨路径重复计入。' : '。')}
      </div>
    </>
  );
}
function ProductFunnel({
  stages,
  contacts,
  select,
}: {
  stages: number[];
  contacts: number;
  select: (i: number) => void;
}) {
  const percent = (n: number, base: number) => (base ? ((100 * n) / base).toFixed(2) + '%' : '—');
  return (
    <div className="vc-funnel">
      <div className="vc-stage fine">
        <span>产品路径漏斗</span>
        <span>会话数</span>
        <span>占全部</span>
        <span>上一步转化率</span>
      </div>
      {['进站', '浏览产品页', '浏览产品页后联系'].map((name, i) => {
        const count = stages[i];
        const share = percent(count, stages[0]);
        const rate = i ? percent(count, stages[i - 1]) : '—';
        const hint = name + ' · ' + count + ' 会话 · 占全部 ' + share + (i ? ' · 上一步转化率 ' + rate : '');
        return (
          <button
            type="button"
            className="vc-stage"
            key={name}
            disabled={!count}
            onClick={() => select(i)}
            title={hint}
            aria-label={hint}
          >
            <span>{name}</span>
            <i aria-hidden="true">
              <i style={{ width: stages[0] ? (100 * count) / stages[0] + '%' : '0%' }} />
            </i>
            <b>{count}</b>
            <span>{share}</span>
            <span>{rate}</span>
          </button>
        );
      })}
      <p className="fine">
        全部 {contacts} 个联系会话中，{stages[2]} 个在产品页或后续页面发生联系，另有 {contacts - stages[2]}{' '}
        个未经过产品页或仅在浏览产品页前联系。
      </p>
    </div>
  );
}
const Analytics = lazy(() => import('./visitor-analytics'));
export function Visual(props: React.ComponentProps<typeof Analytics>) {
  return (
    <Suspense fallback={<p className="fine">正在加载图表…</p>}>
      <Analytics {...props} />
    </Suspense>
  );
}
export function HistoryCharts({
  data: d,
  mode: m,
  filters: f,
  drill,
  metrics,
  value,
}: {
  data: Obj;
  mode: number;
  filters: Obj;
  drill: (o: Obj, mode?: number) => void;
  metrics: string[][];
  value: (r: Obj, k: string) => string;
}) {
  const rows: Row[] = d.rows.map((r: Obj, i: number) => ({
    key: m === 9 ? String(i) : r.key,
    label:
      m === 9
        ? r.entered + ' · ' + r.source
        : m === 3 && !f.country && r.key !== '未知'
          ? countryName(r.key) || r.key
          : r.key,
    n: r.sessions,
    contacts: m === 6 ? undefined : r.contacts,
    info: r.views + ' 次浏览 · 高意向 ' + r.high_intent,
  }));

  function pick({ key: k }: Row) {
    if (m === 0) drill({ start_date: k, end_date: k });
    else if (m === 2) drill({ source: k });
    else if (m === 3 && !f.country) drill({ country: k }, 3);
    else if (m === 4) drill({ landing_page: k });
    else
      drill({
        segment:
          ({ 3: 'city', 5: 'flow', 6: 'event', 7: 'hour', 8: 'quality' } as Record<number, string>)[m] +
          ':' +
          k,
      });
  }
  if ([0, 1, 2, 3, 4, 7].includes(m))
    return (
      <Visual
        mode={m}
        contactPick={m===2?r=>drill({source:r.key,segment:'quality:有联系'}):undefined}
        data={d}
        filters={f}
        drill={drill}
        metrics={metrics}
        pick={pick}
        rows={rows}
        value={value}
      />
    );
  if (!d.total.sessions) return <p>暂无匹配会话</p>;
  if (m === 9)
    return (
      <>
        {d.rows.map((r: Obj, i: number) => (
          f.wa_only ? <WhatsAppPath key={i} visit={r} overview /> :
          <details key={i} className="vc-session">
            <summary>
              {r.entered} · {r.source} · {r.device} · {r.views} 次浏览 · {r.seconds} 秒　
              {r.events.join(' · ')}
            </summary>
            {r.pages.map((p: Obj, j: number) => (
              <p key={j}>
                {p.at}　{p.path}　{p.seconds} 秒　{p.events.join(' · ')}
              </p>
            ))}
            {r.more_pages && '仅显示前十页'}
          </details>
        ))}
      </>
    );
  return (
    <>
      {m === 5 && <Flow unit="会话" rows={rows} pick={pick} />}
      {m === 6 && d.funnel && (
        <>
          <ProductFunnel
            stages={d.funnel}
            contacts={d.total.contacts}
            select={(i) => drill({ segment: 'step:' + i })}
          />
          <p className="fine">全部联系事件（不限产品路径，按会话统计，占比以全部会话为基数）</p>
        </>
      )}
      <Rank
        rows={rows}
        pick={pick}
        total={d.total.sessions}
        scaleToTotal={m === 6}
        ring={m === 2}
        source={m === 2}
      />
    </>
  );
}

export function WhatsAppPath({ visit: r, overview = false }: { visit: Obj; overview?: boolean }) {
  const positions = r.pages.flatMap((p: Obj, n: number) => p.wa_clicks ? [n + 1] : []);
  return (
    <details className={overview ? 'vc-session vh-wa-path' : 'vh-wa-path'}>
      <summary>
        {overview && <>{r.entered} · {countryName(r.country) || r.country} {r.city} · {r.source} · {r.device} ·
          {' '}{r.views} 次浏览 · {r.seconds} 秒 · WhatsApp {r.wa_minimum ? '≥' : ''}{r.wa_clicks} 次 · </>}
        {positions.length ? '第 ' + positions.join('、') + ' 页点击' : '点击页未记录'} · 查看路径
      </summary>
      <ol>
        {r.pages.map((p: Obj, n: number) => (
          <li key={n}>
            <span className="fine">{p.at} · 可见 {p.seconds} 秒</span>
            <div>{p.path}</div>
            {p.events.map((event: string) => event === 'WhatsApp'
              ? <mark key={event}>WhatsApp {p.wa_minimum ? '≥' : ''}{p.wa_clicks} 次</mark>
              : <span key={event}> {event} </span>)}
          </li>
        ))}
      </ol>
    </details>
  );
}
