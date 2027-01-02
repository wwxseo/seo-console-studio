'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture, dateAt, encrypt } = require('./ai-fixture.cjs');
test('source grouping is opt-in and rejects unsafe referrers even for older saved visits', async () => {
  const { visit, read, request } = await fixture();
  await visit(1, ['/']);
  await visit(2, ['/']);
  await visit(3, ['/'], { host: 'https://a.example.org/secret-url?name=abc' });
  await visit(4, ['/'], { host: '192.0.2.3' });
  await visit(5, ['/'], { host: 'links.example.org', source: '其他来源' });
  const a = await read('get_visitor_sources', { source: '外链推荐', group_by: 'host' });
  assert.deepEqual(Object.fromEntries(a.rows.map((r) => [r.key, r.sessions])), {
    'links.example.org': 2,
    '(无引荐域名)': 2,
  });
  assert.equal((await read('get_visitor_sources')).rows[0].key, '外链推荐');
  for (const tool of ['get_live_visitors', 'get_visitor_sessions']) {
    const { rows } = await read(tool);
    assert.equal(rows.filter((r) => r.referrer_host === 'links.example.org').length, 3);
    assert.equal(rows.filter((r) => r.referrer_host === '').length, 2);
  }
  assert.ok((await (await request('get_visitor_sources', { group_by: 'url' })).json()).result.isError);
});
test('reviews retain scoped snapshots, controls, due status, complete windows, strategy and cooldown without writes', async () => {
  const { site, env, user, day, set, read, archive } = await fixture(),
    date = dateAt(-30);
  const url = site + 'blogs/example/story',
    reference = site + 'blogs/example/reference';
  await set('@owned:v1:' + site, {
    notes: [
      { id: 1, date, title: '标题改动', scope: 'specific', page_urls: [url], remind_on: day },
      {
        id: 2,
        date: dateAt(-28),
        title: '内容更新',
        scope: 'specific',
        page_urls: Array.from({ length: 24 }, (_, i) => site + 'pages/' + i),
        remind_on: day,
      },
      { id: 3, date: dateAt(1), title: '未来变更', scope: 'all', page_urls: [] },
    ],
  });
  await set('workspace:changes', {
    [site]: {
      reviews: {
        1: { keyword: 'test', conclusion: '核对后再观察', kind: '标题与摘要', task: 'hidden-input' },
        2: { done: true },
      },
    },
  });
  const rows = Array.from({ length: 57 }, (_, i) =>
    [url, reference].map((page) => ({
      date: dateAt(i - 28, date),
      page,
      clicks: page === url && i > 28 ? 10 : 5,
      impressions: 100,
      position: 5,
    })),
  ).flat();
  await archive('pageDays', rows, rows[0].date, rows.at(-1).date);
  const changes = () => env.sql.prepare('select total_changes() n').get().n;
  const before = changes();
  const report = await read('get_note_reviews', { only_due: true, category: '标题与摘要' });
  assert.equal(changes(), before);
  assert.equal(report.count, 1);
  const row = report.rows[0];
  assert.equal(row.review.keyword, 'test');
  assert.ok(row.due);
  assert.ok(!row.in_cooldown);
  assert.deepEqual(Object.keys(row.stages), ['3', '7', '14', '28']);
  assert.equal(row.control.url, reference);
  assert.equal(row.control.delta, 100);
  assert.equal(row.verdict.direction, '点击增长');
  assert.equal(report.strategy_summary[0].rate, 100);
  const more = await read('get_note_reviews', { limit: 1, offset: 1 });
  assert.equal(more.cooldown_urls.length, 24);
  assert.equal(more.rows[0].page_urls.length, 20);
  assert.equal(more.cooldown_all, false);
  assert.equal(more.next_offset, 2);
  assert.ok(!(await read('get_note_reviews', { include_strategy: false })).strategy_summary);
  assert.equal(changes(), before);
  const { journal } = require('../lib/seo/journal.ts');
  await journal(env, user, { site, action: 'note.journal', confirmed: true }, true);
  env.sql.exec('delete from search_windows');
  const frozen = changes();
  assert.equal((await read('get_note_reviews', { only_due: true })).rows[0].stages[28].after.clicks, 280);
  assert.equal(changes(), frozen);
});
test('friction uses the exact visit/page pair, preserves active forms, and sorts by severity', async () => {
  const { visit, day, read, now } = await fixture();
  const field = [0, 1, 3, 2, 3200, 1, 4];
  await visit(1, ['/blogs/a/b', '/products/b'], {}, [{ rage: [2] }, { fields: [field] }]);
  await visit(2, ['/products/b'], { last: now - 200000 }, [{ dead: [0, 1] }]);
  await visit(3, ['/products/c', '/products/a']);
  await visit(4, ['/products/b'], { last: now }, [{ fields: [[0, 2, 1, 1, 100, 0, 1]] }]);
  await visit(5, ['/products/b'], {}, [{ fields: [[0, 2, 1, 1, 100, 0, 1]], submitted: [0] }]);
  const result = await read('get_friction_sessions', { date: day });
  assert.equal(result.count, 3);
  assert.deepEqual(
    result.rows.map((x) => x.friction_reasons),
    [['form_error', 'form_drop', 'rage'], ['dead'], ['high_intent_no_contact']],
  );
  const [first, second] = result.rows[0].timeline;
  assert.equal(first.scroll_depth_pct, 80);
  assert.equal(first.target_labels.length, 1);
  assert.deepEqual(first.rage_elements, ['button']);
  assert.deepEqual(second.form_fields, [
    { label: '表单 1 · 公司 #2', visits: 2, seconds: 3.2, errors: 1, dropped: true, submitted: false },
  ]);
  for (const reason of ['form_error', 'form_drop', 'dead', 'rage', 'high_intent_no_contact'])
    assert.equal((await read('get_friction_sessions', { reason })).count, 1);
  assert.equal((await read('get_friction_sessions', { limit: 1 })).next_offset, 1);
  assert.equal((await read('get_friction_sessions', { country: 'FR' })).count, 0);
  assert.equal((await read('get_friction_sessions', { landing_page: '/blogs/a/b' })).count, 1);
});
test('digest is bounded, missing days stay unknown, no live provider calls, available blocks survive missing sources', async (t) => {
  const { env, user, site, read, visit, archive, set, save } = await fixture();
  const network = t.mock.method(global, 'fetch', () => {
    throw Error('unexpected network');
  });
  const blank = await read('get_site_digest');
  assert.equal(blank.gsc.current.clicks, null);
  assert.equal(blank.gsc.changes, null);
  assert.equal(blank.visitors_today.available, false);
  assert.equal(blank.visitors_period.total, null);
  assert.equal(blank.ga4.available, false);
  assert.ok(blank.data_quality.warnings.length >= 4);
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: dateAt(i - 15),
    clicks: i < 7 ? 5 : 10,
    impressions: 100,
    position: 4,
  }));
  await archive('performance', days, days[0].date, days.at(-1).date);
  for (let n = 1; n <= 8; n++)
    await visit(
      n,
      ['/blogs/guide/test' + n, '/products/example' + n],
      { host: 'example.org', source: 'ChatGPT' },
      [{ dead: [0] }, { fields: [[0, n, 1, 1, 200, 1, 1]], rage: [2] }],
    );
  const key = '@bindings:' + site;
  await set(key, {
    ga4: { sealed: await encrypt(env, user, key + '|ga4', { property: '123', zone: 'UTC' }) },
  });
  const date = dateAt(-1);
  await save('@ga:123:' + date.slice(0, 4) + ':' + site, {
    [date]: { date, sessions: 42, whatsapp_click: 3 },
  });
  const d = await read('get_site_digest');
  assert.equal(d.gsc.changes.clicks, 100);
  assert.equal(d.ga4.events.whatsapp_click, 3);
  assert.equal(d.ga4.events.form_submit, null);
  assert.equal(d.visitors_today.ai, 8);
  assert.equal(d.behavior_alerts.fields.length, 5);
  assert.deepEqual(d.behavior_alerts.funnels.entry_blog_product, [8, 8, 8]);
  assert.equal(d.visitors_period.top_landing_pages.length, 5);
  assert.deepEqual(d.visitors_period.daily_sessions, [null, null, null, null, null, null, 8]);
  assert.ok(Buffer.byteLength(JSON.stringify(d)) < 10240);
  env.sql.prepare('DELETE FROM search_days WHERE day=?').run(days[0].date);
  const partial = await read('get_site_digest', { include_ga4: false });
  assert.equal(partial.gsc.previous.clicks, null);
  assert.equal(partial.gsc.current.clicks, 70);
  assert.equal(partial.gsc.changes, null);
  assert.ok(!('ga4' in partial));
  assert.equal(network.mock.callCount(), 0);
});
test('read-only key has access to registered site only, validates dates, ranges and enums', async () => {
  const { request, read } = await fixture();
  for (const name of ['get_note_reviews', 'get_friction_sessions', 'get_site_digest']) {
    await read(name);
    assert.equal((await request(name, { site_url: 'https://denied.example/' })).status, 403);
  }
  for (const [name, args] of [
    ['get_site_digest', { days: 8 }],
    ['get_friction_sessions', { limit: 21 }],
    ['get_friction_sessions', { date: dateAt(-15) }],
    ['get_note_reviews', { category: 'other' }],
    ['get_note_reviews', { cooldown_days: 0 }],
  ]) {
    assert.ok((await (await request(name, args)).json()).result.isError);
  }
});
