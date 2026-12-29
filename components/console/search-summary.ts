import type { Obj } from './data';

export type GroupCount = [number, number, number, number];
export const four = (): GroupCount => [0, 0, 0, 0];
type Entry = {
  query: string;
  clicks: number;
  impressions: number;
  mass: number;
  first: string;
  last: string;
};
export type QueryRow = {
  query: string;
  date: string;
  position: number;
  clicks: number;
  impressions: number;
  band: number;
};
export type DailyBar = { date: string; values: number[] };
export type Movement = { rows: QueryRow[]; counts: GroupCount; days: DailyBar[]; clicks: number };
export type Summary = {
  gains: Movement;
  losses: Movement;
  comparison: boolean;
  counts: GroupCount;
  previous: GroupCount;
  daily: DailyBar[];
  visible: Map<string, { clicks: number; impressions: number }>;
  cells: number;
  capped: boolean;
};
const bucket = (p: number) => (p <= 3 ? 0 : p <= 10 ? 1 : p <= 20 ? 2 : 3);
const segment = (p: number) => (p <= 10 ? 0 : p <= 20 ? 1 : p <= 50 ? 2 : 3);
type Boundary = { query: string; date: string; position: number; impressions: number; clicks: number };
// Google positions are integer ranks per impression, reported to one decimal
// by this endpoint. Retain the interval whenever there is no unique numerator.
export function positionBounds(position: number, impressions: number) {
  if (!Number.isInteger(impressions) || impressions < 1 || !Number.isFinite(position) || position <= 0)
    return null;
  const low = Math.max(impressions, Math.ceil((position - 0.05) * impressions - 1e-7));
  const high = Math.floor((position + 0.05) * impressions + 1e-7);
  return high < low ? null : { low, high };
}
const dateAt = (s: number) => new Date(s).toISOString().slice(0, 10);
export const sequence = (from: string, to: string) => {
  const a = Date.parse(from),
    b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return [];
  return Array.from({ length: Math.min(490, Math.floor((b - a) / 86400000) + 1) }, (_, i) =>
    dateAt(a + i * 86400000),
  );
};

// The dashboard uses a query-first slice, distinct queries in each position
// bucket and observation dates. A plain list of click movers is not equivalent.
export class Observations {
  readonly terms = new Map<string, Entry>();
  readonly buckets = Array.from({ length: 4 }, () => new Map<string, number>());
  readonly boundary = new Map<string, Boundary>();
  readonly daily = new Map<string, GroupCount>();
  readonly visible = new Map<string, { clicks: number; impressions: number }>();
  cells = 0;
  capped = false;
  constructor(
    public start: string,
    public end: string,
    private roundedGSC = false,
  ) {}
  add(rows: Obj[]) {
    for (const r of rows) {
      const { query, date } = r;
      if (
        !query ||
        !date ||
        r.position == null ||
        Number(r.position) <= 0 ||
        !Number.isFinite(Number(r.position)) ||
        !r.impressions
      )
        continue;
      const clicks = Number(r.clicks) || 0,
        impressions = Number(r.impressions),
        position = Number(r.position);
      const at = bucket(position);
      this.buckets[at].set(query, (this.buckets[at].get(query) ?? 0) + 1);
      if (this.roundedGSC && impressions >= 20 && [3, 10, 20].includes(position)) {
        this.boundary.set(date + '\n' + query, { query, date, position, impressions, clicks });
      }
      let counts = this.daily.get(date),
        daily = this.visible.get(date);
      if (!counts) {
        counts = four();
        this.daily.set(date, counts);
      }
      counts[at]++;
      if (!daily) {
        daily = { clicks: 0, impressions: 0 };
        this.visible.set(date, daily);
      }
      daily.clicks += clicks;
      daily.impressions += impressions;
      let term = this.terms.get(query);
      if (!term) {
        term = { query, first: date, last: date, clicks: 0, impressions: 0, mass: 0 };
        this.terms.set(query, term);
      }
      term.clicks += clicks;
      term.impressions += impressions;
      const limits = this.roundedGSC ? positionBounds(position, impressions) : null;
      term.mass += limits && limits.low === limits.high ? limits.low : position * impressions;
      if (date < term.first) term.first = date;
      if (date > term.last) term.last = date;
      this.cells++;
    }
  }
  // A split can change the bucket only when it covers all original traffic
  // and every possible average from its subgroups lies above the threshold.
  refine(rows: Obj[]) {
    const parts = new Map<string, { clicks: number; impressions: number; low: number; high: number }>();
    for (const row of rows) {
      const key = row.date + '\n' + row.query;
      if (!this.boundary.has(key)) continue;
      const limits = positionBounds(row.position, row.impressions);
      if (!limits || !Number.isFinite(row.clicks)) continue;
      const agg = parts.get(key) ?? { clicks: 0, impressions: 0, low: 0, high: 0 };
      agg.clicks += row.clicks;
      agg.impressions += row.impressions;
      agg.low += limits.low;
      agg.high += limits.high;
      parts.set(key, agg);
    }
    let moved = 0;
    for (const [key, a] of parts) {
      const r = this.boundary.get(key);
      if (!r || r.impressions !== a.impressions || r.clicks !== a.clicks) continue;
      const threshold = r.position * r.impressions;
      const overall = positionBounds(r.position, r.impressions)!;
      const low = Math.max(overall.low, a.low),
        high = Math.min(overall.high, a.high);
      if (low > high) continue;
      const term = this.terms.get(r.query),
        day = this.daily.get(r.date);
      if (!term || !day) continue;
      if (low === high) term.mass += low - threshold;
      this.boundary.delete(key);
      if (low <= threshold) continue;
      const i = bucket(r.position),
        n = this.buckets[i].get(r.query) ?? 0;
      if (!n || !day[i]) continue;
      if (n === 1) this.buckets[i].delete(r.query);
      else this.buckets[i].set(r.query, n - 1);
      this.buckets[i + 1].set(r.query, (this.buckets[i + 1].get(r.query) || 0) + 1);
      day[i]--;
      day[i + 1]++;
      moved++;
    }
    return moved;
  }
  totals() {
    return this.buckets.map((s) => s.size) as GroupCount;
  }
}
// Load independent windows together, without requesting page 2 for small properties.
// A relative window must use the actual end date returned by the provider.
export async function readSearchPeriods(
  read: (args: Obj) => Promise<Obj>,
  args: Obj,
  prior: ((end: string) => Obj) | undefined,
  through?: string,
) {
  const fetchPage = (params: Obj, offset: number) => read({ ...params, row_limit: 25000, start_row: offset });
  const collect = async (params: Obj, head: Promise<Obj>) => {
    const part = await head;
    const data = new Observations(part.start_date, part.end_date, true);
    data.add(part.rows || []);
    data.capped = !!part.has_more;
    if (data.capped && part.rows?.length) {
      const more = await fetchPage(params, 25000);
      if (more.start_date !== data.start || more.end_date !== data.end)
        throw new Error('数据日期已更新，请刷新后重试。');
      data.add(more.rows || []);
      data.capped = !!more.has_more;
    }
    return data;
  };
  const head = fetchPage(args, 0);
  const current = collect(args, head);
  const earlier = async (end: string) => {
    if (!prior) return undefined;
    const params = { ...args, ...prior(end) };
    return collect(params, fetchPage(params, 0));
  };
  const [now, old] = await Promise.all([
    current,
    !prior ? undefined : through ? earlier(through) : head.then((first) => earlier(first.end_date)),
  ]);
  const before = prior && through && through !== now.end ? await earlier(now.end) : old;
  return { current: now, before };
}
function movements(current: Observations, previous: Observations | undefined, gain: boolean): Movement {
  const rows: QueryRow[] = [],
    counts = four(),
    all = sequence(current.start, current.end);
  const cutoff = all[Math.max(0, all.length - 7)];
  const days = (gain ? all : all.slice(0, -7)).map((date) => ({ date, values: four() }));
  const map = new Map(days.map((t) => [t.date, t.values]));
  let clicks = 0;
  if (previous)
    for (const item of current.terms.values()) {
      const before = previous.terms.get(item.query);
      if (gain ? !!before : !before || item.last >= cutoff) continue;
      const source = gain ? item : before!;
      const p = source.mass / source.impressions;
      const date = gain ? item.first : item.last;
      const band = segment(Math.round(p * 10) / 10);
      const marks = map.get(date);
      if (marks) marks[band]++;
      counts[band]++;
      clicks += source.clicks;
      rows.push({
        query: item.query,
        date,
        position: p,
        clicks: source.clicks,
        impressions: source.impressions,
        band,
      });
    }
  rows.sort((a, b) =>
    gain
      ? b.impressions - a.impressions || b.clicks - a.clicks
      : b.clicks - a.clicks || b.impressions - a.impressions,
  );
  return { rows, counts, days, clicks };
}
export function compileSummary(current: Observations, previous?: Observations): Summary {
  return {
    gains: movements(current, previous, true),
    losses: movements(current, previous, false),
    comparison: !!previous,
    counts: current.totals(),
    previous: previous?.totals() || four(),
    daily: sequence(current.start, current.end).map((date) => ({
      date,
      values: current.daily.get(date) || four(),
    })),
    visible: current.visible,
    cells: current.cells,
    capped: current.capped || !!previous?.capped,
  };
}
export function splitResidual(
  totals: Obj[],
  known: Map<string, { clicks: number; impressions: number }>,
  key: 'clicks' | 'impressions',
) {
  return totals.map((row) => {
    const reported = Math.max(0, Number(row[key]) || 0);
    const visible = Math.min(reported, known.get(row.date)?.[key] || 0);
    return { date: row.date, values: [visible, reported - visible] };
  });
}
export function splitBrand(totals: Obj[], brand: Obj[], nonBrand: Obj[]) {
  const match = new Map(brand.map((r) => [r.date, r.clicks]));
  const other = new Map(nonBrand.map((r) => [r.date, r.clicks]));
  return totals.map((row) => {
    const known = Number(match.get(row.date)) || 0;
    const otherClicks = Number(other.get(row.date)) || 0;
    return {
      date: row.date,
      values: [otherClicks, Math.max(0, (row.clicks || 0) - otherClicks - known), known],
    };
  });
}

// A daily position is rounded by the API. Prefer its period aggregate only
// when it describes the same traffic as our query-by-date observations.
export function rankCandidates(m: Movement) {
  const near = (p: number) => [10, 20, 50].some((n) => Math.abs(p - n) < 0.11);
  return m.rows.filter(
    (r, i) =>
      r.impressions > 1 &&
      (i < 50 || (near(r.position) && Math.abs(r.position * 10 - Math.round(r.position * 10)) > 1e-6)),
  );
}
export function applyPositions(m: Movement, period: Obj[]) {
  const corrections = new Map(period.map((r) => [r.query, r]));
  const days = new Map(m.days.map((r) => [r.date, r.values]));
  for (const term of m.rows) {
    const aggregate = corrections.get(term.query);
    if (
      !aggregate ||
      aggregate.impressions !== term.impressions ||
      aggregate.clicks !== term.clicks ||
      !Number.isFinite(aggregate.position) ||
      aggregate.position <= 0 ||
      Math.abs(aggregate.position - term.position) > 0.10001
    )
      continue;
    const oldBand = term.band;
    term.position = aggregate.position;
    term.band = segment(aggregate.position);
    if (oldBand !== term.band) {
      m.counts[oldBand]--;
      m.counts[term.band]++;
      const v = days.get(term.date);
      if (v) {
        v[oldBand]--;
        v[term.band]++;
      }
    }
  }
}
