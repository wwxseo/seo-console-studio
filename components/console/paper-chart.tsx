'use client';
import React, { useId } from 'react';
import { change, compact, fixed, num, pct, type Obj } from './data';
import { useText } from './i18n';
import { reportScale, reportLine, chartTicks, paperSpark } from './paper-model';
const blue = '#4285f4',
  purple = '#9333ea';
const palette = [
  '#9ca3af',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#14b8a6',
  '#6366f1',
];
type Entry = { label: string; color: string; values: number[]; prior?: boolean; secondary?: boolean };
function CalendarChart({
  title,
  entries,
  dates,
  notes = [],
  multi = false,
}: {
  title: string;
  entries: Entry[];
  dates: string[];
  notes?: Obj[];
  multi?: boolean;
}) {
  const gradient = 'report' + useId().replace(/\W/g, '');
  if (!dates.length || !entries.length) return <h2>{title}</h2>;
  const cap = (second: boolean) =>
    reportScale(
      entries.filter((e) => !!e.secondary === second).reduce((max, e) => Math.max(max, ...e.values), 0),
    );
  const left = cap(false),
    right = cap(true),
    height = multi ? 200 : 240;
  const x = (i: number) => (dates.length < 2 ? 500 : (i / (dates.length - 1)) * 1000);
  const ticks = chartTicks(dates.length);
  const plot = (e: Entry) => reportLine(e.values, e.secondary ? right : left, height);
  const marks = notes
    .map((n, i) => ({ idx: i, day: dates.indexOf(n.date), title: n.title }))
    .filter((x) => x.day >= 0);
  return (
    <>
      <h2>
        {title}
        <span className="pr-legend">
          {entries.map((v, i) => (
            <span key={i}>
              <i style={{ borderColor: v.color, borderTopStyle: v.prior ? 'dashed' : 'solid' }} />
              {v.label}
            </span>
          ))}
        </span>
      </h2>
      <div className={'pr-calendar' + (multi ? ' pr-multi' : '')} style={{ height }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="pr-axis" style={{ top: i * 25 + '%' }}>
            {compact((left * (4 - i)) / 4)}
          </span>
        ))}
        {!multi &&
          [0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="pr-axis pr-right" style={{ top: i * 25 + '%' }}>
              {compact((right * (4 - i)) / 4)}
            </span>
          ))}
        {ticks.map((i) => (
          <span className="pr-x" key={i} style={{ left: x(i) / 10 + '%' }}>
            {dates[i].slice(5).replace('-', '/')}
          </span>
        ))}
        <svg viewBox={'0 0 1000 ' + height} preserveAspectRatio="none" role="img" aria-label={title}>
          {!multi && (
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={blue} stopOpacity=".3" />
                <stop offset="1" stopColor={blue} stopOpacity=".03" />
              </linearGradient>
            </defs>
          )}
          {[0, 1, 2, 3, 4].map((i) => (
            <line
              key={i}
              x1={0}
              x2={1000}
              y1={(i * height) / 4}
              y2={(i * height) / 4}
              stroke="#e6e6e6"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {!multi && (
            <path
              d={plot(entries[0]) + ' L1000,' + height + ' L0,' + height + ' Z'}
              fill={'url(#' + gradient + ')'}
            />
          )}
          {(multi ? entries : [...entries.slice(1), entries[0]]).map((e, i) => (
            <React.Fragment key={i}>
              <path
                d={plot(e)}
                stroke={e.color}
                fill="none"
                strokeWidth={e.prior ? 1.5 : 2}
                strokeDasharray={e.prior ? '5 4' : undefined}
                opacity={e.prior ? 0.7 : undefined}
                vectorEffect="non-scaling-stroke"
              />
              {dates.length === 1 && (
                <circle
                  cx={500}
                  cy={height - (height * e.values[0]) / (e.secondary ? right : left)}
                  r={4}
                  fill={e.color}
                />
              )}
            </React.Fragment>
          ))}
          {marks.map((m) => (
            <line
              key={m.idx}
              x1={x(m.day)}
              x2={x(m.day)}
              y1={0}
              y2={height}
              stroke="#111"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {marks.map((m) => (
          <span className="pr-spot" key={m.idx} title={m.title} style={{ left: x(m.day) / 10 + '%' }}>
            {m.idx + 1}
          </span>
        ))}
      </div>
    </>
  );
}
export function ReportTrend({ rows, notes, compare }: { rows: Obj[]; notes: Obj[]; compare: boolean }) {
  const tx = useText();
  const entries: Entry[] = [{ label: tx('点击'), color: blue, values: rows.map((v) => v.clicks || 0) }];
  if (compare)
    entries.push({
      label: tx('上期点击'),
      prior: true,
      color: blue,
      values: rows.map((v) => v.prev_clicks || 0),
    });
  entries.push({
    label: tx('展示'),
    secondary: true,
    color: purple,
    values: rows.map((v) => v.impressions || 0),
  });
  return (
    <CalendarChart
      title={tx('每日点击和展示')}
      entries={entries}
      dates={rows.map((v) => v.date)}
      notes={notes}
    />
  );
}
export function LanguageChart({ rows, labels }: { rows: Obj[]; labels: string[] }) {
  const tx = useText();
  return (
    <CalendarChart
      title={tx('语言分析 · 每日点击')}
      multi
      dates={rows.map((v) => v.date)}
      entries={labels.map((label, i) => ({
        color: palette[i % palette.length],
        label,
        values: rows.map((v) => v.points[i] || 0),
      }))}
    />
  );
}
export function PaperSpark({
  seq,
  rank = false,
  prior,
  color = blue,
}: {
  seq?: number[];
  rank?: boolean;
  prior?: number[];
  color?: string;
}) {
  const high = prior ? Math.max(0, ...prior, ...(seq || [])) : undefined;
  const line = paperSpark(seq || [], rank, high),
    other = prior && paperSpark(prior, false, high);
  if (!line) return <>—</>;
  return (
    <svg width="90" height="22" viewBox="0 0 90 22" className="pr-mini" aria-hidden="true">
      {other && (
        <polyline
          points={other}
          fill="none"
          stroke={color}
          strokeWidth={1}
          strokeDasharray="3 3"
          opacity=".5"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
export function Stat({ k, t, label }: { k: string; t: Obj; label: string }) {
  const tx = useText(),
    cur = t[k],
    prev = t['prev_' + k],
    rank = k === 'position';
  const value = (v: any) => (k === 'ctr' ? pct(v) : rank ? fixed(v) : num(v));
  const diff = rank && prev != null && cur != null ? prev - cur : change(cur, prev),
    round = diff == null ? 0 : +fixed(diff, rank || k === 'ctr' ? 1 : 0);
  return (
    <div>
      <div className="pr-cap">
        <i />
        {tx(label)}
      </div>
      <div className="pr-value">{value(cur)}</div>
      {prev != null && (
        <div className="pr-sub">
          {round !== 0 && (
            <span className={round > 0 ? 'pr-good' : 'pr-bad'}>
              {round > 0 ? '▲' : '▼'}
              {Math.abs(round)}
              {rank ? '' : '%'}{' '}
            </span>
          )}
          {tx('上期')} {value(prev)}
        </div>
      )}
    </div>
  );
}
