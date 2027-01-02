'use client';
import {NoteInbox,DueCount} from './note-inbox';
import { createPortal } from 'react-dom';
import { Command } from 'cmdk';
import { translate, useText } from './i18n';
import React, { useCallback, useEffect, useState, useRef, type ReactNode } from 'react';
import {
  Globe,
  Users,
  ChevronUp,
  ChevronLeft,
  ChevronDown,
  Settings,
  Megaphone,
  MessageSquare,
  Monitor,
  Sun,
  Moon,
  EyeOff,
  Eye,
  Languages,
  LogOut,
  Plus,
  LayoutDashboard,
  Clock,
  Sprout,
  Target,
  ArrowLeftRight,
  Activity,
  SearchCheck,
  StickyNote,
  FlaskConical,
  TrendingUp,
  ChartSpline,
  Search,
  Compass,
  Cloud,
  ShoppingBag,
  Download,
  Truck,
  Network,
  GitCompareArrows,
  Share2,
  Menu,
  X,
  RefreshCw,
  PanelLeft,
  Palette,
  Blocks,
  LayoutGrid,
  type LucideIcon,
} from 'lucide-react';
import {
  Work,
  clearReads,
  registeredSite,
  domain,
  request,
  useRead,
  usePref,
  readView,
  href,
  blankView,
  day,
  type View,
  type Obj,
  type Nav,
  type ContextType,
} from './data';
import { Busy, Btn, Problem, IconBtn, Favicon, Seg, Modal, Ext, Empty, useOutside } from './ui';
import { Portfolio, Team } from './portfolio';
import { Report, Overlay } from './reports';
type Section = [string, string, LucideIcon];
export const sections: [string, Section[]][] = [
  ['', [['', 'GSC', LayoutDashboard]]],
  [
    '洞察',
    [
      ['action_center','行动中心',Target],
      ['content_decay', '内容衰退', Clock],
      ['new_pages', '新晋页面', Sprout],
      ['striking', '排名机会', Target],
      ['cannibal', '蚕食检测', ArrowLeftRight],
      ['google_updates', 'Google 更新影响', Activity],
      ['indexing', '索引情况', SearchCheck],
      ['notes', '笔记', StickyNote],
      ['ab_tests', 'A/B 测试', FlaskConical],
    ],
  ],
  [
    '分组',
    [
      ['rank_tracking', '排名追踪', TrendingUp],
      ['url_grouping', '语言分析', Globe],
      ['preset_trends', '分组趋势', ChartSpline],
    ],
  ],
  [
    '平台',
    [
      ['bing', 'Bing', Search],
      ['yandex', 'Yandex', Compass],
      ['ga4', 'Google Analytics', ChartSpline],
      ['visitors', '访客分析', Activity],
      ['cloudflare', 'Cloudflare', Cloud],
      ['gmc', 'Merchant Center', ShoppingBag],
    ],
  ],
  [
    '工具',
    [
      ['export', '导出数据', Download],
      ['migration', '网站迁移', Truck],
      ['topic-graph', '主题图谱', Network],
      ['versus-graph', '对比图谱', GitCompareArrows],
    ],
  ],
];
export const tabName = (tab: string) =>
  sections.flatMap((g) => g[1]).find((s) => s[0] === tab)?.[1] ||
  (
    { teams: '团队管理', settings_general: '设置', tools: 'MCP 工具', portfolio: '跨站分析' } as Record<
      string,
      string
    >
  )[tab] ||
  '站点';
import { BrandMark } from '../public/brand';
import { OnSiteTasks } from './rotation';
import { Reader } from './reader';
import { propertyFor } from './settings-tools';
import { calendarMonths } from './monthly';
import { grantId, openAccount, activeAccount, loadData } from './data';
import { useGscClock } from './gsc-view';
export default function Console() {
  const [ref, set] = useState<string | null>(null);
  useEffect(() => {
    const update = () => set(grantId());
    update();
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  if (ref === null)
    return (
      <div className="sign-screen">
        <img alt="Search Console Studio" width={104} src="/wordmark.svg" />
        <div className="loadline" />
      </div>
    );
  return ref ? <Reader key={ref} id={ref} /> : <PrivateConsole />;
}
function PrivateConsole() {
  const [view, setV] = useState<View>(blankView),
    [ready, readySet] = useState(false),
    [revision, setRev] = useState(0),
    [popup, select] = useState<{ type: string; val: any } | null>(null),
    [flash, show] = useState(''),
    [openMenu, setOpen] = useState(false),
    [switcher, switchOpen] = useState(false),
    [account, openAcc] = useState(false);
  const timer = useRef<any>(null);
  const main = useRef<HTMLElement>(null);
  const [session, setSession] = useState<Obj>({}),
    [err, setErr] = useState(''),
    [prefs, setPrefs] = useState<Obj>({});
  const user = session.user;
  const notify = useCallback((s: string) => {
    clearTimeout(timer.current);
    show(s);
    timer.current = setTimeout(() => show(''), 4000);
  }, []);
  const detail = useCallback((type: string, val: any) => {
    select(type ? { type, val } : null);
  }, []);
  const [attempt, again] = useState(0);
  useEffect(() => {
    let off = false;
    readySet(true);
    setV(readView());
    request('session')
      .then((user) => {
        if (!off) {
          const first = readView();
          if (
            user.independent &&
            !user.reader &&
            !grantId() &&
            first.site &&
            registeredSite(first.site) &&
            (user.account || '') === activeAccount()
          ) {
            // Enter the normal deduplication queue before sidebar effects and secondary panels.
            const site = first.site;
            if (first.tab === 'content_decay') {
              const months = calendarMonths(day(0));
              for (const i of [8, 4, 0])
                void loadData('@month-pack', {
                  site,
                  type: first.type,
                  months: months.slice(i, i + 4),
                }).catch(() => {});
              void loadData('@baseline', { kind: 'history', site }).catch(() => {});
            } else if (
              !first.tab &&
              !first.start &&
              !first.end &&
              !first.filters.length &&
              first.days === 28 &&
              first.type === 'web' &&
              first.compare === 'previous'
            ) {
              void loadData('get_topic_clusters', {
                site_url: site,
                days: 28,
                search_type: first.type,
                include_queries: true,
                unclustered_limit: 50,
              }).catch(() => {});
            }
          }
          setSession({ user });
          setErr('');
        }
      })
      .catch((e) => {
        if (!off) {
          setSession({ code: e.status });
          setErr(e.message);
        }
      });
    const pop = (e: PopStateEvent) => {
      const urlView = readView();
      const prior = e.state?.noteView;
      setV(prior?.noteCompare && prior.site === urlView.site && prior.tab === '' ? prior : urlView);
      select(null);
      setOpen(false);
      switchOpen(false);
      openAcc(false);
    };
    window.addEventListener('popstate', pop);
    return () => {
      off = true;
      window.removeEventListener('popstate', pop);
    };
  }, [attempt]);
  const profilePref = usePref<Obj>('profile', {}, !!user);
  const profile = {
    theme: 'light',
    layout: 'left',
    lang: 'zh',
    ...user?.bootstrap,
    ...profilePref.value,
    ...prefs,
  };
  const setProfile = (changes: Obj) => {
    const value = { ...profilePref.value, ...prefs, ...changes };
    setPrefs(value);
    profilePref.save(value).catch((e) => notify(e.message));
  };
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        profile.theme === 'auto' ? (media.matches ? 'dark' : 'light') : profile.theme;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [profile.theme]);
  useEffect(() => {
    document.body.classList.toggle('privacy', !!profile.privacy);
    document.documentElement.lang = profile.lang === 'en' ? 'en' : 'zh-CN';
    return () => document.body.classList.remove('privacy');
  }, [profile.privacy, profile.lang]);
  const t = (s: string) => (profile.lang === 'en' ? translate(s) : s);
  const nav: Nav = useCallback(
    (changes, replace = false) => {
      const next = {
        ...(changes.site !== undefined && changes.site !== view.site ? blankView : view),
        ...changes,
      };
      if (next.tab === 'bing' && !next.start && !next.end && (view.tab !== 'bing' || view.site !== next.site) && next.days === 28) next.days = 30;
      if (view.tab === 'bing' && next.tab !== 'bing' && next.days === 30 && !next.start && !('days' in changes)) next.days = 28;
      delete next.gsc;
      if (next.tab || ('start' in changes && !changes.live) || changes.noteCompare || changes.update) delete next.live;
      if (next.tab || next.live) delete next.finalOnly;
      if (next.live !== '24h' && next.compare === 'week') next.compare = 'previous';
      if (
        next.update &&
        !changes.update &&
        ['start', 'end', 'compare', 'days', 'prevStart', 'prevEnd'].some(
          (prop) => prop in changes && (changes as Obj)[prop] !== (view as Obj)[prop],
        )
      )
        delete next.update;
      if (
        next.noteCompare &&
        !changes.noteCompare &&
        ['start', 'end', 'days', 'compare', 'prevStart', 'prevEnd', 'type', 'tab', 'filters', 'update'].some(
          (key) => key in changes && (changes as Obj)[key] !== (view as Obj)[key],
        )
      )
        delete next.noteCompare;
      if (next.site !== view.site || next.tab !== view.tab) main.current?.scrollTo(0, 0);
      const url = next.noteCompare
        ? href({ site: next.site })
        : next.tab === 'teams'
          ? '/app?view=teams'
          : href(next);
      if (url !== location.pathname + location.search || !!next.noteCompare || !!view.noteCompare)
        history[replace ? 'replaceState' : 'pushState'](next.noteCompare ? { noteView: next } : {}, '', url);
      setV(next);
      select(null);
      setOpen(false);
      switchOpen(false);
      openAcc(false);
    },
    [view],
  );
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(localStorage.getItem('studio.sidebar.compact') === '1'); }
    catch { /* Storage is optional in private browsing. */ }
  }, []);
  const toggleSidebar = useCallback(() => {
    setCompact(!compact);
    try { localStorage.setItem('studio.sidebar.compact', compact ? '0' : '1'); }
    catch { /* Keep the in-memory preference. */ }
  }, [compact]);
  const refresh = useCallback(() => {
    clearReads(true);
    setRev((v) => v + 1);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' &&
        !e.defaultPrevented && !e.isComposing && profile.layout !== 'top' &&
        window.matchMedia('(min-width: 768px)').matches &&
        !(e.target instanceof HTMLElement && (e.target.isContentEditable ||
          e.target.closest('input,textarea,select,[role="textbox"]'))) &&
        !document.querySelector('.shade,dialog[open]')
      ) {
        e.preventDefault();
        if (!e.repeat) toggleSidebar();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (view.site) switchOpen((s) => !s);
        else {
          const search = document.querySelector<HTMLInputElement>('[data-site-search]');
          if (search) {
            search.focus();
            search.select();
          } else switchOpen(true);
        }
      }
      if (e.key === 'Escape' && !document.querySelector('.shade')) {
        setOpen(false);
        switchOpen(false);
        openAcc(false);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [view.site, profile.layout, toggleSidebar]);
  useEffect(() => {
    document.title = view.site
      ? t(tabName(view.tab)) + ' · ' + domain(view.site) + ' · Search Console Studio'
      : 'Search Console Studio';
  }, [view.site, view.tab, profile.lang]);
  const sitesState = useRead('list_sites', {}, !!user);
  const sites: string[] = (sitesState.data?.sites || []).map((r: any) => r.site_url || r);
  const navigation = React.useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navigation.current;
    if (!nav || profile.layout !== 'top') return;
    const showSelected = () => {
      const el = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!el || nav.scrollWidth <= nav.clientWidth) return;
      const item = el.getBoundingClientRect(),
        box = nav.getBoundingClientRect();
      if (item.left < box.left || item.right > box.right)
        nav.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
    };
    const wheel = (e: WheelEvent) => {
      if (
        e.ctrlKey ||
        e.shiftKey ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ||
        nav.scrollWidth <= nav.clientWidth
      )
        return;
      e.preventDefault();
      nav.scrollLeft += e.deltaY;
    };
    const observer = new ResizeObserver(showSelected);
    observer.observe(nav);
    showSelected();
    nav.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      nav.removeEventListener('wheel', wheel);
    };
  }, [profile.lang, profile.layout, view.tab, view.site, user?.email, sites.length]);
  useEffect(() => {
    if (!sitesState.data) return;
    if (new URLSearchParams(location.search).get('view') === 'feedback') {
      history.replaceState({}, '', '/app');
      detail('feedback', null);
      return;
    }
    if (!location.hash.startsWith('#analyze=')) return;
    const url = new URLSearchParams(location.hash.slice(1)).get('analyze') || '';
    const site = propertyFor(sites, url);
    history.replaceState({}, '', location.pathname + location.search);
    if (!site) {
      notify('当前网址不在已授权的站点内。');
      return;
    }
    nav({ site, tab: '' }, true);
    detail('page', url);
  }, [sitesState.data]);
  const useGoogle = !!user && !user.reader && !user.bootstrap?.demo && !grantId() &&
    !view.tab && !!view.site && sites.includes(view.site);
  const clock = useGscClock(view, useGoogle, revision);
  const ctx: ContextType = {
    ...view,
    live: useGoogle ? view.live : undefined,
    gscClock: useGoogle ? clock : undefined,
    gsc: useGoogle && !clock.data?.fallback ? clock.data || undefined : undefined,
    profile,
    user,
    sites,
    setProfile,
    nav,
    refresh,
    notify,
    detail,
    revision,
  };
  if (err)
    return (
      <div className="sign-screen">
        <img src="/wordmark.svg" width="120" alt="Search Console Studio" />
        <h2>{err}</h2>
        {activeAccount() && <Btn onClick={() => openAccount('')}>{t('切换到主账号')}</Btn>}
        {session.code === 401 ? (
          <a
            target="_top"
            className="btn primary"
            href={'/login?return_to=' + encodeURIComponent(href(view))}
          >
            登录工作台
          </a>
        ) : (
          <Btn
            onClick={() => {
              setErr('');
              again((x) => x + 1);
            }}
          >
            重试
          </Btn>
        )}
      </div>
    );
  if (!ready || !user)
    return (
      <div className="sign-screen">
        <img alt="Search Console Studio" width={104} src="/wordmark.svg" />
        <div className="loadline" />
      </div>
    );
  const meta = !view.site
    ? ([
        [
          '',
          [
            ['', '站点', Globe],
            ['teams', '团队管理', Users],
          ],
        ],
      ] as [string, Section[]][])
    : sections;
  const logo = (
    <button className="word" data-hint="Search Console Studio" aria-label="Search Console Studio" onClick={() => nav({ ...blankView })}>
      <BrandMark />
    </button>
  );
  const toggleLabel = profile.lang === 'en'
    ? (compact ? 'Expand sidebar' : 'Collapse sidebar')
    : (compact ? '展开侧边栏' : '折叠侧边栏');
  const selection = !!view.site;
  return (
    <Work.Provider value={ctx}><NoteInbox>
      {!user?.bootstrap?.demo && sites.includes(ctx.site) && <OnSiteTasks site={ctx.site} />}
      <div
        className={'workspace ' + (profile.layout === 'top' ? 'nav-top ' : compact ? 'nav-compact ' : '') + (openMenu ? 'nav-open' : '')}
      >
        {openMenu && <div className="drawer-mask" onClick={() => setOpen(false)} />}
        <aside className="sidebar">
          <div className="brand-row">
            {logo}
            {user?.bootstrap?.demo && <span className="demo-flag">演示</span>}
            <button type="button" className="sidebar-toggle" aria-label={toggleLabel}
              aria-expanded={!compact} aria-controls="studio-nav" aria-keyshortcuts="Meta+B Control+B"
              data-hint={toggleLabel + ' (⌘B / Ctrl+B)'} title={compact ? undefined : toggleLabel + ' (⌘B / Ctrl+B)'} onClick={toggleSidebar}>
              <ChevronLeft size={17} />
            </button>
            <IconBtn className="mobile" title="关闭导航" onClick={() => setOpen(false)}>
              <X />
            </IconBtn>
          </div>
          <nav id="studio-nav" ref={navigation} aria-label={t('站点导航')}>
            {meta.map(([group, items]) => (
              <div key={group} className="nav-group">
                {group && <div className="nav-cat">{t(group)}</div>}
                {items.map(([tab, name, Icon]) => {
                  const cls = 'navlink ' + (tab === view.tab ? 'on' : '');
                  if (tab.endsWith('-graph'))
                    return (
                      <a
                        className={cls} data-hint={t(name)}
                        key={tab}
                        href={'/tools/' + tab + '/'}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Icon />
                        <span className="sidebar-name">{t(name)}</span>
                      </a>
                    );
                  return (
                    <button
                      key={tab}
                      aria-current={tab === view.tab ? 'page' : undefined}
                      className={cls} data-hint={t(name)}
                      onClick={() => nav({ tab })}
                    >
                      <Icon />
                      <span className="sidebar-name">{t(name)}</span>
                      {tab === 'notes' && sites.includes(view.site) && <DueCount/>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          {compact && profile.layout !== 'top' && <SidebarHint key={profile.lang + view.tab} />}
          <Account ctx={ctx} open={account} set={openAcc} />
        </aside>
        <div className="desk">
          {selection ||
          view.tab === 'settings_general' ||
          view.tab === 'tools' ||
          view.tab === 'portfolio' ? (
            <div className="topbar">
              <IconBtn className="mobile" title="导航" onClick={() => setOpen(true)}>
                <Menu />
              </IconBtn>
              {selection ? (
                <Switcher ctx={ctx} open={switcher} set={switchOpen} />
              ) : (
                <button className="bare" onClick={() => nav(blankView)}>
                  <Globe />
                  {t('站点')}
                </button>
              )}
              {![
                'settings_general',
                'tools',
                'portfolio',
                'google_updates',
                'bing',
                'yandex',
                'ga4','action_center',
                'visitors',
                'gmc',
                'cloudflare',
                'notes',
                'ab_tests',
                'migration',
                'export',
              ].includes(view.tab) && (
                <Btn
                  sm
                  className="right share"
                  disabled={!!ctx.live}
                  title={t(ctx.live ? '小时数据暂不支持分享' : '分享')}
                  icon={<Share2 />}
                  onClick={() => detail('share', null)}
                >
                  {t('分享')}
                </Btn>
              )}
            </div>
          ) : (
            <div className="mobile page-bar">
              <IconBtn title="导航" onClick={() => setOpen(true)}>
                <Menu />
              </IconBtn>
              {logo}
            </div>
          )}
          <main ref={main} className={selection ? 'report-area' : 'sites-area'}>
            {profilePref.error && <Problem message={profilePref.error} />}
            {view.tab === 'settings_general' ? (
              <Boundary key={view.site + 'settings'}>
                <div className="report-inner">
                  <Report />
                </div>
              </Boundary>
            ) : sitesState.error ? (
              <>
                <Problem message={sitesState.error} retry={sitesState.retry} />
                <a className="btn" href="/app?tab=settings_general&section=data">
                  {t('打开数据中心')}
                </a>
              </>
            ) : sitesState.loading ? (
              <Busy />
            ) : selection && !sites.includes(view.site) ? (
              <Empty title="当前账号没有这个站点的权限">
                <Btn onClick={() => nav({ ...blankView })}>{t('返回站点')}</Btn>
              </Empty>
            ) : (
              <Boundary key={view.site + '/' + view.tab + '/' + revision}>
                {!view.site && !view.tab ? (
                  <Portfolio />
                ) : view.tab === 'teams' ? (
                  <Team />
                ) : (
                  <div className="report-inner">
                    <Report />
                  </div>
                )}
              </Boundary>
            )}
          </main>
        </div>
        {popup && (
          <Boundary key={popup.type} modalClose={() => select(null)}>
            <Overlay type={popup.type} value={popup.val} close={() => select(null)} />
          </Boundary>
        )}
        {flash && (
          <div className="toast" role="status">
            {t(flash)}
          </div>
        )}
      </div>
    </NoteInbox></Work.Provider>
  );
}
function Switcher({ ctx: w, open, set }: { ctx: ContextType; open: boolean; set: (x: boolean) => void }) {
  const tx = useText();
  const ref = useOutside(open, () => set(false));
  const switchTo = (site: string) => {
    set(false);
    if (site !== w.site) w.nav({ site, tab: w.tab === 'settings_general' ? '' : w.tab });
  };
  return (
    <div className="relative wide site-jump" ref={ref}>
      <Btn
        title={domain(w.site)}
        aria-label={domain(w.site)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="switcher"
        onClick={() => set(!open)}
      >
        <Favicon key={w.site} site={w.site} />
        <b className="clip sensitive">{domain(w.site)}</b>
        <kbd className="fine">⌘K</kbd>
        <ChevronDown />
      </Btn>
      {open && (
        <Command
          className="jump-list"
          label={tx('搜索站点…')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              set(false);
              ref.current?.querySelector('button')?.focus();
            }
          }}
        >
          <div className="jump-input">
            <Search size={16} aria-hidden="true" />
            <Command.Input autoFocus placeholder={tx('搜索站点…')} aria-label={tx('搜索站点…')} />
          </div>
          <Command.List className="jump-options">
            <Command.Empty className="jump-empty">{tx('没有匹配的站点')}</Command.Empty>
            {w.sites.map((s) => (
              <Command.Item
                className="jump-site"
                key={s}
                value={s}
                aria-current={s === w.site ? 'true' : undefined}
                onSelect={() => switchTo(s)}
              >
                <Favicon site={s} />
                <span className="sensitive">{s}</span>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      )}
    </div>
  );
}
// Keep the hint outside the scroll container so it cannot clip long labels.
function SidebarHint() {
  const [hint, setHint] = useState<{ text: string; top: number } | null>(null);
  useEffect(() => {
    const nav = document.getElementById('studio-nav');
    const sidebar = nav?.closest('aside');
    if (!nav || !sidebar) return;
    let scrollAtShow = nav.scrollTop;
    const hide = () => setHint(null);
    const show = (event: Event) => {
      if (!window.matchMedia('(min-width: 768px)').matches ||
          (event instanceof PointerEvent && event.pointerType === 'touch')) return;
      const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-hint]') : null;
      if (!item || (event.type === 'focusin' && !item.matches(':focus-visible'))) return;
      const box = item.getBoundingClientRect();
      scrollAtShow = nav.scrollTop;
      setHint({ text: item.dataset.hint!, top: Math.max(22, Math.min(innerHeight - 22, box.top + box.height / 2)) });
    };
    const leave = (event: PointerEvent) => {
      const item = event.target instanceof Element && event.target.closest('[data-hint]');
      if (item && (!(event.relatedTarget instanceof Node) || !item.contains(event.relatedTarget))) hide();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    const controller = new AbortController();
    const { signal } = controller;
    sidebar.addEventListener('pointerover', show, { signal });
    sidebar.addEventListener('pointerout', leave, { signal });
    sidebar.addEventListener('focusin', show, { signal });
    sidebar.addEventListener('focusout', hide, { signal });
    sidebar.addEventListener('click', hide, { signal });
    // A queued scroll from bringing a new item into view must not hide its fresh hint.
    nav.addEventListener('scroll', () => { if (nav.scrollTop !== scrollAtShow) hide(); }, { signal });
    window.addEventListener('resize', hide, { signal });
    window.addEventListener('blur', hide, { signal });
    document.addEventListener('keydown', escape, { signal });
    return () => controller.abort();
  }, []);
  return hint && createPortal(
    <div role="tooltip" className="studio-nav-hint" style={{ top: hint.top }}>{hint.text}</div>,
    document.body,
  );
}

function Account({ ctx: w, open, set }: { ctx: ContextType; open: boolean; set: (v: boolean) => void }) {
  const tx = useText();
  const r = useOutside(open, () => set(false)),
    p = w.profile;
  const name = w.user.accountName || p.display || w.user.name,
    email = w.user.email;
  const who = (
    <div className="grow sensitive">
      <div className="clip medium">{name}</div>
      <div className="clip fine">{email}</div>
    </div>
  );
  const zh = p.lang !== 'en';
  const items: [string, LucideIcon, () => void][] = [
    [
      zh ? '数据中心' : 'Data center',
      Globe,
      () =>
        location.assign(
          '/app?tab=settings_general&section=data' + (w.site ? '&site=' + encodeURIComponent(w.site) : ''),
        ),
    ],
    [zh ? '设置' : 'Settings', Settings, () => w.nav({ tab: 'settings_general' })],
    ['MCP ' + (zh ? '工具' : 'tools'), Blocks, () => w.nav({ tab: 'tools' })],
    [zh ? '跨站分析' : 'Portfolio', LayoutGrid, () => w.nav({ site: '', tab: 'portfolio' })],
    [
      zh ? '刷新数据' : 'Refresh',
      RefreshCw,
      () => {
        set(false);
        w.refresh();
      },
    ],
  ];
  return (
    <div ref={r} className="account-box">
      <button className="account" data-hint={zh ? '账户菜单' : 'Account menu'} aria-expanded={open} onClick={() => set(!open)}>
        <span className="avatar">
          {name[0]?.toUpperCase()}
          {w.user.bootstrap?.avatar?.startsWith('https://lh3.googleusercontent.com/') && (
            <img
              alt=""
              referrerPolicy="no-referrer"
              src={w.user.bootstrap.avatar}
              onError={(e) => (e.currentTarget.hidden = true)}
            />
          )}
        </span>
        {who}
        <ChevronUp size={14} />
      </button>
      {open && (
        <div className="menu settings-menu">
          <div className="p12">{who}</div>
          <hr />
          {items.map(([name, Icon, action]) => (
            <button key={name} className="menuitem" onClick={action}>
              <Icon />
              {name}
            </button>
          ))}
          <button
            className="menuitem"
            onClick={() => {
              set(false);
              w.nav({ ...blankView, tab: 'changelog' });
            }}
          >
            <Megaphone />
            {zh ? tx('更新日志') : 'Changelog'}
          </button>
          <button
            className="menuitem"
            onClick={() => {
              set(false);
              w.detail('feedback', null);
            }}
          >
            <MessageSquare />
            {zh ? tx('联系与反馈') : 'Feedback'}
          </button>
          <hr />
          <div className="menuitem">
            <Palette />
            {zh ? tx('外观') : 'Theme'}
            <Seg
              small
              className="right"
              options={[
                ['auto', <Monitor key="auto" aria-label={tx('跟随系统')} />],
                ['light', <Sun key="l" aria-label={tx('浅色')} />],
                ['dark', <Moon key="d" aria-label={tx('深色')} />],
              ]}
              value={p.theme}
              onChange={(theme) => w.setProfile({ theme })}
            />
          </div>
          <div className="menuitem">
            <PanelLeft />
            {zh ? tx('导航位置') : 'Navigation'}
            <Seg
              className="right"
              small
              options={[
                ['left', zh ? '左侧' : 'Left'],
                ['top', zh ? '顶部' : 'Top'],
              ]}
              value={p.layout}
              onChange={(layout) => w.setProfile({ layout })}
            />
          </div>
          <button
            className="menuitem"
            role="switch"
            aria-checked={!!p.privacy}
            onClick={() => w.setProfile({ privacy: !p.privacy })}
          >
            <EyeOff />
            {zh ? tx('隐私模式') : 'Privacy mode'}
            <i className={'switch right ' + (p.privacy ? 'on' : '')} />
          </button>
          <button className="menuitem" onClick={() => w.setProfile({ lang: zh ? 'en' : 'zh' })}>
            <Languages />
            {zh ? tx('语言') : 'Language'}
            <span className="right">{zh ? tx('中文') : 'English'}</span>
          </button>
          <hr />
          <button
            className="menuitem"
            onClick={() => {
              set(false);
              w.detail('accounts', null);
            }}
          >
            <Plus />
            {zh ? tx(w.user.account ? '切换账号' : '添加账号') : 'Add account'}
          </button>
          <a className="menuitem" target="_top" href="/logout">
            <LogOut />
            {zh ? tx('退出登录') : 'Sign out'}
          </a>
        </div>
      )}
    </div>
  );
}
export class Boundary extends React.Component<
  { children: ReactNode; modalClose?: () => void },
  { issue: boolean }
> {
  state = { issue: false };
  static getDerivedStateFromError() {
    return { issue: true };
  }
  render() {
    return this.state.issue ? (
      <Problem
        message="显示这份数据时出现问题。"
        retry={this.props.modalClose || (() => location.reload())}
      />
    ) : (
      this.props.children
    );
  }
}
