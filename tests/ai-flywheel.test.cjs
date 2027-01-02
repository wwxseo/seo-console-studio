const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { fixture, call, dateAt, encrypt } = require('./ai-fixture.cjs');
const { manageKeys } = require('../lib/seo/keys.ts');
const { renderPrompt } = require('../lib/seo/prompts.ts');
async function writer({ env, user, site }) {
  const { updated } = await manageKeys(env, user, { action: 'list' });
  const key = await manageKeys(env, user, {
    action: 'create',
    scope: 'write',
    kind: 'mcp',
    confirmed: true,
    updated,
    writeConfirmed: true,
    name: 'test',
  });
  return async (name, args, fail = false) => {
    const res = await call(
      env,
      '/api/mcp',
      {
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name, arguments: { site_url: site, ...args } },
      },
      { authorization: 'Bearer ' + key.token },
    );
    const { result } = await res.json();
    assert.equal(!!result.isError, fail, result.content[0].text);
    if (!fail) return JSON.parse(result.content[0].text);
  };
}
test('structured experiment is atomic, read keys cannot review, closed evidence persists independently of due filter', async () => {
  const f = await fixture(),
    { site, day, read, request, visit } = f,
    write = await writer(f);
  const page = site + 'products/test';
  const legacy = await write('create_note', { title: '埋点', page_scope: 'all', shared: false });
  assert.equal(legacy.note.remind_on, null);
  await visit(1, ['/products/test'], {}, [{ dead: [0, 1] }]);
  const source_action_id = 'conversion_bug:' + page;
  const input = {
    title: '更新入口',
    page_scope: 'specific',
    page_urls: [page],
    shared: false,
    change_kind: '转化入口',
    target_keyword: 'test',
    verification_metric: 'WhatsApp 点击',
    hypothesis: '简化联系步骤',
    source_action_id,
    note_date: dateAt(-10),
    remind_on: day,
  };
  await write('create_note', { ...input, source_action_id: 'seo_ctr:https://other.invalid/x' }, true);
  const { id } = await write('create_note', input);
  const reviews = await read('get_note_reviews', { only_due: true });
  assert.equal(reviews.rows.length, 1);
  const r = reviews.rows[0];
  assert.equal(r.review.hypothesis, input.hypothesis);
  assert.equal(r.review.keyword, 'test');
  assert.equal(r.ga4_before_after, null);
  assert.equal(r.visitor_before_after, null);
  const queue = await read('get_action_queue', { include_cooldown: true });
  assert.ok(queue.rows.some((x) => x.category === 'note_due' && !x.in_cooldown));
  const item = queue.rows.find((x) => x.id === source_action_id);
  assert.ok(item?.observing, JSON.stringify(queue.rows));
  assert.equal(item.linked_note.id, id);
  assert.equal(item.auto_drilldown[0].tool, 'get_page_360');
  assert.equal(item.success_criteria.review_days, 7);
  assert.ok(item.root_cause_code);
  const b = {
    note_id: id,
    kind: '转化入口',
    mode: 'done',
    conclusion: '观察到点击增加，仍需核实。',
    measure: 'WhatsApp 点击',
    first: 0,
    last: 8,
  };
  assert.equal((await request('record_note_review', b)).status, 403);
  for (const bad of [
    { last: -1 },
    { measure: 'CLS' },
    { first: undefined },
    { conclusion: ' ' },
    { note_id: 1 },
  ])
    await write('record_note_review', { ...b, ...bad }, true);
  await write('record_note_review', b);
  const result = await read('get_note_reviews', { only_due: true, include_strategy: true });
  assert.equal(result.count, 0);
  assert.equal(result.recent_learnings[0].conclusion, b.conclusion);
  const after = (await read('get_note_reviews', { note_id: id })).rows[0].review;
  assert.equal(after.first, 0);
  assert.equal(after.last, 8);
  assert.equal(after.source_action_id, source_action_id);
});
test('aligned GA and visitor windows skip change day, preserve missing events and partial data', async () => {
  const f = await fixture(),
    { site, user, env, visit, read, set, save } = f,
    write = await writer(f);
  const date = dateAt(-12),
    key = '@bindings:' + site;
  await set(key, {
    ga4: { sealed: await encrypt(env, user, key + '|ga4', { property: '123', zone: 'UTC' }) },
  });
  const { id } = await write('create_note', {
    title: 'test',
    note_date: date,
    page_scope: 'all',
    shared: false,
  });
  const days = {};
  for (let i = -3; i <= 3; i++) {
    const d = dateAt(i, date);
    days[d] = { date: d, sessions: i === 0 ? 999 : 4, engagedSessions: 2, form_start: 1 };
    if (i !== 3) await visit(10 + i, ['/a', '/b'], {}, [], d);
  }
  await save('@ga:123:' + date.slice(0, 4) + ':' + site, days);
  const load = async () => (await read('get_note_reviews', { note_id: id, horizon: 3 })).rows[0];
  const row = await load();
  assert.equal(row.visitor_before_after, null);
  assert.equal(row.ga4_before_after.after.sessions, 12);
  assert.equal(row.ga4_before_after.before.engagementRate, 0.5);
  assert.equal(row.ga4_before_after.before.form_submit, null);
  await visit(13, ['/a', '/b'], {}, [], dateAt(3, date));
  assert.equal((await load()).visitor_before_after.after.cross_path_rate, 1);
});
test('same-origin diagnostics allowlist, authentication and optimization prompt', async () => {
  const { env, site } = await fixture(),
    input = { name: 'get_action_queue', args: { site_url: site } };
  const post = (b, ...a) => call(env, '/api/ai-diagnostics', b, ...a);
  assert.ok([401, 403].includes((await post(input, {}, {})).status));
  assert.equal((await post(input, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await post({ ...input, name: 'create_note' })).status, 400);
  assert.ok((await (await post(input)).json()).data_quality);
  const text = renderPrompt('autonomous_optimization_flywheel', { site_url: site }).messages[0].content.text;
  for (const word of [
    'recent_learnings',
    'get_site_digest',
    'get_action_queue',
    'auto_drilldown',
    'record_note_review',
  ])
    assert.ok(text.includes(word));
});

test('review action IDs round-trip for this site and legacy URL IDs still work', async () => {
  const f = await fixture();
  const { site, day, read } = f, write = await writer(f);
  const input = { title: '复盘验证', page_scope: 'all', shared: false, remind_on: day };
  await write('create_note', { ...input, source_action_id: 'note_due:999' }, true);
  const { id } = await write('create_note', input);
  const task = (await read('get_action_queue', { category: 'note_due' })).rows[0];
  assert.equal(task.id, 'note_due:' + id);
  const linked = await write('create_note', { ...input, source_action_id: task.id });
  const queue = await read('get_action_queue', { category: 'note_due' });
  assert.equal(queue.rows.find((r) => r.id === task.id).linked_note.id, linked.id);
  await write('create_note', { ...input, source_action_id: 'note_due:' + site + 'guide' });
  await write('create_note', { ...input, source_action_id: 'note_due:https://other.invalid/guide' }, true);
});
