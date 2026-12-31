import { useEffect, useRef, useState, type ReactNode } from 'react';

const labels = ['国家 / 城市', '终端', '进站来源', '访问路径', '浏览 / 可见时间', '联系事件', '最后访问 ↓'];
const minimum = [158, 86, 150, 140, 146, 96, 120];
const defaults = [310, 100, 164, 246, 162, 114, 132];
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const floorWidth = sum(minimum);

// Preserve proportions of the space above each column's readable minimum.
function fit(saved: number[], available: number) {
  const extra = Math.max(0, available - floorWidth);
  const weights = sum(saved) > floorWidth ? saved : defaults;
  const total = sum(weights) - floorWidth;
  return minimum.map((min, i) => min + extra * (weights[i] - min) / total);
}

const key = 'studio.visitors.widths.v1';
type Widths = number[] | null;

export function useVisitWidths() {
  const [widths, set] = useState<Widths>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (Array.isArray(saved) && saved.length === 6) saved.splice(3, 0, 190);
      if (
        Array.isArray(saved) &&
        saved.length === labels.length &&
        saved.every((w, i) => Number.isFinite(w) && w > 0 && w <= 4096)
      )
        set(saved.map((w, i) => Math.max(w, minimum[i])));
    } catch {
      /* Storage may be unavailable. */
    }
  }, []);
  function save(next: Widths) {
    set(next);
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch {
      /* Keep the in-memory widths. */
    }
  }
  return { widths, save };
}

export function VisitTable({
  widths,
  save,
  children,
}: ReturnType<typeof useVisitWidths> & { children: ReactNode }) {
  const row = useRef<HTMLTableRowElement>(null);
  const drag = useRef<{ id: number; x: number; base: number[] } | null>(null);
  const [preview, setPreview] = useState<Widths>(null);
  const [available, setAvailable] = useState(sum(defaults));
  useEffect(() => {
    const container = row.current?.closest('table')?.parentElement;
    if (!container) return;
    const update = () => setAvailable(container.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const current = fit(preview || widths || defaults, available);
  function measure() {
    return Array.from(row.current!.cells, (cell, i) =>
      Math.max(minimum[i], cell.getBoundingClientRect().width),
    );
  }
  function resize(base: number[], index: number, delta: number) {
    const next = base.slice();
    const step = index === base.length - 1 ? -1 : 1;
    if (delta < 0) {
      const released = Math.min(-delta, base[index] - minimum[index]);
      next[index] -= released;
      next[index + step] += released;
    } else {
      for (let j = index + step; j >= 0 && j < next.length && delta > 0; j += step) {
        const take = Math.min(delta, next[j] - minimum[j]);
        next[j] -= take;
        next[index] += take;
        delta -= take;
      }
    }
    return next;
  }
  function cancel() {
    drag.current = null;
    setPreview(null);
  }
  return (
    <table
      className="visit-sized"
      style={{
        minWidth: floorWidth,
        width: '100%',
        tableLayout: 'fixed',
        whiteSpace: 'normal',
        borderCollapse: 'collapse',
      }}
    >
        <colgroup>
          {current.map((width, i) => (
            <col key={i} style={{ width }} />
          ))}
        </colgroup>
      <thead>
        <tr ref={row}>
          {labels.map((label, i) => (
            <th key={label} scope="col" style={{ position: 'relative', textAlign: 'left', padding: 14 }}>
              {label}
              <span
                className="visit-grip"
                role="separator"
                aria-label={'调整列宽 ' + label}
                aria-orientation="vertical"
                tabIndex={0}
                aria-valuemin={minimum[i]}
                aria-valuemax={Math.max(available, floorWidth) - floorWidth + minimum[i]}
                aria-valuenow={Math.round(current[i])}
                title="拖动调整列宽，也可用左右方向键"
                onPointerDown={(e) => {
                  if (e.button !== 0 || !e.isPrimary || drag.current) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { id: e.pointerId, x: e.clientX, base: measure() };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (d?.id === e.pointerId) setPreview(resize(d.base, i, e.clientX - d.x));
                }}
                onPointerUp={(e) => {
                  const d = drag.current;
                  if (d?.id !== e.pointerId) return;
                  if (e.clientX !== d.x) save(resize(d.base, i, e.clientX - d.x));
                  cancel();
                }}
                onLostPointerCapture={cancel}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  save(resize(measure(), i, (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 10)));
                }}
              />
            </th>
          ))}
        </tr>
      </thead>
      {children}
    </table>
  );
}
