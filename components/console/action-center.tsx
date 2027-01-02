'use client';
import { useState } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { useWork, type Obj } from './data';
import { Btn, Seg, Wait } from './ui';
import { useText } from './i18n';
import { useDiagnostic, number } from './page-360-drawer';

const groups: Record<string, string> = {
  all: '全部分类',
  conversion_bug: '转化异常',
  funnel_leak: '漏斗流失',
  seo_ctr: '点击机会',
  seo_decay: '内容衰退',
  seo_cannibal: '关键词竞争',
  ai_growth: 'AI 与引荐',
  index_issue: '收录问题',
  note_due: '到期复盘',
};
const labels: Record<string, string> = {
  fields: '表单字段',
  dead: '死点击',
  rage: '怒点',
  clicks: '点击',
  sessions: '会话',
  impressions: '展示',
  ctr: 'CTR',
  position: '平均排名',
  engaged_ai: 'AI 来源互动',
  ai_sessions: 'AI 来源',
  queries: '查询词',
  note_ids: '到期笔记',
  overlap: '重叠词',
  contacts: '联系会话',
  loss: '减少点击',
  engaged: '互动会话',
  views: '浏览量',
  quote_clicks: '询价点击',
  observed_clicks: '点击',
  flow: '后续访问',
  referral: '引荐',
};
function proof(e: Obj, t: (s: string) => string) {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(e)) {
    if (!labels[k]) continue;
    const x = Array.isArray(v)
      ? k === 'dead' || k === 'rage'
        ? v.reduce((a, r) => a + r.count, 0)
        : v.length
      : k === 'referral'
        ? v?.contacts
        : v;
    if (Number.isFinite(x)) parts.push(t(labels[k]) + ' ' + number(x, k === 'ctr' ? '%' : ''));
  }
  return parts.slice(0, 4).join(' · ');
}
export function ActionCenter() {
  const w = useWork(),
    t = useText();
  const [priority, choose] = useState('all'),
    [category, filter] = useState('all'),
    [cool, show] = useState(false),
    [offset, page] = useState(0),
    [days, period] = useState('7');
  const digest = useDiagnostic('get_site_digest', { days: +days }),
    queue = useDiagnostic('get_action_queue', { priority, category, include_cooldown: cool, offset }),
    reviews = useDiagnostic('get_note_reviews', { include_strategy: true, summary_only: true });
  const d = digest.data,
    q = queue.data,
    r = reviews.data,
    gsc = d?.gsc,
    ga = d?.ga4,
    v = d?.visitors_today;
  const warnings = [
    ...new Set<string>([...(d?.data_quality?.warnings || []), ...(q?.data_quality?.warnings || [])]),
  ];
  const link = (id: number) => '/app?tab=notes&site=' + encodeURIComponent(w.site) + '&reviewId=' + id;
  return (
    <div className="stack action-center">
      <section className="panel">
        <div className="p16 ga-bar">
          <h3>{t('行动中心')}</h3>
          <div className="row wrap">
            <Seg small options={['7', '28'].map((x) => [x, t(x + ' 天')])} value={days} onChange={period} />
            <Btn sm icon={<RefreshCw size={14} />} onClick={() => w.refresh()}>
              {t('刷新')}
            </Btn>
          </div>
        </div>
        <Wait state={digest}>
          <div className="dc-health">
            <div>
              <span>{t('搜索点击')}</span>
              <strong>{number(gsc?.current?.clicks)}</strong>
              <small>
                {t('较上期')} {number(gsc?.changes?.clicks, '%')}
              </small>
            </div>
            <div>
              <span>{t('搜索展示')}</span>
              <strong>{number(gsc?.current?.impressions)}</strong>
              <small>
                {t('截至')} {gsc?.current?.end || '—'}
              </small>
            </div>
            <div>
              <span>GA4 · {t('会话')}</span>
              <strong>{number(ga?.sessions)}</strong>
              <small>
                {number(ga?.observed_days)} / {days} {t('天')} · {ga?.end || '—'}
              </small>
            </div>
            <div>
              <span>{t('今日会话')}</span>
              <strong>{number(v?.sessions)}</strong>
              <small>
                {t('联系会话')} {number(v?.contacts)}
              </small>
            </div>
            <button onClick={() => w.nav({ tab: 'notes' })}>
              <span>{t('到期复盘')} ↗</span>
              <strong>{number(d?.notes_status?.due)}</strong>
              <small>{t('查看笔记')}</small>
            </button>
          </div>
        </Wait>
      </section>
      {(v?.probe_group_count > 0 || warnings.length > 0) && (
        <div className="ga-bar fine">
          {v?.probe_group_count > 0 && (
            <span className="dc-badge p1">
              {t('疑似 0 秒探针组')} · {v.probe_group_count}
            </span>
          )}
          {warnings.some((x) => x.includes('查询词') && x.includes('归档')) && (
            <a
              className="btn"
              href={'/app?tab=settings_general&section=data&site=' + encodeURIComponent(w.site)}
            >
              {t('前往数据中心补采')}
            </a>
          )}
          {!!warnings.length && (
            <details>
              <summary>
                {t('数据说明')} · {warnings.length}
              </summary>
              {warnings.map((x) => (
                <p key={x}>{t(x)}</p>
              ))}
            </details>
          )}
        </div>
      )}
      <section className="panel">
        <div className="p16 stack">
          <div className="ga-bar">
            <h3>
              {t('行动队列')} · {number(q?.count)}
            </h3>
            <small className="fine">{t('按优先级及影响分排序，证据仅供排查')}</small>
          </div>
          <div className="ga-bar">
            <Seg
              options={['全部', 'P0 止血', 'P1 变现', 'P2 增长', 'P3 护城河'].map((s, i) => [
                i ? 'p' + (i - 1) : 'all',
                t(s),
              ])}
              value={priority}
              onChange={(v) => {
                choose(v);
                page(0);
              }}
            />
            <div className="row wrap">
              <select
                aria-label={t('分类')}
                value={category}
                onChange={(e) => {
                  filter(e.target.value);
                  page(0);
                }}
              >
                {Object.entries(groups).map(([k, x]) => (
                  <option value={k} key={k}>
                    {t(x)}
                  </option>
                ))}
              </select>
              <label className="row">
                <input
                  type="checkbox"
                  checked={cool}
                  onChange={(e) => {
                    show(e.target.checked);
                    page(0);
                  }}
                />
                {t('显示冷却期页面')} · {t('已跳过')} {number(q?.cooldown_summary?.skipped_count)}
              </label>
            </div>
          </div>
        </div>
        <Wait state={queue}>
          {q?.available === false ? (
            <p className="p16">{t('数据不完整，无法判断队列')}</p>
          ) : q?.rows?.length ? (
            q.rows.map((x: Obj) => (
              <div key={x.id} className="dc-task">
                <button type="button" onClick={() => w.detail('page360', x.url)}>
                  <span className={'dc-badge ' + x.priority}>{x.priority.toUpperCase()}</span>
                  <span>
                    <b>
                      {t(groups[x.category])}　<span className="sensitive">{t(x.title_hint)}</span>
                    </b>
                    <span>{t(x.summary)}</span>
                    <small className="fine">{proof(x.evidence, t) || t(x.verification_metric)}</small>
                  </span>
                  <span className="fine">
                    {t('置信度')} · {t(({ low: '低', medium: '中', high: '高' } as Obj)[x.confidence])}
                    <br />
                    {t(x.in_cooldown ? '冷却中' : x.observing ? '观察中' : '待核查')}
                  </span>
                  <ChevronRight size={16} />
                </button>
                {x.linked_note && (
                  <a className="dc-link" href={link(x.linked_note.id)}>
                    {t(x.observing ? '已建笔记观察中' : '已完成复盘')} · {x.linked_note.title} ↗
                  </a>
                )}
                {x.category === 'note_due' &&
                  x.evidence.note_ids.map((id: number, i: number) => (
                    <a key={id} className="dc-link" href={link(id)}>
                      {t('查看笔记')} {i + 1} ↗
                    </a>
                  ))}
              </div>
            ))
          ) : (
            <p className="p16 fine">{t('当前条件下暂无待办')}</p>
          )}
        </Wait>
        {(offset > 0 || q?.next_offset != null) && (
          <div className="p16 row">
            <Btn sm disabled={!offset} onClick={() => page(offset - 20)}>
              {t('上一页')}
            </Btn>
            <Btn sm disabled={q?.next_offset == null} onClick={() => page(q.next_offset)}>
              {t('下一页')}
            </Btn>
          </div>
        )}
      </section>
      <section className="panel p16 stack">
        <h3>
          {t('策略复盘')} · {t('已结案')} {number(r?.completed_count)}
        </h3>
        <Wait state={reviews}>
          <div className="dc-columns">
            {r?.strategy_summary?.map((x: Obj) => (
              <article className="panel p16" key={x.type}>
                <b>{t(x.type)}</b>
                <p>
                  {t('胜率')} {number(x.rate, '%')} · {t('点击变化中位数')} {number(x.median, '%')}
                </p>
                <small className="fine">
                  {t('可比样本')} {x.n} / {x.total}
                </small>
              </article>
            ))}
          </div>
          {!r?.strategy_summary?.length && <p className="fine">{t('暂无可比样本')}</p>}
          {r?.recent_learnings?.slice(0, 5).map((x: Obj) => (
            <a key={x.id} className="dc-link" href={link(x.id)}>
              {t(x.category)} · {x.conclusion}
            </a>
          ))}
        </Wait>
      </section>
    </div>
  );
}
