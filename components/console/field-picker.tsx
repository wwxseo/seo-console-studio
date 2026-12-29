'use client';
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ChevronDown, Calendar, Check } from 'lucide-react';
import { useText } from './i18n';
import { day, domain } from './data';

function usePicker() {
  const target = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  const id = useId();
  const close = (refocus = true) => {
    toggle(false);
    if (refocus) target.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const el = panel.current,
      anchor = target.current;
    if (!open || !el || !anchor) return;
    const align = () => {
      const box = anchor.getBoundingClientRect(),
        pad = 8;
      const h = el.offsetHeight,
        w = el.offsetWidth;
      el.style.left = Math.max(pad, Math.min(box.left, innerWidth - w - pad)) + 'px';
      const top = innerHeight - box.bottom >= h + pad || box.top < h + pad ? box.bottom + 4 : box.top - h - 4;
      el.style.top = Math.max(pad, Math.min(top, innerHeight - h - pad)) + 'px';
    };
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(false);
    };
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
        return;
      }
      if (
        !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ||
        (e.target instanceof HTMLInputElement && ['Home', 'End'].includes(e.key)) ||
        el.classList.contains('calendar-surface')
      )
        return;
      const b = Array.from(el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      if (!b.length) return;
      e.preventDefault();
      const i = b.findIndex((x) => x === document.activeElement);
      b[
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? b.length - 1
            : ((i < 0 && e.key === 'ArrowUp' ? 0 : i) + (e.key === 'ArrowDown' ? 1 : -1) + b.length) %
              b.length
      ].focus();
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    observer.observe(anchor);
    (
      el.querySelector<HTMLElement>('input') ??
      el.querySelector<HTMLElement>('[aria-selected=true]') ??
      el.querySelector<HTMLElement>('button.current:not(:disabled)') ??
      el.querySelector<HTMLElement>('button:not(:disabled)')
    )?.focus({ preventScroll: true });
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', keyboard, true);
    window.addEventListener('scroll', align, true);
    window.addEventListener('resize', align);
    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', keyboard, true);
      window.removeEventListener('scroll', align, true);
      window.removeEventListener('resize', align);
    };
  }, [open]);
  return { target, panel, open, toggle, close, id };
}
export function PropertyField({
  value,
  onChange,
  current,
  sites,
}: {
  value: string;
  onChange: (v: string) => void;
  current: string;
  sites: string[];
}) {
  const tx = useText(),
    p = usePicker();
  const [q, search] = useState('');
  const matches = sites.filter((site) => site.toLowerCase().includes(q.trim().toLowerCase()));
  const select = (s: string) => {
    onChange(s);
    p.close();
  };
  const open = () => {
    search('');
    p.toggle(true);
  };
  return (
    <>
      <button
        type="button"
        ref={p.target}
        className={'field-choice' + (!value ? ' muted' : '')}
        aria-haspopup="dialog"
        aria-expanded={p.open}
        aria-controls={p.open ? p.id : undefined}
        onClick={() => (p.open ? p.close() : open())}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            open();
          }
        }}
      >
        <span className="clip">{domain(value) || tx('选一个站点')}</span>
        <ChevronDown size={14} />
      </button>
      {p.open &&
        createPortal(
          <div
            ref={p.panel}
            id={p.id}
            className="choice-surface property-surface"
            role="dialog"
            aria-label={tx('选一个站点')}
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              className="textctl"
              placeholder={tx('搜索站点')}
              aria-label={tx('搜索站点')}
              value={q}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length) {
                  e.preventDefault();
                  select(matches[0]);
                }
              }}
            />
            <div>
              {matches.map((s) => (
                <button key={s} type="button" onClick={() => select(s)} title={s}>
                  <span className="clip">{s}</span>
                  {s === current && <small>{' ' + tx('（当前站点）')}</small>}
                  {s === value && <Check size={14} />}
                </button>
              ))}
              {!matches.length && <p className="fine">{tx('没有匹配的站点')}</p>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
export function ChoiceField({
  value,
  options,
  onChange,
  label,
  disabled = false,
}: {
  value: string | number;
  options: Record<string, string>;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const tx = useText(),
    p = usePicker();
  const chosen = options[value] ?? '';
  return (
    <>
      <button
        ref={p.target}
        className="field-choice"
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-controls={p.open ? p.id : undefined}
        aria-haspopup="listbox"
        aria-expanded={p.open}
        onClick={() => p.toggle(!p.open)}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            p.toggle(true);
          }
        }}
      >
        <span className="clip">{tx(chosen)}</span>
        <ChevronDown size={14} />
      </button>
      {p.open &&
        createPortal(
          <div
            ref={p.panel}
            id={p.id}
            className="choice-surface"
            style={{ minWidth: Math.max(112, p.target.current?.clientWidth || 0) }}
            role="listbox"
            aria-label={label || tx(chosen)}
            onClick={(e) => e.stopPropagation()}
          >
            {Object.entries(options).map(([k, v]) => (
              <button
                type="button"
                key={k}
                role="option"
                aria-selected={String(value) === k}
                onClick={() => {
                  onChange(k);
                  p.close();
                }}
              >
                {tx(v)}
                {String(value) === k && <Check size={14} />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function DayField({
  value,
  onChange,
  clearable = false,
  minimum = '',
  maximum = '',
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  clearable?: boolean;
  minimum?: string;
  maximum?: string;
  label?: string;
}) {
  const tx = useText(),
    p = usePicker(),
    today = day(0);
  const [month, move] = useState((value || today).slice(0, 7));
  const first = month + '-01';
  const shift = (diff: number) => {
    const d = new Date(first + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + diff);
    return d.toISOString().slice(0, 7);
  };
  const start = day(-((new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7), first);
  const cells = Math.ceil((Date.parse(shift(1) + '-01') - Date.parse(start)) / 86400000 / 7) * 7;
  const blocked = (s: string) => !!((minimum && s < minimum) || (maximum && s > maximum));
  const choose = (s: string) => {
    if (!s || !blocked(s)) {
      onChange(s);
      p.close();
    }
  };
  const en = tx<string>('今天') === 'Today';
  const weekday = en ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['一', '二', '三', '四', '五', '六', '日'];
  const keyboard = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = (e.target as HTMLElement).dataset.calendarDay;
    const steps: Record<string, number> = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 };
    if (!d || !Object.hasOwn(steps, e.key)) return;
    e.preventDefault();
    const next = day(steps[e.key], d);
    if (blocked(next)) return;
    if (next.slice(0, 7) !== month) move(next.slice(0, 7));
    requestAnimationFrame(() =>
      p.panel.current
        ?.querySelector<HTMLButtonElement>('[data-calendar-day="' + next + '"]')
        ?.focus({ preventScroll: true }),
    );
  };
  return (
    <>
      <button
        ref={p.target}
        className={'field-day' + (value ? '' : ' muted')}
        type="button"
        aria-label={label}
        aria-controls={p.open ? p.id : undefined}
        aria-haspopup="dialog"
        aria-expanded={p.open}
        onClick={() => {
          move((value || today).slice(0, 7));
          p.toggle(!p.open);
        }}
      >
        <Calendar size={16} />
        {value ? value.replaceAll('-', '/') : tx('选择日期')}
      </button>
      {p.open &&
        createPortal(
          <div
            ref={p.panel}
            id={p.id}
            role="dialog"
            aria-label={tx('选择日期')}
            className="calendar-surface"
            onKeyDown={keyboard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <strong className="grow">
                {en
                  ? new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
                      Date.parse(first),
                    )
                  : month.slice(0, 4) + '年' + Number(month.slice(-2)) + '月'}
              </strong>
              {clearable && value && (
                <button type="button" onClick={() => choose('')}>
                  {tx('清空')}
                </button>
              )}
              <button type="button" onClick={() => choose(today)} disabled={blocked(today)}>
                {tx('今天')}
              </button>
              <button type="button" aria-label={tx('上个月')} onClick={() => move(shift(-1))}>
                <ChevronLeft size={16} />
              </button>
              <button type="button" aria-label={tx('下个月')} onClick={() => move(shift(1))}>
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="calendar-days">
              {weekday.map((s, i) => (
                <span key={i}>{s}</span>
              ))}
              {Array.from({ length: cells }, (_, i) => {
                const d = day(i, start);
                return (
                  <button
                    type="button"
                    key={d}
                    data-calendar-day={d}
                    aria-label={d}
                    aria-selected={value === d}
                    disabled={blocked(d)}
                    className={d === today ? 'current' : d.slice(0, 7) === month ? '' : 'muted'}
                    onClick={() => choose(d)}
                  >
                    {+d.slice(-2)}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
