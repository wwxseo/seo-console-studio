import React, { useState, useMemo } from 'react';
import { activeAccount, grantId, loadData, useAsync, useWork, byDay, type Obj } from './data';
import { readRows } from './more-insights';
import { candidates, locale, market, diagnose } from './diagnose';
import { Wait } from './ui';

export function useScreen(summary: Obj, minimum: number) {
  const w = useWork(),
    skip = !!w.profile.locale,
    scoped = !!w.profile.sitemapOnly;
  const args = { site_url: w.site, search_type: w.type, days: 90 };
  const key = JSON.stringify([
    activeAccount(),
    grantId(),
    w.user.email,
    args,
    skip,
    scoped,
    scoped ? minimum : 0,
  ]);
  const state = useAsync(
    key,
    async () => {
      const raw: Obj[] = [],
        totals = new Map<string, Obj>();
      const complete = await readRows({ ...args, dimensions: ['query', 'page'] }, (rows) => {
        for (const { query, page, impressions, position, clicks } of rows)
          raw.push({ query, page, impressions, position, clicks });
      });
      const matched = await readRows({ ...args, dimensions: ['query'] }, (rows) => {
        for (const r of rows) totals.set(r.query, r);
      });
      return { raw, totals, partial: !complete || !matched };
    },
    !scoped || !!summary,
    !grantId(),
  );
  const rows = useMemo(() => {
    if (!state.data || (scoped && !summary)) return [];
    const allowed = scoped
      ? new Map<string, Set<string>>(
          summary.queries.map((q: Obj) => [q.query, new Set(q.pages.map((p: Obj) => p.url))]),
        )
      : undefined;
    return candidates(w.site, skip, state.data.raw, minimum, allowed).map((r): Obj => {
      const t = state.data.totals.get(r.query);
      const langs = new Set(r.pages.map((p: Obj) => locale(p.url, w.site)));
      const mixed =
        r.pages.some((p: Obj) => p.type === 'product') && r.pages.some((p: Obj) => p.type === 'article');
      return {
        ...r,
        total_clicks: t?.clicks ?? null,
        total_impressions: t?.impressions ?? null,
        avg_position: t?.position ?? null,
        potential: langs.size > 1 ? '多语言' : mixed ? '可能互补' : r.fragment ? '已排除锚点' : '待诊断',
      };
    });
  }, [state.data, summary, minimum, skip, w.site, scoped]);
  return {
    rows,
    state,
    partial: scoped || !!state.data?.partial || rows.some((r) => r.total_impressions == null),
  };
}

export function Diagnosis({ row, colors }: { row: Obj; colors: string[] }) {
  const w = useWork(),
    query = row.query;
  const args = {
    site_url: w.site,
    days: 90,
    search_type: w.type,
    dimension_filter_groups: [{ filters: [{ dimension: 'query', operator: 'equals', expression: query }] }],
  };
  const key = JSON.stringify([activeAccount(), w.user.email, grantId(), args]);
  const state = useAsync(
    key,
    async () => {
      const slices = await Promise.all(
        [
          ['page', 'country', 'device', 'date'],
          ['country', 'device', 'date'],
        ].map((dimensions) => loadData('query_gsc', { ...args, dimensions, row_limit: 25000 })),
      );
      if (
        slices.some(
          (x) =>
            !x.end_date ||
            !x.start_date ||
            x.end_date !== slices[0].end_date ||
            x.start_date !== slices[0].start_date,
        )
      )
        throw Error('统计日期不一致，请重试');
      return {
        pages: slices[0].rows.filter((x: Obj) => !x.page.includes('#')),
        totals: slices[1].rows,
        dates: byDay([], slices[0].start_date, slices[0].end_date),
        partial: slices.some((x) => x.has_more || x.truncated),
      };
    },
    true,
    !grantId(),
  );
  return (
    <tr className="dx">
      <td colSpan={7}>
        <Wait state={state}>
          {state.data && (
            <Panel key={key} row={row} data={state.data} colors={colors} pref={'seo-target:' + key} />
          )}
        </Wait>
      </td>
    </tr>
  );
}

function Panel({ row, data, colors, pref }: { row: Obj; data: Obj; colors: string[]; pref: string }) {
  const w = useWork(),
    pages: Obj[] = row.pages;
  const [saved, save] = useState(() => {
    try {
      return grantId() ? '' : localStorage.getItem(pref) || '';
    } catch {
      return '';
    }
  });
  const [warning, warn] = useState(false);
  const target = pages.find((p) => p.url === saved)?.url || pages[0].url;
  const lang = locale(target, w.site);
  const peers = pages.filter((p) => locale(p.url, w.site) === lang);
  const [second, pick] = useState(''),
    options = peers.filter((p) => p.url !== target);
  const other = options.find((p) => p.url === second) || options[0];
  const selection = peers.filter((p) => p.url === target || p === other);
  const [choice, choose] = useState(''),
    [metric, set] = useState('position'),
    [spot, hover] = useState<number | null>(null);
  const markets = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of data.totals)
      if (x.country && x.device) m.set(market(x), (m.get(market(x)) || 0) + x.impressions);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const region = markets.some(([name]) => choice === name) ? choice : markets[0]?.[0];
  const days = useMemo(() => {
    const map = new Map<string, Map<string, Obj>>();
    for (const x of data.pages)
      if (market(x) === region) {
        if (!map.has(x.date)) map.set(x.date, new Map());
        map.get(x.date)!.set(x.page, x);
      }
    return data.dates.map((d: Obj) => ({ date: d.date, pages: map.get(d.date) })) as Obj[];
  }, [region, data]);
  const result = diagnose(
    days,
    selection,
    data.totals.filter((x: Obj) => market(x) === region),
    target,
    data.partial,
  );
  const metrics: Record<string, string> = {
    position: '排名',
    clicks: '点击',
    impressions: '展示',
    ctr: 'CTR',
  };
  const series = selection.map((p) =>
    days.map((d) => {
      const x = d.pages?.get(p.url);
      return !x || !x.impressions
        ? null
        : metric === 'ctr'
          ? (100 * x.clicks) / x.impressions
          : (x[metric] ?? null);
    }),
  );
  const max = Math.max(1, ...series.flat().filter(Number.isFinite));
  const X = (i: number) => (i * 800) / Math.max(1, days.length - 1);
  const Y = (v: number) => 6 + 104 * (metric === 'position' ? (v - 1) / Math.max(1, max - 1) : 1 - v / max);
  const label = (p: Obj) =>
    locale(p.url, w.site) +
    ' · ' +
    (w.site.startsWith('sc-domain:') ? new URL(p.url).hostname : '') +
    new URL(p.url).pathname +
    new URL(p.url).search;
  const color = (p: Obj) => colors[pages.indexOf(p) % colors.length];
  return (
    <section>
      <div className="row">
        <strong>分市场诊断</strong>
        <select aria-label="国家与设备" value={region || ''} onChange={(e) => choose(e.target.value)}>
          {markets.map(([name, n]) => (
            <option key={name} value={name}>
              {name} · {n} 展示
            </option>
          ))}
        </select>
        <b>{!other ? '不同语言 · 分开分析' : result.risk}</b>
        <span className="fine">
          {data.partial ? '读取不完整' : result.enough ? '样本达标' : '样本不足'} ·
          语言按网址推断，意图按目录初筛
        </span>
      </div>
      <label>
        主目标页
        <select
          disabled={!!grantId()}
          value={target}
          onChange={(e) => {
            try {
              localStorage.setItem(pref, e.target.value);
              save(e.target.value);
              warn(false);
            } catch {
              warn(true);
            }
          }}
        >
          {pages.map((p) => (
            <option key={p.url} value={p.url}>
              {label(p)}
            </option>
          ))}
        </select>
        <small>
          {warning
            ? '保存失败'
            : saved === target
              ? '已保存在本浏览器'
              : saved
                ? '原目标未入选，暂按展示排序'
                : '默认按展示排序'}
        </small>
      </label>
      {other && (
        <label>
          对比页面
          <select value={other.url} onChange={(e) => pick(e.target.value)}>
            {options.map((p) => (
              <option key={p.url} value={p.url}>
                {label(p)}
              </option>
            ))}
          </select>
        </label>
      )}
      {peers.length < pages.length && (
        <p className="fine">已隔离 {pages.length - peers.length} 个其他语言版本，切换目标页可查看。</p>
      )}
      <div className="row">
        {Object.entries(metrics).map(([k, v]) => (
          <button
            key={k}
            className={metric === k ? 'pill' : ''}
            aria-pressed={metric === k}
            onClick={() => set(k)}
          >
            {v}
          </button>
        ))}
        <small>{spot === null ? '悬停查看每日数据，空白表示缺少记录' : days[spot]?.date}</small>
      </div>
      {selection.map((p, j) => (
        <div key={p.url} className="sensitive">
          <span style={{ color: color(p) }}>● </span>
          {label(p)}　
          <b>
            {spot !== null && series[j][spot] != null
              ? series[j][spot].toFixed(metric === 'ctr' ? 2 : metric === 'position' ? 1 : 0) +
                (metric === 'ctr' ? '%' : '')
              : '—'}
          </b>
        </div>
      ))}
      <svg
        viewBox="0 0 800 116"
        preserveAspectRatio="none"
        style={{ width: '100%', height: 142 }}
        role="img"
        aria-label={metrics[metric] + '每日走势'}
        onMouseLeave={() => hover(null)}
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          hover(
            Math.max(
              0,
              Math.min(days.length - 1, Math.round(((e.clientX - b.left) * (days.length - 1)) / b.width)),
            ),
          );
        }}
      >
        {[6, 58, 110].map((y) => (
          <path key={y} d={'M0 ' + y + 'H800'} stroke="currentColor" opacity=".1" />
        ))}
        {series.map((values, j) => (
          <g key={j} fill={color(selection[j])}>
            <path
              stroke={color(selection[j])}
              fill="none"
              strokeWidth="1.7"
              d={values
                .map((v, i) => (v == null ? '' : (values[i - 1] == null ? 'M' : 'L') + X(i) + ' ' + Y(v)))
                .join(' ')}
            />
            {values.map((v, i) =>
              v == null ? null : <circle key={i} cx={X(i)} cy={Y(v)} r={spot === i ? 4 : 2} />,
            )}
          </g>
        ))}
        {spot !== null && <path stroke="currentColor" opacity=".35" d={'M' + X(spot) + ' 0v116'} />}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <small>{days[0]?.date}</small>
        <small>
          {metrics[metric]} · {metric === 'position' ? '第 1 名在上' : '从 0 起'} · 最大值 {max.toFixed(1)}
          {metric === 'ctr' ? '%' : ''}
        </small>
        <small>{days.at(-1)?.date}</small>
      </div>
      {other && (
        <p>
          同日各至少 3 次展示 {result.seen} 天 · 连续可比 {result.pairs} 对 · 有效换主 {result.changes ?? '—'}{' '}
          次 · 目标页落后天数（前 28 天 / 近 28 天） {result.prior} / {result.behind} 天
        </p>
      )}
      <p>
        关键词点击（前 28 天 / 近 28 天） {result.m ? result.old : '—'} / {result.n ? result.now : '—'}　展示{' '}
        {result.m || '—'} / {result.n || '—'}　<b>点击提升参考 {result.gain}</b>
      </p>
      <p className="fine">
        仅高风险且样本达标时，用前 62 天同词、同市场、同设备、相近排名的历史点击率区间推算近 28 天差额（基准{' '}
        {result.k} 次展示）。估算可信度{' '}
        {result.gain === '—' ? '不足' : result.k >= 1000 && result.n >= 500 ? '较高' : '一般'}
        ，不代表实际损失。
        {result.risk === '高风险待核实'
          ? '请核实搜索意图、标题和内链，勿直接合并。'
          : '建议保留页面，继续观察。'}
      </p>
    </section>
  );
}
