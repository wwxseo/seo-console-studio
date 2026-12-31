import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
const [, ,file,out]=process.argv;
const scope='https://www.googleapis.com/auth/analytics.readonly';
async function main(){
 if(!file||!out||(out==='--stdout'&&process.stdout.isTTY))throw Error();
 const x=JSON.parse(await readFile(file,'utf8')), {client_id,client_secret}=x.installed??x;
 if(!client_id?.endsWith('.apps.googleusercontent.com')||!client_secret)throw Error();
 const state=randomBytes(32).toString('base64url'),code_verifier=randomBytes(48).toString('base64url');
 let redirect_uri,busy=false;
 const server=createServer(async(req,res)=>{
 res.setHeader('Content-Type','text/plain;charset=utf-8');
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');
 const url=new URL(req.url,redirect_uri),code=url.searchParams.get('code');
 if(busy||url.origin!==redirect_uri||url.pathname!=='/'||url.searchParams.get('state')!==state){res.writeHead(400);res.end('Invalid callback');return}
 busy=true;
 try{
 if(!code)throw Error();
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),body:new URLSearchParams({client_id,client_secret,code,redirect_uri,code_verifier,grant_type:'authorization_code'})});
 const t=await r.json();
 if(!r.ok||!t.refresh_token||t.scope!==scope)throw Error();
 const grant=JSON.stringify({client_id,client_secret,refresh_token:t.refresh_token,scope});
 if(out==='--stdout')process.stdout.write(grant);else await writeFile(out,grant,{mode:0o600,flag:'wx'});
 res.end('GA4 只读授权已取得。请返回工作台完成配置。');
 }catch{process.exitCode=1;console.error('授权未完成，请检查账号、只读权限和输出路径。');res.end('授权未完成，请重新操作。')}
 finally{server.close();clearTimeout(timer)}
 });
 const timer=setTimeout(()=>{server.close();process.exitCode=1},1200000);
 server.listen(0,'127.0.0.1',()=>{
 redirect_uri='http://127.0.0.1:'+server.address().port;
 const link='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id,redirect_uri,scope,state,response_type:'code',code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url'),access_type:'offline',prompt:'consent',include_granted_scopes:'false',...(process.env.GA4_LOGIN_HINT?{login_hint:process.env.GA4_LOGIN_HINT}:{})});
 if(process.platform==='darwin')execFile('open',[link],err=>{if(err)console.error('浏览器启动失败');else console.error('Google 授权页已打开')});else console.error(link);
 });
}
main().catch(()=>{console.error('请指定桌面客户端 JSON 和新的授权文件路径');process.exitCode=1})
