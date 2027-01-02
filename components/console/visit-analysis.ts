type Page = {waClicks?:number; path:string; at:number; seconds:number; events:string[]};
type Evidence={source?:string;via?:string;host?:string;utm?:string;click?:string;inferred?:boolean;conflict?:boolean;restored?:boolean};
export function diagnosis(r:Evidence){
  if(r.conflict)return '标记冲突';
  if(!r.via)return '历史未记录';
  if(r.source==='直接访问')return '无引荐信息';
  if(!r.source||['未知来源','其他来源','其他付费'].includes(r.source))return '无法归类';
  if(r.inferred)return '推测来源';
  if(r.via==='来源域名'&&!r.host)return '历史未记录';
  return '来源明确';
}
export function confidence(r:Evidence){
  const d=diagnosis(r);
  return d==='来源明确'?'高':d==='推测来源'?'中':d==='标记冲突'?'低':'未知';
}
type Session = Evidence & {intent?:boolean; automatedClient?:boolean; sid:string; last:number; country?:string; city?:string; geoSources?:{country?:string}; device:string; ip?:string; pages:Page[]};
export const depthNames = ['1 页','2 页','3–5 页','6 页以上'];
export function depth(n:number){return n<=2?n-1:n<=5?2:3}
export function suspect(pages:Page[],automatedClient=false){
  if(automatedClient&&pages.length>=3&&pages.slice(0,3).every(p=>p.seconds<=1&&!p.events.length)&&pages[2].at-pages[0].at<=8000)
    return '自动化客户端特征，8 秒内连续打开 3 页且每页可见不超过 1 秒';
  for(let i=4;i<pages.length;i++){
    if(pages[i].at-pages[i-4].at>6000)continue;
    const burst=pages.slice(i-4,i+1);
    if(new Set(burst.map(p=>p.path)).size===5&&burst.every(p=>p.seconds<=1&&!p.events.length))return '6 秒内打开 5 个不同路径且每页可见不超过 1 秒';
  }
  for(let i=0;i<pages.length;i++){
    if(i>=7 && pages[i].at-pages[i-7].at<=12000) return '12 秒内记录至少 8 次浏览';
    if(i>=5 && pages[i].at-pages[i-5].at<=30000 &&
      pages.slice(i-5,i+1).every(p=>p.path===pages[i].path)) return '30 秒内连续打开同一路径至少 6 次';
  }
  return '';
}
// Caller passes one site and one Shanghai day. The index never leaves this process.
export type Probe = {path:string;country:string;device:string;count:number};
type ProbeVisit = Record<string,any>;
export function probeGroups(rows: ProbeVisit[]) {
  const buckets = new Map<string, ProbeVisit[]>();
  for (const r of rows) {
    if (r.source!=='直接访问'||r.quoted||r.pages?.length!==1||!r.country||!r.device||r.country==='未知'||r.device==='未知') continue;
    const p=r.pages[0];
    if (p.seconds!==0||p.events?.length!==0||p.waClicks||!p.path||/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i.test(p.path)) continue;
    if (!/^\/[\p{L}\p{N}_./-]{1,239}$/u.test(p.path)||p.path.includes('//')||p.path.includes('..')) continue;
    const key=JSON.stringify([r.country,r.device,p.path]);
    const bucket=buckets.get(key)??[];
    bucket.push(r);
    buckets.set(key,bucket);
  }
  const groups:Probe[]=[],matched=new Map<ProbeVisit,Probe>();
  for(const bucket of buckets.values()) {
    if(bucket.length<5)continue;
    const {country,device,pages}=bucket[0],group={path:pages[0].path,country,device,count:bucket.length};
    groups.push(group);
    for(const r of bucket)matched.set(r,group);
  }
  return {groups:groups.sort((a,b)=>b.count-a.count),matched};
}
export function markProbes<T extends ProbeVisit>(rows:T[]) {
  const {matched,groups}=probeGroups(rows);
  return {groups,rows:rows.map(r=>matched.has(r)?{...r,warning:'疑似探针/监控流量 · 同日同地区和设备有 '+matched.get(r)!.count+' 次单页零秒直接访问'}:r)};
}
export function analyze(rows:Session[],day?:string){
  const hours=Array.from({length:24},(_,hour)=>({hour,total:0,intent:0,contacts:0,wa:0,clicks:0,legacy:false,forms:0}));
  const groups=new Map<string,Set<string>>();
  function add(key:string,sid:string){
    if(!groups.has(key)) groups.set(key,new Set());
    groups.get(key)!.add(sid);
  }
  const sources=new Map<string,{key:string;label:string;n:number;views:number;contacts:number;events:number}>();
  const entries=new Map<string,{path:string;key:string;n:number;next:number;contacts:number}>();
  const edges=new Map<string,{from:string;to:string;key:string;n:number;contacts:number}>();
  const actions=new Map<string,{path:string;event:string;key:string;n:number}>();
  const previous=new Map<string,Session>();
  let eligible=0, transitions=0;
  for(const r of [...rows].sort((a,b)=>a.pages[0].at-b.pages[0].at)){
    const {sid,pages}=r,first=pages[0],path=first.path,key='entry:'+path;
    const label=r.source||'未知来源';
    const group=sources.get(label)??{key:'source:'+label,label,n:0,views:0,contacts:0,events:0};
    group.n++;
    group.views+=pages.length;
    const events=pages.reduce((sum,p)=>sum+p.events.length,0);
    const hour=(new Date(first.at).getUTCHours()+8)%24;
    const bucket=hours[hour];
    if(day && new Date(first.at+28800000).toISOString().slice(0,10)!==day){
      add('carry',sid)
    }else if(bucket){
      bucket.total++;
      add('hour:'+hour,sid);
      if(events||r.intent){bucket.intent++;add('intentHour:'+hour,sid)}
      if(events){bucket.contacts++;add('contactsHour:'+hour,sid)}
      if(pages.some(p=>p.events.includes('提交表单')))bucket.forms++;
      const wa=pages.filter(p=>p.events.includes('WhatsApp'));
      if(wa.length){bucket.wa++;add('waHour:'+hour,sid)}
      for(const p of wa){
        if(!p.waClicks)bucket.legacy=true;
        bucket.clicks+=p.waClicks||1;
      }
    }
    group.events+=events;
    if(events){group.contacts++;add('contact:'+group.key,sid)}
    sources.set(label,group);
    add(group.key,sid);
    add('depth:'+depth(pages.length),sid);
    if(!r.country)add('unknown',sid);
    if(r.geoSources){
      add('geoSample',sid);
      if(r.ip)add('geoIP',sid);
      if(r.country)add('geoCountry',sid);
      if(r.city)add('geoCity',sid);
      if(r.geoSources.country==='服务端')add('geoServer',sid);
    }
    if(!r.via)add('legacy',sid);
    if(pages.every(p=>!p.seconds))add('zero',sid);
    if(suspect(pages,r.automatedClient))add('bot',sid);else add('normal',sid);
    const reason=diagnosis(r);
    add('reason:'+reason,sid);
    if(reason==='来源明确'||reason==='推测来源')add('identified',sid);
    if(['历史未记录','无引荐信息'].includes(reason)||(!r.host&&!r.utm&&!r.click&&r.via==='无来源信息'))add('missing',sid);
    if(r.restored)add('restored',sid);
    if(r.source==='直接访问')add('direct:'+reason,sid);
    if(pages.length>=100)add('cap',sid);
    if(pages.length>1 && pages.every(p=>p.path===path))add('repeat',sid);
    if(pages.some(p=>p.seconds*1000>r.last-p.at+5000))add('clock',sid);
    // Never match anonymous rows or masked network prefixes.
    if(r.ip && !r.ip.includes('*') && r.device!=='未知'){
      eligible++;
      const k=r.ip+'|'+r.device, prev=previous.get(k);
      if(prev && first.at>=prev.last && first.at-prev.last<=120000 &&
        prev.pages[prev.pages.length-1].path!==path){
        add('split',prev.sid);add('split',sid);
      }
      previous.set(k,r);
    }
    const entry=entries.get(path)||{path,key,n:0,next:0,contacts:0};
    entry.n++;add(key,sid);
    if(pages.some(p=>p.path!==path)){entry.next++;add('cross',sid)}
    if(pages.some(p=>p.events.length))entry.contacts++;
    entries.set(path,entry);
    for(const page of pages){
      for(const event of page.events){
        const k='event:'+JSON.stringify([page.path,event]);
        const action=actions.get(k)||{path:page.path,event,key:k,n:0};
        action.n++;actions.set(k,action);add(k,sid);
      }
    }
    for(let i=1;i<pages.length;i++){
      const from=pages[i-1].path,to=pages[i].path;
      if(from===to)continue;
      transitions++;
      const k='flow:'+JSON.stringify([from,to]);
      const edge=edges.get(k)||{from,to,key:k,n:0,contacts:0};
      if(events && !groups.get(k)?.has(sid))edge.contacts++;
      edge.n++;edges.set(k,edge);add(k,sid);
    }
  }
  const count=(k:string)=>groups.get(k)?.size||0;
  return {day,hours,sources:[...sources.values()].sort((a,b)=>b.n-a.n),groups,count,eligible,transitions,actions:[...actions.values()].sort((a,b)=>b.n-a.n),entries:[...entries.values()].sort((a,b)=>b.n-a.n),
    edges:[...edges.values()].sort((a,b)=>b.n-a.n)};
}
