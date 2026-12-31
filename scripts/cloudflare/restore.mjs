import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('base64url');
export async function recover(db,owner,secret,revision){
 const row=revision?db.prepare('SELECT content FROM studio_manifest WHERE revision=?').get(revision):db.prepare('SELECT content FROM studio_manifest ORDER BY created DESC LIMIT 1').get();
 if(!owner||!row)throw Error('Missing owner or manifest');
 const m=JSON.parse(row.content);
 if(hash(m.parts)!==m.revision||revision&&revision!==m.revision)throw Error('Invalid revision');
 const key=await crypto.subtle.importKey('raw',Buffer.from(secret,'base64url'),'AES-GCM',false,['decrypt']);
 const data={search_days:[],search_runs:[],search_windows:[]};
 for(const p of m.parts){
 const chunks=db.prepare('SELECT body,digest FROM studio_archive WHERE version=? ORDER BY part').all(p.version);
 const sealed=chunks.map(c=>c.body).join('');
 if(!Object.hasOwn(data,p.table)||hash(sealed)!==chunks[0]?.digest)throw Error('Invalid archive');
 const [v,iv,body]=sealed.split('.');
 if(v!=='v1')throw Error('Unknown format');
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64url'),additionalData:Buffer.from(JSON.stringify([owner,'backup:'+p.version]))},key,Buffer.from(body,'base64url'));
 const rows=JSON.parse(gunzipSync(Buffer.from(JSON.parse(Buffer.from(clear).toString()),'base64url')).toString());
 if(rows.length!==p.count||rows.some(r=>r.owner!==owner))throw Error('Invalid rows');
 data[p.table].push(...rows);
 }
 for(const t of Object.keys(data))if(data[t].length!==m.counts[t])throw Error('Count mismatch');
 return data;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const db=new DatabaseSync(process.argv[2],{readOnly:true});
 const out=await recover(db,process.env.STUDIO_OWNER_ID,process.env.SITE_VAULT_KEY,process.argv[4]);
 writeFileSync(process.argv[3],JSON.stringify(out),{mode:0o600,flag:'wx'});
 db.close();
}
