'use client';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { axisMax, bandLayout, bandValues, bandPath, bandTicks, type StackKind } from './axes';
import { useText } from './i18n';
import { dateZH, compact, useWork } from './data';
import type { DailyBar } from './search-summary';

function DailyTip({
  row,
  labels,
  colors,
  hide,
  x,
  kind,
  width,
}: {
  row: DailyBar;
  labels: string[];
  colors: string[];
  hide: number[];
  x: number;
  kind: StackKind;
  width: number;
}) {
  const el = useRef<HTMLDivElement>(null),
    tx = useText(),
    en = useWork().profile.lang === 'en',
    axis = kind === 'rank';
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    const w = box.getBoundingClientRect().width;
    const left = x + 10 + w <= width ? x + 10 : x - 10 - w;
    box.style.left = Math.max(0, Math.min(width - w, left)) + 'px';
  });
  const head = axis
    ? new Intl.DateTimeFormat(en ? 'en-US' : 'zh-CN', {
        timeZone: 'UTC',
        weekday: en ? 'short' : 'long',
        month: en ? 'short' : 'long',
        day: 'numeric',
      }).format(new Date(row.date + 'T00:00:00Z'))
    : tx(dateZH(row.date, false));
  const anonymous = axis && labels.length === 2;
  const total = row.values.reduce((n, v, i) => (hide.includes(i) ? n : n + v), 0);
  return (
    <div ref={el} className="daily-tip" aria-live="polite">
      <div className="daily-date">{head}</div>
      {row.values.map((v, i) =>
        hide.includes(i) ? null : (
          <div key={i}>
            <span>
              <i style={{ background: colors[i] }} />
              {tx(anonymous ? (i ? '匿名查询' : '列出的查询词') : labels[i])}
            </span>
            <strong>{compact(v)}</strong>
          </div>
        ),
      )}
      {kind !== 'brand' && (
        <div className="daily-total">
          <span>{tx(anonymous ? '总点击' : '总计')}</span>
          <strong>{compact(total)}</strong>
        </div>
      )}
    </div>
  );
}
export function Stacks({
  rows,
  colors,
  labels,
  axis = false,
  hide = [],
  group = '',
}: {
  rows: DailyBar[];
  colors: string[];
  labels: string[];
  axis?: boolean;
  hide?: number[];
  group?: string;
  bing?: boolean;
}) {
  const tx = useText(),
    ref = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0),
    [focus, mark] = useState<number | null>(null);
  const kind: StackKind = axis ? 'rank' : group === 'brand-columns' ? 'brand' : 'movement';
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => resize(Math.round(el.getBoundingClientRect().width));
    const obs = new ResizeObserver(measure);
    measure();
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const visible = colors.map((_, i) => i).filter((k) => !hide.includes(k));
  const { left, plot, bar, gap, step, top, base, height } = bandLayout(
    width,
    rows.length,
    kind,
    visible.length,
  );
  const geometry = useMemo(() => {
    const max = rows.reduce(
      (peak, row) =>
        Math.max(
          peak,
          row.values.reduce((n, v, k) => (hide.includes(k) ? n : n + v), 0),
        ),
      0,
    );
    const cap = axisMax(max);
    const values = rows.map((r) => bandValues(r.values, hide, cap, top, base));
    return { cap, values };
  }, [rows, top, base, hide]);
  const inspected = focus != null && rows[focus] ? focus : null;
  const inspect = (e: React.PointerEvent<HTMLDivElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    if (!step || !rows.length || x < 0 || x > plot) mark(null);
    else mark(Math.max(0, Math.min(rows.length - 1, Math.floor(x / step))));
  };
  const activate = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      mark(null);
      return;
    }
    if (!rows.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const last = rows.length - 1;
    mark(
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? last
          : Math.max(0, Math.min(last, (focus ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))),
    );
  };
  const ticks = bandTicks(rows.length, step);
  const xMid = (i: number) => left + step * (i + 0.5);
  return (
    <div
      className={'daily-chart daily-' + kind}
      ref={ref}
      style={{ height }}
      tabIndex={0}
      role="group"
      aria-label={tx('每日数据')}
      onPointerLeave={() => mark(null)}
      onPointerMove={inspect}
      onPointerDown={inspect}
      onFocus={() => {
        if (rows.length) mark((i) => i ?? rows.length - 1);
      }}
      onBlur={() => mark(null)}
      onKeyDown={activate}
    >
      {width > 0 && (
        <svg
          width="100%"
          height={height}
          aria-hidden="true"
          style={{ display: 'block', overflow: 'visible' }}
        >
          {axis &&
            [0, 1, 2, 3, 4].map((i) => {
              const y = base - ((base - top) * i) / 4;
              return (
                <line
                  key={i}
                  x1={left}
                  x2={left + plot}
                  y1={y}
                  y2={y}
                  stroke="var(--line)"
                  strokeDasharray="3 3"
                />
              );
            })}
          {inspected != null && (
            <rect
              x={left + inspected * step}
              y={top}
              width={step}
              height={base - top}
              fill="currentColor"
              opacity={0.055}
            />
          )}
          {colors.map((color, k) =>
            hide.includes(k) ? null : (
              <g key={k} fill={color}>
                {geometry.values.map((parts, i) => {
                  const v = parts[k];
                  if (!v?.height) return null;
                  return (
                    <path
                      key={rows[i].date}
                      d={bandPath(left + i * step + gap, v.y, bar, v.height, k === visible.at(-1))}
                    />
                  );
                })}
              </g>
            ),
          )}
          {axis && (
            <g fontSize={11} fill="var(--chart-label,#8f8f8f)">
              {ticks.map((i) => (
                <text key={i} x={xMid(i)} y={base + 14} textAnchor="middle" dy="0.71em">
                  {rows[i]?.date.slice(5).replace('-', '/')}
                </text>
              ))}
              {[0, 1, 2, 3, 4].map((i) => (
                <text
                  key={'y' + i}
                  x={left - 8}
                  y={base - ((base - top) * i) / 4 + (i === 4 ? 0.25 : 0)}
                  textAnchor="end"
                  dy="0.355em"
                >
                  {+((i * geometry.cap) / 4).toFixed(2)}
                </text>
              ))}
            </g>
          )}
        </svg>
      )}
      {inspected != null && (
        <DailyTip
          row={rows[inspected]}
          labels={labels}
          colors={colors}
          hide={hide}
          kind={kind}
          x={xMid(inspected)}
          width={width}
        />
      )}
    </div>
  );
}
