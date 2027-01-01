const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const mod = { exports: {} };
const js = buildSync({
  entryPoints: ['components/console/visitor-visibility.ts'],
  platform: 'node',
  bundle: true,
  format: 'cjs',
  write: false,
}).outputFiles[0].text;
new Function('module', 'exports', 'require', js)(mod, mod.exports, require);
const { liveVisibility } = mod.exports;
const now = 1_000_000;
function session(id, seconds = 3, props = {}, events = []) {
  return {
    sid: String(id),
    last: now - 130_000,
    pages: [{ path: '/pages/' + id, at: 1000, events }],
    warning: '',
    seconds,
    waCount: 0,
    ...props,
  };
}
const ids = (result) => result.rows.map((r) => r.sid);

test('Live defaults hide only offline single-page short visits; keep events and exact boundaries', () => {
  const rows = [
    session('nine', 9),
    session('ten', 10),
    session('zero', 0),
    session('online', 2, { last: now - 119999 }),
    session('expired', 1, { last: now - 120000 }),
    session('wa', 3, { waCount: 1 }),
    session('form', 5, {}, ['开始填表']),
    session('mail', 2, {}, ['复制邮箱']),
    session('quote', 1, {}, ['询价点击']),
    session('multi', 6, { pages: [...session('p').pages, ...session('p').pages] }),
    session('unknown', NaN),
  ];
  const before = structuredClone(rows);
  const result = liveVisibility(rows, now);
  assert.deepEqual(ids(result), ['ten', 'online', 'wa', 'form', 'mail', 'quote', 'multi', 'unknown']);
  assert.equal(result.short, 3);
  assert.equal(result.bots, 0);
  assert.equal(liveVisibility(rows, now + 1).short, 4);
  assert.deepEqual(liveVisibility(rows, now, false, false).rows, rows);
  assert.deepEqual(rows, before);
});

test('Two toggles restore distinct buckets. Contact, quote, short multi-page and active sessions stay visible', () => {
  const warn = { warning: 'rapid' };
  const input = [
    session('bot', 3, warn),
    session('short', 3),
    session('long', 120),
    session('protect', 4, warn, ['WhatsApp']),
    session('rfq', 4, { ...warn, quoted: true }),
    session('multi', 4, { ...warn, pages: [...session('a').pages, ...session('b').pages] }),
    session('online', 3, { ...warn, last: now }),
  ];
  const kept = ['long', 'protect', 'rfq', 'multi', 'online'];
  const both = liveVisibility(input, now);
  assert.deepEqual([both.bots, both.short, ids(both)], [1, 1, kept]);
  assert.deepEqual(ids(liveVisibility(input, now, false, true)), ['bot', ...kept]);
  assert.deepEqual(ids(liveVisibility(input, now, true, false)), ['short', ...kept]);
  assert.equal(liveVisibility(input, now, false, false).rows.length, input.length);
});

test('Published IPv4/IPv6 crawler ranges require a server source and full subnet coverage for masked IPs', () => {
  const ranges = require('../components/console/crawler-ranges.json').networks;
  const addr = (provider, marker) => ranges[provider].find((p) => p.includes(marker)).split('/')[0];
  const net = (ip) => ({ ip, geoSources: { ip: '服务端' } });
  const g = addr('Google', '.'),
    b = addr('Bing', '/24');
  const input = [
    session(1, 12, net(g)),
    session(2, 12, net(addr('Google', ':'))),
    session(3, 12, net(b.replace(/\.\d+$/, '.*'))),
    session(4, 12, net(addr('Google', '/28').replace(/\.\d+$/, '.*'))),
    session(5, 12, { ip: g, geoSources: { ip: '浏览器' } }),
    session(6, 12, net('invalid')),
    session(7, 12, net('192.0.2.12')),
  ];
  assert.deepEqual(ids(liveVisibility(input, now)), ['4', '5', '6', '7']);
  const all = liveVisibility(input, now, false, false);
  assert.match(all.rows[1].warning, /Google/);
  assert.match(all.rows[2].warning, /Bing/);
  assert.equal(input[2].warning, '');
});

test('Sliding IP burst requires five distinct paths in 60s. Never combine masked, client, or contact sessions', () => {
  function group(ip = '192.0.2.10', source = '服务端', gap = 15000, n = 5) {
    return Array.from({ length: n }, (_, i) => {
      const row = session(i, 5, { ip, geoSources: { ip: source } });
      row.pages[0].at = 1000 + i * gap;
      return row;
    }).reverse();
  }
  assert.equal(liveVisibility(group(), now).bots, 5);
  assert.equal(liveVisibility(group(undefined, undefined, 15001), now).bots, 0);
  assert.equal(liveVisibility(group('192.0.2.*'), now).bots, 0);
  assert.equal(liveVisibility(group('192.0.2.10', '浏览器'), now).bots, 0);
  const same = group();
  same[0].pages[0].path = same[1].pages[0].path;
  assert.equal(liveVisibility(same, now).bots, 0);
  const mixed = group();
  mixed[3].pages[0].events = ['提交表单'];
  assert.equal(liveVisibility(mixed, now).bots, 0);
  const long = group(undefined, undefined, 100, 5000);
  long[0].pages[0].at += 120000;
  assert.equal(liveVisibility(long, now).bots, 4999);
  assert.equal(liveVisibility(group(), now).short, 0);
  assert.equal(liveVisibility(group().slice(0, 4), now).bots, 0);
});
