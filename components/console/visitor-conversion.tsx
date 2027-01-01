import { useState, useMemo } from 'react';
import {
  conversionGroups,
  attributionOptions,
  type Attribution,
  type Drill,
  type Metric,
} from './visitor-metrics';
import { Btn, Seg } from './ui';
import type { Obj } from './data';
import type { useBehavior } from './behavior';
const labels: [Metric, string][] = [
  ['sessions', '会话'],
  ['intent', '高意向'],
  ['wa', 'WhatsApp'],
  ['quote', '询价点击'],
  ['email', '邮箱操作'],
  ['start', '开始填表'],
  ['form', '提交表单'],
  ['contact', '有联系'],
];
export function VisitorConversion({
  visits,
  behavior,
  drill,
  reset,
}: {
  reset: () => void;
  visits: Obj[];
  behavior: ReturnType<typeof useBehavior>;
  drill: Drill;
}) {
  const [by, pick] = useState<Attribution>('来源'),
    [limit, more] = useState(20);
  const { all, rows } = useMemo(
    () => conversionGroups(visits, by, behavior.byPage),
    [visits, by, behavior.byPage],
  );
  const [search, query] = useState(''),
    [only, toggle] = useState(false);
  const [sort, order] = useState<Metric | 'rate'>('sessions'),
    [desc, direction] = useState(true);
  const clear = () => {
    more(20);
    reset();
  };
  const score = (g: typeof all, k: typeof sort) =>
    k === 'rate' ? g.contact.size / (g.sessions.size || 1) : g[k].size;
  const list = rows
    .filter((g) => (!only || g.contact.size) && g.label.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => {
      if (sort === 'quote' && !!a.measured.size !== !!b.measured.size)
        return b.measured.size - a.measured.size;
      return (desc ? -1 : 1) * (score(a, sort) - score(b, sort)) || b.sessions.size - a.sessions.size;
    });
  const count = (g: typeof all, k: Metric) => {
    const ids = g[k];
    if (k === 'quote' && (!g.measured.size || behavior.status || !behavior.enabled))
      return <span title="暂无元素采集">—</span>;
    const value = k === 'quote' ? ids.size + ' / ' + g.measured.size : ids.size;
    if (!ids.size) return value;
    return (
      <button
        className="bare v3-link"
        aria-label={g.label + ' · ' + labels.find((x) => x[0] === k)![1] + ' ' + ids.size + ' 条会话'}
        onClick={() => drill(g.label + ' · ' + labels.find((x) => x[0] === k)![1], ids)}
      >
        {value}
      </button>
    );
  };
  return (
    <div className="stack panel p20">
      <div className="ga-bar">
        <strong>联系表现</strong>
        <Seg
          aria="转化维度"
          options={attributionOptions}
          value={by}
          onChange={(s) => {
            pick(s as Attribution);
            query('');
            clear();
          }}
        />
      </div>
      <div className="fine">
        按会话去重，点数字查看访客。有联系包括
        WhatsApp、询价点击、邮件操作、开始填表或提交表单。不代表有效询盘。
      </div>
      <div className="row wrap">
        <input
          className="textctl"
          type="search"
          aria-label="搜索转化分组"
          placeholder={'搜索' + by}
          value={search}
          onChange={(e) => {
            query(e.target.value);
            clear();
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => {
              toggle(e.target.checked);
              clear();
            }}
          />{' '}
          只看有联系
        </label>
        <span className="fine">
          {list.length} 个分组 · 询价点击显示「点击会话 / 有采集的会话」 · 少于 10 条标记为样本少
        </span>
      </div>
      <div className="v3-scroll vi-conversions">
        <table>
          <thead>
            <tr>
              <th>{by}</th>
              {([...labels, ['rate', '联系率']] as [typeof sort, string][]).map(([k, t]) => (
                <th key={k} aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : 'none'}>
                  <button
                    type="button"
                    className="bare"
                    onClick={() => {
                      order(k);
                      direction(k !== sort || !desc);
                      clear();
                    }}
                  >
                    {t}
                    {sort === k ? (desc ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[all, ...list.slice(0, limit)].map((g, i) => (
              <tr key={i}>
                <th scope="row">{i === 0 ? '全部会话' : g.label}</th>
                {labels.map(([k]) => (
                  <td key={k}>{count(g, k)}</td>
                ))}
                <td>
                  {!!g.sessions.size && g.sessions.size < 10 && <small>样本少 </small>}
                  {g.sessions.size ? ((g.contact.size * 100) / g.sessions.size).toFixed(1) + '%' : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p role="status">没有匹配的分组。上方合计保留基础筛选范围。</p>}
      {list.length > limit && <Btn onClick={() => more((n) => n + 25)}>显示更多</Btn>}
      <div className="fine">
        询价元素覆盖 {all.measured.size} / {all.sessions.size}{' '}
        条会话，缺少统计显示「—」。产品与文章按本页及后续行为归因，同一会话可能涉及多个页面，不能相加。
      </div>
    </div>
  );
}
