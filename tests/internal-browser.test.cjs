const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const script = fs.readFileSync('examples/studio-internal.liquid','utf8').split('<script>')[1].split('</script>')[0];
function visit(flags, expiry=0, hash='') {
  let now = 1000;
  const w = { location:{hash}, Date:{now:()=>now}, localStorage:{getItem:()=>flags},
    sessionStorage:{getItem:()=>expiry}, addEventListener(){},document:{addEventListener(){}},
    setTimeout(fn){thisCallback=fn} };
  let thisCallback;
  w.top=w.window=w;
  vm.runInNewContext(script,w);
  return {state:()=>[!!w.studioSkipVisits, !!w['ga-disable-G-XXXXXXXXXX']],expire(){now+=900001;thisCallback()}};
}
test('browser preferences are independent and IP-free',()=>{
  for(const flags of ['','g','v','vg']) assert.deepEqual(visit(flags).state(),[flags.includes('v'),flags.includes('g')]);
  assert.deepEqual(visit('',0,'#studio-browser').state(),[true,true]);
  assert.deepEqual(visit('vg',999).state(),[true,true]);
  const tab=visit('vg',901000);
  assert.deepEqual(tab.state(),[false,false]);
  tab.expire();
  assert.deepEqual(tab.state(),[true,true]);
});
