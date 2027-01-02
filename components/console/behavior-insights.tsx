'use client';
import { useMemo, useState } from 'react';
import { Btn, Seg } from './ui';
import type { Obj } from './data';
import type { useBehavior } from './behavior';
import type { Drill } from './visitor-metrics';
import { actions, defaults, fieldMetrics, friction, funnel, validSteps, type Step } from './behavior-stats';
type Props = { visits: Obj[]; behavior: ReturnType<typeof useBehavior>; drill: Drill; reset: () => void };
const rate = (n: number, d: number) => (d ? ((n * 100) / d).toFixed(1) + '%' : '—');
function count(ids: Set<string>, label: string, drill: Drill) {
  return ids.size ? (
    <button
      type="button"
      className="bare v3-link"
      aria-label={label + ' · ' + ids.size + ' 条会话'}
      onClick={() => drill(label, ids)}
    >
      {ids.size}
    </button>
  ) : (
    0
  );
}
const wrap = { overflowWrap: 'anywhere' } as const;
export function ClickIssues({ visits, behavior, drill, reset }: Props) {
  const [kind, pick] = useState('连续点击'),
    [limit, more] = useState(15);
  const dead = kind === '疑似无响应';
  const rows = useMemo(() => {
    const ids = new Set(visits.map((r) => r.sid));
    return behavior.rows.filter((r) => ids.has(r.sid) && r.signals && (!dead || !r.signals.light));
  }, [behavior.rows, visits, dead]);
  const data = useMemo(() => friction(rows, dead ? 'dead' : 'rage'), [rows, dead]);
  return (
    <div className="stack bv-report">
      <div className="bv-bar">
        <Seg
          aria="异常类型"
          options={['连续点击', '疑似无响应']}
          value={kind}
          onChange={(v) => {
            pick(v);
            more(15);
            reset();
          }}
        />
        <span className="fine">
          {new Set(rows.map((r) => r.sid)).size} / {visits.length} 条会话有检测数据
        </span>
      </div>
      <div className="fine">
        {dead
          ? '点击后 1.2 秒内未检测到页面结构、焦点、滚动或地址变化。只检查最后一次点击，跳过链接和资源受限设备。'
          : '同一元素 36 像素内，1 秒内连续点击至少 3 次计一组。'}{' '}
        结果用于排查，可点受影响会话查看访问路径和可用回放。
      </div>
      {behavior.status ||
        (!rows.length ? (
          '暂无新版检测样本'
        ) : !data.length ? (
          '在已检测的会话中未发现此类点击。'
        ) : (
          <>
            {data.slice(0, limit).map((r, i) => (
              <div
                className="bv-bar"
                style={{ borderTop: '1px solid var(--border)', paddingTop: 12, gap: '10px 20px' }}
                key={i}
              >
                <div className="bv-flex" style={{ ...wrap, minWidth: 140 }}>
                  <strong>{r.label}</strong>
                  <div className="fine">{r.path}</div>
                </div>
                <span>
                  {r.count} {dead ? '次' : '组'}
                </span>
                <span>
                  受影响会话 {count(r.affected, kind + ' · ' + r.label + ' · ' + r.path, drill)} /{' '}
                  {r.ids.size}
                </span>
                <span className="fine">{rate(r.affected.size, r.ids.size)}</span>
              </div>
            ))}
            {limit < data.length && <Btn onClick={() => more(limit + 25)}>显示更多元素</Btn>}
          </>
        ))}
    </div>
  );
}
export function FormMetrics({ visits, behavior, drill }: Props) {
  const [limit, more] = useState(15);
  const { observed, pending, attempted, rows } = useMemo(
    () => fieldMetrics(visits, behavior.byPage, Date.now()),
    [visits, behavior.byPage],
  );
  return (
    <section className="stack panel p20 bv-report">
      <div className="bv-bar">
        <strong>询价与联系表单</strong>
        <span className="bv-flex" />
        <span>聚焦字段 {count(observed, '聚焦字段', drill)} 条会话</span>
        <span>尝试提交 {count(attempted, '尝试提交', drill)}</span>
        <span>仍在访问 {pending.size}</span>
      </div>
      <div className="fine">
        按页面、终端、版本和表单位置分组。最近 2
        分钟无上报、该表单未观察到提交尝试且会话无提交成功事件，最后聚焦的字段计一次疑似流失。只记录类别与序号，不记录输入内容。校验为浏览器原生校验。
      </div>
      {behavior.status ||
        (!rows.length ? (
          '暂无新版字段数据。点击或停留在表单外不会计入。'
        ) : (
          <>
            {rows.slice(0, limit).map((g, i) => (
              <div
                className="bv-bar"
                style={{ borderTop: '1px solid var(--border)', paddingTop: 12, gap: '10px 20px' }}
                key={i}
              >
                <div className="bv-flex" style={{ ...wrap, minWidth: 150 }}>
                  <strong>{g.label}</strong>
                  {g.error_reasons.length > 0 && <div className="muted">{g.error_reasons.join(' · ')}</div>}
                  <div className="fine">{g.path}</div>
                </div>
                <span>聚焦会话 {count(g.focused, g.path + ' · ' + g.label + ' · 聚焦', drill)}</span>
                <span>平均每次 {g.visits ? (g.seconds / g.visits).toFixed(1) + ' 秒' : '—'}</span>
                <span>校验失败 {count(g.errors, g.path + ' · ' + g.label + ' · 校验失败', drill)}</span>
                <span>疑似流失 {count(g.drops, g.path + ' · ' + g.label + ' · 疑似流失', drill)}</span>
              </div>
            ))}
            {limit < rows.length && <Btn onClick={() => more(limit + 25)}>显示更多字段</Btn>}
          </>
        ))}
    </section>
  );
}
export function CustomFunnel({ site, visits, behavior, drill, reset }: Props & { site: string }) {
  const key = 'studio:visitor-funnel:' + site;
  const [steps, set] = useState<Step[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (validSteps(saved)) return saved;
    } catch {}
    return defaults;
  });
  const [note, message] = useState('');
  const change = (list: Step[]) => {
    set(list);
    message('');
    reset();
  };
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(steps));
      message('已保存到当前浏览器');
    } catch {
      message('浏览器未允许本地保存，当前分析仍可使用。');
    }
  };
  const rows = useMemo(() => funnel(visits, steps, behavior.byPage), [visits, steps, behavior.byPage]);
  const partial = steps.some((s) => s.kind === '询价点击' || s.kind === '开始填表');
  const measured = visits.filter((r) =>
    r.pages.some((p: Obj) => behavior.byPage.has(r.sid + ':' + p.id)),
  ).length;
  return (
    <section className="panel p20 stack bv-report">
      <div className="bv-bar">
        <strong>自定义漏斗</strong>
        <span className="bv-flex" />
        <Btn onClick={() => change(defaults)}>恢复默认</Btn>
        <Btn disabled={steps.length >= 6} onClick={() => change([...steps, { kind: '提交表单' }])}>
          添加步骤
        </Btn>
        <Btn primary disabled={!rows.length} onClick={save}>
          保存配置
        </Btn>
      </div>
      {note && (
        <div role="status" className="fine">
          {note}
        </div>
      )}
      <div className="fine">
        当前筛选 {visits.length}{' '}
        条会话，按首次达到各步骤的顺序去重，可跨页。每页只匹配一个浏览步骤和一个操作，另支持同页开始填表后提交。同页其他操作缺少先后时间，不推断顺序。未到达包含仍在线的会话。
      </div>
      {partial && (
        <div className="fine">
          {behavior.status ||
            '有行为数据 ' + measured + ' / ' + visits.length + ' 条会话，未采集的操作可能被低估。'}
        </div>
      )}
      {steps.map((s, i) => {
        const row = rows[i],
          label = s.kind === '指定路径' ? s.path || '' : s.kind;
        const replace = (v: Step) => change(steps.map((step, j) => (j === i ? v : step)));
        return (
          <div key={i} className="stack" style={{ gap: 8 }}>
            <div className="bv-bar">
              <strong>{i + 1}</strong>
              <select
                aria-label={'步骤 ' + (i + 1)}
                className="textctl"
                value={s.kind}
                onChange={(e) => replace({ kind: e.target.value as Step['kind'] })}
              >
                {actions
                  .filter((a) => !i || a !== '进站')
                  .map((a) => (
                    <option key={a}>{a}</option>
                  ))}
              </select>
              {s.kind === '指定路径' && (
                <input
                  className="textctl"
                  style={{ minWidth: 100, maxWidth: '100%' }}
                  aria-label={'路径 ' + (i + 1)}
                  placeholder="/products/example"
                  value={s.path || ''}
                  maxLength={240}
                  onChange={(e) => replace({ ...s, path: e.target.value })}
                />
              )}
              <Btn
                sm
                aria-label={'上移步骤 ' + (i + 1)}
                disabled={!i || steps[i - 1]?.kind === '进站'}
                onClick={() => {
                  const next = [...steps];
                  next[i] = steps[i - 1];
                  next[i - 1] = s;
                  change(next);
                }}
              >
                上移
              </Btn>
              <Btn
                sm
                aria-label={'删除步骤 ' + (i + 1)}
                disabled={steps.length <= 2}
                onClick={() => change(steps.filter((_, j) => j !== i))}
              >
                删除
              </Btn>
              <span className="bv-flex" />
              {row && (
                <>
                  <span>到达 {count(row.ids, '到达 · ' + label, drill)}</span>
                  <span>
                    {i ? '上一步转化' : '占全部'} {rate(row.ids.size, row.base)}
                  </span>
                  <span>未到达 {count(row.lost, '未到达 · ' + label, drill)}</span>
                </>
              )}
            </div>
            {row && (
              <div style={{ height: 8, background: 'rgba(128,128,128,.14)', borderRadius: 4 }}>
                <div
                  style={{
                    height: '100%',
                    background: '#3876e8',
                    borderRadius: 4,
                    width: rate(row.ids.size, visits.length || 1),
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
      <div className="fine">
        {rows.length
          ? '首步至末步转化 ' +
            rate(rows[rows.length - 1].ids.size, rows[0].ids.size) +
            ' · 联系行为不代表有效询盘。'
          : '请输入以 / 开头的完整页面路径，保留语言前缀，去掉参数和锚点。'}
      </div>
    </section>
  );
}
