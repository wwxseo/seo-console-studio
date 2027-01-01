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
  ['form', '提交表单'],
  ['contact', '有联系'],
];
export function VisitorConversion({
  visits,
  behavior,
  drill,
}: {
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
  const count = (g: typeof all, k: Metric) => {
    const ids = g[k];
    if (k === 'quote' && (!g.measured.size || behavior.status || !behavior.enabled))
      return <span title="暂无元素采集">—</span>;
    if (!ids.size) return 0;
    return (
      <button
        className="bare v3-link"
        aria-label={g.label + ' · ' + labels.find((x) => x[0] === k)![1] + ' ' + ids.size + ' 条会话'}
        onClick={() => drill(g.label + ' · ' + labels.find((x) => x[0] === k)![1], ids)}
      >
        {ids.size}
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
            more(20);
          }}
        />
      </div>
      <div className="fine">
        按会话去重，点数字查看访客。有联系包括
        WhatsApp、询价点击、邮件操作、开始填表或提交表单。不代表有效询盘。
      </div>
      <div className="v3-scroll">
        <table>
          <thead>
            <tr>
              <th>{by}</th>
              {labels.map(([k, t]) => (
                <th key={k}>{t}</th>
              ))}
              <th>联系率</th>
            </tr>
          </thead>
          <tbody>
            {[all, ...rows.slice(0, limit)].map((g, i) => (
              <tr key={i}>
                <th>{g.label}</th>
                {labels.map(([k]) => (
                  <td key={k}>{count(g, k)}</td>
                ))}
                <td>{g.sessions.size ? ((g.contact.size * 100) / g.sessions.size).toFixed(1) + '%' : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <Btn onClick={() => more((n) => n + 25)}>显示更多</Btn>}
      <div className="fine">
        询价元素覆盖 {all.measured.size} / {all.sessions.size}{' '}
        条会话，缺少统计显示「—」。产品与文章按本页及后续行为归因，同一会话可能涉及多个页面，不能相加。
      </div>
    </div>
  );
}
