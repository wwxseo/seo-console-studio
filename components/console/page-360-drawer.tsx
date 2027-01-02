'use client';
import { useState } from 'react';
import { useWork, useAsync, request, day, type Obj, activeAccount } from './data';
import { useText } from './i18n';
import { Modal, Wait } from './ui';
import { ExternalLink } from 'lucide-react';

export function useDiagnostic(name: string, params: Obj, enabled = true) {
  const w = useWork(),
    args = { site_url: w.site, ...params };
  return useAsync(
    JSON.stringify([activeAccount(), name, args]),
    () => request('ai-diagnostics', { name, args }),
    enabled && !!w.site,
  );
}
export function number(v: any, unit = '') {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 }) + unit;
}
const fields: Record<string, string> = {
  clicks: '点击',
  impressions: '展示',
  ctr: 'CTR',
  position: '平均排名',
  sessions: '会话',
  engagementRate: '互动率',
  whatsapp_click: 'WhatsApp 点击',
  form_start: '开始填表',
  form_submit: '提交表单',
  avg_seconds: '平均可见时长',
  cross_path_rate: '跨路径率',
  contact_rate: '联系率',
  wa_sessions: 'WhatsApp 会话',
  viewed_sessions: '浏览会话',
  landing_sessions: '落地会话',
  contacts: '联系会话',
  cross_path_pct: '跨路径率',
  scroll_50_pct: '阅读过半',
  scroll_90_pct: '阅读至 90%',
  quote_clicks: '询价点击',
  views: '浏览量',
  errors: '表单错误',
  drops: '表单流失',
  rage: '怒点',
  dead: '死点击',
  generate_lead: '潜在客户事件',
};
const flags: Record<string, string> = {
  REVIEW_DUE: '待复盘',
  QUERY_OVERLAP: '查询词重叠',
  LOW_QUOTE_ACTIVITY: '询价点击少',
  REFERRAL_CONTACTS: '引荐联系',
  HIGH_IMPRESSION_LOW_CTR: '高曝光低点击率',
  AI_DEMAND_RISING: 'AI 来源互动',
  FORM_FRICTION: '表单摩擦',
  INTERACTION_FRICTION: '点击异常',
  INDEX_RISK: '收录风险',
  HIGH_READ_LOW_FLOW: '高阅读低续览',
  IN_COOLDOWN: '观察期内',
  TRAFFIC_DECAY: '流量下滑',
  STRIKING_DISTANCE: '排名机会',
  dead: '死点击',
  rage: '怒点',
  form_drop: '表单流失',
  form_error: '表单错误',
  high_intent_no_contact: '高意向未联系',
};
function format(k: string, v: any) {
  if (!Number.isFinite(v)) return '—';
  if (['engagementRate', 'contact_rate', 'cross_path_rate'].includes(k)) return number(v * 100, '%');
  return number(v, k.endsWith('_pct') || k === 'ctr' ? '%' : k === 'avg_seconds' ? ' s' : '');
}
function Metrics({ data, keys, previous }: { data?: Obj; keys: string; previous?: Obj }) {
  const t = useText();
  return (
    <dl className="dc-values">
      {keys.split(' ').map((k) => (
        <div key={k}>
          <dt>{t(fields[k])}</dt>
          <dd>
            {previous && <>{format(k, previous[k])} → </>}
            {format(k, data?.[k])}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function SourceReview({ id, horizon }: { id: number; horizon: number }) {
  const t = useText(),
    state = useDiagnostic('get_note_reviews', {
      note_id: id,
      ...(horizon ? { horizon } : {}),
      include_strategy: false,
    });
  const row = state.data?.rows?.[0],
    range = row?.comparison_window,
    gsc = row?.stages?.[range?.days];
  return (
    <Wait state={state}>
      {range ? (
        <section className="stack dc-review">
          <div className="fine">
            {range.before.join(' – ')} → {range.after.join(' – ')} · {t('排除变更日，各来源按各自时区统计')}
          </div>
          <div className="dc-columns">
            {[
              ['GSC', gsc, 'clicks impressions ctr position'],
              ['GA4', row.ga4_before_after, 'sessions engagementRate whatsapp_click form_start form_submit'],
              [
                t('站内访客'),
                row.visitor_before_after,
                'sessions avg_seconds cross_path_rate contact_rate wa_sessions',
              ],
            ].map(([label, data, keys]) => (
              <section className="panel p16" key={label}>
                <strong>{label}</strong>
                {data ? (
                  <>
                    <div className="fine">
                      {data.zone}{' '}
                      {t(
                        data.scope === 'google_organic_landing'
                          ? 'Google 自然落地页'
                          : data.scope === 'landing'
                            ? '按入口页面'
                            : '',
                      )}
                    </div>
                    <Metrics keys={keys} previous={data.before} data={data.after} />
                  </>
                ) : (
                  <div className="fine">{t('未归档或窗口不完整')}</div>
                )}
              </section>
            ))}
          </div>
        </section>
      ) : (
        <p className="fine">{t('暂无完整观察窗口')}</p>
      )}
    </Wait>
  );
}
function Friction({ path }: { path: string }) {
  const t = useText(),
    [date, pick] = useState(day(0)),
    state = useDiagnostic('get_friction_sessions', { date, landing_page: path, limit: 10 });
  return (
    <div className="stack">
      <select aria-label={t('日期')} value={date} onChange={(e) => pick(e.target.value)}>
        {Array.from({ length: 15 }, (_, i) => (
          <option key={i}>{day(-i)}</option>
        ))}
      </select>
      <Wait state={state}>
        {state.data?.rows?.length ? (
          state.data.rows.map((r: Obj, i: number) => (
            <div key={i} className="fine">
              {r.entered} · {t(r.device)} ·{' '}
              {r.friction_reasons.map((v: string) => t(flags[v] || v)).join(' / ')}
              <div>{r.timeline.map((p: Obj) => p.path).join(' → ')}</div>
            </div>
          ))
        ) : (
          <span className="fine">{t('没有匹配的会话')}</span>
        )}
      </Wait>
    </div>
  );
}
export function Page360Drawer({ path, close }: { path: string; close: () => void }) {
  const t = useText(),
    state = useDiagnostic('get_page_360', { page_url: path }),
    [open, set] = useState(false);
  const d = state.data,
    g = d?.search_gsc,
    v = d?.visitors,
    b = d?.behavior,
    n = d?.notes_and_cooldown,
    i = d?.indexing,
    a = d?.ga4_organic;
  function block(title: string, data: any, keys: string, other?: any) {
    return (
      <section className="panel p16">
        <strong>{t(title)}</strong>
        {data?.available ? (
          <>
            {data.start && (
              <div className="fine">
                {data.start} – {data.end} {data.zone} · {t('已覆盖')} {data.covered} {t('天')}
              </div>
            )}
            {keys && <Metrics keys={keys} data={data} />}
            {other}
          </>
        ) : (
          <p className="fine">{t(data?.reason || '暂无数据')}</p>
        )}
      </section>
    );
  }
  const count = (rows: Obj[] | undefined, key = 'count') =>
    rows?.length ? rows.reduce((s, x) => s + x[key], 0) : null;
  return (
    <Modal
      title={t('单页 360° 诊断')}
      width={580}
      klass="dc-drawer"
      close={close}
      footer={
        d?.page_url && (
          <a className="btn" target="_blank" href={d.page_url} rel="noreferrer">
            {t('打开原网页')} <ExternalLink size={14} />
          </a>
        )
      }
    >
      <Wait state={state}>
        {d && (
          <div className="stack">
            <b className="sensitive">{d.path}</b>
            <div className="row wrap">
              {d.diagnostic_flags.map((f: Obj) => (
                <span key={f.code} className={'dc-badge ' + f.severity}>
                  {t(flags[f.code] || f.code)}
                  {!f.sample_ok ? ' · ' + t('样本有限') : ''}
                </span>
              ))}
            </div>
            {block(
              '搜索表现 · GSC',
              g,
              '',
              <>
                <div className="fine">
                  {g?.current?.start} – {g?.current?.end}
                </div>
                <Metrics data={g?.current} keys="clicks impressions ctr position" />
              </>,
            )}
            {block(
              '收录状态',
              i,
              '',
              <p>
                {i?.checked} · {t(i?.indexed == null ? '未核实' : i.indexed ? '已收录' : '未收录')}{' '}
                {i?.indexnow && ' · IndexNow ' + i.indexnow.code}
              </p>,
            )}
            {block('GA4 · Google 自然落地页', a, 'sessions engagementRate whatsapp_click generate_lead')}
            {block(
              '站内访客',
              v,
              'viewed_sessions landing_sessions avg_seconds contacts cross_path_pct wa_sessions',
              v?.next_paths?.length > 0 && (
                <>
                  <b>{t('下一跳')}</b>
                  {v.next_paths.map((r: Obj) => (
                    <div className="between fine" key={r.key}>
                      <span>{r.key}</span>
                      {r.sessions}
                    </div>
                  ))}
                </>
              ),
            )}
            {block(
              '阅读与操作',
              {
                ...b,
                rage: count(b?.rage),
                dead: count(b?.dead),
                errors: count(b?.fields, 'errors'),
                drops: count(b?.fields, 'drops'),
              },
              'views scroll_50_pct scroll_90_pct rage dead errors drops quote_clicks',
              <small className="fine">{t('异常仅汇总前五项，未观测到时留空')}</small>,
            )}
            {block(
              '近期变更',
              n,
              '',
              <>
                <p>
                  {n?.specific
                    ? t('指定页面观察中')
                    : n?.in_cooldown
                      ? n.site_groups
                          .map((s: string) => t(s === 'seo' ? 'SEO 观察中' : '转化观察中'))
                          .join(' · ')
                      : t('无冷却限制')}
                </p>
                {n?.notes?.map((x: Obj) => (
                  <div key={x.id} className="fine">
                    {x.date} · {t(x.category)} · {x.title}
                  </div>
                ))}
              </>,
            )}
            <details onToggle={(e) => set(e.currentTarget.open)}>
              <summary>{t('摩擦会话 · 近 15 天按日查看')}</summary>
              {open && <Friction path={d.path} />}
            </details>
            {d.data_quality?.warnings?.map((x: string) => (
              <div key={x} className="fine">
                {t(x)}
              </div>
            ))}
          </div>
        )}
      </Wait>
    </Modal>
  );
}
