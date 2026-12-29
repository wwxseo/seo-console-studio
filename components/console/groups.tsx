'use client';
import { useText } from './i18n';
import { languageCalendar, countryDetailsArgs, mergeCountries, periodLabel } from './intl-report';
import React, { useEffect, useRef, useState } from 'react';
import { Plus, Pencil, X, Trash2, ArrowUpRight, WandSparkles } from 'lucide-react';
import {
  useWork,
  usePref,
  useAsync,
  useRead,
  loadData,
  mutate,
  errorText,
  pct,
  fixed,
  day,
  change,
  delta,
  num,
  compact,
  path,
  rawArgs,
  byDay,
  ops,
  dims,
  queryless,
  type Obj,
  type Filter,
} from './data';
import {
  IconBtn,
  Btn,
  Modal,
  Wait,
  Problem,
  Seg,
  Input,
  Select,
  Export,
  Table,
  Arrow,
  Dot,
  Bar,
  Empty,
  labels,
} from './ui';
import { Chart, metrics } from './chart';
import { ChoiceField } from './field-picker';
import { SegmentCard, Roots, PhraseHits } from './segment-cards';
import { directoriesFor, pageRuleExpression } from './segment-model';
import { groupsArgs, countryName, Lazy } from './dashboard';
import { groupFilters, rulesRx, escapeRx } from './filters';
type Rule = { value: string; type: string };
import { mergeGroups, isContent, brandDim, brandLabel, compatible, deviceLabel } from './filter-model';
export function Presets() {
  const tx = useText();
  const w = useWork(),
    ctx = { ...w, days: 90, start: '', end: '', filters: [] };
  const presets = useRead('get_segment_trends', {
    site_url: w.site,
    days: 90,
    include_daily: true,
    search_type: w.type,
  });
  const groups = useRead('get_topic_clusters', groupsArgs(ctx), !queryless(w.type));
  const pref = usePref<Obj[]>('groups:' + w.site, []),
    [roots, open] = useState(false);
  const locals = pref.value;
  const cards = mergeGroups(presets.data?.groups || [], locals, w.profile.lang);
  const archived = locals.filter((g) => g.hidden);
  async function recover(id: string) {
    try {
      await pref.save(locals.filter((g) => g.id !== id));
      w.refresh();
      w.notify(tx('已恢复默认预设'));
    } catch (e) {
      w.notify(errorText(e));
    }
  }
  const clusters: Obj[] = groups.data?.clusters || [],
    ideas: Obj[] = groups.data?.suggestions || [];
  const directory = useRead('query_gsc', rawArgs(ctx, ['page'], { row_limit: 25000 }));
  const folders = React.useMemo(() => directoriesFor(directory.data?.rows || []), [directory.data]);
  const period = presets.data?.current_period ?? groups.data?.window;
  const previous = presets.data?.previous_period ?? groups.data?.previous_window;
  const contents = cards.filter(isContent);
  const ordinary = cards.filter((g) => !isContent(g));
  const reader = w.user.reader;
  const grid = (items: Obj[], kind: 'content' | 'preset' | 'directory' | 'topic') => (
    <div className="segment-grid">
      {items.map((g) => (
        <Lazy height={208} key={kind + '/' + g.id}>
          <SegmentCard g={g} kind={kind} period={period} previous={previous} />
        </Lazy>
      ))}
    </div>
  );
  return (
    <div className="stack segment-report">
      <section className="stack">
        <div className="between segment-heading">
          <h3>{tx('我的预设')}</h3>
          {!reader && (
            <Btn icon={<Plus />} onClick={() => w.detail('preset', {})}>
              {tx('新建预设')}
            </Btn>
          )}
        </div>
        {!reader && archived.length > 0 && (
          <details className="fine">
            <summary>
              {tx('已移除')} · {archived.length}
            </summary>
            {archived.map((x) => (
              <div key={x.id} className="between">
                <span className="clip sensitive">{x.name}</span>
                <Btn sm onClick={() => recover(x.id)}>
                  {tx('还原')}
                </Btn>
              </div>
            ))}
          </details>
        )}
        {pref.error && <Problem message={pref.error} />}
        <Wait state={presets} table>
          {grid(ordinary, 'preset')}
          {!ordinary.length && <Empty title={tx('还没有预设')} />}
        </Wait>
      </section>
      {!queryless(w.type) && (
        <section className="stack">
          <div className="row wrap segment-heading">
            <h3>{tx('主题分组')}</h3>
            <span className="right" />
            {!reader && (
              <>
                <Btn icon={<WandSparkles />} onClick={() => open(true)}>
                  {tx('高频词根')}
                </Btn>
                <Btn icon={<Plus />} onClick={() => w.detail('cluster', {})}>
                  {tx('新建主题')}
                </Btn>
              </>
            )}
          </div>
          <Wait state={groups}>
            {grid(clusters, 'topic')}
            {!clusters.length && <div className="panel segment-empty">{tx('还没有主题分组。')}</div>}
          </Wait>
        </section>
      )}
      <section className="stack">
        <div className="between segment-heading">
          <h3>{tx('页面分组')}</h3>
          {!reader && (
            <Btn icon={<Plus />} onClick={() => w.detail('preset', { kind: 'content', dimension: 'page' })}>
              {tx('新建分组')}
            </Btn>
          )}
        </div>
        <Wait state={presets}>
          {contents.length ? (
            grid(contents, 'content')
          ) : (
            <div className="panel segment-empty">
              {tx('还没有页面分组。可以按网址里的文字把页面分到一组，比如网址里包含 espresso 的页面。')}
            </div>
          )}
        </Wait>
      </section>
      <section className="stack">
        <h3 title={directory.data?.has_more ? tx('数据不完整') : undefined}>{tx('网站目录')}</h3>
        <Wait state={directory}>{grid(folders, 'directory')}</Wait>
      </section>
      {roots && <Roots ideas={ideas} clusters={clusters} close={() => open(false)} />}
    </div>
  );
}
export function ClusterInfo(props: { g: Obj; close: () => void }) {
  const w = useWork();
  return w.tab === 'preset_trends' ? <PhraseHits {...props} /> : <FullClusterInfo {...props} />;
}
function FullClusterInfo({ g, close }: { g: Obj; close: () => void }) {
  const tx = useText();
  const w = useWork(),
    [term, set] = useState('');
  const f = groupFilters(g);
  const data = useRead(
    'query_gsc',
    rawArgs({ ...w, start: '', end: '', days: 90, filters: f }, ['query'], { row_limit: 25000 }),
  );
  const rows: Obj[] = (data.data?.rows || g.matched_queries || []).filter((r: Obj) =>
    r.query.toLowerCase().includes(term.toLowerCase().trim()),
  );
  return (
    <Modal
      title={g.name}
      close={close}
      width={900}
      footer={
        <>
          <Btn icon={<Pencil />} onClick={() => w.detail('cluster', g)}>
            {tx('编辑')}
          </Btn>
          <span className="right" />
          <Btn primary icon={<ArrowUpRight />} onClick={() => w.nav({ tab: '', filters: f })}>
            {tx('在仪表盘查看')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <Input value={term} onChange={set} placeholder={tx('搜索查询词...')} />
          <small>
            {num(rows.length)}
            {tx(' 个查询词')}
          </small>
          <span className="right" />
          <Export name={g.name} rows={rows} small />
        </div>
        {data.error && <Problem message={data.error} retry={data.retry} />}
        <Table
          rows={rows}
          defaultSort="clicks"
          cols={[
            { key: 'query', w: '43%' },
            'clicks',
            'impressions',
            'ctr',
            'position',
            {
              key: '',
              w: 85,
              render: (r) => (
                <Btn
                  sm
                  onClick={(e) => {
                    e.stopPropagation();
                    w.detail('cluster', {
                      ...g,
                      exclude: [...(g.exclude || []), { type: 'exact', value: r.query }],
                    });
                  }}
                >
                  {tx('排除')}
                </Btn>
              ),
            },
          ]}
          click={(r) => w.detail('query', r.query)}
        />
      </div>
    </Modal>
  );
}
const langs = [
  '#9ca3af',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#fa7b23',
];
function langLabel(key: string, lang: string) {
  if (key === '__other__' || !key) return lang === 'en' ? 'Primary language' : '主语言';
  try {
    const code = key.startsWith('/') ? key.slice(1) : key.split('.')[0];
    return (
      new Intl.DisplayNames([lang === 'en' ? 'en' : 'zh-CN'], { type: 'language' }).of(
        code.replaceAll('_', '-'),
      ) || key
    );
  } catch {
    return key;
  }
}
function langFilter(key: string, groups: Obj[]): Filter {
  const primary = key === '__other__',
    codes = primary
      ? groups.filter((x) => x.group_name !== key).map((x) => escapeRx(x.group_name))
      : [escapeRx(key)];
  return {
    dimension: 'page',
    operator: primary ? 'excludingRegex' : 'includingRegex',
    expression: '(?i)^https?://[^/]+(?:' + (codes.join('|') || '/never-match-language') + ')(?:/|$)',
  };
}
export function International() {
  const tx = useText();
  const w = useWork(),
    [metric, set] = useState('clicks'),
    [hidden, hide] = useState<string[]>([]);
  const state = useRead('get_international_seo', { site_url: w.site, days: 90, search_type: w.type });
  const d = state.data;
  const scope = JSON.stringify([w.site, w.type, d?.current_period, d?.previous_period]);
  const [expanded, expand] = useState('');
  const legend = useRef<HTMLDivElement>(null);
  const [legendH, measure] = useState(24);
  const lang = w.profile.lang === 'en' ? 'en' : 'zh';
  const prevLabel = periodLabel(d?.previous_period?.start, d?.previous_period?.end, lang);
  useEffect(() => {
    const el = legend.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      measure(Math.max(24, Math.round(entry.contentRect.height))),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scope, d]);
  useEffect(() => {
    hide([]);
  }, [scope]);
  const list: Obj[] = d?.groups || [],
    leaders: Obj[] = d?.countries || [];
  const details = useAsync(
    'countries:' + scope,
    async () => {
      const [current, previous] = await Promise.all(
        [d.current_period, d.previous_period].map((p) =>
          loadData('query_gsc', countryDetailsArgs(w.site, w.type, p)),
        ),
      );
      if (
        current?.has_more ||
        previous?.has_more ||
        !current?.rows?.length ||
        !Array.isArray(previous?.rows) ||
        current.rows.length < d.country_count
      )
        throw Error(tx('国家数据不完整，请重试。'));
      return mergeCountries(current.rows, previous.rows, leaders);
    },
    expanded === scope && !!d?.previous_period && d?.country_count > leaders.length,
  );
  const countries: Obj[] = details.data || leaders;
  const trend = useAsync(
    'lang' + scope + JSON.stringify(list.map((g) => g.group_name)),
    async () => {
      const data: Obj[] = byDay([], d.current_period.start, d.current_period.end);
      if (!w.user.reader) {
        // The web report groups the calendar into 30-day windows with two
        // pages per window, while the summary totals use the complete period.
        const names = list.map((g) => g.group_name);
        const windows = await Promise.all(
          data
            .filter((_, i) => i % 30 === 0)
            .map(async (first, index) => {
              const args = {
                site_url: w.site,
                search_type: w.type,
                names,
                start_date: first.date,
                end_date: data[Math.min(data.length - 1, index * 30 + 29)].date,
              };
              const firstPage = await loadData('@language-days', { ...args, start_row: 0 });
              if (!firstPage.has_more) return firstPage;
              const second = await loadData('@language-days', { ...args, start_row: 25000 });
              return { rows: [...firstPage.rows, ...second.rows], has_more: second.has_more };
            }),
        );
        return {
          rows: languageCalendar(
            data,
            windows.map((x) => x.rows),
          ),
          truncated: windows.some((x) => x.has_more),
        };
      }
      const series = await Promise.allSettled(
        list.slice(0, 18).map(async (g) => {
          const k = g.group_name;
          const r = await loadData(
            'query_gsc',
            rawArgs(
              {
                ...w,
                days: 90,
                start: d.current_period.start,
                end: d.current_period.end,
                filters: [langFilter(k, list)],
              },
              ['date'],
              {
                row_limit: 500,
              },
            ),
          );
          const dict = new Map(r.rows.map((x: Obj) => [x.date, x]));
          data.forEach((x) => {
            x[k] = dict.get(x.date) || null;
          });
        }),
      );
      const failed = series.find((s) => s.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
      return { rows: data, truncated: false };
    },
    !!list.length,
  );
  const custom: Obj = Object.fromEntries(
    list
      .slice(0, 18)
      .map((g, i) => [
        g.group_name,
        { color: langs[i % langs.length], title: langLabel(g.group_name, lang) },
      ]),
  );
  const keys = Object.keys(custom).filter((k) => !hidden.includes(k));
  const chart = (trend.data?.rows || []).map((d: Obj) =>
    Object.fromEntries([['date', d.date], ...keys.map((k) => [k, d[k]?.[metric]])]),
  );
  function section(isGeo: boolean) {
    const title = isGeo ? '国家详情' : '语言详情',
      items = isGeo ? countries : list,
      top = Math.max(1, ...items.map((g) => g.clicks));
    const cell = (r: Obj, k: string) => (
      <div
        className={'stat-val ' + k}
        title={
          k !== 'position' && r['prev_' + k] != null
            ? tx('上一周期') +
              (prevLabel ? (lang === 'en' ? ' (' + prevLabel + ')' : '（' + prevLabel + '）') : '') +
              (lang === 'en' ? ': ' : '：') +
              num(r['prev_' + k])
            : undefined
        }
      >
        <b>{k === 'position' ? fixed(r[k]) : compact(r[k])}</b>
        <div>
          <Arrow
            n={k === 'position' ? r.position_change : delta(r[k], r['prev_' + k])}
            opposite={k === 'position'}
            precision={k === 'position' ? 1 : undefined}
            empty=""
          />
        </div>
      </div>
    );
    return (
      <section className={'panel language-detail ' + (isGeo ? 'country-detail' : '')}>
        <div className="headrow">
          <h3>{tx(title)}</h3>
          <span className="right" />
          {!isGeo && <Export rows={items} name={title} small />}
        </div>
        <Table
          rows={items}
          defaultSort="clicks"
          classname="language-table"
          cap={500}
          cols={[
            {
              key: isGeo ? 'country' : 'group_name',
              label: isGeo ? '国家' : '语言',
              w: '32%',
              render: (r) => (
                <div className="language-name">
                  <div className="row medium">
                    {isGeo ? (
                      <span className="clip" title={String(r.country).toUpperCase()}>
                        {String(r.country).toLowerCase() === 'zzz'
                          ? tx('未知地区')
                          : countryName(r.country, lang)}
                      </span>
                    ) : (
                      <>
                        <Dot color={custom[r.group_name]?.color} />
                        <span className="clip">{langLabel(r.group_name, lang)}</span>
                        <small>{r.group_name === '__other__' ? tx('其余 URL') : r.group_name}</small>
                      </>
                    )}
                  </div>
                  <Bar v={r.clicks} max={top} color="#4285f4" thin />
                </div>
              ),
            },
            ...(!isGeo
              ? [{ key: 'page_count', label: '页数', w: '11.695%', render: (r: Obj) => num(r.page_count) }]
              : []),
            { key: 'clicks', w: isGeo ? '12.943%' : '13.725%', render: (r) => cell(r, 'clicks') },
            ...(isGeo
              ? [
                  {
                    key: 'click_share',
                    w: '14.893%',
                    label: '点击占比',
                    render: (r: Obj) => pct(r.click_share),
                  },
                ]
              : []),
            { key: 'impressions', w: isGeo ? '15.837%' : '16.795%', render: (r) => cell(r, 'impressions') },
            { key: 'ctr', w: isGeo ? '12.598%' : '13.36%', render: (r) => pct(r.ctr) },
            { key: 'position', render: (r) => cell(r, 'position') },
          ]}
          click={(r) =>
            w.nav({
              tab: '',
              days: 90,
              start: '',
              end: '',
              filters: [
                isGeo
                  ? { dimension: 'country', operator: 'equals', expression: r.country }
                  : langFilter(r.group_name, list),
              ],
            })
          }
        />
        {isGeo && details.error && <Problem message={details.error} retry={details.retry} />}
        {isGeo && d?.country_count > countries.length && !details.error && (
          <button
            type="button"
            className="all-markets"
            disabled={details.loading}
            aria-busy={details.loading}
            onClick={() => expand(scope)}
          >
            {details.loading
              ? tx('正在读取…')
              : tx('显示全部') + ' ' + num(d.country_count) + ' ' + tx('个国家')}
          </button>
        )}
      </section>
    );
  }
  return (
    <div className="stack international-report">
      <Wait state={state} table>
        <section className="panel p16 language-trend">
          <div className="between">
            <h3
              title={
                trend.data?.truncated
                  ? tx('趋势图每 30 天最多读取 50,000 行，语言详情按完整周期汇总。')
                  : undefined
              }
            >
              {tx('每日趋势')}
            </h3>
            <Seg
              small
              value={metric}
              options={[
                ['clicks', '点击'],
                ['impressions', '展示'],
              ]}
              onChange={set}
            />
          </div>
          <div className="language-chart">
            <Wait state={trend}>
              <Chart
                rows={chart}
                keys={keys}
                height={Math.max(100, 240 - legendH)}
                international
                compare={false}
                shared
                custom={custom}
              />
            </Wait>
            <div className="language-legend" ref={legend}>
              {Object.keys(custom).map((k) => (
                <button
                  key={k}
                  className="row fine gap4"
                  aria-pressed={!hidden.includes(k)}
                  style={{ color: custom[k].color, opacity: hidden.includes(k) ? 0.38 : 1 }}
                  onClick={() =>
                    hide(
                      hidden.includes(k)
                        ? hidden.filter((x) => x !== k)
                        : keys.length > 1
                          ? [...hidden, k]
                          : hidden,
                    )
                  }
                >
                  <Dot color={custom[k].color} />
                  {custom[k].title}
                </button>
              ))}
            </div>
          </div>
        </section>
        {section(false)}
        {section(true)}
      </Wait>
    </div>
  );
}

const ruleNames = { contains: '包含', exact: '完全匹配', prefix: '开头是', suffix: '结尾是', regex: '正则' };
const normalize = (r: any): Rule =>
  typeof r === 'string'
    ? { type: 'contains', value: r }
    : { type: r.type || 'contains', value: r.value || '' };
const blankRule = () => ({ type: 'contains', value: '' });
function Rules({
  label,
  rules,
  update,
  help,
  addText,
  placeholder,
}: {
  label: string;
  rules: Rule[];
  update: (r: Rule[]) => void;
  help: string;
  addText: string;
  placeholder: string;
}) {
  const tx = useText();
  return (
    <div className="stack tight">
      <label className="field">
        {tx(label)}
        <span className="fine">{tx(help)}</span>
      </label>
      {rules.map((r, i) => (
        <div key={i} className="row">
          <ChoiceField
            label={tx('匹配方式')}
            options={ruleNames}
            value={r.type}
            onChange={(type) => update(rules.map((x, j) => (i === j ? { ...x, type } : x)))}
          />
          <input
            className="textctl grow"
            placeholder={tx(placeholder)}
            aria-label={tx(label) + (i + 1)}
            value={r.value}
            onChange={(e) => update(rules.map((x, j) => (i === j ? { ...x, value: e.target.value } : x)))}
            onPaste={(e) => {
              const val = e.clipboardData
                .getData('text')
                .trim()
                .split(/\r?\n/)
                .map((t) => t.trim())
                .filter(Boolean);
              if (val.length > 1) {
                e.preventDefault();
                update(
                  [
                    ...rules.slice(0, i),
                    ...val.map((x) => ({ type: r.type, value: x })),
                    ...rules.slice(i + 1),
                  ].slice(0, 100),
                );
              }
            }}
          />
          <IconBtn title={tx('删除')} onClick={() => update(rules.filter((_, k) => k !== i))}>
            <X />
          </IconBtn>
        </div>
      ))}
      <div>
        <button
          className="bare"
          onClick={() => {
            if (rules.length < 100) update([...rules, blankRule()]);
          }}
          disabled={rules.length >= 100}
        >
          <Plus />
          {tx(addText)}
        </button>
      </div>
    </div>
  );
}
const cleanRules = (xs: Rule[]) => xs.map((x) => ({ ...x, value: x.value.trim() })).filter((x) => x.value);
export function RuleEditor({ g, content = false, close }: { g: Obj; content?: boolean; close: () => void }) {
  const tx = useText();
  const w = useWork(),
    existing = !!g.id,
    [name, label] = useState(g.name || ''),
    [include, update] = useState<Rule[]>(
      g.rules?.map(normalize) || [
        g.expression
          ? { type: g.operator === 'includingRegex' ? 'regex' : 'contains', value: g.expression }
          : blankRule(),
      ],
    ),
    [exclude, omit] = useState<Rule[]>((g.exclude || []).map(normalize)),
    [err, fail] = useState(''),
    [busy, run] = useState(false),
    [del, remove] = useState(false);
  const pref = usePref<Obj[]>('groups:' + w.site, [], content),
    groups = useRead(
      'get_topic_clusters',
      groupsArgs({ ...w, days: w.tab === 'preset_trends' ? 90 : w.days }),
      !content,
    );
  const main = cleanRules(include),
    except = cleanRules(exclude);
  const duplicated = (content ? pref.value : groups.data?.clusters || []).some(
    (item: Obj) => item.name.trim().toLowerCase() === name.trim().toLowerCase() && item.id !== g.id,
  );
  async function submit() {
    if (busy) return;
    run(true);
    fail('');
    try {
      if (duplicated && !del) throw Error('已存在同名分组。');
      if (!del && (!main.length || !name.trim())) throw Error('请填写名称和匹配规则。');
      if (content) {
        const id = g.id || 'page-' + crypto.randomUUID();
        const item = {
          id,
          name: name.trim(),
          kind: 'content',
          rules: main,
          exclude: except,
          dimension: 'page',
          operator: 'includingRegex',
          expression: pageRuleExpression(main),
          more_conditions: except.length
            ? [{ dimension: 'page', operator: 'excludingRegex', expression: pageRuleExpression(except) }]
            : [],
        };
        await pref.save([...pref.value.filter((v) => v.id !== id), ...(del ? [] : [item])]);
      } else {
        const different = existing && name.trim() !== g.name;
        const args = {
          site_url: w.site,
          ...(!del ? { clusters: [{ name: name.trim(), rules: main, exclude: except }] } : {}),
          ...(del || different ? { delete_names: [g.name] } : {}),
        };
        await mutate('save_topic_clusters', args);
      }
      w.refresh();
      w.notify((content ? '页面分组' : '主题') + (del ? '已删除' : '已保存'));
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  const saved = content ? pref.value.some((v) => v.id === g.id) : existing;
  return (
    <Modal
      title={(existing ? tx('编辑') : tx('新建')) + (content ? tx('页面分组') : tx('主题'))}
      close={busy ? () => {} : close}
      klass="seg-dialog rule-panel"
      footer={
        <>
          {saved && !del && (
            <Btn className="bad" sm icon={<Trash2 />} onClick={() => remove(true)} disabled={busy}>
              {tx('删除')}
            </Btn>
          )}
          <span className="grow" />
          <Btn sm disabled={busy} onClick={() => (del ? remove(false) : close())}>
            {tx('取消')}
          </Btn>
          <Btn
            sm
            primary
            disabled={
              busy ||
              (!del &&
                (!name.trim() ||
                  !main.length ||
                  duplicated ||
                  pref.loading ||
                  groups.loading ||
                  !!groups.error))
            }
            onClick={submit}
          >
            {busy ? tx('处理中…') : del ? tx('确认删除') : tx('保存')}
          </Btn>
        </>
      }
    >
      <div className="stack rule-body">
        {del ? (
          <p>
            {tx('确认删除')}
            {content ? tx('私有站中的页面分组') : tx('原站主题')}「{g.name}
            {tx('」？删除后无法还原规则。')}
          </p>
        ) : (
          <>
            <label className="field">
              {content ? tx('分组名称') : tx('主题名称')}
              <input
                className="textctl"
                autoFocus
                placeholder={content ? tx('例如：咖啡机产品页') : tx('例如：核心产品、价格对比、使用教程')}
                value={name}
                maxLength={100}
                onChange={(e) => label(e.target.value)}
              />
            </label>
            {duplicated && <small className="bad">{tx('名称重复，请更换名称。')}</small>}
            <Rules
              label={content ? tx('页面网址') : tx('匹配规则')}
              rules={include}
              update={update}
              help={
                content
                  ? '网址符合任意一条，就算进这个分组。不区分大小写。「完全匹配」「开头是」填网址里域名后面的部分，比如 /pricing；填完整网址就只算那个域名。一次粘贴多行，会每行加一条。'
                  : '查询词符合任意一条，就算进这个主题。不区分大小写。'
              }
              addText="添加规则"
              placeholder={content ? tx('espresso 或 /pricing') : tx('例如 api plan')}
            />
            <hr className="hairline" />
            <Rules
              label={content ? tx('不想要的页面') : tx('不想要的查询词（可选）')}
              rules={exclude}
              update={omit}
              help={
                content
                  ? '网址符合下面任意一条，就不算进这个分组（即使它符合上面的规则）。'
                  : '查询词符合下面任意一条，就不算进这个主题（即使它符合上面的规则）。在表格里的查询词上点「排除」，也会加到这里。'
              }
              addText={content ? '添加' : '添加不想要的词'}
              placeholder={content ? '/archive' : tx('例如 free')}
            />
          </>
        )}
        {(err || groups.error) && <Problem message={err || groups.error} />}
      </div>
    </Modal>
  );
}

export function EditPreset({ g, close }: { g: Obj; close: () => void }) {
  const tx = useText(),
    w = useWork();
  const pref = usePref<Obj[]>('groups:' + w.site, []);
  const [name, label] = useState(g.name || ''),
    [desc, describe] = useState(g.description || '');
  const [conditions, set] = useState<Filter[]>(
    g.dimension ? groupFilters(g) : [{ dimension: 'query', operator: 'contains', expression: '' }],
  );
  const [saving, busy] = useState(false),
    [confirm, ask] = useState(false),
    [err, fail] = useState('');
  const patch = (i: number, next: Partial<Filter>) =>
    set(conditions.map((v, j) => (i === j ? { ...v, ...next } : v)));
  const local = pref.value.find((v) => v.id === g.id);
  const source = !!g.id && (!local || local.provider === true || g.sourceName);
  const pending = conditions.some((c) => !c.expression.trim()) || pref.loading || saving;
  async function save(op = 'save') {
    if (saving || pref.loading) return;
    busy(true);
    fail('');
    try {
      const id = g.id || crypto.randomUUID();
      const other = pref.value.filter((v) => v.id !== id);
      if (op === 'save') {
        if (!compatible(conditions)) throw Error(tx('品牌分类不能与查询词筛选同时使用。'));
        if (conditions.filter((c) => c.dimension === brandDim).length > 1)
          throw Error(tx('请选择一项品牌分类。'));
        if (other.some((v) => !v.hidden && String(v.name).trim().toLowerCase() === name.trim().toLowerCase()))
          throw Error(tx('已有同名预设。'));
        const item = {
          id,
          kind: g.kind === 'content' || String(id).startsWith('page-') ? 'content' : 'preset',
          name: name.trim(),
          description: desc.trim(),
          provider: !!source,
          ...conditions[0],
          more_conditions: conditions.slice(1),
        };
        await pref.save([...other, item]);
      } else if (op === 'remove' && source)
        await pref.save([...other, { id, hidden: true, provider: true, name: g.name }]);
      else await pref.save(other);
      w.refresh();
      w.notify(tx(op === 'save' ? '预设已保存' : op === 'remove' ? '已移除预设' : '已恢复默认预设'));
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      busy(false);
    }
  }
  const types: [string, string][] = [
    ['query', '查询词'],
    ['page', '页面'],
    ['country', '国家'],
    ['device', '设备'],
    [brandDim, '品牌分类'],
  ];
  const methods: [string, string][] = [
    ['contains', '包含'],
    ['notContains', '不包含'],
    ['equals', '等于'],
    ['includingRegex', '正则'],
    ['excludingRegex', '非正则'],
  ];
  return (
    <Modal
      title={tx(g.quick ? '存为预设' : g.name ? '编辑预设' : '新建预设')}
      close={close}
      width={512}
      klass="seg-dialog edit-segment"
      footer={
        <>
          {g.id ? (
            <>
              <Btn
                className="bad"
                disabled={saving || pref.loading}
                onClick={() => (confirm ? save('remove') : ask(true))}
              >
                {tx(confirm ? '确认移除' : '移除')}
              </Btn>
              {local && source && (
                <Btn sm disabled={saving} onClick={() => save('reset')}>
                  {tx('还原')}
                </Btn>
              )}
            </>
          ) : (
            <Btn
              icon={<Plus size={14} />}
              onClick={() =>
                set([...conditions, { dimension: 'query', operator: 'contains', expression: '' }])
              }
            >
              {tx('添加条件')}
            </Btn>
          )}
          <span className="grow" />
          <Btn onClick={close}>{tx('取消')}</Btn>
          <Btn primary disabled={!name.trim() || pending} onClick={() => save()}>
            {tx('保存')}
          </Btn>
        </>
      }
    >
      <div className="stack preset-form">
        <input
          autoFocus
          className="textctl sensitive"
          maxLength={100}
          placeholder={tx('名称')}
          aria-label={tx('名称')}
          value={name}
          onChange={(e) => label(e.target.value)}
        />
        <input
          className="textctl sensitive"
          maxLength={500}
          placeholder={tx('说明（选填）')}
          aria-label={tx('说明（选填）')}
          value={desc}
          onChange={(e) => describe(e.target.value)}
        />
        {conditions.map((c, i) => {
          const brand = c.dimension === brandDim,
            device = c.dimension === 'device',
            country = c.dimension === 'country';
          const placeholder = country
            ? 'USA'
            : device
              ? 'MOBILE'
              : c.dimension === 'page'
                ? '/blog/'
                : tx('输入匹配内容');
          return (
            <div key={i} className="stack fieldline">
              <div className="between">
                <Seg
                  small
                  aria={tx('筛选维度')}
                  options={
                    c.dimension === 'searchAppearance' ? [...types, ['searchAppearance', '搜索外观']] : types
                  }
                  value={c.dimension}
                  onChange={(dimension) =>
                    patch(i, {
                      dimension,
                      operator: [brandDim, 'device', 'country'].includes(dimension) ? 'equals' : c.operator,
                      expression: dimension === brandDim ? 'BRANDED' : '',
                    })
                  }
                />
                {conditions.length > 1 && (
                  <IconBtn title={tx('删除')} onClick={() => set(conditions.filter((_, j) => i !== j))}>
                    <X size={13} />
                  </IconBtn>
                )}
              </div>
              {brand ? (
                <div>
                  <Seg
                    small
                    options={[
                      ['BRANDED', '品牌词'],
                      ['NON_BRANDED', '非品牌词'],
                    ]}
                    aria={tx('品牌分类')}
                    value={c.expression}
                    onChange={(expression) => patch(i, { expression })}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <Seg
                      small
                      aria={tx('匹配方式')}
                      options={c.operator === 'notEquals' ? [...methods, ['notEquals', '不等于']] : methods}
                      value={c.operator}
                      onChange={(operator) => patch(i, { operator })}
                    />
                  </div>
                  <textarea
                    className="textctl sensitive"
                    spellCheck={false}
                    aria-label={tx('条件') + ' ' + (i + 1)}
                    maxLength={4096}
                    placeholder={placeholder}
                    value={c.expression}
                    onChange={(e) => patch(i, { expression: e.target.value })}
                  />
                  {(device || country) && c.expression && (
                    <small className="expression-hint">
                      {country ? countryName(c.expression, w.profile.lang) : tx(deviceLabel(c.expression))}
                    </small>
                  )}
                </>
              )}
            </div>
          );
        })}
        {g.id && (
          <div>
            <Btn
              sm
              icon={<Plus />}
              onClick={() =>
                set([...conditions, { dimension: 'query', operator: 'contains', expression: '' }])
              }
            >
              {tx('添加条件')}
            </Btn>
          </div>
        )}
        {confirm && <p className="fine">{tx('仅在本站移除此预设。')}</p>}
        {err && <Problem message={err} />}
      </div>
    </Modal>
  );
}
