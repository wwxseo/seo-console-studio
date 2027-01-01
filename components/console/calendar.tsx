'use client';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { day } from './data';
import { useText } from './i18n';
import { monthPage, pickInterval, spanDays, validDate } from './calendar-model';

type CalendarProps = {
  start: string;
  end?: string;
  minimum: string;
  maximum: string;
  onPick: (date: string) => void;
  tools?: React.ReactNode;
  anchor?: string;
  reveal?: string;
};

export function MonthCalendar({ start, end = start, minimum, maximum, onPick, tools, anchor, reveal }: CalendarProps) {
  const tx = useText(), en = tx<string>('今天') === 'Today', today = day(0);
  const clamp = (s: string) => minimum && s < minimum ? minimum : maximum && s > maximum ? maximum : s;
  const initial = clamp(validDate(end) ? end : today);
  const [view, setView] = useState({ month: initial.slice(0, 7), from: '' });
  const [hover, setHover] = useState('');
  const [focused, setFocused] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const { month, from } = view, page = monthPage(month);
  const preview = anchor && hover ? pickInterval(anchor, hover) : null;
  const a = preview?.start ?? start, b = preview?.end ?? end;
  const available = page.dates.filter(s => s.startsWith(month) && clamp(s) === s);
  const active = [focused, start, end, today].find(s => available.includes(s)) || available[0];
  const show = (target: string) => {
    setHover('');
    setView(old => old.month === target ? old : { month: target, from: old.month });
  };
  useLayoutEffect(() => {
    if (reveal && validDate(reveal)) show(clamp(reveal).slice(0, 7));
  }, [reveal]);
  const moveFocus = (date: string) => {
    show(date.slice(0, 7));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(
      '[data-calendar-day="' + date + '"]',
    )?.focus({ preventScroll: true }));
  };
  function keyDown(e: React.KeyboardEvent<HTMLButtonElement>, date: string) {
    const weekday = (new Date(date).getUTCDay() + 6) % 7;
    const step: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    };
    if (Object.hasOwn(step, e.key)) {
      e.preventDefault();
      moveFocus(clamp(day(step[e.key], date)));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const target = e.key === 'PageUp' ? page.previous : page.next;
      const last = day(-1, monthPage(target).next + '-01');
      const next = target + date.slice(7);
      moveFocus(clamp(next > last ? last : next));
    }
  }
  const caption = new Intl.DateTimeFormat(en ? 'en' : 'zh-CN', {
    year: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(month + '-01'));
  const week = en ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['一', '二', '三', '四', '五', '六', '日'];
  function sheet(key: string, old: boolean) {
    const dates = old ? monthPage(key).dates : page.dates;
    return (
      <div key={(old ? 'out-' : 'in-') + key} className={'cal-days' + (old ? ' cal-out' : '')}
        aria-hidden={old || undefined}>
        {dates.map(date => {
          const main = date.startsWith(key), left = date === a, right = date === b;
          const inRange = a < b && a <= date && date <= b;
          const edge = left || right;
          const classes = ['cal-slot', !main && 'adjacent', inRange && 'range', left && 'start',
            right && 'end', edge && 'edge'].filter(Boolean).join(' ');
          const picked = date === start || date === end;
          const mark = <span key={!edge ? 'day' : picked ? 'picked' : 'preview'}>{Number(date.slice(-2))}</span>;
          return old ? (
            <span key={date} className={classes} aria-hidden="true">{mark}</span>
          ) : (
            <button type="button" key={date} data-calendar-day={date} className={classes}
              disabled={clamp(date) !== date} tabIndex={active === date ? 0 : -1}
              aria-label={date} aria-pressed={date >= start && date <= end}
              aria-current={date === today ? 'date' : undefined}
              onFocus={() => setFocused(date)}
              onKeyDown={e => keyDown(e, date)}
              onPointerEnter={e => { if (anchor && e.pointerType === 'mouse' && clamp(date) === date) setHover(date); }}
              onClick={() => {
                if (!main) moveFocus(date);
                setHover('');
                onPick(date);
              }}>
              {mark}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="month-calendar">
      <div className="cal-heading">
        <strong aria-live="polite" aria-atomic="true">{caption}</strong>
        {tools}
        <button type="button" aria-label={tx('上个月')} disabled={!!minimum && page.previous < minimum.slice(0, 7)}
          onClick={() => show(page.previous)}><ChevronLeft size={16} /></button>
        <button type="button" aria-label={tx('下个月')} disabled={!!maximum && page.next > maximum.slice(0, 7)}
          onClick={() => show(page.next)}><ChevronRight size={16} /></button>
      </div>
      <div className="cal-week" aria-hidden="true">{week.map(label => <span key={label}>{label}</span>)}</div>
      <div className="cal-window" ref={grid} onPointerLeave={() => setHover('')}
        data-motion={!from ? undefined : from < month ? 'next' : 'previous'}>
        {from && sheet(from, true)}
        {sheet(month, false)}
      </div>
    </div>
  );
}

export function RangeCalendar({ limit=486, title, applyLabel, initialStart, initialEnd, onBack, onApply }: {
  title: string;
  limit?: number;
  applyLabel?: string;
  initialStart: string;
  initialEnd: string;
  onBack: () => void;
  onApply: (start: string, end: string) => void;
}) {
  const tx = useText(), en = tx<string>('今天') === 'Today';
  const min = day(-limit), max = day(0);
  const [{ start, end, anchor }, setPeriod] = useState({ start: initialStart, end: initialEnd, anchor: '' });
  const [reveal, jump] = useState('');
  const days = spanDays(start, end, min, max, limit);
  const field = (key: 'start' | 'end', label: string, value: string) => (
    <label>
      {label}
      <input type="text" autoComplete="off" placeholder="YYYY-MM-DD" maxLength={10}
        aria-invalid={!validDate(value) || value < min || value > max}
        value={value} onFocus={e => { jump(value); e.target.select(); }}
        onChange={e => {
          const next = e.target.value;
          setPeriod({ start, end, anchor: '', [key]: next });
          jump(next);
        }} />
    </label>
  );
  return (
    <div className="menu custom-date" role="dialog" aria-label={title}>
      <div className="cal-top">
        <button type="button" className="iconbtn" aria-label={tx('返回')} onClick={onBack} autoFocus>
          <ChevronLeft size={16} />
        </button>
        <strong>{title}</strong>
      </div>
      <div className="cal-inputs">
        {field('start', tx('开始日期'), start)}
        {field('end', tx('结束日期'), end)}
      </div>
      <MonthCalendar start={start} end={end} minimum={min} maximum={max} anchor={anchor} reveal={reveal}
        onPick={date => { jump(''); setPeriod(pickInterval(anchor, date)); }} />
      <div className="cal-footer">
        <span role="status" className={days ? '' : 'cal-error'}>
          {!days ? (en ? 'Choose 1–'+limit+' valid days' : '请选择有效的 1–'+limit+' 天')
            : anchor ? (en ? 'Select end or apply one day' : '选结束日，或直接应用单日')
            : days + (en ? (days === 1 ? ' day' : ' days') : ' 天')}
        </span>
        <button type="button" className="btn primary" disabled={!days} onClick={() => onApply(start, end)}>
          {applyLabel || tx('应用')}
        </button>
      </div>
    </div>
  );
}
