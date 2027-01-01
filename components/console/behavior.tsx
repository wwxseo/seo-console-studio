'use client';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Play, Pause, RotateCcw, RefreshCw, MousePointer2, ScanEye, Layers } from 'lucide-react';
import { request } from './data';
import { pageGroup as groupId, chooseBackdrop, participantIds, type Drill } from './visitor-metrics';
import { RecordedPage, type RecorderFrame, type Bounds } from './behavior-replay';
import { Btn } from './ui';
import { mapY, type Signals } from './behavior-stats';

export type Row = {
  signals?: Signals;
  seq?: number;
  updatedAt?: number;
  ended?: boolean;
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
  revision?: number;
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

const empty: Row[] = [];

// Join only within a site and Shanghai date. Fetch frames on demand, never on a table poll.
export function useBehavior(
  site: string,
  day: string,
  refresh: number,
  enabled: boolean,
  navigate: (sid: string, pid: string, group: string) => void,
) {
  const [snapshot, set] = useState<{ key: string; rows: Row[] }>();
  const [error, fail] = useState('');

  const [tick, update] = useState(0);
  const [retry, reset] = useState(0);
  const [checks, check] = useState<Map<string, boolean>>(() => new Map());
  const report = useCallback((id: string, ok: boolean) => check((prev) => new Map(prev).set(id, ok)), []);
  const key = site + ':' + day;
  const recent = !!day && day >= today(-14) && day <= today();
  useEffect(() => {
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
      set({ key, rows: [...new Map(all.map((r) => [rowId(r), r])).values()].sort((a, b) => b.at - a.at) });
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
      if (r.replay && !videos.has(r.sid)) videos.set(r.sid, r);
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
      if (!replay) close?.();
      navigate(r.sid, r.pid, replay ? '' : groupId(r));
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
export function Quality({ rows, checks }: { rows: Row[]; checks: Map<string, boolean> }) {
  const tested = rows.filter((r) => r.rrweb && checks.has(rowId(r)));
  const restored = tested.filter((r) => checks.get(rowId(r))).length;
  const tracked = rows.filter((r) => r.capture);
  const attempts = tracked.filter((r) =>
    ['started', 'ready', 'error', 'oversize', 'encode'].includes(r.capture!),
  );
  const stored = attempts.filter((r) => r.rrweb);
  const bytes = stored.reduce((n, r) => n + (r.encodedBytes || 0), 0);
  const count = (code: string) => tracked.filter((r) => r.capture === code).length;
  const limited = stored.filter((r) => r.limited).length;
  const missing = attempts.length - stored.length;
  const devices = new Map<string, Row[]>();
  for (const row of rows) {
    const key =
      row.device + ' · ' + (row.path.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i)?.[1] || '默认语言');
    const subset = devices.get(key) || [];
    subset.push(row);
    devices.set(key, subset);
  }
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
          {attempts.filter((r) => ['started', 'ready'].includes(r.capture!) && !r.rrweb).length} ·
          平均编码大小 {stored.length ? Math.round(bytes / stored.length / 1024) + ' KiB' : '—'}
        </p>
        <p>
          本次查看 · rrweb 结构已加载 {restored} 页 · 失败 {tested.length - restored}{' '}
          页。按页面最近一次打开结果计算，不检查每张图片。
        </p>
        <p>
          快照过大 {count('oversize')} · 编码异常 {count('encode')} · 有快照的会话{' '}
          {new Set(stored.map((r) => r.sid)).size}
        </p>
        <details>
          <summary>按设备和语言核对接收情况</summary>
          {[...devices].map(([key, subset]) => (
            <p key={key}>
              {key} · 上报 {subset.length} 页 · 新版快照 {subset.filter((r) => r.rrweb).length} 页 · 未抽中{' '}
              {subset.filter((r) => r.capture === 'out').length} 页 · 无状态{' '}
              {subset.filter((r) => !r.capture).length} 页
            </p>
          ))}
        </details>
        仅统计已收到状态的页面。接收率按已保存快照数除以已启动或加载失败页数计算，进行中和短访问可能尚未传回。回放时另行检查能否还原。
      </div>
    </details>
  );
}

type FrameProps = { site: string; day: string; data: Behavior };
function useFrame({ site, day, data }: FrameProps, selected?: Row) {
  const [frame, show] = useState<Frame>(),
    [error, fail] = useState('');
  const { report } = data;
  const selectedId = selected && rowId(selected);
  const restored = useCallback(
    (ok: boolean) => {
      if (selectedId) report(selectedId, ok);
    },
    [report, selectedId],
  );
  const sid = selected?.sid,
    pid = selected?.pid;
  const revision = selected?.revision;
  useEffect(() => {
    let live = true;
    show(undefined);
    fail('');
    if (sid && pid)
      request('visitors', { action: 'replay', site_url: site, day, sid, pid })
        .then((f) => {
          if (!live) return;
          if (f.sid !== sid || f.pid !== pid || f.revision !== revision)
            throw new Error('页面版本已变化，请刷新行为数据');
          show(f);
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
  }, [site, sid, pid, day, revision, data.retry, restored]);
  const current =
    frame && frame.pid === pid && frame.sid === sid && frame.revision === revision ? frame : undefined;

  return { current, error, restored };
}
export function SessionReplay({
  sid,
  pid,
  online,
  close,
  ...props
}: FrameProps & { sid: string; pid: string; online?: boolean; close: () => void }) {
  const rows = props.data.rows.filter((r) => r.sid === sid && r.replay).reverse();
  const [page, step] = useState(pid);
  const selected = rows.find((r) => r.pid === page);
  const { current, error, restored } = useFrame(props, selected);
  const [live, follow] = useState(false);
  const { site, day } = props;
  const watch = useCallback(
    (afterSeq: number) =>
      request('visitors', { action: 'replay', site_url: site, day, sid, pid: page, afterSeq }),
    [site, day, sid, page],
  );
  const eligible =
    online &&
    pid === page &&
    current?.signals &&
    current.rr &&
    !current.ended &&
    !current.limited &&
    current.seq &&
    day === today();
  const holder = useRef<HTMLElement>(null);
  useEffect(() => {
    holder.current?.scrollIntoView({ block: 'nearest' });
  }, [pid]);
  return (
    <section ref={holder} className="stack bv-report">
      <div className="bv-bar">
        <strong>会话回放</strong>
        <span className="bv-flex" />
        {eligible ? (
          <Btn
            primary={!live}
            onClick={() => {
              if (live) props.data.refresh();
              follow(!live);
            }}
          >
            {live ? '停止跟看' : '跟看在线访客'}
          </Btn>
        ) : null}
        <Btn onClick={close}>收起回放</Btn>
      </div>
      <select
        className="textctl"
        aria-label="回放页面"
        value={page}
        onChange={(e) => {
          follow(false);
          step(e.target.value);
        }}
      >
        {rows.map((r) => (
          <option key={r.pid} value={r.pid}>
            {time(r.at)} · {r.path}
          </option>
        ))}
      </select>
      {!selected ? (
        <div>当前页面没有可用回放</div>
      ) : error ? (
        <div role="alert">{error}</div>
      ) : !current ? (
        <div>正在加载页面…</div>
      ) : current.rr ? (
        <RecordedPage
          key={rowId(current) + (eligible && live ? 'live' : 'record')}
          frame={current as RecorderFrame}
          onRestore={restored}
          follow={eligible && live ? watch : undefined}
        />
      ) : (
        <>
          <span className="fine">旧版图文示意 · 布局和字体仅供参考</span>
          <Player key={rowId(current)} frame={current} />
        </>
      )}
    </section>
  );
}
export function BehaviorPanel({
  visits,
  initial,
  drill,
  mode,
  reset,
  ...props
}: FrameProps & {
  mode: string;
  reset: () => void;
  visits: { sid?: string }[];
  initial: string;
  drill: Drill;
}) {
  const { data, day } = props;
  const { status, refresh } = data;
  const [search, find] = useState('');
  const [focus, select] = useState(initial),
    [more, expand] = useState(35);
  const motion = mode === '鼠标移动';
  const click = motion || mode === '点击热力图';
  const rows = useMemo(() => {
    const ids = new Set(visits.map((v) => v.sid));
    const selected = data.rows.filter((r) => ids.has(r.sid));
    return motion
      ? selected
          .filter((r) => r.signals?.moves.length)
          .map((r) => ({ ...r, clicks: r.signals!.moves, targets: undefined }))
      : selected;
  }, [visits, data.rows, motion]);
  const groups = useMemo(() => {
    const by = new Map<string, Row[]>();
    for (const r of rows) {
      if (!r.path.toLowerCase().includes(search.trim().toLowerCase())) continue;
      const id = groupId(r);
      if (!by.has(id)) by.set(id, []);
      by.get(id)!.push(r);
    }
    return [...by]
      .map(([key, items]) => ({ key, items, hits: items.reduce((n, r) => n + r.clicks.length, 0) }))
      .sort((a, b) => (click ? b.hits - a.hits : b.items.length - a.items.length));
  }, [rows, search, click]);
  const group = focus ? groups.find((g) => g.key === focus) : groups[0];
  useEffect(() => {
    if (group && !focus) select(group.key);
  }, [group, focus]);
  const selected = useMemo(() => {
    if (!group) return;
    const own = chooseBackdrop(group.items);
    // Use the same day's matching public layout as a reference. Never mix its clicks into the selection.
    if (own || !group.items[0].revision) return own;
    return chooseBackdrop(data.rows.filter((row) => row.rrweb && groupId(row) === group.key));
  }, [group, data.rows]);
  const { current, error, restored } = useFrame(props, selected);
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!initial) return;
    select(initial);
    find('');
  }, [initial]);
  useEffect(() => {
    const i = groups.findIndex((g) => g.key === focus);
    if (i >= more) expand(i + 1);
  }, [groups, focus, more]);
  useEffect(() => {
    if (initial && active.current)
      active.current.parentElement!.scrollTop =
        active.current.offsetTop - active.current.parentElement!.offsetTop;
  }, [initial, more, !!group]);
  return (
    <section className="stack bv-report">
      <div className="bv-bar">
        <span className="fine">
          {day} · {visits.length} 条会话中 {new Set(rows.map((r) => r.sid)).size}{' '}
          {motion ? '条有鼠标移动采样 · 仅抽样电脑，移动位置不代表注视' : '条有行为数据 · 包含未录像的访问'}
        </span>
        <span className="bv-flex" />
        <input
          type="search"
          className="textctl"
          aria-label="页面路径"
          placeholder="搜索页面路径…"
          value={search}
          onChange={(e) => {
            reset();
            find(e.target.value);
            select('');
            expand(35);
          }}
        />
        <Btn aria-label="刷新行为数据" onClick={refresh}>
          <RefreshCw size={15} />
        </Btn>
      </div>
      {status || !group ? (
        <div className="bv-empty" role="status">
          <Layers />
          {status ||
            (rows.length
              ? '当前条件下暂无匹配数据'
              : motion
                ? '当天暂无鼠标移动样本，需使用新版采集脚本且访客通过录像抽样。'
                : '当天暂无行为数据')}
          {focus && <Btn onClick={() => select('')}>查看全部页面</Btn>}
        </div>
      ) : (
        <div className="bv-grid">
          <aside>
            <div className="bv-bar fine">{groups.length} 组页面与布局</div>
            {groups.slice(0, more).map((g) => {
              const r = g.items[0],
                widths = g.items.map((i) => i.w);
              return (
                <button
                  key={g.key}
                  type="button"
                  ref={group === g ? active : undefined}
                  aria-pressed={group === g}
                  onClick={() => {
                    reset();
                    select(g.key);
                  }}
                >
                  <span className="bv-bar">
                    <ScanEye size={14} />
                    <b>{g.items.length} 次浏览</b>
                    <span className="bv-flex" />
                    {r.device}
                  </span>
                  <span className="bv-path" title={r.path}>
                    {r.path}
                  </span>
                  <span className="fine">
                    {g.hits} {motion ? '个采样点' : '次点击'} · {Math.min(...widths)}
                    {Math.max(...widths) !== Math.min(...widths) ? '–' + Math.max(...widths) : ''} px ·{' '}
                    {r.revision === undefined
                      ? '旧版'
                      : r.revision
                        ? '#' + r.revision.toString(16).slice(-5)
                        : '未识别'}
                  </span>
                </button>
              );
            })}
            {more < groups.length && <Btn onClick={() => expand(more + 50)}>显示更多</Btn>}
          </aside>
          <div className="bv-detail stack">
            <div className="bv-bar">
              <strong>页面汇总</strong>
              {group.items.length} 次浏览 · {new Set(group.items.map((r) => r.sid)).size} 条会话
              <span className="bv-flex" />
              <Btn onClick={() => drill(group.items[0].path, participantIds(group.items, ''))}>
                查看对应访客
              </Btn>
            </div>
            {click && !motion && <Actions rows={group.items} />}
            {error && <div role="alert">{error} · 仍可查看坐标</div>}
            {selected && !current && !error ? (
              <div className="bv-empty">正在加载页面…</div>
            ) : (
              <Maps
                key={group.key + (current ? rowId(current) : '')}
                rows={group.items}
                frame={current}
                drill={drill}
                click={click}
                motion={motion}
                restored={restored}
              />
            )}
          </div>
        </div>
      )}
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
            background:
              k === 2 && bg === '#262626' ? 'transparent' : bg || (k === 3 ? '#222' : 'transparent'),
            ...(k === 2
              ? {
                  lineHeight: 1.04,
                  fontSize: (90 * font) / frame.w + 'cqw',
                  textAlign: 'center' as const,
                  textShadow: ink === '#ffffff' ? '0 1px 4px #111' : 'none',
                }
              : {}),
            textAlign: k === 3 || k === 2 ? 'center' : 'start',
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
      <div className="fine">
        本组元素覆盖 {tracked.length} / {rows.length} 次浏览 · 点击不代表实际询盘。
      </div>
    </div>
  );
}
function Maps({
  rows,
  frame,
  click,
  motion,
  drill,
  restored,
}: {
  rows: Row[];
  frame?: Frame;
  click: boolean;
  motion: boolean;
  drill: Drill;
  restored: (ok: boolean) => void;
}) {
  const r = frame || rows[0];
  const [picked, pick] = useState('');
  const [health, status] = useState('');
  const [rendered, setHeight] = useState(r.h);
  const [raw, original] = useState(false);
  const height = raw ? r.h : rendered;
  const reference = raw ? undefined : frame;
  const drift = !!frame && Math.abs(rendered - r.h) > r.h * 0.02;
  useEffect(() => setHeight(r.h), [r.h]);
  useEffect(() => {
    if (!click) pick('');
  }, [click]);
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
  const key = click && ranked.some((e) => e.key === picked) ? picked : '';
  const mapped = useMemo(
    () =>
      rows.map((row) => ({
        ...row,
        clicks: row.clicks.flatMap((point, i) => {
          const target = row.targets?.[i];
          if (key && target?.[0] !== key) return [];
          const box = !raw && target && bounds.get(target[0]);
          if (!target || !box) {
            return [
              [
                point[0],
                mapY(
                  point[1],
                  row,
                  reference,
                  height,
                  !!target?.[5],
                  target ? row.signals?.heights?.[i] : undefined,
                ),
              ],
            ];
          }
          return [
            [
              Math.min(1000, Math.max(0, box[0] * 1000 + target[3] * box[2])),
              Math.min(1000, Math.max(0, box[1] * 1000 + target[4] * box[3])),
            ],
          ];
        }),
      })),
    [rows, bounds, key, reference, height, raw],
  );
  const count = mapped.reduce((n, r) => n + r.clicks.length, 0);
  const sample = clickSample(mapped);
  const exact = raw
    ? 0
    : mapped.reduce(
        (n, r) => n + (r.targets || []).filter((t) => (!key || key === t[0]) && bounds.has(t[0])).length,
        0,
      );
  const [opacity, change] = useState(72);
  const reached = (n: number) => rows.filter((v) => v.depth >= n * 10).length;
  const reach = (n: number) => reached(n) / rows.length;
  const max = rows.reduce((n, v) => n + v.depth, 0) / rows.length / 1000;
  const position = (n: number) => mapY(n * 10, r, reference, height) / 10;
  const gradient =
    'linear-gradient(to bottom,' +
    Array.from(
      { length: 101 },
      (_, i) => 'hsl(' + Math.round(225 - 222 * reach(i)) + ' 96% 55%) ' + position(i) + '%',
    ).join(',') +
    ')';
  return (
    <>
      <div style={{ overflowWrap: 'anywhere' }}>
        <b>{r.path}</b>
      </div>
      <div className="bv-bar">
        {r.device} · {rows.length} 次浏览 ·{' '}
        {click ? count + (motion ? ' 个鼠标采样点' : ' 次点击') : '平均到达 ' + pct(max)}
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
          {rows.length < 10 && <small>样本少</small>}
          {[25, 50, 75, 90, 100].map((n) => (
            <span key={n} className="bv-flex">
              <span className="fine">{n}% 深度　</span>
              <b>{pct(reach(n))}</b>{' '}
              <span className="fine">
                {reached(n)}/{rows.length} 次浏览
              </span>
            </span>
          ))}
        </div>
      )}
      {key && (
        <Btn
          onClick={() =>
            drill(r.path + ' · ' + ranked.find((e) => e.key === key)?.title, participantIds(rows, key))
          }
        >
          查看点击该元素的访客
        </Btn>
      )}
      <div className="fine">
        {raw
          ? '无底图 · 原始比例'
          : frame
            ? (rows.some((item) => rowId(item) === rowId(frame)) ? '录制底图 · ' : '同日同版参考底图 · ') +
              time(frame.at) +
              ' · ' +
              frame.w +
              ' px'
            : '没有匹配的高清快照 · 仅展示相对坐标'}
        {motion
          ? sample.sparse
            ? ' · 样本少，仅显示移动点位'
            : ' · 仅按坐标估算'
          : click && (
              <>
                {' '}
                · 元素定位 {exact} 次 · 坐标估算 {count - exact} 次
                {count > 0
                  ? ' · ' +
                    sample.participants +
                    ' 条点击会话' +
                    (sample.sparse ? ' · 少于 5 次点击或 3 条点击会话，仅显示点位' : '')
                  : ''}
              </>
            )}
      </div>
      {click && !count && <div className="fine">该组尚未记录到点击。</div>}
      {frame?.rr && (
        <div className="bv-bar fine">
          <Btn aria-pressed={raw} onClick={() => original(!raw)}>
            {raw ? '显示页面底图' : '仅看原始坐标'}
          </Btn>
          {raw
            ? '原始坐标按采集时的页面比例展示。'
            : drift
              ? '采集高度 ' +
                r.h +
                ' px，底图 ' +
                rendered +
                ' px。优先匹配元素，同宽坐标按实际距离估算，动态区域可能偏移。'
              : ''}
        </div>
      )}
      {!raw && health && <div className="v3-warning">{health} · 位置仅供参考</div>}
      <div className="bv-stage bv-map">
        <div
          className={'bv-paper' + (reference?.rr ? '' : ' v3-no-frame')}
          style={{ aspectRatio: r.w + '/' + height, maxWidth: Math.min(r.w, (18500 * r.w) / height) }}
        >
          {!raw && frame?.rr && (
            <RecordedPage
              key={rowId(frame)}
              frame={frame as RecorderFrame}
              anchors={anchors}
              onHealth={status}
              onHeight={setHeight}
              onRestore={restored}
            />
          )}
          {click ? (
            <Density rows={mapped} ratio={height / r.w} opacity={opacity} />
          ) : (
            <div className="bv-overlay" style={{ background: gradient, opacity: opacity / 100 }} />
          )}
          {[25, 50, 75, 90].map((n) => (
            <div key={n} className="bv-line" style={{ top: position(n) + '%' }}>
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
function clickSample(rows: Row[]) {
  const participants = new Set(rows.filter((r) => r.clicks.length).map((r) => r.sid)).size;
  return { participants, sparse: participants < 3 || rows.reduce((n, r) => n + r.clicks.length, 0) < 5 };
}
function Density({ rows, ratio, opacity }: { rows: Row[]; ratio: number; opacity: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    const w = (canvas.width = 320),
      h = (canvas.height = Math.max(10, Math.min(6000, Math.round(w * ratio))));
    if (clickSample(rows).sparse) {
      for (const row of rows)
        for (const [x, y] of row.clicks) {
          ctx.beginPath();
          ctx.arc((x * w) / 1000, (y * h) / 1000, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#2366ed';
          ctx.fill();
          ctx.strokeStyle = 'white';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      return;
    }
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
