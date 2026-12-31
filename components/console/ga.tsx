'use client';
import { useEffect, useRef, useState } from 'react';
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
const detailOptions: Record<string, string> = {
  overview: '每日汇总',
  ...Object.fromEntries(Object.entries(views).filter(([k]) => !['overview', 'archive'].includes(k))),
  seo: 'Google 自然搜索落地页',
  realtime: '实时快照',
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
  const [coverage, C] = useState<string[]>([]);
  const [detail, D] = useState('overview');
  const history = view === 'archive' && detail !== 'overview';
  const mode = history ? detail : view;
  const file = useRef<HTMLInputElement>(null);
  const binding = useAsync('ga-bind' + site, () => request('connect', { site, action: 'list' }));
  const link = binding.data?.providers?.ga4;
  const end = w.end || day(-2),
    start = w.start || day(1 - w.days, end),
    prev = previous(w, end);
  useEffect(() => C([]), [start, end]);
  const enabled = !!link?.connected;
  const trend = !history && ['overview', 'archive'].includes(view);
  const read = (view: string, dates: Obj) => request('ga4', { site_url: site, view, ...dates });
  const dates = { start_date: start, end_date: end };
  const id = JSON.stringify([site, binding.data?.updated, view, detail, dates, rev]);
  const data = useAsync(
    id,
    async () => {
      if (!history) return read(view, dates);
      const result = await read(view, { ...dates, detail });
      while (result.limited) {
        const page = await read(view, { ...dates, detail, offset: result.rows.length });
        if (!page.rows.length || page.count !== result.count) throw Error('归档已更新，请刷新');
        result.rows.push(...page.rows);
        result.limited = page.limited;
      }
      return result;
    },
    enabled,
  );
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
      if (action === 'check') {
        C([]);
        const result: string[] = [];
        for (const [key, label] of Object.entries(detailOptions)) {
          if (key === 'overview') continue;
          const r = await read('archive', { ...dates, detail: key, summary: true });
          result.push(
            label +
              '　' +
              r.covered +
              ' 天 · ' +
              r.count +
              ' 条 · 空结果 ' +
              r.empty +
              ' 天 · 缺失 ' +
              r.missing.length +
              ' 天',
          );
          C([...result]);
        }
      } else if (action === 'collect') {
        C([]);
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
        let failures = 0,
          done = 0;
        const jobs: { detail: string; start_date: string; end_date: string }[] = [];
        for (const key of Object.keys(detailOptions).filter((k) => !['realtime', 'overview'].includes(k))) {
          for (let start = data.data.first; start <= day(-1);) {
            const monthEnd = day(-1, day(32, start.slice(0, 7) + '-01').slice(0, 7) + '-01');
            const end = [day(-1), monthEnd, key === 'funnel' ? day(6, start) : monthEnd].sort()[0];
            jobs.push({ detail: key, start_date: start, end_date: end });
            start = day(1, end);
          }
        }
        async function worker(queue: typeof jobs) {
          for (;;) {
            const j = queue.shift();
            if (!j) return;
            try {
              const r = await request('ga4', {
                site_url: site,
                action: 'backfillDetail',
                confirmed: true,
                ...j,
              });
              if (r.kept) failures++;
            } catch {
              failures++;
            }
            done++;
            M('明细补采 ' + done + ' / ' + total + ' · 待复查 ' + failures);
          }
        }
        const total = jobs.length;
        // Keep all chunks for a single dimension in order to avoid concurrent monthly writes.
        await Promise.all(
          [0, 1].map((n) =>
            worker(jobs.filter((j) => Object.keys(detailOptions).indexOf(j.detail) % 2 === n)),
          ),
        );
        D('overview');
        M(
          '汇总 ' +
            n +
            ' 天 · 明细批次 ' +
            done +
            ' · 待复查 ' +
            failures +
            (failures ? '，可再次补采缺失日期' : ''),
        );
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
    mode === 'events'
      ? ['eventCount', 'totalUsers', 'keyEvents']
      : mode === 'funnel'
        ? ['activeUsers', 'funnelStepCompletionRate', 'funnelStepAbandonments']
        : mode === 'realtime'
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
              disabled={busy}
              options={views}
              value={view}
              onChange={(v) => {
                C([]);
                V(v);
                Q('');
              }}
            />
            {view === 'archive' && (
              <Select
                aria-label="归档维度"
                options={detailOptions}
                disabled={busy}
                value={detail}
                onChange={(v) => {
                  D(v);
                  if (v === 'realtime' && end < day(0))
                    w.nav({ start: day(-27), end: day(0), days: 28, compare: 'off' });
                  Q('');
                }}
              />
            )}
            <Btn onClick={() => R((x) => x + 1)}>刷新</Btn>
          </div>
        </div>
        <div className="row wrap fine">
          {link.display} · {data.data?.zone}{' '}
          {['funnel', 'realtime'].includes(mode)
            ? '整个属性 · ' + (mode === 'realtime' ? '最近 30 分钟' : '按顺序完成步骤的用户')
            : '按站点主机名筛选'}
          {view === 'archive' && (
            <Btn disabled={busy} onClick={() => action('check')}>
              核对明细覆盖
            </Btn>
          )}
          <Btn disabled={busy || !data.data} onClick={() => action('collect')}>
            {busy ? '采集中…' : '补采全部历史'}
          </Btn>
          <Btn disabled={busy} onClick={() => action('disconnect')}>
            断开 GA4
          </Btn>
          {msg}
        </div>
        {coverage.length > 0 && (
          <div className="fine">
            {coverage.map((x) => (
              <div key={x}>{x}</div>
            ))}
          </div>
        )}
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
            {history && (
              <div className="fine">
                已归档 {data.data.covered} 天 · {data.data.count} 条 · 无记录 {data.data.empty} 天 · 缺失{' '}
                {data.data.missing.length} 天{' '}
                {data.data.missing.length > 0 && (
                  <details>
                    <summary>查看缺失日期</summary>
                    {data.data.missing.join(' · ')}
                  </details>
                )}
                {detail === 'realtime'
                  ? '每天采集时最近 30 分钟，时间为 UTC。'
                  : detail === 'funnel'
                    ? '每天独立计算封闭漏斗。'
                    : '逐日数据，跨天用户及会话请查看区间报表。'}
              </div>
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
              <Export rows={rows} name={'GA4-' + mode} />
            </div>
            <Table
              rows={rows}
              cols={[
                ...(history
                  ? [
                      { key: 'date', label: '日期' },
                      ...(detail === 'realtime' ? [{ key: 'captured', label: '采集时间 UTC' }] : []),
                    ]
                  : []),
                {
                  key: 'name',
                  label: trend ? '日期' : history ? detailOptions[detail] : views[view],
                  render: (r) => (trend ? r.date : r.name),
                },
                ...keys.map((key) => ({
                  key,
                  label: names[key],
                  render: (r: Obj) => (key === 'opportunity' ? r[key] : fmt(key, r[key])),
                })),
              ]}
              defaultSort={history ? 'date' : trend ? 'name' : mode === 'funnel' ? '' : keys[0]}
            />
          </>
        )}
      </div>
    </div>
  );
}
