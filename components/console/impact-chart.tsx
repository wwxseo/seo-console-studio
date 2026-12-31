'use client';
import React, { useState, useId, useEffect, useRef, useMemo } from 'react';
import { line, curveMonotoneX } from 'victory-vendor/d3-shape';
import { axisMax } from './axes';
import { impactSeries, impactDates, phases, noteSeries, notePhases } from './impact-model';
import { dateZH, num, compact, type Obj } from './data';
import { useText } from './i18n';

const phaseColors = ['#64748b', '#3b82f6', '#f59e0b', '#10b981'];
const labelColors = ['var(--muted)', '#2563eb', '#d97706', '#059669'];
const pos = (i: number, len: number, width: number) => 44 + (len === 1 ? 0.5 : i / (len - 1)) * (width - 52);
export function ImpactChart({ event }: { event: Obj }) {
  const tx = useText();
  const id = useId().replace(/[^A-Za-z0-9_-]/g, '') + '-impact';
  const el = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, focus] = useState<number | null>(null);
  useEffect(() => {
    const target = el.current;
    if (!target) return;
    const read = () => setWidth(target.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(target);
    return () => ro.disconnect();
  }, []);
  const isNote = event.kind === 'note',
    plotHeight = isNote ? 158 : 172,
    base = plotHeight + 22;
  const averageLabel = isNote ? '区间均值' : '预期 / 均值';
  const { points, segments, highest, historic, recent } = useMemo(
    () => (isNote ? noteSeries(event) : impactSeries(event)),
    [event, isNote],
  );
  const cap = axisMax(highest),
    n = points.length;
  const x = (i: number) => pos(i, n, width),
    y = (v: number) => 22 + (1 - v / cap) * plotHeight;
  const d3line = line<any>()
    .defined((v: any) => v != null)
    .curve(curveMonotoneX)
    .x((_: any, i: number) => x(i))
    .y(y);
  const stroke =
    event.kind === 'note'
      ? /增长/.test(event.status) ? '#16a34a' : /下降/.test(event.status) ? '#dc2626' : '#64748b'
      : event.status === '可能受益' ? '#16a34a' : event.status === '可能受损' ? '#dc2626' : '#2563eb';
  const graph = [points.map((p) => p.before), points.map((p) => p.expected), historic, recent];
  const at = hover != null ? points[hover] : null;
  const mean = at?.before ?? at?.expected;
  function point(e: React.PointerEvent<SVGSVGElement>) {
    if (!n) return;
    const offset = e.clientX - e.currentTarget.getBoundingClientRect().x;
    if (offset < 40 || offset > width - 4) return focus(null);
    focus(Math.max(0, Math.min(n - 1, Math.round(((offset - 44) / (width - 52)) * (n - 1)))));
  }
  return (
    <div className="panel impact-chart">
      <div className="between fine wrap impact-legend">
        <div className="row">
          {segments.map(({ phase, label }) => (
            <span key={phase}>
              <i className={'phase-' + phase} />
              {tx(label)}
            </span>
          ))}
        </div>
        <div className="row">
          <span>
            <i className="actual-line" style={{ borderColor: stroke }} />
            {tx('实际点击')}
          </span>
          {!event.waiting && (
            <span>
              <i className="expected-line" />
              {tx(averageLabel)}
            </span>
          )}
        </div>
      </div>
      <div ref={el} className="impact-viz relative">
        {width > 52 && !!n && (
          <svg
            width={width}
            height={base + 30}
            role="img"
            aria-label={tx('实际点击')}
            tabIndex={0}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={() => focus(null)}
            onBlur={() => focus(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') focus(null);
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                focus(Math.min(n - 1, Math.max(0, (hover ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))));
              }
            }}
          >
            <defs>
              <pattern
                id={id}
                width="8"
                height="8"
                patternTransform="rotate(45)"
                patternUnits="userSpaceOnUse"
              >
                <rect width="8" height="8" fill="#ff9117" opacity=".07" />
                <line x1={0} y1={0} x2={0} y2={8} stroke="#ffb85e" strokeWidth={1.25} opacity=".65" />
              </pattern>
            </defs>
            {[0, 1, 2, 3, 4].map((i) => (
              <line
                key={i}
                x1="44"
                x2={width - 8}
                y1={y((i * cap) / 4)}
                y2={y((i * cap) / 4)}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
            ))}
            {segments.map(({ phase, label, from, to }) => {
              const left = x(from),
                w = x(to) - left;
              return (
                <g key={phase}>
                  <rect
                    x={left}
                    y="22"
                    width={w}
                    height={plotHeight}
                    fill={phase === 2 ? 'url(#' + id + ')' : phaseColors[phase]}
                    opacity={phase === 2 ? 1 : 0.13}
                  />
                  {from > 0 && (
                    <line
                      x1={left}
                      x2={left}
                      y1={base}
                      y2={22}
                      stroke={phase === 1 ? 'var(--line)' : '#f59e0b'}
                      opacity={phase === 1 ? 1 : 0.65}
                      strokeDasharray="3 3"
                    />
                  )}
                  {w >= 36 && (
                    <text
                      x={left + w / 2}
                      y={16}
                      fontWeight={600}
                      textAnchor="middle"
                      fill={labelColors[phase]}
                    >
                      {tx(label)}
                    </text>
                  )}
                </g>
              );
            })}
            <g fill="var(--pale)" textAnchor="middle">
              {impactDates(n, width).map((t) => (
                <text key={t.index} x={t.x} y={base + 8} dy=".71em">
                  {points[t.index].date.slice(5)}
                </text>
              ))}
            </g>
            <g fill="var(--pale)" textAnchor="end">
              {[0, 1, 2, 3, 4].map((i) => (
                <text key={i} x={36} y={y((i * cap) / 4)} dy=".355em">
                  {cap < 4000 ? +((i * cap) / 4).toFixed(2) : compact((i * cap) / 4)}
                </text>
              ))}
            </g>
            {graph.map((vals, i) => {
              const d = d3line(vals);
              if (!d) return null;
              return (
                <path
                  key={i}
                  d={d}
                  fill="none"
                  stroke={i < 2 ? 'var(--muted)' : i === 2 ? '#64748b' : stroke}
                  strokeDasharray={i < 2 ? '4 4' : undefined}
                  strokeWidth={[1.5, 1.5, 1.85, 2.25][i]}
                />
              );
            })}
            {at && hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={22} y2={base} stroke="var(--muted)" opacity=".5" />
                <circle
                  cx={x(hover)}
                  cy={y(at.value)}
                  r="4"
                  fill={at.phase === 3 ? stroke : '#64748b'}
                  stroke="var(--bg)"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>
        )}
        {at && hover !== null && (
          <div
            className="impact-tooltip panel"
            role="tooltip"
            style={{
              left: x(hover) > width / 2 ? Math.max(0, x(hover) - 173) : Math.min(width - 162, x(hover) + 10),
            }}
          >
            <strong>{tx(dateZH(at.date))}</strong>
            <div className="fine">{tx((isNote ? notePhases : phases)[at.phase])}</div>
            <div className="between">
              <span>{tx('点击')}</span>
              <b>{num(at.value)}</b>
            </div>
            {mean != null && (
              <div className="between">
                <span>{tx(averageLabel)}</span>
                <b>{num(Math.round(mean))}</b>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
