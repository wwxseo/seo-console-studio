const test = require('node:test'),
  assert = require('node:assert/strict');
const { fixture, encrypt, dateAt } = require('./ai-fixture.cjs'),
  { gzipSync } = require('node:zlib');
const { crossFilters, funnelSteps } = require('../lib/seo/ga-client.ts');
const { hourlyRows, preset, priorRange, comparisons } = require('../lib/seo/ga-model.ts');
const { joinSEO } = require('../lib/seo/ga.ts');
const { gaSeries } = require('../components/console/ga-trend.ts');
test('GA4 single-day hours accept numeric, unpadded and padded keys from midnight through 09:00', () => {
  const date = '2026-03-02';
  for (const format of [(i) => i, String, (i) => String(i).padStart(2, '0')]) {
    const input = Array.from({ length: 11 }, (_, i) => ({ hour: format(i), sessions: i }));
    const rows = hourlyRows(input, date, 9);
    assert.equal(rows.length, 24);
    for (let i = 0; i <= 9; i++) {
      assert.equal(rows[i].sessions, i);
      assert.equal(rows[i].hour, '0' + i);
      assert.equal(rows[i].name, '0' + i + ':00');
    }
    assert.equal(rows[10].sessions, null);
    assert.equal(hourlyRows(input, date)[10].sessions, 10);
  }
});

test('hourly holes survive comparison and incomplete today', () => {
  const now = preset('2026-03-02', 0),
    prev = priorRange(now.start, now.end, 'week');
  assert.equal(prev.start, '2026-02-23');
  assert.deepEqual(preset(now.end, 7), { start: '2026-02-23', end: '2026-03-01' });
  assert.equal(priorRange(now.start, now.end, 'previous').end, preset(now.start, 1).start);
  const rows = hourlyRows(
    [
      { hour: '00', sessions: 0 },
      { hour: '23', sessions: 7 },
    ],
    now.start,
    12,
  );
  assert.equal(rows.length, 24);
  assert.equal(rows[23].sessions, null);
  const s = gaSeries(rows, 'sessions', hourlyRows([{ hour: '01', sessions: 7 }], prev.start), prev.start);
  assert.equal(s[0].now, 0);
  assert.equal(s[0].before, null);
  assert.equal(s[1].before, 7);
});
test('scoped dimensions, funnel structure, and SEO opportunity labels', () => {
  const f = crossFilters({
    country: 'United States',
    path_prefix: '/es/',
    source_medium: 'google / organic',
    channel: 'Organic Search',
    language: 'English',
    device: 'desktop',
  });
  assert.equal(f.length, 6);
  assert.equal(f[1].filter.stringFilter.matchType, 'BEGINS_WITH');
  for (const v of [
    null,
    [],
    { unknown: 'x' },
    { country: 'a'.repeat(180) },
    { language: '<script>' },
    { path_prefix: '//x' },
  ])
    assert.throws(() => crossFilters(v));
  assert.equal(funnelSteps('contact')[2].filterExpression.orGroup.expressions.length, 5);
  assert.equal(funnelSteps('form')[3].name, 'generate_lead');
  const [row] = joinSEO(
    [
      {
        name: '/fr/blogs/post',
        sessions: 30,
        bounceRate: 0.2,
        whatsapp_click: 0,
        generate_lead: 0,
        email_copy: 0,
        email_click: 0,
        form_start: 0,
        form_submit: 0,
      },
    ],
    [{ page: 'https://example.org/fr/blogs/post', clicks: 5, impressions: 40, position: 2 }],
    'example.org',
  );
  assert.deepEqual(
    [row.engagementRate, row.opportunity, row.locale, row.page_type],
    [0.8, '高流量无联系', 'fr', 'blog'],
  );
  assert.equal(
    comparisons([{ name: 'a', sessions: 10 }], [{ name: 'a', sessions: 0 }], 'channels')[0]
      .sessions_delta_pct,
    null,
  );
});
test('complete month boundary archive aggregates numeric data without double-counting people or inventing events', async () => {
  const { user, env, site, set, save, read } = await fixture();
  const k = '@bindings:' + site;
  await set(k, { ga4: { sealed: await encrypt(env, user, k + '|ga4', { property: '321', zone: 'UTC' }) } });
  const days = ['2025-01-29', '2025-01-30', '2025-01-31', '2025-02-01'];
  for (const month of ['2025-01', '2025-02']) {
    const data = {};
    days.forEach((d, i) => {
      if (d.startsWith(month))
        data[d] = {
          rows: [
            {
              name: 'X',
              date: d,
              activeUsers: 2,
              newUsers: 1,
              totalUsers: 3,
              sessions: i + 1,
              engagedSessions: 1,
              userEngagementDuration: 35,
              keyEvents: 1,
            },
          ],
        };
    });
    await save(
      '@ga-detail:v1:321:channels:' + month + ':' + site,
      gzipSync(JSON.stringify(data)).toString('base64url'),
    );
  }
  const r = await read('get_ga4_report', {
    view: 'channels',
    start_date: days[2],
    end_date: days[3],
    compare: 'previous',
  });
  assert.equal(r.site_url, site);
  assert.equal(r.data_source, 'archive');
  const x = r.rows[0];
  assert.deepEqual(
    [
      x.activeUsers,
      x.totalUsers,
      x.newUsers,
      x.email_copy,
      x.sessions,
      x.prev_sessions,
      x.avgSeconds,
      x.share_pct,
    ],
    [null, null, null, null, 7, 3, 10, 100],
  );
  assert.equal(x.bounceRate, 1 - 2 / 7);
  assert.equal(x.sessionKeyEventRate, 2 / 7);
});

test('missing dates never shift a comparison or produce a rolling average', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ date: '2026-02-0' + (i + 1), sessions: i + 1 }));
  const prior = rows.map((r) => ({ ...r, date: r.date.replace('02-', '01-') })).filter((_, i) => i !== 1);
  const aligned = comparisons(rows, prior, 'overview', false, -31);
  assert.equal(aligned[1].prev_sessions, null);
  assert.equal(aligned[2].prev_sessions, 3);
  const series = require('../components/console/ga-trend.ts').rollingWeek(
    gaSeries(rows, 'sessions', prior, '2026-01-01'),
  );
  assert.equal(series[6].now, 4);
  assert.equal(series[7].before, null);
  assert.equal(series[8].before, 6);
});

test('contact funnel uses an absolute page location and accepts repeated GA4 headers', () => {
  const field = funnelSteps('contact')[1].filterExpression.andGroup.expressions[1].funnelFieldFilter;
  assert.equal(field.fieldName, 'pageLocation');
  const match = new RegExp(field.stringFilter.value);
  for (const path of ['/products/a', '/es/collections/a', '/zh-hant/pages/b?c=1']) {
    assert.ok(match.test('https://www.example.com' + path));
  }
  assert.ok(!match.test('https://www.example.com/guide?next=/products/a'));
  const { rowsOf } = require('../lib/seo/ga-client.ts');
  const headers = [{ name: 'activeUsers' }, { name: 'funnelStepCompletionRate' }];
  const rows = rowsOf({
    metricHeaders: [...headers, ...headers],
    rows: [{ metricValues: [{ value: '32' }, { value: '0.4' }] }],
  });
  assert.deepEqual(rows, [{ activeUsers: 32, funnelStepCompletionRate: 0.4 }]);
});
