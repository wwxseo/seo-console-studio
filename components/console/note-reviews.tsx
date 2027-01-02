'use client';
import React, { useState, useMemo, type ReactNode } from 'react';
import {
  useWork,
  useUpdates,
  useDelayed,
  useRead,
  useAsync,
  usePref,
  request,
  loadData,
  day,
  dateZH,
  grantId,
  errorText,
  activeAccount,
  type Obj,
} from './data';
import { Btn, Wait, Problem, TotalStrip } from './ui';
import {
  actions,
  goals,
  horizons,
  kind,
  localeOf,
  coincides,
  verdict,
  strategyRows,
  evidence,
} from '@/lib/seo/review-model';
import { DayField } from './field-picker';
import { useText } from './i18n';
import { SourceReview } from './page-360-drawer';
import { metric } from '../../lib/seo/experiment-schema';
import { useInbox } from './note-inbox';
import { linkPage, useLinkedPage, IndexLink } from './index-health';
import { noteClicks, noteTrend } from './note-model';
import { ChevronRight, ChevronDown } from 'lucide-react';
const percent = (v: number | null | undefined) => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');
function ClickChange({ comparison, series }: { comparison?: Obj; series?: Obj }) {
  const tx = useText();
  const plot = noteTrend(comparison, series);
  const label = percent(comparison?.click_change_pct);
  if (!plot) return <b className="rv-no-trend">{label}</b>;
  const delta = plot.to - plot.from;
  const hint =
    tx('前后两期点击') +
    ' ' +
    plot.from +
    ' → ' +
    plot.to +
    ' (' +
    (delta > 0 ? '+' : '') +
    delta +
    ')' +
    (plot.rolling ? ' · ' + tx('按日滚动，跳过变更日') : '');
  return (
    <b className={'rv-change rv-change-' + plot.direction} title={hint}>
      <svg viewBox="0 0 60 24" width="60" height="24" fill="none" role="img" aria-label={hint}>
        <path d={'M3 ' + plot.firstY + ' H57'} stroke="currentColor" opacity=".32" strokeDasharray="2 3" />
        <polyline
          points={plot.points}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="3" cy={plot.firstY} r="1.7" fill="var(--bg)" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="57" cy={plot.lastY} r="2.5" fill="currentColor" />
      </svg>
      <span>{label}</span>
    </b>
  );
}
function project(n: Obj) {
  if (n.review?.project) return n.review.project;
  const s = n.title.replace(/^\[[^\]]+\]\s*/, '').trim();
  if (/访客|采集|追踪代码/.test(s) && /v\d/i.test(s)) return '访客采集';
  if (/文章模板|文章页模板/.test(s)) return '文章模板';
  if (/kakaotalk/i.test(s)) return 'KakaoTalk';
  return /\bv\d+\.\d+/i.test(s) ? s.split(/\bv\d+\./i)[0].trim() : '';
}
function enrich(notes: Obj[], updates: Obj[], today: string) {
  return notes.map((n) => {
    const stages = n.stages || {},
      keys = Object.keys(stages).map(Number),
      d = Math.max(0, ...keys);
    const span = Math.min(d || 28, 90);
    const peers = notes.filter(
      (other) =>
        other.date >= day(-span, n.date) &&
        other.date <= today &&
        other.date <= day(span, n.date) &&
        coincides(n, other),
    );
    const category = n.review?.kind || kind(n.title);
    const windows: Obj = {};
    for (const h of keys.length ? keys : [0]) {
      const m = stages[h] || n.before_after;
      const low = m?.before?.start || day(-(h || 28), n.date);
      const high = [today, m?.after?.end || day(h || 28, n.date)].sort()[0];
      const nearby = peers.filter((x) => x.date >= low && x.date <= high);
      const tracking = nearby.filter(
        (x) => x.scope === 'all' && (x.review?.kind || kind(x.title)) === '访客追踪',
      );
      const overlap = category === '访客追踪' ? nearby : nearby.filter((x) => !tracking.includes(x));
      const global = overlap.filter((x) => x.scope === 'all').length;
      const flags: string[] = [];
      if (global) flags.push(global + ' 次全站改动');
      if (overlap.length > global) flags.push(overlap.length - global + ' 次相关页面改动');
      for (const u of updates) {
        const end = u.end || today;
        if (u.start <= high && end >= low)
          flags.push(u.name + ' (' + [low, u.start].sort()[1] + ' – ' + [high, end].sort()[0] + ')');
      }
      const loss = n.index?.lossDay?.slice(0, 10);
      if (loss && loss >= low && loss <= high) flags.push('观察期内有掉索引记录');
      if (n.review?.competition) flags.push('已确认存在关键词竞争');
      else if (n.competitionWindow?.start >= low && n.competitionWindow?.end <= high)
        flags.push(
          '目标词有 ' +
            n.competitionWindow.pages +
            ' 个竞争页（' +
            n.competitionWindow.start +
            ' 至 ' +
            n.competitionWindow.end +
            '）',
        );
      const assessment = verdict(n, h ? { [h]: m } : {}, flags);
      windows[h] = { assessment, flags, peers: overlap, tracking };
    }
    const { assessment, flags } = windows[d];
    const languages = n.scope === 'all' ? ['全站'] : [...new Set<string>((n.page_urls || []).map(localeOf))];
    const origin = n.title.match(/^\[([^\]]+)\]/)?.[1] || n.author || '未标注';
    return {
      ...n,
      category,
      assessment,
      windows,
      flags,
      origin,
      languageStats: n.languages,
      languages,
      project: project(n),
      stages,
      d,
    } as Obj;
  });
}
function Filter({
  name,
  items,
  value,
  set,
}: {
  name: string;
  items: string[];
  value: string;
  set: (v: string) => void;
}) {
  const tx = useText();
  return (
    <select aria-label={tx(name)} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{tx(name)}</option>
      {[...new Set(items)].map((i) => (
        <option key={i} value={i}>
          {tx(i)}
        </option>
      ))}
    </select>
  );
}
export function ReviewBoard({ term, detail }: { term: string; detail: (n: Obj) => ReactNode }) {
  const tx = useText();
  const w = useWork(),
    inbox = useInbox(),
    updates = useUpdates();
  const fallback = inbox.external;
  const state = useAsync(
    JSON.stringify(['journal-v1', activeAccount(), w.site, w.revision, inbox.date, fallback]),
    async () =>
      fallback
        ? loadData('get_notes', { site_url: w.site, limit: 500 })
        : request('changes', { action: 'note.journal', site: w.site, confirmed: true }),
    !inbox.loading && !inbox.error,
  );
  const all = useMemo(
    () => enrich(state.data?.notes || [], updates, inbox.date || day(0)),
    [state.data, updates, inbox.date],
  );
  const linked = useLinkedPage(w.site, 'notes');
  const [filter, setFilter] = useState<Obj>({}),
    [open, select] = useState<number | undefined>(() =>
      typeof location === 'undefined'
        ? undefined
        : Number(new URLSearchParams(location.search).get('reviewId')) || undefined,
    ),
    [view, show] = useState(linked ? '网址时间线' : '笔记列表'),
    [expanded, expand] = useState<string[]>([]),
    [group, groupBy] = useState(!open);
  React.useEffect(() => {
    if (open && state.data) document.getElementById('review-' + open)?.scrollIntoView({ block: 'nearest' });
  }, [open, state.data]);

  const [url, setUrl] = useState(linked || '');
  const chartUrl = useDelayed(url.trim(), 550);
  const due = inbox.due;
  const matches = (n: Obj, l: string) => n.assessment.direction === l;
  const matching = (n: Obj) => !url || n.scope === 'all' || n.page_urls?.includes(url.trim());
  const q = term.trim().toLowerCase();
  const rows = all.filter(
    (n) =>
      (!q ||
        [
          n.title,
          n.description,
          n.project,
          n.review?.keyword,
          n.review?.hypothesis,
          n.review?.source_action_id,
          n.review?.task,
          n.review?.conclusion,
          ...(n.page_urls || []),
        ].some((x) => x?.toLowerCase().includes(q))) &&
      (!filter.category || n.category === filter.category) &&
      (!filter.language || n.languages.includes(filter.language)) &&
      (!filter.origin || filter.origin === n.origin) &&
      (!filter.status || filter.status === n.assessment.label) &&
      (!filter.direction || matches(n, filter.direction)) &&
      (!filter.scope || filter.scope === (n.scope === 'all' ? '全站' : '指定页面')) &&
      (!filter.start || n.date >= filter.start) &&
      (!filter.end || n.date <= filter.end) &&
      (!filter.todo ||
        (filter.todo === '到期待复盘'
          ? due.has(n.id)
          : filter.todo === '有待办任务'
            ? n.review?.task && !n.review?.finished
            : filter.todo === '已复盘'
              ? !!n.review?.done
              : !n.review?.done)) &&
      (view !== '网址时间线' || matching(n)),
  );
  const sorted = [...rows].sort((a, b) =>
    view === '笔记列表' ? Number(due.has(b.id)) - Number(due.has(a.id)) : a.date.localeCompare(b.date),
  );
  const groups = new Map<string, Obj[]>();
  for (const n of sorted) {
    const k =
      group && view === '笔记列表' && n.project && !due.has(n.id) ? n.date + ' · ' + n.project : '#' + n.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(n);
  }
  const tabs = ['笔记列表', '网址时间线', '策略效果'];
  const set = (k: string, v: string) =>
    setFilter({ ...filter, ...(k === 'status' ? { direction: '' } : {}), [k]: v });
  const pick = (name: string, k: string, items: string[]) => (
    <Filter name={name} items={items} value={filter[k] || ''} set={(v) => set(k, v)} />
  );
  const count = (l: string) => all.filter((n) => matches(n, l)).length;
  const entry = (n: Obj) => {
    const a = n.assessment,
      r = n.review || {},
      v = n.before_after,
      active = open === n.id,
      alert = due.has(n.id);
    const style =
      a.label === '有所下降'
        ? 'orange'
        : /增长/.test(a.label)
          ? 'good'
          : /下降|缺失/.test(a.label)
            ? 'bad'
            : 'muted';
    return (
      <div key={n.id} id={'review-' + n.id} className="note-entry">
        <button
          type="button"
          className="change-row note-row rv-row"
          aria-expanded={active}
          onClick={() => select(active ? undefined : n.id)}
        >
          <span className="row note-title">
            {active ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <span className="medium sensitive clip" title={n.title}>
              {n.title}
            </span>
            {alert ? (
              <span className="pill bad">到期</span>
            ) : r.done ? (
              <span className="pill good">{tx('已复盘')}</span>
            ) : r.later ? (
              <span className="fine">{r.later} 提醒</span>
            ) : null}
            {r.task && !r.finished && <span className="pill">{tx('待办')}</span>}
          </span>
          <span className="rv-type">
            {tx(n.category)} · {n.scope === 'all' ? tx('全站') : n.page_urls?.length + ' ' + tx('页')}
          </span>
          <span>{n.date}</span>
          <span>{n.d ? 'D+' + n.d : v?.after?.end ? tx('观察中') : '—'}</span>
          <b title={v?.after?.clicks?.toString()}>{noteClicks(v?.after?.clicks)}</b>
          <ClickChange comparison={v} series={n.clickTrend} />
          <span className={'rv-state ' + style} title={[tx(a.reason), ...a.tips.map(tx)].join(' · ')}>
            {tx(a.label)}
            {a.hint && <small>{tx(a.hint)}</small>}
          </span>
        </button>
        {active && (
          <ReviewDetail
            key={n.id + '-' + state.data.updated}
            note={n}
            detail={detail}
            version={state.data.updated}
            fallback={fallback}
            focusUrl={view === '网址时间线' ? url : ''}
            jump={(u, id) => {
              setUrl(u);
              show('网址时间线');
              select(id);
              setFilter({});
            }}
          />
        )}
      </div>
    );
  };
  if (inbox.error) return <Problem message={inbox.error} retry={w.refresh} />;
  if (inbox.loading) return <div className="busy">正在读取提醒…</div>;
  return (
    <Wait state={state} table>
      <div className="rv-board stack">
        <TotalStrip
          items={(
            [
              ['全部笔记', all.length],
              ['到期待复盘', due.size, 'orange'],
              ['点击增长', count('点击增长'), 'good'],
              ['点击下降', count('点击下降'), 'bad'],
              ['点击持平', count('点击持平'), 'muted'],
              ['观察中', count('观察中'), 'muted'],
            ] as [string, number, string?][]
          ).map(([l, c, k]) => [
            <button
              key={l}
              className="rv-action"
              onClick={() => {
                setFilter(l === '全部笔记' ? {} : l === '到期待复盘' ? { todo: l } : { direction: l });
                select(undefined);
                show('笔记列表');
              }}
            >
              {tx(l)}
            </button>,
            c,
            k,
          ])}
        />
        {state.data?.warnings?.map((x: string) => (
          <Problem key={x} message={x} retry={w.refresh} />
        ))}
        {fallback && (
          <div className="fine">当前使用外部数据，只显示来源提供的指标。私有复盘存档仅用于独立站点。</div>
        )}
        <div className="rv-bar">
          <div className="rv-tabs">
            {tabs.map((x) => (
              <button
                key={x}
                aria-pressed={view === x}
                onClick={() => {
                  show(x);
                  select(undefined);
                }}
              >
                {tx(x)}
              </button>
            ))}
          </div>
          {view === '笔记列表' && (
            <label>
              <input type="checkbox" checked={group} onChange={() => groupBy(!group)} />{' '}
              {tx('折叠同日同项目')}
            </label>
          )}
          {filter.direction && <span className="pill">{tx(filter.direction)}</span>}
          <button className="rv-action" onClick={() => setFilter({})}>
            {tx('重置筛选')}
          </button>
        </div>
        {view === '网址时间线' && (
          <div className="rv-url">
            <input
              type="url"
              aria-label="时间线网址"
              value={url}
              placeholder="粘贴完整网址，包含相关全站变更"
              onChange={(e) => {
                setUrl(e.target.value);
                select(undefined);
              }}
              list="rv-pages"
            />
            <datalist id="rv-pages">
              {Array.from(new Set<string>(all.flatMap((n) => n.page_urls || [])))
                .slice(0, 1000)
                .map((u) => (
                  <option key={u} value={u} />
                ))}
            </datalist>
            {url && (
              <button
                className="rv-action"
                onClick={() => {
                  setUrl('');
                  select(undefined);
                }}
              >
                {tx('清除网址')}
              </button>
            )}
          </div>
        )}
        <div className="rv-bar rv-filters">
          {pick('全部类型', 'category', [...actions])}
          {pick(
            '涉及语言',
            'language',
            all.flatMap((n) => n.languages),
          )}
          {pick(
            '修改来源',
            'origin',
            all.map((n) => n.origin),
          )}
          {pick(
            '效果状态',
            'status',
            all.map((n) => n.assessment.label),
          )}
          {pick('页面范围', 'scope', ['全站', '指定页面'])}
          {pick('复盘进度', 'todo', ['到期待复盘', '已复盘', '未复盘', '有待办任务'])}
          <DayField
            value={filter.start || ''}
            maximum={filter.end || ''}
            clearable
            onChange={(v) => set('start', v)}
            label={tx('开始日期')}
          />
          <span>{tx('至')}</span>
          <DayField
            value={filter.end || ''}
            minimum={filter.start || ''}
            clearable
            onChange={(v) => set('end', v)}
            label={tx('结束日期')}
          />
        </div>
        {view === '策略效果' ? (
          <Strategy rows={rows} />
        ) : (
          <>
            {view === '网址时间线' && chartUrl && chartUrl === url.trim() && (
              <UrlChart url={chartUrl} notes={sorted} />
            )}
            <section className="panel updates-panel">
              <div className="between fine p16">
                <span>变更笔记 · 共 {rows.length} 条</span>
                <span>{tx('按次数统计涨跌，变化不足 10% 标为基本稳定。无可比数据归入观察中。')}</span>
              </div>
              <div className="rv-row rv-head">
                {['变更内容', '类型与范围', '修改日期', '节点', '后期点击', '变化', '点击表现'].map((x) => (
                  <span key={x}>{tx(x)}</span>
                ))}
              </div>
              {!rows.length && <div className="busy">{tx('没有符合条件的笔记')}</div>}
              {[...groups].map(([k, list]) =>
                list.length < 2 ? (
                  entry(list[0])
                ) : (
                  <section key={k} className="rv-group">
                    <button
                      className="rv-action"
                      aria-expanded={expanded.includes(k)}
                      onClick={() =>
                        expand(expanded.includes(k) ? expanded.filter((x) => x !== k) : [...expanded, k])
                      }
                    >
                      {expanded.includes(k) ? '收起' : '展开'} {k}（{list.length} 条原始记录）
                    </button>
                    {expanded.includes(k) && list.map(entry)}
                  </section>
                ),
              )}
            </section>
          </>
        )}
      </div>
    </Wait>
  );
}
function Strategy({ rows }: { rows: Obj[] }) {
  const tx = useText();
  const [windowDays, choose] = useState(0);
  const list = strategyRows(rows, windowDays);
  const signed = (value: number | null) => (value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1));
  return (
    <section className="panel p16 stack">
      <div className="rv-bar">
        <h3>{tx('优化策略效果')}</h3>
        <select
          aria-label={tx('对比节点')}
          value={windowDays}
          onChange={(e) => choose(Number(e.target.value))}
        >
          <option value={0}>{tx('最新可用节点')}</option>
          {horizons.map((d) => (
            <option key={d} value={d}>
              D+{d}
            </option>
          ))}
        </select>
      </div>
      <p className="fine">
        {tx(
          '按可比笔记统计点击涨跌。平均增减为每条笔记的后期点击减去前期点击，再取平均。同期干扰单列，不能据此认定改动带来了增长。',
        )}{' '}
        {tx('跨策略比较建议选同一节点。')}
      </p>
      <div className="rv-scroll">
        <table>
          <thead>
            <tr>
              {[
                '策略',
                '可比 / 全部',
                '增长',
                '下降',
                '持平',
                '增长占比',
                '平均增减',
                '变化中位数',
                '增长页 / 可比页',
                '有干扰',
                '已复盘',
              ].map((h) => (
                <th key={h}>{tx(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.type}>
                <td>{tx(x.type)}</td>
                <td>
                  {x.n} / {x.total}
                </td>
                <td className={x.up ? 'good' : ''}>{x.n ? x.up : '—'}</td>
                <td className={x.down ? 'bad' : ''}>{x.n ? x.down : '—'}</td>
                <td>{x.n ? x.flat : '—'}</td>
                <td>{x.rate == null ? '—' : x.rate.toFixed(1) + '%'}</td>
                <td>{signed(x.average)}</td>
                <td>{percent(x.median)}</td>
                <td>{x.pages ? x.pageUp + ' / ' + x.pages : '—'}</td>
                <td>{x.n ? x.flagged : '—'}</td>
                <td>{x.n ? x.reviewed : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.some((x) => x.n) && <p className="fine">{tx('当前节点没有可比笔记，可切换节点或重置筛选。')}</p>}
      <p className="fine">
        {tx(
          '页数仅统计指定网址且有独立对比数据的页面。同一策略下，每个网址只计最近一次可比记录。全站数据不折算为页数。',
        )}
      </p>
    </section>
  );
}

function UrlChart({ url, notes }: { url: string; notes: Obj[] }) {
  const tx = useText();
  const w = useWork(),
    end = day(-2),
    [span, range] = useState(90),
    start = day(1 - span, end);
  const valid = (() => {
    try {
      const u = new URL(url);
      return (
        /^https?:$/.test(u.protocol) &&
        !u.username &&
        !u.password &&
        (w.site.startsWith('sc-domain:')
          ? u.hostname === w.site.slice(10) || u.hostname.endsWith('.' + w.site.slice(10))
          : url.startsWith(w.site))
      );
    } catch {
      return false;
    }
  })();
  const res = useRead(
    'query_gsc',
    {
      site_url: w.site,
      start_date: start,
      end_date: end,
      search_type: 'web',
      dimensions: ['date'],
      dimension_filter_groups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: url }] }],
    },
    valid,
  );
  const list: Obj[] = res.data?.rows || [],
    peak = Math.max(0, ...list.map((r) => r.clicks)),
    x = (d: string) => 8 + (((Date.parse(d) - Date.parse(start)) / 86400000) * 890) / (span - 1);
  const dates = [...new Set(notes.map((n) => n.date).filter((d) => d >= start && d <= end))];
  if (!valid) return <p className="fine">{tx('请输入当前站点的完整网址。')}</p>;
  return (
    <section className="panel p16 stack">
      <div className="between">
        <b>{tx('自然点击')}</b>
        <select aria-label="趋势天数" value={span} onChange={(e) => range(Number(e.target.value))}>
          {[90, 180, 365].map((d) => (
            <option key={d} value={d}>
              近 {d} 天
            </option>
          ))}
        </select>
        <span className="fine">{tx('蓝色为点击，橙色为变更日期')}</span>
      </div>
      <Wait state={res}>
        {list.length ? (
          <>
            <svg role="img" aria-label="网址每日点击及变更日期" viewBox="0 0 906 132" width="100%">
              {list.map((r) => (
                <rect
                  key={r.date}
                  x={x(r.date) - 270 / span}
                  y={124 - (r.clicks * 110) / (peak || 1)}
                  width={540 / span}
                  height={Math.max(1, (r.clicks * 110) / (peak || 1))}
                  fill="#3976d3"
                  rx="1"
                >
                  <title>{r.date + ' · ' + r.clicks + ' 次点击'}</title>
                </rect>
              ))}
              {dates.map((d) => (
                <g key={d}>
                  <path d={'M' + x(d) + ' 7v119'} stroke="#d97706" strokeDasharray="3 3" />
                  <circle cx={x(d)} cy={7} r={4} fill="#d97706" />
                  <title>
                    {d +
                      ' · ' +
                      notes
                        .filter((n) => n.date === d)
                        .map((n) => n.title)
                        .join(' / ')}
                  </title>
                </g>
              ))}
            </svg>
            <div className="between fine">
              <span>{start}</span>
              <span>
                峰值 {peak} · {list.length} 天有记录
              </span>
              <span>{end}</span>
            </div>
          </>
        ) : (
          <span>{tx('该网址没有可用的逐日数据')}</span>
        )}
      </Wait>
      <IndexLink url={url} />
    </section>
  );
}
type DetailProps = {
  note: Obj;
  detail: (n: Obj) => ReactNode;
  version: number;
  fallback: boolean;
  focusUrl: string;
  jump: (u: string, id?: number) => void;
};
function ReviewDetail({ note: n, detail, version, fallback, focusUrl, jump }: DetailProps) {
  const tx = useText();
  const w = useWork(),
    [chosen, set] = useState(n.d || 0),
    [url, pick] = useState(focusUrl || n.page_urls?.[0] || '');
  const current = n.windows[chosen] || n.windows[n.d];
  const a = current.assessment;
  const m = n.stages[chosen] || n.before_after;
  const [loading, busy] = useState(false),
    [problem, fail] = useState('');
  async function fill() {
    if (loading) return;
    busy(true);
    fail('');
    try {
      const r = await request('changes', {
        action: 'note.fill',
        site: w.site,
        id: n.id,
        updated: version,
        confirmed: true,
      });
      if (!r.ok) throw Error('请检查当前站点的数据源。');
      w.notify(
        r.filled
          ? '补查返回 ' + r.filled + ' 个完整节点，已有快照保留'
          : r.first
            ? '已补充首个可见记录'
            : '本次未返回完整观察窗口，未补零',
      );
      w.refresh();
    } catch (e) {
      fail(errorText(e));
    } finally {
      busy(false);
    }
  }
  const links = [
    ['content_decay', '内容衰退'],
    ['indexing', '索引情况'],
    ['rank_tracking', '排名追踪'],
    ['cannibal', '蚕食检测'],
    ['google_updates', 'Google 更新'],
    ['url_grouping', '语言分析'],
    ['ga4', 'Google Analytics'],
    ['visitors', '实时访客'],
    ['ab_tests', 'A/B 测试'],
  ];
  const idx = n.index;
  function go(tab: string) {
    if (url && ['content_decay', 'indexing'].includes(tab)) linkPage(w.site, tab, url);
    if (n.review?.keyword && ['rank_tracking', 'cannibal'].includes(tab))
      linkPage(w.site, tab, n.review.keyword);
    if (m && tab === 'ga4') {
      const q = new URLSearchParams({
        site: w.site,
        tab,
        gaView: 'overview',
        gaDays: '-1',
        gaCompare: 'custom',
        gaStart: m.after.start,
        gaEnd: m.after.end,
        gaPrevStart: m.before.start,
        gaPrevEnd: m.before.end,
      });
      location.assign('/app?' + q);
      return;
    }
    w.nav({ tab });
  }
  return (
    <div className="rv-detail">
      <div className="p16 stack rv-overview">
        <b>
          {tx(a.label)}
          {a.trust !== '—' && (
            <>
              {' '}
              · {tx('数据参考性')} {tx(a.trust)}
            </>
          )}
        </b>
        <span>{tx(a.reason)}</span>
        {a.check && (
          <div>
            {tx(a.check)}
            {n.review?.measure && n.review.first != null && n.review.last != null && (
              <>
                {' '}
                · {tx(n.review.measure)} {n.review.first} → {n.review.last}
              </>
            )}
          </div>
        )}
        {a.tips.map((tip: string) => (
          <span key={tip}>{tx(tip)}</span>
        ))}
        <span className="fine">
          {tx(goals[n.category])} {tx('参考性只看观察时长和点击量，不能证明因果关系。')}
        </span>
        {!!current.flags.length && (
          <details>
            <summary>
              {tx('潜在干扰')} · {current.flags.length}
            </summary>
            <p>{current.flags.join(' · ')}</p>
            {current.peers.map((x: Obj) => (
              <p key={x.id} className="sensitive">
                {x.date}　{x.title}
              </p>
            ))}
          </details>
        )}
        <div className="rv-stages">
          {horizons.map((d, i) => {
            const s = n.stages[d],
              label = n.gaps?.[d] || '待观察';
            return (
              <button key={d} disabled={!s} aria-pressed={chosen === d} onClick={() => set(d)}>
                <b>
                  D+{d} · {tx(['初查', '初评', '趋势', '正式', '持续', '长期'][i])}
                </b>
                <span>{day(d, n.date)}</span>
                <strong>{s ? s.before.clicks + ' → ' + s.after.clicks : tx(label)}</strong>
                {s && <span>点击 {percent(s.click_change_pct)}</span>}
              </button>
            );
          })}
        </div>
        <div className="fine">
          {chosen ? '已选 D+' + chosen : '当前对比'}
          {m
            ? '　' + m.before.start + ' 至 ' + m.before.end + '　与　' + m.after.start + ' 至 ' + m.after.end
            : '　' + (n.statsIssue || '等待完整的前后数据')}{' '}
          · 跳过变更日
        </div>
        {!fallback &&
          !grantId() &&
          !w.user.reader &&
          w.user.independent &&
          Object.keys(n.gaps || {}).length > 0 &&
          n.date < day(-2) && (
            <div>
              <Btn sm disabled={loading} onClick={fill}>
                {loading ? '正在补查…' : tx('补查缺失节点')}
              </Btn>{' '}
              <small className="fine">
                仅查询本条笔记的 GSC 数据，已有完整节点保持不变。可能消耗查询额度。
              </small>
              {problem && <Problem message={problem} />}
            </div>
          )}
        {n.baseline && (
          <div className="fine">
            变更前 28 天基线 · {n.baseline.clicks} 点击 · {n.baseline.impressions} 展示 · CTR{' '}
            {n.baseline.ctr == null ? '—' : n.baseline.ctr + '%'} · 排名 {n.baseline.position ?? '—'}
          </div>
        )}
        {n.control && (
          <div className="fine sensitive">
            D+28 同语言同类型参考页 · {n.control.url} · 点击 {percent(n.control.change)} · 差值{' '}
            {n.control.delta} 个百分点。基线点击差距不超过 30%，仅供参考。
          </div>
        )}
        {n.languageStats?.length > 0 && (
          <p className="fine">
            各语言 D+28 点击变化　
            {n.languageStats.map((x: Obj) => x.language + ' ' + percent(x.change)).join('　')}
          </p>
        )}
        {n.category === '发布新页' && (
          <p className="fine">
            本批最早可见记录 · 已索引 {n.firstIndex || '—'}　展示 {n.firstImpression || '—'}　点击{' '}
            {n.firstClick || '—'}。受归档范围限制。
          </p>
        )}
      </div>
      <div className="p16 stack dc-review">
        {n.review?.hypothesis && (
          <p>
            <b>{tx('预期假设')}</b> · {n.review.hypothesis}
          </p>
        )}
        {n.review?.source_action_id && (
          <button className="dc-page" onClick={() => w.nav({ tab: 'action_center' })}>
            {tx('来源行动')} · {n.review.source_action_id} ↗
          </button>
        )}
        {!!current.tracking?.length && (
          <span className="fine">
            {tx('同期全站追踪变更')} · {current.tracking.length}
          </span>
        )}
        {!fallback && <SourceReview id={n.id} horizon={chosen} />}
      </div>
      {detail({ ...n, before_after: m, displayStatus: a.label })}
      <div className="p16 stack">
        {idx && (
          <div className="fine">
            变更后检查 {idx.count}/{idx.total} 页 · 已索引 {idx.indexed} · 掉索引 {idx.loss} · 再抓取{' '}
            {idx.crawled} · 检出富媒体 {idx.rich}
          </div>
        )}
        {!!n.page_urls?.length && (
          <div className="rv-bar">
            <select
              aria-label="关联网址"
              className="sensitive"
              value={url}
              onChange={(e) => pick(e.target.value)}
            >
              {n.page_urls.map((s: string) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button className="rv-action" onClick={() => jump(url, n.id)}>
              {tx('查看网址时间线')}
            </button>
          </div>
        )}
        {url && <IndexLink url={url} />}
        <div className="rv-bar rv-links">
          {links
            .filter(([k]) => !url || k !== 'indexing')
            .map(([k, l]) => (
              <button key={k} type="button" className="rv-action" onClick={() => go(k)}>
                {tx(l)}
              </button>
            ))}
        </div>
        {!fallback && !w.user.reader && !grantId() && (
          <>
            <Signals key={url + chosen} note={n} metric={m} url={url} />
            <ReviewForm note={n} version={version} />
          </>
        )}
      </div>
    </div>
  );
}
function Signals({ note: n, metric: m, url }: { note: Obj; metric?: Obj; url: string }) {
  const tx = useText();
  const w = useWork(),
    [run, set] = useState(false);
  const experiments = usePref<Obj[]>('experiments:' + w.site, []);
  const linked = (experiments.value || []).filter(
    (t) => url && [t.a, t.b].some((g) => typeof g === 'string' && g.split(/\s+/).includes(url)),
  );
  const state = useAsync(
    JSON.stringify(['note-signals', w.site, n.id, url, m?.after.end]),
    async () => {
      const site_url = w.site,
        keyword = n.review?.keyword;
      const parts: Promise<string>[] = [];
      const read = (label: string, fn: () => Promise<string>) =>
        parts.push(
          fn()
            .then((v) => label + ' · ' + v)
            .catch(() => label + ' · 暂无可用数据或未连接'),
        );
      if (url || keyword) {
        read('排名追踪', async () => {
          const data = await loadData('get_rank_tracking', {
            site_url,
            days: 90,
            limit: 100,
            view: 'all',
            search_type: 'web',
            ...(keyword ? { search: keyword } : {}),
          });
          const hits = (data.keywords || []).filter(
            (r: Obj) => r.page === url || r.prev_page === url || (keyword && r.keyword === keyword),
          );
          return (
            hits
              .slice(0, 6)
              .map(
                (r: Obj) =>
                  r.keyword + ' 排名 ' + (r.position ?? '—') + '（变化 ' + (r.position_change ?? '—') + '）',
              )
              .join('、') || '最近 90 天返回的追踪词中未匹配'
          );
        });
        read('关键词蚕食', async () => {
          const data = await loadData('get_cannibalization', {
            site_url,
            days: 90,
            min_impressions: 10,
            limit: 100,
            search_type: 'web',
            exclude_locale_prefix: false,
            sitemap_only: false,
          });
          const hits = data.queries.filter(
            (q: Obj) => q.pages?.some((p: Obj) => p.url === url) || (keyword && q.query === keyword),
          );
          return hits.length
            ? hits
                .slice(0, 6)
                .map((q: Obj) => q.query + '（' + q.pages.length + ' 页）')
                .join('、') + ' · 请核实后勾选干扰'
            : '近 90 天前 100 条结果未匹配';
        });
      }
      if (m) {
        read(url ? 'GA4 所选落地页' : 'GA4 全站', async () => {
          const one = async (period: Obj) => {
            const res = await request('ga4', {
              site_url,
              view: url ? 'landing' : 'totals',
              start_date: period.start,
              end_date: period.end,
            });
            const row = url ? res.rows?.find((r: Obj) => r.name === new URL(url).pathname) : res.rows?.[0];
            return row
              ? '会话 ' +
                  (row.sessions ?? '—') +
                  '，关键事件 ' +
                  (row.keyEvents ?? '—') +
                  '，WhatsApp 点击 ' +
                  (row.whatsapp_click ?? '—') +
                  (res.limited ? '（受限）' : '')
              : '无记录';
          };
          return (await one(m.before)) + ' → ' + (await one(m.after));
        });
        if (url)
          read('查询词覆盖', async () => {
            const count = async (p: Obj) => {
              const r = await loadData('query_gsc', {
                site_url,
                search_type: 'web',
                start_date: p.start,
                end_date: p.end,
                dimensions: ['query'],
                row_limit: 1000,
                dimension_filter_groups: [
                  { filters: [{ dimension: 'page', operator: 'equals', expression: url }] },
                ],
              });
              return r.rows.length + (r.has_more || r.truncated ? '+' : '');
            };
            return (await count(m.before)) + ' → ' + (await count(m.after)) + '（所选网址可见查询词）';
          });
      }
      read('实时访客', async () => {
        const res = await request('visitors', { site_url, day: day(0), cursor: '' });
        if (!res.enabled) return '尚未开启';
        const path = url ? new URL(url).pathname : '';
        const hits = res.visits.filter((v: Obj) =>
          v.pages?.some((p: Obj) => !path || p.path?.split('?')[0] === path),
        );
        return (
          '今天' +
          (res.cursor ? '首批 100 条中' : '') +
          '访问 ' +
          hits.length +
          '，其中有 WhatsApp 事件的访问 ' +
          hits.filter((v: Obj) =>
            v.pages.some(
              (p: Obj) => (!path || p.path?.split('?')[0] === path) && p.events?.includes('WhatsApp'),
            ),
          ).length +
          '。点击不等于询盘。'
        );
      });
      return Promise.all(parts);
    },
    run,
  );
  return (
    <div className="stack">
      <div className="fine">
        A/B 测试 ·{' '}
        {linked.length
          ? linked.map((x) => x.name + '（' + x.start + ' 至 ' + x.end + '）').join('、')
          : '未匹配明确列出此网址的实验'}
      </div>
      {!run ? (
        <div>
          <Btn sm onClick={() => set(true)}>
            {tx('核验关联数据')}
          </Btn>{' '}
          <small className="fine">{tx('按需读取关联平台，可能消耗查询额度')}</small>
        </div>
      ) : (
        <Wait state={state}>
          {state.data?.map((s: string) => (
            <p key={s} className="fine sensitive">
              {s}
            </p>
          ))}
        </Wait>
      )}
    </div>
  );
}
function ReviewForm({ note: n, version }: { note: Obj; version: number }) {
  const tx = useText();
  const w = useWork(),
    [form, set] = useState<Obj>({ ...n.review, kind: n.category, project: n.project }),
    [busy, run] = useState(false),
    [err, fail] = useState('');
  const edit = (k: string, v: any) => set({ ...form, [k]: v });
  const measures = evidence[form.kind] || [];
  async function save(mode: string) {
    if (busy) return;
    run(true);
    fail('');
    try {
      const measured = !!form.measure;
      if (measured && [form.first, form.last].some((x) => x == null || x === ''))
        throw Error('请填写前后测量值。');
      await request('changes', {
        site: w.site,
        id: n.id,
        updated: version,
        action: 'note.review',
        confirmed: true,
        mode,
        kind: form.kind,
        project: form.project,
        keyword: form.keyword,
        hypothesis: form.hypothesis,
        source_action_id: form.source_action_id,
        verification_metric: form.verification_metric,
        competition: !!form.competition,
        conclusion: form.conclusion,
        task: form.nextTask,
        measure: form.measure,
        first: measured ? Number(form.first) : null,
        last: measured ? Number(form.last) : null,
      });
      w.notify(mode === 'done' ? '已完成复盘' : '复盘记录已保存');
      w.refresh();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  const field = (key: string, label: string, max = 64) => (
    <label>
      {tx(label)}
      <input
        type="text"
        value={form[key] || ''}
        maxLength={max}
        onChange={(e) => edit(key, e.target.value)}
      />
    </label>
  );
  const action = (mode: string, label: string, primary = false) => (
    <Btn sm primary={primary} disabled={busy} onClick={() => save(mode)}>
      {tx(label)}
    </Btn>
  );
  return (
    <section className="rv-form stack">
      <div className="between">
        <b>{tx('复盘记录')}</b>
        <small className="fine">
          {n.review?.done
            ? '已完成 · ' + n.review.done
            : n.review?.later
              ? '下次提醒 · ' + n.review.later
              : '仅自己可见'}
        </small>
      </div>
      <div className="rv-fields">
        <label>
          {tx('变更类型')}
          <select
            value={form.kind}
            onChange={(e) => set({ ...form, kind: e.target.value, measure: '', first: '', last: '' })}
          >
            {actions.map((x) => (
              <option key={x} value={x}>
                {tx(x)}
              </option>
            ))}
          </select>
        </label>
        {field('project', '项目名称')}
        {field('keyword', '目标关键词', 120)}
        {field('hypothesis', '预期假设', 500)}
        {field('source_action_id', '来源行动', 2200)}
        <label>
          {tx('验收指标')}
          <select
            value={form.verification_metric || ''}
            onChange={(e) => edit('verification_metric', e.target.value)}
          >
            <option value="">—</option>
            {metric.enum.map((x) => (
              <option key={x} value={x}>
                {tx(x)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small className="fine">{tx(goals[form.kind])}</small>
      {!!measures.length && (
        <div className="rv-fields">
          <label>
            {tx('实测指标')}
            <select
              value={form.measure || ''}
              onChange={(e) => set({ ...form, measure: e.target.value, first: '', last: '' })}
            >
              <option value="">{tx('待核验')}</option>
              {measures.map((x: string) => (
                <option key={x} value={x}>
                  {tx(x)}
                </option>
              ))}
            </select>
          </label>
          {['first', 'last'].map((k, i) => (
            <label key={k}>
              {tx(i ? '变更后' : '变更前')}
              <input
                type="number"
                min="0"
                step="any"
                disabled={!form.measure}
                value={form[k] ?? ''}
                onChange={(e) => edit(k, e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
      <label>
        <input
          type="checkbox"
          checked={!!form.competition}
          onChange={(e) => edit('competition', e.target.checked)}
        />{' '}
        {tx('已核实本期有关键词蚕食干扰')}
      </label>
      <textarea
        aria-label="复盘结论"
        rows={3}
        placeholder={tx('复盘结论、证据与下一步')}
        value={form.conclusion || ''}
        maxLength={1500}
        onChange={(e) => edit('conclusion', e.target.value)}
      />
      <div className="rv-bar">
        {action('done', '完成复盘', true)}
        {action('save', '保存记录')}
        {action('later', '延后 7 天')}
        {action('watch', '继续观察 14 天')}
      </div>
      {n.review?.tasks?.map((t: Obj, i: number) => (
        <div key={i} className="fine">
          {t.title} · 完成于 {t.finished}
        </div>
      ))}
      {form.task && (
        <div className="rv-bar">
          {form.task} {form.finished ? '完成于 ' + form.finished : action('finishTask', '完成任务')}
        </div>
      )}
      {(!form.task || form.finished) && (
        <div className="rv-bar">
          {field('nextTask', '下一次优化任务', 300)}
          <Btn sm disabled={busy || !form.nextTask?.trim()} onClick={() => save('task')}>
            {tx('创建任务')}
          </Btn>
        </div>
      )}
      {err && <Problem message={err} />}
    </section>
  );
}
