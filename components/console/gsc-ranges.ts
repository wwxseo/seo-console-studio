import { countDays, day, type View } from './data';
import { ptDate, type LiveRange } from './gsc-period';

export type RangeChoice = LiveRange | number | { start: string; end: string };
export const quickDays = [7, 28, 90];
export const comparePresets = ['24h', ...quickDays, 180] as const;
export const dayLabel = (days: number) =>
  ({90: '3 个月', 180: '6 个月', 365: '12 个月', 480: '16 个月'} as Record<number, string>)[days] || days + ' 天';

export function selectedRange(w: View): RangeChoice {
  return w.live || (w.start ? { start: w.start, end: w.end } : w.days);
}

// Keep dimension filters and search type. A previous custom comparison or
// an event should never silently follow a user to a different interval.
export function rangeChange(choice: RangeChoice, compare: string): Partial<View> {
  const common = { update: undefined, noteCompare: undefined, prevStart: '', prevEnd: '' };
  if (typeof choice === 'string') {
    return { ...common, live: choice, start: '', end: '', finalOnly: undefined,
      compare: compare === 'off' || (compare === 'week' && choice === '24h') ? compare : 'previous' };
  }
  const { start, end } = typeof choice === 'number' ? { start: '', end: '' } : choice;
  const days = typeof choice === 'number' ? choice : countDays(start, end);
  return { ...common, live: undefined, start, end, days,
    compare: compare === 'off' || days > 242 ? 'off' : compare === 'year' && days <= 90 ? 'year' : 'previous' };
}

// The custom picker switches to daily reporting, where Google uses Pacific dates.
export function calendarBounds(w: View, defaultEnd: string) {
  const slots = w.gsc?.hours?.now;
  if (w.live && slots?.length) return { start: ptDate(slots[0]), end: ptDate(slots.at(-1)!) };
  const end = w.end || w.gsc?.end || defaultEnd;
  return { start: w.start || day(1 - (w.live ? 1 : w.days), end), end };
}

export function resetSearch(): Partial<View> {
  return { ...rangeChange(28, 'previous'), type: 'web', finalOnly: undefined, filters: [] };
}

export function customPair(start: string, end: string, prevStart: string, prevEnd: string): Partial<View> {
  return { ...rangeChange({ start, end }, 'off'), compare: 'custom', prevStart, prevEnd };
}

export function canCompare(w: View) {
  return w.compare !== 'off' && (w.days <= 242 || !!(w.gsc && w.compare === 'custom' && w.prevStart && w.prevEnd));
}
