export {parseBingReport, type PerformanceRow} from '../../lib/seo/bing-report';
export function monthsInDays(end: string, months: number) {
  const date = new Date(end);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months + 1, 0));
  target.setUTCDate(Math.min(target.getUTCDate(), date.getUTCDate()));
  return Math.round((date.getTime() - target.getTime()) / 86400000);
}
