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
      'IN_COOLDOWN','QUERY_OVERLAP','REVIEW_DUE',
    ].sort(),
  );
  const d = await read('get_action_queue');
  assert.deepEqual(
    d.rows.filter((r) => r.category !== 'note_due' && r.url !== page).map((r) => r.url),
    [site + 'products/a', site + 'fr/blogs/guide/1'],
  );
  const critical = (queue) => queue.rows.filter((x) => x.priority === 'p0' && x.url === page);
  assert.deepEqual(critical(d).map((x) => x.category).sort(), ['conversion_bug', 'index_issue']);
  assert.ok(critical(d).every((x) => !x.in_cooldown));
  assert.ok(d.rows.every((x) => x.url !== page || x.priority === 'p0' || x.category === 'note_due'));
  const p0 = await read('get_action_queue', { priority: 'p0' });
  assert.deepEqual(p0.cooldown_summary, { specific_locked: 0, site_wide_locked: 0, skipped_count: 0 });
  assert.deepEqual(p0.rows, d.rows.filter((x) => x.priority === 'p0'));
  const args = { include_cooldown: true };
  const q = await read('get_action_queue', args);
  assert.deepEqual(
    q.rows.map((r) => r.priority),
    q.rows.map((r) => r.priority).sort(),
  );
  assert.equal(new Set(q.rows.map((r) => r.id)).size, q.count);
  assert.deepEqual(critical(q), critical(d));
  assert.equal(d.cooldown_summary.skipped_count, q.count - d.count);
  assert.equal(d.cooldown_summary.specific_locked, q.count - d.count);
  assert.ok(q.rows.some((x) => x.url === page && x.category === 'seo_ctr' && x.in_cooldown));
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
  const scoped=await read('get_action_queue');
  assert.ok(scoped.rows.some(r=>r.category==='note_due'&&!r.in_cooldown));
  assert.ok(scoped.rows.some(r=>r.category==='conversion_bug'));
  assert.ok(!scoped.rows.some(r=>r.category==='seo_ctr'));
  assert.ok(scoped.cooldown_summary.skipped_count>0);
  for(const title of ['访客追踪','结构化数据','转化入口','性能优化']){
    await set('@owned:v1:'+site,{notes:[{id:22,scope:'all',date:day,remind_on:day,title}]});
    const result=await read('get_action_queue');
    assert.ok(result.rows.some(r=>r.category==='seo_ctr'));
    assert.deepEqual(critical(result).map((x) => x.category).sort(), ['conversion_bug', 'index_issue']);
    const technical = ['访客追踪', '结构化数据'].includes(title);
    assert.equal(result.rows.some((x) => x.category === 'funnel_leak' && x.url === page), technical);
    assert.equal((await read('get_note_reviews',{include_strategy:true})).cooldown_all,false)
  }
  assert.equal((await read('get_action_queue', { ...args, category: 'note_due' })).count, 1);
});

test('due reviews use one stable task per note, including overlapping URLs and site-wide notes', async () => {
  const { read, set, site, day } = await fixture();
  const page = site + 'blogs/guide/a', other = site + 'es/blogs/guide/a';
  const note = { scope: 'specific', title: 'Review', date: day, remind_on: day };
  const notes = [
    { ...note, id: 31, page_urls: [page, other, page + '?utm_source=x', 'https://other.invalid/'] },
    { ...note, id: 32, page_urls: [page] },
    { ...note, id: 33, scope: 'all' },
    { ...note, id: 34, scope: 'all' },
    { ...note, id: 35, page_urls: [page], remind_on: dateAt(1) },
  ];
  await set('@owned:v1:' + site, { notes });
  const args = { category: 'note_due', priority: 'p3' };
  const queue = await read('get_action_queue', args);
  assert.equal(queue.count, 4);
  assert.deepEqual(queue.rows.map((r) => r.note_id).sort(), [31, 32, 33, 34]);
  for (const row of queue.rows) {
    assert.equal(row.id, 'note_due:' + row.note_id);
    assert.deepEqual(row.evidence.note_ids, [row.note_id]);
    assert.equal(row.auto_drilldown[0].arguments.note_id, row.note_id);
    assert.equal(row.in_cooldown, false);
  }
  const first = queue.rows.find((r) => r.note_id === 31);
  assert.deepEqual(first.page_urls, [page, other]);
  assert.equal(first.url, page);
  assert.equal(queue.cooldown_summary.skipped_count, 0);
  const focus = await read('get_page_360', { page_url: page });
  assert.deepEqual(focus.notes_and_cooldown.due.sort(), [31, 32]);
  assert.deepEqual(focus.diagnostic_flags.find((f) => f.code === 'REVIEW_DUE').evidence.note_ids.sort(), [31, 32]);
  notes[0].page_urls = [other, page];
  await set('@owned:v1:' + site, { notes });
  const paged = await read('get_action_queue', { ...args, include_cooldown: true, limit: 2 });
  assert.equal(paged.count, 4);
  assert.equal(paged.next_offset, 2);
  assert.deepEqual(paged.rows.map((r) => r.id), queue.rows.slice(0, 2).map((r) => r.id));
});

test('action prompts validate required arguments, preserve numeric templates and remove query strings', () => {
  assert.equal(templates.length, 8);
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

test('overlapping daily archives cover two 90-day periods, preserve gaps and never trigger network calls', async (t) => {
  const { env, user, site, archive, read, request } = await fixture();
  const network = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected network call');
  });
  const path = '/ja/products/check',
    page = site + path.slice(1);
  for (let i = 0; i <= 173; i++) {
    const end = dateAt(-2 - i),
      start = dateAt(-6, end);
    const rows = Array.from({ length: 7 }, (_, j) => ({
      date: dateAt(-j, end),
      page,
      clicks: 1,
      impressions: 10,
      position: 6,
    }));
    await archive(
      'pageDays',
      rows.concat(rows.filter((r) => r.date !== dateAt(-5)).map((r) => ({ ...r, page: page + '-gap' }))),
      start,
      end,
    );
  }
  const insert = env.sql.prepare(
    'INSERT INTO indexnow_receipts(owner,site,path,stamp,at,lang,state,code) VALUES(?,?,?,?,?,?,?,?)',
  );
  insert.run(user, site, path, 0, 1000, 'ja', 'failed', 403);
  insert.run(user, site, path + '/', 1, 2000, 'ja', 'accepted', 202);
  insert.run(user + '-other', site, path, 2, 3000, 'ja', 'failed', 429);
  const before = env.sql.prepare('SELECT total_changes() n').get().n;
  const r = await read('get_page_360', { page_url: path, days: 90 });
  assert.equal(r.search_gsc.current.clicks, 90);
  assert.equal(r.search_gsc.previous.clicks, 90);
  assert.equal(r.search_gsc.changes.clicks_pct, 0);
  assert.equal(r.indexing.indexnow.code, 202);
  const gap = await read('get_page_360', { page_url: path + '-gap', days: 90 });
  assert.equal(gap.search_gsc.current.observed, 89);
  assert.equal(gap.search_gsc.changes, null);
  await read('get_action_queue', { days: 90 });
  assert.equal(network.mock.callCount(), 0);
  assert.equal(env.sql.prepare('SELECT total_changes() n').get().n, before);
  for (const name of ['get_page_360', 'get_action_queue'])
    assert.equal(
      (
        await request(name, {
          site_url: 'https://other.example.org/',
          ...(name === 'get_page_360' ? { page_url: '/' } : {}),
        })
      ).status,
      403,
    );
});

test('AI provider aliases and subdomains match the GA4 regex, Android packages are exact',()=>{
 const {aiProviders,aiPattern}=require('../lib/seo/ai-sources.ts');
 const {classify}=require('../lib/seo/traffic.ts');
 const pattern=new RegExp(aiPattern);
 for(const [name,hosts,tags] of aiProviders){
   for(const h of hosts.split(' ')){
     assert.equal(classify({host:'m.'+h}).source,name);assert.ok(pattern.test('m.'+h),h);assert.ok(!pattern.test(h+'.example.org'))
   }
   for(const utm of tags.split(' ')){assert.ok(pattern.test(utm));assert.equal(classify({utm}).source,name)}
 }
 assert.equal(classify({host:'com.google.android.googlequicksearchbox'}).source,'Google 搜索');
 assert.equal(classify({host:'com.google.android.gm'}).source,'Gmail')
})
