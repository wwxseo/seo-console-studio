'use client';
import { useRef, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { request, useAsync, useWork, day, previous, type Obj, num } from './data';
import { Select, Table, Problem, Export, Btn, TotalStrip } from './ui';
import { FilterBar } from './filters';
const views: Record<string, string> = {
  overview: '流量概览',
  seo: 'SEO 联合分析',
  landing: '落地页',
  channels: '渠道',
  sources: '来源 / 媒介',
  ai: 'AI 来源',
  aiPages: 'AI 落地页',
  events: '事件',
  countries: '国家',
  devices: '设备',
  languages: '语言',
  funnel: '表单漏斗',
  realtime: '实时',
  archive: '历史归档',
};
const names: Record<string, string> = {
  sessions: '会话',
  activeUsers: '活跃用户',
  totalUsers: '用户',
  newUsers: '新用户',
  screenPageViews: '浏览量',
  engagedSessions: '互动会话',
  bounceRate: '跳出率',
  avgSeconds: '每次会话互动秒数',
  keyEvents: '关键事件',
  sessionKeyEventRate: '会话关键事件率',
  whatsapp_click: 'WhatsApp 点击',
  generate_lead: 'generate_lead',
  form_start: '开始填表',
  form_submit: '提交表单',
  email_copy: '复制邮箱',
  clicks: '点击',
  impressions: '展示',
  position: '平均排名',
  ctr: '点击率',
  opportunity: '优化建议',
  eventCount: '事件次数',
  funnelStepCompletionRate: '完成率',
  funnelStepAbandonments: '放弃人数',
};
const fmt = (k: string, n: any) =>
  n == null ? '—' : /Rate$|^ctr$/.test(k) ? (100 * n).toFixed(2) + '%' : num(Math.round(n * 100) / 100);
export function GA() {
  const w = useWork();
  return <Panel key={w.site} site={w.site} />;
}
function Panel({ site }: { site: string }) {
  const w = useWork();
  const [view, V] = useState('overview'),
    [property, P] = useState(''),
    [msg, M] = useState(''),
    [busy, B] = useState(false),
    [query, Q] = useState(''),
    [metric, T] = useState('sessions'),
    [rev, R] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const binding = useAsync('ga-bind' + site, () => request('connect', { site, action: 'list' }));
  const link = binding.data?.providers?.ga4;
  const end = w.end || day(-2),
    start = w.start || day(1 - w.days, end),
    prev = previous(w, end);
  const enabled = !!link?.connected;
  const trend = ['overview', 'archive'].includes(view);
  const read = (view: string, dates: Obj) => request('ga4', { site_url: site, view, ...dates });
  const dates = { start_date: start, end_date: end };
  const id = JSON.stringify([site, binding.data?.updated, view, dates, rev]);
  const data = useAsync(id, () => read(view, dates), enabled);
  const totals = useAsync(id + 'total', () => read('totals', dates), enabled && view === 'overview');
  const compare = useAsync(
    id + JSON.stringify(prev),
    () => read(view, prev),
    enabled && trend && w.compare !== 'off',
  );
  async function action(action: string) {
    B(true);
    M('');
    try {
      if (action === 'collect') {
        let d = data.data.first,
          n = 0;
        while (d <= day(-1)) {
          const until = day(365, d) < day(-1) ? day(365, d) : day(-1);
          const x = await request('ga4', {
            site_url: site,
            action,
            confirmed: true,
            start_date: d,
            end_date: until,
          });
          n += x.count;
          d = day(1, until);
        }
        Q('');
        M('已采集 ' + n + ' 天');
        V('archive');
        const first = data.data.first > day(-480) ? data.data.first : day(-480);
        w.nav({
          start: first,
          end: day(-1),
          days: Math.round((Date.parse(day(-1)) - Date.parse(first)) / 86400000) + 1,
          compare: 'off',
        });
        R((x) => x + 1);
      } else {
        if (action === 'disconnect' && !confirm('断开 GA4 连接并停止采集？')) return;
        const token = action === 'connect' ? await file.current?.files?.[0]?.text() : undefined;
        await request('connect', {
          site,
          action,
          confirmed: true,
          provider: 'ga4',
          property,
          token,
          updated: binding.data.updated,
        });
        binding.retry();
        P('');
        V('overview');
      }
    } catch (e) {
      M((e as Error).message);
    } finally {
      B(false);
    }
  }
  if (binding.loading) return <div role="status">正在读取…</div>;
  if (binding.error) return <Problem message={binding.error} retry={binding.retry} />;
  if (!enabled)
    return (
      <div className="panel p20 stack">
        <strong>Google Analytics 4</strong>
        <div className="fine">
          选择当前站点的 GA4 属性及 analytics.readonly 授权文件。连接后每天自动归档。
        </div>
        <div className="row wrap">
          <input
            className="textctl"
            placeholder="GA4 属性 ID"
            value={property}
            onChange={(e) => P(e.target.value)}
          />
          <input aria-label="GA4 只读授权" ref={file} type="file" accept=".json" />
          <Btn disabled={busy || !property} onClick={() => action('connect')}>
            连接 GA4
          </Btn>
        </div>
        {msg}
      </div>
    );
  const all: Obj[] = data.data?.rows || [],
    rows = all.filter((r) =>
      String(r.name + ' ' + (r.opportunity || ''))
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  const keys =
    view === 'events'
      ? ['eventCount', 'totalUsers', 'keyEvents']
      : view === 'funnel'
        ? ['activeUsers', 'funnelStepCompletionRate', 'funnelStepAbandonments']
        : view === 'realtime'
          ? ['activeUsers', 'screenPageViews']
          : [
              ...(view === 'seo' ? ['clicks', 'impressions', 'ctr', 'position', 'opportunity'] : []),
              ...Object.keys(names).slice(0, 15),
            ];
  const series = trend
    ? all.map((r) => ({
        date: r.date,
        now: r[metric],
        before: compare.data?.rows?.find(
          (p: Obj) =>
            Date.parse(p.date) - Date.parse(prev.start_date) === Date.parse(r.date) - Date.parse(start),
        )?.[metric],
      }))
    : [];
  return (
    <div className="stack loose">
      {view !== 'realtime' && <FilterBar basic />}
      <div className="panel p20 stack">
        <div className="headrow">
          <strong>Google Analytics 4</strong>
          <div className="row wrap">
            <Select
              options={views}
              value={view}
              onChange={(v) => {
                V(v);
                Q('');
              }}
            />
            <Btn onClick={() => R((x) => x + 1)}>刷新</Btn>
          </div>
        </div>
        <div className="row wrap fine">
          {link.display} · {data.data?.zone}{' '}
          {['funnel', 'realtime'].includes(view)
            ? '整个属性 · ' + (view === 'realtime' ? '最近 30 分钟' : '按顺序完成步骤的用户')
            : '按站点主机名筛选'}
          <Btn disabled={busy || !data.data} onClick={() => action('collect')}>
            {busy ? '采集中…' : '补采全部历史'}
          </Btn>
          <Btn disabled={busy} onClick={() => action('disconnect')}>
            断开 GA4
          </Btn>
          {msg}
        </div>
        {data.loading ? (
          <div role="status">正在读取…</div>
        ) : data.error ? (
          <Problem message={data.error} retry={data.retry} />
        ) : (
          <>
            {view === 'overview' &&
              (totals.error ? (
                <Problem message={totals.error} retry={totals.retry} />
              ) : (
                <TotalStrip
                  items={['sessions', 'activeUsers', 'screenPageViews', 'keyEvents'].map((k) => [
                    names[k],
                    fmt(k, totals.data?.rows?.[0]?.[k]),
                  ])}
                />
              ))}
            {trend && (
              <>
                <div className="row wrap">
                  <Select
                    value={metric}
                    onChange={T}
                    options={Object.fromEntries(keys.map((k) => [k, names[k]]))}
                  />
                  {view === 'archive' && (
                    <span>
                      {all.length} 天 · {all[0]?.date} — {all.at(-1)?.date}
                    </span>
                  )}
                </div>
                {compare.error && <Problem message={compare.error} retry={compare.retry} />}
                <ResponsiveContainer width="100%" height={245}>
                  <LineChart data={series}>
                    <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#ddd" />
                    <XAxis dataKey="date" tickFormatter={(s) => s.slice(5)} minTickGap={28} />
                    <YAxis width={65} tickFormatter={(v) => fmt(metric, v)} />
                    <Tooltip formatter={(v) => fmt(metric, Number(v))} />
                    <Line dataKey="now" name="本期" stroke="#235bff" strokeWidth={2} dot={false} />
                    <Line dataKey="before" name="对比期" stroke="#8996ae" strokeDasharray="4 4" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </>
            )}
            {view === 'seo' && (
              <div className="fine">
                GSC 网页搜索与 GA4 google / organic
                按落地页路径关联，忽略查询参数。两侧日期时区和归因不同，缺失值显示为 —。
              </div>
            )}
            {view.startsWith('ai') && (
              <div className="fine">仅统计可识别的 AI 来源域名，无法识别的直接访问未计入。</div>
            )}
            <div className="fine">
              联系事件不代表有效询盘。{data.data?.limited ? '存在抽样、阈值或行数限制。' : ''}
            </div>
            <div className="headrow">
              <input
                className="textctl"
                placeholder="搜索名称或建议"
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              <span>{rows.length} 项</span>
              <Export rows={rows} name={'GA4-' + view} />
            </div>
            <Table
              rows={rows}
              cols={[
                { key: 'name', label: trend ? '日期' : views[view], render: (r) => r.date || r.name },
                ...keys.map((key) => ({
                  key,
                  label: names[key],
                  render: (r: Obj) => (key === 'opportunity' ? r[key] : fmt(key, r[key])),
                })),
              ]}
              defaultSort={trend ? 'name' : view === 'funnel' ? '' : keys[0]}
            />
          </>
        )}
      </div>
    </div>
  );
}
