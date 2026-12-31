const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../examples/studio-visitors.liquid'), 'utf8')
  .split('<script>')[1].split('</script>')[0].replace('INSTALL_ID', 'example-install');

function run(touch, {skip=false, consent=true, match=true, sid='tab-0000001'}={}) {
  const sent = [];
  const at = Date.now();
  const page = {sid, pid:'page-000001', path:'/products/sample', at, seconds:2, actions:[]};
  const session = {id:'session-12345', pages:[{path:match?page.path:'/',enteredAt:at}], firstTouch:touch};
  const env = {
    studioSkipVisits:skip, Shopify:{customerPrivacy:{analyticsProcessingAllowed:()=>consent}},
    VisitCore:{snapshot:()=>page}, localStorage:{getItem:()=>JSON.stringify(session)},
    location:{pathname:page.path}, navigator:{}, document:{readyState:'interactive'},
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
