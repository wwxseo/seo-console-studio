'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, dateAt, encrypt } = require('./ai-fixture.cjs');
const { renderPrompt, templates } = require('../lib/seo/prompts.ts');
const { gzipSync } = require('node:zlib');

test('page report isolates paths, rejects foreign hosts and preserves missing data', async () => {
  const { read, request, site } = await fixture();
  const r = await read('get_page_360', { page_url: site + 'ja/pages/a/?token=secret-url#top' });
  assert.equal(r.path, '/ja/pages/a');
  for (const k of ['search_gsc', 'ga4_organic', 'visitors', 'indexing', 'behavior']) {
    assert.equal(r[k].available, false);
    assert.ok(r[k].reason);
  }
  assert.equal(r.notes_and_cooldown.in_cooldown, false);
  assert.deepEqual(r.diagnostic_flags, []);
  for (const args of [
    {},
    { page_url: '//other.example.org/test' },
    { page_url: 'https://other.example.org/' },
    { page_url: '/ok', days: 6 },
    { page_url: '/ok', behavior_days: 16 },
  ]) {
    const { result, error } = await (await request('get_page_360', args)).json();
    assert.ok(error || result?.isError);
  }
});

test('joins six archives, diagnoses nine signals, ranks once per category and respects the observation period', async () => {
  const { env, user, site, visit, archive, set, save, read, now, day } = await fixture();
  const path = '/fr/blogs/guide/test',
    page = site + path.slice(1),
    date = dateAt(-2);
  for (let i = 0; i < 10; i++)
    await visit(
      i,
      [path],
      { source: 'ChatGPT', pages: [{ id: 'test-page-0', path, at: now - 180000, seconds: 90, events: [] }] },
      [{ dead: [0], rage: [2], fields: [[0, 1, 3, 2, 3200, 1, 4]] }],
    );
  await visit(20, ['/products/a'], {}, [{ dead: [0, 1], fields: [[0, 1, 3, 2, 3200, 1, 4]] }]);
  await visit(21, ['/products/small'], {}, [{ dead: [0], rage: [0, 1, 2] }]);
  for (const n of [0, 28]) {
    const start = dateAt(-29 - n),
      end = dateAt(-2 - n);
    const main = { page, clicks: n ? 40 : 2, impressions: 500, position: 6 };
    await archive(
      'pages',
      [
        main,
        ...Array.from({ length: 5 }, (_, i) => ({ ...main, clicks: 30, page: site + 'fr/blogs/guide/' + i })),
      ],
      start,
      end,
    );
    await archive(
      'paths',
      [main, { ...main, page: site + 'fr/blogs/guide/1' }].map((r) => ({ ...r, query: 'sample' })),
      start,
      end,
    );
  }
  await set('inspections:' + site, {
    rows: [
      {
        url: page,
        checked: day,
        indexed: false,
        status: 'Crawled - currently not indexed',
        change: 'loss',
        changed: day,
      },
    ],
  });
  await set('@owned:v1:' + site, {
    notes: [
      {
        id: 100,
        date: dateAt(-3),
        scope: 'specific',
        title: '更新',
        page_urls: [page + '?q=test'],
        remind_on: day,
      },
    ],
  });
  const key = '@bindings:' + site;
  await set(key, {
    ga4: { sealed: await encrypt(env, user, key + '|ga4', { property: '123', zone: 'UTC' }) },
  });
  await save(
    '@ga-detail:v1:123:seo:' + date.slice(0, 7) + ':' + site,
    gzipSync(
      JSON.stringify({
        [date]: { rows: [{ date, name: path, sessions: 10, engagedSessions: 6, whatsapp_click: 1 }] },
      }),
    ).toString('base64url'),
  );
  const r = await read('get_page_360', { page_url: path + '?q=secret-url' });
  assert.deepEqual(
    [
      r.search_gsc.current?.clicks,
      r.ga4_organic.sessions,
      r.visitors.viewed_sessions,
      r.behavior.views,
      r.indexing.indexed,
      r.notes_and_cooldown.days_since_change,
    ],
    [2, 10, 10, 10, false, 3],
    JSON.stringify(r).slice(0, 2500),
  );
  assert.equal(r.ga4_organic.engagementRate, 0.6);
  assert.equal(r.ga4_organic.generate_lead, null);
  assert.deepEqual(
    r.diagnostic_flags.map((f) => f.code).sort(),
    [
      'FORM_FRICTION',
      'INTERACTION_FRICTION',
      'HIGH_READ_LOW_FLOW',
      'HIGH_IMPRESSION_LOW_CTR',
      'STRIKING_DISTANCE',
      'TRAFFIC_DECAY',
      'INDEX_RISK',
      'AI_DEMAND_RISING',
      'IN_COOLDOWN',
    ].sort(),
  );
  const d = await read('get_action_queue');
  assert.deepEqual(
    d.rows.map((r) => r.url),
    [site + 'products/a', site + 'fr/blogs/guide/1'],
  );
  const args = { include_cooldown: true };
  const q = await read('get_action_queue', args);
  assert.deepEqual(
    q.rows.map((r) => r.priority),
    q.rows.map((r) => r.priority).sort(),
  );
  assert.equal(new Set(q.rows.map((r) => r.id)).size, q.count);
  for (const category of [
    'conversion_bug',
    'seo_ctr',
    'seo_decay',
    'seo_cannibal',
    'index_issue',
    'ai_growth',
    'funnel_leak',
    'note_due',
  ])
    assert.equal(q.rows.filter((r) => r.url === page && r.category === category).length, 1, category);
  const p = await read('get_action_queue', { ...args, limit: 1, offset: 1 });
  assert.equal(p.next_offset, 2);
  assert.equal(p.rows[0].id, q.rows[1].id);
  assert.equal((await read('get_action_queue', { ...args, priority: 'p1', category: 'seo_ctr' })).count, 1);
  await set('@owned:v1:' + site, {
    notes: [{ id: 21, scope: 'all', date: day, title: '全站更新', remind_on: day }],
  });
  assert.equal((await read('get_action_queue')).count, 0);
  assert.equal((await read('get_action_queue', { ...args, category: 'note_due' })).count, 1);
});

test('action prompts validate required arguments, preserve numeric templates and remove query strings', () => {
  assert.equal(templates.length, 7);
  for (const name of ['weekly_action_review', 'page_360_audit', 'note_retrospective']) {
    assert.throws(() => renderPrompt(name, {}));
    const args = { site_url: 'https://www.example.com/' };
    if (name === 'page_360_audit') {
      assert.throws(() => renderPrompt(name, args));
      assert.throws(() => renderPrompt(name, { ...args, page_url: 'https://other.example.org/' }));
      args.page_url = '/test?secret-url';
    }
    const text = renderPrompt(name, args).messages[0].content.text;
    assert.match(text, /get_/);
    assert.doesNotMatch(text, /secret-url|不给优化建议/);
  }
  assert.match(renderPrompt('site_summary', {}).messages[0].content.text, /不给优化建议/);
});
