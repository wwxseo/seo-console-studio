'use client';
import { inference } from './inference';
import { useText } from './i18n';
import React, { useState, useMemo } from 'react';
import {
  FlaskConical,
  Plus,
  Pencil,
  Trash2,
  Sparkles,
  ChevronRight,
  ArrowUpRight,
  Copy as CopyIcon,
} from 'lucide-react';
import {
  useWork,
  useRead,
  useAsync,
  usePref,
  day,
  dateZH,
  num,
  compact,
  fixed,
  pct,
  delta,
  domain,
  byDay,
  path,
  countDays,
  change,
  loadData,
  rawArgs,
  split,
  uniq,
  queryless,
  searchTypes,
  aggregate,
  errorText,
  type Obj,
} from './data';
import {
  Select,
  Btn,
  IconBtn,
  Input,
  Table,
  Wait,
  Empty,
  Export,
  Problem,
  Notice,
  Copy,
  Modal,
  Seg,
  Bar,
  TotalStrip,
  labels,
  Arrow,
  Ext,
  Dot,
} from './ui';
import { Chart, metrics } from './chart';
import { exactRE } from './insights';
import { balancePages, trialRules, trialFilters, type UrlRule } from './trial-model';
import { ChoiceField, DayField } from './field-picker';
import { pageRuleExpression } from './segment-model';
import { X } from 'lucide-react';
const trialTypes = { ...searchTypes, genai: '生成式 AI' };
const ruleTypes = { contains: '包含', exact: '精确', prefix: '开头是', suffix: '结尾是', regex: '正则' };
export type Trial = {
  id: string;
  name: string;
  summary: string;
  start: string;
  end: string;
  baseline: number;
  buffer: number;
  type: string;
  mode: string;
  a: string;
  b: string;
  ruleA: string;
  ruleB: string;
  rulesA?: UrlRule[];
  rulesB?: UrlRule[];
  paused?: boolean;
  shared?: boolean;
};
function blank(type = 'web'): Trial {
  return {
    id: '',
    name: '',
    summary: '',
    start: day(-14),
    end: '',
    baseline: 28,
    buffer: 0,
    type,
    mode: 'urls',
    a: '',
    b: '',
    ruleA: '',
    ruleB: '',
  };
}
export function urlsFor(s: string, site: string) {
  const root = site.startsWith('sc-domain:') ? 'https://' + domain(site) + '/' : site;
  return uniq(
    split(s).map((v) => {
      try {
        const url = new URL(v, root);
        if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error();
        if (
          site.startsWith('sc-domain:')
            ? url.hostname !== domain(site) && !url.hostname.endsWith('.' + domain(site))
            : !url.href.startsWith(site)
        )
          return '';
        url.hash = '';
        return url.href;
      } catch {
        return '';
      }
    }),
  );
}
const dateOptions = (d: number[]) => Object.fromEntries(d.map((x) => [String(x), x + ' 天']));
const groupNames = ['实验组', '对照组'];

const period = (c: Trial) => ({
  begin: day(-c.baseline, c.start),
  end: c.end && c.end < day(-2) ? c.end : day(-2),
  after: day(c.buffer, c.start),
});
async function readRows(site: string, c: Trial, dims: string[], regex?: string, omit?: string) {
  const dates = period(c);
  const r = await loadData('query_gsc', {
    site_url: site,
    search_type: c.type,
    dimensions: dims,
    start_date: dates.begin,
    end_date: dates.end,
    row_limit: 25000,
    ...(regex ? { dimension_filter_groups: [{ filters: trialFilters(regex, omit) }] } : {}),
  });
  return r;
}
const newTrialRule = (): UrlRule => ({ type: 'prefix', value: '' });
const initialRules = (v: UrlRule[] | undefined, legacy: string) =>
  v?.length ? v : [legacy ? { type: 'regex', value: legacy } : newTrialRule()];
function RuleFields({
  name,
  items,
  update,
}: {
  name: string;
  items: UrlRule[];
  update: (items: UrlRule[]) => void;
}) {
  const tx = useText();
  return (
    <div className="stack tight trial-rules">
      <b>{tx(name)}</b>
      {items.map((r, i) => (
        <div className="row" key={i}>
          <ChoiceField
            value={r.type}
            options={ruleTypes}
            onChange={(type) => update(items.map((x, j) => (j === i ? { ...x, type } : x)))}
          />
          <input
            type="text"
            className="textctl grow"
            aria-label={tx(name) + ' ' + (i + 1)}
            placeholder="/blog/guides/"
            value={r.value}
            onChange={(e) => update(items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
          />
          {items.length > 1 && (
            <button
              type="button"
              className="iconbtn"
              title={tx('删除')}
              onClick={() => update(items.filter((_, j) => i !== j))}
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      <button
        className="trial-add"
        disabled={items.length >= 100}
        onClick={() => update([...items, newTrialRule()])}
      >
        + {tx('添加规则')}
      </button>
    </div>
  );
}
function Editor({
  item,
  save,
  close,
}: {
  item: Trial;
  save: (e: Trial) => Promise<void>;
  close: () => void;
}) {
  const tx = useText();
  const w = useWork(),
    [c, set] = useState<Trial>(item),
    [rulesA, changeA] = useState<UrlRule[]>(initialRules(item.rulesA, item.ruleA)),
    [rulesB, changeB] = useState<UrlRule[]>(initialRules(item.rulesB, item.ruleB)),
    [prefix, setPrefix] = useState('/'),
    [preview, showPreview] = useState<ReturnType<typeof balancePages> | null>(null),
    [err, fail] = useState(''),
    [busy, run] = useState(false),
    [share, sharing] = useState(!!item.shared);
  const edit = (x: Partial<Trial>) => {
    set((old) => ({ ...old, ...x }));
    fail('');
  };
  const [a, b] = [urlsFor(c.a, w.site), urlsFor(c.b, w.site)],
    conflicts = a.filter((v) => b.includes(v));
  async function automatic() {
    if (busy) return;
    run(true);
    fail('');
    showPreview(null);
    try {
      const args = {
        site_url: w.site,
        search_type: c.type,
        days: 28,
        dimensions: ['page'],
        row_limit: 25000,
      };
      const folder = prefix.trim() || '/';
      const list = await loadData('query_gsc', args);
      let pair = balancePages(list.rows, folder);
      if (list.has_more && pair.count < 20) {
        const rx = pageRuleExpression([{ type: 'prefix', value: folder }]);
        const extra = await loadData('query_gsc', {
          ...args,
          dimension_filter_groups: [{ filters: trialFilters(rx) }],
        });
        pair = balancePages(extra.rows, folder);
      }
      if (!pair.count) throw Error(tx('至少需要两个页面才能自动均衡。'));
      showPreview(pair);
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  const applyPair = () => {
    if (!preview) return;
    const [a, b] = preview.pair.map((rows) => rows.map((x) => x.page).join('\n'));
    edit({ mode: 'urls', a, b });
  };
  async function submit() {
    if (busy) return;
    run(true);
    fail('');
    try {
      if (!c.name.trim()) throw Error('请输入实验名称。');
      if (
        !c.start ||
        c.start > day(0) ||
        (c.end && c.end < day(c.buffer, c.start)) ||
        day(-c.baseline, c.start) < day(-485)
      )
        throw Error('请检查上线日、结束日期及基线期，日期需在 GSC 可查询的范围内。');
      let ruleA = c.ruleA,
        ruleB = c.ruleB;
      if (c.mode === 'balance' && !preview) throw Error(tx('请先生成均衡分组。'));
      if (c.mode === 'urls') {
        if (!a.length || !b.length || [...a, ...b].includes(''))
          throw Error('两组都需填写本站 URL，可以填写完整网址或路径。');
        if (conflicts.length) throw Error('两组页面存在重叠，请移除重复项。');
      } else if (c.mode === 'rules') {
        ruleA = trialRules(rulesA);
        ruleB = trialRules(rulesB);
        if (!ruleA || !ruleB || ruleA === ruleB) throw Error(tx('请为两组填写不同的 URL 正则表达式。'));
        await Promise.all([
          readRows(w.site, c, ['date'], ruleA),
          readRows(w.site, c, ['date'], ruleB, ruleA),
        ]);
      }
      const assignment =
        c.mode === 'balance' && preview ? preview.pair.map((rows) => rows.map((x) => x.page)) : [a, b];
      await save({
        ...c,
        shared: share,
        name: c.name.trim(),
        id: c.id || crypto.randomUUID(),
        a: assignment[0].join('\n'),
        b: assignment[1].join('\n'),
        mode: c.mode === 'balance' ? 'urls' : c.mode,
        rulesA,
        rulesB,
        ruleA,
        ruleB,
      });
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      title={c.id ? tx('编辑实验') : tx('新建实验')}
      close={busy ? () => {} : close}
      width={672}
      klass="trial-dialog"
      footer={
        <>
          <Btn disabled={busy} onClick={close}>
            {tx('取消')}
          </Btn>
          <Btn primary disabled={busy} onClick={submit}>
            {busy ? tx('处理中…') : c.id ? tx('保存实验') : tx('创建实验')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          {tx('实验名称')}
          <input
            autoFocus
            className="textctl"
            value={c.name}
            maxLength={120}
            placeholder={tx('例如：商品页 Title 增加价格与实时库存标签')}
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="muted">{tx('改动说明（可选）')}</span>
          <input
            className="textctl"
            placeholder={tx('记录上线了什么模板或内容改动，便于回溯')}
            value={c.summary}
            maxLength={1500}
            onChange={(e) => edit({ summary: e.target.value })}
          />
        </label>
        <div className="grid2 trial-dates">
          <div className="field">
            <span>{tx('改动上线日')}</span>
            <DayField value={c.start} onChange={(start) => edit({ start })} />
          </div>
          <div className="field">
            <span className="muted">{tx('结束日期（可选，留空持续追踪）')}</span>
            <DayField value={c.end} minimum={c.start} onChange={(end) => edit({ end })} clearable />
          </div>
        </div>
        <div className="grid3">
          <label className="field">
            {tx('基线期天数')}
            <ChoiceField
              options={dateOptions([14, 28, 56, 90])}
              value={c.baseline}
              onChange={(v) => edit({ baseline: +v })}
            />
          </label>
          <label className="field">
            {tx('缓冲期')}
            <ChoiceField
              options={dateOptions([0, 2, 5, 7])}
              value={c.buffer}
              onChange={(v) => edit({ buffer: +v })}
            />
          </label>
          <label className="field">
            {tx('搜索类型')}
            <ChoiceField
              options={trialTypes}
              value={c.type}
              onChange={(v) => {
                showPreview(null);
                edit({ type: v });
              }}
            />
          </label>
        </div>
        <div className="trial-options row wrap" role="group" aria-label={tx('分组')}>
          {Object.entries({ urls: '粘贴 URL 列表', rules: 'URL 匹配规则', balance: '自动均衡分 A/B 组' }).map(
            ([id, name]) => (
              <button
                key={id}
                disabled={busy}
                aria-pressed={c.mode === id}
                onClick={() => edit({ mode: id })}
              >
                {id === 'balance' && <Sparkles size={14} />}
                {tx(name)}
              </button>
            ),
          )}
        </div>
        {c.mode === 'urls' ? (
          <>
            <div className="grid2 trial-lists">
              {groupNames.map((s, i) => (
                <label key={s} className="field">
                  <span>
                    {tx(s)}
                    {tx(' URL（每行一条）')}
                  </span>
                  <textarea
                    className="textctl mono"
                    rows={4}
                    placeholder={'https://example.com/page-' + (i ? 'b' : 'a')}
                    value={i ? c.b : c.a}
                    onChange={(e) => edit({ [i ? 'b' : 'a']: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <div className="trial-options fine trial-counts">
              {tx('实验组 ')}
              {a.length}
              {tx(' 页 · 对照组 ')}
              {b.length}
              {tx(' 页 ·')}{' '}
              {conflicts.length ? (
                <span className="bad">
                  {tx('有 ')}
                  {conflicts.length}
                  {tx(' 页重复')}
                </span>
              ) : (
                tx('无跨组冲突')
              )}
            </div>
          </>
        ) : c.mode === 'rules' ? (
          <>
            <p className="fine trial-explain">
              {tx('页面符合任意一条规则即归入该组；查询对照组时会自动排除实验组规则，避免重叠。')}
            </p>
            <div className="grid2 trial-rule-grid">
              <RuleFields name="实验组" items={rulesA} update={changeA} />
              <RuleFields name="对照组" items={rulesB} update={changeB} />
            </div>
          </>
        ) : (
          <>
            <p className="fine trial-auto-info">
              {tx('输入目录前缀，实时拉取近 28 天 GSC 页面点击量，自动拆分为总流量接近的实验组和对照组。')}
            </p>
            <div className="row trial-generate">
              <input
                className="textctl mono grow"
                type="text"
                placeholder="/products/"
                aria-label={tx('路径前缀')}
                disabled={busy}
                value={prefix}
                onChange={(e) => {
                  setPrefix(e.target.value);
                  showPreview(null);
                  fail('');
                }}
              />
              <Btn primary disabled={busy} onClick={automatic}>
                {busy ? tx('加载中…') : tx('生成均衡分组')}
              </Btn>
            </div>
            {preview && (
              <div className="stack trial-preview">
                <div className="between">
                  <span>
                    {tx('已完成均衡配对')} {preview.count} vs {preview.count}
                    {tx(' 页 · 总点击差 ')}
                    {pct(preview.gap)}
                  </span>
                  <Btn primary sm onClick={applyPair}>
                    {tx('应用到 URL 列表')}
                  </Btn>
                </div>
                <div className="grid2">
                  {preview.pair.map((group, i) => (
                    <div className="panel p12" key={i}>
                      <b className="between">
                        <span>
                          {tx(groupNames[i])} ({preview.count})
                        </span>
                        <span>{num(preview.sums[i])}</span>
                      </b>
                      {group.slice(0, 5).map((x) => (
                        <div className="row fine mono" key={x.page}>
                          <span title={x.page} className="sensitive clip grow">
                            {path(x.page)}
                          </span>
                          <span>{num(x.clicks)}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        <label className="row fine">
          <input
            type="checkbox"
            className="check"
            checked={share}
            onChange={(e) => sharing(e.target.checked)}
          />
          {tx('与同站点团队成员共享（只读）')}
        </label>
        {share && <small>{tx('团队成员仅能查看分配给自己的站点中已共享的实验。')}</small>}

        {err && <Problem message={err} />}
      </div>
    </Modal>
  );
}

function expressionsFor(c: Trial, group: 'a' | 'b') {
  const chunks: string[][] = [];
  if (c.mode === 'urls') {
    for (const v of split(c[group])) {
      const last = chunks.at(-1);
      if (last && exactRE([...last, v]).length < 3800) last.push(v);
      else chunks.push([v]);
    }
  }
  return c.mode === 'urls' ? chunks.map(exactRE) : [group === 'a' ? c.ruleA : c.ruleB];
}
async function series(site: string, c: Trial, group: 'a' | 'b') {
  const { begin, end } = period(c);
  const expressions = expressionsFor(c, group);
  const reads = await Promise.all(
    expressions.map((rx) =>
      readRows(site, c, ['date'], rx, c.mode === 'rules' && group === 'b' ? c.ruleA : undefined),
    ),
  );
  const byDate = new Map<string, Obj[]>();
  for (const r of reads)
    for (const row of r.rows) byDate.set(row.date, [...(byDate.get(row.date) || []), row]);
  if (reads.some((r) => r.has_more || r.truncated || r.partial))
    throw new Error('数据不完整，请缩短实验窗口。');
  return byDay(
    [...byDate.entries()].map(([date, rows]) => ({ date, ...aggregate(rows) })),
    begin,
    end,
  ).map((r) => (byDate.has(r.date) ? r : { ...r, clicks: null, impressions: null })) as Obj[];
}
function TrialPages({ c, metric }: { c: Trial; metric: string }) {
  const w = useWork(),
    tx = useText();
  const state = useAsync('trial-pages' + w.site + JSON.stringify(c), async () => {
    const { begin, end, after } = period(c);
    const result: Obj[] = [];
    let partial = false;
    for (const group of ['a', 'b'] as const) {
      const pages = new Map<string, Obj>();
      for (const rx of expressionsFor(c, group)) {
        for (const [kind, lo, hi] of [
          ['pre', begin, day(-1, c.start)],
          ['post', after, end],
        ]) {
          if (hi < lo) continue;
          const data = await loadData('query_gsc', {
            site_url: w.site,
            search_type: c.type,
            dimensions: ['page'],
            start_date: lo,
            end_date: hi,
            row_limit: 25000,
            dimension_filter_groups: [
              { filters: trialFilters(rx, c.mode === 'rules' && group === 'b' ? c.ruleA : undefined) },
            ],
          });
          partial ||= !!(data.has_more || data.partial || data.truncated);
          for (const item of data.rows) {
            const row = pages.get(item.page) || { page: item.page, group: groupNames[group === 'a' ? 0 : 1] };
            row[kind] = {
              ...item,
              clicks: item.clicks / countDays(lo, hi),
              impressions: item.impressions / countDays(lo, hi),
            };
            pages.set(item.page, row);
          }
        }
      }
      result.push(...pages.values());
    }
    return { result, partial };
  });
  const rows: Obj[] = (state.data?.result || []).map((r: Obj) => ({
    page: r.page,
    group: tx(r.group),
    before: r.pre?.[metric] ?? null,
    after: r.post?.[metric] ?? null,
    difference: delta(r.post?.[metric], r.pre?.[metric]),
  }));
  return (
    <Wait state={state}>
      <div className="panel">
        <Export small rows={rows} name={'AB-pages-' + metric} />
        {state.data?.partial && <Notice>{tx('按页数据不完整')}</Notice>}
        <Table
          rows={rows}
          cols={[
            { key: 'page', label: tx('页面'), render: (r) => <span className="sensitive">{r.page}</span> },
            { key: 'group', label: tx('分组') },
            ...['before', 'after', 'difference'].map((k, i) => ({
              key: k,
              label: tx(['基线期', '观察期', '变化'][i]),
              render: (r: Obj) => (r[k] == null ? '—' : fixed(r[k], 2)),
            })),
          ]}
        />
      </div>
    </Wait>
  );
}
export function summariseTrial(rows: Obj[], c: Trial, metric: string) {
  const { after } = period(c),
    pre = rows.filter((x) => x.date < c.start),
    post = rows.filter((x) => x.date >= after);
  function value(list: Obj[]) {
    if (!list.length || list.some((x) => x.clicks == null)) return null;
    const v = (aggregate(list) as Obj)[metric];
    return v == null ? null : ['clicks', 'impressions'].includes(metric) ? v / list.length : v;
  }
  const baseline = value(pre),
    current = value(post);
  return {
    baseline,
    current,
    difference: delta(current, baseline),
    change: change(current, baseline),
    count: post.length,
  };
}
function TrialResult({ trial: c, metric }: { trial: Trial; metric: string }) {
  const tx = useText();
  const w = useWork(),
    state = useAsync(w.site + JSON.stringify(c), async () =>
      Promise.all([series(w.site, c, 'a'), series(w.site, c, 'b')]),
    );
  const stats = (state.data || []).map((x: Obj[], i: number) => ({
    name: groupNames[i],
    ...summariseTrial(x, c, metric),
  }));
  const [showPages, setPages] = useState(false);
  const weight = (r: Obj) => (['position', 'ctr'].includes(metric) ? r?.impressions : 1);
  const pairs = (state.data?.[0] || []).map((r: Obj, i: number) => ({
    date: r.date,
    wa: weight(r),
    wb: weight(state.data[1]?.[i]),
    trial: r[metric],
    control: state.data[1]?.[i]?.[metric],
  }));
  const estimate = inference(pairs, c.start, period(c).after);
  const daily = pairs.map((r: Obj) => ({
    date: r.date,
    trial: r.trial,
    control: r.control,
    expected:
      r.date >= period(c).after && estimate.offset != null && r.control != null
        ? r.control + estimate.offset
        : null,
  }));
  const ci = estimate.interval;
  const diff = delta(stats[0]?.difference, stats[1]?.difference),
    unit = metric === 'ctr' ? ' 个百分点' : metric === 'position' ? ' 位' : ' / 天';
  const fmt = (v: any) => (metric === 'ctr' ? pct(v, 2) : fixed(v, 2));
  return (
    <div className="stack p16">
      <Wait state={state}>
        {c.summary && <p className="fine">{c.summary}</p>}
        <div className="row wrap">
          <small>
            {tx('基线 ')}
            {period(c).begin} – {day(-1, c.start)}
            {tx(' · 观察期始于 ')}
            {period(c).after}
            {tx(' · 已有 ')}
            {stats[0]?.count} {tx('天数据')}
          </small>
          <div className="right">
            <Export small name={'AB-' + c.name} rows={daily} />
          </div>
        </div>
        <div className="panel">
          <Table
            rows={stats}
            cols={[
              'name',
              { key: 'baseline', label: '基线期', render: (r) => fmt(r.baseline) },
              { key: 'current', label: '观察期', render: (r) => fmt(r.current) },
              {
                key: 'difference',
                label: '变化量',
                render: (r) => (
                  <Arrow n={r.difference} precision={2} signed opposite={metric === 'position'} />
                ),
              },
              {
                key: 'change',
                label: '变化率',
                render: (r) => <Arrow n={r.change} percent signed opposite={metric === 'position'} />,
              },
            ]}
          />
        </div>
        <div className="row wrap">
          <Dot color="#4285f4" />
          {tx('实验组')}
          <Dot color="#8551cf" />
          {tx('对照组')}
          <div className="right">
            <b>{tx('扣除对照组变化后　')}</b>
            {diff == null ? (
              tx('数据积累中')
            ) : (
              <>
                <Arrow n={diff} signed precision={2} opposite={metric === 'position'} empty="0" />
                {unit}
              </>
            )}
          </div>
        </div>
        <div className="row wrap">
          <span>DiD　{diff == null ? '—' : fmt(diff)}</span>
          <span>95% CI　{ci ? fmt(ci.lo) + ' ~ ' + fmt(ci.hi) : '—'}</span>
          <span>
            {tx('双尾 p 值')}　{ci ? (ci.p < 0.0001 ? '<0.0001' : ci.p.toFixed(4)) : '—'}
          </span>
          <span>
            {tx('基线相关系数')} r　{estimate.r == null ? '—' : estimate.r.toFixed(3)}
          </span>
        </div>
        <p className="fine">
          {tx(
            '预期值为对照组当日值加基线组间差。两期各需至少 14 个完整配对日且方差非零，才显示 HAC 正态近似区间和双尾检验。缺失日期不补零，结果不代表因果关系。',
          )}
        </p>
        <Chart
          rows={daily}
          keys={['trial', 'control', 'expected']}
          height={246}
          compare={false}
          markers
          shared
          notes={[{ date: c.start, title: '改动上线日' }]}
          custom={{
            expected: { title: tx('反事实预期'), color: '#0d9488' },
            trial: { title: '实验组', color: '#4285f4' },
            control: { title: '对照组', color: '#8551cf' },
          }}
        />
        <Notice>
          {tx(
            '点击与展示使用日均值。CTR 使用总点击与总展示的比值，排名按展示量加权。净变化等于实验组的前后变化减去对照组的前后变化，仅供观察。',
          )}
        </Notice>
        <Btn onClick={() => setPages(!showPages)}>{tx(showPages ? '收起明细' : '按页面明细')}</Btn>
        {showPages && <TrialPages c={c} metric={metric} />}
      </Wait>
    </div>
  );
}
export function Experiments() {
  const tx = useText();
  const w = useWork(),
    [metric, select] = useState('clicks'),
    [type, choose] = useState('web'),
    [editor, edit] = useState<Trial | null>(null),
    [opened, open] = useState<string | null>(null),
    [toDelete, ask] = useState('');
  const reader = !!w.user.reader;
  const pref = usePref<Trial[]>('experiments:' + w.site, []);
  const list = pref.value.filter((c) => c.type === type);
  const active = opened ?? list[0]?.id;
  const create = () => edit(blank(type));
  return (
    <div className="stack">
      <div className="toolsbar trial-tools">
        <Seg
          value={metric}
          options={metrics.filter((k) => k !== 'position' || !queryless(type)).map((k) => [k, labels[k]])}
          onChange={select}
        />
        <div className="right row">
          <ChoiceField
            options={trialTypes}
            value={type}
            onChange={(v) => {
              choose(v);
              open(null);
              if (queryless(v)) select('clicks');
            }}
          />
          {!reader && (
            <Btn primary onClick={create} icon={<Plus />}>
              {tx('新建实验')}
            </Btn>
          )}
        </div>
      </div>
      {pref.error && <Problem message={pref.error} />}
      {pref.loading ? null : !list.length ? (
        <div className="panel trial-empty">
          <FlaskConical size={32} />
          <h2>{tx('还没有 A/B 实验')}</h2>
          <p className="muted">
            {tx('创建一个实验组 vs 对照组页面实验，在隔离季节性与算法大盘波动的前提下观察真实表现差异。')}
          </p>
          {!reader && (
            <Btn primary onClick={create}>
              {tx('新建实验')}
            </Btn>
          )}
        </div>
      ) : (
        list.map((c) => (
          <section className="panel" key={c.id}>
            <div className="headrow wrap">
              <button className="row grow text-left" onClick={() => open(c.id === active ? '' : c.id)}>
                <ChevronRight size={15} style={{ transform: c.id === active ? 'rotate(90deg)' : '' }} />
                <b className="clip">{c.name}</b>
              </button>
              <small>
                {c.start} – {c.end || tx('持续追踪')}
              </small>
              {c.shared && <span className="pill">{tx('团队可见')}</span>}
              {!reader && (
                <>
                  <IconBtn title={tx('编辑')} onClick={() => edit(c)}>
                    <Pencil />
                  </IconBtn>
                  <IconBtn
                    title={tx('复制实验')}
                    onClick={() => edit({ ...c, id: '', name: c.name + ' 副本' })}
                  >
                    <CopyIcon />
                  </IconBtn>
                  <IconBtn title={tx('删除')} onClick={() => ask(c.id)}>
                    <Trash2 />
                  </IconBtn>
                </>
              )}
            </div>
            {active === c.id && <TrialResult trial={c} metric={metric} />}
          </section>
        ))
      )}
      {editor && (
        <Editor
          item={editor}
          close={() => edit(null)}
          save={async (c) => {
            await pref.save([c, ...pref.value.filter((x) => x.id !== c.id)]);
            open(c.id);
            choose(c.type);
            w.notify('实验已保存至私有站');
          }}
        />
      )}
      {toDelete && (
        <Modal
          close={() => ask('')}
          title={tx('删除实验')}
          footer={
            <>
              <Btn onClick={() => ask('')}>{tx('取消')}</Btn>
              <Btn
                primary
                onClick={async () => {
                  try {
                    await pref.save(pref.value.filter((c) => c.id !== toDelete));
                    ask('');
                    open(null);
                  } catch (e) {
                    w.notify(errorText(e));
                  }
                }}
              >
                {tx('确认删除')}
              </Btn>
            </>
          }
        >
          {tx('删除私有站中的「')}
          {list.find((x) => x.id === toDelete)?.name}
          {tx('」？搜索数据会保留。')}
        </Modal>
      )}
    </div>
  );
}
