'use client';
import React, { type ReactNode } from 'react';
import { paperCSS } from './paper-style';
import { X } from 'lucide-react';
import {
  domain,
  dateZH,
  compact,
  num,
  pct,
  fixed,
  delta,
  change,
  dims,
  ops,
  searchTypes,
  type Obj,
} from './data';
import { IconBtn } from './ui';
import { useText, translate } from './i18n';
import { Stat, ReportTrend, LanguageChart, PaperSpark } from './paper-chart';
import { countryName, presetNames } from './filter-model';
import { paperKeys } from './paper-model';
import { newTrend } from './discovery';
import { monthSpans, heatLevel } from './monthly';
type Nodes = ReactNode[];
function Diff({
  n,
  rank = false,
  percent = false,
  zero = false,
}: {
  n?: number | null;
  rank?: boolean;
  percent?: boolean;
  zero?: boolean;
}) {
  if (n == null || !Number.isFinite(n)) return zero ? <>—</> : null;
  const value = rank ? +fixed(n) : percent ? Math.round(n) : n;
  if (!value) return zero ? <>0</> : null;
  return (
    <span className={'pr-delta ' + (value > 0 ? 'pr-good' : 'pr-bad')}>
      {value > 0 ? '▲' : '▼'}
      {rank ? fixed(Math.abs(value)) : compact(Math.abs(value))}
      {percent ? '%' : ''}
    </span>
  );
}
const ratio = (v: number, total: number) => (total ? Math.round((100 * v) / total) + '%' : '—');
const ctr = (r: Obj) => pct(r.impressions ? (100 * r.clicks) / r.impressions : null);
function Grid({
  headers,
  rows,
  klass = '',
}: {
  headers: string[];
  rows: (Nodes | { row: Nodes; cls: string })[];
  klass?: string;
}) {
  const tx = useText();
  return (
    <table className={klass}>
      <thead>
        <tr>
          {headers.map((n, i) => (
            <th key={i}>{tx(n)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className={Array.isArray(row) ? undefined : row.cls}>
            {(Array.isArray(row) ? row : row.row).map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colSpan={headers.length}>{tx('暂无数据')}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
function Metrics({ items, cols = 0 }: { items: Nodes[]; cols?: number }) {
  return (
    <div
      className="pr-stats"
      style={{ gridTemplateColumns: 'repeat(' + (cols || items.length) + ',minmax(0,1fr))' }}
    >
      {items.map(([name, value, sub], i) => (
        <div key={i}>
          <div className="pr-cap">{name}</div>
          <div className="pr-value">{value}</div>
          {sub != null && <div className="pr-sub">{sub}</div>}
        </div>
      ))}
    </div>
  );
}
function Block({ heading, children }: { heading?: ReactNode; children: ReactNode }) {
  return (
    <div className="pr-box">
      {heading && <h2>{heading}</h2>}
      {children}
    </div>
  );
}
function Caption({ children }: { children: ReactNode }) {
  return <div className="pr-caption">{children}</div>;
}
function TablePart({ kind: k, value: v }: { kind: string; value: any }) {
  const tx = useText(),
    en = tx === translate;
  const heading = tx(paperKeys[k] || k);
  const record = (r: Obj, type: 'position' | 'impressions' | 'clicks', percent = false) => {
    const pos = type === 'position',
      cur = r[type],
      prev = r['prev_' + type];
    const diff = pos
      ? r.position_change != null
        ? -r.position_change
        : delta(prev, cur)
      : percent
        ? change(cur, prev)
        : delta(cur, prev);
    return (
      <>
        {pos ? fixed(cur) : compact(cur)}
        <Diff n={diff} rank={pos} percent={percent} />
      </>
    );
  };
  const positions = (r: Obj) => record(r, 'position');
  const gains = (r: Obj, p = false) => [
    record(r, 'clicks', p),
    record(r, 'impressions', p),
    pct(r.ctr),
    positions(r),
  ];
  if (Array.isArray(v)) {
    const name = (
      { query: '点击最多的查询词', page: '点击最多的页面', country: '国家', device: '设备' } as Obj
    )[k];
    if (k === 'index')
      return (
        <Block heading={heading}>
          {v.length ? (
            <Caption>
              {v[0].date} · {tx('已索引')} {num(v[0].indexed)} / {num(v[0].total)}
            </Caption>
          ) : (
            <Caption>{tx('暂无数据')}</Caption>
          )}
        </Block>
      );
    const label = (s: string) => {
      if (k === 'country' && s?.length <= 3) return countryName(s, en ? 'en' : 'zh');
      if (k === 'device')
        return tx(({ MOBILE: '手机', DESKTOP: '电脑', TABLET: '平板' } as Obj)[s?.toUpperCase()] || s);
      return s;
    };
    return (
      <Block heading={name ? tx(name) : heading}>
        <Grid
          headers={[tx(paperKeys[k]?.replace('前 10', '') || k), '点击', '展示', '排名']}
          rows={v.map((r: Obj) => [
            label(r.key) || '—',
            <>
              {compact(r.clicks)}
              <Diff n={delta(r.clicks, r.prev)} />
            </>,
            compact(r.impressions),
            <>
              {fixed(r.position)}
              {!['device', 'country'].includes(k) && <Diff rank n={delta(r.prevPosition, r.position)} />}
            </>,
          ])}
        />
      </Block>
    );
  }
  if (v.unavailable)
    return (
      <Block heading={heading}>
        <Caption>{tx(v.unavailable)}</Caption>
      </Block>
    );
  const rows: Obj[] = v.rows || [];
  const notice = v.scope && (
    <Caption>
      {tx('本板块统计周期')} {v.scope.start} – {v.scope.end}
      {v.scope.filtered && ' · ' + tx('全站数据，未套用顶部筛选')}
      {v.scope.fixedComparison && ' · ' + tx('变化值按上一周期计算')}
    </Caption>
  );
  const part = (content: ReactNode) => (
    <Block heading={heading}>
      {notice}
      {content}
      {v.partial && <Caption>{tx('部分记录达到查询上限，当前显示可核实的数据。')}</Caption>}
    </Block>
  );
  if (k === 'decay') {
    const months = v.months as string[];
    return (
      <Block
        heading={
          <>
            {heading}
            <span className="pr-muted">
              {tx(dateZH(months[0] + '-01'))} – {tx(dateZH(months.at(-1) + '-01'))}
            </span>
          </>
        }
      >
        <table className="pr-heat">
          <thead>
            <tr>
              <th rowSpan={2}>{tx('页面')}</th>
              {monthSpans(months).map((m) => (
                <th key={m.year} colSpan={m.span}>
                  {m.year}
                </th>
              ))}
            </tr>
            <tr>
              {months.map((m) => (
                <th key={m}>
                  {+m.slice(5)}
                  {en ? '' : '月'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const count = r.values.filter((n: number) => n > 0).length;
              return (
                <tr key={i}>
                  <td>{r.path}</td>
                  {r.values.map((n: number | null, j: number) => (
                    <td data-mark={n == null ? 'NA' : heatLevel(n, r.total, count)} key={j}>
                      {n == null ? '—' : n || ''}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        <Caption>
          {en
            ? 'Top ' +
              rows.length +
              ' of ' +
              v.total +
              ' pages with clicks, by total clicks over 12 complete months. Color compares each month with the page average. A dash marks months before the first impression.'
            : '按近 12 个完整月的点击总数列前 ' +
              rows.length +
              ' 个页面，共 ' +
              v.total +
              ' 个有点击的页面。每一行按该页自己的月均点击着色，越深表示这个月越高于平均；「—」表示该页这个月之前还没有展示。'}
        </Caption>
      </Block>
    );
  }
  if (k === 'pages')
    return part(
      <>
        <Metrics
          items={[
            [heading, compact(v.total)],
            [tx('已有点击'), compact(v.withClicks), ratio(v.withClicks, v.total)],
            [
              tx('贡献点击'),
              compact(v.clicks),
              tx('占全站') + ' ' + pct(v.site ? (100 * v.clicks) / v.site : 0),
            ],
          ]}
        />
        <Grid
          headers={['页面', '首次展示', '展示', '点击', '排名', '展示趋势']}
          rows={rows.map((r) => [
            r.path,
            tx(dateZH(r.date)),
            compact(r.impressions),
            compact(r.clicks),
            fixed(r.position),
            <PaperSpark seq={r.spark} color={newTrend(r, r.spark).color} />,
          ])}
        />
        <Caption>
          {en
            ? 'First impressions in this period, with none from ' +
              v.baseline.start +
              ' to ' +
              v.baseline.end +
              '. Showing ' +
              rows.length +
              ' of ' +
              v.total +
              ' pages by impressions. The line compares the latest 7 days with the previous 7.'
            : '基准期（' +
              dateZH(v.baseline.start) +
              ' – ' +
              dateZH(v.baseline.end) +
              '）没有展示、本期第一次出现展示的页面，按展示量列前 ' +
              rows.length +
              ' 个，共 ' +
              v.total +
              ' 个。 首次展示以来的每日展示。近 7 天比前 7 天涨 10% 以上为绿、跌 10% 以上为红。不满 14 天或近 14 天展示不到 20 次为灰。'}
        </Caption>
      </>,
    );
  if (k === 'rank') {
    const dist = Object.keys(v.dist ?? {}).map((key) => {
      const now = v.dist[key] || 0,
        old = v.prior?.[key],
        diff = now - old;
      return [
        key === '100+' ? tx('100 名以后') : key.replace('-', '–') + (en ? '' : ' 名'),
        num(now),
        old != null
          ? (diff > 0 ? '+' : diff < 0 ? '−' : '') + Math.abs(diff) + ' · ' + tx('上期') + ' ' + num(old)
          : null,
      ];
    });
    return part(
      <>
        <Metrics
          cols={Math.min(7, 1 + dist.length)}
          items={[[tx('追踪关键词'), num(v.total), v.none + ' ' + tx('个暂无展示')], ...dist]}
        />
        <Grid
          klass="pr-ranking"
          headers={['关键词', '排名', '变化', '排名走势', '点击', '展示', 'CTR', '排名页面', '状态']}
          rows={rows.map((r) => [
            r.keyword,
            fixed(r.position),
            <Diff rank n={r.position_change != null ? -r.position_change : null} zero />,
            <PaperSpark seq={r.trend} rank color="#f59e0b" />,
            compact(r.clicks),
            compact(r.impressions),
            pct(r.ctr),
            <>
              {r.page}
              {r.prev_page && (
                <>
                  <span className="pr-switch">{tx('换页')}</span>
                  <div className="pr-muted pr-subpath">
                    {tx('上期排名页面')}：{r.prev_page}
                  </div>
                </>
              )}
            </>,
            tx(
              ({ ranking: '在榜', lost: '丢失', new: '新进', none: '暂无展示' } as Obj)[r.status] ||
                r.status ||
                '—',
            ),
          ])}
        />
        <Caption>
          {en
            ? 'Showing ' +
              rows.length +
              ' of ' +
              v.total +
              ' tracked queries by average position. Search Console reports the mean across impressions in the selected period.'
            : '按本期排名排序，列出 ' +
              rows.length +
              ' 个，共 ' +
              v.total +
              ' 个。 排名是 GSC 记录的平均排名，表示该词在周期内所有展示的平均位置。'}
        </Caption>
      </>,
    );
  }
  if (k === 'striking') {
    const lines = rows.flatMap((r) => {
      const multi = r.urls.length > 1;
      const title = (
        <>
          {r.query}
          {!multi && r.urls.length > 0 && <div className="pr-muted pr-subpath">{r.urls[0].path}</div>}
        </>
      );
      return [
        {
          cls: 'pr-major',
          row: [
            title,
            compact(r.clicks),
            compact(r.impressions),
            fixed(r.position),
            ctr(r),
            <PaperSpark color="#9333ea" seq={r.spark} />,
          ],
        },
        ...(multi
          ? r.urls.map((x: Obj) => ({
              cls: 'pr-minor',
              row: [
                <>
                  {x.path}
                  <span className="pr-muted">
                    {' '}
                    · {tx('展示份额')} {ratio(x.impressions, r.impressions)}
                  </span>
                </>,
                compact(x.clicks),
                compact(x.impressions),
                fixed(x.position),
                ctr(x),
                null,
              ],
            }))
          : []),
      ];
    });
    return part(
      <>
        <Grid headers={['查询词 / 页面', '点击', '展示', '排名', 'CTR', '展示趋势']} rows={lines} />
        <Caption>
          {en
            ? 'Top ' +
              rows.length +
              ' of ' +
              v.total +
              ' queries with an average position of 3–20. URLs below each query show its ranking pages.'
            : '本期平均排名在 3–20 名的查询词（排名机会页的默认区间），按展示量列前 ' +
              rows.length +
              ' 个，共 ' +
              v.total +
              ' 个。 查询词下面的网址或缩进的行（多个页面时）是它的排名页面。'}
        </Caption>
      </>,
    );
  }
  if (k === 'canni')
    return part(
      <>
        <Grid
          headers={['查询词 / 页面', '点击', '展示', 'CTR', '排名', '展示份额', '点击份额']}
          rows={rows.flatMap((r) => [
            {
              cls: 'pr-major',
              row: [
                <>
                  {r.query}{' '}
                  <span className="pr-muted">
                    {r.count} {tx('个页面')}
                  </span>
                </>,
                compact(r.clicks),
                compact(r.impressions),
                ctr(r),
                fixed(r.position),
                null,
                null,
              ],
            },
            ...r.pages.map((x: Obj) => ({
              cls: 'pr-minor',
              row: [
                <>
                  {x.path}
                  {x.best && <span className="pr-switch">{tx('点击最多')}</span>}
                </>,
                compact(x.clicks),
                compact(x.impressions),
                ctr(x),
                fixed(x.position),
                <span className="pr-share">
                  <i style={{ width: ratio(x.impressions, r.impressions) }} />
                  {ratio(x.impressions, r.impressions)}
                </span>,
                r.clicks ? (
                  <span className="pr-share pr-clicks">
                    <i style={{ width: ratio(x.clicks, r.clicks) }} />
                    {ratio(x.clicks, r.clicks)}
                  </span>
                ) : null,
              ],
            })),
          ])}
        />
        <Caption>
          {en
            ? 'Top ' +
              rows.length +
              ' of ' +
              v.total +
              ' queries with at least two competing pages. Each has at least 10 impressions and at least 10% of the leading page’s impressions.'
            : '同一查询词下有 2 个以上页面获得展示（每个页面展示不少于 10 次、且不低于展示最多页面的 10%，与蚕食检测页的默认条件相同），按展示量列前 ' +
              rows.length +
              ' 个，共 ' +
              v.total +
              ' 个。缩进的行是竞争页面。'}
        </Caption>
      </>,
    );
  const countText = (total: number, shown: number) =>
    total > shown &&
    (en
      ? 'Showing ' + shown + ' of ' + total + ' records.'
      : '共 ' + total + ' 条，报告里显示前 ' + shown + ' 条。');
  if (k === 'intl') {
    const labels = v.groups.map((r: Obj) => {
      if (r.group_name === '__other__') return tx('主语言');
      try {
        return (
          new Intl.DisplayNames([en ? 'en' : 'zh-CN'], { type: 'language' }).of(
            r.group_name.replace(/^\//, '').split('.')[0].replaceAll('_', '-'),
          ) || r.group_name
        );
      } catch {
        return r.group_name;
      }
    });
    return (
      <>
        <Block heading={heading}>
          {notice}
          {!!labels.length && (
            <Metrics
              cols={Math.min(7, labels.length)}
              items={v.groups.map((r: Obj, i: number) => [
                labels[i],
                record(r, 'clicks'),
                num(r.page_count) + ' ' + tx('个页面'),
              ])}
            />
          )}
        </Block>
        {!!v.daily?.length && (
          <Block>
            <LanguageChart labels={labels} rows={v.daily} />
          </Block>
        )}
        <Block heading={tx('语言分析 · 语言详情')}>
          <Grid
            headers={['语言', '页数', '点击', '展示', 'CTR', '排名']}
            rows={v.groups.map((r: Obj, i: number) => [
              <>
                {labels[i]}{' '}
                <span className="pr-muted">
                  {r.group_name === '__other__' ? tx('其余 URL') : r.group_name}
                </span>
              </>,
              compact(r.page_count),
              ...gains(r),
            ])}
          />
          <Caption>
            {tx('根据网址子目录及子域名识别语言版本。例如 /fr/ 或 fr.example.com，其余 URL 归入主语言。')}
          </Caption>
        </Block>
        <Block heading={tx('语言分析 · 国家详情')}>
          <Grid
            headers={['国家', '点击', '点击占比', '展示', 'CTR', '排名']}
            rows={v.countries.map((r: Obj) => [
              countryName(r.country, en ? 'en' : 'zh'),
              record(r, 'clicks'),
              pct(r.click_share),
              record(r, 'impressions'),
              pct(r.ctr),
              positions(r),
            ])}
          />
          {v.country_count > v.countries.length && (
            <Caption>{countText(v.country_count, v.countries.length)}</Caption>
          )}
        </Block>
      </>
    );
  }
  if (k === 'groups')
    return part(
      <>
        <Grid
          headers={['分组', '点击', '展示', 'CTR', '排名', '点击趋势']}
          rows={rows.map((r) => [
            <>
              {en ? r.name : presetNames[r.id] || r.name}
              <div className="pr-muted pr-rule">
                {tx(dims[r.dimension] || r.dimension)} · {tx(ops[r.operator] || r.operator)} ·{' '}
                <code>{r.expression}</code>
              </div>
            </>,
            ...gains(r, true),
            <PaperSpark
              seq={r.daily?.map((x: Obj) => x.clicks)}
              prior={r.daily?.map((x: Obj) => x.prev_clicks)}
            />,
          ])}
        />
        <Caption>
          {tx('每个分组是一个「预设」，顶部的筛选条件也对每组生效。点击趋势里实线是本期，虚线是上一周期。')}
        </Caption>
      </>,
    );
  if (k === 'clusters')
    return part(
      <>
        <Grid
          headers={['主题', '查询词', '点击', '展示', 'CTR', '排名']}
          rows={rows.map((r) => [r.name, compact(r.query_count), ...gains(r)])}
        />
        <Caption>
          {tx(
            '同一查询词可同时命中多个主题（与仪表盘正则筛选口径一致），各主题相加可能大于全站合计。按查询词维度拉取的 GSC 数据不含匿名长尾词。',
          )}
        </Caption>
      </>,
    );
  if (k === 'index')
    return (
      <>
        <Block heading={heading}>
          <Metrics
            items={[
              [tx('已检查'), compact(v.total)],
              [tx('已索引'), compact(v.indexed)],
              [tx('未索引'), compact(v.total - v.indexed - v.failed)],
              [tx('检查失败'), compact(v.failed)],
            ]}
          />
          {!!v.reasons.length && <Grid headers={['未索引原因', 'URL 数']} rows={v.reasons} />}
          <Caption>{tx('使用索引情况页已有的网址检查记录。生成这份报告不会额外消耗实时检查额度。')}</Caption>
        </Block>
        <Block heading={tx('索引情况 · 网址明细')}>
          <Grid
            headers={['URL', '状态', '最近抓取']}
            rows={rows.map((r) => [
              r.path,
              <span className={'pr-tag ' + (r.indexed ? 'pr-good' : 'pr-bad')}>
                {tx(r.indexed ? '已索引' : r.error ? '检查失败' : '未索引')}
              </span>,
              r.last,
            ])}
          />
          {v.total > rows.length && <Caption>{countText(v.total, rows.length)}</Caption>}
        </Block>
      </>
    );
  return null;
}
export function CardReport({ report: r, remove }: { report: Obj; remove?: (k: string) => void }) {
  const tx = useText();
  const region = (k: string, children: ReactNode) => (
    <section key={k} data-part={k}>
      {children}
      {remove && (
        <IconBtn className="exclude" title={tx('从报告里移除')} onClick={() => remove(k)}>
          <X size={15} />
        </IconBtn>
      )}
    </section>
  );
  const dateRange = (a: string, b: string) =>
    tx(dateZH(a)) + ' – ' + tx(dateZH(b, a.slice(0, 4) !== b.slice(0, 4)));
  const [a, b] = (r.prev || '').split(' – ');
  const notes = r.parts.notes?.map((n: Obj, i: number) => (
    <div key={i}>
      <span>{i + 1}</span>
      <time>{tx(dateZH(n.date))}</time> <div>{n.title}</div>
    </div>
  ));
  const item = (k: string) => (r.parts[k] ? region(k, <TablePart kind={k} value={r.parts[k]} />) : null);
  const pair = (x: string, y: string) =>
    !r.parts[x] && !r.parts[y] ? null : (
      <div className="pr-duo">
        {item(x)}
        {item(y)}
      </div>
    );
  return (
    <>
      <style>{paperCSS}</style>
      <article className="paper-report">
        <header>
          <h1>
            {domain(r.site)} {tx('搜索表现报告')}
          </h1>
          <div>
            <b>
              {dateRange(r.start, r.end)}（{r.days} {tx('天')}）
            </b>
            {a && b && tx('对比') + ' ' + dateRange(a, b)}
            <br />
            {tx('数据来源')} Google Search Console · {tx('搜索类型')}：{tx(searchTypes[r.type] || r.type)} ·{' '}
            {tx('数据截至')} {tx(dateZH(r.end))} · {r.filters || tx('无筛选')}
          </div>
        </header>
        {r.message && <div className="pr-message">{r.message}</div>}
        {r.totals &&
          region(
            'totals',
            <div className="pr-box pr-stats pr-main">
              {[
                ['clicks', '点击'],
                ['impressions', '展示'],
                ['ctr', '平均点击率'],
                ['position', '平均排名'],
              ].map(([key, label]) => (
                <Stat key={key} k={key} label={label} t={r.totals} />
              ))}
            </div>,
          )}
        {r.series &&
          region(
            'series',
            <Block>
              <ReportTrend rows={r.series} notes={r.parts.notes || []} compare={!!r.prev} />
              {!!notes?.length && <div className="pr-notes">{notes}</div>}
            </Block>,
          )}
        {!r.series &&
          notes &&
          region(
            'notes',
            <Block heading={tx('周期内的笔记')}>
              <div className="pr-notes">{notes}</div>
            </Block>,
          )}
        {pair('query', 'page')}
        {pair('country', 'device')}
        {Object.keys(paperKeys).slice(7).map(item)}
        <footer>
          <span>
            {tx === translate
              ? 'Data snapshot generated on ' + r.created + '. This report will not update automatically.'
              : '本报告是 ' + dateZH(r.created) + ' 生成时的数据快照，不会自动更新。'}
          </span>
          <span>{tx('由 Search Console Studio 生成')}</span>
        </footer>
      </article>
    </>
  );
}
