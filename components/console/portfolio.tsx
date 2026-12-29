'use client';
import { useText } from './i18n';
import React, { useMemo, useState } from 'react';
import { Pin, Tag, MousePointerClick, Eye, ChevronDown, Search, X, Check, Plus } from 'lucide-react';
import {
  useWork,
  useRead,
  useUpdates,
  loadData,
  useAsync,
  href,
  compact,
  change,
  byDay,
  num,
  day,
  type Obj,
} from './data';
import { Arrow, Btn, Favicon, IconBtn, Modal, Problem, Seg, Empty, useOutside } from './ui';
import { Chart, Google } from './chart';
import { rolloutWindow, rolloutSeries } from '../../lib/seo/compare';
import { sortPortfolio, siteTagLimit, tagLength, tagChoices, toggleSiteTag } from './portfolio-model';
type Update = { name: string; start: string; end: string; custom?: boolean };
const mmdd = (date: string) => date.slice(5, 10).replace('-', '/');
const roundedDelta = (n: number | null) => (n == null ? null : Math.round(n));
export function Portfolio() {
  const tx = useText();
  const w = useWork();
  const [search, setQ] = useState(''),
    [sort, setSort] = useState('default'),
    [date, setDate] = useState<Update | null>(null);
  const [tag, setTag] = useState('');
  const [open, set] = useState(false);
  const ref = useOutside(open, () => set(false)),
    updates = useUpdates();
  const [range, setRange] = useState(false),
    [from, fromDate] = useState(day(-30)),
    [to, toDate] = useState(day(-21));
  const tags: Record<string, string[]> = w.profile.tags || {},
    pins: string[] = w.profile.pins || [],
    order: string[] = w.profile.order || [];
  const filterTags = Array.from(new Set(w.sites.flatMap((s) => tags[s] || [])));
  const notes = useRead('get_portfolio_notes', { only_due: true, limit: 200 });
  const due = (site: string) => notes.data?.notes?.filter((n: Obj) => n.site_url === site).length || 0;
  const through = w.user.asOf || day(-2);
  const compare = useRead(
    'get_portfolio_summary',
    date ? { update_date: date.start, update_end: date.end, limit: 200 } : {},
    !!date,
  );
  const sparks = useAsync(
    'portfolio-sparks' + w.sites.join(),
    async () => {
      const all = await Promise.allSettled(
        w.sites.slice(0, 40).map((s) => loadData('get_site_sparkline', { site_url: s, days: 91 })),
      );
      return Object.fromEntries(all.map((x, i) => [w.sites[i], x.status === 'fulfilled' ? x.value : null]));
    },
    !!w.sites.length && !date && (sort === 'gain' || sort === 'loss'),
  );
  const currentWindow =
    date &&
    rolloutWindow(
      date,
      through,
      compare.data?.sites?.find((s: Obj) => s.compare_days),
    );
  const choices = updates.filter(
    (item) => item.start >= day(-480, through) && item.end && item.end < through,
  );
  const filtered = w.sites.filter(
    (s) =>
      (!search ||
        (s + ' ' + (tags[s] || []).join(' ')).toLowerCase().includes(search.trim().toLowerCase())) &&
      (!tag || tags[s]?.includes(tag)) &&
      (sort !== 'due' || due(s) > 0),
  );
  const summary = (site: string) => compare.data?.sites?.find((o: Obj) => o.site_url === site);
  const delta = (s: string) => (date ? summary(s)?.clicks_change_pct : sparks.data?.[s]?.click_change_pct);
  const sorted = sortPortfolio(filtered, sort, pins, order, delta, due);
  function togglePin(site: string) {
    w.setProfile({ pins: pins.includes(site) ? pins.filter((n) => n !== site) : [site, ...pins] });
  }
  function targetFor(site: string) {
    const win = date && rolloutWindow(date, through, summary(site));
    return {
      site,
      tab: '',
      ...(win && date ? { ...win, compare: 'custom', update: date.start } : {}),
    };
  }
  function openSite(site: string) {
    w.nav(targetFor(site));
  }
  return (
    <div className="portfolio">
      <div className="toolsbar">
        <div className="input-search site-search">
          <Search size={16} />
          <input
            data-site-search
            placeholder={tx('搜索站点…')}
            value={search}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && sorted.length) openSite(sorted[0]);
              if (e.key === 'Escape') setQ('');
            }}
          />
          {search ? (
            <IconBtn title={tx('清空搜索')} onClick={() => setQ('')}>
              <X />
            </IconBtn>
          ) : (
            <span>⌘K</span>
          )}
        </div>
        <div ref={ref} className="relative comparison-control">
          <div className={'row compare-trigger' + (date ? ' selected' : '')}>
            <Btn className="google-btn" aria-expanded={open} onClick={() => set(!open)}>
              <Google />
              <span className="clip">{date?.name || tx('对比 Google 更新')}</span>
              {date && currentWindow && (
                <span className="compare-length">
                  · {tx('前后')} {currentWindow.days} {tx('天')}
                </span>
              )}
              <ChevronDown />
            </Btn>
            {date && (
              <IconBtn
                title={tx('恢复近 13 周')}
                onClick={() => {
                  setDate(null);
                  set(false);
                }}
              >
                <X />
              </IconBtn>
            )}
          </div>
          {open && (
            <div className="menu updates-picker">
              <div className="between muted semibold">
                <span>{tx('选择对比周期 / Google 更新')}</span>
                <button
                  type="button"
                  className="custom-update"
                  aria-label={tx('自定义更新日期')}
                  title={tx('自定义更新日期')}
                  onClick={() => {
                    setRange(true);
                    set(false);
                  }}
                >
                  {tx('近 16 个月')}
                </button>
              </div>
              <button
                type="button"
                className="menuitem"
                aria-pressed={!date}
                onClick={() => {
                  setDate(null);
                  set(false);
                }}
              >
                <span>{tx('近 13 周（默认环比）')}</span>
                <span>{tx('91 天')}</span>
              </button>
              <hr />
              <div className="rollout-options">
                {choices.map((u) => (
                  <button
                    className="menuitem"
                    type="button"
                    key={u.start + u.name}
                    aria-pressed={date?.start === u.start && date?.end === u.end}
                    onClick={() => {
                      setDate(u);
                      set(false);
                    }}
                  >
                    <span className="clip" title={u.name}>
                      {u.name}
                    </span>
                    <span>
                      {mmdd(u.start)} – {mmdd(u.end)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <Seg
          className="right order"
          small
          aria={tx('排序方式')}
          options={[
            ['default', '默认'],
            ['gain', '涨幅'],
            ['loss', '跌幅'],
            ...(notes.data?.totals?.due_reminders
              ? [
                  [
                    'due',
                    <>
                      {tx('提醒')}
                      <i className="reminder">{notes.data.totals.due_reminders}</i>
                    </>,
                  ] as [string, React.ReactNode],
                ]
              : []),
          ]}
          value={sort}
          onChange={setSort}
        />
      </div>
      {filterTags.length > 0 && (
        <div className="row wrap tags">
          <button className={'pill ' + (!tag ? 'blue' : '')} onClick={() => setTag('')}>
            {tx('全部')}
          </button>
          {filterTags.map((t) => (
            <button
              key={t}
              className={'pill ' + (tag === t ? 'blue' : '')}
              onClick={() => setTag(tag === t ? '' : t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {date && compare.error && <Problem message={compare.error} retry={compare.retry} />}
      {notes.error && <Problem message={notes.error} retry={notes.retry} />}
      <div className="site-grid">
        {sorted.map((s) => (
          <SiteCard
            key={s}
            site={s}
            pinned={pins.includes(s)}
            due={due(s)}
            onPin={() => togglePin(s)}
            date={date}
            route={targetFor(s)}
            pending={!!date && compare.loading}
            onOpen={() => openSite(s)}
            choices={filterTags}
            onTag={(labels: string[]) => {
              const next = { ...tags, [s]: labels };
              w.setProfile({ tags: next });
              if (tag && !labels.includes(tag)) setTag('');
            }}
            tags={tags[s] || []}
            summary={summary(s)}
          />
        ))}
      </div>
      {!sorted.length &&
        (w.sites.length ? (
          <div className="port-none">{tx('没有匹配的站点')}</div>
        ) : (
          <Empty title={tx('添加你的第一个站点')} text={tx('先登记站点，再连接搜索平台或导入历史数据。')}>
            <Btn primary onClick={() => location.assign('/app?tab=settings_general&section=data')}>
              {tx('打开数据中心')}
            </Btn>
          </Empty>
        ))}
      {range && (
        <Modal
          title={tx('对比 Google 更新')}
          close={() => setRange(false)}
          width={430}
          footer={
            <Btn
              primary
              disabled={!from || !to || from > to || to >= through || from < day(-465, through)}
              onClick={() => {
                setDate({ name: tx('自定义') + ' ' + from, start: from, end: to, custom: true });
                setRange(false);
              }}
            >
              {tx('应用')}
            </Btn>
          }
        >
          <div className="grid2">
            <label className="field">
              {tx('开始日期')}
              <input
                className="textctl"
                type="date"
                min={day(-465, through)}
                max={day(-1, through)}
                value={from}
                onChange={(e) => fromDate(e.target.value)}
              />
            </label>
            <label className="field">
              {tx('结束日期')}
              <input
                className="textctl"
                type="date"
                min={from}
                max={day(-1, through)}
                value={to}
                onChange={(e) => toDate(e.target.value)}
              />
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
function SiteTags({
  tags,
  choices,
  onSave,
}: {
  tags: string[];
  choices: string[];
  onSave: (labels: string[]) => void;
}) {
  const tx = useText();
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const input = React.useRef<HTMLInputElement>(null);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const ref = useOutside(open, close);
  const { name, matches, exact, canCreate } = tagChoices(query, choices);
  const full = tags.length >= siteTagLimit;
  function toggle(label: string) {
    const next = toggleSiteTag(tags, label);
    if (next !== tags) {
      onSave(next);
      setQuery('');
    }
    input.current?.focus();
  }
  return (
    <div ref={ref} className="site-tag-wrap" onClick={(e) => e.stopPropagation()}>
      <IconBtn title={tx('编辑标签')} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <Tag />
      </IconBtn>
      {open && (
        <div className="site-tags-pop" role="group" aria-label={tx('站点标签')}>
          <div className="between">
            <span>{tx('站点标签')}</span>
            <span className="muted" aria-live="polite">
              {tags.length}/{siteTagLimit}
            </span>
          </div>
          <div className="relative">
            <input
              ref={input}
              autoFocus
              aria-label={tx('输入新建或查找标签…')}
              placeholder={tx('输入新建或查找标签…')}
              value={query}
              maxLength={tagLength}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (exact) toggle(exact);
                  else if (canCreate && !full) toggle(name);
                }
              }}
            />
            {!!query && (
              <button
                className="clear-tag"
                type="button"
                aria-label={tx('清空搜索')}
                onClick={() => {
                  setQuery('');
                  input.current?.focus();
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {canCreate && (
            <button disabled={full} className="new-site-tag" type="button" onClick={() => toggle(name)}>
              <Plus size={14} />
              <span className="clip">
                {tx('新建「')}
                {name}
                {tx('」')}
              </span>
            </button>
          )}
          {full && <div className="muted site-tags-full">{tx('每个站点最多设置 10 个标签')}</div>}
          {!choices.length && !name ? (
            <p className="muted">{tx('输入标签名按回车，即可给站点分组。')}</p>
          ) : (
            <div className="site-tag-options">
              {matches.map((t) => (
                <button
                  type="button"
                  className="site-tag-option"
                  key={t}
                  aria-pressed={tags.includes(t)}
                  disabled={full && !tags.includes(t)}
                  onClick={() => toggle(t)}
                >
                  {tags.includes(t) ? <Check size={14} /> : <Tag size={14} />}
                  <span className="clip">{t}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function SiteCard({
  site,
  pinned,
  due,
  choices,
  tags,
  onPin,
  onTag,
  onOpen,
  summary,
  route,
  date,
  pending,
}: any) {
  const tx = useText();
  const w = useWork();
  const range = date && rolloutWindow(date, w.user.asOf || day(-2), summary);
  const from = range?.prevStart,
    to = range?.end;
  const original = useRead(
    'get_site_sparkline',
    { site_url: site, days: 91 },
    !date || (!!from && from >= day(-181, w.user.asOf || day(-2))),
  );
  const d = original.data;
  const selected = useMemo(
    () => (from && to && d?.series ? rolloutSeries(d.series, from, to) : null),
    [from, to, d],
  );
  const needDates = !!range && !selected && !original.loading && !pending && !!summary?.has_data;
  const fallback = useRead(
    'query_gsc',
    {
      site_url: site,
      search_type: 'web',
      start_date: from,
      end_date: to,
      dimensions: ['date'],
      row_limit: 500,
    },
    needDates,
  );
  const series: Obj[] = date
    ? selected || (fallback.data ? byDay(fallback.data.rows, from, to) : [])
    : d?.series || [];
  const current = summary?.current_clicks ?? d?.total_clicks;
  const prior = summary?.previous_clicks ?? d?.prev_total_clicks;
  const sum = (key: string) => series.reduce((a, r) => a + (r[key] || 0), 0);
  const impr = summary?.current_impressions ?? sum('impressions'),
    prev = summary?.previous_impressions ?? sum('prev_impressions');
  const clicksPct = roundedDelta(change(current, prior)),
    impressionsPct = roundedDelta(change(impr, prev));
  const diff = summary?.clicks_delta || 0;
  const state = date ? fallback : original;
  const loading = date ? pending || original.loading || fallback.loading : original.loading;
  return (
    <div
      className={'panel site-card' + (date ? ' rollout-site' : '')}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          (event.target as Element).closest('a,button,input') ||
          window.getSelection()?.toString()
        )
          return;
        if (event.metaKey || event.ctrlKey || event.shiftKey)
          window.open(href(route), '_blank', 'noopener,noreferrer');
        else onOpen();
      }}
    >
      {due > 0 && (
        <button className="reminder flag" onClick={() => w.nav({ site, tab: 'notes' })}>
          {tx('笔记提醒 ')}
          {due}
        </button>
      )}
      <div className="row site-name">
        <Favicon site={site} />
        <a
          href={href(route)}
          className="clip grow sensitive"
          title={site}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            onOpen();
          }}
        >
          {site}
        </a>
        <SiteTags tags={tags} choices={choices} onSave={onTag} />
        <IconBtn
          className={pinned ? 'pinned' : ''}
          aria-pressed={pinned}
          title={pinned ? tx('取消置顶') : tx('置顶站点')}
          onClick={onPin}
        >
          <Pin />
        </IconBtn>
      </div>
      {!!tags.length && (
        <div className="row wrap">
          {tags.map((t: string) => (
            <span key={t} className="pill">
              {t}
            </span>
          ))}
        </div>
      )}
      {loading ? (
        <div className="pulse site-pulse" aria-busy="true" />
      ) : date && (!range || !summary || !summary.has_data) ? (
        <div className="busy">{tx('此周期暂无数据')}</div>
      ) : state.error ? (
        <Problem message={state.error} retry={state.retry} />
      ) : !date && !d ? (
        <div className="busy">{tx('此周期暂无数据')}</div>
      ) : (
        <>
          <div className="site-numbers figures">
            <span>
              <MousePointerClick color="var(--blue)" />
              {compact(current)}
              <Arrow n={clicksPct} percent empty={clicksPct === 0 ? '0%' : '—'} />
              {date && diff !== 0 && (
                <span className={'site-difference ' + (diff > 0 ? 'good' : 'bad')}>
                  {diff > 0 ? '+' : ''}
                  {num(diff)}
                </span>
              )}
            </span>
            <span>
              <Eye color="var(--purple)" />
              {compact(impr)}
              <Arrow n={impressionsPct} percent empty={impressionsPct === 0 ? '0%' : '—'} />
            </span>
          </div>
          <div className="site-plot">
            <Chart
              rows={series}
              mini
              portfolio
              height={date ? 104 : 96}
              compare={!date}
              rollout={date || undefined}
            />
          </div>
          {date && range && (
            <div className="between rollout-footer">
              <span>
                {tx('前')} {range.days} {tx('天')} {compact(prior)} → {tx('后')} {range.days} {tx('天')}{' '}
                {compact(current)}
              </span>
              <span>
                {mmdd(from)} – {mmdd(to)}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export { Team } from './team';
