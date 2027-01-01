const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  conversionGroups,
  participantIds,
  pageGroup,
  chooseBackdrop,
} = require('../components/console/visitor-metrics.ts');
const { cleanEvent } = require('../lib/seo/replay-safe.ts');

test('Page scope keeps non-recorded views, isolates device, path, breakpoint and layout, and drills to unique sessions', () => {
  const a = {
    path: '/products/test',
    device: 'phone',
    w: 390,
    revision: 110,
    at: 1,
    sid: 'a',
    replay: true,
    rrweb: true,
    targets: [['btn']],
  };
  const b = { ...a, sid: 'b', w: 410, at: 2, replay: false, rrweb: false, targets: [] };
  const old = { ...a, at: 3, rrweb: false };
  const cut = { ...a, at: 4, limited: true };
  assert.equal(pageGroup(a), pageGroup(b));
  for (const diff of [
    { w: 900 },
    { device: 'desktop' },
    { revision: 111 },
    { revision: undefined },
    { path: '/en/products/test' },
  ])
    assert.notEqual(pageGroup(a), pageGroup({ ...a, ...diff }));
  assert.equal(chooseBackdrop([b, old]), undefined);
  assert.equal(chooseBackdrop([b, old, a, cut]), a);
  assert.deepEqual([...participantIds([a, b, old, cut], '')], ['a', 'b']);
  assert.deepEqual([...participantIds([a, b, old, cut], 'btn')], ['a']);
});

test('Conversion counts sessions once and attributes to earlier pages, with separate coverage and form counts', () => {
  const p = (id, path, ...events) => ({ id, path, events });
  const a = {
    sid: 'a',
    source: 'search',
    countryLabel: 'US',
    intent: true,
    pages: [
      p(1, '/blogs/guide/example', 'WhatsApp'),
      p(2, '/products/one'),
      p(3, '/products/one', '提交表单'),
      p(4, '/products/two'),
    ],
  };
  const b = { sid: 'b', source: 'search', countryLabel: 'US', pages: [p(1, '/products/two')] };
  const events = new Map([
    [
      'a:2',
      {
        targets: [
          ['btn', 'quote', 2],
          ['btn', 'quote', 2],
        ],
      },
    ],
  ]);
  const by = (k) => conversionGroups([a, b], k, events);
  const { all, rows } = by('产品页');
  assert.deepEqual(
    [all.sessions.size, all.wa.size, all.quote.size, all.form.size, all.measured.size, all.contact.size],
    [2, 1, 1, 1, 1, 1],
  );
  const one = rows.find((r) => r.label === '/products/one');
  assert.deepEqual([one.sessions.size, one.wa.size, one.quote.size, one.form.size], [1, 0, 1, 1]);
  assert.equal(rows.find((r) => r.label === '/products/two').contact.size, 0);
  assert.equal(by('博客文章').rows[0].quote.size, 1);
  assert.equal(by('来源').rows[0].sessions.size, 2);
  assert.equal(by('国家').rows[0].contact.size, 1);
  assert.equal(by('入口页').rows.length, 2);
});

test('Replay styles keep public theme media and reject foreign resources and query strings on both passes', () => {
  const cdn = '0000/0000/0001';
  const text =
    '@import "https://outside.example/x"; @media (min-width:600px){.hero{background:url(/cdn/shop/files/test.webp?v=2)}} @font-face{src:url(https://cdn.shopify.com/s/files/1/0000/0000/0001/t/23/assets/example.woff2)} .x{color:black;background:url(https://outside.example/pixel.jpg?secret)}';
  const frame = cleanEvent(
    {
      timestamp: 1,
      type: 2,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [{ type: 2, id: 2, tagName: 'link', attributes: { _cssText: text } }],
        },
      },
    },
    cdn,
  );
  const second = cleanEvent(frame, cdn);
  for (const f of [frame, second]) {
    const css = f.data.node.childNodes[0].attributes._cssText;
    assert.match(css, /@media/);
    assert.ok(css.includes('https://cdn.shopify.com/s/files/1/' + cdn + '/files/test.webp'));
    assert.match(css, /example\.woff2/);
    assert.doesNotMatch(css, /outside|import|secret|\?v=/);
  }
});

test('Responsive article marker keeps only presence on public articles', () => {
  const frame = cleanEvent(
    {
      timestamp: 1,
      type: 2,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [
            {
              type: 2,
              id: 2,
              tagName: 'article',
              attributes: {
                'data-article-studio': 'secret',
                'data-studio-ignore': 'private',
                'data-user': 'private',
              },
            },
          ],
        },
      },
    },
    '',
  );
  assert.deepEqual(frame.data.node.childNodes[0].attributes, { 'data-article-studio': '' });
});

test('Entry hours keep carryovers in totals, drill to unique visitors and separate reloads', () => {
  const { analyze } = require('../components/console/visit-analysis.ts');
  const midnight = Date.parse('2026-05-02T00:00:00+08:00');
  const page = (at, path, events = []) => ({ at, path, seconds: 1, events, waClicks: 3 });
  const visit = (sid, pages) => ({ sid, source: 'Test', pages });
  const a = visit('a', [page(midnight - 1, '/'), page(midnight, '/b')]);
  const b = visit('b', [page(midnight, '/', ['WhatsApp']), page(midnight + 100, '/', ['WhatsApp'])]);
  const c = visit('c', [page(midnight + 300, '/')]);
  const report = analyze([a, b, c], '2026-05-02');
  assert.equal(report.count('carry'), 1);
  assert.equal(report.hours[23].total, 0);
  assert.equal(report.hours[0].total, 2);
  assert.equal(report.hours[0].clicks, 6);
  assert.equal(report.count('waHour:0'), 1);
  assert.equal(report.count('contact:source:Test'), 1);
  assert.equal(report.count('repeat') + report.count('cross'), 2);
  assert.equal(report.sources[0].n, 3);
  assert.equal(analyze([a]).hours[23].total, 1);
});

test('Form starts and mail remain distinct from submissions and deduplicate per session', () => {
  const a = {
    sid: 'a',
    source: 'Test',
    pages: [
      { path: '/', events: ['开始填表', '点击邮箱'] },
      { path: '/products/sample', events: ['复制邮箱'] },
    ],
  };
  const { all, rows } = conversionGroups([a], '产品页', new Map());
  assert.equal(all.contact.size, 1);
  assert.equal(all.start.size, 1);
  assert.equal(all.email.size, 1);
  assert.equal(all.form.size, 0);
  assert.equal(rows[0].start.size, 0);
  assert.equal(rows[0].email.size, 1);
  assert.equal(all.measured.size, 0);
});
