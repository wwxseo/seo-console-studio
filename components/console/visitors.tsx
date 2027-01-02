'use client';
import { WhatsAppCheck } from './wa-check';
import { aiSources } from '../../lib/seo/traffic';
import { Journey, JourneyButton, evidence } from './journey';
import { DeviceIcon, SourceIcon } from './visitor-icons';
import { VisitTable, useVisitWidths } from './visit-columns';
import { VisitorHistory } from './visitor-history';
import { Insights } from './visit-insights';
import { analyze, suspect, confidence, markProbes } from './visit-analysis';
import { liveVisibility, onlineAt, type LiveVisit } from './visitor-visibility';
import { useMemo, useEffect, useState, Fragment } from 'react';
import { request, useWork, csv, type Obj } from './data';
import { BehaviorPanel, SessionReplay, Quality, useBehavior } from './behavior';
import { Btn, TotalStrip, Seg } from './ui';
import { ClickIssues, FormMetrics, CustomFunnel } from './behavior-insights';
import { VisitorConversion } from './visitor-conversion';
import type { Drill } from './visitor-metrics';
const modules = ['实时访客', '流量分析', '页面分析', '转化分析'];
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
          {notice === '已复制' ? (
            <span className="motion-check">✓ {notice}</span>
          ) : (
            notice ||
            (tail ? (
              <>
                <span>{ip.slice(0, tail)}</span>
                <span>{ip.slice(tail)}</span>
              </>
            ) : (
              ip
            ))
          )}
        </button>
      ) : (
        '—'
      )}
      {notice && (
        <span role="status" style={{ position: 'absolute', clipPath: 'inset(50%)' }}>
          {notice}
        </span>
      )}
    </div>
  );
}

const today = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10);
const time = (n: number) => new Date(n + 28800000).toISOString().slice(11, 19);
const duration = (n: number) => Math.floor(n / 60) + '分' + (n % 60) + '秒';
const emailSlots = {
  contact_copy: '联系页复制',
  contact_click: '联系页点击',
  footer_click: '页脚点击',
};
function emailSummary(pages: Obj[]) {
  return Object.entries(emailSlots).flatMap(([key, label]) => {
    const n = pages.reduce((sum, p) => sum + (p.emailActions?.[key] || 0), 0);
    return n ? [label + ' ×' + n] : [];
  }).join(' · ');
}
function summarize(r: Obj) {
  const pages: Obj[] = r.pages,
    seconds = pages.reduce((s, p) => s + p.seconds, 0),
    waPages = pages.filter((p) => p.events.includes('WhatsApp')),
    contacts = [...new Set(pages.flatMap((p) => p.events))].join(' · ');
  return {
    ...r,
    pages,
    seconds,
    waPages,
    email: emailSummary(pages),
    emailEvents: new Set(pages.flatMap(p => p.events)),
    waCount: waPages.reduce((sum, p) => sum + (p.waClicks || 1), 0),
    waMinimum: waPages.some((p) => !p.waClicks),
    contacts,
    warning: suspect(r.pages, r.automatedClient),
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
    : /^sc-domain:[a-z0-9.-]+$/i.test(site)
      ? 'https://' + site.slice(10) + '/#studio-browser'
      : '';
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
        setData({ ...res, asOf: Date.now(), rows: rows.sort((a, b) => b.last - a.last) });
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
  const [module, setModule] = useState(0);
  const [playing, play] = useState('');
  const [group, selectGroup] = useState('');
  const [linked, link] = useState<{ label: string; ids: Set<string> }>();
  const [conversion, convert] = useState('转化概览');
  const [pageMode, view] = useState('点击热力图');
  function resetDrill() {
    setFocus({ key: '', label: '' });
    link(undefined);
    setLimit(100);
  }
  function scrollTo(selector: string) {
    requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ block: 'start' }));
  }
  function navigate(sid: string, pid: string, key: string) {
    if (!key) {
      setDetail(sid);
      play(pid);
      return;
    }
    resetDrill();
    setDetail('');
    play('');
    selectGroup(key);
    setModule(2);
    view('点击热力图');
    scrollTo('.v3-section');
  }
  const behavior = useBehavior(site, data?.day || '', refresh, !!user && !user.reader, navigate);
  useEffect(() => {
    setOpen('');
    setDetail('');
    play('');
    resetDrill();
    selectGroup('');
  }, [data?.day]);
  const available = behavior.enabled && behavior.recent;
  const original: Obj[] = useMemo(
    () =>
      markProbes((data?.rows || []).map((r: Obj) =>
        behavior.quotes.has(r.sid)
          ? {
              ...r,
              intent: true,
              quoted: true,
              pages: r.pages.map((page: Obj) =>
                behavior.byPage.get(r.sid + ':' + page.id)?.targets?.some((t) => t[2] === 2)
                  ? { ...page, events: [...page.events, '询价点击'] }
                  : page,
              ),
            }
          : r,
      )).rows,
    [data?.rows, behavior.quotes, behavior.byPage],
  );
  // Keep real-time defaults out of the analytics modules and multi-day reports.
  const live = module === 0;
  const hideBots = live ? filters.liveBots !== false : !!filters.hideBots;
  const hideShort = live && filters.hideShort !== false;
  const asOf = data?.asOf || 0;
  const online = (r: Obj) => onlineAt(r.last, asOf);
  const pending = live && available && !!behavior.status;
  const { rows, bots, short } = useMemo(() => {
    if (live)
      return liveVisibility(
        original as (Obj & LiveVisit)[],
        asOf,
        hideBots && !pending,
        hideShort && !pending,
      );
    const rows = hideBots ? original.filter((r) => !r.warning) : original;
    return { rows, bots: original.length - rows.length, short: 0 };
  }, [live, original, asOf, hideBots, hideShort, pending]);
  const options: Record<string, string> = { countryLabel: '国家', device: '终端', source: '来源' };
  const [focus, setFocus] = useState({ key: '', label: '' });
  const pool = useMemo(() => (filters.wa ? rows.filter((r) => r.waCount) : rows), [rows, filters.wa]);
  const base = useMemo(
    () =>
      pool.filter(
        (r) =>
          Object.keys(options).every((k) => !filters[k] || filters[k] === r[k]) &&
          r.pages.length >= Number(filters.min || 1) &&
          (!filters.quote || !available || behavior.quotes.has(r.sid)) &&
          (!filters.email ||
            (filters.email === 'any'
              ? r.emailEvents.has('点击邮箱') || r.emailEvents.has('复制邮箱')
              : filters.email === 'copy' ? r.emailEvents.has('复制邮箱')
              : filters.email === 'click' ? r.emailEvents.has('点击邮箱')
              : r.pages.some((p: Obj) => p.emailActions?.[filters.email]))) &&
          (!filters.ai || r.ai) &&
          (!filters.intent || r.intent) &&
          (!filters.online || online(r)),
      ),
    [pool, filters, available, behavior.quotes, asOf],
  );
  const stats = useMemo(() => analyze(base as Parameters<typeof analyze>[0], data?.day), [base, data?.day]);
  const listOnly = !!filters.video && available && module === 0;
  const filtered = base.filter(
    (r) =>
      (!focus.key || stats.groups.get(focus.key)?.has(r.sid)) &&
      (!linked || linked.ids.has(r.sid)) &&
      (!listOnly || behavior.videos.has(r.sid)),
  );
  const drill: Drill = (label, ids) => {
    resetDrill();
    link({ label, ids });
    scrollTo('.v3-list');
  };
  function close() {
    setDetail('');
    play('');
  }
  function changeModule(n: number) {
    if (n === module) return;
    setModule(n);
    resetDrill();
    close();
    setManage(false);
    selectGroup('');
  }
  function choose(key: string, label: string) {
    link(undefined);
    if (key) scrollTo('.v3-list');
    setFocus(key === focus.key ? { key: '', label: '' } : { key, label });
    setLimit(100);
  }
  const measuredCount =
    module === 3 && behavior.enabled && !behavior.status
      ? base.filter((r) => r.pages.some((p: Obj) => behavior.byPage.get(r.sid + ':' + p.id)?.targets)).length
      : 0;
  const contactCount = stats.sources.reduce((sum, g) => sum + g.contacts, 0);
  const selected = filtered.find((r) => r.sid === detail);
  function quickFilter(key: 'online' | 'ai' | 'intent') {
    return { pressed: !!filters[key], onClick: () => filter(key, !filters[key]) };
  }
  function filter(k: string, v: any) {
    resetDrill();
    selectGroup('');
    setFilters({ ...filters, [k]: v });
  }
  return (
    <div className="stack ga-report visits220">
      {selected && (
        <Journey
          replay={
            playing ? (
              <SessionReplay
                key={playing}
                online={online(selected) && selected.pages.at(-1)?.id === playing && !!data?.enabled}
                site={site}
                day={data!.day}
                sid={detail}
                pid={playing}
                data={behavior}
                close={() => play('')}
              />
            ) : null
          }
          behavior={behavior.links}
          visit={selected}
          site={site}
          online={online(selected)}
          close={close}
        />
      )}
      <div className="panel p20 stack">
        <div className="ga-bar">
          <Seg
            options={modules}
            value={modules[module]}
            onChange={(v) => changeModule(modules.indexOf(v))}
            aria="访客分析模块"
            className="v3-nav"
          />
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
                choose('', '');
                setFilters({});
              }}
            />
            <Btn
              disabled={refreshing}
              aria-busy={refreshing}
              onClick={() => {
                setRefreshing(true);
                setDate('');
                if (date) {
                  setData(undefined);
                  choose('', '');
                  setFilters({});
                }
                setRefresh((n) => n + 1);
              }}
            >
              {date ? '返回今天' : '刷新'}
            </Btn>
            <button
              className="ga-manage"
              onClick={() => {
                resetDrill();
                setManage(!manage);
              }}
            >
              {manage ? '收起设置 ▴' : '采集设置 ▾'}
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
                <a
                  href={shop}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: 'underline' }}
                >
                  管理当前浏览器的内部访问
                </a>
                <div className="fine">
                  在店铺中设置实时访客和 GA4
                  排除。每个浏览器单独设置，清除站点数据后需重设。已采集的历史记录保持不变。
                </div>
              </div>
            )}
          </div>
        )}
        {manage && data && (
          <div className="v3-diagnostics stack">
            {behavior.enabled &&
              (behavior.status ? (
                <div className="fine">{behavior.status}</div>
              ) : (
                <Quality rows={behavior.rows} checks={behavior.checks} />
              ))}
            <Insights
              key={'settings' + data.day}
              indices={[4, 3, 6]}
              stats={stats}
              total={base.length}
              active={focus.key}
              pick={choose}
            />
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        {data && !data.enabled && <div>尚未接收新访问。请在采集设置中启用并配置店铺脚本。</div>}
      </div>
      {!data && !error && (
        <div className="motion-skeleton" role="status" aria-label="正在读取访客">
          <i />
          <i />
          <i />
        </div>
      )}
      {data && (
        <>
          <div className="panel p20 stack">
            <div className="v3-filters">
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
                    {[...new Set([...pool.map((r) => r[k]), ...(filters[k] ? [filters[k]] : [])])].map(
                      (v) => (
                        <option key={v} value={v}>
                          {v}（{pool.filter((r) => r[k] === v).length}）
                        </option>
                      ),
                    )}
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
                <label
                  title={
                    live
                      ? '按爬虫网段和异常频率判断。在线、有联系或短时多页访问保留显示。'
                      : '仅影响当前统计、列表和导出，取消勾选恢复'
                  }
                >
                  <input
                    type="checkbox"
                    checked={hideBots}
                    onChange={(e) => filter(live ? 'liveBots' : 'hideBots', e.target.checked)}
                  />{' '}
                  隐藏疑似机器人{!live && hideBots ? '（已隐藏 ' + bots + '）' : ''}
                </label>
                {live && (
                  <label title="仅隐藏已离线、单页可见不足 10 秒且没有联系或询价点击的会话。疑似机器人单独筛选。">
                    <input
                      type="checkbox"
                      checked={hideShort}
                      onChange={(e) => filter('hideShort', e.target.checked)}
                    />{' '}
                    隐藏低互动访问（&lt;10 秒）
                  </label>
                )}
                <label title="有联系事件、询价点击、浏览两款产品或可见满三分钟">
                  <input
                    type="checkbox"
                    checked={!!filters.intent}
                    onChange={(e) => filter('intent', e.target.checked)}
                  />{' '}
                  高意向
                </label>
                {available && (
                  <>
                    {module === 0 && (
                      <label>
                        <input
                          type="checkbox"
                          disabled={!!behavior.status && !filters.video}
                          checked={!!filters.video}
                          onChange={(e) => filter('video', e.target.checked)}
                        />{' '}
                        仅有回放
                      </label>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        disabled={!!behavior.status && !filters.quote}
                        checked={!!filters.quote}
                        onChange={(e) => filter('quote', e.target.checked)}
                      />{' '}
                      仅看询价点击
                    </label>
                  </>
                )}
                <select className="textctl" aria-label="邮箱操作" value={filters.email || ''} onChange={e => filter('email', e.target.value)}>
                  <option value="">邮箱操作不限</option>
                  <option value="any">有邮箱操作</option>
                  <option value="copy">所有复制邮箱</option>
                  <option value="click">所有点击邮箱</option>
                  {Object.entries(emailSlots).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <WhatsAppCheck checked={!!filters.wa} onChange={(checked) => filter('wa', checked)} />
              </div>
              <div className="v3-scope fine">
                <span role="status" style={{ lineHeight: 1.65 }}>
                  <span style={{ display: 'inline-block' }}>
                    {data.day} · 当日 {original.length} 条会话 · 基础筛选 {base.length} 条
                  </span>{' '}
                  {filters.email && <span> · 仅新记录标注邮箱入口，操作不代表已发邮件。 </span>}
                  {live && (hideBots || hideShort) && (
                    <span style={{ display: 'inline-block' }}>
                      {pending ? (
                        '询价数据尚未就绪，暂不隐藏会话'
                      ) : (
                        <>
                          已隐藏 {bots + short} 条（疑似机器人 {bots} · 低互动 {short}）
                        </>
                      )}
                    </span>
                  )}
                  {listOnly ? ' · 仅有回放只筛选明细' : ''}
                </span>
                <span className="row wrap">
                  {filters.ai && (
                    <button type="button" className="bare v3-link vi-ai-clear"
                      aria-label="取消 AI 来源筛选" onClick={() => filter('ai', false)}>
                      AI 来源 <span aria-hidden="true">×</span>
                    </button>
                  )}
                  {live && bots + short > 0 && (
                    <button
                      type="button"
                      className="bare v3-link"
                      onClick={() => {
                        resetDrill();
                        setFilters({ ...filters, liveBots: false, hideShort: false });
                      }}
                    >
                      显示已隐藏会话
                    </button>
                  )}
                  <button
                    type="button"
                    className="bare v3-link"
                    onClick={() => {
                      setFilters({});
                      resetDrill();
                      selectGroup('');
                    }}
                  >
                    重置筛选
                  </button>
                </span>
              </div>
            </div>
          </div>
          <TotalStrip
            items={
              module === 1
                ? [
                    ['进站来源', stats.sources.length],
                    ['会话', base.length],
                    ['浏览量', base.reduce((n, r) => n + r.pages.length, 0)],
                    ['跨路径会话', stats.count('cross')],
                    ['高意向', base.filter((r) => r.intent).length, quickFilter('intent')],
                    ['联系会话', contactCount],
                  ]
                : module === 2
                  ? [
                      ['入口页面', stats.entries.length],
                      ['浏览量', base.reduce((n, r) => n + r.pages.length, 0)],
                      ['多次浏览会话', base.length - stats.count('depth:0')],
                      ['跨路径会话', stats.count('cross')],
                      ['仅重复同页', stats.count('repeat')],
                      ['联系会话', contactCount],
                    ]
                  : module === 3
                    ? [
                        ['会话', base.length],
                        ['WhatsApp 会话', base.filter((r) => r.waCount).length],
                        [
                          '询价点击 / 已采集',
                          measuredCount
                            ? base.filter((r) => behavior.quotes.has(r.sid)).length + ' / ' + measuredCount
                            : '—',
                        ],
                        ['开始填表', base.filter((r) => r.contacts.includes('开始填表')).length],
                        ['提交表单', base.filter((r) => r.contacts.includes('提交表单')).length],
                        ['联系会话', contactCount],
                      ]
                    : [
                        [
                          date ? '有联系事件' : '当前在线',
                          base.filter(date ? (r) => r.contacts || behavior.quotes.has(r.sid) : online).length,
                          date ? undefined : quickFilter('online'),
                        ],
                        ['筛选会话', base.length],
                        ['浏览量', base.reduce((n, r) => n + r.pages.length, 0)],
                        [
                          '平均可见时长',
                          base.length
                            ? duration(Math.round(base.reduce((n, r) => n + r.seconds, 0) / base.length))
                            : '—',
                        ],
                        ['AI 来源', base.filter((r) => r.ai).length, quickFilter('ai')],
                        ['高意向', base.filter((r) => r.intent).length, quickFilter('intent')],
                      ]
            }
          />

          {module > 0 && (
            <div className="v3-section stack" key={module + data.day}>
              {(linked || focus.key) && (
                <div className="vi-active" role="status">
                  明细筛选 · {linked?.label || focus.label}（{filtered.length} 条）{' '}
                  <button type="button" onClick={resetDrill}>
                    清除
                  </button>
                </div>
              )}
              {module === 1 && (
                <div className="panel p20">
                  <Insights
                    indices={[5, 0, 7]}
                    stats={stats}
                    total={base.length}
                    active={focus.key}
                    pick={choose}
                  />
                </div>
              )}
              {module === 2 && (
                <div className="panel p20 stack">
                  {behavior.enabled && (
                    <Seg
                      options={['点击热力图', '滚动热力图', '鼠标移动', '异常点击', '入口与流向']}
                      aria="页面分析视图"
                      value={pageMode}
                      onChange={(v) => {
                        view(v);
                        selectGroup('');
                        resetDrill();
                      }}
                    />
                  )}
                  {behavior.enabled && pageMode === '异常点击' ? (
                    <ClickIssues visits={base} behavior={behavior} drill={drill} reset={resetDrill} />
                  ) : behavior.enabled && pageMode !== '入口与流向' ? (
                    <BehaviorPanel
                      mode={pageMode}
                      reset={resetDrill}
                      key={group + pageMode}
                      site={site}
                      data={behavior}
                      day={data.day}
                      visits={base}
                      initial={group}
                      drill={drill}
                    />
                  ) : (
                    <Insights
                      indices={[1, 2]}
                      stats={stats}
                      total={base.length}
                      active={focus.key}
                      pick={choose}
                    />
                  )}
                </div>
              )}
              {module === 3 && (
                <>
                  {behavior.enabled && (
                    <div className="row wrap">
                      <Seg
                        aria="转化分析视图"
                        options={['转化概览', '自定义漏斗', '表单字段']}
                        value={conversion}
                        onChange={(v) => {
                          convert(v);
                          resetDrill();
                        }}
                      />
                    </div>
                  )}
                  {behavior.enabled && conversion === '自定义漏斗' ? (
                    <CustomFunnel
                      key={site}
                      site={site}
                      reset={resetDrill}
                      visits={base}
                      behavior={behavior}
                      drill={drill}
                    />
                  ) : behavior.enabled && conversion === '表单字段' ? (
                    <FormMetrics reset={resetDrill} visits={base} behavior={behavior} drill={drill} />
                  ) : (
                    <VisitorConversion reset={resetDrill} visits={base} behavior={behavior} drill={drill} />
                  )}
                </>
              )}
              <VisitorHistory
                site={site}
                day={data.day}
                indices={module === 1 ? [0, 1, 2, 3, 7, 8, 9] : module === 2 ? [4, 5, 9] : [6, 9]}
                scope={filters}
              />
            </div>
          )}
          <div className="panel ga-details v3-list">
            {(linked || focus.key) && (
              <div className="vi-active">
                分析筛选 · {linked?.label || focus.label}（{filtered.length} 条）{' '}
                <button type="button" onClick={resetDrill}>
                  清除分析筛选
                </button>
              </div>
            )}
            {filters.wa && (
              <div className="vi-active" style={{ display: 'grid', gap: 8 }}>
                <div role="status">
                  <strong>WhatsApp · {data.day}</strong>　{filtered.length} 条会话　点击{' '}
                  {filtered.some((r) => r.waMinimum) ? '≥' : ''}
                  {filtered.reduce((n, r) => n + r.waCount, 0)} 次
                  <button type="button" style={{ marginLeft: 8 }} onClick={() => filter('wa', false)}>
                    取消 WhatsApp 筛选
                  </button>
                </div>
                {['countryLabel', 'source'].map((k) => {
                  const counts = new Map<string, number>();
                  for (const r of filtered) counts.set(r[k], (counts.get(r[k]) || 0) + 1);
                  return (
                    counts.size > 0 && (
                      <div key={k} className="row wrap">
                        <span>{options[k]}</span>
                        {[...counts]
                          .sort((a, b) => b[1] - a[1])
                          .map(([v, n]) => (
                            <button
                              type="button"
                              key={v}
                              aria-pressed={filters[k] === v}
                              className="motion-choice"
                              onClick={() => {
                                setFilters({ ...filters, [k]: filters[k] === v ? '' : v });
                                setLimit(100);
                              }}
                            >
                              {v}（{n}）{filters[k] === v ? ' ×' : ''}
                            </button>
                          ))}
                      </div>
                    )
                  );
                })}
                <div className="fine">
                  按会话统计，点击不代表询盘。≥
                  表示旧记录仅能确认最低次数。展开国家查看访问顺序，绿色标记为点击所在页面。
                </div>
              </div>
            )}
            <div className="ga-bar">
              <strong>
                {module === 0 ? '访客明细' : '对应访客'} · {filtered.length} 条会话
              </strong>
              {columns.widths && (
                <button type="button" className="bare visit-reset" onClick={() => columns.save(null)}>
                  恢复默认列宽
                </button>
              )}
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
                      邮箱入口及次数: r.email,
                      询价点击:
                        behavior.byPage.size &&
                        r.pages.some((p: Obj) => behavior.byPage.get(r.sid + ':' + p.id)?.targets)
                          ? behavior.quotes.get(r.sid) || 0
                          : '',
                      ...(filters.wa
                        ? {
                            WhatsApp点击: (r.waMinimum ? '≥' : '') + r.waCount,
                            点击页面: r.waPages.map((p: Obj) => p.path).join(' → '),
                          }
                        : {}),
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
                          <button
                            className="bare"
                            aria-expanded={open === r.sid}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(open === r.sid ? '' : r.sid);
                            }}
                          >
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
                          <span className="visit-device">
                            <DeviceIcon device={r.device} />
                            {r.device}
                          </span>
                          <div className="fine">{r.repeat == null ? '—' : r.repeat ? '回访' : '新访'}</div>
                        </td>
                        <td>
                          <span
                            title={evidence(r)}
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
                            {r.source}
                            {confidence(r) === '中' ? ' · 推测' : r.conflict ? ' · 冲突' : ''}
                          </span>
                          {r.host && (
                            <div
                              className="fine"
                              title={evidence(r)}
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                marginTop: 4,
                              }}
                            >
                              {r.host}
                            </div>
                          )}
                        </td>
                        <td>
                          <JourneyButton visit={r} show={() => setDetail(r.sid)} />
                          {behavior.links(r.sid)}
                        </td>
                        <td>
                          {r.pages.length} 页{' '}
                          {r.intent && (
                            <span className="ga-tag" title="高意向判定依据">
                              {r.contacts || behavior.quotes.has(r.sid)
                                ? '有联系'
                                : new Set(
                                      r.pages
                                        .filter((p: Obj) => p.path.includes('/products/'))
                                        .map((p: Obj) => p.path),
                                    ).size >= 2
                                  ? '浏览多款'
                                  : '可见 ≥3 分钟'}
                            </span>
                          )}
                          <div className="fine">{duration(r.seconds)}</div>
                          {r.warning && (
                            <span className="ga-tag" title={r.warning}>
                              {r.warning.startsWith('疑似探针') ? '疑似探针/监控流量' : '疑似机器人'}
                            </span>
                          )}
                        </td>
                        <td>
                          {r.contacts || (behavior.quotes.has(r.sid) ? null : '—')}
                          {r.email && <div className="fine">{r.email}</div>}
                          {behavior.quotes.has(r.sid) && (
                            <div className="fine">询价点击 {behavior.quotes.get(r.sid)} 次</div>
                          )}
                          {filters.wa && (
                            <div className="fine">
                              点击 {r.waMinimum ? '≥' : ''}
                              {r.waCount} 次<br />
                              首次在第 {r.pages.findIndex((page: Obj) => page.id === r.waPages[0].id) + 1} 页
                            </div>
                          )}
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
                                {i + 1}　{time(p.at)}　{p.path}　{duration(p.seconds)}　
                                {filters.wa && p.events.includes('WhatsApp') ? (
                                  <strong
                                    style={{
                                      background: '#dcfce7',
                                      color: '#166534',
                                      padding: '2px 6px',
                                      borderRadius: 4,
                                    }}
                                  >
                                    {p.events
                                      .map((event: string) =>
                                        event === 'WhatsApp'
                                          ? event + ' ' + (p.waClicks || '≥1') + ' 次'
                                          : event,
                                      )
                                      .join(' · ')}
                                  </strong>
                                ) : (
                                  p.events.join(' · ')
                                )}
                                {p.emailActions && <span className="fine"> · {emailSummary([p])}</span>}
                                {behavior.links(r.sid, p.id)}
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
