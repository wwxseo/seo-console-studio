'use client';
import { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import type { Replayer } from '@rrweb/replay';
import type { eventWithTime } from '@rrweb/types';
import { cleanEvent } from '../../lib/seo/replay-safe';
import { Btn } from './ui';

export type RecorderFrame = {
  rr: string;
  seq?: number;
  sid?: string;
  pid?: string;
  revision?: number;
  updatedAt?: number;
  cdn: string;
  changes?: string;
  tail?: unknown[];
  limited?: boolean;
  w: number;
  v: number;
  h: number;
  ms: number;
};
export type Bounds = Map<string, number[]>;
const clock = (n: number) => new Date(n).toISOString().slice(14, 19);

async function unpack(s: string, limit: number) {
  const bytes = Uint8Array.from(atob(s), (v) => v.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder();
  let raw = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    limit -= value.byteLength;
    if (limit < 0) {
      await reader.cancel();
      throw Error('oversize');
    }
    raw += decoder.decode(value, { stream: true });
  }
  const result = JSON.parse(raw + decoder.decode());
  if (!Array.isArray(result) || result.length > 1600) throw Error('invalid');
  return result;
}

async function decode(frame: RecorderFrame, map: boolean) {
  const first = await unpack(frame.rr, 3600000);
  if (first.length !== 2 || first[0]?.type !== 4 || first[1]?.type !== 2) throw Error('invalid');
  const tail = map
    ? []
    : [...(frame.changes ? await unpack(frame.changes, 480000) : []), ...(frame.tail || [])];
  const events: eventWithTime[] = [];
  for (const e of [...first, ...tail]) {
    if (events.length >= 2 && e.type !== 3) continue;
    const event = cleanEvent(e, frame.cdn);
    if (!event) continue;
    if (events.length && Math.abs(event.timestamp - events[0].timestamp) > 1805000)
      throw Error('invalid time');
    events.push(event);
  }
  if (events[1]?.type !== 2) throw Error('invalid');
  const start = events[0].timestamp;
  const duration = Math.max(300, frame.limited ? 0 : frame.ms, ...events.map((e) => e.timestamp - start));
  events.push({ type: 5, timestamp: start + duration + 1, data: { tag: 'end', payload: null } });
  return { events, duration, consumed: tail.length };
}

export function RecordedPage({
  frame,
  anchors,
  onRestore,
  onHealth,
  onHeight,
  follow,
}: {
  follow?: (seq: number) => Promise<
    Pick<RecorderFrame, 'changes' | 'tail' | 'limited' | 'revision' | 'updatedAt' | 'sid' | 'pid' | 'ms'> & {
      seq: number;
      unchanged?: boolean;
      ended?: boolean;
    }
  >;
  onHeight?: (height: number) => void;
  onHealth?: (info: string) => void;
  onRestore?: (ok: boolean) => void;
  frame: RecorderFrame;
  anchors?: (bounds: Bounds) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    instance = useRef<Replayer | null>(null);
  const [playing, play] = useState(false),
    [speed, rate] = useState(1),
    [skip, toggle] = useState(true);
  const [size, resize] = useState([frame.w, frame.v]),
    [t, seek] = useState(0),
    [duration, setDuration] = useState(0),
    [error, fail] = useState(false);
  const [health, status] = useState('');
  const map = !!anchors;
  const [notice, notify] = useState('正在连接当前页面…');
  useEffect(() => {
    const host = root.current!;
    const timers: number[] = [];
    let poll: number | undefined;
    let active = true,
      observer: ResizeObserver | undefined,
      interval: ReturnType<typeof setInterval> | undefined;
    (async () => {
      const [{ Replayer }, { events, duration, consumed }] = await Promise.all([
        import('@rrweb/replay'),
        decode(frame, map),
      ]);
      if (!active) return;
      const player = (instance.current = new Replayer(events, {
        root: host,
        showWarning: false,
        triggerFocus: false,
        mouseTail: false,
        skipInactive: true,
        UNSAFE_replayCanvas: false,
        loadTimeout: 0,
        insertStyleRules: [
          'html{scroll-behavior:auto!important}',
          ...(map ? ['*{content-visibility:visible!important}'] : []),
        ],
      }));
      const iframe = player.iframe;
      iframe.title = map ? '页面底图' : '访客回放';
      iframe.setAttribute('tabindex', '-1');
      let mapDoc: HTMLElement | undefined;
      let changes = 0;
      const fit = () => {
        if (!active) return;
        const w = Number(iframe.getAttribute('width')) || frame.w,
          v = Number(iframe.getAttribute('height')) || frame.v;
        let h = v;
        const doc = iframe.contentDocument;
        if (anchors && doc?.body) {
          iframe.contentWindow?.scrollTo(0, 0);
          h = Math.max(v, frame.h);
          if (mapDoc !== doc.body) {
            mapDoc = doc.body;
            // A tall iframe must not stretch viewport-sized hero sections or move floating controls to the footer.
            const viewport = (s: string) =>
              s.replace(/(\d+(?:\.\d+)?)(?:[sdl]?vh)\b/gi, (_, n) => (Number(n) * v) / 100 + 'px');
            for (const style of doc.querySelectorAll('style'))
              if (style.textContent) style.textContent = viewport(style.textContent);
            for (const element of doc.querySelectorAll<HTMLElement>('[style*="vh"]'))
              element.style.cssText = viewport(element.style.cssText);
            const pinned = new Map<HTMLElement, string>();
            for (const control of doc.querySelectorAll<HTMLElement>('[data-studio-key]')) {
              for (let item: HTMLElement | null = control; item; item = item.parentElement) {
                if (pinned.has(item)) break;
                const css = doc.defaultView!.getComputedStyle(item);
                if (css.position === 'fixed' && css.top.endsWith('px')) {
                  pinned.set(item, css.top);
                  break;
                }
              }
            }
            pinned.forEach((top, item) => {
              item.style.setProperty('top', top, 'important');
              item.style.setProperty('bottom', 'auto', 'important');
            });
          }
          // Expand lazy sections on the static copy only. Bound height and iteration to avoid resize loops.
          const rendered = Math.max(doc.body.scrollHeight, doc.body.offsetHeight);
          if (rendered >= v && rendered <= Math.min(150000, h * 1.5) && rendered > h * 0.6) h = rendered;
          if (iframe.style.height !== h + 'px' && changes++ < 6) iframe.style.height = h + 'px';
          h = parseInt(iframe.style.height, 10) || h;
          onHeight?.(h);
          const bounds: Bounds = new Map(),
            ambiguous = new Set<string>();
          for (const element of doc.querySelectorAll('[data-studio-key]')) {
            const r = element.getBoundingClientRect();
            const id = element.getAttribute('data-studio-key')!;
            if (r.width && r.height && r.left < w && r.top < h && r.right > 0 && r.bottom > 0) {
              if (bounds.has(id)) ambiguous.add(id);
              bounds.set(id, [r.left / w, r.top / h, r.width / w, r.height / h]);
            }
          }
          for (const id of ambiguous) bounds.delete(id);
          anchors(bounds);
        } else if (!map) resize([w, v]);
        host.style.transform =
          'scale(' +
          host.parentElement!.clientWidth / w +
          ',' +
          (map ? host.parentElement!.clientHeight / h : host.parentElement!.clientWidth / w) +
          ')';
      };
      player
        .on('resize', () => requestAnimationFrame(fit))
        .on('finish', () => {
          if (active) {
            play(false);
            seek(duration);
          }
        });
      player.pause(follow ? duration : Math.max(1, events[1].timestamp - events[0].timestamp + 1));
      if (follow && frame.seq) {
        const start = events[0].timestamp;
        let cursor = frame.seq,
          seen = consumed,
          latest = duration;
        const tick = async () => {
          if (!active) return;
          if (!document.hidden) {
            try {
              const next = await follow(cursor);
              if (!active) return;
              if (
                next.sid !== frame.sid ||
                next.pid !== frame.pid ||
                !Number.isInteger(next.seq) ||
                next.seq < cursor ||
                (!next.unchanged && next.revision !== frame.revision)
              )
                throw Error();
              if (!next.unchanged) {
                const raw = [
                  ...(next.changes ? await unpack(next.changes, 480000) : []),
                  ...(next.tail || []),
                ];
                if (!active) return;
                if (raw.length > 1850 || !Number.isFinite(next.ms) || next.ms > 1800000) throw Error();
                for (const item of raw.slice(seen)) {
                  if (item?.type !== 3) continue;
                  const event = cleanEvent(item, frame.cdn);
                  if (!event || Math.abs(event.timestamp - start) > 1805000) continue;
                  latest = Math.max(latest, event.timestamp - start);
                  player.addEvent(event);
                }
                seen = Math.max(seen, raw.length);
                cursor = next.seq;
                latest = Math.max(latest, next.ms);
                player.addEvent({
                  type: 5,
                  timestamp: start + latest + 1,
                  data: { tag: 'end', payload: null },
                });
                player.pause(latest);
              }
              if (next.ended || next.limited || (next.updatedAt && Date.now() - next.updatedAt > 120000)) {
                notify('该页已离开、暂停上报或到达录制上限，已停止跟看。');
                return;
              }
              notify(
                '当前页 · 最近上报 ' +
                  (next.updatedAt ? new Date(next.updatedAt).toLocaleTimeString() : '—') +
                  ' · 有操作时约每 8 秒批量同步，网络或流量限制可能延长间隔。',
              );
            } catch {
              if (active) notify('连接已中断，已停止跟看。可退出后重新打开。');
              return;
            }
          }
          if (active) poll = window.setTimeout(tick, 4000);
        };
        void tick();
      }
      observer = new ResizeObserver(fit);
      observer.observe(host.parentElement!);
      if (anchors && iframe.contentDocument?.body) observer.observe(iframe.contentDocument.body);
      setDuration(duration);
      fit();
      // Assess only the rendered copy. No extra storefront requests or recording events.
      const inspect = () => {
        if (!active) return;
        const doc = iframe.contentDocument;
        if (!doc?.body?.childElementCount) {
          onRestore?.(false);
          fail(true);
          onHealth?.('快照内容为空，仅供参考');
          return;
        }
        fit();
        const messages: string[] = [];
        const total = [...doc.querySelectorAll('style')].reduce(
          (n, style) => n + (style.textContent?.length || 0),
          0,
        );
        if (total < 500) messages.push('页面样式不完整');
        const failed = [...doc.images].filter(
          (img) => img.getAttribute('src') && img.complete && !img.naturalWidth,
        ).length;
        if (failed) messages.push(failed + ' 张图片未加载');
        const height = doc.body.scrollHeight;
        if (frame.h > 0 && height > 0 && Math.abs(height - frame.h) / frame.h > 0.1)
          messages.push('页面高度有偏差');
        const info = messages.join(' · ');
        if (onHealth) onHealth(info);
        else status(info);
        onRestore?.(true);
      };
      for (const ms of [600, 2500]) timers.push(window.setTimeout(inspect, ms));
      if (!map && !follow)
        interval = setInterval(() => {
          if (player.isPlaying()) seek(Math.min(duration, Math.max(0, player.getCurrentTime())));
        }, 90);
    })().catch(() => {
      if (active) {
        fail(true);
        onHealth?.('快照还原失败');
        onRestore?.(false);
      }
    });
    return () => {
      active = false;
      timers.forEach((t) => window.clearTimeout(t));
      clearInterval(interval);
      window.clearTimeout(poll);
      observer?.disconnect();
      instance.current?.destroy();
      instance.current = null;
      host.replaceChildren();
    };
  }, [frame, map, anchors, onRestore, onHealth, onHeight, follow]);
  const view = <div ref={root} className={'bv-rr' + (map ? ' bv-static' : '')} aria-hidden="true" />;
  if (error)
    return (
      <div role="alert" className="fine">
        此页面快照无法还原，请尝试其他记录。
      </div>
    );
  if (map) return view;
  return (
    <>
      <div className="bv-bar fine">
        rrweb · {size[0]} × {size[1]}
        {frame.limited ? ' · 仅回放已记录片段' : ''}
      </div>
      {health && <div className="v3-warning">{health} · 画面仅供参考</div>}
      <div className="bv-stage">
        <div
          className="bv-window"
          style={{
            aspectRatio: size[0] + '/' + size[1],
            maxWidth: Math.min(1100, (535 * size[0]) / size[1]),
          }}
        >
          {view}
        </div>
      </div>
      {follow ? (
        <div role="status" className="fine">
          {notice}
        </div>
      ) : (
        <div className="bv-bar">
          <Btn
            primary
            disabled={!duration}
            aria-label={playing ? '暂停' : '播放'}
            onClick={() => {
              const p = instance.current;
              if (!p) return;
              if (playing) p.pause();
              else p.play(t >= duration ? 0 : t);
              play(!playing);
            }}
          >
            {playing ? <Pause size={15} /> : t >= duration ? <RotateCcw size={15} /> : <Play size={15} />}
          </Btn>
          <span>
            {clock(t)} / {clock(duration)}
          </span>
          <input
            className="bv-flex"
            aria-label="播放进度"
            type="range"
            min={0}
            max={duration}
            value={Math.round(t)}
            onChange={(e) => {
              const n = +e.target.value;
              seek(n);
              if (playing) instance.current?.play(n);
              else instance.current?.pause(n);
            }}
          />
          <select
            aria-label="播放速度"
            value={speed}
            onChange={(e) => {
              rate(+e.target.value);
              instance.current?.setConfig({ speed: +e.target.value });
            }}
          >
            {[0.5, 1, 2, 4].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={skip}
              onChange={(e) => {
                toggle(e.target.checked);
                instance.current?.setConfig({ skipInactive: e.target.checked });
              }}
            />{' '}
            跳过空闲
          </label>
        </div>
      )}
    </>
  );
}
