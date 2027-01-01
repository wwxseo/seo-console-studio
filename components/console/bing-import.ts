export type PerformanceRow = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
};
function split(line: string, delimiter: string) {
  let cell = '',
    q = false;
  const row: string[] = [];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else q = !q;
    } else if (c === delimiter && !q) {
      row.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  if (q) throw Error('quote');
  return [...row, cell.trim()];
}
export function parseBingReport(text: string) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const header = lines.findIndex(
    (l) => /(日期|date)/i.test(l) && /(点击|clicks)/i.test(l) && /(展示|印象|impressions)/i.test(l),
  );
  if (header < 0) throw Error('header');
  const sep = lines[header].includes('\t') ? '\t' : lines[header].includes(';') ? ';' : ',';
  const names = split(lines[header], sep).map((n) => n.replace(/[\s._]/g, '').toLowerCase());
  const d = names.findIndex((n) => /^(日期|date|day|时间)$/.test(n)),
    c = names.findIndex((n) => /^(total)?clicks$|^(总)?点击(量|数|次数)?$/.test(n)),
    i = names.findIndex((n) => /^(total)?impressions$|^(总)?(印象|展示|曝光)(量|数|次数)?$/.test(n)),
    p = names.findIndex((n) => /^(avg|average)?position$|^平均(排名|位置)$/.test(n));
  if (Math.min(d, c, i) < 0) throw Error('columns');
  const seen = new Map<string, PerformanceRow>();
  for (const line of lines.slice(header + 1)) {
    const cells = split(line, sep);
    const a = cells[d]?.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:\s.*)?$/),
      b = cells[d]?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);
    if (!a && !b) throw Error('date');
    const date = [a ? a[1] : b![3], a ? a[2] : b![1], a ? a[3] : b![2]]
      .map((s) => s.padStart(2, '0'))
      .join('-');
    if (new Date(date).toISOString().slice(0, 10) !== date || seen.has(date)) throw Error('conflicting date');
    const int = (v: string) => {
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v)) throw Error('count');
      const value = Number(v.replaceAll(',', ''));
      if (!Number.isSafeInteger(value)) throw Error('count');
      return value;
    };
    const clicks = int(cells[c]),
      impressions = int(cells[i]),
      rank = Number(cells[p]);
    seen.set(date, {
      date,
      clicks,
      impressions,
      ctr: impressions ? (100 * clicks) / impressions : null,
      position: rank > 0 && Number.isFinite(rank) ? rank : null,
    });
  }
  if (!seen.size || seen.size > 1000) throw Error('size');
  return Array.from(seen.values()).sort((a, b) => a.date.localeCompare(b.date));
}
export function monthsInDays(end: string, months: number) {
  const date = new Date(end);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months + 1, 0));
  target.setUTCDate(Math.min(target.getUTCDate(), date.getUTCDate()));
  return Math.round((date.getTime() - target.getTime()) / 86400000);
}
