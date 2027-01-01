'use client';
import { WhatsAppCheck } from './wa-check';
import { aiSources } from '../../lib/seo/traffic';
import { Journey, JourneyButton, evidence } from './journey';
import { DeviceIcon, SourceIcon } from './visitor-icons';
import { VisitTable, useVisitWidths } from './visit-columns';
import { VisitorHistory } from './visitor-history';
import { Insights } from './visit-insights';
import { analyze,suspect,confidence } from './visit-analysis';
import { useMemo, useEffect, useState, Fragment } from 'react';
import { request, useWork, csv, type Obj } from './data';
import { BehaviorPanel, useBehavior } from './behavior';
import { Btn, TotalStrip } from './ui';
import { countryName } from './filter-model';
function VisitorIP({ ip }: { ip: string }) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 1600);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const tail = ip.lastIndexOf(':') + 1;
  return (
    <div className="fine" style={{ marginLeft: 18 }}>
      {ip ? (
        <button
          type="button"
          className="visit-ip"
          title={ip}
          aria-label={'复制 IP ' + ip}
          onClick={async (event) => {
            event.stopPropagation();
            try {
              await navigator.clipboard.writeText(ip);
              setNotice('已复制');
            } catch {
              setNotice('复制失败');
            }
          }}
        >
          {notice === '已复制' ? <span className="motion-check">✓ {notice}</span> : notice || (tail ? (
            <><span>{ip.slice(0, tail)}</span><span>{ip.slice(tail)}</span></>
          ) : ip)}
        </button>
      ) : '—'}
      {notice && <span role="status" style={{ position: 'absolute', clipPath: 'inset(50%)' }}>{notice}</span>}
    </div>
  );
}

const today = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10);
const time = (n: number) => new Date(n + 28800000).toISOString().slice(11, 19);
const duration = (n: number) => Math.floor(n / 60) + '分' + (n % 60) + '秒';
function summarize(r: Obj) {
  const pages: Obj[] = r.pages,
    seconds = pages.reduce((s, p) => s + p.seconds, 0),
    waPages = pages.filter(p => p.events.includes('WhatsApp')),
    contacts = [...new Set(pages.flatMap((p) => p.events))].join(' · ');
  return {
    ...r,
    pages,
    seconds,
    waPages,
    waCount: waPages.reduce((sum, p) => sum + (p.waClicks || 1), 0),
    waMinimum: waPages.some(p => !p.waClicks),
    contacts,
    warning: suspect(r.pages,r.automatedClient),
    countryLabel: r.country ? countryName(r.country) : '未知',
    ai: aiSources.includes(r.source),
    intent:
      !!contacts ||
      seconds >= 180 ||
      new Set(pages.filter((p) => p.path.includes('/products/')).map((p) => p.path)).size >= 2,
  } as Obj;
}
export function Visitors() {
  const { site } = useWork();
  return <Report key={site} site={site} />;
}
function Report({ site }: { site: string }) {
  const shop = /^https:\/\/[a-z0-9.-]+\/?$/i.test(site)
    ? new URL('/#studio-browser', site).href
    : /^sc-domain:[a-z0-9.-]+$/i.test(site) ? 'https://' + site.slice(10) + '/#studio-browser' : '';
  const { user } = useWork();
  const columns = useVisitWidths();
  const [date, setDate] = useState(''),
    [data, setData] = useState<Obj>(),
    [error, setError] = useState(''),
    [refreshing, setRefreshing] = useState(false),
    [refresh, setRefresh] = useState(0),
    [filters, setFilters] = useState<Obj>({}),
    [detail, setDetail] = useState(''),
    [open, setOpen] = useState(''),
    [manage, setManage] = useState(false),
    [limit, setLimit] = useState(100),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let stop = false,
      timer: number;
    async function load() {
      try {
        const day = date || today(),
          rows: Obj[] = [];
        let cursor = '',
          res;
        do {
          res = await request('visitors', { site_url: site, day, cursor });
          if (stop) return;
          rows.push(...res.visits.map(summarize));
          cursor = res.cursor;
        } while (cursor);
        setData({ ...res, rows: rows.sort((a, b) => b.last - a.last) });
        setError('');
      } catch (e) {
        if (!stop) setError(String(e));
      }
      if (!stop) setRefreshing(false);
      if (!stop && !date)
        timer = window.setTimeout(function poll() {
          if (document.hidden) timer = window.setTimeout(poll, 30000);
          else load();
        }, 30000);
    }
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [date, site, refresh]);
  async function toggle() {
    setBusy(true);
    try {
      await request('visitors', { site_url: site, action: data?.enabled ? 'disable' : 'enable' });
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const behavior = useBehavior(site,data?.day || '',refresh,!!user && !user.reader);
  const available = behavior.enabled && behavior.recent;
  const original:Obj[]=useMemo(()=>(data?.rows||[]).map((r:Obj)=>
    behavior.quotes.has(r.sid) ? {...r,intent:true} : r
  ),[data?.rows,behavior.quotes]);
  const rows:Obj[]=useMemo(()=>filters.hideBots?original.filter(r=>!r.warning):original,[original,filters.hideBots]),
    online = (r: Obj) => Date.now() - r.last < 120000;
  const options: Record<string, string> = { countryLabel: '国家', device: '终端', source: '来源' };
  const [focus,setFocus]=useState({key:'',label:''});
  const pool = useMemo(() => filters.wa ? rows.filter(r => r.waCount) : rows, [rows, filters.wa]);
  const base = useMemo(()=>pool.filter(
    (r) =>
      Object.keys(options).every((k) => !filters[k] || filters[k] === r[k]) &&
      r.pages.length >= Number(filters.min || 1) &&
      (!filters.video || !available || behavior.videos.has(r.sid)) &&
      (!filters.quote || !available || behavior.quotes.has(r.sid)) &&
      (!filters.intent || r.intent) &&
      (!filters.online || online(r)),
  ),[pool,filters,available,behavior.videos,behavior.quotes]);
  const stats = useMemo(()=>analyze(base as Parameters<typeof analyze>[0]),[base]);
  const filtered=focus.key ? base.filter(r=>stats.groups.get(focus.key)?.has(r.sid)) : base;
  function choose(key:string,label:string){
    setFocus(key===focus.key?{key:'',label:''}:{key,label});
    setLimit(100);
  }
  const selected = filtered.find(r=>r.sid===detail);
  function filter(k: string, v: any) {
    choose("","");
    setFilters({ ...filters, [k]: v });
  }
  return (
    <div className="stack ga-report visits220">
      {selected && <Journey behavior={behavior.links} visit={selected} site={site} online={online(selected)} close={()=>setDetail('')} />}
      <div className="panel p20 stack">
        <div className="ga-bar">
          <strong>实时访客明细</strong>
          <div className="row wrap">
            <input
              className="textctl"
              aria-label="历史日期"
              type="date"
              value={date || today()}
              max={today()}
              onChange={(e) => {
                if (!e.target.value || e.target.value === (date || today())) return;
                setDate(e.target.value === today() ? '' : e.target.value);
                setData(undefined);
                choose("","");
                setFilters({});
              }}
            />
            <Btn disabled={refreshing} aria-busy={refreshing}
              onClick={() => {
                setRefreshing(true);
                setDate('');
                if (date) {setData(undefined); choose('','');setFilters({});}
                setRefresh((n) => n + 1);
              }}
            >
              {date ? '返回今天' : '刷新'}
            </Btn>
            <button className="ga-manage" onClick={() => setManage(!manage)}>
              采集设置 ▾
            </button>
          </div>
        </div>
        <div className="fine">
          {date ? '按上海日期归档' : '近 2 分钟有上报视为在线 · 每 30 秒刷新'} ·
          按会话计数，页面可见时间仅供参考。联系事件不代表有效询盘。
        </div>
        {manage && data && (
          <div className="row wrap motion-reveal">
            <Btn aria-busy={busy} disabled={busy} onClick={toggle}>
              {data.enabled ? '暂停接收' : '启用接收'}
            </Btn>
            <span className="fine" style={{ overflowWrap: 'anywhere' }}>
              安装 ID　{data.install || '启用后生成'}
            </span>
            {shop && (
              <div style={{ width: '100%' }}>
                <a href={shop} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                  管理当前浏览器的内部访问
                </a>
                <div className="fine">
                  在店铺中设置实时访客和 GA4 排除。每个浏览器单独设置，清除站点数据后需重设。已采集的历史记录保持不变。
                </div>
              </div>
            )}
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        {data && !data.enabled && <div>尚未接收新访问。请在采集设置中启用并配置店铺脚本。</div>}
      </div>
      {!data && !error && <div className="motion-skeleton" role="status" aria-label="正在读取访客"><i/><i/><i/></div>}
      {data && (
        <>
          <TotalStrip
            items={[
              [date ? '有联系事件' : '当前在线', rows.filter(date ? (r) => r.contacts : online).length],
              [date ? '当日会话' : '今日会话', rows.length],
              ['浏览量', rows.reduce((n, r) => n + r.pages.length, 0)],
              [
                '平均可见时长',
                rows.length
                  ? duration(Math.round(rows.reduce((n, r) => n + r.seconds, 0) / rows.length))
                  : '—',
              ],
              ['AI 来源', rows.filter((r) => r.ai).length],
            ]}
          />
          <VisitorHistory site={site} day={data.day} key={data.day}/>
          <Insights key={data.day} jump={behavior.jump}
            videoCount={available && !behavior.status ? filtered.filter(r=>behavior.videos.has(r.sid)).length : undefined}
            behavior={behavior.enabled ? <BehaviorPanel key={data.day} site={site} data={behavior} day={data.day} visits={filtered}/> : undefined}
            stats={stats} total={base.length} day={data.day} active={focus.key} pick={choose}/>
          <div className="panel ga-details">
            {focus.key && <div className="vi-active">分析筛选 · {focus.label}（{filtered.length} 条） <button type="button" onClick={()=>choose('','')}>清除分析筛选</button></div>}
            {filters.wa && (
              <div className="vi-active" style={{display:'grid',gap:8}}>
                <div role="status">
                  <strong>WhatsApp · {data.day}</strong>　{filtered.length} 条会话　点击 {filtered.some(r => r.waMinimum) ? '≥' : ''}{filtered.reduce((n,r) => n + r.waCount, 0)} 次
                  <button type="button" style={{marginLeft:8}} onClick={() => filter('wa', false)}>取消 WhatsApp 筛选</button>
                </div>
                {['countryLabel','source'].map(k => {
                  const counts = new Map<string, number>();
                  for (const r of filtered) counts.set(r[k], (counts.get(r[k]) || 0) + 1);
                  return counts.size > 0 && <div key={k} className="row wrap">
                    <span>{options[k]}</span>
                    {[...counts].sort((a,b) => b[1]-a[1]).map(([v,n]) =>
                      <button type="button" key={v} aria-pressed={filters[k] === v} className="motion-choice"
                        onClick={() => { setFilters({...filters, [k]: filters[k] === v ? '' : v}); setLimit(100); }}>
                        {v}（{n}）{filters[k] === v ? ' ×' : ''}
                      </button>)}
                  </div>;
                })}
                <div className="fine">按会话统计，点击不代表询盘。≥ 表示旧记录仅能确认最低次数。展开国家查看访问顺序，绿色标记为点击所在页面。</div>
              </div>
            )}
            <div className="ga-bar">
              <div className="row wrap">
                {Object.entries(options).map(([k, label]) => (
                  <select
                    className="textctl"
                    aria-label={label}
                    key={k}
                    value={filters[k] || ''}
                    onChange={(e) => filter(k, e.target.value)}
                  >
                    <option value="">全部{label}</option>
                    {[...new Set([...pool.map(r => r[k]), ...(filters[k] ? [filters[k]] : [])])].map((v) => (
                      <option key={v} value={v}>
                        {v}（{pool.filter((r) => r[k] === v).length}）
                      </option>
                    ))}
                  </select>
                ))}
                <select
                  className="textctl"
                  aria-label="浏览页数"
                  value={filters.min || 1}
                  onChange={(e) => filter('min', e.target.value)}
                >
                  {[1, 2, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '全部页数' : n + ' 页以上'}
                    </option>
                  ))}
                </select>
                {!date && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!filters.online}
                      onChange={(e) => filter('online', e.target.checked)}
                    />{' '}
                    在线
                  </label>
                )}
                <label title="仅影响当前统计、列表和导出，取消勾选恢复">
                  <input type="checkbox" checked={!!filters.hideBots} onChange={e=>filter('hideBots',e.target.checked)}/> 隐藏疑似机器人{filters.hideBots?'（已隐藏 '+(original.length-rows.length)+'）':''}
                </label>
                <label title="有联系事件、询价点击、浏览两款产品或可见满三分钟">
                  <input
                    type="checkbox"
                    checked={!!filters.intent}
                    onChange={(e) => filter('intent', e.target.checked)}
                  />{' '}
                  高意向
                </label>
                {available && <>
                  <label><input type="checkbox" disabled={!!behavior.status && !filters.video} checked={!!filters.video} onChange={e=>filter('video',e.target.checked)} /> 仅有回放</label>
                  <label><input type="checkbox" disabled={!!behavior.status && !filters.quote} checked={!!filters.quote} onChange={e=>filter('quote',e.target.checked)} /> 仅看询价点击</label>
                </>}
                <WhatsAppCheck checked={!!filters.wa} onChange={checked => filter('wa', checked)} />
              </div>
              {columns.widths && <button type="button" className="bare visit-reset" onClick={() => columns.save(null)}>恢复默认列宽</button>}
              <Btn
                disabled={!filtered.length}
                onClick={() =>
                  csv(
                    'visitors-' + data.day,
                    filtered.map((r) => ({
                      日期: data.day,
                      最后访问: time(r.last),
                      国家: r.countryLabel,
                      城市: r.city,
                      脱敏IP: r.ip,
                      来源: r.source,
                      设备: r.device,
                      浏览量: r.pages.length,
                      秒数: r.seconds,
                      事件: r.contacts,
                      ...(filters.wa ? {
                        WhatsApp点击: (r.waMinimum ? '≥' : '') + r.waCount,
                        点击页面: r.waPages.map((p: Obj) => p.path).join(' → '),
                      } : {}),
                      路径: r.pages.map((p: Obj) => p.path).join(' → '),
                    })),
                  )
                }
              >
                导出 CSV
              </Btn>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <VisitTable {...columns}>
                <tbody>
                  {filtered.slice(0, limit).map((r) => (
                    <Fragment key={r.sid}>
                      <tr style={{ cursor: 'pointer' }} onClick={() => setDetail(r.sid)}>
                        <td style={{ padding: 14 }}>
                          <button className="bare" aria-expanded={open === r.sid} onClick={e=>{e.stopPropagation();setOpen(open===r.sid?'':r.sid)}}>
                            {open === r.sid ? '▾' : '▸'}{' '}
                            {r.country
                              ? String.fromCodePoint(
                                  ...Array.from(String(r.country), (c) => 127397 + c.charCodeAt(0)),
                                )
                              : '🌐'}{' '}
                            {r.countryLabel} {r.city && '· ' + r.city}
                          </button>
                          <VisitorIP key={r.ip} ip={r.ip} />
                        </td>
                        <td>
                          <span className="visit-device"><DeviceIcon device={r.device} />{r.device}</span>
                          <div className="fine">{r.repeat == null ? '—' : r.repeat ? '回访' : '新访'}</div>
                        </td>
                        <td>
                          <span title={evidence(r)}
                            style={{
                              borderRadius: 5,
                              padding: '4px 8px',
                              background: r.ai
                                ? '#cdf5ed'
                                : r.source.includes('搜索')
                                  ? '#dcfce7'
                                  : '#edf1fa',
                              color: r.ai ? '#07695f' : r.source.includes('搜索') ? '#166534' : '#384e73',
                            }}
                          >
                            <SourceIcon source={r.source} />
                            {r.source}{confidence(r)==='中'?' · 推测':r.conflict?' · 冲突':''}
                          </span>
                          {r.host && <div className="fine" title={evidence(r)} style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginTop:4}}>{r.host}</div>}
                        </td>
                        <td>
                          <JourneyButton visit={r} show={()=>setDetail(r.sid)} />
                          {behavior.links(r.sid)}
                        </td>
                        <td>
                          {r.pages.length} 页 {r.intent && <span className="ga-tag">高意向</span>}
                          <div className="fine">{duration(r.seconds)}</div>
                          {r.warning&&<span className="ga-tag" title={r.warning}>疑似机器人</span>}
                        </td>
                        <td>{r.contacts || (behavior.quotes.has(r.sid)?null:'—')}
                          {behavior.quotes.has(r.sid) && <div className="fine">询价点击 {behavior.quotes.get(r.sid)} 次</div>}
                          {filters.wa && <div className="fine">点击 {r.waMinimum ? '≥' : ''}{r.waCount} 次<br/>首次在第 {r.pages.indexOf(r.waPages[0])+1} 页</div>}
                        </td>
                        <td>
                          {online(r) && '🟢 '}
                          {time(r.last)}
                        </td>
                      </tr>
                      {open === r.sid && (
                        <tr>
                          <td
                            colSpan={7}
                            style={{ padding: 18, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                          >
                            {r.pages.map((p: Obj, i: number) => (
                              <p key={p.id}>
                                {i + 1}　{time(p.at)}　{p.path}　{duration(p.seconds)}　{filters.wa && r.waPages.includes(p)
                                  ? <strong style={{background:'#dcfce7',color:'#166534',padding:'2px 6px',borderRadius:4}}>{p.events.map((event:string) => event === 'WhatsApp' ? event + ' ' + (p.waClicks || '≥1') + ' 次' : event).join(' · ')}</strong>
                                  : p.events.join(' · ')}
                                {behavior.links(r.sid,p.id)}
                              </p>
                            ))}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </VisitTable>
            </div>
            <div className="p20 fine">
              {filtered.length ? filtered.length + ' 条会话' : '暂无匹配记录'}{' '}
              {filtered.length > limit && <Btn onClick={() => setLimit(limit + 100)}>显示更多</Btn>}
            </div>
          </div>
        </>
      )}
      {!data && !error && <div>正在读取访问记录…</div>}
    </div>
  );
}
