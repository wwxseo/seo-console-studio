'use client';

import { useId, useState, type CSSProperties } from 'react';
import { Activity, Users, Eye, Flag, Gauge, Timer, MessageCircle, FileText } from 'lucide-react';
import {
  Area,
  ReferenceLine,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  usePlotArea,
} from 'recharts';
import { InkStamp, InkTrend, useTileCursor } from './gsc-ink';
import { inks, Rolling } from './chart';
import { Arrow } from './ui';
import { useWork, compact, num, type Obj } from './data';
import { useText } from './i18n';
import { gaCards, gaCardValues, gaSeries, rollingWeek } from './ga-trend';

const icons = [Activity, Users, Eye, Gauge, Timer, MessageCircle, FileText, Flag];
const mutedLine = '#8996ae';
const metricColor = (metric: string) => inks[gaCards.findIndex((k) => k === metric) % 4] ?? inks[0];
const short = (n: number | null) => (n != null && Math.abs(n) >= 100000 ? compact(n) : num(n));

export function AnalyticsTiles({
  days,
  totals,
  prior,
  metric,
  choose,
  names,
  compare,
}: {
  days: Obj[];
  totals?: Obj;
  prior?: Obj;
  metric: string;
  choose: (metric: string) => void;
  names: Record<string, string>;
  compare: boolean;
}) {
  const cursor = useTileCursor(days);
  const tx = useText();
  return (
    <div className="ink-tiles ga-tiles">
      {gaCards.map((key, i) => {
        const { value, before, diff } = gaCardValues(totals, prior, key);
        const Icon = icons[i];
        const display = (v: number | null) =>
          v == null
            ? '—'
            : key === 'engagementRate'
              ? (100 * v).toFixed(1) + '%'
              : key === 'avgSeconds'
                ? Math.round(v) + 's'
                : short(v);
        const extra =
          key === 'form_start'
            ? ' / ' + short(totals?.form_submit)
            : key === 'keyEvents'
              ? ' / ' +
                (totals?.sessionKeyEventRate == null
                  ? '—'
                  : (100 * totals.sessionKeyEventRate).toFixed(1) + '%')
              : '';

        return (
          <button
            key={key}
            type="button"
            aria-pressed={key === metric}
            onClick={() => choose(key)}
            {...cursor.events}
            style={{ '--ink-color': inks[i % 4] } as CSSProperties}
          >
            <div className="flex gap6 metric-name" title={num(value)}>
              <Icon size={14} color={inks[i % 4]} />
              {tx(
                key === 'form_start'
                  ? '开始填表 / 提交表单'
                  : key === 'keyEvents'
                    ? '关键事件 / 会话关键事件率'
                    : key === 'avgSeconds'
                      ? '平均互动时长'
                      : names[key],
              )}
            </div>
            <Rolling value={display(value) + extra} />
            {compare && (
              <div className="flex gap6 metric-sub">
                <Arrow
                  n={diff != null && Math.abs(diff) < 0.5 ? 0 : diff}
                  percent
                  empty={diff == null ? '—' : '0%'}
                />
                <span title={num(before)}>vs {display(before)}</span>
              </div>
            )}
            <InkTrend rows={days} metric={key} ink="var(--trend-color)" cursor={cursor} />
          </button>
        );
      })}
    </div>
  );
}

// Use a single fill so the tooltip, selection targets and legend have one entry per period.
function PlotInk({ id, ink }: { id: string; ink: string }) {
  const box = usePlotArea();
  if (!box || box.width <= 0 || box.height <= 0) return null;
  const { x, y, width, height } = box;
  return (
    <defs>
      <InkStamp id={id + 'dots'} ink={ink} />
      <linearGradient id={id + 'wash'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor={ink} stopOpacity=".23" />
        <stop offset="1" stopColor={ink} stopOpacity=".01" />
      </linearGradient>
      <linearGradient id={id + 'fade'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="white" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id={id + 'mask'}>
        <rect width={width} height={height} fill={'url(#' + id + 'fade)'} />
      </mask>
      <pattern id={id} x={x} y={y} width={width} height={height} patternUnits="userSpaceOnUse">
        <rect width={width} height={height} fill={'url(#' + id + 'wash)'} />
        <rect
          width={width}
          height={height}
          fill={'url(#' + id + 'dots)'}
          mask={'url(#' + id + 'mask)'}
          opacity=".19"
        />
      </pattern>
    </defs>
  );
}

export function AnalyticsTrend({
  days,
  prior,
  priorStart,
  compare,
  metric,
  fmt,
  notes = [],
}: {
  notes?: Obj[];
  days: Obj[];
  prior: Obj[];
  priorStart: string;
  compare: boolean;
  metric: string;
  fmt: (key: string, value: number) => string;
}) {
  const tx = useText();
  const id = 'gaInk' + useId().replace(/[^a-z0-9]/gi, '');
  const ink = metricColor(metric);
  const w = useWork(),
    hourly = days[0]?.hour != null;
  const byDay = new Map<string, Obj[]>();
  for (const n of notes) byDay.set(n.date, [...(byDay.get(n.date) ?? []), n]);
  const show = (date: string, notes: Obj[]) => w.detail('notesAt', { date, notes });

  const [rolling, toggle] = useState(false);
  const canRoll = !hourly && days.length >= 7;
  const raw = gaSeries(days, metric, compare ? prior : [], priorStart);
  const series = canRoll && rolling ? rollingWeek(raw) : raw;
  const reported = raw.filter((p) => p.now != null).length;
  const continuous = /Rate$|^ctr$|^position$|^avgSeconds$/.test(metric);
  const isolated =
    (key: 'now' | 'before', color: string) =>
    ({ index, cx, cy }: { index: number; cx?: number; cy?: number }) =>
      series[index]?.[key] != null && series[index - 1]?.[key] == null && series[index + 1]?.[key] == null ? (
        <circle key={index} cx={cx} cy={cy} r={3} fill={color} />
      ) : (
        <g key={index} />
      );
  return (
    <>
      <div className="sc-scales fine">
        {canRoll && (
          <button type="button" className="rv-action" aria-pressed={rolling} onClick={() => toggle(!rolling)}>
            {tx(rolling ? '7 日滚动均值' : '日视图')} ⇄
          </button>
        )}{' '}
        {tx('本期有记录')} {reported} / {series.length} {tx(hourly ? '小时' : '天')}
        {reported < series.length && <span>{tx(hourly ? '缺失小时留空' : '缺失日期留空')}</span>}
        {compare && (
          <span>
            {tx('对比期')} {raw.filter((p) => p.before != null).length} / {series.length}{' '}
            {tx(hourly ? '小时' : '天')}
          </span>
        )}
      </div>
      {hourly && notes.length > 0 && (
        <button onClick={() => show(notes[0].date, notes)}>
          {tx('笔记')} · {notes.length}
        </button>
      )}
      <ResponsiveContainer width="100%" height={232}>
        <ComposedChart data={series} margin={{ top: 12, right: 22, left: 0, bottom: 6 }}>
          {!hourly &&
            Array.from(byDay, ([date, group]) => {
              const hue = group.some((n) => n.scope === 'all') ? inks[1] : inks[0];
              const title = group
                .map(
                  (n) =>
                    tx(n.scope === 'all' ? '全站' : '指定页面') +
                    ' · ' +
                    tx(n.category || '笔记') +
                    ' · ' +
                    n.title,
                )
                .join(' / ');
              return (
                <ReferenceLine
                  key={date}
                  x={date}
                  stroke={hue}
                  strokeDasharray="2 4"
                  label={({ viewBox: b }: any) => (
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={title}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') show(date, group);
                      }}
                      style={{ cursor: 'pointer' }}
                      onClick={() => show(date, group)}
                    >
                      <title>{title}</title>
                      <circle cx={b.x} cy={b.y + 4} r="6" fill={hue} stroke="var(--bg)" />
                    </g>
                  )}
                />
              );
            })}
          <PlotInk id={id} ink={ink} />
          <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="var(--line)" />
          <XAxis
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: 'var(--muted)' }}
            tickMargin={9}
            dataKey="date"
            tickFormatter={(s) => (hourly ? s.slice(-5) : s.slice(5))}
            minTickGap={28}
            padding={{ left: 4, right: 4 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: 'var(--muted)' }}
            reversed={metric === 'position'}
            allowDecimals={continuous}
            width={72}
            tickFormatter={(v) => fmt(metric, v)}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3' }}
            contentStyle={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 6 }}
            formatter={(v, name, item) => [
              fmt(metric, Number(v)),
              item.dataKey === 'before' && item.payload?.beforeDate
                ? name + ' ' + item.payload.beforeDate
                : name,
            ]}
          />
          <Area
            type="monotone"
            dataKey="now"
            name={tx('本期')}
            stroke={ink}
            strokeWidth={2}
            fill={'url(#' + id + ')'}
            fillOpacity={1}
            isAnimationActive={false}
            connectNulls={false}
            dot={isolated('now', ink)}
            activeDot={{ r: 4, fill: ink, stroke: 'var(--bg)' }}
          />
          {compare && (
            <Line
              type="monotone"
              dataKey="before"
              name={tx('对比期')}
              stroke={mutedLine}
              strokeWidth={1.65}
              strokeDasharray="4 4"
              isAnimationActive={false}
              connectNulls={false}
              dot={isolated('before', mutedLine)}
              activeDot={{ r: 3, fill: mutedLine, stroke: 'var(--bg)' }}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </>
  );
}

export function AnalyticsLegend({ metric, compare }: { metric: string; compare: boolean }) {
  const tx = useText();
  return (
    <div className="ga-legend fine" style={{ '--ga-ink': metricColor(metric) } as CSSProperties}>
      <span>{tx('本期')}</span>
      {compare && <span>{tx('对比期')}</span>}
    </div>
  );
}
