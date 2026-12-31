const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, f);
const { hourWindow, hourQuery, ptDate, calendarRows, hourRows, previousHours, HOUR } =
  require('../components/console/gsc-period.ts');
const { aggregate, rawArgs, readView } = require('../components/console/data.ts');
const { seriesData } = require('../components/console/gsc-view.ts');
const { check } = require('../lib/seo/provider.ts');
const result = hour => ({ rows: [{ hour }], metadata: { firstIncompleteHour: hour } });
const latest = '2025-01-02T00:00:00-08:00';
const end = Date.parse(latest);
const data = result(latest);
process.env.TZ = 'Asia/Shanghai';

test('rolling 24 hours end at latest available hour and have no overlap with the previous 24', () => {
  const w = hourWindow('24h', data, end + 4 * HOUR);
  assert.equal(w.now.length, 24);
  assert.equal(w.now.at(-1), end);
  assert.equal(w.before.at(-1) + HOUR, w.now[0]);
  assert.equal(w.before.length, 24);
  assert.equal(w.incomplete, end);
  assert.deepEqual(hourWindow('24h', { rows: [] }).now, []);
  assert.deepEqual(hourWindow('24h', data, end - 1).now, []);
  assert.equal(hourQuery(w, 'date', false).start_date, '2025-01-01');
  assert.equal(hourQuery(w, 'page', true).start_date, '2024-12-31');
  assert.deepEqual(hourQuery(w, 'date', true).dimensions, ['hour']);
  assert.deepEqual(hourQuery(w, 'device', true).dimensions, ['hour', 'device']);
});
test('local midnight, Pacific request dates and same-hours comparison', () => {
  const w = hourWindow('today', data, end + HOUR);
  assert.equal(w.now.length, 17);
  assert.equal(w.before.length, 17);
  assert.equal(ptDate(w.now[0]), '2025-01-01');
  assert.equal(hourQuery(w, 'date', true).end_date, '2025-01-02');
  assert.equal(hourWindow('yesterday', data, end).now.length, 24);
  const waiting = hourWindow('today', data, end + 8 * HOUR);
  assert.deepEqual(waiting.now, []);
  assert.deepEqual(waiting.before, []);
  assert.equal(waiting.latest, end);
});
test('calendar uses local 23 and 25 hour days, repeated hours stay distinct', () => {
  const original = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    for (const [date, length] of [['2025-03-10T05:00:00-07:00',23],['2025-11-03T05:00:00-08:00',25]]) {
      const w = hourWindow('yesterday', result(date), Date.parse(date));
      assert.equal(w.now.length, length);
      assert.equal(w.before.length, 24);
      assert.equal(new Set(w.now).size, length);
      const rows = hourRows([], w.now, 'date', null, aggregate);
      const old = hourRows([], w.before, 'date', null, aggregate);
      const matches = previousHours(rows, old, false);
      assert.equal(matches.filter(Boolean).length, Math.min(length,24));
      if (length === 25) assert.equal(matches[2], undefined);
    }
  } finally { process.env.TZ = original; }
});
test('missing dates, legitimate zeroes and preliminary days are distinct', () => {
  const rows = [{ date:'2025-01-01', clicks:0, impressions:12 }, { date:'2025-01-03', clicks:3, impressions:4 }];
  const daily = calendarRows(rows, '2025-01-01','2025-01-04','2025-01-03');
  assert.deepEqual(daily.map(r=>r.clicks), [0,null,3,null]);
  assert.equal(daily[1].impressions, null);
  assert.ok(daily[2].partial);
  const a = { rows:[], start_date:'2025-01-01', end_date:'2025-01-03' };
  const report = seriesData({}, a, { ...a, rows });
  assert.equal(report.totals.clicks,null);
  assert.equal(report.totals.prev_clicks,3);
  assert.equal(report.totals.click_change_pct,null);
  assert.ok(report.empty);
  assert.equal(seriesData({}, {...a,rows}, null).totals.clicks,3);
});
test('hourly filters drop out-of-window rows and compute weighted CTR and position', () => {
  const rows = [0,1,2].map(i=>({hour:new Date(end - i*HOUR).toISOString(), clicks:i*2,
    impressions:10+i*10, position:4+i*3, country:'USA'}));
  const slots = [end-3*HOUR, end-HOUR, end];
  const hourly = hourRows(rows, slots,'date',end,aggregate);
  assert.deepEqual(hourly.map(r=>r.clicks), [null,2,0]);
  assert.deepEqual(hourly.map(r=>r.partial), [false,false,true]);
  const [group] = hourRows(rows, slots,'country',end,aggregate);
  assert.equal(group.clicks,2);
  assert.equal(group.ctr,200/30);
  assert.equal(group.position,6);
});
test('schema accepts hourly calls only with the matching dimension and state', () => {
  const w = hourWindow('24h', data, end);
  const args = {site_url:'https://example.org/', ...hourQuery(w, 'country',true)};
  check('query_gsc',args);
  assert.throws(()=>check('query_gsc',{ ...args, dimensions:['date'] }));
  assert.throws(()=>check('query_gsc',{ ...args, data_state:'all' }));
  const view = readView('?site=https%3A%2F%2Fexample.org%2F&live=today');
  assert.equal(view.live,'today');
  assert.equal(rawArgs(view,['date']).data_state, undefined);
  const daily = rawArgs({...view,days:28,gsc:{end:'2025-01-02',state:'all'}},['date']);
  assert.equal(daily.start_date,'2024-12-06');
  assert.equal(daily.data_state,'all');
});
