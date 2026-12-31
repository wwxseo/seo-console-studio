type Page = {path:string; at:number; seconds:number; events:string[]};
type Session = {source?:string; sid:string; last:number; country?:string; city?:string; geoSources?:{country?:string}; device:string; ip?:string; via?:string; pages:Page[]};
export const depthNames = ['1 页','2 页','3–5 页','6 页以上'];
export function depth(n:number){return n<=2?n-1:n<=5?2:3}
export function suspect(pages:Page[]){
  for(let i=0;i<pages.length;i++){
    if(i>=7 && pages[i].at-pages[i-7].at<=12000) return '12 秒内记录至少 8 次浏览';
    if(i>=5 && pages[i].at-pages[i-5].at<=30000 &&
      pages.slice(i-5,i+1).every(p=>p.path===pages[i].path)) return '30 秒内连续打开同一路径至少 6 次';
  }
  return '';
}
export function analyze(rows:Session[]){
  const groups=new Map<string,Set<string>>();
  function add(key:string,sid:string){
    if(!groups.has(key)) groups.set(key,new Set());
    groups.get(key)!.add(sid);
  }
  const sources=new Map<string,{key:string;label:string;n:number;views:number;contacts:number;events:number}>();
  const entries=new Map<string,{path:string;key:string;n:number;next:number;contacts:number}>();
  const edges=new Map<string,{from:string;to:string;key:string;n:number}>();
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
    group.events+=events;
    if(events)group.contacts++;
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
    if(suspect(pages))add('bot',sid);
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
      const edge=edges.get(k)||{from,to,key:k,n:0};
      edge.n++;edges.set(k,edge);add(k,sid);
    }
  }
  const count=(k:string)=>groups.get(k)?.size||0;
  return {sources:[...sources.values()].sort((a,b)=>b.n-a.n),groups,count,eligible,transitions,actions:[...actions.values()].sort((a,b)=>b.n-a.n),entries:[...entries.values()].sort((a,b)=>b.n-a.n),
    edges:[...edges.values()].sort((a,b)=>b.n-a.n)};
}
