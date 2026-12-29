'use client';
import React, { useEffect, useState, useRef } from 'react';
import { Calendar, Eye, Users, Menu, X, StickyNote, RefreshCw, Languages } from 'lucide-react';
import { BrandMark } from '../public/brand';
import {
  Work,
  useAsync,
  useRead,
  clearReads,
  request,
  errorText,
  readView,
  domain,
  day,
  type ContextType,
  type View,
  type Obj,
} from './data';
import { Btn, IconBtn, Busy, Problem, Wait } from './ui';
import { Board } from './team';
import { sections, Boundary } from './workspace';
import { Overlay, Report } from './reports';
import { CardReport, ReportActions, encLabel } from './share';
import { unlock } from '@/lib/seo/seal';
import { useText, translate } from './i18n';

export function Reader({ id }: { id: string }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [rev, refresh] = useState(0);
  const a = useAsync('reader-' + id + rev, async () => {
    const res = await request('reader', { action: 'open', id });
    if (res.kind !== 'snapshot') return res;
    try {
      const report = await unlock(
        res.sealed,
        new URLSearchParams(location.hash.slice(1)).get('k') || '',
        encLabel,
      );
      if (!report?.site || !report.parts) throw Error();
      return { kind: 'snapshot', report, until: res.until };
    } catch {
      throw Error('无法解密这份快照，请用包含密钥的完整链接打开。');
    }
  });
  useEffect(() => {
    const reload = () => {
      clearReads();
      refresh((n) => n + 1);
    };
    window.addEventListener('hashchange', reload);
    return () => {
      clearReads();
      window.removeEventListener('hashchange', reload);
    };
  }, []);
  const g = a.data;
  useEffect(() => {
    if (!g?.until) return;
    const expire = setTimeout(
      () => {
        clearReads();
        refresh((n) => n + 1);
      },
      Math.max(10, Math.min(g.until - Date.now() + 100, 2147483000)),
    );
    return () => clearTimeout(expire);
  }, [g]);
  async function accept() {
    wait(true);
    fail('');
    try {
      await request('reader', { action: 'accept', id, confirmed: true });
      refresh((n) => n + 1);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  if (a.error)
    return (
      <div className="sign-screen">
        <img src="/wordmark.svg" width={104} alt="Search Console Studio" />
        <Problem message={a.error} retry={a.retry} />
      </div>
    );
  if (a.loading || !g)
    return (
      <div className="sign-screen">
        <Busy />
      </div>
    );
  if (g.invite)
    return (
      <div className="sign-screen">
        <section className="panel p20 stack read-invite">
          <Users />
          <h2>加入 {g.team}</h2>
          <p>接受邀请后可以查看下列站点的数据{g.role === 'contributor' ? '，并添加团队笔记' : ''}。</p>
          {g.sites.map((s: string) => (
            <span key={s} className="break">
              {domain(s)}
            </span>
          ))}
          <Btn primary disabled={busy} onClick={accept}>
            接受邀请
          </Btn>
          {error && <Problem message={error} />}
        </section>
      </div>
    );
  if (g.kind === 'snapshot')
    return (
      <div className="read-paper">
        <ReportActions />
        <Boundary>
          <CardReport report={g.report} />
        </Boundary>
      </div>
    );
  return <Browse id={id} g={g} />;
}

function SharedNotes({ id, g, site }: { id: string; g: Obj; site: string }) {
  const shared = useRead('get_notes', { site_url: site, limit: 500 });
  const tx = useText();
  return (
    <div className="stack">
      <h2>{tx('团队笔记')}</h2>
      <Board invite={id} team={g.team} site={site} canWrite={g.role === 'contributor'} />
      <Wait state={shared}>
        {shared.data?.notes?.map((n: Obj, i: number) => (
          <article key={i} className="panel p16 stack tight">
            <b className="break">{n.title}</b>
            <p className="break">{n.description}</p>
            <small>{n.date}</small>
          </article>
        ))}
      </Wait>
    </div>
  );
}
const safe = [
  '',
  'content_decay',
  'new_pages',
  'striking',
  'cannibal',
  'google_updates',
  'rank_tracking',
  'url_grouping',
  'preset_trends',
];
function Browse({ id, g }: { id: string; g: Obj }) {
  const team = g.kind === 'team';
  const list = team ? [...safe, 'bing', 'yandex', 'cloudflare', 'gmc', 'notes', 'ab_tests'] : safe;
  const [view, set] = useState<View>(() => {
    const v = readView(g.path ? new URL(g.path, location.origin).search : '');
    return {
      ...v,
      site: g.sites[0],
      tab: list.includes(v.tab) ? v.tab : '',
      ...(!team && (!v.end || v.end > g.asOf) ? { start: day(1 - v.days, g.asOf), end: g.asOf } : {}),
    };
  });
  const [drawer, open] = useState(false),
    [popup, pop] = useState<Obj | null>(null),
    [revision, reload] = useState(0);
  const [flash, say] = useState(''),
    [lang, change] = useState('zh');
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!flash) return;
    const x = setTimeout(() => say(''), 2600);
    return () => clearTimeout(x);
  }, [flash]);
  const tx = lang === 'zh' ? (s: string) => s : translate;
  const w: ContextType = {
    ...view,
    sites: g.sites,
    profile: { lang },
    user: { reader: true, asOf: team ? '' : g.asOf },
    setProfile: () => {},
    revision,
    notify: say,
    refresh: () => {
      clearReads();
      reload((n) => n + 1);
    },
    detail: (type, val) => {
      if (['query', 'page', 'row', 'clusterView'].includes(type)) pop({ type, val });
      else say(tx('当前报告为只读'));
    },
    nav: (next) => {
      const v = { ...view, ...next };
      if (!g.sites.includes(v.site) || !list.includes(v.tab)) {
        say(tx('当前报告为只读'));
        return;
      }
      if (!team && next.end && next.end > g.asOf) {
        say(tx('数据截至') + ' ' + g.asOf);
        return;
      }
      if (!team && (!v.start || !v.end)) {
        v.start = day(1 - v.days, g.asOf);
        v.end = g.asOf;
      }
      if (view.site !== v.site || view.tab !== v.tab) main.current?.scrollTo(0, 0);
      set(v);
      open(false);
      pop(null);
    },
  };
  if (!w.site) return <Problem message="当前没有已分配的站点。" />;
  return (
    <Work.Provider value={w}>
      <div className={'workspace reader ' + (drawer ? 'nav-open' : '')}>
        {drawer && <div className="drawer-mask" onClick={() => open(false)} />}
        <aside className="sidebar">
          <div className="brand-row">
            <button className="word" onClick={() => w.nav({ tab: '' })}>
              <BrandMark />
            </button>
            <IconBtn title={tx('关闭导航')} className="mobile" onClick={() => open(false)}>
              <X />
            </IconBtn>
          </div>
          <nav aria-label={tx('站点导航')}>
            {sections.map(([label, items]) => {
              const allowed = items.filter(([tab]) => list.includes(tab));
              return !allowed.length ? null : (
                <div className="nav-group" key={label}>
                  {label && <div className="nav-cat">{tx(label)}</div>}
                  {allowed.map(([tab, name, Icon]) => (
                    <button
                      key={tab}
                      className={'navlink ' + (view.tab === tab ? 'on' : '')}
                      onClick={() => w.nav({ tab })}
                    >
                      <Icon />
                      {tx(name)}
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>
          <div className="p16 fine row">
            {team ? <Users size={15} /> : <Eye size={15} />}
            <span className="clip">{g.team || tx('只读报告')}</span>
            <IconBtn
              className="right"
              title="中文 / English"
              onClick={() => change(lang === 'zh' ? 'en' : 'zh')}
            >
              <Languages />
            </IconBtn>
          </div>
        </aside>
        <div className="desk">
          <div className="topbar">
            <IconBtn title={tx('导航')} className="mobile" onClick={() => open(true)}>
              <Menu />
            </IconBtn>
            {g.sites.length === 1 ? (
              <b className="clip">{domain(w.site)}</b>
            ) : (
              <select
                aria-label={tx('站点')}
                className="textctl"
                value={w.site}
                onChange={(e) => w.nav({ site: e.target.value, filters: [] })}
              >
                {g.sites.map((s: string) => (
                  <option key={s} value={s}>
                    {domain(s)}
                  </option>
                ))}
              </select>
            )}
            {!team && (
              <small className="right">
                {tx('数据截至')} {g.asOf}
              </small>
            )}
            <IconBtn title={tx('刷新')} onClick={w.refresh}>
              <RefreshCw />
            </IconBtn>
          </div>
          <main className="report-area" ref={main}>
            <div className="report-inner">
              <Boundary key={w.site + w.tab + revision}>
                {w.tab === 'notes' ? <SharedNotes g={g} site={w.site} id={id} /> : <Report />}
              </Boundary>
            </div>
          </main>
        </div>
        {popup && (
          <Boundary modalClose={() => pop(null)}>
            <Overlay type={popup.type} value={popup.val} close={() => pop(null)} />
          </Boundary>
        )}
        {flash && (
          <div className="toast" role="status">
            {flash}
          </div>
        )}
      </div>
    </Work.Provider>
  );
}
