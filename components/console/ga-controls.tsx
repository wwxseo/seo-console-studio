'use client';
import { useEffect, useState } from 'react';
import { Btn, Seg, Select, Problem } from './ui';
import { RangeCalendar } from './calendar';
import { useText } from './i18n';
import { request, useWork, useAsync, num, type Obj } from './data';
import { preset, priorRange, dateShift } from '../../lib/seo/ga-model';
import { CountryFlag } from './country-flag';
const tabs: Record<string, string[]> = {
  总览: ['overview'],
  获客来源: ['channels', 'sources', 'ai', 'aiPages'],
  '内容与 SEO': ['landing', 'seo'],
  转化与事件: ['funnel', 'events'],
  受众与实时: ['countries', 'devices', 'languages', 'realtime'],
};
export const dim: Record<string, string> = {
  channels: 'channel',
  sources: 'source_medium',
  ai: 'source',
  countries: 'country',
  devices: 'device',
  languages: 'language',
};
const labels: Record<string, string> = {
  channel: '渠道',
  source_medium: '来源 / 媒介',
  source: 'AI 来源',
  country: '国家',
  device: '设备',
  language: '语言',
  path_prefix: '路径前缀',
};
export const sections = Object.values(tabs).flat();
export function useGaRange(today: string, view: string, active: boolean) {
  const [params] = useState(
    () => new URLSearchParams(typeof location === 'undefined' ? '' : location.search),
  );
  const [choice, change] = useState(
    () => [0, 1, 7, 14, 28, 90, -1].find((x) => String(x) === params.get('gaDays')) ?? 28,
  );
  function initial(k: string) {
    const start = params.get(k + 'Start') || '',
      end = params.get(k + 'End') || '';
    if (
      /^\d{4}-\d\d-\d\d$/.test(start) &&
      /^\d{4}-\d\d-\d\d$/.test(end) &&
      start <= end &&
      Date.parse(end) - Date.parse(start) < 480 * 86400000 &&
      Number.isFinite(Date.parse(start) + Date.parse(end))
    )
      return { start, end };
  }
  const [custom, setCustom] = useState(() => initial('ga'));
  const [prior, setPrior] = useState(() => initial('gaPrev'));
  const [cmp, setCmp] = useState(
    () => ['year', 'week', 'off', 'custom'].find((x) => x === params.get('gaCompare')) || 'previous',
  );
  const [editing, edit] = useState('');
  const { start, end } = choice === -1 && custom ? custom : preset(today, choice);
  const single = start === end;
  const compare =
    (single && cmp === 'year') || (!single && cmp === 'week') || (cmp === 'custom' && !prior)
      ? 'previous'
      : cmp;
  const prev = compare === 'custom' && prior ? prior : priorRange(start, end, compare);
  function pick(n: number) {
    change(n);
    edit('');
    if (cmp === 'custom' || (n <= 1 && cmp === 'year') || (n > 1 && cmp === 'week')) setCmp('previous');
  }
  function setRange(start: string, end: string) {
    pick(-1);
    setCustom({ start, end });
  }
  useEffect(() => {
    if (!active) return;
    const u = new URL(location.href);
    for (const [key, v] of Object.entries({
      gaView: view,
      gaDays: String(choice),
      gaCompare: compare,
      gaStart: start,
      gaEnd: end,
      gaPrevStart: prev.start,
      gaPrevEnd: prev.end,
    }))
      u.searchParams.set(key, v);
    history.replaceState(history.state, '', u.href);
  }, [active, view, choice, start, end, prev.start, prev.end, compare]);
  return {
    today,
    start,
    end,
    choice,
    compare,
    prev,
    single,
    editing,
    pick,
    setRange,
    setCmp,
    setPrior,
    edit,
  };
}
export function Dates({ range: r, reset }: { range: ReturnType<typeof useGaRange>; reset: () => void }) {
  const t = useText();
  const other = r.editing === 'prior';
  return (
    <div className="ga-ranges">
      <div className="row wrap">
        <Seg
          aria="日期范围"
          options={[
            [0, '今天'],
            [1, '昨天'],
            [7, '近 7 天'],
            [14, '近 14 天'],
            [28, '近 28 天'],
            [90, '近 90 天'],
            [-1, '自定义'],
          ].map(([k, v]) => [String(k), v])}
          value={String(r.choice)}
          onChange={(v) => (v === '-1' ? r.edit('current') : r.pick(+v))}
        />
        <Seg
          aria="对比期"
          options={
            r.single
              ? [
                  ['previous', '对比前一天'],
                  ['week', '对比上周同日'],
                  ['off', '不对比'],
                ]
              : [
                  ['previous', '对比上期'],
                  ['year', '同比去年'],
                  ['off', '不对比'],
                  ['custom', '自定义对比'],
                ]
          }
          value={r.compare}
          onChange={(v) => (v === 'custom' ? r.edit('prior') : r.setCmp(v))}
        />
        <Btn onClick={reset}>{t('重置')}</Btn>
      </div>
      <div className="fine">
        {r.start}
        {!r.single && ' – ' + r.end}
        {r.compare !== 'off' && '   vs   ' + r.prev.start + (!r.single ? ' – ' + r.prev.end : '')}
      </div>
      {r.editing && (
        <div className="ga-calendar">
          <RangeCalendar
            key={r.editing}
            limit={480}
            title={t(other ? '选择对比期' : '自定义范围')}
            initialStart={other ? r.prev.start : r.start}
            initialEnd={other ? r.prev.end : r.end}
            onBack={() => r.edit('')}
            onApply={(a, b) => {
              if (other) {
                if (Date.parse(b) - Date.parse(a) !== Date.parse(r.end) - Date.parse(r.start)) {
                  alert(t('对比期天数须与本期一致'));
                  return;
                }
                r.setPrior({ start: a, end: b });
                r.setCmp('custom');
                r.edit('');
              } else r.setRange(a, b);
            }}
          />
        </div>
      )}
    </div>
  );
}
export function navigation(view: string, views: Record<string, string>, go: (v: string) => void) {
  const top = Object.keys(tabs).find((k) => tabs[k].includes(view)) || '';
  return (
    <>
      <Seg
        className="ga-tabs"
        aria="GA4 报表"
        options={Object.keys(tabs)}
        value={top}
        onChange={(v) => go(tabs[v][0])}
      />
      {tabs[top]?.length > 1 && (
        <Seg aria="细分视图" small options={tabs[top].map((k) => [k, views[k]])} value={view} onChange={go} />
      )}
    </>
  );
}
export function Chips({ filters, set, paths }: { filters: Obj; set: (x: Obj) => void; paths: boolean }) {
  const t = useText(),
    [path, input] = useState('');
  return (
    <div className="row wrap">
      {Object.entries(filters).map(([k, v]) => (
        <button
          className="ga-chip"
          key={k}
          onClick={() => {
            const next = { ...filters };
            delete next[k];
            set(next);
          }}
        >
          {t(labels[k])} · {v} ×
        </button>
      ))}
      {Object.keys(filters).length > 0 && <Btn onClick={() => set({})}>{t('清空筛选')}</Btn>}
      {paths && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (path.startsWith('/')) {
              set({ ...filters, path_prefix: path });
              input('');
            }
          }}
        >
          <input
            className="textctl"
            aria-label={t('路径前缀')}
            placeholder="/blogs/"
            maxLength={300}
            value={path}
            onChange={(e) => input(e.target.value)}
          />
          <Btn
            disabled={!path.startsWith('/')}
            onClick={() => {
              set({ ...filters, path_prefix: path });
              input('');
            }}
          >
            {t('路径前缀')}
          </Btn>
        </form>
      )}
    </div>
  );
}
export const eventLabels: Record<string, string> = {
  core_view: '浏览产品或核心页',
  page_view: '页面浏览',
  contact_intent: '任意联系意图',
  generate_lead: '线索转化 (generate_lead)',
  whatsapp_click: 'WhatsApp 点击',
  email_click: '点击邮箱',
  email_copy: '复制邮箱',
  form_start: '开始填表',
  form_submit: '提交表单',
};
export function AnalyticsFunnel({
  rows,
  type,
  choose,
}: {
  rows: Obj[];
  type: string;
  choose: (v: string) => void;
}) {
  const t = useText(),
    pct = (n: number) => (n == null ? '—' : (100 * n).toFixed(1) + '%');
  return (
    <div className="stack">
      <Seg
        aria="转化漏斗"
        value={type}
        options={[
          ['contact', 'B2B 联系漏斗'],
          ['form', '表单提交漏斗'],
        ]}
        onChange={choose}
      />
      {rows.map((r, i) => (
        <div key={i} className="ga-step">
          <div className="ga-bar">
            <strong>
              {i + 1} · {t(eventLabels[r.name.replace(/^\d+[. ]+/, '')] || r.name)}
            </strong>
            <span>
              {num(r.activeUsers)} {t('用户')} · {pct(r.total_rate)}
            </span>
          </div>
          <div className="ga-meter">
            <i style={{ width: pct(r.total_rate ?? 0) }} />
          </div>
          {i > 0 && (
            <div className="fine">
              {t('上一步留存')} {pct(r.retention)}　
              <span className="ga-loss">
                {t('流失')} {num(r.lost)} · {pct(r.loss_rate)}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
export function Highlights({
  args,
  go,
  codes,
  revision,
}: {
  args: Obj;
  go: (k: string, name: string) => void;
  codes: Map<string, string>;
  revision: number;
}) {
  const w = useWork(),
    t = useText();
  return (
    <div className="ga-highlights">
      {['channels', 'countries', 'landing'].map((k, i) => (
        <Top
          key={k}
          view={k}
          args={{ ...args, site_url: w.site }}
          revision={revision}
          title={t(['渠道占比分布', '国家地区 Top 5', '热门落地页'][i])}
          codes={codes}
          go={go}
        />
      ))}
    </div>
  );
}
function Top({
  args,
  view,
  go,
  title,
  codes,
  revision,
}: {
  args: Obj;
  view: string;
  go: (k: string, n: string) => void;
  title: string;
  codes: Map<string, string>;
  revision: number;
}) {
  const t = useText();
  const result = useAsync(JSON.stringify([args, view, revision]), () => request('ga4', { ...args, view }));
  return (
    <section className="panel p16">
      <strong>{title}</strong>
      <div className="fine">
        {t('会话')} · {t('联系事件')}
      </div>
      {result.error ? (
        <Problem message={result.error} retry={result.retry} />
      ) : result.loading ? (
        t('正在读取…')
      ) : !result.data?.rows.length ? (
        t('暂无数据')
      ) : (
        result.data.rows
          .slice()
          .sort((a: Obj, b: Obj) => b.sessions - a.sessions)
          .slice(0, 5)
          .map((r: Obj) => (
            <button
              className="ga-top"
              key={r.name}
              title={r.name}
              disabled={view === 'landing' && !r.name.startsWith('/')}
              onClick={() => go(view, r.name)}
            >
              <span>
                {view === 'countries' && <CountryFlag value={codes.get(r.name)} />}
                {r.name}
              </span>
              <b>
                {num(r.sessions)} · {num(r.contact_events)}
              </b>
              <div className="ga-meter">
                <i style={{ width: (r.share_pct ?? 0) + '%' }} />
              </div>
            </button>
          ))
      )}
    </section>
  );
}
