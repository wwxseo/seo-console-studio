import { useState, useEffect } from 'react';
import type { Obj } from './data';
import { SourceIcon } from './visitor-icons';
type Row = { key: string; label: string; n: number; contacts?: number; info?: string };
type Input = {
  data: Obj;
  rows: Row[];
  mode: number;
  contactPick?: (r: Row) => void;
  table?: boolean;
  pick: (r: Row) => void;
  active?: string;
  filters?: Obj;
  drill?: (o: Obj) => void;
  metrics?: string[][];
  value?: (r: Obj, k: string) => string;
};
const blue = '#3974df',
  green = '#119369';
const colors = [blue, '#8961d0', '#d88a28', '#088c91', green, '#ce567d', '#788ba8', '#487fa1'];
const sourceColor = (i: number) => colors[i] ?? 'hsl(' + Math.round((i * 137.508) % 360) + ' 58% 49%)';
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(2) + '%' : '—');
const display = (r: Obj, k: string) =>
  !r?.sessions
    ? '无记录'
    : (k === 'wa_clicks' && r.wa_minimum ? '≥' : '') + r[k] + (k === 'contact_pct' ? '%' : '');
const choices: Record<string, string> = {
  sessions: '会话',
  views: '浏览量',
  high_intent: '高意向',
  wa_clicks: 'WhatsApp 点击',
  contacts: '联系会话',
  contact_pct: '联系率',
};
function Tabs({
  items,
  current,
  set,
}: {
  items: Record<string, string>;
  current: string;
  set: (k: string) => void;
}) {
  return (
    <div className="row wrap">
      {Object.entries(items).map(([k, t]) => (
        <button type="button" key={k} aria-pressed={current === k} onClick={() => set(k)}>
          {t}
        </button>
      ))}
    </div>
  );
}
function Sources({ data: d, rows, pick, active, contactPick, table }: Input) {
  const [ring, toggle] = useState(false);
  const [sort, order] = useState('sessions');
  const list = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) =>
      sort === 'contacts' ? (b.r.contacts || 0) - (a.r.contacts || 0) || b.r.n - a.r.n : b.r.n - a.r.n,
    );
  const [hover, set] = useState('');
  const selected = hover || active?.replace(/^contact:source:/, 'source:');
  const hint = (r: Row) =>
    [
      r.label,
      r.n + ' 会话',
      pct(r.n, d.total.sessions),
      r.info,
      '联系 ' + r.contacts + ' 会话',
      '联系率 ' + pct(r.contacts || 0, r.n),
    ]
      .filter(Boolean)
      .join(' · ');
  const show = rows.find((r) => r.key === selected);
  return (
    <>
      <div className="vi-tools">
        <Tabs items={{ sessions: '按会话量', contacts: '按联系会话' }} current={sort} set={order} />
        {!table && (
          <button type="button" aria-pressed={ring} onClick={() => toggle(!ring)}>
            {ring ? '收起双环图' : '查看双环图'}
          </button>
        )}
      </div>
      {ring && !table && (
        <>
          <div className="va-rings">
            {['会话', '联系会话'].map((title, j) => {
              const total = j ? d.total.contacts : d.total.sessions;
              const amount = (r: Row) => (j ? r.contacts || 0 : r.n);
              let start = 0;
              return (
                <div key={title} className="va-ring">
                  <svg viewBox="0 0 128 128" aria-hidden="true">
                    <circle cx="64" cy="64" r="51" fill="none" stroke="#8395af24" strokeWidth="15" />
                    {rows.map((r, i) => {
                      const n = amount(r);
                      if (!n || !total) return null;
                      const length = (100 * n) / total,
                        offset = start;
                      start += length;
                      return (
                        <circle
                          key={r.key}
                          cx="64"
                          cy="64"
                          r="51"
                          pathLength="100"
                          transform="rotate(-90 64 64)"
                          fill="none"
                          stroke={sourceColor(i)}
                          strokeWidth={selected === r.key ? 19 : 15}
                          strokeDasharray={length + ' ' + (100 - length)}
                          strokeDashoffset={-offset}
                          opacity={show && r.key !== selected ? 0.22 : 1}
                          onMouseEnter={() => set(r.key)}
                          onMouseLeave={() => set('')}
                          onClick={() => (j && contactPick ? contactPick : pick)(r)}
                        >
                          <title>{hint(r)}</title>
                        </circle>
                      );
                    })}
                  </svg>
                  <div>
                    <b>{show ? amount(show) : total}</b>
                    {show ? pct(amount(show), total) : title}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="fine va-note">
            {show
              ? hint(show)
              : '左环为会话，右环为联系会话。相同颜色对应同一来源，灰色为无数据或当前页以外的来源。'}
          </p>
        </>
      )}
      <div className="vi-sources">
        <div className="vi-src-head fine">
          <span>进站来源</span>
          <span>会话</span>
          <span>流量占比</span>
          <span>联系会话</span>
          <span>联系率</span>
        </div>
        {list.map(({ r, i }) => (
          <div
            key={r.key}
            className="vi-src"
            data-on={selected === r.key}
            onMouseEnter={() => set(r.key)}
            onMouseLeave={() => set('')}
          >
            <button
              type="button"
              title={hint(r)}
              aria-pressed={active === r.key}
              onFocus={() => set(r.key)}
              onBlur={() => set('')}
              onClick={() => pick(r)}
            >
              <span className="vi-channel">
                <SourceIcon source={r.label} />
                {r.label}
              </span>
              {!table && (
                <i className="va-meter">
                  <i
                    style={{ width: pct(r.n, d.total.sessions), background: ring ? sourceColor(i) : blue }}
                  />
                </i>
              )}
              <span>{r.n}</span>
              <span>{pct(r.n, d.total.sessions)}</span>
            </button>
            <button
              type="button"
              disabled={!r.contacts || !contactPick}
              className="vi-contact"
              aria-pressed={active === 'contact:' + r.key}
              aria-label={r.label + ' · 联系会话 ' + (r.contacts || 0)}
              onClick={() => contactPick?.(r)}
            >
              {r.contacts || 0}
            </button>
            <span>
              {r.n < 10 && <small title="少于 10 条会话">样本少</small>} {pct(r.contacts || 0, r.n)}
            </span>
            {table && <small className="fine">{r.info}</small>}
          </div>
        ))}
      </div>
      <p className="fine">
        联系率 = 该来源的联系会话 ÷ 该来源的全部会话。少于 10
        条会话时，建议结合数量判断。点联系会话数查看明细。
      </p>
    </>
  );
}
function Regions({ data: d, rows, pick, filters }: Input) {
  const [layer, set] = useState('sessions'),
    [map, save] = useState<string[][]>([]),
    [hover, focus] = useState('');
  const city = !!filters?.country;
  useEffect(() => {
    if (!city)
      fetch('/visitor-world.json')
        .then((r) => r.json())
        .then((x) => {
          if (Array.isArray(x)) save(x);
        })
        .catch(() => {});
  }, [city]);
  const values = rows.map((r, i) => ({ ...r, count: d.rows[i][layer] as number }));
  const max = Math.max(1, ...values.map((r) => r.count));
  const fill = layer === 'contacts' ? green : layer === 'sessions' ? blue : '#cf8520';
  const selected = values.find((r) => r.key === hover);
  const hint = (r: (typeof values)[number]) =>
    r.label +
    ' · ' +
    r.n +
    ' 会话 · ' +
    r.info +
    ' · 联系 ' +
    r.contacts +
    ' · 联系率 ' +
    pct(r.contacts || 0, r.n);
  return (
    <>
      <Tabs
        items={{ sessions: '会话', high_intent: '高意向', contacts: '联系会话' }}
        current={layer}
        set={set}
      />
      {!city && map.length > 0 && (
        <svg className="vc-map" viewBox="0 0 800 365">
          {map.map(([code, path], i) => {
            const r = values.find((x) => x.key === code);
            return (
              <path
                key={i}
                d={path}
                stroke="white"
                strokeWidth=".45"
                className={r ? 'vc-land' : ''}
                fill={r?.count ? fill : '#98a8bf'}
                fillOpacity={r?.count ? 0.3 + 0.7 * Math.sqrt(r.count / max) : 0.22}
                opacity={selected && selected.key !== code ? 0.38 : 1}
                onMouseEnter={() => focus(r?.key || '')}
                onMouseLeave={() => focus('')}
                onClick={r ? () => pick(r) : undefined}
              >
                <title>{r ? hint(r) : code}</title>
              </path>
            );
          })}
        </svg>
      )}
      <p className="fine va-note">
        {selected
          ? hint(selected)
          : city
            ? '点击城市查看会话。'
            : '当前页国家 · 少于 10 个会话标为样本少。颜色越深，' +
              choices[layer] +
              '越多。未绘制地区见排名。点击国家查看城市。底图 Natural Earth'}
      </p>
      {values
        .sort((a, b) => b.count - a.count)
        .map((r) => (
          <button
            type="button"
            key={r.key}
            className="va-line"
            data-lit={r.key === hover}
            title={hint(r)}
            onMouseEnter={() => focus(r.key)}
            onMouseLeave={() => focus('')}
            onClick={() => pick(r)}
          >
            <span>
              {r.label} {r.n < 10 && <small>样本少</small>}
            </span>
            <i className="va-meter">
              <i style={{ background: fill, width: pct(r.count, max) }} />
            </i>
            <span>
              {choices[layer]} {r.count}
            </span>
            <strong>联系率 {pct(r.contacts || 0, r.n)}</strong>
          </button>
        ))}
    </>
  );
}
function pageName(path: string) {
  const parts = path.split('/').filter(Boolean);
  const lang = /^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0] || '') ? parts.shift()!.toUpperCase() + ' · ' : '';
  const type = (
    { products: '产品', collections: '系列', pages: '页面', blogs: '博客' } as Record<string, string>
  )[parts[0]];
  const name = (parts.at(-1) || '首页').replace(/-/g, ' ').replace(/\b[a-z]/g, (x) => x.toUpperCase());
  return (
    <span>
      <small>
        {lang}
        {typeof type === 'string' ? type + ' · ' : ''}
      </small>
      {name}
    </span>
  );
}
function Landing({ rows, pick, active }: Input) {
  const [tab, set] = useState('rank'),
    [hover, focus] = useState('');
  const points = rows.map((r) => ({ ...r, c: r.contacts || 0, y: (100 * (r.contacts || 0)) / r.n }));
  const max = Math.max(1, ...points.map((p) => p.n)),
    peak = Math.max(1, ...points.map((p) => p.y));
  const selected = points.find((r) => r.key === (hover || active));
  const hint = (r: (typeof points)[number]) =>
    [r.label, r.n + ' 会话', r.info, '联系 ' + r.c + ' · ' + pct(r.c, r.n), r.n < 10 ? '样本少' : '']
      .filter(Boolean)
      .join(' · ');
  const groups = new Map<string, typeof points>();
  for (const p of points) {
    const key = p.n + '-' + p.c;
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  const [group, choose] = useState('');
  const subset = tab === 'plot' ? groups.get(group) : null;
  return (
    <>
      <Tabs items={{ rank: '页面排名', plot: '转化散点图' }} current={tab} set={set} />
      {tab === 'plot' && !points.some((p) => p.c) && (
        <p role="status">当前列表没有联系记录。可扩大展示范围或查看页面排名。</p>
      )}
      {tab === 'plot' && points.some((p) => p.c > 0) && (
        <>
          <div className="vc-scroll">
            <svg className="va-plot" viewBox="0 0 780 246">
              {[0, 0.5, 1].map((v) => (
                <g key={v}>
                  <path d={'M70 ' + (202 - 174 * v) + 'h670'} stroke="currentColor" opacity=".13" />
                  <text x="60" y={207 - 174 * v} textAnchor="end">
                    {+(v * peak).toFixed(2)}%
                  </text>
                </g>
              ))}
              <text x="70" y="229">
                0
              </text>
              <text x="405" y="229" textAnchor="middle">
                进站会话
              </text>
              <text x="740" y="229" textAnchor="end">
                {max}
              </text>
              {[...groups].map(([key, list]) => {
                const p = list[0],
                  x = 70 + (670 * p.n) / max,
                  y = 202 - (174 * p.y) / peak;
                const click = () => (list.length === 1 ? pick(p) : choose(group === key ? '' : key));
                const title =
                  list.length === 1
                    ? hint(p)
                    : list.length + ' 个页面各有 ' + p.n + ' 会话、' + p.c + ' 联系会话，点击查看';
                return (
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={title}
                    key={key}
                    onClick={click}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        click();
                      }
                    }}
                    onMouseEnter={() => focus(list.length === 1 ? p.key : '')}
                    onMouseLeave={() => focus('')}
                  >
                    <title>{title}</title>
                    <circle
                      cx={x}
                      cy={y}
                      r={Math.min(19, 6 + 4 * Math.sqrt(p.c))}
                      fill={p.c ? green : blue}
                      fillOpacity={p.n < 10 ? 0.45 : 0.8}
                      stroke={
                        list.some((q) => q.key === selected?.key) || group === key
                          ? 'currentColor'
                          : 'transparent'
                      }
                    />
                    {list.length > 1 && (
                      <text x={x > 660 ? x - 22 : x + 22} y={y + 4} textAnchor={x > 660 ? 'end' : 'start'}>
                        {list.length} 页
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="fine">
            纵轴为联系率，气泡大小表示单页联系会话数。浅色表示不足 10 个会话。重合点可点击展开页面。
          </p>
          {subset && (
            <button type="button" onClick={() => choose('')}>
              显示全部页面
            </button>
          )}
        </>
      )}
      <p className="fine va-note">
        {selected ? hint(selected) : '仅展示当前列表，少于 10 个会话标为样本少，联系率仅供参考。'}
      </p>
      {(subset || points).map((r) => (
        <button
          className="va-line"
          type="button"
          key={r.key}
          title={hint(r)}
          aria-pressed={active === r.key}
          data-lit={hover === r.key}
          onMouseEnter={() => focus(r.key)}
          onMouseLeave={() => focus('')}
          onClick={() => pick(r)}
        >
          {pageName(r.label)}
          <i className="va-meter">
            <i style={{ width: pct(r.n, max) }} />
          </i>
          <span>
            {r.n} 会话 {r.n < 10 && <small>样本少</small>}
          </span>
          <strong>
            联系 {r.c} · {pct(r.c, r.n)}
          </strong>
        </button>
      ))}
    </>
  );
}
function Trend({ data: d, drill }: Input) {
  const [keys, set] = useState(['sessions', 'contacts']),
    [idx, focus] = useState(-1);
  const [period, setPeriod] = useState('current');
  const periods: Obj[][] = [d.rows, ...(d.previous ? [d.previous.daily] : [])];
  const count = d.rows.length,
    width = Math.max(800, count * 17 + 110);
  const max =
    2 *
    Math.ceil(
      Math.max(
        1,
        ...periods.flatMap((rows) =>
          rows.flatMap((r) => keys.filter((k) => k !== 'contact_pct').map((k) => r[k] || 0)),
        ),
      ) / 2,
    );
  const step = (width - 110) / Math.max(1, count - 1);
  const x = (i: number) => (count === 1 ? width / 2 : 55 + i * step);
  const y = (r: Obj, k: string) => 206 - (180 * r[k]) / (k === 'contact_pct' ? 100 : max);
  const summary = (r: Obj) =>
    r.key +
    ' · ' +
    (r.sessions
      ? Object.entries(choices)
          .map(([k, v]) => v + ' ' + display(r, k))
          .join(' · ')
      : '无匹配记录');
  return (
    <>
      <div className="row wrap">
        {Object.entries(choices).map(([k, v], i) => (
          <button
            type="button"
            key={k}
            aria-pressed={keys.includes(k)}
            onClick={() =>
              set(keys.includes(k) ? (keys.length === 1 ? keys : keys.filter((t) => t !== k)) : [...keys, k])
            }
          >
            <i className="va-dot" style={{ background: colors[i] }} />
            {v}
          </button>
        ))}
      </div>
      {d.previous?.days_with_records > 0 && (
        <Tabs
          current={period}
          set={setPeriod}
          items={{ current: '点击查看本期', previous: '点击查看上期' }}
        />
      )}
      <p className="fine">
        左轴为数量，联系率使用右轴。空白日期无匹配记录。
        {d.previous && (d.previous.days_with_records ? '虚线为上个等长周期。' : '上期无匹配记录。')}
      </p>
      <div className="vc-scroll">
        <svg className="va-plot" style={{ minWidth: width }} viewBox={'0 0 ' + width + ' 245'}>
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <path d={'M55 ' + (206 - 180 * t) + ' H' + (width - 55)} stroke="currentColor" opacity=".14" />
              <text x="45" y={210 - 180 * t} textAnchor="end">
                {keys.some((k) => k !== 'contact_pct') ? +(max * t).toFixed(1) : ''}
              </text>
              {keys.includes('contact_pct') && (
                <text x={width - 48} y={210 - 180 * t}>
                  {100 * t}%
                </text>
              )}
            </g>
          ))}
          {periods.map((rows, j) =>
            keys.map((k) => (
              <g key={j + k} stroke={colors[Object.keys(choices).indexOf(k)]} opacity={j ? 0.65 : 1}>
                {rows.map((r, i) =>
                  r.sessions ? (
                    <g key={r.key}>
                      {!!rows[i - 1]?.sessions && (
                        <line
                          x1={x(i - 1)}
                          x2={x(i)}
                          y1={y(rows[i - 1], k)}
                          y2={y(r, k)}
                          strokeWidth={2}
                          strokeDasharray={j ? '5 4' : undefined}
                        />
                      )}
                      <circle
                        cx={x(i)}
                        cy={y(r, k)}
                        r={idx === i ? 5 : 3}
                        fill={j ? 'white' : colors[Object.keys(choices).indexOf(k)]}
                      />
                    </g>
                  ) : null,
                )}
              </g>
            )),
          )}
          {d.rows.map((r: Obj, i: number) => {
            const prior = periods[1]?.[i];
            const target = period === 'previous' ? prior : r;
            const day = target?.sessions ? target.key : '';
            const title = summary(r) + (prior ? ' / ' + summary(prior) : '');
            const open = () => day && drill?.({ start_date: day, end_date: day });
            return (
              <g
                key={r.key}
                onMouseEnter={() => focus(i)}
                onMouseLeave={() => focus(-1)}
                onFocus={() => focus(i)}
                onBlur={() => focus(-1)}
                role={day ? 'button' : undefined}
                tabIndex={day ? 0 : undefined}
                aria-label={title}
                onClick={open}
                onKeyDown={(e) => {
                  if (day && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    open();
                  }
                }}
              >
                {i % Math.ceil(count / 12) === 0 && (
                  <text x={x(i)} y={234} textAnchor="middle">
                    {r.key.slice(5)}
                  </text>
                )}
                <rect
                  x={x(i) - Math.min(49, step / 2)}
                  width={Math.min(98, step)}
                  y="10"
                  height="206"
                  fill={idx === i ? '#3974df10' : 'transparent'}
                >
                  <title>{title}</title>
                </rect>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="fine va-note">
        {idx >= 0
          ? periods.map((rows, j) => <div key={j}>{summary(rows[idx])}</div>)
          : '悬停查看当日指标，点击查看会话。'}
      </div>
    </>
  );
}
function spark(rows: Obj[], k: string, max: number) {
  const x = (i: number) => 4 + (i * 100) / Math.max(1, rows.length - 1),
    y = (r: Obj) => 24 - (20 * r[k]) / max;
  return (
    <svg width="108" height="28" viewBox="0 0 108 28" aria-hidden="true">
      {rows.map((r, i) =>
        r.sessions ? (
          <g key={i}>
            {!!rows[i - 1]?.sessions && (
              <line x1={x(i - 1)} x2={x(i)} y1={y(rows[i - 1])} y2={y(r)} stroke="currentColor" />
            )}
            <circle cx={x(i)} cy={y(r)} r={rows.length > 30 ? 1 : 2} fill="currentColor" />
          </g>
        ) : null,
      )}
    </svg>
  );
}
function Compare({ data: d, metrics, drill, value }: Input) {
  const both = [d, d.previous];
  return (
    <>
      <p className="fine">
        按两个等长周期的实际记录比较，迷你图按日展示。缺少整期记录、点击仅为下限或上期为零时，不计算相对涨跌。
      </p>
      {metrics!.map(([k, t]) => {
        const max = Math.max(1, ...both.map((g) => g.total[k] || 0)),
          dailyMax = Math.max(1, ...both.flatMap((g) => g.daily.map((r: Obj) => r[k] || 0)));
        const diff = d.total[k] - d.previous.total[k];
        const comparable = both.every(
          (g) => g.days_with_records && g.total[k] != null && !(k === 'wa_clicks' && g.total.wa_minimum),
        );
        const sign = diff > 0 ? '+' : '';
        return (
          <div className="va-compare" key={k}>
            <div>
              <b>{t}</b>
              <span>
                {comparable
                  ? sign +
                    Number(diff.toFixed(2)) +
                    (k === 'contact_pct'
                      ? ' 个百分点'
                      : d.previous.total[k]
                        ? ' · ' + sign + pct(diff, d.previous.total[k])
                        : ' · 涨跌幅 —')
                  : '暂不可比'}
              </span>
            </div>
            {both.map((g, j) => (
              <button
                type="button"
                key={j}
                disabled={!g.days_with_records}
                title={
                  g.start +
                  ' 至 ' +
                  g.end +
                  ' · ' +
                  t +
                  ' · ' +
                  (g.days_with_records ? value!(g.total, k) : '无记录')
                }
                onClick={() => drill?.({ start_date: g.start, end_date: g.end })}
              >
                <span>{j ? '上期' : '本期'}</span>
                <i className="va-meter">
                  <i
                    style={{
                      width: pct(g.total[k], max),
                      background: j
                        ? '#8697b1'
                        : k === 'contacts' || k.startsWith('wa_') || k === 'contact_pct'
                          ? green
                          : blue,
                    }}
                  />
                </i>
                {spark(g.daily, k, dailyMax)}
                <b>{g.days_with_records ? value!(g.total, k) : '无记录'}</b>
              </button>
            ))}
          </div>
        );
      })}
    </>
  );
}
function Heat({ data: d, drill }: Input) {
  const [metric, set] = useState('sessions');
  const slots: Record<string, Obj> = d.slot_metrics;
  const max = Math.max(1, ...Object.values(slots).map((r) => r[metric] || 0));
  return (
    <>
      <Tabs
        current={metric}
        set={set}
        items={{ sessions: '会话', wa_clicks: 'WhatsApp 点击', contacts: '联系会话', contact_pct: '联系率' }}
      />
      <p className="fine">
        北京时间 · 按进站时间归类。空格无匹配记录，0 表示有会话但该指标为零。{choices[metric]}越高，颜色越深。
        {metric === 'contact_pct' ? '* 表示不足 10 个会话。' : ''}
      </p>
      <div className="vc-scroll">
        <div className="vc-heat" data-rate={metric === 'contact_pct'}>
          <span />
          {d.rows.map((r: Obj) => (
            <span key={r.key}>{r.key.slice(0, 2)}</span>
          ))}
          {[1, 2, 3, 4, 5, 6, 0].map((j) => (
            <div key={j} style={{ display: 'contents' }}>
              <span>周{'日一二三四五六'[j]}</span>
              {d.rows.map(({ key }: Obj) => {
                const id = j + '-' + key,
                  r = slots[id],
                  amount = r?.[metric] || 0;
                const title =
                  '周' +
                  '日一二三四五六'[j] +
                  ' ' +
                  key +
                  ' · ' +
                  (r
                    ? r.sessions +
                      ' 会话 · 联系 ' +
                      r.contacts +
                      ' · 联系率 ' +
                      display(r, 'contact_pct') +
                      ' · WhatsApp 点击 ' +
                      display(r, 'wa_clicks')
                    : '无记录');
                return (
                  <button
                    type="button"
                    key={id}
                    title={title}
                    aria-label={title}
                    disabled={!r}
                    onClick={() => drill?.({ segment: 'slot:' + id })}
                    style={{
                      background: r
                        ? (metric === 'sessions' ? 'rgba(51,109,224,' : 'rgba(9,133,91,') +
                          (0.12 + (0.88 * amount) / max) +
                          ')'
                        : '#8395af0c',
                      color: amount / max > 0.6 ? 'white' : 'inherit',
                    }}
                  >
                    {r &&
                      (metric === 'contact_pct'
                        ? Number(amount.toFixed(1)) + '%' + (r.sessions < 10 ? '*' : '')
                        : display(r, metric))}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
export default function Analytics(p: Input) {
  if (p.mode === 1) return <Compare {...p} />;
  if (!p.data.total.sessions) return <p>暂无匹配会话</p>;
  switch (p.mode) {
    case 0:
      return <Trend {...p} />;
    case 2:
      return <Sources {...p} />;
    case 3:
      return <Regions {...p} />;
    case 4:
      return <Landing {...p} />;
    case 7:
      return <Heat {...p} />;
    default:
      return null;
  }
}
