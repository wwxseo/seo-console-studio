const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server')
require.extensions['.tsx']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)
const { Overview, flowModel } = require('../components/console/cloud-beams.tsx');
const t = zh => zh;
const at = Date.parse('2026-04-07T16:20:00Z');
const data = () => ({
  heartbeat: at,
  operations: [],
  gmail: true,
  current: {
    total: 10, complete: 0, state: 'pending', day: '2026-04-08',
    covered: {gsc:1, bing:1},
    progress: {},
    bySource: {gsc:{total:5}, bing:{total:5}, yandex:{total:0}, ga4:{total:0}},
  },
});

test('idle routes have no pulses, no invented deliveries or unbound GA4, and compact icons', () => {
  const d = data();
  const model = flowModel(d, true, t);
  assert.deepEqual(model.inputs.map(x => x.label), ['待采集', '待采集', '未连接']);
  assert.equal(model.worker.label, '正常');
  assert.equal(model.studio.tone, 'quiet');
  assert.equal(model.outputs[1].label, '已配置');
  const markup = renderToStaticMarkup(React.createElement(Overview, { d, t, live:true }));
  assert.doesNotMatch(markup, /cvPulse|已发送|undefined|NaN/);
  assert.match(markup, /width="18"/);
  assert.match(markup, /width="24"/);
  assert.equal(flowModel(d, false, t).worker.label, '心跳超时');
});

test('only current source and running collector animate, mixed outcomes stay separated', () => {
  const d = data(), c = d.current;
  c.covered.ga4 = 1;
  c.bySource.ga4.total = 3;
  Object.assign(c, { total:13, complete:5, state:'running', activeSource:'bing', progress:{gsc:5} });
  const m = flowModel(d, true, t);
  assert.deepEqual(m.inputs.map(x => x.tone), ['ok', 'busy', 'quiet', 'quiet']);
  assert.equal(m.studio.tone, 'busy');
  Object.assign(c, { complete:11, state:'needs_attention', failed:2, warnings:1 });
  c.bySource.bing.failed = 2;
  c.bySource.ga4.warnings = 1;
  c.progress.ga4 = 3;
  const result = flowModel(d, true, t);
  assert.deepEqual(result.inputs.map(x => x.tone), ['ok','bad','quiet','warn']);
  assert.equal(result.studio.tone, 'bad');
  assert.equal(result.worker.tone, 'ok');
});

test('queued, verifying, failed, stale and verified backups have distinct labels', () => {
  const d = data(), backup = (live=true) => flowModel(d, live, t).outputs[0];
  d.backup = {consistent:true,counts:{search_days:12}};
  assert.equal(backup().target, 'backup');
  assert.equal(backup().label, '已校验');
  d.backup.consistent = false;
  assert.equal(backup().label, '待同步');
  d.operations.push({kind:'backup', ok:false});
  assert.equal(backup().tone,'bad');
  d.pending = 'backup';
  assert.equal(backup().label, '排队中');
  d.staging = {checked:2, total:3};
  assert.equal(backup().tone, 'busy');
  assert.equal(backup(false).tone, 'warn');
});

test('Gmail follows actual notices, respects UTC+8 and expires pending status', () => {
  const d = data(), mail = () => flowModel(d, true, t).outputs[1];
  d.alert = {at:at-3600000, status:'sent'};
  assert.equal(mail().tone,'quiet');
  d.alert = {at, status:'failed'};
  assert.equal(mail().tone,'bad');
  d.capacity = {notice:{at:at+1,status:'sent'}};
  assert.equal(mail().label,'已发送');
  assert.equal(mail().target,'db');
  d.sendingAt = Date.now();
  assert.equal(mail().label,'发送中');
  d.sendingAt -= 180000;
  assert.equal(mail().label,'待确认');
  d.gmail = false;
  assert.equal(mail().label,'未配置');
});
