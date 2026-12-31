const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server')
require.extensions['.tsx']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)
const {Overview,Storage,Versions,Jobs}=require('../components/console/cloud-visual.tsx')
test('Cloud overview, sparse UTC+8 calendar, snapshot and declining history render',()=>{
 const at=Date.now(),t=z=>z,render=(c,d)=>renderToStaticMarkup(React.createElement(c,{t,d,date:String,records:d.operations,selected:'',live:true}))
 const d={current:{complete:1,total:1},operations:[],samples:[]}
 for(const component of [Overview,Storage,Versions,Jobs])assert.doesNotMatch(render(component,d),/NaN|Infinity|undefined/)
 d.operations=[{kind:'daily',ok:false,at,ms:900}]
 const h=render(Jobs,d)
 assert.match(h,/失败 1/);assert.equal((h.match(/aria-pressed/g)||[]).length,30)
 d.database={counts:[8,2,1],bytes:2048000}
 d.samples=[{day:'2026-09-02',read:4,written:0,total:11,bytes:2048000},{day:'2026-09-01',total:16,read:2,written:1,bytes:1024000}]
 assert.match(render(Storage,d),/-5/)
 d.staging={checked:2,total:9}
 d.versions=[{at,revision:'sample_version',counts:{search_days:8,search_runs:2,search_windows:1}}]
 assert.match(render(Versions,d),/2 \/ 9/);assert.match(render(Versions,d),/11 条/)
})
