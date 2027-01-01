import { useSlide } from './ui';
import {Rank,Flow,Switch,Visual} from './visitor-charts'
import {SourceIcon} from './visitor-icons';
import {useState,useEffect,useRef,type ReactNode} from 'react';
import {analyze,depthNames} from './visit-analysis';
type Stats=ReturnType<typeof analyze>;
const tabs=['访问深度','入口页面','页面流向','疑似机器人','采集健康','进站来源','来源诊断','活跃时段'];
const pct=(n:number,total:number)=>total?(100*n/total).toFixed(1)+'%':'—';
export function Insights({stats:s,total,pick,active,day,behavior,jump,videoCount}:{behavior?:ReactNode;jump?:object;videoCount?:number;stats:Stats;total:number;day:string;active:string;pick:(key:string,label:string)=>void}){
  const [tab,setTab]=useState(0),[limit,more]=useState(10),[query,search]=useState('');
  const [chart,setChart]=useState(true)
  const n=s.count;
  const has=(path:string)=>path.toLowerCase().includes(query.trim().toLowerCase());
  const entries=tab===1?s.entries.filter(x=>has(x.path)):[];
  const edges=tab===2?s.edges.filter(x=>has(x.from)||has(x.to)):[];
  const actions=tab===2?s.actions.filter(x=>has(x.path)||has(x.event)):[];
  const metric=(key:string,label:string,hint:string)=>(
    <button type="button" key={key} disabled={!n(key)} aria-pressed={active===key}
      className="vi-metric" title={label+" · "+n(key)+" 会话 · "+pct(n(key),total)} onClick={()=>pick(key,label)}>
      <span>{label}<small className="fine">{hint}</small></span>
      <span>{chart&&<span className="vi-track" style={{display:'block'}}><i style={{width:pct(n(key),total)}} /></span>}</span>
      <b>{n(key)} <small>{pct(n(key),total)}</small></b>
    </button>);
  const panel = useRef<HTMLDetailsElement>(null);
  const sections = behavior ? [...tabs,'页面行为'] : tabs;
  const tabsRef = useSlide(tab, sections.length);
  const [opened,show] = useState(false);
  useEffect(()=>{
    if(!jump || !panel.current) return;
    panel.current.open = true;
    show(true); setTab(tabs.length);
    const job = requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'start'}));
    return ()=>cancelAnimationFrame(job);
  },[jump]);
  return <details className="panel vi-panel" ref={panel} onToggle={e=>show(e.currentTarget.open)}>
    <summary>访客分析 <span className="fine">{day}　跨路径 {n('cross')}　国家未知 {n('unknown')}　疑似机器人 {n('bot')}{behavior && <>　页面行为 {videoCount===undefined?'':'· 可回放 '+videoCount+' 条'}</>}</span></summary>
    <div className="vi-body">
      <div ref={tabsRef} className="row wrap motion-tabs">{sections.map((t,i)=><button type="button" key={t} aria-pressed={tab===i}
        onClick={()=>{setTab(i);more(10);search('')}}>{t}</button>)}</div>
      {tab===tabs.length ? (opened && behavior) : <>
      <Switch chart={chart} set={setChart}/>
      <p className="fine">按当日基础筛选统计，共 {total} 条会话。点击有数据的项目筛选下方明细，再点一次取消。</p>
      {!total?<p>暂无匹配会话</p>:<>
        {tab===7&&<Hours chart={chart} stats={s} active={active} pick={pick}/>}
        {tab===6&&<>
          <p className="fine">识别率含明确与推测来源。缺失率统计未记录或没有来源依据的会话。异常仅作提示，各项可能重叠。</p>
          {metric('identified','来源识别率','明确来源和推测来源合计')}
          {metric('missing','依据缺失率','包含旧记录和没有引荐信息的访问')}
          {metric('bot','疑似机器人占比','按当前筛选计算，查看全部请取消隐藏')}
          {metric('reason:来源明确','来源明确 · 高','域名、推广标记等支持分类，不能证明访问者身份')}
          {metric('reason:推测来源','推测来源 · 中','仅凭平台点击标记，无法确认付费')}
          {metric('reason:标记冲突','标记冲突 · 低','多个线索不一致，请查看会话详情')}
          {metric('reason:无法归类','无法归类 · 未知','渠道未匹配或采集信息不足')}
          {metric('reason:历史未记录','历史未记录','缺少原始来源依据')}
          {metric('direct:无引荐信息','直接访问 · 无引荐信息','可能是书签、输入网址或来源被隐藏')}
          {metric('direct:历史未记录','直接访问 · 历史未记录','旧数据无法还原')}
          {metric('restored','保留跳转前来源','同一标签页短时间内跳转到同路径语言版本')}
        </>}
        {tab===5&&<>
          <p className="fine">首次进站来源 · 按会话统计，联系事件按每页每类去重。直接访问可能缺少来源，历史记录沿用原分类。</p>
          {chart?<Visual mode={2} data={{total:{sessions:total,contacts:s.sources.reduce((sum,x)=>sum+x.contacts,0)}}} active={active} rows={s.sources.map(x=>({...x,info:x.views+' 次浏览 · 平均 '+(x.views/x.n).toFixed(2)+' 页 · 联系 '+x.events+' 次'}))} pick={r=>pick(r.key,r.label)}/>:s.sources.map(x=><button type="button" key={x.key} className="vi-line" aria-pressed={active===x.key} onClick={()=>pick(x.key,x.label)}>
            <span className="row"><SourceIcon source={x.label}/>{x.label} · {x.n} 会话（{pct(x.n,total)}）</span>
            <span>{x.views} 次浏览　平均 {(x.views/x.n).toFixed(2)} 页　联系 {x.contacts} 会话 · {x.events} 次</span>
          </button>)}
        </>}
        {tab===0&&<>
          {depthNames.map((label,i)=>metric('depth:'+i,label,i===0?'仅记录一次浏览':'包含同页重复打开'))}
          {metric('cross','访问不同路径','至少两个不同网址路径，与上方分组有重叠')}
          {metric('repeat','仅重复同一路径','多次打开同一页，未记录跳转')}
        </>}
        {(tab===1||tab===2)&&<>
          <input aria-label="搜索路径" className="textctl" placeholder="搜索路径" value={query} onChange={e=>{search(e.target.value);more(10)}}/>
          {tab===1?<><p className="fine">入口取首个记录页。续览率为随后查看其他路径的会话占比，联系按会话去重。</p>
            {chart?<Visual mode={4} data={{total:{sessions:total}}} active={active} rows={entries.slice(0,limit).map(x=>({...x,label:x.path,info:'续览 '+x.next+' · '+pct(x.next,x.n)}))} pick={r=>pick(r.key,'入口 '+r.label)}/>:entries.slice(0,limit).map(e=><button key={e.key} type="button" className="vi-line" aria-pressed={active===e.key} onClick={()=>pick(e.key,'入口 '+e.path)}>
              <span>{e.path}</span><span>{e.n} 会话　续览 {e.next}（{pct(e.next,e.n)}）　联系 {e.contacts}</span>
            </button>)}</>:<><p className="fine">按进入时间排列，忽略连续同路径。共 {s.transitions} 次跨路径浏览，多标签页顺序不一定代表直接点击。</p>
            {chart&&edges.length>0&&<Flow active={active} rows={edges.slice(0,Math.min(limit,10)).map(e=>({...e,label:e.from+' → '+e.to}))} pick={r=>pick(r.key,r.label)}/>}
            {edges.slice(0,limit).map(e=><button key={e.key} type="button" className="vi-line" aria-pressed={active===e.key} onClick={()=>pick(e.key,e.from+' → '+e.to)}>
              <span>{e.from} <b>→</b> {e.to}</span><span>{e.n} 次　{n(e.key)} 会话</span>
            </button>)}</>}
          {actions.length>0&&<><p className="fine">发生联系事件的页面 · 同一页同类事件只计一次，点击不等于有效询盘。</p>
          {actions.slice(0,limit).map(e=><button key={e.key} type="button" className="vi-line" aria-pressed={active===e.key} onClick={()=>pick(e.key,e.path+' → '+e.event)}>
          <span>{e.path} <b>→</b> {e.event}</span><span>{n(e.key)} 会话</span></button>)}</>}
          {!entries.length&&!edges.length&&!actions.length&&<p>暂无匹配路径</p>}
          {Math.max(entries.length,edges.length,actions.length)>limit&&<button type="button" onClick={()=>more(limit+25)}>显示更多路径</button>}
        </>}
        {tab===3&&<>
          {chart&&<Rank ring total={total} active={active} rows={[{key:'bot',label:'疑似机器人',n:n('bot')},{key:'normal',label:'未标记',n:total-n('bot')}]} pick={r=>pick(r.key,r.label)}/>}
          {!chart&&metric('bot','疑似机器人','短时间高频打开页面，明细中可查看原因')}
          <p className="fine">12 秒内至少 8 次浏览，或 30 秒内连续打开同一路径至少 6 次。另检查 6 秒内连续打开 5 个不同路径且每页可见不超过 1 秒、无联系事件，或自动化客户端伴随快速浏览。快速刷新也可能触发。国家未知、直接访问或停留短均不会单独触发。只标记，不删除。</p>
        </>}
        {tab===4&&<>
          {!!n('geoSample')&&<p className="fine">新版定位样本 {n('geoSample')} 条 · IP {pct(n('geoIP'),n('geoSample'))} · 国家 {pct(n('geoCountry'),n('geoSample'))} · 城市 {pct(n('geoCity'),n('geoSample'))} · 服务端提供国家 {n('geoServer')} 条。仅统计字段覆盖率。</p>}
          {metric('unknown','国家未知','定位尚未返回或不可用，仍计入会话')}
          {metric('zero','可见时长为零','可能快速离开或未收到后续上报')}
          {metric('legacy','缺少来源依据','包含旧版记录，直接访问已注明无来源信息的除外')}
          {metric('cap','达到单会话记录上限','已记录 100 页，后续新页可能缺失')}
          {metric('clock','时间异常','单页可见时长超过记录跨度 5 秒以上，检查设备时钟')}
          {s.eligible?metric('split','疑似会话断开','同 IP 和终端在 2 分钟内以新会话访问另一页，统计涉及的会话'):<p className="fine">缺少完整 IP，无法核对跨会话连续性。</p>}
          <p className="fine">连续性可比 {s.eligible} 条。共享网络可能误判，不自动合并。各项可重叠。仅检查已收到的记录，无法判断从未上报的访问。</p>
        </>}
      </>}
      </>}
    </div>
  </details>
}

function Hours({stats,active,pick,chart}:{chart:boolean;stats:Stats;active:string;pick:(k:string,l:string)=>void}){
  const modes={total:['进站会话','hour'],intent:['高意向会话','intentHour'],contacts:['联系会话','contactsHour']};
  const [mode,setMode]=useState<keyof typeof modes>('total');
  const [label,prefix]=modes[mode], hours=stats.hours;
  const max=Math.max(...hours.map(h=>h[mode]));
  const hour=(h:number)=>String(h).padStart(2,'0')+':00';
  const peak=hours.filter(h=>h[mode]===max).map(h=>hour(h.hour));
  const legacy=hours.some(h=>h.legacy);
  return <>
    <div className="row wrap">{(Object.keys(modes) as Array<keyof typeof modes>).map(k=>
      <button key={k} type="button" aria-pressed={mode===k} onClick={()=>{setMode(k);if(k!==mode&&/^(hour|intentHour|contactsHour):/.test(active))pick('','')}}>{modes[k][0]}</button>)}</div>
    <p className="fine">按所选日期首次进站时间统计（北京时间） · {max?label+'峰值 '+peak[0]+(peak.length>1?' 等 '+peak.length+' 个时段':'')+'（'+max+' 条）':'暂无'+label}</p>
    {!chart?<div className="vh-grid"><table><thead><tr>{['时段',label,'WhatsApp 会话','点击次数','提交表单'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{hours.map(h=><tr key={h.hour}><td><button disabled={!h[mode]} onClick={()=>pick(prefix+':'+h.hour,hour(h.hour)+' 进站 · '+label)}>{hour(h.hour)}</button></td><td>{h[mode]}</td><td>{h.wa}</td><td>{h.legacy?'≥':''}{h.clicks}</td><td>{h.forms}</td></tr>)}</tbody></table></div>:<><div className="vh-scroll"><div className="vh-bars">{hours.map(h=>{
      const n=h[mode], k=prefix+':'+h.hour;
      const title=hour(h.hour)+' 进站 · '+label+' '+n+' 条 · 其中 '+h.wa+' 条会话点击 WhatsApp，'+(h.legacy?'至少':'共')+h.clicks+' 次 · 提交表单 '+h.forms+' 条会话';
      return <button key={k} type="button" title={title} aria-label={title} aria-pressed={active===k} disabled={!n}
        onClick={()=>pick(k,hour(h.hour)+' 进站 · '+label)}>
        {h.clicks>0&&<strong>{h.legacy?'≥':''}{h.clicks}</strong>}
        <i style={{height:max?174*n/max:0}}>{h.wa>0&&<span style={{height:174*h.wa/max}}/>}</i>
        {hour(h.hour).slice(0,2)}
      </button>
    })}</div></div>
    <p className="fine"><span className="vh-key"/> 未点击 WhatsApp　<span className="vh-key vh-green"/> 点击过 WhatsApp　柱顶数字为 WhatsApp 点击次数，按进站时段归类。{legacy?'≥ 表示含旧记录，每个有点击的旧页面只能确认至少一次。':''}</p></>}
  </>;
}
