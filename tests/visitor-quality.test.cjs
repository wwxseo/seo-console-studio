const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { gzipSync } = require('node:zlib');
const es = require('esbuild');
const exportsFor = es.buildSync({
  stdin: {
    contents: `export * from './lib/seo/behavior'; export {dateAt,put} from './lib/seo/store'; export {encrypt} from './lib/seo/accounts'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
}).outputFiles[0].text;
const box = { exports: {} };
new Function('module', 'exports', 'require', exportsFor)(box, box.exports, require);
const { dateAt, put, encrypt, validateBehavior, ingestBehavior, behaviorReport } = box.exports;
const site = 'https://shop.example.org/',
  user = 'example',
  day = dateAt();
const sid = Array.from({ length: 20 }, (_, i) => 'sample-session-' + i).find(
  (s) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0) % 5 === 0,
);
const pid = 'page-000001',
  path = '/es/products/one';
const base = {
  sid,
  pid,
  path,
  consent: true,
  w: 390,
  h: 3000,
  v: 700,
  revision: 1,
  depth: 500,
  seq: 1,
  ms: 1000,
  format: 2,
  clicks: [],
  targets: [],
  events: [],
  layout: [],
  updates: [],
  capture: 'ready',
};
const rr = gzipSync(JSON.stringify([{ type: 4 }, { type: 2 }])).toString('base64'),
  cdn = '0000/0000/0001';
async function context(cloud, deferVisit = false) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(
    'CREATE TABLE preferences(user_id TEXT,pref_key TEXT,value TEXT,updated INTEGER,PRIMARY KEY(user_id,pref_key))',
  );
  const db = {
    prepare(q) {
      let s = sql.prepare(q);
      return {
        bind(...a) {
          return {
            first: () => s.get(...a),
            all: () => ({ results: s.all(...a) }),
            run: () => ({ meta: s.run(...a) }),
          };
        },
      };
    },
    batch: async (l) => l.map((s) => s.run()),
  };
  const blobs = new Map();
  const env = {
    DB: db,
    SITE_VAULT_KEY: require('crypto').randomBytes(32).toString('base64url'),
    BUCKET: cloud
      ? {
          put: (k, v) => blobs.set(k, v),
          get: (k) => (blobs.has(k) ? { text: () => blobs.get(k) } : null),
          delete: (k) => blobs.delete(k),
        }
      : undefined,
  };
  const key = '@visits:' + encodeURIComponent(site) + ':' + day + ':' + sid;
  const visit = async () =>
    put(env, user, key, await encrypt(env, user, key, { pages: [{ id: pid, path, at: Date.now() }] }), 0);
  if (!deferVisit) await visit();
  return {
    visit,
    send: (b) => ingestBehavior(env, user, site, b),
    read: (extra = {}) =>
      behaviorReport(env, user, site, day, { sid, pid, action: 'replay', ...extra }, true),
    blobs,
  };
}
for (const cloud of [false, true])
  test(
    'Late snapshot preserves newer engagement and does not rewind ' + (cloud ? 'R2' : 'SQLite'),
    async () => {
      const { send, read, blobs } = await context(cloud);
      const first = { ...base, rr, cdn },
        last = { ...base, seq: 2, ms: 2800, depth: 900 };
      assert.equal(validateBehavior(first), true);
      await send(last);
      await send(first);
      await send(first);
      const f = await read();
      assert.equal(f.rr, rr);
      assert.equal(f.depth, 900);
      assert.equal(f.seq, 2);
      assert.equal(blobs.size, cloud ? 1 : 0);
    },
  );
const {
  mapY,
  fieldMetrics,
  funnel,
  friction,
  validSteps,
} = require('../components/console/behavior-stats.ts');
const signals = {
  v: 1,
  light: false,
  moves: [[20, 40]],
  rage: [],
  dead: [],
  fields: [
    [0, 2, 1, 1, 1530, 1, 1],
    [0, 3, 3, 1, 1400, 0, 2],
  ],
  submitted: [],
};
test('Diagnostics accept only bounded, anonymous fields and valid click references', () => {
  const ok = (extra) => validateBehavior({ ...base, signals: { ...signals, ...extra } });
  assert.ok(ok({}));
  for (const extra of [
    { label: 'ignored' },
    { heights: [100] },
    { fields: [[0, 1, 'email', 0, 2, 3, 4]] },
    { fields: [...signals.fields, signals.fields[0]] },
    { fields: [[0, 1, 7, 0, 0, 0, 0]] },
    { submitted: ['mail'] },
    { submitted: [1, 1] },
    { moves: Array(97).fill([1, 2]) },
    { moves: [[0, 1001]] },
    { light: true },
    { dead: [0] },
    { rage: [-1] },
  ])
    assert.equal(ok(extra), false);
  assert.equal(validateBehavior({ ...base, signals, seq: 57 }), false);
  assert.equal(validateBehavior({ ...base, seq: 37 }), false);
  assert.equal(validateBehavior({ ...base, signals, capture: 'out', sid: 'session-unsampled-002' }), false);
  assert.equal(validateBehavior({ ...base, signals, consent: false }), false);
});
for (const cloud of [true, false]) {
  test('First snapshot can race visit creation ' + (cloud ? 'R2' : 'SQLite'), async () => {
    const { send, read, visit } = await context(cloud, true);
    const snapshot = send({ ...base, signals, rr, cdn });
    await new Promise((r) => setTimeout(r, 15));
    await visit();
    await snapshot;
    assert.equal((await read()).rr, rr);
  });
  test('Reject snapshots without a matching visit ' + (cloud ? 'R2' : 'SQLite'), async () => {
    const { send, read, blobs } = await context(cloud, true);
    await send({ ...base, signals, rr, cdn });
    await assert.rejects(read(), /未找到这段录像/);
    assert.equal(blobs.size, 0);
  });
  test(
    'Live cursor skips repeated snapshots, advances only with new data ' + (cloud ? 'R2' : 'SQLite'),
    async () => {
      const { send, read, blobs } = await context(cloud);
      await send({ ...base, rr, cdn, signals });
      const same = await read({ afterSeq: 1 });
      assert.equal(same.unchanged, true);
      assert.equal(same.rr, undefined);
      const tail = [{ type: 3, timestamp: 1100, data: { source: 3, id: 1, x: 0, y: 35 } }];
      await send({ ...base, seq: 2, signals, changes: '', tail, ended: true, ms: 5000 });
      const next = await read({ afterSeq: 1 });
      assert.equal(next.seq, 2);
      assert.equal(next.ended, true);
      assert.equal(next.rr, undefined);
      assert.equal(next.signals, undefined);
      assert.equal(next.tail[0].data.y, 35);
      assert.equal((await read()).rr, rr);
      assert.equal(blobs.size, cloud ? 1 : 0);
      await assert.rejects(read({ afterSeq: -1 }));
    },
  );
  test('Concurrent end and snapshot retain cumulative tail ' + (cloud ? 'R2' : 'SQLite'), async () => {
    const { send, read, blobs } = await context(cloud);
    const start = { ...base, rr, cdn, signals },
      end = {
        ...base,
        signals,
        seq: 2,
        depth: 910,
        ms: 2000,
        tail: [{ type: 3, timestamp: 1150, data: { source: 3, id: 1, x: 0, y: 140 } }],
      };
    await Promise.all([send(end), send(start)]);
    const row = await read();
    assert.equal(row.seq, 2);
    assert.equal(row.rr, rr);
    assert.equal(row.depth, 910);
    assert.equal(row.tail[0].data.y, 140);
    assert.equal(row.pending, undefined);
    assert.equal(blobs.size, cloud ? 1 : 0);
  });
}
test('Heatmap keeps document and floating controls aligned on expanded mobile and desktop layouts', () => {
  const phone = { h: 23000, v: 800, w: 390 },
    wide = { h: 18000, v: 900, w: 1440 };
  assert.equal(mapY(750, phone, phone, 27000) * 27, 17250);
  assert.equal(mapY(500, wide, wide, 19000) * 19, 9000);
  assert.equal(mapY(750, phone, undefined, 27000), 750);
  assert.equal(mapY(500, phone, phone, 27000, false, 18000) * 27, 9000);
  assert.equal(mapY(30, phone, { w: 390, v: 880 }, 27000, true) * 27, 759);
  assert.equal(mapY(980, phone, { w: 430, v: 880 }, 18000), 980);
});
test('Funnel separates exact localized paths, ordered page hits and unordered actions', () => {
  const p = (at, path, events = []) => ({ at, id: 'page-' + at, path, events });
  const a = p(10, '/es/blogs/guide/example'),
    b = p(20, path, ['WhatsApp', '点击邮箱']),
    c = p(30, path, ['提交表单', '开始填表']);
  const visits = [
    { sid: 'yes', pages: [b, a, c] },
    { sid: 'no', pages: [{ ...b, at: 1 }, a] },
    { sid: 'other', pages: [a, { ...b, path: '/products/one' }] },
  ];
  const steps = [
    { kind: '进站' },
    { kind: '博客文章' },
    { kind: '指定路径', path },
    { kind: 'WhatsApp' },
    { kind: '开始填表' },
    { kind: '提交表单' },
  ];
  const stats = funnel(visits, steps, new Map());
  assert.deepEqual(
    stats.map((r) => r.ids.size),
    [3, 3, 1, 1, 1, 1],
  );
  assert.deepEqual([...stats[2].lost], ['no', 'other']);
  assert.equal(funnel(visits, [{ kind: 'WhatsApp' }, { kind: '邮箱操作' }], new Map())[1].ids.size, 0);
  assert.equal(validSteps([{ kind: '进站' }, { kind: '指定路径', path: '/pages/demo?user=1' }]), false);
  assert.equal(validSteps([{ kind: '产品页' }, { kind: '进站' }]), false);
});
test('Last focused field is attributed only for inactive visits with no submit signal', () => {
  const ids = ['active', 'exited', 'confirmed', 'attempted'];
  const visits = ids.map((id, i) => ({
    sid: id,
    last: i ? 1000 : 200000,
    pages: [{ id: pid, at: 1, path, events: i === 2 ? ['提交表单'] : [] }],
  }));
  const index = new Map(
    ids.map((id, i) => [id + ':' + pid, { ...base, signals: { ...signals, submitted: i === 3 ? [0] : [] } }]),
  );
  const data = fieldMetrics(visits, index, 201000);
  assert.deepEqual([...data.pending], ['active']);
  assert.deepEqual([...data.attempted], ['attempted']);
  assert.deepEqual([...data.rows[0].drops], ['exited']);
  assert.equal(data.rows[1].drops.size, 0);
  assert.equal(data.rows[1].errors.size, 4);
});
test('Abnormal click counts are deduplicated by session, scoped to a page, device and version', () => {
  const row = {
    ...base,
    signals: { ...signals, rage: [2], dead: [2] },
    targets: Array(3).fill(['1', 'Details', 0, 0, 0, 0]),
  };
  const data = friction([row, { ...row, pid: 'another' }, { ...row, revision: 2 }], 'rage');
  assert.equal(data.length, 2);
  assert.equal(data[0].affected.size, 1);
  assert.equal(data[0].count, 2);
  assert.deepEqual(friction([{ ...row, signals: { ...row.signals, light: true } }], 'dead'), []);
});
test('Sampled active pages batch updates with a byte limit and reserve a pagehide send', async () => {
  const vm = require('node:vm');
  const js = es.buildSync({
    entryPoints: ['examples/studio-behavior-v2.js'],
    bundle: true,
    format: 'iife',
    write: false,
  }).outputFiles[0].text;
  for (const size of [0, 32000]) {
    const timers = new Map(),
      events = {},
      uploads = [];
    let client,
      clock = 0;
    const scope = {
      document: { documentElement: { scrollHeight: 2100 }, addEventListener() {} },
      location: { pathname: path },
      navigator: {},
      innerWidth: 1200,
      innerHeight: 720,
      scrollX: 0,
      scrollY: 0,
      performance: { now: () => clock },
      CompressionStream,
      AbortController,
      TextEncoder,
      addEventListener: (k, f) => (events[k] = f),
      setInterval: () => 1,
      clearInterval() {},
      clearTimeout() {},
      setTimeout: (f, n) => {
        timers.set(n, f);
        return n + 1;
      },
      requestIdleCallback: (f) => f(),
      studioRecorderV2: (args) => {
        client = args;
        args.ready(rr, cdn, () => ({ changes: 'a'.repeat(size), tail: [] }));
      },
      fetch: async (url, init) => uploads.push(init),
    };
    scope.window = scope;
    vm.runInNewContext(js, scope);
    scope.studioBehaviorV2({
      path,
      allowed: () => true,
      sid,
      pid,
      shop: '10000000001',
      install: 'sample-install',
      endpoint: 'https://studio.example.org/api/behavior',
      recorder: '/sample.js',
    });
    async function fire(ms) {
      const cb = timers.get(ms);
      timers.delete(ms);
      cb?.();
      await Promise.resolve();
      await Promise.resolve();
    }
    await fire(0);
    await fire(1800);
    assert.equal(uploads.length, 1);
    for (let i = 0; i < 30; i++) {
      clock += 8000;
      for (let j = 0; j < 60; j++) client.activity({ source: 1, positions: [{ x: 100, y: 200 }] });
      await fire(8000);
    }
    assert.equal(uploads.length - 1, size ? 4 : 20);
    assert.ok(uploads.slice(1).reduce((n, u) => n + Buffer.byteLength(u.body), 0) <= 160000);
    assert.ok(uploads.every((u) => u.priority === 'low'));
    assert.ok(uploads.slice(1).every((u) => !JSON.parse(u.body).rr));
    events.pagehide({});
    const end = JSON.parse(uploads.at(-1).body);
    assert.equal(end.ended, true);
    assert.equal(end.signals.moves.length, 30);
    assert.equal(uploads.at(-1).keepalive, true);
  }
});
