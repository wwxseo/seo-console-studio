// All dates here are civil dates. UTC arithmetic keeps a week at seven cells across DST.
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

export function monthPage(month: string) {
  const first = new Date(month + '-01T00:00:00Z');
  const date = (offset: number, n: number) =>
    new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, n)).toISOString().slice(0, 10);
  const lead = (first.getUTCDay() + 6) % 7;
  const weeks = Math.ceil((lead + Number(date(1, 0).slice(-2))) / 7);
  return {
    previous: date(-1, 1).slice(0, 7),
    next: date(1, 1).slice(0, 7),
    dates: Array.from({ length: weeks * 7 }, (_, i) => date(0, 1 + i - lead)),
  };
}

export function pickInterval(anchor: string, date: string) {
  if (!anchor) return { start: date, end: date, anchor: date };
  return { start: anchor < date ? anchor : date, end: anchor < date ? date : anchor, anchor: '' };
}

export function spanDays(start: string, end: string, minimum: string, maximum: string, limit=486) {
  if (!validDate(start) || !validDate(end) || start < minimum || end > maximum || start > end) return 0;
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  return days <= limit ? days : 0;
}
