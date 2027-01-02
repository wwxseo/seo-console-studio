require('./ai-fixture.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../examples/studio-visitors.liquid'), 'utf8')
  .split('<script>')[1].split('</script>')[0].replace('INSTALL_ID', 'example-install');

function run(touch, {skip=false, search="",referrer="",sessionStorage={},pathname="/products/sample",consent=true, match=true, sid='tab-0000001'}={}) {
  const sent = [];
  const at = Date.now();
  const page = {sid, pid:'page-000001', path:pathname, at, seconds:2, actions:[]};
  const session = {id:'session-12345', pages:[{path:match?page.path:'/',enteredAt:at}], firstTouch:touch};
  const env = {
    studioSkipVisits:skip, Shopify:{customerPrivacy:{analyticsProcessingAllowed:()=>consent}},
    VisitCore:{snapshot:()=>page}, localStorage:{getItem:()=>JSON.stringify(session)},
    URL,URLSearchParams,sessionStorage,location:{pathname:page.path,search,origin:'https://example.org'}, navigator:{}, document:{referrer,readyState:'interactive'},
    addEventListener(){}, fetch: async (_,init)=>sent.push(JSON.parse(init.body)),
  };
  env.window=env;
  vm.runInNewContext(code,env);
  env.studioVisitUpdate?.();
  env.studioVisitUpdate?.();
  assert.ok(sent.length<=1);
  return sent[0];
}
test('Before load: use matching shared session, deduplicate and respect exclusions',()=>{
  assert.equal(run({}).sid,run({},{sid:'tab-0000002'}).sid);
  assert.equal(run({},{match:false}).sid,'tab-0000001');
  assert.equal(run({},{skip:true}),undefined);
  assert.equal(run({},{consent:false}),undefined);
});
const {classify}=require('../lib/seo/traffic.ts');
test('Classify original referral before normalized Google source without forwarding click IDs',()=>{
  for(const [referrer,source] of [['gemini.google.com','Gemini'],['chatgpt.com','ChatGPT'],
    ['www.perplexity.ai','Perplexity'],['claude.ai','Claude'],['www.google.co.uk','Google 搜索'],
    ['mail.google.com','Gmail'],['chatgpt.com.example.org','外链推荐']]){
    assert.equal(classify(run({source:'google',referrer})).source,source);
  }
  const ad=run({clickIds:{gclid:'private-click-id'}});
  assert.equal(classify(ad).source,'Google Ads');
  assert.ok(!JSON.stringify(ad).includes('private-click-id'));
  assert.equal(classify(run({utmSource:'facebook',referrer:'google.com',clickIds:{gclid:'id'}})).source,'Facebook');
});

test('Locale redirect keeps only short-lived signal names and respects consent',()=>{
 const cache=new Map()
 const sessionStorage={setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k),removeItem:k=>cache.delete(k)}
 const search='?ttclid=SECRET&utm_campaign=SECRET'
 run({source:'direct'},{search,sessionStorage,consent:false})
 assert.equal(cache.size,0)
 run({source:'direct'},{search,sessionStorage,skip:true})
 assert.equal(cache.size,0)
 const r=run({source:'direct'},{search,sessionStorage})
 assert.equal(classify(r).source,'TikTok')
 assert.ok(!JSON.stringify([r,...cache.values()]).includes('SECRET'))
 const redirected=run({source:'direct'},{pathname:'/fr/products/sample',referrer:'https://example.org/products/sample',sessionStorage})
 assert.equal(classify(redirected).source,'TikTok')
 assert.equal(redirected.restored,true)
 assert.equal(classify(run({source:'direct'},{sessionStorage})).source,'直接访问')
})
