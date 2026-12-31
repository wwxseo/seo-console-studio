'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { createHash, randomUUID } = require('node:crypto');
const catalog = require('../lib/seo/schema.json');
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
const owner={'oai-authenticated-user-email':'owner@example.test'};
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
        all(){return this.bind().all()}, first(){return this.bind().first()}, run(){return this.bind().run()}, bind(...values) {
          return {
            async all() {
              return { meta:{size_after:1024}, results: stmt.all(...values) };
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
    SITE_OWNER_EMAIL: owner['oai-authenticated-user-email'],
    SITE_BOOTSTRAP: '{}',
    SITE_VAULT_KEY: randomSecret(),
    sql,
  };
}
const {cloudJob,cloudTools,cloudView}=require('../lib/seo/cloud-ops.ts');
const {cron}=require('../lib/seo/cron.ts');
const {put}=require('../lib/seo/store.ts');
test('signed task, recovery, incremental update, failed write, corruption and isolation',async(t)=>{
 const env=environment();
 env.STUDIO_ORIGIN='https://example.test';
 env.STUDIO_CRON_SECRET=randomSecret();
 env.sql.exec(fs.readFileSync(path.resolve(__dirname,'../scripts/cloudflare/schema.sql'),'utf8'));
 const {execute,mirror,call}=await import('../scripts/cloudflare/worker.mjs');
 const {recover}=await import('../scripts/cloudflare/restore.mjs');
 await put(env,'owner','@sites:registry:v1',{entries:[]},0);
 const insert=env.sql.prepare("INSERT INTO search_days(owner,site,dataset,channel,day,source,extra,collected) VALUES (?, 'example.test','page','web','2026-12-10','test','{}',1)");
 insert.run('owner');insert.run('other');
 t.mock.method(global,'fetch',async(url,opts)=>{
 assert.equal((await cron(new Request(url,{...opts,body:opts.body+' '}),env)).status,403);
 return cron(new Request(url,opts),env);
 });
 const result=await execute({cron:'tick'},env);
 assert.equal(result.checked,1);
 assert.equal(result.database.versions[0].revision,result.revision);
 const snapshot=await require('../lib/seo/store.ts').read(env,'owner','@cloud-ops:v1',{});
 assert.equal(snapshot.value.samples[0].total,1);
 assert.equal(snapshot.value.operations[0].changed,1);
 assert.equal(snapshot.value.versions.length,1);
 assert.equal((await recover(env.sql,'owner',env.SITE_VAULT_KEY)).search_days.length,1);
 await assert.rejects(recover(env.sql,'other',env.SITE_VAULT_KEY));
 const api=b=>call(env,'ops',b);
 const stats={rowsRead:0,rowsWritten:0};
 assert.equal((await mirror(api,env.DB,stats)).changed,0);
 assert.equal(stats.rowsWritten,0);
 env.sql.exec("UPDATE search_days SET collected=2 WHERE owner='owner'");
 await assert.rejects(mirror(b=>b.op==='block'?Promise.reject(Error()):api(b),env.DB,stats));
 assert.equal((await recover(env.sql,'owner',env.SITE_VAULT_KEY)).search_days[0].collected,1);
 assert.equal((await mirror(api,env.DB,stats)).changed,1);
 env.sql.exec("UPDATE studio_archive SET body='x'");
 await assert.rejects(recover(env.sql,'owner',env.SITE_VAULT_KEY));
 await mirror(api,env.DB,stats);
 assert.equal((await recover(env.sql,'owner',env.SITE_VAULT_KEY)).search_days[0].collected,2);
 await assert.rejects(cloudView(env,'owner::sub','retry'));
 assert.equal(cloudTools.filter(x=>x.annotations.readOnlyHint).length,3);
 await cloudView(env,'owner','retry');
 await assert.rejects(cloudView(env,'owner','backup'));
 assert.equal((await api({op:'poll'})).task,'retry');
 const log=[];
 await execute({cron:'tick'},env,async(a,b)=>{log.push(a);return a==='ops'?api(b):{day:'today',state:'completed',total:2,complete:2}});
 assert.deepEqual(log,['ops','status','ops']);
 assert.equal((await api({op:'poll'})).task,null);
});

test('Gmail failure report deduplicates within the same day and category',async t=>{
 const env=environment(),id='owner',k='@outgoing-mail';
 const sealed=await require('../lib/seo/accounts.ts').encrypt(env,id,k,{refresh_token:'test'});
 await put(env,id,k,{provider:'gmail',from:'sender@example.test',sealed},0);
 let sent=0;
 t.mock.method(global,'fetch',async url=>{
 if(url.includes('oauth2.'))return Response.json({access_token:'test',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send'});
 assert.match(url,/gmail.googleapis.com/); sent++;return Response.json({id:'test'});
 });
 for(let i=0;i<2;i++)await cloudJob(env,id,{op:'report',kind:'daily',reason:'collect',ok:false});
 assert.equal(sent,1);
});

test('billing is isolated, refuses incomplete plans and never follows redirects',async t=>{
 const {detectPlan,billing}=await import('../scripts/cloudflare/worker.mjs');
 const paid={rate_plan:{id:'workers_paid'},state:'Paid'}
 assert.equal(detectPlan([paid]),'paid')
 assert.equal(detectPlan([]),'free')
 assert.equal(detectPlan([{rate_plan:{id:'workers_unrecognized'},state:'active'}]),'unknown')
 assert.equal(detectPlan([{rate_plan:{id:'enterprise',is_contract:true}}]),'unknown')
 assert.equal(await billing({}),'missing')
 let code=403
 t.mock.method(global,'fetch',async (url,opts)=>{
 assert.equal(opts.redirect,'manual')
 assert.match(url,/\/accounts\/[a-f0-9]{32}\/subscriptions$/)
 return Response.json({success:true,result:[paid]},{status:code})
 })
 const env={CF_ACCOUNT_ID:'a'.repeat(32),CF_BILLING_TOKEN:'placeholder'}
 assert.equal(await billing(env),'denied')
 code=200
 assert.equal(await billing(env),'paid')
})
test('capacity uses calendar gaps, handles stale or shrinking series, and requires 3 observations',()=>{
 const {capacity}=require('../lib/seo/cloud-ops.ts')
 const now=Date.parse('2026-05-09T01:00:00Z')
 const s={billing:{plan:'free',at:now},database:{bytes:400000000},samples:[{day:'2026-05-09',bytes:400000000},{day:'2026-05-08',bytes:390000000}]}
 assert.equal(capacity(s,now).days,null)
 s.samples.push({day:'2026-05-04',bytes:350000000})
 assert.equal(capacity(s,now).days,10)
 assert.equal(capacity(s,now).level,70)
 s.samples[2].bytes=410000000
 assert.equal(capacity(s,now).days,null)
 s.billing.plan='paid'
 assert.equal(capacity(s,now).limit,10000000000)
 assert.equal(capacity(s,now+86400000).percent,null)
})
test('Gmail quota alerts notify only once per level and never for an unauthorized plan',async t=>{
 const env=environment(),id='owner',k='@outgoing-mail'
 const sealed=await require('../lib/seo/accounts.ts').encrypt(env,id,k,{refresh_token:'test'})
 await put(env,id,k,{provider:'gmail',from:'sender@example.test',sealed},0)
 let sent=0
 t.mock.method(global,'fetch',async url=>{
 if(url.includes('oauth2.'))return Response.json({access_token:'test',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.send'})
 assert.match(url,/gmail.googleapis.com/);sent++;return Response.json({id:'test'})
 })
 const report=(pct,billing='free')=>cloudJob(env,id,{op:'report',kind:'heartbeat',billing,database:{bytes:pct*5000000}})
 await report(99,'denied');await report(69);assert.equal(sent,0)
 for(const pct of [70,70,84,85,94,95,98,95])await report(pct)
 assert.equal(sent,3)
})

test('cloud status only reports pending sends for this owner and day; a failed backup ends staging',async () => {
  const env = environment(), id = 'owner';
  const day = require('../lib/seo/store.ts').dateAt();
  const key = '@cloud-alert:' + day + ':daily';
  await put(env,id,'@sites:registry:v1',{entries:[]},0);
  await put(env,id,'@outgoing-mail',{provider:'gmail',sealed:'test'},0);
  await put(env,'other',key,'pending',0);
  await put(env,id,'@cloud-alert:2020-04-01:daily','pending',0);
  assert.equal((await cloudView(env,id)).sendingAt,0);
  const stamp = await put(env,id,key,'pending',0);
  assert.equal((await cloudView(env,id)).sendingAt,stamp);
  await put(env,id,key,'sent',stamp);
  assert.equal((await cloudView(env,id)).sendingAt,0);
  env.SITE_OWNER_EMAIL = '';
  await cloudJob(env,id,{op:'report',kind:'heartbeat',pending:true,checked:1,total:3,database:{bytes:24}});
  assert.equal((await cloudView(env,id)).staging.checked,1);
  await cloudJob(env,id,{op:'report',kind:'backup',ok:false});
  assert.equal((await cloudView(env,id)).staging,null);
});
