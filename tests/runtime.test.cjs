'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { mkdtempSync, existsSync, rmSync, writeFileSync, readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createServer } = require('node:net');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const secret = () => randomBytes(32).toString('base64url');
const local = {
  PATH: process.env.PATH,
  ADMIN_EMAIL: 'account@example.test',
  ADMIN_PASSWORD: secret(),
  SITE_VAULT_KEY: secret(),
  HOST: '127.0.0.1',
};
const site = 'https://trails.example/';
const prop = 'https://trailatlas.example/';
const run = (args, env, options = {}) =>
  spawnSync(process.execPath, args, { env, encoding: 'utf8', timeout: 45000, ...options });
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-test-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}
async function boot(t, dir, demo = false, config = local) {
  const tcp = createServer();
  tcp.listen(0, '127.0.0.1');
  await once(tcp, 'listening');
  const port = tcp.address().port;
  await new Promise((resolve) => tcp.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const env = {
    ...config,
    PUBLIC_ORIGIN: origin,
    PORT: String(port),
    DEMO_PORT: String(port),
    DATA_DIR: dir,
  };
  const child = spawn(process.execPath, ['dist/server.cjs', ...(demo ? ['--demo'] : [])], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited;
    }
  };
  t.after(stop);
  let ready = false;
  for (let n = 0; n < 500 && child.exitCode === null; n++) {
    try {
      const r = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(500) });
      ready = (await r.json()).ok;
      if (ready) break;
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'server is ready');
  let cookie = '';
  async function login(email = env.ADMIN_EMAIL, password = env.ADMIN_PASSWORD, status = 303) {
    const r = await fetch(origin + '/login', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ email, password }),
      redirect: 'manual',
    });
    assert.equal(r.status, status);
    if (status === 303) {
      const c = r.headers.get('set-cookie');
      assert.ok(c?.includes('HttpOnly') && c?.includes('SameSite=Lax'));
      cookie = c.split(';')[0];
    }
    return cookie;
  }
  async function req(path, body, overrides = {}) {
    const r = await fetch(origin + path, {
      redirect: 'manual',
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { origin, 'content-type': 'application/json' } : {}), cookie, ...overrides },
      body: body ? JSON.stringify(body) : undefined,
    });
    return r;
  }
  async function json(path, body, status = 200, overrides = {}) {
    const r = await req(path, body, overrides);
    assert.equal(r.status, status, path + ' ' + (body?.action || body?.name || ''));
    return r.json();
  }
  return { origin, env, req, json, login, stop };
}
const register = async (s) =>
  s.json('/api/warehouse', { site, action: 'register', confirmed: true, updated: 0 });
test('setup creates isolated local credentials once and keeps an existing configuration', async (t) => {
  const cwd = workspace(t),
    setup = [join(process.cwd(), 'scripts/setup.mjs')];
  const r = run(setup, { PATH: process.env.PATH }, { cwd });
  assert.equal(r.status, 0);
  const file = join(cwd, '.env');
  const initial = readFileSync(file, 'utf8');
  const values = Object.fromEntries(
    initial
      .trim()
      .split('\n')
      .map((s) => s.split('=')),
  );
  assert.ok(
    values.ADMIN_PASSWORD.length >= 16 &&
      values.SITE_VAULT_KEY.length === 43 &&
      values.ADMIN_PASSWORD !== values.SITE_VAULT_KEY,
  );
  assert.ok(!r.stdout.includes(values.ADMIN_PASSWORD) && !r.stdout.includes(values.SITE_VAULT_KEY));
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(run(setup, { PATH: process.env.PATH }, { cwd }).status, 0);
  assert.ok(readFileSync(file, 'utf8') === initial);
});
test('new installation, login, origin, persistence, session renewal and logout', async (t) => {
  const dir = workspace(t),
    s = await boot(t, dir);
  assert.equal((await s.req('/app')).status, 303);
  const loginPage = await s.req('/login');
  assert.equal(loginPage.status, 200);
  assert.equal(loginPage.headers.get('referrer-policy'), 'same-origin');
  assert.equal((await s.req('/logout')).headers.get('referrer-policy'), 'same-origin');
  assert.equal((await s.req('/login', {}, { origin: 'null' })).status, 403);
  assert.equal(
    (
      await s.req('/api/session', undefined, {
        'x-workspace-user-id': 'owner',
        'x-workspace-user-email': s.env.ADMIN_EMAIL,
      })
    ).status,
    401,
  );
  assert.equal((await s.req('/.env')).status, 303);
  assert.equal((await s.req('/api/data', { name: 'list_sites', args: {} })).status, 401);
  await s.login(local.ADMIN_EMAIL, 'invalid', 401);
  const cookie = await s.login();
  assert.equal((await s.req('/app')).status, 200);
  assert.equal((await s.req('/data/studio.sqlite')).status, 404);
  assert.equal((await s.json('/api/session')).independent, true);
  assert.equal((await s.json('/api/data', { name: 'list_sites', args: {} })).data.total, 0);
  assert.equal(
    (await s.req('/api/warehouse', { action: 'status' }, { origin: 'https://other.example' })).status,
    403,
  );
  await register(s);
  const facts = [
    { date: '2026-03-01', clicks: 12, impressions: 101, position: 3 },
    { date: '2026-03-02', clicks: 14, impressions: 99, position: 5 },
  ];
  const range = { site, start: facts[0].date, end: facts[1].date, dataset: 'performance', channel: 'web' };
  await s.json('/api/warehouse', { ...range, action: 'import', mode: 'file', rows: facts, confirmed: true });
  const a = {
    name: 'create_note',
    args: { site_url: site, title: 'Example change', note_date: '2026-03-02' },
    confirmed: true,
    requestId: randomUUID(),
  };
  await s.json('/api/data', a);
  await s.json('/api/data', a, 409);
  assert.equal(run(['scripts/healthcheck.mjs'], s.env).status, 0);
  await s.stop();
  const next = await boot(t, dir);
  assert.equal((await next.req('/api/session', undefined, { cookie })).status, 401);
  await next.login();
  assert.equal((await next.json('/api/warehouse', { ...range, action: 'days' })).current.clicks, 26);
  assert.equal(
    (await next.json('/api/data', { name: 'get_notes', args: { site_url: site } })).data.notes.length,
    1,
  );
  assert.equal((await next.req('/logout', {})).status, 303);
  assert.equal((await next.req('/api/session')).status, 401);
});
test('REST and MCP tokens have separate scopes, respect read-only status, allow revocation', async (t) => {
  const s = await boot(t, workspace(t));
  await s.login();
  await register(s);
  const issue = (kind, scope, updated) =>
    s.json('/api/keys', {
      action: 'create',
      kind,
      scope,
      name: 'example',
      confirmed: true,
      writeConfirmed: true,
      updated,
    });
  const api = await issue('api', 'read', 0),
    mcp = await issue('mcp', 'read', api.updated),
    writer = await issue('api', 'write', mcp.updated);
  const client = async (path, key, arguments_, expected = 200, headers = {}) => {
    const result = await fetch(s.origin + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key.token, ...headers },
      body: JSON.stringify(arguments_),
    });
    assert.equal(result.status, expected, path);
    return result.json();
  };
  const call = { jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name: 'list_sites', arguments: {} } };
  assert.equal((await client('/api/v1/tools/list_sites', api, {})).sites[0].site_url, site);
  assert.equal((await s.json('/api/v1/tools')).tool_count, 32);
  assert.equal(
    (await s.json('/mcp', { method: 'tools/list', id: 2, jsonrpc: '2.0' })).result.tools.length,
    61,
  );
  assert.equal(JSON.parse((await client('/mcp', mcp, call)).result.content[0].text).sites[0].site_url, site);
  const visitorCall={...call,params:{name:'get_visitor_summary',arguments:{site_url:site,days:7}}}
  assert.equal(JSON.parse((await client('/mcp',mcp,visitorCall)).result.content[0].text).rows.length,7)
  await client('/mcp', api, call, 401);
  await client('/api/v1/tools/list_sites', mcp, {}, 401);
  await client('/api/v1/tools/inspect_urls', api, { site_url: site, urls: [site] }, 403);
  const note = { site_url: site, title: 'Test note', note_date: '2026-04-04' };
  await client('/api/v1/tools/create_note', api, note, 403);
  const request = { 'idempotency-key': randomUUID() };
  await client('/api/v1/tools/create_note', writer, note, 200, request);
  await client('/api/v1/tools/create_note', writer, note, 409, request);
  const keys = await s.json('/api/keys', { action: 'list' });
  assert.ok(!JSON.stringify(keys).includes(api.token));
  await s.json('/api/keys', { action: 'revoke', id: api.keys[0].id, confirmed: true, updated: keys.updated });
  await client('/api/v1/tools/list_sites', api, {}, 401);
});
test('a viewer can accept an invitation but cannot manage other properties or write notes', async (t) => {
  const s = await boot(t, workspace(t));
  await s.login();
  await register(s);
  const email = 'reader@example.test',
    cli = ['scripts/reader.mjs', 'add', email];
  const create = run(cli, s.env);
  assert.equal(create.status, 0);
  const p = create.stdout.trim().split('\n').at(-1);
  const access = (action, updated, body) =>
    s.json('/api/access', { action, confirmed: true, updated, ...body });
  const a = await access('team.create', 0, { name: 'Example team' });
  const team = a.teams[0].id;
  const b = await access('team.sites', a.updated, { team, sites: [site] });
  const c = await access('member.add', b.updated, { team, email, sites: [site], role: 'viewer' });
  const id = c.teams[0].members[0].id;
  await s.login(email, p);
  assert.equal((await s.req('/api/session')).status, 403);
  assert.equal((await s.json('/api/reader', { id, action: 'open' })).invite, true);
  const r = await s.json('/api/reader', { id, action: 'accept', confirmed: true });
  assert.deepEqual(r.sites, [site]);
  await s.json(
    '/api/reader',
    { id, action: 'team.notes', site, confirmed: true, note: { title: 'denied' } },
    403,
  );
  await s.json('/api/reader', { id, action: 'team.notes', site: 'https://outside.example/' }, 403);
  assert.equal(run(['scripts/reader.mjs', 'remove', email], s.env).status, 0);
  await s.json('/api/reader', { id, action: 'open' }, 401);
});

test(
  'demo stays in memory, exports and restores without source credentials or partial writes',
  { timeout: 100000 },
  async (t) => {
    const base = workspace(t),
      original = join(base, 'demo'),
      demo = await boot(t, original, true);
    assert.ok((await demo.json('/api/session')).bootstrap.demo);
    assert.equal((await demo.json('/api/data', { name: 'list_sites', args: {} })).data.total, 6);
    await demo.json('/api/connect', { action: 'connect', site: prop, provider: 'gsc', confirmed: true }, 403);
    const wh = (action, payload = {}) => demo.json('/api/warehouse', { action, ...payload, site: prop });
    const manifest = await wh('manifest'),
      parts = [
        { kind: 'manifest', ...manifest, exported: new Date().toISOString() },
        { kind: 'work', ...(await wh('records')) },
      ];
    for (const d of manifest.days)
      parts.push({
        kind: 'daily',
        ...(await wh('export', { dataset: d.dataset, channel: d.channel, start: d.first, end: d.last })),
      });
    for (const w of manifest.windows) parts.push({ kind: 'window', ...(await wh('packed', w)) });
    await demo.stop();
    assert.ok(!existsSync(join(original, 'studio.sqlite')));
    const file = join(base, 'offline.jsonl'),
      partial = join(base, 'incomplete.jsonl'),
      target = join(base, 'target');
    const text = (rows) => rows.map((x) => JSON.stringify(x)).join('\n') + '\n';
    writeFileSync(file, text(parts));
    writeFileSync(partial, text(parts.slice(0, -1)));
    const cfg = { ...local, DATA_DIR: target, SITE_VAULT_KEY: secret() };
    assert.ok(!readFileSync(file, 'utf8').includes(local.SITE_VAULT_KEY));
    const restore = (files) => run(['dist/restore.cjs', ...files], cfg);
    assert.notEqual(restore([partial]).status, 0);
    assert.ok(!existsSync(join(target, 'studio.sqlite')));
    assert.equal(restore([file]).status, 0);
    assert.notEqual(restore([file]).status, 0);
    const converted = join(base, 'report.sqlite');
    assert.equal(run(['scripts/history-sqlite.mjs', converted, file], cfg).status, 0);
    const db = new DatabaseSync(converted, { readOnly: true });
    assert.equal(db.prepare('select count(*) as n from windows').get().n, manifest.windows.length);
    assert.equal(
      db.prepare('select count(*) as n from daily').get().n,
      manifest.days.reduce((s, x) => s + x.days, 0),
    );
    assert.equal(db.prepare('select count(*) as n from properties').get().n, 1);
    db.close();
    const live = await boot(t, target, false, cfg);
    await live.login();
    const copy = await live.json('/api/warehouse', { action: 'manifest', site: prop });
    assert.deepEqual(copy, manifest);
    const read = async (name, args = {}) =>
      (await live.json('/api/data', { name, args: { site_url: prop, ...args } })).data;
    assert.equal((await read('get_notes')).notes.length, 8);
    assert.ok((await read('get_dashboard', { days: 28 })).totals.clicks > 0);
    const all = await read('query_gsc', { days: 28, dimensions: ['query', 'page', 'device', 'country'] });
    assert.ok(all.rows.length > 0);
    assert.ok(all.rows.every((x) => x.page.startsWith(prop)));
    assert.ok((await read('get_bing_search', { days: 28 })).queries.length > 0);
    assert.deepEqual((await live.json('/api/keys', { action: 'list' })).keys, []);
  },
);

test('one-shot collector covers leap months and adjacent days and refuses unbound sites', async (t) => {
  const preview = (...args) =>
    run(['dist/collect.cjs', '--dry-run', '--site', site, '--end', '2024-03-17', ...args], {
      PATH: process.env.PATH,
    });
  const months = preview('--plan', 'months');
  assert.equal(months.status, 0);
  assert.equal(months.stdout.split('\n').filter((x) => x.startsWith('gsc pages ')).length, 12);
  assert.ok(months.stdout.includes('gsc pages 2024-02-01 2024-02-29'));
  const detail = preview('--plan', 'detail');
  assert.equal(detail.status, 0);
  assert.ok(detail.stdout.includes('gsc termDays 2024-03-11 2024-03-17'));
  assert.ok(detail.stdout.includes('gsc termDays 2024-03-04 2024-03-10'));
  assert.notEqual(preview('--source', 'bing', '--plan', 'months').status, 0);
  const x = await boot(t, workspace(t));
  await x.login();
  await register(x);
  const noKey = run(['dist/collect.cjs', '--site', site], x.env);
  assert.equal(noKey.status, 2);
  assert.ok(noKey.stderr.includes('授权'));
});

test('all-property CLI can read an empty plan without exposing sites or running a job', async (t) => {
  const x = await boot(t, workspace(t));
  await x.login();
  await register(x);
  const cli = (...args) => run(['dist/collect.cjs', '--all', ...args], x.env);
  const inspect = cli('--status');
  assert.equal(inspect.status, 0);
  const state = JSON.parse(inspect.stdout);
  assert.equal(state.state, 'no_connections');
  assert.equal(state.total, 0);
  assert.equal(state.updated, 0);
  assert.equal(inspect.stdout.includes(site), false);
  assert.equal(cli().status, 2);
  assert.equal(cli('--retry').status, 2);
  for (const input of [
    ['--status', '--retry'],
    ['--site', site],
    ['--source', 'gsc'],
    ['--dry-run'],
    ['--account', 'missing'],
  ]) {
    const rejected = cli(...input);
    assert.equal(rejected.status, 2);
    assert.equal(rejected.stdout, '');
  }
});

test('local account selection for collection never falls back to the main account', async (t) => {
  const s = await boot(t, workspace(t));
  await s.login();
  const name = 'Project One';
  const created = await s.json('/api/accounts', {
    action: 'create-local',
    name,
    confirmed: true,
    updated: 0,
  });
  const id = created.accounts[0].id;
  const headers = { 'x-seo-account': id };
  await s.json('/api/warehouse', { site, action: 'register', updated: 0, confirmed: true }, 200, headers);
  const cli = (...args) => run(['dist/collect.cjs', '--site', site, ...args], s.env);
  assert.equal((await s.json('/api/data', { name: 'list_sites', args: {} })).data.total, 0);
  const main = cli(),
    selected = cli('--account', name),
    other = cli('--account', 'missing');
  assert.equal(main.status, 2);
  assert.match(main.stderr, /登记/);
  assert.equal(selected.status, 2);
  assert.match(selected.stderr, /授权/);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /未找到已启用/);
  await s.json('/api/accounts', { action: 'disable', confirmed: true, updated: created.updated, id });
  assert.match(cli('--account', name).stderr, /未找到已启用/);
});
