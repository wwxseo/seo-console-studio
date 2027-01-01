'use client';
import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react';
import { Play, Pause, RotateCcw, RefreshCw, MousePointer2, ScanEye, Layers, Video } from 'lucide-react';
import { request, useWork } from './data';
import { Btn, Seg } from './ui';

type Row = {
  sid: string;
  pid: string;
  path: string;
  at: number;
  source: string;
  device: string;
  country: string;
  depth: number;
  clicks: number[][];
  ms: number;
  replay: boolean;
  w: number;
  h: number;
  v: number;
};
type Box = [number, number, number, number, number, number, string, string?, string?];
type Frame = Row & { layout: Box[]; events: number[][]; updates: [number, [number, Box][]][] };
const today = (offset = 0) => new Date(Date.now() + 28800000 + 86400000 * offset).toISOString().slice(0, 10);
const time = (at: number) => new Date(at + 28800000).toISOString().slice(11, 19);
const clock = (ms: number) => new Date(ms).toISOString().slice(14, 19);
const pct = (n: number) => Math.round(n * 100) + '%';
const rowId = (r: Row) => r.sid + ':' + r.pid;
const modes = ['实时访客', '访客录像', '点击热力图', '滚动热力图'];

export function BehaviorTabs({ site, children }: { site: string; children: ReactNode }) {
  const [mode, set] = useState(modes[0]);
  const { user } = useWork();
  if (user?.reader) return <>{children}</>;
  return (
    <div className="stack">
      <div className="bv-tabs">
        <Seg options={modes} value={mode} onChange={set} aria="访客分析" />
      </div>
      {mode === modes[0] ? children : <Workspace site={site} mode={mode} />}
    </div>
  );
}
function Workspace({ site, mode }: { site: string; mode: string }) {
  const [day, setDay] = useState(today()),
    [reload, refresh] = useState(0);
  const [rows, save] = useState<Row[]>([]),
    [status, setStatus] = useState('正在读取…');
  const [search, find] = useState(''),
    [device, filter] = useState(''),
    [source, channel] = useState('');
  const [focus, select] = useState(''),
    [frame, show] = useState<Frame>(),
    [error, fail] = useState('');
  const replay = mode === modes[1],
    click = mode === modes[2];
  useEffect(() => {
    let live = true;
    save([]);
    setStatus('正在读取…');
    select('');
    (async () => {
      const all: Row[] = [];
      let cursor = '';
      do {
        const result = await request('visitors', { action: 'behavior', site_url: site, day, cursor });
        if (!live) return;
        all.push(...result.rows);
        cursor = result.cursor;
        if (!all.length && !result.enabled) {
          setStatus('当前站点未启用访客接收');
          return;
        }
      } while (cursor);
      save(all.sort((a, b) => b.at - a.at));
      setStatus('');
    })().catch((e) => {
      if (live) setStatus(e.message);
    });
    return () => {
      live = false;
    };
  }, [site, day, reload]);
  const groups = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      if (
        (replay && !r.replay) ||
        (device && device !== r.device) ||
        (source && source !== r.source) ||
        !r.path.toLowerCase().includes(search.trim().toLowerCase())
      )
        continue;
      const k = replay ? r.sid : r.path + '|' + r.device;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r);
    }
    return [...groups]
      .map(([key, items]) => ({
        key,
        items: items.reverse(),
        hits: items.reduce((n, r) => n + r.clicks.length, 0),
      }))
      .sort((a, b) => (replay ? 0 : click ? b.hits - a.hits : b.items.length - a.items.length));
  }, [replay, click, device, source, rows, search]);
  const [more, expand] = useState(50);
  const group = groups.find((g) => g.key === focus) || groups[0];
  const [page, step] = useState('');
  const items = group?.items;
  const selected =
    items &&
    (replay
      ? items.find((r) => rowId(r) === page) || items[0]
      : items
          .slice()
          .reverse()
          .find((r) => r.replay));
  const sid = selected?.sid,
    pid = selected?.pid;
  useEffect(() => {
    let live = true;
    show(undefined);
    fail('');
    if (sid && pid)
      request('visitors', { action: 'replay', site_url: site, day, sid, pid })
        .then((f) => {
          if (live) show(f);
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
    return () => {
      live = false;
    };
  }, [site, sid, pid, day, reload]);
  const current = frame && frame.pid === pid && frame.sid === sid ? frame : undefined;
  return (
    <section className="panel p20 stack bv-report">
      <div className="bv-bar">
        <strong>{mode}</strong>
        <span className="fine">上海时间 · 最近 15 天</span>
        <div className="bv-flex" />
        <input
          type="date"
          aria-label="选择日期"
          min={today(-14)}
          max={today()}
          value={day}
          onChange={(e) => {
            if (e.target.value) setDay(e.target.value);
          }}
        />
        <select value={device} onChange={(e) => filter(e.target.value)} aria-label="设备">
          <option value="">全部设备</option>
          {Array.from(new Set(rows.map((r) => r.device))).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select value={source} onChange={(e) => channel(e.target.value)} aria-label="来源">
          <option value="">全部来源</option>
          {Array.from(new Set(rows.map((r) => r.source))).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          type="search"
          aria-label="页面路径"
          placeholder="搜索页面路径…"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <Btn aria-label="刷新" title="刷新" onClick={() => refresh((x) => x + 1)}>
          <RefreshCw size={15} />
        </Btn>
      </div>
      {status || !group ? (
        <div className="bv-empty" role="status">
          {replay ? <Video /> : <Layers />}
          <strong>{status || (rows.length ? '当前条件下暂无匹配数据' : '当天暂无行为数据')}</strong>
          <span>
            {replay
              ? '访客录像按会话抽样约 20%，只显示已收到的公开页面记录。'
              : '页面有符合条件的新访问后，点击和滚动数据会在这里显示。'}
          </span>
        </div>
      ) : (
        <div className="bv-grid">
          <aside>
            <div className="bv-bar fine">
              {replay ? groups.length + ' 个会话' : groups.length + ' 组页面与设备'}
            </div>
            {groups.slice(0, more).map((g) => {
              const r = g.items[0];
              return (
                <button
                  key={g.key}
                  type="button"
                  aria-pressed={g.key === group.key}
                  onClick={() => {
                    select(g.key);
                    step('');
                  }}
                >
                  <span className="bv-bar">
                    {replay ? (
                      <>
                        <Video size={14} />
                        <b>{time(r.at)}</b>
                        <span>{r.country}</span>
                      </>
                    ) : (
                      <>
                        <ScanEye size={14} />
                        <b>{g.items.length} 次浏览</b>
                      </>
                    )}
                    <span className="bv-flex" />
                    {r.device}
                  </span>
                  <span className="bv-path" title={r.path}>
                    {r.path}
                  </span>
                  <span className="fine">
                    {replay ? r.source + ' · ' + g.items.length + ' 页 · ' : ''}
                    {g.hits} 次点击
                  </span>
                </button>
              );
            })}
            {more < groups.length && <Btn onClick={() => expand(more + 50)}>显示更多</Btn>}
          </aside>
          <div className="bv-detail stack">
            {replay && selected && (
              <div className="bv-bar">
                <span className="fine">访问路径</span>
                <select
                  className="bv-flex"
                  aria-label="访问路径"
                  value={rowId(selected)}
                  onChange={(e) => step(e.target.value)}
                >
                  {items.map((r, i) => (
                    <option key={rowId(r)} value={rowId(r)}>
                      {i + 1} · {time(r.at)} · {r.path}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {error ? (
              <div role="alert">{error}</div>
            ) : selected && !current ? (
              <div className="bv-empty">正在加载页面…</div>
            ) : replay && current ? (
              <Player key={rowId(current)} frame={current} />
            ) : (
              !replay && (
                <Maps key={group.key + mode} rows={items} frame={current} click={click} count={group.hits} />
              )
            )}
          </div>
        </div>
      )}
      <div className="fine">
        {replay
          ? '根据公开页面的图文、布局和操作事件重建。表单、聊天、账户和结账内容不录制。'
          : '按页面和设备分组，坐标按页面比例归一。底图取自该组近期样本，页面改版可能产生偏移。'}
      </div>
    </section>
  );
}

function Sheet({ frame, boxes }: { frame: Row; boxes: Box[] }) {
  return (
    <div aria-hidden className="bv-sheet">
      {boxes.map(([k, x, y, w, h, font, content, ink, bg], i) => (
        <div
          key={i}
          style={{
            left: (100 * x) / frame.w + '%',
            top: (100 * y) / frame.h + '%',
            width: (100 * w) / frame.w + '%',
            height: (100 * h) / frame.h + '%',
            fontSize: (100 * font) / frame.w + 'cqw',
            fontWeight: k === 2 || k === 3 ? 600 : 400,
            color: ink || (k === 3 ? 'white' : '#252627'),
            background: bg || (k === 3 ? '#222' : 'transparent'),
            textAlign: k === 3 ? 'center' : 'start',
          }}
        >
          {k === 1 ? (
            <img
              src={'https://cdn.shopify.com/s/files/1/' + content + '?width=720'}
              referrerPolicy="no-referrer"
              loading="lazy"
              alt=""
            />
          ) : (
            content
          )}
        </div>
      ))}
    </div>
  );
}
function Player({ frame: f }: { frame: Frame }) {
  const [t, seek] = useState(0),
    [playing, play] = useState(false),
    [speed, setSpeed] = useState(1),
    [skip, toggle] = useState(true);
  const elapsed = useRef(0);
  const to = (v: number) => {
    elapsed.current = v;
    seek(v);
  };
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      let next = elapsed.current + (now - last) * speed;
      last = now;
      const point = f.events.find((e) => e[0] >= elapsed.current);
      if (skip && point && point[0] - next > 3000) next = point[0] - 450;
      if (skip && !point && f.ms - next > 3000) next = f.ms - 450;
      if (next >= f.ms) {
        to(f.ms);
        play(false);
      } else to(next);
    }, 40);
    return () => clearInterval(timer);
  }, [playing, speed, skip, f]);
  let y = 0,
    pointer: number[] | undefined,
    ring: number[] | undefined;
  for (const event of f.events) {
    if (event[0] > t) break;
    if (!event[1]) y = event[3];
    else pointer = event;
    if (event[1] === 2 && t - event[0] < 650) ring = event;
  }
  const boxes = f.layout.slice();
  for (const [at, diff] of f.updates) if (t >= at) for (const [n, box] of diff) boxes[n] = box;
  return (
    <>
      <div className="bv-bar fine">
        {f.device} · {f.w} × {f.v} · {f.source}
        <div className="bv-flex" />
        {f.clicks.length} 次点击 · 到达 {pct(f.depth / 1000)}
      </div>
      <div className="bv-stage">
        <div
          className="bv-window"
          style={{ aspectRatio: f.w + '/' + f.v, maxWidth: Math.min(1100, (535 * f.w) / f.v) }}
        >
          <div
            className="bv-paper"
            style={{ aspectRatio: f.w + '/' + f.h, transform: 'translateY(-' + (100 * y) / f.h + '%)' }}
          >
            <Sheet frame={f} boxes={boxes} />
            {ring && (
              <span
                className="bv-ring"
                style={{ left: (100 * ring[2]) / f.w + '%', top: (100 * ring[3]) / f.h + '%' }}
              />
            )}
            {pointer && (
              <MousePointer2
                size={20}
                fill="#1d64fc"
                color="white"
                style={{
                  position: 'absolute',
                  left: (100 * pointer[2]) / f.w + '%',
                  top: (100 * pointer[3]) / f.h + '%',
                }}
              />
            )}
          </div>
        </div>
      </div>
      <div className="bv-bar">
        <Btn
          primary
          aria-label={playing ? '暂停' : '播放'}
          onClick={() => {
            if (t >= f.ms) to(0);
            play(!playing);
          }}
        >
          {playing ? <Pause size={15} /> : t >= f.ms ? <RotateCcw size={15} /> : <Play size={15} />}
        </Btn>
        <span>
          {clock(t)} / {clock(f.ms)}
        </span>
        <input
          className="bv-flex"
          aria-label="播放进度"
          type="range"
          min={0}
          max={f.ms}
          step={1}
          value={Math.round(t)}
          onChange={(e) => to(+e.target.value)}
        />
        <select aria-label="播放速度" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
          {[0.5, 1, 2, 4].map((n) => (
            <option value={n} key={n}>
              {n}×
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={skip} onChange={(e) => toggle(e.target.checked)} /> 跳过空闲
        </label>
      </div>
    </>
  );
}
function Maps({ rows, frame, click, count }: { rows: Row[]; frame?: Frame; click: boolean; count: number }) {
  const r = frame || rows[0];
  const [opacity, change] = useState(72);
  const reach = (n: number) => rows.filter((v) => v.depth >= n * 10).length / rows.length;
  const max = rows.reduce((n, v) => n + v.depth, 0) / rows.length / 1000;
  const gradient =
    'linear-gradient(to bottom,' +
    Array.from(
      { length: 101 },
      (_, i) => 'hsl(' + Math.round(225 - 222 * reach(i)) + ' 96% 55%) ' + i + '%',
    ).join(',') +
    ')';
  return (
    <>
      <div style={{ overflowWrap: 'anywhere' }}>
        <b>{r.path}</b>
      </div>
      <div className="bv-bar">
        {r.device} · {rows.length} 次浏览 · {click ? count + ' 次点击' : '平均到达 ' + pct(max)}
        <div className="bv-flex" />
        <span className="fine">低</span>
        <i className="bv-scale" />
        <span className="fine">高</span>
        <input
          aria-label="热力图透明度"
          type="range"
          min={0}
          max={100}
          value={opacity}
          onChange={(e) => change(+e.target.value)}
        />
      </div>
      {!click && (
        <div className="bv-bar bv-depths">
          {[25, 50, 75, 90, 100].map((n) => (
            <span key={n} className="bv-flex">
              <span className="fine">{n}% 深度　</span>
              <b>{pct(reach(n))}</b>
            </span>
          ))}
        </div>
      )}
      {!frame && <div className="fine">暂无该组页面底图，按页面比例显示分布。</div>}
      {click && !count && <div className="fine">该组尚未记录到点击。</div>}
      <div className="bv-stage bv-map">
        <div
          className="bv-paper"
          style={{ aspectRatio: r.w + '/' + r.h, maxWidth: Math.min(r.w, (18500 * r.w) / r.h) }}
        >
          {frame && <Sheet frame={frame} boxes={frame.layout} />}
          {click ? (
            <Density rows={rows} ratio={r.h / r.w} opacity={opacity} />
          ) : (
            <div className="bv-overlay" style={{ background: gradient, opacity: opacity / 100 }} />
          )}
          {[25, 50, 75, 90].map((n) => (
            <div key={n} className="bv-line" style={{ top: n + '%' }}>
              <span>
                {n}%{!click && ' · ' + pct(reach(n)) + ' 到达'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
function Density({ rows, ratio, opacity }: { rows: Row[]; ratio: number; opacity: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    const w = (canvas.width = 320),
      h = (canvas.height = Math.max(10, Math.min(6000, Math.round(w * ratio))));
    const bins = new Map<number, number>();
    for (const row of rows)
      for (const [x, y] of row.clicks) {
        const k = Math.floor((y * h) / 4000) * 100 + Math.floor((x * w) / 4000);
        bins.set(k, (bins.get(k) || 0) + 1);
      }
    let peak = 1;
    bins.forEach((n) => (peak = Math.max(n, peak)));
    bins.forEach((n, k) => {
      const x = (k % 100) * 4 + 2,
        y = Math.floor(k / 100) * 4 + 2;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 15);
      grad.addColorStop(0, 'rgba(0,0,0,' + Math.sqrt(n / peak) + ')');
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.fillRect(x - 15, y - 15, 30, 30);
    });
    const map = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < map.data.length; i += 4) {
      const a = map.data[i + 3] / 255;
      if (!a) continue;
      map.data[i] = 255 * Math.min(1, Math.max(0, 4 * a - 2));
      map.data[i + 1] = 255 * Math.min(1, 4 * a, 4 * (1 - a));
      map.data[i + 2] = 255 * Math.max(0, Math.min(1, 2 - 4 * a));
      map.data[i + 3] = 255 * Math.min(1, 3 * a);
    }
    ctx.putImageData(map, 0, 0);
  }, [rows, ratio]);
  return <canvas ref={ref} className="bv-overlay" aria-label="点击密度" style={{ opacity: opacity / 100 }} />;
}
