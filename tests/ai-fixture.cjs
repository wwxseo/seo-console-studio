'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

require.extensions['.ts'] = (m, file) => {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
  }).outputText;
  m._compile(output, file);
};
const { randomSecret } = require('../lib/seo/seal.ts');
const { handle } = require('../lib/seo/backend.ts');
const origin = 'https://example.test';
const owner = { 'x-workspace-user-id': 'u1', 'x-workspace-user-email': 'test@example.test' };
const site_url = 'https://www.example.com/';
function environment() {
  const sql = new DatabaseSync(':memory:');
  const migration = fs
    .readdirSync(path.resolve(__dirname, '../drizzle'))
    .filter((p) => p.endsWith('.sql'))
    .sort();
  migration.forEach((p) => sql.exec(fs.readFileSync(path.resolve(__dirname, '../drizzle', p), 'utf8')));
  const db = {
    prepare(statement) {
      const stmt = sql.prepare(statement);
      return {
        bind(...values) {
          return {
            async all() {
              return { results: stmt.all(...values) };
            },
            async first() {
              return stmt.get(...values) ?? null;
            },
            async run() {
              if (/^\s*select\s/i.test(statement)) return this.all();
              return { meta: { changes: Number(stmt.run(...values).changes) } };
            },
          };
        },
      };
    },
    async batch(queries) {
      let all = [];
      sql.exec('BEGIN');
      try {
        for (const q of queries) all.push(await q.run());
        sql.exec('COMMIT');
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
      return all;
    },
  };
  return {
    DB: db,
    SITE_OWNER_EMAIL: owner['x-workspace-user-email'],
    SITE_BOOTSTRAP: '{}',
    SITE_VAULT_KEY: randomSecret(),
    sql,
  };
}
function call(env, uri, data, extra = {}, user = owner) {
  const method = data === undefined ? 'GET' : 'POST';
  return handle(
    new Request(origin + uri, {
      method,
      headers: {
        ...user,
        ...(method === 'POST'
          ? { 'content-type': 'application/json', ...(!uri.startsWith('/mcp') ? { origin } : {}) }
          : {}),
        ...extra,
      },
      ...(method === 'POST' ? { body: JSON.stringify(data) } : {}),
    }),
    env,
  );
}

const { put, dateAt, read: get } = require('../lib/seo/store.ts');
const { encrypt } = require('../lib/seo/accounts.ts');
const { manageKeys } = require('../lib/seo/keys.ts');
const { saveResult } = require('../lib/seo/warehouse.ts');
async function fixture() {
  const env = environment(),
    user = 'u1',
    site = site_url,
    day = dateAt(),
    now = Date.now();
  const set = async (key, value) => put(env, user, key, value, (await get(env, user, key, null)).updated);
  const save = async (key, value) => set(key, await encrypt(env, user, key, value));
  await set('@sites:registry:v1', { independent: true, entries: [{ site, origin: 'user' }] });
  assert.equal((await call(env, '/api/visitors', { action: 'enable', site_url })).status, 200);
  const key = await manageKeys(env, user, {
    action: 'create',
    scope: 'read',
    kind: 'mcp',
    confirmed: true,
    updated: 0,
    name: 'read-only',
  });
  const request = (name, args = {}) =>
    call(
      env,
      '/api/mcp',
      { id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name, arguments: { site_url, ...args } } },
      { authorization: 'Bearer ' + key.token },
    );
  const read = async (name, args) => {
    const response = await request(name, args);
    assert.equal(response.status, 200, name);
    const { result } = await response.json();
    const text = result.content[0].text;
    assert.ok(!result.isError, text);
    assert.doesNotMatch(
      text,
      /192\.0\.2\.|test-session-|test-page-|hidden-frame|hidden-input|secret-url|"ip"|"sid"|"pid"|"install"|"userAgent"/,
    );
    return JSON.parse(text);
  };
  const visit = async (i, paths, extra = {}, signals = [], date = day) => {
    const sid = 'test-session-' + i;
    const pages = paths.map((path, j) => ({
      id: 'test-page-' + j,
      at: now - 360000 + j * 30000,
      path,
      events: [],
      seconds: 25,
    }));
    await save('@visits:' + encodeURIComponent(site) + ':' + date + ':' + sid, {
      sid,
      ip: '192.0.2.1',
      last: now - 240000,
      source: '外链推荐',
      host: 'links.example.org',
      country: 'US',
      city: 'Example',
      device: '手机',
      repeat: false,
      pages,
      userAgent: 'hidden-input',
      ...extra,
    });
    for (const [j, s] of signals.entries())
      if (s) {
        const { id: pid, path, at } = pages[j];
        await save('@behavior:' + date + ':' + encodeURIComponent(site) + ':' + sid + ':' + pid, {
          sid,
          pid,
          path,
          at,
          device: '手机',
          revision: 2,
          depth: 800,
          clicks: [
            [1, 1],
            [1, 2],
            [2, 2],
          ],
          targets: Array(3).fill(['abcdef00', 'button', 0, 0, 0, 0]),
          signals: { v: 1, light: false, rage: [], dead: [], moves: [], fields: [], submitted: [], ...s },
          blob: 'hidden-frame',
          pending: 'hidden-input',
          replay: true,
        });
      }
  };
  const archive = (dataset, rows, start, end) =>
    saveResult(
      env,
      user,
      { site, channel: 'web', dataset, start, end },
      'google',
      1,
      dataset === 'performance' ? rows : [],
      dataset === 'performance' ? null : { rows },
      rows.length,
    );
  return { env, site, user, now, day, visit, request, read, set, save, archive };
}
module.exports = { fixture, call, dateAt, encrypt };
