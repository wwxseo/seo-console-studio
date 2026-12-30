'use client';
import React, { useState } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
import { request, useRead, useAsync, useWork, num, fixed, pct, path, domain, day, type Obj } from './data';
import { Btn, Wait, Seg, Select, Table, Export, IconBtn, Input, TotalStrip, Notice, Problem } from './ui';
import { useText } from './i18n';
import { Chart } from './chart';

function useData(provider: string, args: Obj) {
  const w = useWork();
  return useAsync('channel:' + provider + w.site + JSON.stringify(args), () =>
    request('connect', { action: 'data', provider, site: w.site, ...args }),
  );
}
const count = (rows: Obj[], field: string) => rows.reduce((n, t) => n + (+t[field] || 0), 0);
const search = (rows: Obj[], term: string) =>
  term.trim()
    ? rows.filter((r) =>
        Object.values(r).some(
          (v) => typeof v === 'string' && v.toLowerCase().includes(term.trim().toLowerCase()),
        ),
      )
    : rows;
function Actions({ retry }: { retry: () => void }) {
  const w = useWork(),
    tx = useText();
  return (
    <div className="row right">
      <IconBtn title={tx('刷新')} onClick={retry}>
        <RefreshCw />
      </IconBtn>
      {!w.user.reader && (
        <IconBtn title={tx('管理连接')} onClick={() => w.nav({ tab: 'settings_general' })}>
          <Settings />
        </IconBtn>
      )}
    </div>
  );
}
const groups: Obj = { all: '全部', ok: '2xx', redirect: '3xx', missing: '4xx', error: '5xx' };
const channels: Obj = {
  ok: { title: '2xx', color: '#16a085' },
  redirect: { title: '3xx', color: '#4285f4' },
  missing: { title: '4xx', color: '#f59e0b' },
  error: { title: '5xx', color: '#ef4759' },
};
const statusKey = (status: number) =>
  status >= 500 ? 'error' : status >= 400 ? 'missing' : status >= 300 ? 'redirect' : 'ok';
export function Crawler() {
  const tx = useText(),
    w = useWork();
  const [bot, choose] = useState('Googlebot'),
    [n, days] = useState('7'),
    [q, filter] = useState(''),
    [status, pick] = useState('all'),
    [focus, select] = useState('');
  const state = useData('cloudflare', { days: +n, bot });
  const rows = search(state.data?.rows || [], q);
  const set = rows.filter(
    (x) => (!focus || x.date === focus) && (status === 'all' || statusKey(x.status) === status),
  );
  const daily: Obj[] = state.data
    ? Array.from({ length: +n }, (_, i) => {
        const date = day(i - Number(n) + 1, state.data.end);
        const subset = rows.filter((x) => x.date === date);
        return {
          date,
          ...Object.fromEntries(
            Object.keys(channels).map((k) => [
              k,
              state.data.missing.includes(date)
                ? null
                : count(
                    subset.filter((x) => statusKey(x.status) === k),
                    'visits',
                  ),
            ]),
          ),
        };
      })
    : [];
  return (
    <div className="stack">
      <div className="toolsbar wrap">
        <h2>{tx('爬虫日志')}</h2>
        <Select
          value={bot}
          options={Object.fromEntries(
            [
              'all',
              'Googlebot',
              'Bingbot',
              'YandexBot',
              'Baiduspider',
              'GPTBot',
              'OAI-SearchBot',
              'ClaudeBot',
              'Applebot',
              'DuckDuckBot',
              'AhrefsBot',
              'SemrushBot',
              'Bytespider',
            ].map((b) => [b, b === 'all' ? '常见爬虫' : b]),
          )}
          onChange={(v) => {
            select('');
            choose(v);
          }}
        />
        <Seg
          options={[
            ['1', '1 天'],
            ['7', '7 天'],
            ['30', '30 天'],
          ]}
          value={n}
          onChange={(v) => {
            select('');
            days(v);
          }}
        />
        <Actions retry={state.retry} />
      </div>
      <Wait state={state}>
        <div className="stack">
          {(state.data?.missing.length > 0 || state.data?.truncated) && (
            <Notice>
              {tx('部分数据受套餐、抽样或单次返回数量限制。')}
              {state.data?.missing.join('、')}
            </Notice>
          )}
          <section className="panel p20 stack">
            <div className="between wrap">
              <h3>{tx('每日访问次数')}</h3>
              <Seg small options={Object.entries(groups)} value={status} onChange={pick} />
            </div>
            <TotalStrip
              items={[
                [tx('访问次数'), num(count(set, 'visits'))],
                [tx('网址数'), num(new Set(set.map((r) => r.path)).size)],
                [
                  '4xx',
                  num(
                    count(
                      set.filter((x) => statusKey(x.status) === 'missing'),
                      'visits',
                    ),
                  ),
                ],
                [
                  '5xx',
                  num(
                    count(
                      set.filter((x) => statusKey(x.status) === 'error'),
                      'visits',
                    ),
                  ),
                ],
              ]}
            />
            <Chart
              rows={daily}
              height={230}
              keys={status === 'all' ? Object.keys(channels) : [status]}
              custom={channels as any}
              compare={false}
              shared
              onPoint={(r) => select(r.date === focus ? '' : r.date)}
            />
            <small>{tx('按 UTC 自然日汇总，基于 User-Agent 匹配。访问次数可能为抽样估算。')}</small>
          </section>
          <section className="panel">
            <div className="headrow wrap">
              <h3>{tx('访问网址')}</h3>
              {focus && (
                <Btn sm onClick={() => select('')}>
                  {focus} ×
                </Btn>
              )}
              <Input value={q} onChange={filter} placeholder={tx('搜索 URL...')} />
              <div className="right">
                <Export rows={set} name="Cloudflare" small />
              </div>
            </div>
            <Table
              rows={set}
              cols={[
                'date',
                { key: 'bot', label: '爬虫' },
                { key: 'path', w: '40%', label: 'URL', align: 'left' },
                { key: 'status', label: '状态码' },
                { key: 'visits', label: '访问次数' },
              ]}
              defaultSort="visits"
              click={(r) => w.detail('row', { ...r, url: 'https://' + state.data.host + r.path })}
            />
          </section>
        </div>
      </Wait>
    </div>
  );
}
const views: Obj = {
  performance: '商品表现',
  products: '商品诊断',
  priority: 'GSC × GMC',
  prices: '价格竞争力',
  sources: '数据源',
};
const canonical = (url: string) => {
  try {
    const v = new URL(url);
    return v.origin + v.pathname.replace(/\/$/, '');
  } catch {
    return '';
  }
};
export function Merchant() {
  const w = useWork(),
    tx = useText();
  const [view, show] = useState('performance'),
    [n, days] = useState('28'),
    [method, choose] = useState('all'),
    [q, filter] = useState('');
  const state = useData('gmc', { view: view === 'priority' ? 'products' : view, days: +n });
  const gsc = useRead(
    'query_gsc',
    { site_url: w.site, days: +n, dimensions: ['page'], row_limit: 25000 },
    view === 'priority',
  );
  const g = new Map<string, Obj>();
  for (const item of gsc.data?.rows || []) {
    const key = canonical(item.page),
      previous = g.get(key);
    if (previous) {
      previous.clicks += item.clicks;
      previous.impressions += item.impressions;
    } else g.set(key, { ...item });
  }
  let rows: Obj[] = state.data?.rows || [];
  if (view === 'priority')
    rows = rows
      .filter((r) => (r.blocked || r.issues.length) && g.has(canonical(r.url)))
      .map((x) => ({ ...x, ...g.get(canonical(x.url)) }))
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  const visible = search(
    rows.filter(
      (r) =>
        method === 'all' ||
        (view === 'products' ? (method === 'blocked' ? r.blocked : r.issues?.length) : r.method === method),
    ),
    q,
  );
  const uniquePages =
    view === 'priority' ? Array.from(new Map(visible.map((x) => [canonical(x.url), x])).values()) : visible;
  const metrics: [string, string][] =
    view === 'performance' || view === 'priority'
      ? [
          ['点击', num(count(uniquePages, 'clicks'))],
          ['展示', num(count(uniquePages, 'impressions'))],
          [
            'CTR',
            pct(
              count(uniquePages, 'impressions')
                ? (count(uniquePages, 'clicks') * 100) / count(uniquePages, 'impressions')
                : null,
              2,
            ),
          ],
          ['商品', num(visible.length)],
        ]
      : view === 'products'
        ? [
            ['商品', num(rows.length)],
            ['拒登', num(rows.filter((r) => r.blocked).length)],
            ['存在问题', num(rows.filter((r) => r.issues.length).length)],
          ]
        : view === 'prices'
          ? [
              ['商品', num(rows.length)],
              ['高于基准价', num(rows.filter((r) => r.delta > 0).length)],
              ['低于基准价', num(rows.filter((r) => r.delta < 0).length)],
            ]
          : [
              ['数据源', num(rows.length)],
              ['文件', num(rows.filter((x) => x.file).length)],
            ];
  const common = [
    { key: 'id', w: '16%', label: 'ID', align: 'left' as const },
    { key: 'title', label: '商品', w: '28%', align: 'left' as const },
  ];
  const extra: Obj = {
    performance: [
      { key: 'method', label: '营销方式' },
      'clicks',
      'impressions',
      { key: 'ctr', render: (r: Obj) => pct(r.ctr, 2) },
    ],
    products: [
      {
        key: 'blocked',
        label: '拒登',
        render: (r: Obj) => <span className={r.blocked ? 'bad' : ''}>{r.blocked ? tx('是') : tx('否')}</span>,
      },
      { key: 'issue', label: '问题', align: 'left' },
      { key: 'url', label: 'URL', render: (r: Obj) => path(r.url) },
    ],
    priority: [
      { key: 'issue', label: '问题', align: 'left' },
      { key: 'url', label: 'URL', render: (r: Obj) => path(r.url) },
      'clicks',
      'impressions',
      'position',
    ],
    prices: [
      'country',
      { key: 'currency', label: '币种' },
      { key: 'price', label: '价格', render: (r: Obj) => fixed(r.price, 2) },
      { key: 'benchmark', label: '基准价', render: (r: Obj) => fixed(r.benchmark, 2) },
      { key: 'delta', label: '差异', render: (r: Obj) => pct(r.delta) },
    ],
    sources: [
      { key: 'name', w: '26%', label: '数据源', align: 'left' },
      { key: 'method', label: '来源' },
      'country',
      { key: 'status', label: '状态' },
      { key: 'total', label: '商品' },
      { key: 'errors', label: '问题' },
      { key: 'updated', label: '最近更新' },
    ],
  };
  return (
    <div className="stack">
      <div className="toolsbar wrap">
        <h2>Merchant Center</h2>
        <Select
          value={view}
          options={views}
          onChange={(v) => {
            show(v);
            choose('all');
            filter('');
          }}
        />
        {['performance', 'priority'].includes(view) && (
          <Seg value={n} options={['7', '28', '30', '90'].map((x) => [x, x + ' 天'])} onChange={days} />
        )}
        <Actions
          retry={() => {
            state.retry();
            if (view === 'priority') gsc.retry();
          }}
        />
      </div>
      <Wait state={state}>
        <div className="stack">
          {(state.data?.truncated || (view === 'priority' && gsc.data?.has_more)) && (
            <Notice>{tx('存在更多记录，当前结果仅覆盖已返回的商品或页面。')}</Notice>
          )}
          {view === 'priority' && (
            <small>
              {tx('优先显示有拒登或其他商品问题，且在 GSC 获得过展示的网址，按自然搜索点击排序。')}
            </small>
          )}
          {view === 'priority' && gsc.error && <Problem message={gsc.error} retry={gsc.retry} />}
          <div className="panel p16">
            <TotalStrip items={metrics} />
          </div>
          <section className="panel">
            <div className="headrow wrap">
              <h3>{tx(views[view])}</h3>
              <Input value={q} onChange={filter} />
              {view === 'performance' && (
                <Select
                  value={method}
                  options={{
                    all: '全部',
                    ORGANIC: '免费商品列表',
                    ADS: '购物广告',
                    ...Object.fromEntries(
                      [...new Set(rows.map((r) => r.method))]
                        .filter((k) => k && !['ADS', 'ORGANIC'].includes(k))
                        .map((k) => [k, k]),
                    ),
                  }}
                  onChange={choose}
                />
              )}
              {view === 'products' && (
                <Select
                  value={method}
                  options={{ all: '全部', blocked: '拒登', any: '存在问题' }}
                  onChange={choose}
                />
              )}
              <div className="right">
                <Export small rows={visible} name={'GMC-' + view} />
              </div>
            </div>
            <Table
              rows={visible}
              cols={[...(view === 'sources' ? [] : common), ...extra[view]]}
              click={(r) => w.detail('row', r)}
            />
          </section>
        </div>
      </Wait>
    </div>
  );
}
