'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, dateAt } = require('./ai-fixture.cjs');
const { validateBehavior } = require('../lib/seo/behavior.ts');
const { fieldLabel, errorReasons } = require('../components/console/behavior-stats.ts');

test('legacy and current tuples are strictly versioned and decoded', () => {
  const valid = (v, tuple) =>
    validateBehavior({
      sid: 'test-session-101',
      pid: 'test-page-101',
      consent: true,
      path: '/products/a',
      seq: 1,
      ms: 1000,
      w: 390,
      h: 2000,
      v: 700,
      depth: 600,
      format: 2,
      events: [],
      clicks: [],
      layout: [],
      updates: [],
      targets: [],
      signals: { v, light: false, fields: [tuple], submitted: [], moves: [], dead: [], rage: [] },
    });
  const old = [0, 20, 6, 1, 0, 1, 1],
    next = [0, 20, 7, 1, 0, 1, 1];
  assert.ok(valid(1, old));
  assert.ok(!valid(1, next));
  assert.ok(!valid(1, [...old, 1]));
  for (const row of [old, next, [...next, 0], [...next, 63, 'buyer-role'], [0, 20, 12, 1, 0, 0, 1, 0]])
    assert.ok(valid(2, row));
  assert.ok(!valid(3, old));
  for (const row of [
    [...next, 64],
    [...next, -1],
    [...next, '2'],
    [0, 20, 13, 1, 0, 0, 1],
    [...next, 0, 'ok', 'extra'],
  ])
    assert.ok(!valid(2, row));
  for (const tag of [
    false,
    null,
    '',
    '123',
    'a'.repeat(25),
    'has space',
    'a@b',
    'Test',
    'my-name',
    'email',
    'phone',
    'pass',
    'token',
    'secret',
    'addr',
    'user',
    'cust',
    'card',
  ]) {
    assert.ok(!valid(2, [...next, 1, tag]));
  }
  assert.match(fieldLabel([...next, 3, 'buyer-role']), /买家身份 #21 · buyer-role/);
  assert.deepEqual(errorReasons(3), ['必填未填', '格式不符']);
  assert.equal(errorReasons(63).length, 6);
});

test('semantic fields appear in each diagnostic without input or recorder data', async () => {
  const { visit, read } = await fixture();
  const path = '/products/test';
  await visit(1, [path], {}, [{ v: 2, fields: [[0, 20, 7, 1, 2000, 1, 1, 3, 'buyer-role']] }]);
  for (const [name, args] of [
    ['get_friction_sessions', { reason: 'form_error' }],
    ['get_page_behavior', { view: 'fields' }],
    ['get_site_digest', {}],
    ['get_page_360', { page_url: path }],
    ['get_action_queue', { priority: 'p0' }],
  ]) {
    const data = JSON.stringify(await read(name, args));
    assert.match(data, /买家身份 #21 · buyer-role/, name);
    assert.match(data, /"error_reasons":\["必填未填","格式不符"\]/, name);
    assert.match(data, /"fieldTag":"buyer-role"/, name);
  }
});

test('daily probes never merge across dates, countries or devices, have an opt-out and expose four fields only', async () => {
  const { visit, read, day, now } = await fixture();
  const path = '/pages/check';
  const seed = (id, p = path, extra = {}, date = day, events = []) =>
    visit(
      id,
      [p],
      {
        source: '直接访问',
        host: '',
        pages: [{ id: 'test-page-0', at: now - 180000, path: p, seconds: 0, events }],
        ...extra,
      },
      [],
      date,
    );
  for (let i = 0; i < 4; i++) {
    await seed(i);
    await seed(i + 10, path, {}, dateAt(-1));
  }
  for (let i = 0; i < 5; i++) {
    await seed(i + 20, '/');
    await seed(i + 30, '/ja/');
  }
  await seed(41, path, { device: '电脑' });
  await seed(42, path, { country: 'FR' });
  await seed(43, path, { source: 'Google 搜索' });
  await seed(44, path, {}, day, ['WhatsApp']);
  assert.deepEqual((await read('get_visitor_quality', { days: 2 })).probe_groups, []);
  await seed(4);
  const expected = [{ path, country: 'US', device: '手机', count: 5 }];
  const quality = await read('get_visitor_quality', { days: 2 });
  assert.deepEqual(quality.probe_groups, expected);
  assert.equal(quality.excluded_bots, 0);
  assert.equal((await read('get_visitor_quality', { days: 2, hide_bots: true })).excluded_bots, 5);
  const digest = await read('get_site_digest');
  assert.deepEqual(digest.visitors_today.probe_groups, expected);
  assert.deepEqual(digest.visitors_period.probe_groups, expected);
  assert.equal(digest.visitors_today.excluded_bots, 5);
  for (const result of [quality, digest]) assert.match(result.data_quality.warnings.join(' '), /疑似探针/);
  const live = await read('get_live_visitors', { hide_bots: false, hide_low_interaction: false });
  assert.equal(live.rows.filter((r) => r.suspected_bot).length, 5);
  assert.equal(live.raw_sessions, 19);
  assert.equal((await read('get_visitor_quality', { days: 2 })).total.sessions, 23);
});
