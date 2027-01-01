'use client';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Play, Pause, RotateCcw, RefreshCw, MousePointer2, ScanEye, Layers, Video } from 'lucide-react';
import { request } from './data';
import { RecordedPage, type RecorderFrame, type Bounds } from './behavior-replay';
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
  targets?: [string, string, number, number, number, number][];
  rrweb?: boolean;
  capture?: string;
  encodedBytes?: number;
  limited?: boolean;
  ms: number;
  replay: boolean;
  w: number;
  h: number;
  v: number;
};
type Box = [number, number, number, number, number, number, string, string?, string?];
type Frame = Row &
  Partial<RecorderFrame> & { layout: Box[]; events: number[][]; updates: [number, [number, Box][]][] };
const today = (offset = 0) => new Date(Date.now() + 28800000 + 86400000 * offset).toISOString().slice(0, 10);
const time = (at: number) => new Date(at + 28800000).toISOString().slice(11, 19);
const clock = (ms: number) => new Date(ms).toISOString().slice(14, 19);
const pct = (n: number) => Math.round(n * 100) + '%';
const rowId = (r: Row) => r.sid + ':' + r.pid;
type Jump = { replay: boolean; focus: string; page: string };
const groupId = (r: Row) => r.path + '|' + r.device;
const modes = ['点击分布', '滚动深度', '会话回放'];
const empty: Row[] = [];

// Join only within a site and Shanghai date. Fetch frames on demand, never on a table poll.
export function useBehavior(site: string, day: string, refresh: number, enabled: boolean) {
  const [snapshot, set] = useState<{ key: string; rows: Row[] }>();
  const [error, fail] = useState('');
  const [jump, go] = useState<Jump>();
  const [tick, update] = useState(0);
  const [retry, reset] = useState(0);
  const [checks, check] = useState<Map<string, boolean>>(() => new Map());
  const report = useCallback((id: string, ok: boolean) => check((prev) => new Map(prev).set(id, ok)), []);
  const key = site + ':' + day;
  const recent = !!day && day >= today(-14) && day <= today();
  useEffect(() => {
    go(undefined);
    check(new Map());
  }, [key]);
  useEffect(() => {
    if (!enabled || !recent) return;
    let live = true;
    fail('');
    (async () => {
      const all: Row[] = [];
      let cursor = '';
      do {
        const result = await request('visitors', { action: 'behavior', site_url: site, day, cursor });
        if (!live) return;
        all.push(...result.rows);
        cursor = result.cursor;
      } while (cursor);
      set({ key, rows: all.sort((a, b) => b.at - a.at) });
    })().catch((e) => {
      if (live) fail(e.message || '行为数据读取失败');
    });
    return () => {
      live = false;
    };
  }, [enabled, recent, key, site, day, refresh, tick]);
  useEffect(() => {
    if (!enabled || day !== today()) return;
    const timer = setInterval(() => {
      if (!document.hidden) update((x) => x + 1);
    }, 120000);
    return () => clearInterval(timer);
  }, [day, enabled]);
  const rows = enabled && recent && snapshot?.key === key ? snapshot.rows : empty;
  const index = useMemo(() => {
    const byPage = new Map<string, Row>(),
      videos = new Map<string, Row>(),
      quotes = new Map<string, number>();
    for (const r of rows) {
      byPage.set(rowId(r), r);
      if (r.replay) videos.set(r.sid, r);
      const n = r.targets?.filter((t) => t[2] === 2).length;
      if (n) quotes.set(r.sid, (quotes.get(r.sid) || 0) + n);
    }
    return { byPage, videos, quotes };
  }, [rows]);
  const status = !recent ? '行为数据仅保留最近 15 天' : error || (snapshot?.key !== key ? '正在读取…' : '');
  function links(sid: string, pid?: string, close?: () => void) {
    const r = pid ? index.byPage.get(sid + ':' + pid) : index.videos.get(sid);
    if (!r) return null;
    const open = (replay: boolean) => {
      close?.();
      go({ replay, focus: replay ? r.sid : groupId(r), page: rowId(r) });
    };
    return (
      <span className="bv-inline" onClick={(e) => e.stopPropagation()}>
        {r.replay && (
          <button type="button" onClick={() => open(true)}>
            <Play size={12} />
            回放
          </button>
        )}
        {pid && (
          <>
            <button type="button" onClick={() => open(false)}>
              页面热力图
            </button>
            <span className="fine">
              {r.clicks.length} 次点击 · 到达 {pct(r.depth / 1000)}
            </span>
          </>
        )}
      </span>
    );
  }
  return {
    ...index,
    links,
    rows,
    status,
    jump,
    enabled,
    recent,
    checks,
    report,
    retry,
    refresh: () => {
      update((x) => x + 1);
      reset((x) => x + 1);
    },
  };
}

type Behavior = ReturnType<typeof useBehavior>;
function Quality({ rows, checks }: { rows: Row[]; checks: Map<string, boolean> }) {
  const tested = rows.filter((r) => r.rrweb && checks.has(rowId(r)));
  const restored = tested.filter((r) => checks.get(rowId(r))).length;
  const tracked = rows.filter((r) => r.capture);
  const attempts = tracked.filter((r) => ['started', 'ready', 'error'].includes(r.capture!));
  const stored = attempts.filter((r) => r.rrweb);
  const bytes = stored.reduce((n, r) => n + (r.encodedBytes || 0), 0);
  const count = (code: string) => tracked.filter((r) => r.capture === code).length;
  const limited = stored.filter((r) => r.limited).length;
  const missing = attempts.length - stored.length;
  return (
    <details className="bv-quality">
      <summary>
        录像质量{' '}
        <span className="fine">
          {tracked.length ? (
            <>
              {attempts.length
                ? '已收到 ' +
                  stored.length +
                  ' / ' +
                  attempts.length +
                  ' 页 · 接收率 ' +
                  pct(stored.length / attempts.length)
                : '暂无录像尝试'}{' '}
              · 设备降级 {count('device')} 页
            </>
          ) : (
            '暂无新版采集状态'
          )}
        </span>
        {(missing > 0 || limited > 0) && (
          <span className="ga-tag">
            未收到 {missing} · 已截断 {limited}
          </span>
        )}
      </summary>
      <div className="fine">
        <p>
          当前筛选共 {rows.length} 页 · rrweb {rows.filter((r) => r.rrweb).length} · 旧版回放{' '}
          {rows.filter((r) => r.replay && !r.rrweb).length} · 未上报状态 {rows.length - tracked.length}
        </p>
        <p>
          未抽中 {count('out')} · 网络受限 {count('network')} · 页面过大 {count('large')} · 不支持{' '}
          {count('unsupported')} · 等待空闲 {count('pending')}
        </p>
        <p>
          脚本加载失败 {count('error')} · 已启动未收到快照{' '}
          {attempts.filter((r) => r.capture !== 'error' && !r.rrweb).length} · 平均编码大小{' '}
          {stored.length ? Math.round(bytes / stored.length / 1024) + ' KiB' : '—'}
        </p>
        <p>
          本次查看 · rrweb 还原成功 {restored} 页 · 失败 {tested.length - restored}{' '}
          页。按页面最近一次打开结果计算，不检查每张图片。
        </p>
        仅统计已收到状态的页面。接收率按已保存快照数除以已启动或加载失败页数计算，进行中和短访问可能尚未传回。回放时另行检查能否还原。
      </div>
    </details>
  );
}

export function BehaviorPanel({
  site,
  day,
  data,
  visits,
}: {
  site: string;
  day: string;
  data: Behavior;
  visits: { sid?: string }[];
}) {
  const { jump, status, refresh, report } = data;
  const [mode, setMode] = useState(jump?.replay ? modes[2] : modes[0]);
  const [search, find] = useState('');
  const [focus, select] = useState(jump?.focus || ''),
    [frame, show] = useState<Frame>(),
    [error, fail] = useState('');
  const [page, step] = useState(jump?.page || '');
  const replay = mode === modes[2],
    click = mode === modes[0];
  useEffect(() => {
    if (!jump) return;
    setMode(jump.replay ? modes[2] : modes[0]);
    find('');
    select(jump.focus);
    step(jump.page);
  }, [jump]);
  const rows = useMemo(() => {
    const ids = new Set(visits.map((r) => r.sid));
    return data.rows.filter((r) => ids.has(r.sid));
  }, [visits, data.rows]);
  const groups = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      if ((replay && !r.replay) || !r.path.toLowerCase().includes(search.trim().toLowerCase())) continue;
      const k = replay ? r.sid : groupId(r);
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
  }, [replay, click, rows, search]);
  const [more, expand] = useState(50);
  const group = groups.find((g) => g.key === focus) || groups[0];
  useEffect(() => {
    const index = groups.findIndex((g) => g.key === focus);
    if (index >= more) expand(index + 1);
  }, [groups, focus, more]);
  useEffect(() => expand(50), [search, mode, jump]);
  const items = group?.items;
  const selected =
    items &&
    (replay
      ? items.find((r) => rowId(r) === page) || items[0]
      : items
          .slice()
          .reverse()
          .find((r) => r.replay));
  const selectedId = selected && rowId(selected);
  const restored = useCallback(
    (ok: boolean) => {
      if (selectedId) report(selectedId, ok);
    },
    [report, selectedId],
  );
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
          if (live) {
            fail(e.message);
            restored(false);
          }
        });
    return () => {
      live = false;
    };
  }, [site, sid, pid, day, data.retry, restored]);
  const current = frame && frame.pid === pid && frame.sid === sid ? frame : undefined;
  return (
    <section className="stack bv-report">
      <div className="bv-bar">
        <Seg
          options={modes}
          value={mode}
          onChange={(v) => {
            if (replay || v === modes[2]) {
              select('');
              step('');
            }
            setMode(v);
          }}
          aria="页面行为"
        />
        <span className="fine">
          当前筛选 · {visits.length} 条会话 · {day}
        </span>
        <div className="bv-flex" />
        <input
          type="search"
          aria-label="页面路径"
          placeholder="搜索页面路径…"
          value={search}
          onChange={(e) => {
            find(e.target.value);
            select('');
            step('');
          }}
        />
        <Btn aria-label="刷新行为数据" title="刷新行为数据" onClick={refresh}>
          <RefreshCw size={15} />
        </Btn>
      </div>
      {!status && (
        <>
          <Quality rows={rows} checks={data.checks} />
          {!replay && group && <Actions rows={groups.flatMap((g) => g.items)} />}
        </>
      )}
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
            {!replay && (
              <div className="fine">
                页面汇总 · {items.length} 次浏览 · {new Set(items.map((r) => r.sid)).size} 条会话
              </div>
            )}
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
              current.rr ? (
                <RecordedPage onRestore={restored} key={rowId(current)} frame={current as RecorderFrame} />
              ) : (
                <Player key={rowId(current)} frame={current} />
              )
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
          ? '新录像使用 rrweb 还原公开页面变化，旧录像按图文布局回放。表单、聊天、账户和结账内容不录制。'
          : '按页面和设备分组。底图来自抽样快照，无法匹配的元素使用点击坐标。悬浮入口以首屏位置示意。'}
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
function Actions({ rows }: { rows: Row[] }) {
  const tracked = rows.filter((r) => r.targets);
  const stats = [1, 2].map((kind) => {
    let clicks = 0;
    const sessions = new Set<string>();
    for (const r of tracked)
      for (const t of r.targets!)
        if (t[2] === kind) {
          clicks++;
          sessions.add(r.sid);
        }
    return { clicks, count: sessions.size };
  });
  if (!tracked.length) return <div className="fine">该时段暂无元素统计，历史记录仍可查看坐标。</div>;
  return (
    <div>
      <div className="bv-actions">
        {stats.map((s, i) => (
          <div key={i}>
            <span className="fine">{i ? '询价按钮' : 'WhatsApp'} · 点击</span>
            <strong>{s.clicks}</strong>
            <span className="fine">{s.count} 个会话</span>
          </div>
        ))}
      </div>
      <div className="fine">当前筛选范围 · 仅统计 V2 点击，同一会话去重。点击不代表实际询盘。</div>
    </div>
  );
}
function Maps({ rows, frame, click, count }: { rows: Row[]; frame?: Frame; click: boolean; count: number }) {
  const r = frame || rows[0];
  const [key, pick] = useState('');
  const [bounds, anchors] = useState<Bounds>(new Map());
  const ranked = useMemo(() => {
    const by = new Map<string, { key: string; title: string; hits: number; sessions: Set<string> }>();
    for (const row of rows)
      for (const [k, title, kind] of row.targets || []) {
        const data = by.get(k) || {
          key: k,
          title: kind === 1 ? 'WhatsApp' : kind === 2 ? '询价' : title,
          hits: 0,
          sessions: new Set<string>(),
        };
        data.hits++;
        data.sessions.add(row.sid);
        by.set(k, data);
      }
    return [...by.values()].sort((a, b) => b.hits - a.hits);
  }, [rows]);
  const mapped = useMemo(
    () =>
      rows.map((row) => ({
        ...row,
        clicks: row.clicks.flatMap((point, i) => {
          const target = row.targets?.[i];
          if (key && target?.[0] !== key) return [];
          const box = target && bounds.get(target[0]);
          if (!target || !box) return [point];
          return [
            [
              Math.min(1000, Math.max(0, box[0] * 1000 + target[3] * box[2])),
              Math.min(1000, Math.max(0, box[1] * 1000 + target[4] * box[3])),
            ],
          ];
        }),
      })),
    [rows, bounds, key],
  );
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
      {click && ranked.length > 0 && (
        <div className="bv-elements">
          <div className="bv-bar">
            <strong>元素点击排行</strong>
            <span className="bv-flex" />
            <Btn onClick={() => pick('')} aria-pressed={!key}>
              全部点击
            </Btn>
          </div>
          <div>
            {ranked.map((el, i) => (
              <button
                type="button"
                key={el.key}
                aria-pressed={key === el.key}
                onClick={() => pick(el.key === key ? '' : el.key)}
              >
                <span className="fine">{i + 1}</span>
                <b>{el.title}</b>
                <small>#{el.key.slice(-4)}</small>
                <span>{el.hits} 次</span>
                <span className="fine">{el.sessions.size} 个会话</span>
              </button>
            ))}
          </div>
        </div>
      )}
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
          {frame &&
            (frame.rr ? (
              <RecordedPage frame={frame as RecorderFrame} anchors={anchors} />
            ) : (
              <Sheet frame={frame} boxes={frame.layout} />
            ))}
          {click ? (
            <Density rows={mapped} ratio={r.h / r.w} opacity={opacity} />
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
