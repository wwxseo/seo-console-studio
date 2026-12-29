import { dateAt } from '../lib/seo/store';
import { monthIntervals } from '../lib/seo/page-reports';

export const plans = ['core', 'detail', 'months'] as const;
export const sources = ['gsc', 'bing', 'yandex'] as const;
export type Provider = (typeof sources)[number];
export type Plan = (typeof plans)[number];

export function jobsFor(plan: Plan, providers: Provider[], end: string) {
  const jobs: Array<{
    provider: Provider;
    dataset: string;
    start: string;
    end: string;
    channel: string;
    limit: number;
  }> = [];
  const add = (provider: Provider, dataset: string, n: number, last = end, limit = 5000) => {
    jobs.push({ provider, dataset, start: dateAt(1 - n, last), end: last, channel: 'web', limit });
  };
  if (providers.includes('gsc')) {
    if (plan === 'months') {
      for (const m of monthIntervals(end, 12).reverse())
        add('gsc', 'pages', Number(m.end.slice(-2)), m.end, 25000);
    } else if (plan === 'detail') {
      for (let w = 0; w < 8; w++) {
        add('gsc', 'termDays', 7, dateAt(-7 * w, end), 50000);
        add('gsc', 'pageDays', 7, dateAt(-7 * w, end), 25000);
      }
    } else {
      add('gsc', 'performance', 480);
      for (const last of [end, dateAt(-28, end)]) {
        add('gsc', 'terms', 28, last, 50000);
        add('gsc', 'pages', 28, last, 25000);
        add('gsc', 'countries', 28, last, 1000);
        add('gsc', 'devices', 28, last, 1000);
      }
      add('gsc', 'paths', 28, end, 25000);
    }
  }
  if (plan === 'core' && providers.includes('bing')) {
    add('bing', 'bingSearch', 28);
    add('bing', 'bingSearch', 28, dateAt(-28, end));
    add('bing', 'bingCrawl', 180);
  }
  if (plan === 'core' && providers.includes('yandex')) {
    add('yandex', 'yandexSearch', 90);
    for (const k of ['yandexIndex', 'yandexLinks', 'yandexHealth']) add('yandex', k, 28);
  }
  return jobs;
}
