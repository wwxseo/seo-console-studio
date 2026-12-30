type Pair = { date: string; trial: number | null; control: number | null; wa: number; wb: number };
// Ratios and ranks use impressions. Each day's linearized paired residual
// contributes to the long-run variance (Bartlett HAC within each window).
export function inference(rows: Pair[], start: string, after: string) {
  const pre = rows.filter((r) => r.date < start),
    post = rows.filter((r) => r.date >= after);
  function windowStats(points: Pair[]) {
    const good = points.filter(
      (p) => Number.isFinite(p.trial) && Number.isFinite(p.control) && p.wa > 0 && p.wb > 0,
    );
    const sum = (fn: (p: Pair) => number) => good.reduce((s, p) => s + fn(p), 0);
    const wa = sum((p) => p.wa),
      wb = sum((p) => p.wb);
    const a = sum((p) => p.wa * p.trial!) / wa,
      b = sum((p) => p.wb * p.control!) / wb;
    const x = sum((p) => p.trial!) / good.length,
      y = sum((p) => p.control!) / good.length;
    const denom = Math.sqrt(sum((p) => (p.trial! - x) ** 2) * sum((p) => (p.control! - y) ** 2));
    const r =
      good.length >= 3 && denom > 0
        ? Math.max(-1, Math.min(1, sum((p) => (p.trial! - x) * (p.control! - y)) / denom))
        : null;
    const z = good.map((p) => (p.wa * (p.trial! - a)) / wa - (p.wb * (p.control! - b)) / wb);
    let variance = z.reduce((s, v) => s + v * v, 0);
    const lag = Math.min(7, Math.floor(Math.sqrt(z.length)));
    for (let j = 1; j <= lag; j++)
      for (let i = j; i < z.length; i++) variance += 2 * (1 - j / (lag + 1)) * z[i] * z[i - j];
    return { n: z.length, r, gap: a - b, v: (variance * z.length) / (z.length - 1) };
  }
  const a = windowStats(pre),
    b = windowStats(post);
  const valid = a.n === pre.length && b.n === post.length;
  const effect = b.gap - a.gap,
    se = Math.sqrt(a.v + b.v);
  let interval: null | { lo: number; hi: number; p: number } = null;
  if (valid && a.n >= 14 && b.n >= 14 && Number.isFinite(se) && se > 1e-12) {
    const x = Math.abs(effect) / se,
      t = 1 / (1 + 0.2316419 * x);
    const p =
      ((2 * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI)) *
      t *
      (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    interval = { lo: effect - 1.96 * se, hi: effect + 1.96 * se, p: Math.min(1, p) };
  }
  return { interval, r: a.r, offset: a.n && a.n === pre.length ? a.gap : null, valid, pre: a.n, post: b.n };
}
