// Demonstration data is generated in memory. No real query log or account is used.
import { dateAt, put, type Item } from '../lib/seo/store';
import { saveResult, dayRows, dimensions, summarize } from '../lib/seo/warehouse';
import { combine, byClicks, metrics, period, prior } from '../lib/seo/source-query';
import { monthIntervals } from '../lib/seo/page-reports';

const properties = [
  'trailatlas.example',
  'journal.example',
  'coastpaths.example',
  'campnotes.example',
  'waypoint.example',
  'trekclub.example',
].map((host) => 'https://' + host + '/');
const subjects = [
  'hiking backpack',
  'trail running shoes',
  'hiking routes',
  'lightweight tent',
  'hiking poles',
  'day hike',
  'camping stove',
  'trail map',
  'rain jacket',
  'mountain guide',
  'hiking checklist',
  'trekking gear',
  'backpacking trip',
  'camping recipes',
  'forest walks',
  'walking holidays',
  'bikepacking routes',
  'gps watch',
  'national parks',
  'hiking boots',
  'weekend camping',
  'ultralight pack',
  'camping lantern',
  'river trails',
];
const tags = ['best ', '', 'how to choose ', 'beginner '];
const queries = tags.flatMap((prefix) => subjects.map((subject) => prefix + subject));
const countries = [
  'usa',
  'gbr',
  'can',
  'deu',
  'fra',
  'aus',
  'esp',
  'ita',
  'nld',
  'jpn',
  'kor',
  'pol',
  'swe',
  'ind',
  'bra',
  'mex',
  'nzl',
  'prt',
  'irl',
  'nor',
];
const langs = ['', '', '', '', '', '', '', '', 'fr/', 'es/', 'de/', 'ja/', 'nl/', 'it/'];
const day = (n: number) => dateAt(n - 2);
const tag = 'demo';
function facts(site: string, k: number) {
  const list: Item[] = [];
  for (let i = -479; i <= 0; i++) {
    const date = day(i);
    let visits =
      (1.12 +
        0.22 * Math.sin(i * 0.18 + k) +
        0.13 * Math.cos(i * 0.92) +
        0.07 * Math.sin(i * 2.135) +
        0.16 * Math.cos(i * 0.065 + 2 * k) +
        i * 0.00115) *
      (1 + 0.08 * Math.sin(i * 0.026 + 1));
    visits = Math.max(0.25, visits) * (1 - 0.125 * k);
    for (const [j, query] of queries.entries()) {
      const n = j % subjects.length,
        rank = 1 + ((j * 7) % 47);
      const position = Math.max(
        1,
        +(rank * 0.64 + 3.2 * Math.cos(i * 0.12 + j) + 2 * Math.sin(i * 0.031 - j) + 0.5 * k).toFixed(2),
      );
      const reach =
        visits *
        (1 + 0.31 * Math.cos(1.4 * j + i * 0.081) + 0.22 * Math.sin(j * 0.425 - i * 0.18)) *
        (1 + ((j % 3) - 1) * i * 0.001);
      const impressions = Math.max(4, Math.round((1100 * reach) / (1 + j * 0.08)));
      const clicks = Math.round(
        impressions *
          (1 + 0.14 * Math.sin(i * 0.44) + 0.065 * Math.cos(i * 1.09)) *
          (0.012 + (0.072 + 0.045 * Math.sin(j + i * 0.031)) / (1 + position * 0.32)),
      );
      const locale = langs[(j + k) % langs.length];
      const slug = subjects[n].replaceAll(' ', '-');
      const p = site + locale + (n % 3 === 0 ? 'gear/' : n % 3 === 1 ? 'guides/' : 'routes/') + slug;
      const country = countries[Math.floor(20 * (Math.abs(Math.sin(j * 71.34 + i * 0.01) * 133.1) % 1) ** 2)];
      list.push({
        query,
        date,
        page: p,
        country,
        device: ['MOBILE', 'DESKTOP', 'MOBILE', 'DESKTOP', 'MOBILE', 'TABLET', 'MOBILE'][j % 7],
        clicks,
        impressions,
        position,
      });
      if (j % 4 === 0)
        list.push({
          query,
          date,
          page: site + 'journal/' + slug + '-tips',
          country,
          device: 'MOBILE',
          clicks: Math.round(clicks / 4),
          impressions: Math.round(impressions * 0.29),
          position: position + 4,
        });
    }
  }
  return list;
}
export async function seed(env: Cloudflare.Env) {
  const now = Date.now();
  await put(
    env,
    tag,
    '@sites:registry:v1',
    { independent: true, entries: properties.map((site) => ({ site, registered: now, origin: 'user' })) },
    0,
  );
  await put(
    env,
    tag,
    'profile',
    {
      lang: 'zh',
      theme: 'light',
      display: 'Studio Demo',
      tags: {
        [properties[0]]: ['主站', '户外'],
        [properties[1]]: ['内容'],
        [properties[2]]: ['户外'],
        [properties[5]]: ['社区'],
      },
    },
    0,
  );
  for (const [index, site] of properties.entries()) {
    const all = facts(site, index);
    const slice = (dataset: string, range: { start: string; end: string }) => ({
      site,
      dataset,
      channel: 'web',
      ...range,
    });
    const range = period(480, day(0));
    const daily = combine(all, ['date']);
    const store = async (
      dataset: string,
      range: { start: string; end: string },
      rows: Item[],
      data: Item | null,
      count: number,
    ) => {
      await saveResult(
        env,
        tag,
        slice(dataset, range),
        'import',
        now,
        dayRows(rows, slice(dataset, range)),
        data,
        count,
      );
    };
    await store('performance', range, daily, null, daily.length);
    const save = async (dataset: string, p: { start: string; end: string }, list: Item[]) => {
      const dims = dimensions[dataset],
        rows = combine(list, dims).sort(byClicks);
      await store(dataset, p, [], { dimensions: dims, rows }, rows.length);
    };
    const interval = (p: { start: string; end: string }) =>
      all.filter((row) => row.date >= p.start && row.date <= p.end);
    const window = period(28, day(0));
    for (const p of [window, prior(window)])
      for (const dataset of ['terms', 'pages', 'devices', 'countries', 'paths', 'breakdown', 'surfaces'])
        await save(dataset, p, interval(p));
    if (index > 0) continue;
    const detail = period(180, day(0));
    for (const t of ['termDays', 'pageDays']) await save(t, detail, interval(detail));
    for (const days of [7, 90])
      for (const p of [period(days, day(0)), prior(period(days, day(0)))])
        for (const t of ['pages', 'terms', 'devices', 'countries', 'paths']) await save(t, p, interval(p));
    const base = period(365, day(-28));
    await save('pages', base, interval(base));
    for (const m of monthIntervals(day(0), 13)) await save('pages', m, interval(m));
    const notes = [
      '发布徒步装备选购专题',
      '调整移动端导航',
      '上线周末路线合集',
      '更新雨衣尺码表',
      '补充露营炉具的使用说明',
      '增加法语路线页',
      '合并重复的背包指南',
      '修复站点地图时间戳',
    ].map((title, i) => ({
      id: i + 1,
      date: day(-3 - i * 6),
      title,
      description: '示例记录 · 用于分析页面调整前后的搜索表现。',
      scope: 'all',
      page_urls: [],
      shared: false,
      author: 'Studio Demo',
    }));
    const groups: Item[] = ['gear', 'guides', 'routes', 'journal'].map((v, i) => ({
      id: 'page-' + i,
      kind: 'content',
      name: ['装备评测', '徒步指南', '路线库', '旅行手记'][i],
      dimension: 'page',
      operator: 'contains',
      expression: '/' + v + '/',
    }));
    for (const [i, expression] of ['hiking', 'camping', 'backpack', 'trail'].entries())
      groups.push({
        id: 'filter-' + i,
        name: ['徒步关键词', '露营关键词', '背包关键词', '步道关键词'][i],
        dimension: 'query',
        operator: 'contains',
        expression,
        kind: 'preset',
      });
    const topics = [
      ['徒步装备', 'hiking', 'poles'],
      ['露营', 'camp', 'tent'],
      ['路线', 'routes', 'trails', 'map'],
      ['背包', 'backpack', 'pack'],
      ['山野出行', 'guide', 'parks', 'walking'],
    ].map(([name, ...list], i) => ({
      id: 'topic-' + i,
      name,
      rules: list.map((value) => ({ type: 'contains', value })),
      exclude: [],
    }));
    await put(
      env,
      tag,
      '@owned:v1:' + site,
      { notes, groups, words: queries.slice(0, 45), topics, imports: {} },
      0,
    );
    const bing: Item[] = daily
      .slice(-180)
      .map((r) => ({
        ...r,
        clicks: Math.round(r.clicks * 0.18),
        impressions: Math.round(r.impressions * 0.24),
        position: r.position * 1.3,
      }));
    for (const r of bing) r.ctr = (100 * r.clicks) / r.impressions;
    const yandex = bing.map((r) => ({
      ...r,
      clicks: Math.round(r.clicks * 0.3),
      impressions: Math.round(r.impressions * 0.4),
    }));
    await store('yandexSearch', detail, yandex, null, yandex.length);
    const crawl = daily
      .slice(-90)
      .map((r, i) => ({
        date: r.date,
        crawled: 300 + i * 2,
        c2xx: 277 + i * 2,
        c301: 16,
        c302: 2,
        c4xx: 5,
        c5xx: 0,
        other: 0,
        robots: 0,
        errors: 5,
        malware: 0,
        in_index: 1550 + i,
      }));
    await store(
      'bingCrawl',
      period(90, day(0)),
      crawl,
      {
        site_url: site,
        bing_site: site,
        bing_sites: [site],
        daily: crawl,
        issues: [],
        sitemaps: [],
        total_issues: 0,
        issue_breakdown: {},
        latest_day: crawl.at(-1),
        date_range: { first: crawl[0].date, last: day(0), days_count: 90 },
      },
      crawl.length,
    );
    for (const n of [28, 90]) {
      for (const offset of [0, n]) {
        const cur = period(n, day(-offset)),
          old = prior(cur),
          samples = bing.filter((d) => d.date >= cur.start && d.date <= cur.end);
        const stats = metrics(
          summarize(samples),
          summarize(bing.filter((d) => d.date >= old.start && d.date <= old.end)),
        );
        const group = (key: string) => {
          const rows = (p: typeof cur): Item[] =>
            combine(interval(p), [key])
              .map((r) => ({
                ...r,
                clicks: Math.round(r.clicks * 0.18),
                impressions: Math.round(r.impressions * 0.24),
                position: r.position * 1.3,
              }))
              .sort(byClicks);
          const before = new Map(rows(old).map((r) => [r[key], r]));
          return rows(cur).map((r) => ({ [key]: r[key], ...metrics(r, before.get(r[key])) }));
        };
        const q = group('query'),
          p = group('page');
        await store(
          'bingSearch',
          cur,
          samples,
          {
            site_url: site,
            bing_site: site,
            bing_sites: [site],
            period: { ...cur, days: n },
            previous_period: { ...old, days: n },
            summary: stats,
            daily: samples,
            queries: q,
            pages: p,
            lost_queries: [],
            lost_pages: [],
            total_queries: q.length,
            total_pages: p.length,
            total_lost_queries: 0,
            total_lost_pages: 0,
          },
          samples.length,
        );
      }
    }
  }
}
