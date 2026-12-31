'use client';
import { liveRanges, type LiveRange } from './gsc-period';
import { pairQueries } from './gsc-view';
import { useText } from './i18n';
import { RangeCalendar } from './calendar';
import React, { useState } from 'react';
import {
  Calendar,
  Funnel,
  ChevronDown,
  ChevronRight,
  X,
  Search,
  FileText,
  Globe,
  Smartphone,
  Tag,
  Bookmark,
  Network,
  Folder,
  Plus,
  Check,
  Trash2,
} from 'lucide-react';
import {
  useWork,
  useRead,
  usePref,
  useDelayed,
  useAsync,
  queryless,
  searchTypes,
  day,
  countDays,
  ops,
  dims,
  compact,
  rawArgs,
  split,
  type Filter,
  type Obj,
  type View,
} from './data';
import { IconBtn, Btn, Select, Problem, Bar, Busy, Arrow, Wait } from './ui';
import { useOutside } from './ui';
const ranges = [7, 14, 28, 90, 180, 365, 480];
const rangeName = (d: number) =>
  (({ 90: '3 个月', 180: '6 个月', 365: '12 个月', 480: '16 个月' }) as Obj)[d] || d + ' 天';
const cmp: Obj = { off: '关闭', previous: '上一周期', year: '同比', custom: '自定义' };
const titles: Obj = { previous: '对比上期', year: '同比', custom: '自定义' };
const types = { ...searchTypes, genai: '生成式 AI' };
export const icons: Obj = {
  query: Search,
  page: FileText,
  country: Globe,
  device: Smartphone,
  brand: Tag,
  preset: Bookmark,
  topic: Network,
  content: Folder,
};
const kinds: Obj = {
  query: '查询词',
  page: '页面',
  country: '国家',
  device: '设备',
  brand: '品牌分类',
  preset: '通用预设',
  topic: '主题分组',
  content: '页面分组',
};
const months = (m: number, anchor: string) => {
  const d = new Date(anchor + 'T00:00Z');
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
};
const monthName = (t: string) => (t ? Number(t.slice(5, 7)) + '月' + Number(t.slice(8, 10)) + '日' : '');
const listOf = (obj: Obj) => Object.entries(obj) as [string, string][];
export function FilterBar({ basic = false }: { basic?: boolean }) {
  const tx = useText();
  const w = useWork();
  const [pop, set] = useState('');
  const ref = useOutside(!!pop, () => set(''));
  const duplicates = new Map<string, number>();
  const chipKey = (f: Filter) => {
    const id = JSON.stringify([f.dimension, f.operator, f.expression]);
    const index = duplicates.get(id) || 0;
    duplicates.set(id, index + 1);
    return id + index;
  };
  const choose = (v: Partial<View>) => {
    w.nav(v);
    set('');
  };
  return (
    <div className="filter-space">
      <div ref={ref} className="panel filter-bar">
        <div className="relative date-anchor">
          <button
            type="button"
            aria-expanded={pop === 'date'}
            className={'bare ' + (pop === 'date' ? 'open' : '')}
            onClick={() => set(pop === 'date' ? '' : 'date')}
          >
            <Calendar />
            {w.live && w.gscClock ? tx(liveRanges[w.live]) : w.start ? (
              <>
                <span className="interval-long">{tx(monthName(w.start)) + ' – ' + tx(monthName(w.end))}</span>
                <span className="interval-short">
                  {[w.start, w.end].map((s) => s.slice(5, 10).replace('-', '/')).join('–')}
                </span>
              </>
            ) : (
              tx(rangeName(w.days))
            )}
            {w.compare !== 'off' && <span className="compare-label">{tx(w.live === 'today' ? '昨日同期' : titles[w.compare])}</span>}
            {w.type !== 'web' && !basic && (
              <span className="compare-label">{tx(types[w.type as keyof typeof types])}</span>
            )}
            <ChevronDown />
          </button>
          {pop === 'date' && <DateOptions apply={choose} basic={basic} />}
        </div>
        {!basic && (
          <>
            <span className="divider" />
            <div className="relative filter-anchor">
              <button
                type="button"
                className={'bare ' + (w.filters.length ? 'applied' : pop === 'filters' ? 'open' : '')}
                aria-label={tx('筛选')}
                onClick={() => set(pop === 'filters' ? '' : 'filters')}
              >
                <Funnel />
                {tx('筛选')}
                {!!w.filters.length && <span key={w.filters.length} className="filter-count">{w.filters.length}</span>}
              </button>
              {pop === 'filters' && (
                <FilterPanel close={() => set('')} apply={(f) => choose({ filters: f })} />
              )}
            </div>
            {!!w.filters.length && (
              <div className="filter-chips" onClickCapture={e => {
                if (!(e.target instanceof Element) || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
                const button = e.target.closest('button');
                if (!button) return;
                // A short visual echo keeps removal immediate without delaying the query.
                const removed = button.matches('.active-filter') ? [button] : e.currentTarget.querySelectorAll('.active-filter');
                for (const chip of removed) {
                  const rect = chip.getBoundingClientRect();
                  const ghost = document.createElement('div');
                  ghost.className = 'motion-chip-out';
                  ghost.setAttribute('aria-hidden','true');
                  Object.assign(ghost.style,{top:rect.top+'px',left:rect.left+'px',width:rect.width+'px',height:rect.height+'px'});
                  document.body.appendChild(ghost);
                  setTimeout(()=>ghost.remove(),160);
                }
              }}>
                {w.filters.map((f, i) => (
                  <button
                    key={chipKey(f)}
                    className="bare active-filter"
                    onClick={() => choose({ filters: w.filters.filter((_, k) => k !== i) })}
                  >
                    <span>{tx(f.dimension === brandDim ? '品牌分类' : dims[f.dimension])}:</span>
                    <code className="clip sensitive" title={tx(ops[f.operator]) + ' ' + f.expression}>
                      {f.dimension === brandDim
                        ? tx(brandLabel(f.expression))
                        : f.dimension === 'device'
                          ? tx(deviceLabel(f.expression))
                          : f.dimension === 'country'
                            ? countryName(f.expression, w.profile.lang)
                            : f.expression}
                    </code>
                    <X size={12} />
                  </button>
                ))}
                <button className="fine" onClick={() => choose({ filters: [] })}>
                  {tx('清空')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
function DateOptions({ apply, basic }: { apply: (v: Partial<View>) => void; basic: boolean }) {
  const tx = useText();
  const w = useWork(),
    [custom, setCustom] = useState(''),
    a = w.start || day(1 - w.days, w.gsc?.end || day(-2)),
    b = w.end || w.gsc?.end || day(-2);
  const e = w.gsc?.end || day(-2),
    m = new Date(e).getUTCMonth() % 3;
  const choices: [string, string, string][] = [
    ['本月', months(0, e), e],
    ['上月', months(-1, e), day(-1, months(0, e))],
    ['上季度', months(-m - 3, e), day(-1, months(-m, e))],
    ['今年至今', e.slice(0, 4) + '-01-01', e],
  ];
  const applyRange = (a: string, b: string) => apply({ start: a, end: b, days: countDays(a, b) });
  if (custom) {
    const compare = custom === 'compare';
    return (
      <RangeCalendar
        title={compare ? tx('自定义对比') : tx('自定义范围')}
        initialStart={compare ? w.prevStart || day(-w.days, a) : a}
        initialEnd={compare ? w.prevEnd || day(-1, a) : b}
        onBack={() => setCustom('')}
        onApply={(start, end) => compare
          ? apply({ prevStart: start, prevEnd: end, compare: 'custom' })
          : applyRange(start, end)}
      />
    );
  }
  return (
    <div className={'menu dates' + (w.gscClock ? ' gsc-dates' : '')}>
      <section>
        {w.gscClock && <>
          {(Object.keys(liveRanges) as LiveRange[]).map(live => (
            <button key={live} className={'menuitem ' + (live === w.live ? 'active' : '')}
              onClick={() => apply({ live, start: '', end: '', prevStart: '', prevEnd: '',
                compare: w.compare === 'off' ? 'off' : 'previous', update: undefined, noteCompare: undefined })}>
              {tx(liveRanges[live])}
            </button>
          ))}
          <hr />
        </>}
        {ranges.map((d) => (
          <button
            key={d}
            className={'menuitem ' + (!w.live && !w.start && w.days === d ? 'active' : '')}
            onClick={() => apply({ start: '', end: '', days: d })}
          >
            {tx(rangeName(d))}
          </button>
        ))}
        {choices.map(([n, a, b]) => (
          <button key={n} className="menuitem" onClick={() => applyRange(a, b)}>
            {tx(n)}
          </button>
        ))}
        <hr />
        <button className="menuitem" onClick={() => setCustom('period')}>
          <Calendar />
          {tx('自定义范围')}
          <ChevronRight className="right" />
        </button>
      </section>
      <section>
        {w.gscClock && !w.live && <>
          <div className="fine">{tx('数据状态')}</div>
          {(['all', 'final'] as const).map(v => (
            <button key={v} className={'menuitem ' + ((v === 'final') === !!w.finalOnly ? 'active' : '')}
              onClick={() => apply({ finalOnly: v === 'final' ? '1' : undefined })}>
              {tx(v === 'all' ? '包含最新数据' : '仅完整数据')}
            </button>
          ))}
          <hr />
        </>}
        {listOf(cmp).filter(([v]) => !w.live || v === 'off' || v === 'previous').map(([v, t]) => (
          <button
            className={'menuitem ' + (w.compare === v ? 'active' : '')}
            key={v}
            onClick={() => {
              if (v === 'custom') {
                setCustom('compare');
              } else apply({ compare: v, prevStart: '', prevEnd: '' });
            }}
          >
            {v === 'off' && w.profile.lang === 'en' ? 'Off' : tx(w.live === 'today' && v === 'previous' ? '昨日同期' : t)}
          </button>
        ))}
        {!basic && (
          <div className="pushdown">
            <div className="fine">{tx('搜索类型')}</div>
            {listOf(types).map(([v, t]) => (
              <button
                key={v}
                className={'menuitem ' + (v === w.type ? 'active' : '')}
                onClick={() =>
                  apply({
                    type: v,
                    filters: queryless(v)
                      ? w.filters.filter((f) => !['query', brandDim].includes(f.dimension))
                      : w.filters,
                  })
                }
              >
                {tx(t)}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
import {
  escapeRx,
  countryName,
  filterChoices,
  mergeGroups,
  brandDim,
  brandLabel,
  deviceLabel,
  normalizedFilter,
  keyForFilter,
  compatible,
  compactFilters,
  isContent,
} from './filter-model';
import { Input } from './ui';
import { BrandAccess, useConnections } from './connections';
import { aliasRule, brandAliases, brandHistoryKey, type BrandHistory } from './brand-history';
export { escapeRx };
export function rulesRx(rules: any[]) {
  return rules
    .map((r) => {
      const v = typeof r === 'string' ? r : r.value;
      const text = escapeRx(v);
      return r.type === 'regex'
        ? v
        : r.type === 'exact'
          ? '^' + text + '$'
          : r.type === 'prefix'
            ? '^' + text
            : r.type === 'suffix'
              ? text + '$'
              : text;
    })
    .join('|');
}
export function groupFilters(g: Obj, dim = 'query'): Filter[] {
  if (g.dimension)
    return [g, ...(g.more_conditions || [])].map((f) => ({
      dimension: f.dimension,
      operator: f.operator || 'includingRegex',
      expression: f.expression || '',
    }));
  const include = rulesRx(g.rules || []),
    exclude = rulesRx(g.exclude || []);
  const list = [{ dimension: dim, operator: 'includingRegex', expression: '(?i)(' + include + ')' }];
  if (exclude) list.push({ dimension: dim, operator: 'excludingRegex', expression: '(?i)(' + exclude + ')' });
  return list;
}
export function FilterPanel({ apply, close }: { apply: (f: Filter[]) => void; close: () => void }) {
  const tx = useText(),
    w = useWork();
  const [kind, setKind] = useState(queryless(w.type) ? 'page' : 'query');
  const [term, search] = useState('');
  const [draft, setDraft] = useState<Record<string, Filter[]>>(() => {
    const map: Record<string, Filter[]> = {};
    for (const f of w.filters) (map[keyForFilter(f)] ??= []).push(f);
    return map;
  });
  const [chosen, highlight] = useState<Obj>({});

  const init = (key: string): Filter => ({
    dimension: key,
    operator: ['country', 'device'].includes(key) ? 'equals' : 'contains',
    expression: '',
  });
  const list = draft[kind]?.length ? draft[kind] : [init(kind)];
  const selectable = kind === 'country' || kind === 'device';
  const group = ['topic', 'content', 'preset'].includes(kind);
  const typed = kind === 'page' || kind === 'query';
  const vector = (key: string, rows: Filter[]) =>
    rows.map((x) =>
      ['page', 'query'].includes(key) && !w.filters.some((f) => x === f) ? normalizedFilter(x) : x,
    );
  const collect = (data: Record<string, Filter[]>) =>
    compactFilters(Object.entries(data).flatMap(([k, l]) => vector(k, l)));
  const filters = collect(draft);

  const change = (rows: Filter[], pick?: string) => {
    const next = { ...draft, [kind]: rows };
    if (rows.some((f) => f.expression && f.dimension === brandDim)) delete next.query;
    if (rows.some((f) => f.expression && f.dimension === 'query')) delete next.brand;
    setDraft(next);
    highlight({ ...chosen, [kind]: pick || '' });
  };
  const patch = (i: number, f: Partial<Filter>) => change(list.map((x, j) => (j === i ? { ...x, ...f } : x)));
  const conditionPreview = React.useMemo(
    () => (selectable ? collect({ ...draft, [kind]: [] }) : filters),
    [draft, kind],
  );
  const active = useDelayed(conditionPreview, 360);
  const state = useConnections(
    (kind === 'brand' || filters.some((f) => f.dimension === brandDim)) && !w.user.reader ? w.site : '',
  );
  const invalidBrand =
    filters.some((f) => f.dimension === brandDim) &&
    !w.user.reader &&
    !state.saved?.providers?.gsc?.connected;
  const invalid = !compatible(filters);
  const savedBrands = usePref<BrandHistory | null>(
    brandHistoryKey(w.site),
    null,
    !!invalidBrand && !w.user.reader,
  );
  const fallbackName = brandAliases(w.site, w.profile.brand?.[w.site], savedBrands.value);
  const shortcut = () => {
    const selected = filters.find((f) => f.dimension === brandDim);
    if (!selected || invalid || !fallbackName) return;
    apply([
      ...filters.filter((f) => f.dimension !== brandDim && f.dimension !== 'query'),
      aliasRule(fallbackName, selected.expression === 'BRANDED'),
    ]);
  };
  const filtered = { ...w, filters: active, compare: 'off' };
  const query = useAsync(
    'suggest' + JSON.stringify([rawArgs(filtered, [kind]), w.gsc?.hours]),
    async () => (await pairQueries(filtered, [kind], 500)).a,
    (typed || selectable) && compatible(active) && !w.gscClock?.loading,
  );
  const segments = useRead(
    'get_segment_trends',
    { site_url: w.site, days: 28 },
    kind === 'preset' || kind === 'content',
  );
  const topics = useRead(
    'get_topic_clusters',
    { site_url: w.site, days: Math.min(480, w.days) },
    kind === 'topic',
  );
  const local = usePref<Obj[]>('groups:' + w.site, [], kind === 'preset' || kind === 'content');
  const options: Obj[] =
    kind === 'topic'
      ? topics.data?.clusters || []
      : mergeGroups(segments.data?.groups || [], local.value, w.profile.lang).filter(
          (g) => isContent(g) === (kind === 'content'),
        );
  const preview: Obj[] = (query.data?.rows || []).filter((r: Obj) => r[kind] != null);
  const visible = term.trim().toLowerCase();
  const { rows: choices, total } = filterChoices(preview, kind, visible, list[0].expression);
  const groupRows = options.filter((g) =>
    [g.name, g.description, g.expression, g.sourceName].some((x) =>
      String(x || '')
        .toLowerCase()
        .includes(visible),
    ),
  );
  const selectLabel = (key: string) =>
    key === 'topic' ? '主题分组' : key === 'content' ? '页面分组' : '通用预设';
  const chooseKind = (k: string) => {
    setKind(k);
    search('');
  };
  const commit = () => {
    if (!invalidBrand && !invalid) apply(filters);
  };
  const save = () => {
    if (filters.length && !invalid) {
      close();
      w.detail('preset', { quick: true, ...filters[0], more_conditions: filters.slice(1) });
    }
  };
  return (
    <div className="menu filter-pop">
      <div className="fp-grid">
        <div className="fp-nav">
          {listOf(kinds).map(([key, t]) => {
            const Icon = icons[key];
            return (
              <React.Fragment key={key}>
                {key === 'preset' && <hr />}
                <button
                  type="button"
                  className={'menuitem ' + (key === kind ? 'active' : '')}
                  disabled={queryless(w.type) && ['query', 'brand', 'topic'].includes(key)}
                  onClick={() => chooseKind(key)}
                >
                  <Icon />
                  {tx(t)}
                  {draft[key]?.some((f) => !!f.expression.trim()) && <i className="fp-indicator right" />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <section key={kind} className={kind === 'country' ? 'fp-countries' : ''}>
          {kind === 'brand' ? (
            <>
              {['', 'BRANDED', 'NON_BRANDED'].map((value) => (
                <button
                  type="button"
                  key={value}
                  className="fp-choice"
                  aria-pressed={(draft.brand?.[0]?.expression || '') === value}
                  onClick={() =>
                    change(value ? [{ dimension: brandDim, operator: 'equals', expression: value }] : [])
                  }
                >
                  {tx(brandLabel(value))}
                  {(draft.brand?.[0]?.expression || '') === value && <Check className="right" size={14} />}
                </button>
              ))}
              <p className="fine fp-explain">
                {tx('哪些是品牌词由 Google 判断。数据从 2026 年 2 月 21 日开始，之前的日期没有数据。')}
              </p>
              {!!draft.brand?.length && <BrandAccess c={state} />}
              {invalidBrand && !invalid && !state.state.loading && !savedBrands.loading && !!fallbackName && (
                <div className="brand-shortcut stack tight">
                  <p className="fine">
                    {tx('也可以按品牌别名筛选公开的查询词。此方式不含隐藏词，结果会与 Google 分类不同。')}
                  </p>
                  <Btn onClick={shortcut} title={fallbackName}>
                    {tx('按别名筛选')} · {fallbackName}
                  </Btn>
                </div>
              )}
            </>
          ) : group ? (
            <div className="fp-picker">
              <Input value={term} onChange={search} placeholder={tx('搜索' + selectLabel(kind) + '…')} />
              <Wait state={kind === 'topic' ? topics : segments}>
                {groupRows.map((g: Obj, i: number) => {
                  const id = g.id || g.name || String(i);
                  const picked = chosen[kind] === id;
                  const f = groupFilters(g, kind === 'content' ? 'page' : 'query');
                  const title = g.dimension
                    ? tx(g.dimension === brandDim ? '品牌分类' : dims[g.dimension]) +
                      ' · ' +
                      tx(ops[g.operator])
                    : '';
                  return (
                    <button
                      key={id}
                      className={'menuitem ' + (picked ? 'active' : '')}
                      disabled={queryless(w.type) && f.some((x) => ['query', brandDim].includes(x.dimension))}
                      onClick={() => change(picked ? [] : f, picked ? '' : id)}
                    >
                      <span className="sensitive clip">{g.name}</span>
                      <span className="right" />
                      {title && kind === 'preset' && (
                        <small className="fp-tag">
                          {title}
                          {f.length > 1 ? ' +' + (f.length - 1) : ''}
                        </small>
                      )}
                      {picked && <Check size={13} />}
                    </button>
                  );
                })}
                {!groupRows.length && <div className="busy">{tx(term ? '没有匹配的结果' : '暂无分组')}</div>}
              </Wait>
              <div className="row end fp-manage">
                <Btn
                  sm
                  onClick={() => {
                    close();
                    w.nav({ tab: 'preset_trends' });
                  }}
                >
                  {tx(kind === 'preset' ? '管理预设' : kind === 'topic' ? '管理主题分组' : '管理页面分组')}
                </Btn>
              </div>
            </div>
          ) : selectable ? (
            <div className="fp-picker">
              {kind === 'country' && <Input value={term} placeholder="搜索国家名或代码…" onChange={search} />}
              <Wait state={query}>
                <div className="fp-options">
                  {choices.map((r) => {
                    const v = r[kind],
                      on = list[0].expression === v;
                    const share = total > 0 && r.clicks != null ? (r.clicks / total) * 100 : 0;
                    return (
                      <button
                        key={v}
                        className={'fp-choice fp-graph ' + (kind === 'country' ? 'fp-country' : '')}
                        aria-pressed={on}
                        onClick={() =>
                          change(on ? [] : [{ dimension: kind, operator: 'equals', expression: v }])
                        }
                      >
                        <span className="fp-legend">
                          {on && <Check size={14} />}
                          <span className="clip">
                            {kind === 'country' ? countryName(v, w.profile.lang) : tx(deviceLabel(v))}
                          </span>
                          {kind === 'country' && <small>{v.toUpperCase()}</small>}
                          {r.clicks != null && (
                            <small className="right">
                              {compact(r.clicks)} · {Math.round(share)}%
                            </small>
                          )}
                        </span>
                        {r.clicks != null && (
                          <span className="fp-track">
                            <i style={{ width: share + '%' }} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {!choices.length && <div className="busy">{tx(term ? '没有匹配的结果' : '暂无数据')}</div>}
                </div>
              </Wait>
            </div>
          ) : (
            <>
              {list.map((f, i) => (
                <div className="row fp-line" key={i}>
                  <Select options={ops} value={f.operator} onChange={(v) => patch(i, { operator: v })} />
                  <input
                    autoFocus={i === list.length - 1}
                    className="textctl grow sensitive"
                    placeholder={tx('输入') + tx(kinds[kind]) + tx('，逗号或回车加多词…')}
                    value={f.expression}
                    onChange={(e) => patch(i, { expression: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      if (
                        e.ctrlKey ||
                        e.metaKey ||
                        !f.expression ||
                        /[,，]$/.test(f.expression) ||
                        f.operator.includes('Regex')
                      )
                        commit();
                      else patch(i, { expression: f.expression + ',' });
                    }}
                  />
                  <IconBtn
                    title={tx('清除条件')}
                    onClick={() => change(list.length === 1 ? [init(kind)] : list.filter((_, j) => i !== j))}
                  >
                    <X />
                  </IconBtn>
                </div>
              ))}
              <button className="bare muted" onClick={() => change([...list, init(kind)])}>
                <Plus />
                {tx('添加条件')}
              </button>
              <hr />
              <Wait state={query}>
                <div className="between fine">
                  <span>
                    {tx('匹配 ')}
                    {preview.length}
                    {tx(' 条')}
                  </span>
                  {tx('点击')}
                </div>
                <div className="matches">
                  {preview.map((r, i) => (
                    <button
                      key={i}
                      onClick={() => change([{ dimension: kind, operator: 'equals', expression: r[kind] }])}
                    >
                      <div className="between">
                        <span className="clip sensitive">{r[kind]}</span>
                        {compact(r.clicks)}
                      </div>
                      <Bar v={r.clicks} max={preview[0]?.clicks} thin />
                    </button>
                  ))}
                </div>
              </Wait>
            </>
          )}
          {invalid && <p className="fine bad">{tx('品牌分类不能与查询词筛选同时使用。')}</p>}
          {invalidBrand && kind !== 'brand' && (
            <button className="fine blue" onClick={() => chooseKind('brand')}>
              {tx('请先在品牌分类中连接 Google Search Console 只读权限。')}
            </button>
          )}
        </section>
      </div>
      <div className="fp-foot row">
        {!!filters.length && (
          <>
            <button
              className="bare"
              onClick={() => {
                setDraft({});
                highlight({});
                search('');
              }}
            >
              {tx('重置')}
            </button>
            {!w.user.reader && (
              <button className="bare" title={tx('把这个筛选存为预设')} disabled={invalid} onClick={save}>
                <Bookmark size={14} />
                {tx('存为预设')}
              </button>
            )}
          </>
        )}
        <span className="grow" />
        <button className="bare" onClick={close}>
          {tx('取消')}
        </button>
        <Btn primary disabled={invalidBrand || invalid} onClick={commit}>
          {tx('应用')}
        </Btn>
      </div>
    </div>
  );
}
