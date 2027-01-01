const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync(require.resolve('../examples/studio-behavior-v1.js'), 'utf8');
function simulate(sid, allowed = true) {
  const timers = [],
    events = {},
    uploads = [];
  let t = 0,
    reads = 0;
  const listen = (key, cb, opts) => (events[key] = (e) => !opts.signal.aborted && cb(e));
  const scope = {
    document: {
      documentElement: { scrollHeight: 2000 },
      addEventListener: listen,
      querySelectorAll() {
        reads++;
        return [];
      },
    },
    innerWidth: 460,
    innerHeight: 600,
    scrollY: 0,
    location: { pathname: '/pages/example' },
    AbortController,
    TextEncoder,
    performance: { now: () => t },
    addEventListener: listen,
    requestIdleCallback: (f) => f(),
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    setInterval: () => 1,
    clearTimeout() {},
    clearInterval() {},
    fetch: async (url, init) => {
      uploads.push(JSON.parse(init.body));
      assert.equal(init.credentials, 'omit');
    },
  };
  scope.window = scope;
  vm.runInNewContext(code, scope);
  scope.studioBehaviorV1({
    allowed: () => allowed,
    sid,
    path: scope.location.pathname,
    shop: '10000000000',
    pid: 'page-000001',
    install: 'demo-install',
    endpoint: 'https://studio.example.org/api/behavior',
  });
  return {
    events,
    uploads,
    scope,
    reads,
    fire(ms) {
      t = ms;
      timers.find((x) => x.ms === ms)?.fn();
    },
    deny() {
      allowed = false;
      events.visitorConsentCollected?.();
    },
  };
}
test('No consent, no recording or interactions. Stop and discard on withdrawal.', () => {
  const sample = Array.from({ length: 20 }, (_, i) => 'sample-session-' + i).find(
    (s) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0) % 5 === 0,
  );
  const disabled = simulate(sample, false);
  assert.equal(disabled.reads, 0);
  assert.deepEqual(disabled.events, {});
  const s = simulate(sample);
  assert.equal(s.reads, 2); // media and headings first, then supporting text
  const e = {
    isTrusted: true,
    target: { closest: () => false },
    pageX: 230,
    pageY: 200,
    clientX: 230,
    clientY: 200,
  };
  s.events.click({ ...e, target: { closest: () => true } });
  s.events.click(e);
  s.scope.scrollY = 1000;
  s.fire(5500);
  assert.equal(s.uploads.length, 1);
  assert.deepEqual(s.uploads[0].clicks, [[500, 100]]);
  assert.equal(s.uploads[0].depth, 800);
  assert.ok(s.uploads[0].events.some((e) => e[1] === 2));
  s.deny();
  s.events.click(e);
  s.events.pagehide();
  assert.equal(s.uploads.length, 1);
});
test('Unsampled sessions have no layout reads, motion listeners or replay payload', () => {
  const s = simulate('session-unsampled-002');
  assert.equal(s.reads, 0);
  assert.equal(s.events.pointermove, undefined);
  s.fire(5500);
  assert.deepEqual(s.uploads[0].layout, []);
  assert.deepEqual(s.uploads[0].events, []);
});

test('V2 defers loading to sampled, eligible sessions and honors withdrawal',()=>{
  const js = require('esbuild').buildSync({
    entryPoints:[require.resolve('../examples/studio-behavior-v2.js')],bundle:true,format:'iife',write:false
  }).outputFiles[0].text;
  const sample=Array.from({ length:20 },(_,i)=>'sample-session-'+i).find(
    s=>[...s].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,0)%5===0
  );
  for (const [sid,enabled,connection,load,device={}] of [[sample,false,{},0],['session-unsampled-002',true,{},0],[sample,true,{saveData:true},0],[sample,true,{effectiveType:'2g'},0],[sample,true,{},1],[sample,true,{},0,{maxTouchPoints:5,hardwareConcurrency:4}],[sample,true,{},0,{maxTouchPoints:2,deviceMemory:4}],[sample,true,{},1,{maxTouchPoints:5,deviceMemory:8,hardwareConcurrency:8}]]){
    const scripts=[],uploads=[],events={};
    let permitted=enabled;
    const listen=(k,fn)=>events[k]=fn;
    const scope={ document:{documentElement:{scrollHeight:2000},head:{appendChild(el){scripts.push(el)}},createElement:()=>({}),addEventListener:listen},
      location:{pathname:'/pages/sample'},navigator:{connection,...device},innerWidth:700,innerHeight:600,scrollY:0,
      performance:{now:()=>1000},CompressionStream,AbortController,TextEncoder,addEventListener:listen,
      setInterval:()=>1,setTimeout:()=>1,clearInterval(){},clearTimeout(){},requestIdleCallback:fn=>fn(),
      fetch:async(url,init)=>uploads.push(JSON.parse(init.body))};
    scope.window=scope;
    vm.runInNewContext(js,scope);
    scope.studioBehaviorV2({sid,allowed:()=>permitted,endpoint:'https://studio.example.org/api/behavior',
      recorder:'/sample.js',path:scope.location.pathname,pid:'page-000001',install:'test-install',shop:'10000000000'});
    assert.equal(scripts.length,load);
    if(!permitted){assert.deepEqual(events,{});continue}
    if(load)assert.equal(scripts[0].fetchPriority,'low');
    if(device.maxTouchPoints && !load){
      events.pagehide();
      assert.equal(uploads[0].capture,'device');assert.ok(uploads[0].depth>0);assert.equal(uploads[0].rr,undefined);
      uploads.length=0;
    }
    permitted=false;events.visitorConsentCollected();events.pagehide();
    assert.deepEqual(uploads,[]);
  }
});

test('Recognize localized quotation controls without treating unrelated paths as RFQs', () => {
  const js = require('esbuild').buildSync({entryPoints:[require.resolve('../examples/behavior-target.js')],
    bundle:true,format:'iife',globalName:'tracking',write:false}).outputFiles[0].text;
  const scope={URL,location:new URL('https://shop.example.org/blogs/sample')};
  vm.runInNewContext(js,scope);
  const kind=(href,textContent='')=>scope.tracking.describe({
    tagName:'A',textContent,getAttribute:k=>k==='href'?href:null,getAttributeNames:()=>[],
    matches:s=>s.startsWith('a,button'),querySelector:()=>null
  })[2];
  for(const url of ['/pages/request-for-quote','/es/pages/request-for-quote/?x=1#start',
    'https://shop.example.org/zh-Hant/pages/request-for-quote','#rfq','/fr/pages/inquiry'])
    assert.equal(kind(url),2);
  assert.equal(kind('', ' Request   for Quote '),2);
  assert.equal(kind('https://wa.me/123','Request for Quote'),1);
  for(const url of ['/pages/request-for-quote-guide','/blogs/quotes','https://other.example.org/pages/request-for-quote'])
    assert.equal(kind(url),0);
});
