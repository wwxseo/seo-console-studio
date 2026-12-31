import { useEffect, useRef, useState, type ReactNode } from 'react';

const labels = ['国家 / 城市', '终端', '进站来源', '访问路径', '浏览 / 可见时间', '联系事件', '最后访问 ↓'];
const minimum = [158, 86, 150, 140, 146, 96, 120];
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
  const current = preview || widths;
  function measure() {
    return Array.from(row.current!.cells, (cell, i) =>
      Math.max(minimum[i], cell.getBoundingClientRect().width),
    );
  }
  function resize(base: number[], index: number, delta: number) {
    return base.map((w, i) => (i === index ? Math.min(4096, Math.max(minimum[i], w + delta)) : w));
  }
  function cancel() {
    drag.current = null;
    setPreview(null);
  }
  return (
    <table
      className={current ? 'visit-sized' : undefined}
      style={{
        minWidth: current ? 0 : 960,
        width: current ? current.reduce((a, b) => a + b, 0) : '100%',
        tableLayout: current ? 'fixed' : 'auto',
        whiteSpace: current ? 'normal' : 'nowrap',
        borderCollapse: 'collapse',
      }}
    >
      {current && (
        <colgroup>
          {current.map((width, i) => (
            <col key={i} style={{ width }} />
          ))}
        </colgroup>
      )}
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
                aria-valuemax={4096}
                aria-valuenow={Math.round(
                  current?.[i] ?? row.current?.cells[i]?.getBoundingClientRect().width ?? minimum[i],
                )}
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
