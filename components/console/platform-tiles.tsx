'use client';
import React from 'react';
import { inks, Rolling } from './chart';
import { InkTrend, useTileCursor } from './gsc-ink';
import type { Obj } from './data';

type Item = {
  title: string;
  value: string;
  hint?: React.ReactNode;
  metric?: string;
  caption?: string;
  unit?: string;
  color?: string;
  selected?: boolean;
  select?: () => void;
};

// Each group shares a calendar. Status-only tiles get a flat texture, never a synthetic line.
export function PlatformTiles({ rows, items }: { rows: Obj[]; items: Item[] }) {
  const cursor = useTileCursor(rows);
  return (
    <div className="platform-summary">
      <div className="ink-tiles platform-tiles" style={{ '--tile-count': items.length } as React.CSSProperties}>
        {items.map(({ title, value, hint, metric, caption, unit, color, selected, select }, i) => {
          const active = metric && rows.some(r => !r.missing && Number.isFinite(r[metric]));
          const Tag = select ? 'button' : 'div';
          return (
            <Tag className="platform-tile" key={title}
              {...(select ? { type: 'button' as const, onClick: select, 'aria-pressed': selected }
                : active ? { tabIndex: 0, role: 'group', 'aria-label': title } : {})}
              {...(active ? cursor.events : {})}
              style={{ '--ink-color': color || inks[i % inks.length] } as React.CSSProperties}>
              <div className="metric-name flex gap6"><i aria-hidden="true" />{title}</div>
              <Rolling value={value} />
              {hint != null && <div className="platform-hint">{hint}</div>}
              {active && metric ? (
                <div className="platform-strip">
                  {caption && <div className="platform-caption">{caption}</div>}
                  <InkTrend rows={rows} metric={metric} cursor={cursor} unit={unit} ink="var(--trend-color)" />
                </div>
              ) : <div className="platform-grain" aria-hidden="true" />}
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
