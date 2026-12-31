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

const { calendarBounds, selectedRange, rangeChange, resetSearch, customPair, canCompare } = require('../components/console/gsc-ranges.ts');
const { href, previous } = require('../components/console/data.ts');
const { pairQueries } = require('../components/console/gsc-view.ts');
const { weekBefore } = require('../components/console/gsc-period.ts');
const mockSite = 'https://example.org/';
const sample = readView('?site=' + encodeURIComponent(mockSite));

test('quick switches retain compatible filters, clear stale event ranges and reset the report', () => {
  const filters = [{dimension:'device',operator:'equals',expression:'MOBILE'}];
  const w = { ...sample, filters, type:'image', compare:'custom', update:'2025-01-01', finalOnly:'1',
    ...customPair('2025-01-01','2025-01-14','2024-11-01','2024-11-14') };
  const live = { ...w, ...rangeChange('24h', w.compare) };
  assert.equal(selectedRange(live), '24h');
  assert.equal(live.compare, 'previous');
  assert.equal(live.type, 'image');
  assert.deepEqual(live.filters, filters);
  assert.ok(!live.update && !live.finalOnly && !live.start && !live.prevStart);
  const route = v => readView(href(v).split('?')[1]);
  const week = { ...live, compare:'week' };
  assert.equal(route(week).compare, 'week');
  for (const d of [7,14,28,90,180,365,480]) {
    const days = route({ ...week, ...rangeChange(d, week.compare) });
    assert.equal(selectedRange(days), d);
    assert.equal(days.compare, d > 242 ? 'off' : 'previous');
    assert.equal(days.live, undefined);
  }
  assert.equal(readView('?live=today&compare=week').compare, 'previous');
  assert.equal(readView('?compare=week').compare, 'previous');
  assert.equal(readView('?live=24h&compare=off').compare, 'off');
  assert.deepEqual(route({ ...week, ...resetSearch() }), sample);
});

test('previous week keeps exactly 24 absolute, non-overlapping slots across clock changes', () => {
  for (const time of ['2025-11-02T04:00:00-08:00','2025-03-09T08:00:00-07:00']) {
    const {now} = hourWindow('24h', result(time), Date.parse(time));
    const prior = weekBefore(now);
    assert.equal(prior.length,24);
    assert.ok(prior.every((stamp,i)=>now[i]-stamp === 168*HOUR));
    assert.equal(new Set([...prior,...now]).size,48);
  }
});

test('week comparison paginates separate windows, preserves filters, skips missing hours', async t => {
  const current = hourWindow('24h', data, end);
  const old = weekBefore(current.now);
  assert.deepEqual(calendarBounds({ ...sample, live:'24h', gsc:{hours:current} }, '2024-01-01'),
    { start:ptDate(current.now[0]), end:ptDate(current.now[23]) });
  const filters = [{dimension:'country', operator:'equals', expression:'USA'}];
  const w = {...sample, live:'24h', compare:'week', filters, type:'image',
    gsc:{ state:'all', end:ptDate(end), hours:current }};
  const api = require('../components/console/data.ts');
  const calls = [];
  t.mock.method(api, 'loadData', async (name, q) => {
    assert.equal(name, 'query_gsc');
    assert.equal(q.search_type, 'image');
    assert.deepEqual(q.dimension_filter_groups,[{filters}]);
    calls.push(q);
    const isOld = q.end_date === ptDate(old.at(-1));
    const bucket = isOld ? old : current.now;
    const slots = q.start_row ? [bucket[23]] : [bucket[0],bucket[0]-HOUR];
    return { rows:slots.map(ts=>({hour:new Date(ts).toISOString(),page:'/demo',clicks:isOld?3:7,
      impressions:100,position:6})), has_more:!q.start_row };
  });
  const pair = await pairQueries(w,['date']);
  const out = seriesData(w,pair.a,pair.b);
  assert.equal(calls.length,4);
  assert.ok(calls.every(q => Date.parse(q.end_date) - Date.parse(q.start_date) <= 2*86400000));
  assert.equal(out.rows.length,24);
  assert.equal(out.rows[0].prev_date, pair.b.rows[0].date);
  assert.equal(out.rows[1].clicks,null);
  assert.equal(out.totals.clicks,14);
  assert.equal(pair.b.rows[0].clicks,3);
  const grouped = await pairQueries(w,['page']);
  assert.equal(grouped.a.rows[0].clicks,14);
  assert.equal(grouped.b.rows[0].clicks,6);
  const stale = await pairQueries({...w, gsc:{...w.gsc,end:ptDate(end+4*24*HOUR)}},['date']);
  assert.equal(stale.b,null);
  assert.ok(stale.a.rows.length);
});

test('calendar comparisons survive leap years, explicit custom periods and long intervals', () => {
  const w = {...sample, gsc:{end:'2024-03-01',state:'all'}, ...rangeChange(7,'year')};
  assert.deepEqual(previous(w,'2024-03-01'),{start_date:'2023-02-23',end_date:'2023-03-01'});
  assert.equal(previous(w,'2024-02-29').end_date,'2023-02-28');
  assert.equal(rangeChange(180,'year').compare,'previous');
  const v = {...w, ...customPair('2024-01-01','2024-10-01','2023-12-15','2023-12-31')};
  assert.ok(canCompare(v));
  assert.deepEqual(previous(v),{start_date:'2023-12-15',end_date:'2023-12-31'});
  assert.equal(rangeChange('today','week').compare,'previous');
  assert.equal(rangeChange(28,'off').compare,'off');
});
