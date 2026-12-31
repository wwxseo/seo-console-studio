'use client';
import React, { useId, useMemo, useState, useEffect, useRef } from 'react';
import { inkGrid, inkTone, textureFPS } from './gsc-texture';
import { num, pct, type Obj } from './data';
import { useText } from './i18n';
import { tileTrend, plotWidth, plotHeight } from './gsc-trend';

// Three interleaved layers of square ink grains. The stamp repeats without a canvas or render loop.
function stamp() {
  const paths = ['', '', ''];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const noise = Math.sin(x * 33.1 + y * 72.7) * 1553;
      const tone = (noise - Math.floor(noise)) + 0.14 * Math.sin(Math.PI * (x + y) / 4)
        + 0.12 * Math.cos(y * Math.PI / 4) + 0.16 * ((x + y) % 2);
      const layer = tone < 0.31 ? 0 : tone > 0.86 ? 1 : tone > 0.68 ? 2 : -1;
      if (layer !== -1) paths[layer] += 'M' + x * 2 + ' ' + y * 2 + 'h1.45v1.45h-1.45z';
    }
  }
  return paths;
}
const grains = stamp();
export const InkStamp = React.memo(function InkStamp({ id, ink }: { id: string; ink: string }) {
  return (
    <pattern id={id} width="32" height="32" patternUnits="userSpaceOnUse">
      <path d={grains[0]} fill="var(--bg)" opacity=".9" />
      <path d={grains[1]} fill={ink} />
      <path d={grains[2]} fill={ink} opacity=".55" />
    </pattern>
  );
});

export function useTileCursor(rows?: Obj[]) {
  const [cursor, set] = useState({ rows, index: -1 });
  const index = rows === cursor.rows ? cursor.index : -1;
  const clear = () => set({ rows, index: -1 });
  const events = rows?.length ? {
    onBlur: clear, onPointerLeave: clear,
    onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
      if (e.key === 'Escape') return clear();
      if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === 'ArrowRight' ? index + 1 : (index < 0 ? rows.length : index) - 1;
      set({ rows, index: Math.max(0, Math.min(rows.length - 1, next)) });
    },
  } : {};
  return { index, events, clear, move: (i: number) => { if (i !== index) set({ rows, index: i }); } };
}

const phases: Record<string, number> = {
  clicks: .7, impressions: 3.9, ctr: 5.8, position: 8.4,
  sessions: .7, activeUsers: 3.9, screenPageViews: 5.8, keyEvents: 8.4,
};

const InkCanvas = React.memo(function InkCanvas({ fill, metric }: { fill: string; metric: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !fill || typeof Path2D === 'undefined') return;
    const context = element.getContext('2d');
    if (!context) return;
    const el = element, ctx = context;
    const contour = new Path2D(fill);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false, frame = 0, last = 0, time = 0;
    let grid: ReturnType<typeof inkGrid> = [];
    let fade: CanvasGradient;
    function resize() {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(el.clientWidth * ratio), h = Math.round(el.clientHeight * ratio);
      if (!w || !h) return;
      el.width = w;
      el.height = h;
      grid = inkGrid(w, h, ratio, phases[metric] ?? 0);
      fade = ctx.createLinearGradient(0, 0, 0, h);
      fade.addColorStop(0, '#fff');
      fade.addColorStop(.4, 'rgba(255,255,255,.92)');
      fade.addColorStop(.8, 'rgba(255,255,255,.37)');
      fade.addColorStop(1, 'rgba(255,255,255,0)');
      paint();
    }
    function paint() {
      if (!grid.length) return;
      const { width, height } = el;
      const pen = ctx;
      pen.clearRect(0, 0, width, height);
      pen.save();
      pen.scale(width / plotWidth, height / plotHeight);
      pen.clip(contour);
      pen.resetTransform();
      for (const cell of grid) {
        const tone = inkTone(cell, time);
        if (!tone) continue;
        pen.fillStyle = tone > 0 ? '#fff' : '#1b192a';
        pen.globalAlpha = tone > 0 ? tone * .96 : -tone * .72;
        pen.fillRect(cell.x, cell.y, cell.size, cell.size);
      }
      pen.restore();
      pen.save();
      pen.globalCompositeOperation = 'destination-in';
      pen.fillStyle = fade;
      pen.fillRect(0, 0, width, height);
      pen.restore();
    }
    function tick(now: number) {
      const elapsed = now - last;
      if (elapsed >= 1000 / textureFPS - 1) {
        time += Math.min(elapsed, 100) / 1000;
        last = now;
        paint();
      }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden || reduced.matches) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const size = new ResizeObserver(resize);
    size.observe(el);
    view.observe(el);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      view.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [fill, metric]);
  return <canvas aria-hidden="true" ref={canvas} />;
});

export function InkTrend({ rows, metric, ink, cursor }: {
  rows: Obj[]; metric: string; ink: string; cursor: ReturnType<typeof useTileCursor>;
}) {
  const id = 'ink' + useId().replace(/[^a-z0-9]/gi, '');
  const tx = useText();
  const plot = useMemo(() => tileTrend(rows, metric), [rows, metric]);
  const index = cursor.index, row = rows[index], v = plot.values[index];
  const dx = plot.x(index);
  const label = v == null ? tx('未返回数据') : metric === 'ctr' ? pct(v, 2) : num(v);
  const point = row && (row.hourLabel || row.date?.slice(5).replace('-', '/') || '');
  return (
    <span className="ink-trend" onPointerLeave={cursor.clear}
      onPointerMove={e => {
        if (e.pointerType === 'touch' || !rows.length) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const t = ((e.clientX - rect.left) / rect.width * plotWidth - 2) / (plotWidth - 4);
        cursor.move(Math.round(Math.max(0, Math.min(1, t)) * (rows.length - 1)));
      }}>
      <span className="ink-series" key={rows[0]?.date + ':' + rows.length}>
        <svg viewBox={'0 0 ' + plotWidth + ' ' + plotHeight} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={id + 'wash'} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor={ink} stopOpacity=".66" />
              <stop offset=".6" stopColor={ink} stopOpacity=".32" />
              <stop offset="1" stopColor={ink} stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path d={plot.fill} fill={'url(#' + id + 'wash)'} />
          <g stroke={ink} strokeWidth="1.3" strokeLinecap="round" fill="none">
            <path d={plot.solid} strokeWidth="3.6" opacity=".16" vectorEffect="non-scaling-stroke" />
            <path d={plot.solid} vectorEffect="non-scaling-stroke" opacity=".8" />
            <path d={plot.partial} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
            {plot.dots.map(d => <circle key={d.x} cx={d.x} cy={d.y} r="1.9" fill={d.partial ? 'var(--bg)' : ink} />)}
          </g>
        </svg>
        <InkCanvas fill={plot.fill} metric={metric} />
      </span>
      <svg className="ink-cursor" viewBox={'0 0 ' + plotWidth + ' ' + plotHeight} preserveAspectRatio="none" aria-hidden="true">
        {row && <g>
          <path d={'M' + dx + ' 0v64'} stroke="var(--muted)" strokeOpacity=".55" strokeDasharray="2 2" />
          {v != null && <circle cx={dx} cy={plot.y(v)} r="3.2" stroke="var(--bg)" strokeWidth="1.5" fill={ink} />}
        </g>}
      </svg>
      {row && <span className="ink-readout" role="status">
        {point} <strong>{label}</strong>{row.partial && v != null && <small>{tx('未定稿')}</small>}
      </span>}
    </span>
  );
}
