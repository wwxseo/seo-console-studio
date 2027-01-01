'use client';
import { InkTrend, InkStamp, useTileCursor } from './gsc-ink';
import { trendArea } from './gsc-trend';
import { crawlTicks } from './bing-analysis';
import { TimelineCard, NoteIcon, type Comparison, type Anchor } from './timeline';
import { useText } from './i18n';
import React, { useState, useEffect, useId, useRef } from 'react';
import { line, curveMonotoneX } from 'victory-vendor/d3-shape';
import { MousePointerClick, Eye, TrendingUp, MapPin } from 'lucide-react';
import { type Obj, num, compact, day, fixed, pct, change, delta } from './data';
import { Arrow, labels, Dot, colors } from './ui';
import { sparkPoints } from './discovery';
import { portfolioDay, portfolioCursor } from './portfolio-model';
import { axisMax, dayTicks, platformTicks, searchAxis } from './axes';
export const metrics = ['clicks', 'impressions', 'ctr', 'position'];
export const inks = ['#4285f4', '#5e35b1', '#f59e0b', '#22c55e'];
export const lighter = ['#93c5fd', '#c4b5fd', '#fcd34d', '#86efac'];
const icons = [MousePointerClick, Eye, TrendingUp, MapPin];
function curve(values: any[], w: number, h: number, cap: number, low = 0, invert = false, dx = 0, dy = 0) {
  return (
    line<any>()
      .curve(curveMonotoneX)
      .defined((v: any) => v != null && Number.isFinite(+v))
      .x((v: any, i: number) => (values.length === 1 ? dx + w / 2 : dx + (w * i) / (values.length - 1)))
      .y((v: any) => dy + (invert ? (v - low) / (cap - low || 1) : 1 - (v - low) / (cap - low || 1)) * h)(
      values,
    ) || ''
  );
}
export function Spark({
  values,
  color = inks[0],
  height = 32,
  width = 90,
  reverse = false,
  title = '',
  fill = true,
}: {
  values: (number | null)[];
  color?: string;
  height?: number;
  width?: number;
  reverse?: boolean;
  title?: string;
  fill?: boolean;
}) {
  const tx = useText();
  const id = useId().replace(/[^a-z0-9]/gi, ''),
    vs = values.filter((v) => v != null && isFinite(v)) as number[];
  if (!vs.length) return <span className="muted">—</span>;
  const high = Math.max(...vs),
    low = reverse ? Math.min(...vs) : 0;
  const d =
    high === low && vs.length === values.length
      ? 'M1 ' + height / 2 + 'H' + (width - 1)
      : curve(values, width - 2, height - 5, high === low ? high + 1 : high, high === low ? low - 1 : low, reverse, 1, 2);
  return (
    <svg
      className="spark"
      width={width}
      height={height}
      viewBox={'0 0 ' + width + ' ' + height}
      preserveAspectRatio="none"
      aria-label={title || tx('趋势')}
      role="img"
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".24" />
          <stop offset="1" stopColor={color} stopOpacity=".01" />
        </linearGradient>
      </defs>
      {fill && vs.length === values.length && d && (
        <path d={d + 'L' + width + ' ' + height + 'L0 ' + height + 'Z'} fill={'url(#' + id + ')'} />
      )}
      <path
        fill="none"
        stroke={color}
        strokeWidth="1.25"
        d={d}
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function RowSpark({
  values,
  color = inks[0],
  title = '',
  rank = false,
  width = 80,
  height = 24,
}: {
  values: (number | null)[];
  color?: string;
  title?: string;
  rank?: boolean;
  width?: number;
  height?: number;
}) {
  const tx = useText();
  const token = 'row' + useId().replace(/[^a-z0-9]/gi, '');
  const points = sparkPoints(values, width, height, rank);
  if (values.some(v => v == null))
    return <Spark values={values} width={width} height={height} color={color} reverse={rank} title={title} />;
  if (!points) return <span className="muted">—</span>;
  return (
    <svg
      className="spark"
      viewBox={'0 0 ' + width + ' ' + height}
      width={width}
      height={height}
      preserveAspectRatio="none"
      role="img"
      aria-label={title || tx('趋势')}
    >
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={token} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity={0.3} />
          <stop offset="1" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <polygon
        points={'0,' + height + ' ' + points + ' ' + width + ',' + height}
        fill={'url(#' + token + ')'}
      />
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
export function Rolling({ value, from }: { value: string; from?: string }) {
  const old = useRef(value);
  const previous = from ?? old.current;
  useEffect(() => {
    old.current = value;
  }, [value]);
  return (
    <div className="metric-value" aria-label={value}>
      {value.split('').map((ch, i) => {
        const before = previous[previous.length - value.length + i];
        const slide = /\d/.test(ch) && before && /\d/.test(before) && ch !== before;
        return (
          <span className="metric-char" key={value.length - i + '-' + ch}>
            {slide && (
              <span className="metric-before" aria-hidden>
                {before}
              </span>
            )}
            <span className={slide ? 'metric-after' : ''}>{ch}</span>
          </span>
        );
      })}
    </div>
  );
}
function tooltipDate(s: string, en: boolean) {
  const d = new Date(s + 'T00:00:00Z');
  if (!s || !Number.isFinite(d.getTime())) return s;
  return new Intl.DateTimeFormat(en ? 'en-US' : 'zh-CN', {
    month: en ? 'short' : 'long',
    day: 'numeric',
    weekday: en ? 'short' : 'long',
    timeZone: 'UTC',
  }).format(d);
}
function TimelineTip({
  x,
  width,
  children,
  className = 'timeline-tip',
}: {
  x: number;
  width: number;
  children: React.ReactNode;
  className?: string;
}) {
  const tip = useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = tip.current;
    if (!el) return;
    const place = () => {
      const w = el.getBoundingClientRect().width;
      const left = x + 10 + w <= width ? x + 10 : x - 10 - w;
      const offset = Math.max(0, Math.min(width - w, left));
      if (className === 'timeline-tip') el.style.left = offset + 'px';
      else el.style.transform = 'translate3d(' + offset + 'px,0,0)';
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  }, [x, width, className]);
  return (
    <div className={className} ref={tip}>
      {children}
    </div>
  );
}

export function KPIs({
  data,
  active,
  toggle,
  compare = true,
  positionLabel,
  disabled = [],
  unavailable = false,
  trendRows,
  from,
}: {
  from?: Obj;
  data: Obj;
  active: string[];
  toggle: (s: string) => void;
  compare?: boolean;
  disabled?: string[];
  unavailable?: boolean;
  trendRows?: Obj[];
  positionLabel?:string;
}) {
  const tx = useText();
  const cursor = useTileCursor(trendRows);
  return (
    <div className={trendRows ? 'ink-tiles' : 'panel metrics'}>
      {metrics.map((key, i) => {
        const value = data[key],
          prev = data['prev_' + key],
          n = key === 'position' ? delta(value, prev) : change(value, prev),
          Icon = icons[i];
        const fmt = i === 3 ? fixed : i === 2 ? pct : compact;
        return (
          <button
            type="button"
            key={key}
            aria-pressed={active.includes(key)}
            disabled={disabled.includes(key)}
            onClick={() => toggle(key)}
            {...cursor.events}
            style={trendRows ? { '--ink-color': inks[i] } as React.CSSProperties : undefined}
            title={trendRows ? undefined : tx(labels[key]) + '  ' + num(value)}
          >
            <div className="flex gap6 metric-name" title={trendRows ? num(value) : undefined}>
              <Icon size={14} color={inks[i]} />
              {key==='position' && positionLabel ? positionLabel : tx(labels[key])}
            </div>
            <Rolling value={fmt(value)} from={from ? fmt(from[key]) : undefined} />
            {unavailable && !compare && (
              <div
                className="flex gap6 metric-sub"
                title={tx('当前时间范围超出可对比的历史窗口，仅展示当前周期。')}
              >
                <span>—</span>
                <span>vs —</span>
              </div>
            )}
            {compare && (
              <div className="flex gap6 metric-sub">
                <Arrow
                  n={n != null && i !== 3 && Math.abs(n) < 0.5 ? 0 : n}
                  percent={i !== 3}
                  empty={n == null || i === 3 ? '—' : '0%'}
                  opposite={i === 3}
                  precision={i === 3 ? 1 : undefined}
                />
                <span>vs {fmt(prev)}</span>
              </div>
            )}
            {trendRows && !disabled.includes(key) && (
              <InkTrend metric={key} ink="var(--trend-color)" rows={trendRows} cursor={cursor} />
            )}
          </button>
        );
      })}
    </div>
  );
}
export function Google({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5.1 5.1 0 0 1-2.2 3.3v2.8h3.6c2.1-2 3.3-4.7 3.3-8.1"
      />
      <path
        fill="#34a853"
        d="M12 23a10.6 10.6 0 0 0 7.3-2.7l-3.6-2.8a6.6 6.6 0 0 1-9.9-3.4H2.1V17A11.1 11.1 0 0 0 12 23"
      />
      <path fill="#FBBC04" d="M5.8 14.1a6.9 6.9 0 0 1 0-4.2V7H2.1a11.1 11.1 0 0 0 0 10z" />
      <path
        fill="#EA4335"
        d="M12 5.3c1.8 0 3.2.6 4.4 1.7l3.3-3.2A11.2 11.2 0 0 0 2.1 7l3.7 2.9A6.6 6.6 0 0 1 12 5.3"
      />
    </svg>
  );
}
export function Chart({
  rows,
  keys = ['clicks', 'impressions'],
  height = 280,
  mini = false,
  compare = true,
  notes = [],
  updates = [],
  onPoint,
  timeline,
  custom,
  shared = false,
  tipPrevious = true,
  shade = true,
  dither = false,
  markers = false,
  portfolio = false,
  seriesLayout,
  bing = false,
  international = false,
  segment = false,
  rollout,
}: {
  rows: Obj[];
  keys?: string[];
  height?: number;
  mini?: boolean;
  compare?: boolean;
  notes?: Obj[];
  updates?: Obj[];
  onPoint?: (r: Obj, n: Obj[]) => void;
  timeline?: Comparison;
  custom?: Record<string, { color: string; title: string }>;
  shared?: boolean;
  tipPrevious?: boolean;
  shade?: boolean;
  dither?: boolean;
  markers?: boolean;
  portfolio?: boolean;
  bing?: boolean;
  international?: boolean;
  segment?: boolean;
  seriesLayout?: 'events' | 'links' | 'crawl';
  rollout?: { start: string; end: string; name: string };
}) {
  const tx = useText();
  const [hover, setHover] = useState(-1),
    ref = useRef<HTMLDivElement>(null),
    [width, setW] = useState(mini ? 290 : 840);
  const id = useId().replace(/[^a-z0-9]/gi, '');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => {
      if (e.contentRect.width) setW(Math.round(e.contentRect.width));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const [card, setCard] = useState<Anchor | null>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stay = () => {
    if (delay.current) clearTimeout(delay.current);
  };
  const leave = () => {
    stay();
    delay.current = setTimeout(() => setCard((a) => (a?.pinned ? a : null)), 170);
  };
  const hide = () => {
    stay();
    setCard(null);
    setHover(-1);
  };
  const show = (kind: Anchor['kind'], date: string, pinned: boolean, update?: Obj) => {
    if (!timeline) return;
    stay();
    setHover(-1);
    setCard((a) => (!pinned && a?.pinned ? a : { kind, date, pinned, update }));
  };
  useEffect(() => {
    if (!card) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keys);
    };
  }, [card]);
  useEffect(() => {
    hide();
    return stay;
  }, [rows?.[0]?.date, rows?.at(-1)?.date]);
  const len = rows?.length || 0;
  if (!len)
    return (
      <div className="busy" style={{ height }}>
        {tx('暂无可绘制的数据')}
      </div>
    );
  const searchPlot=!mini&&!shared&&!seriesLayout&&!rollout&&!segment&&!portfolio&&keys.length>0&&keys.every(k=>metrics.includes(k));
  const dual=searchPlot&&keys.length>1;
  const primaryAxis = timeline && keys[0]==='clicks' ? searchAxis(rows, compare) : null;
  const left = searchPlot ? Math.max(primaryAxis?.left||0,keys[0]==="ctr"?54:48) : primaryAxis
      ? primaryAxis.left
      : international
        ? 40
        : bing
          ? 39
          : seriesLayout
            ? seriesLayout !== 'links'
              ? 46
              : 32
            : mini
              ? 0
              : width < 425 && !timeline
                ? 28
                : 36,
    right = dual ? (keys[1]==="ctr"?54:48) : seriesLayout ? (seriesLayout === 'events' ? 12 : 8) : mini ? 0 : 5,
    top = international ? 5 : seriesLayout ? 8 : rollout ? 14 : portfolio ? 4 : mini ? 2 : markers ? 30 : 7,
    bottom = seriesLayout ? 30 : portfolio || segment ? 0 : mini ? 2 : 35;
  const w = Math.max(30, width - left - right),
    h = height - top - bottom;
  const x = (i: number) =>
    seriesLayout === 'crawl'
      ? left + (w / len) * i + w / len / 2
      : left + (len <= 1 ? 0.5 : i / (len - 1)) * w;
  const marker = rollout ? rows.findIndex((r) => r.date === rollout.start) : -1;
  const finish = rollout ? rows.findIndex((r) => r.date === rollout.end) : -1;
  const max = keys.map((k) =>
    Math.max(0, ...rows.map((r) => Math.max(r[k] ?? 0, compare ? r['prev_' + k] || 0 : 0))),
  );
  const partialAt = rows.findIndex(r => r.partial);
  const series = keys.map((key, j) => {
    const i = Math.max(0, metrics.indexOf(key)),
      reverse = key === 'position';
    let cap = mini && !segment ? max[j] || 1 : axisMax(shared ? Math.max(...max) : max[j]);
    if(searchPlot && (key==='clicks'||key==='impressions'))cap=Math.ceil(cap/4)*4;
    const current = rows.map((r) => r[key]),
      prev = compare ? rows.map((r) => r['prev_' + key]) : [];
    if (mini && max[j] === 0) cap = 1;
    // Keep the stroke and dotted area on the same dates, including gaps and centered crawl buckets.
    const trend = seriesLayout
      ? line<number | null>().defined(v => v != null && Number.isFinite(v))
          .x((_, index) => x(index)).y(v => top + h * (1 - v! / cap))
          .curve(curveMonotoneX)(current)
      : null;
    const draw = (v: any[]) =>
      curve(v, w, h, cap, mini && !segment && max[j] === 0 ? -1 : 0, reverse, left, top);
    return {
      key,
      current,
      prev,
      reverse,
      cap,
      color: custom?.[key]?.color || inks[i],
      pcolor: lighter[i],
      label: custom?.[key]?.title || tx(labels[key]) || key,
      d: trend ?? draw(current),
      wash: dither && shade && len > 1 && (seriesLayout !== 'crawl' || key === 'avg')
        ? trendArea(current, x, v => top + h * (reverse ? v / cap : 1 - v / cap), top + h)
        : '',
      solid: partialAt < 0 ? null : draw(current.map((v, k) => k < partialAt ? v : null)),
      provisional: partialAt < 0 ? '' : draw(current.map((v, k) => k >= partialAt - 1 ? v : null)),
      p: prev.length ? draw(prev) : '',
    };
  });
  const active = !card && hover >= 0 && hover < len ? rows[hover] : null;
  const ticks = mini
    ? []
    : seriesLayout === 'crawl'
      ? crawlTicks(len, width)
      : seriesLayout
        ? platformTicks(len, width, left, w)
        : dayTicks(len, width, left, w);
  const fmt = (k: string, n: number) => (k === 'position' ? fixed(n) : k === 'ctr' ? pct(n) : num(n));
  const markerDates = new Map<string, Obj[]>();
  for (const n of notes) {
    markerDates.set(n.date, [...(markerDates.get(n.date) || []), n]);
  }
  const ix = (e: React.PointerEvent | React.MouseEvent) =>
    Math.min(
      len - 1,
      Math.max(
        0,
        Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / w) * (len - 1)),
      ),
    );
  function tick(s:typeof series[number],i:number) {
    const n=s.cap*(s.reverse?i:4-i)/4;
    return s.key==='ctr'?Number(n.toPrecision(3))+'%':s.reverse?Number(n.toFixed(2)):compact(n);
  }
  return (<>
    {searchPlot&&<div className="sc-scales fine">{series.map((s,i)=>
      <span key={s.key}><i style={{background:s.color}}/>{s.label} · {i===0?tx('左轴'):i===1?tx('右轴'):tx('独立刻度')} {tick(s,4)}–{tick(s,0)}{s.reverse?' ↑':''}</span>)}</div>}
    <div
      ref={ref}
      className={'plot ' + (mini ? 'mini ' : '') + (onPoint || timeline ? 'interactive' : '')}
      style={{ height }}
      {...(portfolio && len
        ? {
            tabIndex: 0,
            role: 'slider',
            'aria-label': series.map((s) => s.label).join('、') + tx('趋势'),
            'aria-valuemin': 1,
            'aria-valuemax': len,
            'aria-valuenow': active ? hover + 1 : len,
            'aria-valuetext': [active || rows[len - 1], ...(compare ? [active || rows[len - 1]] : [])]
              .map((d, i) => {
                const prefix = i ? 'prev_' : '';
                return [
                  d[prefix + 'date'],
                  ...series.map((s) => s.label + ' ' + num(d[prefix + s.key])),
                ].join(' ');
              })
              .join(' / '),
            onFocus: (event: React.FocusEvent<HTMLDivElement>) => {
              if (event.currentTarget.matches(':focus-visible')) setHover(len - 1);
            },
            onBlur: () => setHover(-1),
            onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
              if (
                event.ctrlKey ||
                event.altKey ||
                event.metaKey ||
                !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'].includes(
                  event.key,
                )
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              setHover((ix) => portfolioCursor(event.key, ix, len));
            },
          }
        : {})}
      onPointerMove={(e) => {
        if (!card) setHover(ix(e));
      }}
      onPointerLeave={() => {
        setHover(-1);
        if (card) leave();
      }}
      onClick={(e) => {
        const r = rows[ix(e)];
        if (!r) return;
        if (timeline) {
          if (card?.pinned && card.date === r.date) {
            hide();
            return;
          }
          show('day', r.date, true);
        } else onPoint?.(r, markerDates.get(r.date) || []);
      }}
    >
      <svg
        width="100%"
        height={height}
        role="img"
        aria-label={series.map((s) => s.label).join('、') + tx('趋势')}
      >
        <defs>
          {dither && <>
            <linearGradient id={id + 'density'} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="white" />
              <stop offset=".65" stopColor="white" stopOpacity=".35" />
              <stop offset="1" stopColor="white" stopOpacity="0" />
            </linearGradient>
            <mask id={id + 'fade'} maskUnits="userSpaceOnUse" x={left} y={top} width={w} height={h}>
              <rect x={left} y={top} width={w} height={h} fill={'url(#' + id + 'density)'} />
            </mask>
          </>}
          {dither && series.map((s, i) => (
            <InkStamp key={s.key} id={id + 'grain' + i} ink={s.color} />
          ))}
          {series.map((s, i) => (
            <linearGradient key={i} id={id + i} x1="0" x2="0" y1="0" y2="1">
              <stop
                offset="0"
                stopColor={s.color}
                stopOpacity={dither ? '.145' : portfolio ? '.18' : mini ? '.055' : timeline ? '.12' : '.08'}
              />
              <stop offset="1" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {!mini &&
          [0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line
                x1={left}
                y1={top + (i * h) / 4}
                x2={w + left}
                y2={top + (i * h) / 4}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
              <text
                x={left - 8}
                y={
                  top +
                  (international ? 7.155 : seriesLayout ? 5.26 : timeline || bing ? 3.905 : 4) +
                  (i * h) / 4
                }
                textAnchor="end"
                style={searchPlot?{fill:'color-mix(in srgb, '+series[0].color+' 60%, currentColor)'}:undefined}>
                {searchPlot?tick(series[0],i):primaryAxis
                  ? compact((primaryAxis.cap * (4 - i)) / 4)
                  : (seriesLayout ? num : compact)(
                      ((series[0]?.cap || 0) * (series[0]?.reverse ? i : 4 - i)) / 4,
                    )}
              </text>
              {dual&&<text x={left+w+7} y={top+i*h/4+4} textAnchor="start" style={{fill:'color-mix(in srgb, '+series[1].color+' 60%, currentColor)'}}>{tick(series[1],i)}</text>}
            </g>
          ))}
        {ticks.map(({ index, position }) => {
          const r = rows[index];
          return (
            <text
              key={index}
              x={position}
              y={height - (international ? 19.19 : seriesLayout ? 13.48 : timeline || bing ? 11.19 : 11)}
              textAnchor="middle"
            >
              {r.hourLabel || String(r.date || r.label || '')
                .slice(5, 10)
                .replace('-', '/') || r.label}
            </text>
          );
        })}
        {markers &&
          updates.map((u, i) => {
            const start = rows.findIndex((r) => r.date >= u.start),
              end = rows.findLastIndex((r) => r.date <= (u.end || day(0)));
            if (start < 0 || end < start || u.start < rows[0]?.date) return null;
            return (
              <g key={i}>
                <rect
                  x={x(start)}
                  y="6"
                  width={Math.max(2, x(end) - x(start))}
                  height={8}
                  rx="3"
                  fill="var(--update-range,#dbeafe)"
                />
                <g
                  transform={'translate(' + (x(start) - 8) + ',2)'}
                  data-google-update-marker="true"
                  style={{ cursor: timeline ? 'pointer' : undefined }}
                  role={timeline ? 'button' : undefined}
                  aria-label={u.name}
                  tabIndex={timeline ? 0 : undefined}
                  onMouseEnter={() => show('google', u.start, false, u)}
                  onMouseLeave={leave}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      show('google', u.start, true, u);
                    }
                  }}
                  onClick={(e) => {
                    if (timeline) {
                      e.stopPropagation();
                      show('google', u.start, true, u);
                    }
                  }}
                >
                  {!timeline && <title>{u.name}</title>}
                  <circle cx="8" cy="8" r="8" stroke="var(--line)" fill="var(--bg)" />
                  <g transform="translate(2.8,2.8)">
                    <Google size={10} />
                  </g>
                </g>
              </g>
            );
          })}
        {markers &&
          rows.map(
            (r, i) =>
              markerDates.has(r.date) && (
                <g
                  key={i}
                  transform={'translate(' + x(i) + ',10)'}
                  data-note-marker="true"
                  style={{ cursor: 'pointer' }}
                  role={timeline ? 'button' : undefined}
                  aria-label={r.date + ' ' + tx('笔记')}
                  tabIndex={timeline ? 0 : undefined}
                  onMouseEnter={() => show('note', r.date, false)}
                  onMouseLeave={leave}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      show('note', r.date, true);
                    }
                  }}
                  onClick={(e) => {
                    if (timeline) {
                      e.stopPropagation();
                      show('note', r.date, true);
                    }
                  }}
                >
                  <circle r="11" fill="transparent" />
                  {!timeline && (
                    <title>
                      {markerDates
                        .get(r.date)
                        ?.map((n) => n.title)
                        .join('\n')}
                    </title>
                  )}
                  <circle r="8" fill="var(--bg)" stroke="var(--line)" />
                  <NoteIcon svg />
                </g>
              ),
          )}
        {rollout && marker >= 0 && finish >= marker && (
          <g pointerEvents="none" aria-label={rollout.name} data-rollout={rollout.start}>
            <rect
              x={x(marker)}
              y={top}
              width={Math.max(x(finish) - x(marker), 1)}
              height={h}
              fill="var(--ink)"
              opacity=".1"
            />
            {[marker, finish].map((n, i) => (
              <line
                key={i}
                x1={x(n)}
                y1={top + h}
                x2={x(n)}
                y2={top}
                stroke="var(--ink)"
                strokeDasharray="3 3"
                strokeOpacity={i ? 0.25 : 0.28}
              />
            ))}
            <g transform={'translate(' + x(marker) + ',8)'}>
              <circle r="6.5" fill="var(--bg)" stroke="var(--ink)" strokeWidth="1.3" />
              <g transform="translate(-4,-4)">
                <Google size={8} />
              </g>
            </g>
          </g>
        )}
        {compare &&
          (portfolio || segment ? [...series].reverse() : series).map((s) => (
            <path
              key={s.key}
              d={s.p}
              fill="none"
              stroke={s.pcolor}
              strokeWidth={mini ? 1 : timeline || bing || international ? 1.75 : 1.6}
              strokeDasharray={mini ? '3 3' : '5 5'}
              opacity={mini && !portfolio && !segment ? 0.86 : 1}
            />
          ))}
        {(portfolio || segment ? [...series].reverse() : series).map((s, i) => (
          <g key={s.key}>
            {s.wash && (
              <g pointerEvents="none">
                <path d={s.wash} fill={'url(#' + id + i + ')'} />
                <path d={s.wash} fill={'url(#' + id + 'grain' + i + ')'}
                  mask={'url(#' + id + 'fade)'} opacity=".12" />
              </g>
            )}
            {!dither && shade &&
              (!portfolio || s.key === 'clicks') &&
              (seriesLayout !== 'crawl' || s.key === 'avg') &&
              (!mini || s.current.some((v) => v > 0)) &&
              s.d &&
              len > 1 &&
              s.current.every((v) => v != null) && (
                <path
                  d={s.d + 'L' + x(len - 1) + ' ' + (h + top) + 'L' + x(0) + ' ' + (h + top) + 'Z'}
                  fillOpacity={timeline || portfolio ? 0.6 : 1}
                  fill={'url(#' + id + (portfolio || segment ? series.length - i - 1 : i) + ')'}
                />
              )}
            <path
              d={s.solid ?? s.d}
              fill="none"
              stroke={s.color}
              strokeOpacity={seriesLayout === 'crawl' && s.key === 'daily' ? 0.34 : 1}
              strokeWidth={
                mini || (seriesLayout === 'crawl' && s.key === 'daily')
                  ? 1.5
                  : timeline || bing || international || seriesLayout
                    ? 1.75
                    : 1.65
              }
              strokeLinejoin={
                timeline || bing || international || segment || seriesLayout || portfolio ? 'miter' : 'round'
              }
              strokeLinecap={
                timeline || bing || international || segment || seriesLayout || portfolio ? 'butt' : 'round'
              }
            />
            {s.provisional && (
              <path d={s.provisional} fill="none" stroke={s.color} strokeWidth={1.8}
                strokeDasharray="2 4" strokeLinecap="round" />
            )}
            {bing && s.key==='position' && s.prev.map((v,k) =>
              v != null && s.prev[k-1]==null && s.prev[k+1]==null &&
              <circle key={'prev'+k} r={3.25} cx={x(k)} cy={top+h*v/s.cap} fill="var(--bg)" stroke={s.pcolor} strokeWidth={1.75} />
            )}
            {len > 1 && s.current.map((v, k) =>
              v != null && s.current[k - 1] == null && s.current[k + 1] == null &&
              <circle key={k} r={2.5} cx={x(k)} cy={top + h * (s.reverse ? v / s.cap : 1 - v / s.cap)}
                fill={s.color} />
            )}
            {len === 1 && s.current[0] != null && (
              <circle
                r={3}
                cx={x(0)}
                cy={top + h * (s.reverse ? s.current[0] / s.cap : 1 - s.current[0] / s.cap)}
                fill={s.color}
              />
            )}
          </g>
        ))}
        {active && (
          <g
            style={{
              transform: 'translateX(' + x(hover) + 'px)',
              transition: 'transform 95ms ease-out',
              pointerEvents: 'none',
            }}
          >
            <line
              x1={0}
              x2={0}
              y1={top}
              y2={top + h}
              stroke="var(--muted)"
              strokeOpacity={timeline || portfolio ? 1 : 0.5}
              style={
                timeline
                  ? { stroke: 'var(--cursor-line,#ccc)' }
                  : portfolio
                    ? { stroke: '#a1a1aa' }
                    : undefined
              }
              strokeDasharray={timeline || portfolio ? undefined : '3 3'}
            />
            {[...(timeline && compare ? ['prev_'] : []), ''].map((prefix) =>
              (portfolio ? [...series].reverse() : series).map((s) => {
                const value = active[prefix + s.key];
                if (value == null) return null;
                return (
                  <circle
                    key={prefix + s.key}
                    cx={0}
                    style={{ transition: 'cy 95ms ease-out' }}
                    cy={top + h * (s.reverse ? value / s.cap : 1 - value / s.cap)}
                    r={timeline ? 4 : portfolio ? 3 : 3.7}
                    fill={prefix ? s.pcolor : s.color}
                    stroke={portfolio ? 'var(--bg)' : 'white'}
                    strokeWidth={timeline || portfolio ? 2 : 1}
                  />
                );
              }),
            )}
          </g>
        )}
      </svg>
      {card && timeline && (
        <TimelineCard
          anchor={card}
          notes={markerDates.get(card.date) || []}
          x={x(
            Math.max(
              0,
              rows.findIndex((r) => r.date === card.date),
            ),
          )}
          width={width}
          compare={timeline}
          close={hide}
          stay={stay}
          leave={leave}
          pin={() => setCard((c) => (c?.pinned ? c : c ? { ...c, pinned: true } : null))}
          logo={<Google size={14} />}
        />
      )}
      {active && timeline && (
        <TimelineTip x={x(hover)} width={width}>
          <header>
            <b>{tooltipDate(active.date, tx('点击') !== '点击')}</b>{' '}
            {active.missing ? <span> · {tx('未返回数据')}</span> : active.partial && <span> · {tx('未定稿')}</span>}
            {compare && tipPrevious && active.prev_date && (
              <span> VS {tooltipDate(active.prev_date, tx('点击') !== '点击')}</span>
            )}
          </header>
          {updates
            .filter((u) => u.start === active.date)
            .map((u, i) => (
              <aside key={i}>
                <Google size={16} />
                <b>{u.name}</b>
              </aside>
            ))}
          {markerDates.get(active.date)?.map((n) => (
            <p key={n.id} className="timeline-annotation sensitive">
              {n.title}
            </p>
          ))}
          {series.map((s) => (
            <div key={s.key}>
              <Dot color={s.color} />
              <span>{s.label}:</span>
              <b>
                {s.key === 'clicks' || s.key === 'impressions'
                  ? compact(active[s.key])
                  : fmt(s.key, active[s.key])}
              </b>
              {compare && tipPrevious && active['prev_' + s.key] != null && (
                <>
                  <span className="muted">VS</span>
                  <Dot color={s.pcolor} />
                  <b>
                    {s.key === 'clicks' || s.key === 'impressions'
                      ? compact(active['prev_' + s.key])
                      : fmt(s.key, active['prev_' + s.key])}
                  </b>
                </>
              )}
            </div>
          ))}
        </TimelineTip>
      )}
      {active && rollout && (
        <TimelineTip className="chart-tip rollout-tip" x={x(hover)} width={width}>
          <header className="between">
            <b>{active.date}</b>
            <span className="muted">
              {tx(active.date < rollout.start ? '更新前' : active.date > rollout.end ? '更新后' : '推送期')}
            </span>
          </header>
          {series.map((s) => (
            <div key={s.key}>
              <Dot color={s.color} />
              <span>{s.label}</span>
              <b>{num(active[s.key])}</b>
            </div>
          ))}
        </TimelineTip>
      )}
      {active && portfolio && !rollout && (
        <TimelineTip className="chart-tip portfolio-tip" x={x(hover)} width={width}>
          {[active.date, active.prev_date].map((date, di) => {
            const [weekday, label] = portfolioDay(date, tx('点击') !== '点击');
            return (
              <React.Fragment key={di}>
                <span aria-hidden="true" />
                <div className={'portfolio-day' + (di ? ' prior' : '')}>
                  <div className="muted">{weekday}</div>
                  <div>{label}</div>
                </div>
              </React.Fragment>
            );
          })}
          {series.map((s) => {
            const value = active[s.key],
              previous = active['prev_' + s.key],
              diff = change(value, previous);
            return (
              <React.Fragment key={s.key}>
                <span className="portfolio-kind muted">
                  <Dot color={s.color} />
                  {s.label}
                </span>
                <span className="portfolio-count">{num(value)}</span>
                <span>
                  <Arrow n={diff} percent empty={diff === 0 ? '0%' : '—'} />
                </span>
                <span className="portfolio-count">{num(previous)}</span>
              </React.Fragment>
            );
          })}
        </TimelineTip>
      )}
      {active &&
        !timeline &&
        !rollout &&
        !portfolio &&
        (!seriesLayout || series.some((s) => active[s.key] != null)) && (
          <div
            className="chart-tip"
            style={{
              left: Math.min(
                Math.max(0, x(hover) + (x(hover) > width / 2 ? -211 : 12)),
                Math.max(0, width - 201),
              ),
              top: mini ? -36 : 28,
            }}
          >
            <b>{active.date || active.label}</b>{active.missing ? <span> · {tx('未返回数据')}</span> : active.partial && <span> · {tx('未定稿')}</span>}
            {compare && tipPrevious && active.prev_date && <small> vs {active.prev_date}</small>}
            {series
              .filter((s) => !seriesLayout || active[s.key] != null)
              .map((s) => (
                <div key={s.key}>
                  <Dot color={s.color} />
                  <span>{s.label}</span>
                  <b>{fmt(s.key, active[s.key])}</b>
                  {compare && tipPrevious && <small>{fmt(s.key, active['prev_' + s.key])}</small>}
                </div>
              ))}
            {!timeline && markerDates.get(active.date)?.map((n, i) => <p key={i}>{n.title}</p>)}
            {!timeline &&
              updates
                .filter(
                  (u) =>
                    u.start >= rows[0]?.date && u.start <= active.date && (u.end || day(0)) >= active.date,
                )
                .map((e, i) => <p key={i}>{e.name}</p>)}
          </div>
        )}
    </div>
  </>);
}
