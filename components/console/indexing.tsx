'use client';
import { Sitemap, Rotation, usePlan, publishCoverage } from './rotation';
import { request } from './data';
import { useText } from './i18n';
import React, { useState, useMemo, useRef } from 'react';
import {
  Check,
  ExternalLink,
  Globe,
  Search,
  FileSearch,
  ChevronRight,
  RefreshCw,
  Upload,
  FileText,
  Info,
} from 'lucide-react';
import {
  useWork,
  useRead,
  usePref,
  day,
  dateZH,
  num,
  pct,
  compact,
  path,
  domain,
  split,
  loadData,
  errorText,
  countDays,
  csv,
  type Obj,
} from './data';
import {
  Busy,
  Problem,
  Btn,
  Input,
  Modal,
  Wait,
  IconBtn,
  Seg,
  Dot,
  Ext,
  Empty,
  Table,
  Bar,
  TotalStrip,
  labels,
  Export,
} from './ui';
import {
  green,
  red,
  amber,
  statusColor,
  translated,
  parseInspection,
  coverageDay,
  coverageParts,
  coverageBars,
  coverageColor,
  canonicalDetails,
  inspectionCSV,
} from './inspection-data';
const rootUrl = (site: string) => (site.startsWith('sc-domain:') ? 'https://' + domain(site) + '/' : site);
function historyRow(site: string, row: string[]) {
  const [url, coverage, rich, last, checked, id] = row;
  const status = coverage.split('\n')[0];
  return {
    url: rootUrl(site).replace(/\/$/, '') + url,
    status,
    coverage_state: coverage,
    ...canonicalDetails(coverage),
    indexed: statusColor(status) === green,
    rich_results: rich,
    last_crawl: last,
    checked,
    gsc: id
      ? 'https://search.google.com/search-console/inspect?resource_id=' +
        encodeURIComponent(site) +
        '&id=' +
        encodeURIComponent(id) +
        '&utm_medium=link&utm_source=api'
      : '',
  };
}
const relative = (d: string, last = false) => {
  if (!d || !/^20\d\d-\d\d-\d\d/.test(d)) return d || '—';
  const distance = countDays(d.slice(0, 10), day(0)) - 1;
  return distance === 0
    ? '今天' + (d.length > 10 ? d.slice(10) : '')
    : distance === 1
      ? '昨天'
      : last
        ? distance + ' 天前'
        : dateZH(d, d.slice(0, 4) !== day(0).slice(0, 4));
};
const asTag = (r: Obj) => (
  <span className="row status-tag">
    <Dot color={coverageColor(r.status, !!r.indexed)} />
    <span title={r.coverage_state || r.status}>
      {r.status}
      {r.google_canonical && <small className="block break">Google · {r.google_canonical}</small>}
      {r.user_canonical && <small className="block break">{r.user_canonical}</small>}
    </span>
  </span>
);
function reasonText(name: string) {
  if (name.includes('未知此 URL')) return 'Google 还没有发现过此网址。';
  if (name.includes('已发现')) return 'Google 已经知道此网址，但还没有抓取。';
  if (name.includes('已抓取')) return 'Google 已抓取此网页，但目前没有编入索引。';
  if (name.includes('重复')) return 'Google 选择了不同的规范网址。';
  if (name.includes('已提交并已索引')) return '已通过站点地图提交，且 Google 已将此网址编入索引。';
  return '';
}
function Coverage({
  rows,
  series,
  mode,
  setMode,
  filter,
  choose,
}: {
  rows: Obj[];
  series: Obj[];
  mode: string;
  setMode: (s: string) => void;
  filter: string;
  choose: (s: string) => void;
}) {
  const tx = useText();
  const [hover, setHover] = useState<number | null>(null);
  const current = useMemo(() => coverageDay(day(0), rows), [rows]);
  const { total, indexed } = current;
  const all = series.length ? series : [current];
  const active = hover != null && all[hover] ? all[hover] : all.at(-1)!;
  const bars = coverageBars(all, mode, filter);
  const max = Math.max(1, ...bars.map((x) => x.size));
  const segment = (yes: boolean) => {
    const available = coverageParts(active, yes ? 'yes' : 'no');
    const sub = current.parts.filter(([s]) => (s === green) === yes).sort((a, b) => b[1] - a[1]);
    for (const [color, v, name] of available) {
      if (name && !sub.some((p) => p[2] === name)) sub.push([color, 0, name]);
    }
    const n = yes ? active.indexed : active.total - active.indexed;
    return (
      <div className="stack tight" key={String(yes)}>
        <div className="between">
          <b>{yes ? tx('已索引') : tx('未索引')}</b>
          <strong className={yes ? '' : 'bad'}>
            {num(n)} <span className="muted">{pct((100 * n) / (active.total || 1), 0)}</span>
          </strong>
        </div>
        {sub.map(([color, v, reason]) => {
          const name = reason || '无结果';
          const match = available.filter(([s, , key]) =>
            key ? key === name : s === color && sub.filter((p) => p[0] === s).length === 1,
          );
          const count =
            hover == null
              ? v
              : match.length
                ? match.reduce((a, [, b]) => a + b, 0)
                : available.some(([s, , key]) => !key && s === color)
                  ? null
                  : 0;
          return (
            <button
              key={name}
              title={[tx(name), tx(reasonText(name))].filter(Boolean).join(' · ')}
              aria-pressed={name === filter}
              className={'row nowrap fine ' + (name === filter ? 'blue' : '')}
              onClick={() => {
                setHover(null);
                setMode('all');
                choose(filter === name ? '' : name);
              }}
            >
              <Dot color={color} />
              <span className="clip">{tx(name)}</span>
              <b className="right">{count == null ? '—' : num(count)}</b>
            </button>
          );
        })}
      </div>
    );
  };
  const labels = Array.from({ length: 5 }, (_, i) => Math.round((i * (all.length - 1)) / 4));
  return (
    <section className="panel p20 stack coverage">
      <div className="between wrap">
        <div>
          <h3>{tx('覆盖率趋势')}</h3>
          <small>
            {tx('开始追踪于 ')}
            {tx(dateZH(all[0].date))}
            {tx(' · 保留近 90 天汇总')}
          </small>
        </div>
        <Seg
          value={mode}
          onChange={(s) => {
            setHover(null);
            setMode(s);
            choose('');
          }}
          options={[
            [
              'all',
              <span>
                {tx('全部')} <span className="state-count">{num(total)}</span>
              </span>,
            ],
            [
              'yes',
              <span>
                {tx('已索引')} <span className="state-count">{num(indexed)}</span>
              </span>,
            ],
            [
              'no',
              <span>
                {tx('未索引')} <span className="state-count">{num(total - indexed)}</span>
              </span>,
            ],
          ]}
          small
        />
      </div>
      <div className="coverage-body">
        <div className="bars-left">
          <div className="axis fine">
            <span>{num(max)}</span>
            <span>{num(Math.round(max / 2))}</span>
            <span>0</span>
          </div>
          <div className="coverage-scroll">
            <div className="coverage-chart" style={{ minWidth: Math.max(280, bars.length * 6) }}>
              <div
                className="bars"
                onMouseLeave={() => setHover(null)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setHover(null);
                }}
              >
                {bars.map((r, i) => (
                  <button
                    key={r.date}
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onClick={() => setHover(i)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setHover(null);
                    }}
                    style={{ opacity: hover != null && hover !== i ? 0.48 : 1 }}
                    title={r.date + ' · ' + num(r.size)}
                    aria-label={r.date + ' · ' + num(r.size)}
                  >
                    <span className="colbar" style={{ height: (100 * r.size) / max + '%' }}>
                      {r.parts.map(([s, v], j) => (
                        <i key={j} style={{ background: s, height: (100 * v) / (r.size || 1) + '%' }} />
                      ))}
                    </span>
                  </button>
                ))}
              </div>
              <div className="coverage-deltas" title={tx('与上次相比，已索引网址的变化')}>
                {bars.map(({ date, delta }) => (
                  <div key={date}>
                    {delta !== 0 && bars.length < 28 && (
                      <b style={{ background: delta > 0 ? '#10b981' : red }}>
                        {delta > 0 ? '+' : ''}
                        {delta}
                      </b>
                    )}
                  </div>
                ))}
              </div>
              <div className="coverage-dates">
                {bars.map(({ date }, i) => (
                  <div key={date}>{labels.includes(i) && <span>{tx(dateZH(date, false))}</span>}</div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="coverage-legend stack">
          <h3>{active.date === day(0) ? tx('今天') : tx(dateZH(active.date))}</h3>
          {segment(true)}
          {segment(false)}
          {filter && reasonText(filter) && <p className="fine reason-help">{tx(reasonText(filter))}</p>}
        </div>
      </div>
    </section>
  );
}
const indexColumns = {
  url: 'URL',
  status: '索引状态',
  rich_results: '富媒体结果',
  last_crawl: '最近抓取',
  checked: '检查时间',
  google_canonical: 'Google 规范网址',
  user_canonical: '用户规范网址',
  gsc: 'GSC',
};
export function Indexing() {
  const tx = useText();
  const w = useWork(),
    [mode, setMode] = useState('all'),
    [reason, choose] = useState(''),
    [search, set] = useState(''),
    [pane, open] = useState(''),
    [urls, edit] = useState(''),
    [focus, focusOn] = useState<Obj | null>(null),
    [saving, busy] = useState(false),
    [err, fail] = useState(''),
    [result, show] = useState<any>(null);
  const base = useRead('@baseline', { kind: 'history', site: w.site }),
    local = usePref<Obj>('inspections:' + w.site, { rows: [], series: [] });
  const state = usePlan(w.site),
    plan = state.data || {};
  const items = split(urls);
  const full: Obj[] = useMemo(() => {
    const m = new Map<string, Obj>();
    for (const row of local.value.rows || []) m.set(row.url, row);
    for (const x of base.data?.rows || []) {
      const r = historyRow(w.site, x);
      if (!m.has(r.url)) m.set(r.url, r);
    }
    return [...m.values()];
  }, [local.value.rows, base.data, w.site]);
  const series: Obj[] = Array.from(
    new Map<string, Obj>(
      [...(base.data?.coverage || []), ...(local.value.series || [])].map((r: Obj) => [r.date, r]),
    ).values(),
  ).slice(-90);
  const last = series.at(-1)?.date,
    checked = full.filter((r) => r.checked?.startsWith(day(0))).length;
  const indexed = full.filter((r) => r.indexed).length,
    total = full.length;
  const rows = full.filter(
    (r) =>
      (!reason || reason === r.status) &&
      (mode === 'all' || (mode === 'yes') === r.indexed) &&
      r.url.toLowerCase().includes(search.toLowerCase().trim()),
  );
  const inspect = (s = '') => {
    edit(s);
    fail('');
    show(null);
    open('check');
  };
  const toggle = (v: string) => {
    setMode(v === mode ? 'all' : v);
    choose('');
  };
  const saveResults = async (batch: Obj[]) => {
    const updated = new Set(batch.map((r) => r.url)),
      data = [...batch, ...(local.value.rows || []).filter((r: Obj) => !updated.has(r.url))];
    const all = [...batch, ...full.filter((r) => !updated.has(r.url))];
    const today = coverageDay(day(0), all);
    await local.save({
      rows: data,
      series: [...(local.value.series || []).filter((v: Obj) => v.date !== today.date).slice(-89), today],
    });
  };
  async function submit() {
    if (saving) return;
    busy(true);
    fail('');
    show(null);
    try {
      if (!items.length || items.length > 10) throw Error('单次检查需要 1 至 10 个 URL。');
      for (const entry of items) {
        const u = new URL(entry),
          host = domain(w.site).toLowerCase();
        if (
          !['http:', 'https:'].includes(u.protocol) ||
          u.password ||
          u.username ||
          (w.site.startsWith('sc-domain:')
            ? ![host].includes(u.hostname) && !u.hostname.endsWith('.' + host)
            : !u.href.startsWith(w.site))
        )
          throw Error('请使用本站完整网址。');
      }
      const response = await request('coverage', {
        action: 'inspect',
        site: w.site,
        urls: items,
        confirmed: true,
        requestId: crypto.randomUUID(),
      });
      const list = response.rows || [];
      show(list.length ? list : response.raw);
      if (list.length) {
        publishCoverage(w.site, true);
        set('');
        setMode('all');
        choose('');
        w.notify('已检查 ' + list.length + ' 个网址');
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      busy(false);
    }
  }

  const sitemap = plan.source || rootUrl(w.site).replace(/\/$/, '') + '/sitemap.xml';
  return (
    <div className="stack">
      <div className="between wrap index-head">
        <div>
          <div className="row wrap">
            <h2>{tx('索引情况')}</h2>
            <Sitemap base={base.data || {}} source={sitemap} configure={() => open('auto')} />
          </div>
          <small>{tx('筛选条件会同时作用于下方趋势图与 URL 明细表。')}</small>
        </div>
        <div className="row wrap">
          <span className="row fine">
            <Dot color={total ? '#10b981' : 'var(--muted)'} />
            {tx('共 ')}
            {num(total)}
            {tx(' 个 URL')}
            <span className="last-check">
              {last
                ? ' · ' + (last === day(0) ? tx('今天已检查') : tx(dateZH(last, false)) + tx(' 快照'))
                : ''}
              {plan.enabled ? tx(' · 每日自动检查') : ''}
            </span>
          </span>
          <Btn sm disabled={state.loading} onClick={() => open('auto')}>
            <span className={'switch ' + (plan.enabled ? 'on' : '')} />
            {tx('每日自动')}
          </Btn>
          <Btn sm onClick={() => inspect()}>
            {tx('立即检查')}
          </Btn>
        </div>
      </div>
      {base.loading || local.loading ? <Busy /> : null}
      {base.error && <Problem message={base.error} retry={base.retry} />}
      {local.error && <Problem message={local.error} />}
      {(state.error || plan.error) && <Problem message={state.error || plan.error} retry={state.retry} />}
      {total > 0 ? (
        <>
          <section className="panel p20 stack site-coverage">
            <div className="between">
              <h3>{tx('站点覆盖率')}</h3>
              <span className="row fine">
                <Dot color={amber} />
                {plan.enabled
                  ? tx(plan.mode === 'oldest' ? '最早检查优先' : '优先轮转') +
                    ' · ' +
                    tx('每日上限') +
                    ' ' +
                    num(plan.limit) +
                    tx(' 个')
                  : base.data?.automatic
                    ? tx('快照 · 每日上限 1,800 个')
                    : tx('手动检查')}
              </span>
            </div>
            <div className="panel grid3 index-metrics">
              <button onClick={() => toggle('yes')}>
                <span>{tx('已索引')}</span>
                <strong>{pct((100 * indexed) / total, 0)}</strong>
                <span>
                  {num(indexed)} / {num(total)}
                  {tx(' 个已检查')}
                </span>
              </button>
              <button onClick={() => toggle('all')}>
                <span>{tx('已检查')}</span>
                <strong>{num(total)}</strong>
                <span>
                  {tx('共发现 ')}
                  {num(total)}
                  {tx(' 个 URL')}
                </span>
              </button>
              <div>
                <span>{tx('今日已检查')}</span>
                <strong>{num(checked)}</strong>
                <span>
                  {tx('每日上限')} {num(plan.enabled ? plan.limit : 1800)} {tx('次')}
                </span>
              </div>
            </div>
            <div className="stack tight">
              <div className="coverage-line" style={{ background: red }}>
                <div style={{ width: Math.round((100 * indexed) / total) + '%', background: '#10b981' }} />
              </div>
              <div className="row gap16 fine">
                <button className="row" onClick={() => toggle('yes')}>
                  <Dot color="#10b981" />
                  {tx('已索引 ')}
                  <b>{num(indexed)}</b>
                </button>
                <button className="row" onClick={() => toggle('no')}>
                  <Dot color={red} />
                  {tx('未索引 ')}
                  <b>{num(total - indexed)}</b>
                </button>
              </div>
            </div>
          </section>
          <Coverage
            rows={full}
            series={series}
            mode={mode}
            setMode={setMode}
            filter={reason}
            choose={choose}
          />
          <section className="panel index-table">
            <div className="headrow wrap">
              <Input value={search} onChange={set} placeholder={tx('搜索 URL...')} />
              {(reason || mode !== 'all') && (
                <Btn
                  sm
                  className="coverage-reset"
                  onClick={() => {
                    setMode('all');
                    choose('');
                  }}
                >
                  {tx('当前筛选：')}
                  {tx(reason || (mode === 'yes' ? '已索引' : '未索引'))} ×
                </Btn>
              )}
              <span className="right fine">
                {tx('共 ')}
                {num(rows.length)}
                {tx(' 个 URL')}
              </span>
              <Export rows={rows} columns={indexColumns} name="索引情况" small />
            </div>
            <Table
              sticky
              classname="inspection-results"
              key={JSON.stringify([w.site, mode, reason, search])}
              cap={50}
              rows={rows}
              click={(r) => focusOn(r)}
              cols={[
                {
                  key: 'url',
                  w: '31.3%',
                  label: 'URL',
                  render: (r) => (
                    <div className="break sensitive" title={r.url}>
                      {path(r.url)}
                    </div>
                  ),
                },
                { key: 'status', label: '索引状态', align: 'left', w: '14.53%', render: asTag },
                {
                  key: 'rich_results',
                  label: '富媒体结果',
                  align: 'left',
                  w: '19.58%',
                  render: (r) =>
                    r.rich_results && !['–', '—', '-'].includes(r.rich_results) ? (
                      <div className="row rich">
                        <Dot color="#10b981" />
                        <span>{r.rich_results}</span>
                      </div>
                    ) : (
                      <span className="muted">—</span>
                    ),
                },
                {
                  key: 'last_crawl',
                  w: '9.26%',
                  label: '最近抓取',
                  render: (r) => <span title={r.last_crawl}>{relative(r.last_crawl, true)}</span>,
                },
                {
                  key: 'checked',
                  w: '11.06%',
                  label: '检查时间',
                  render: (r) => <span title={r.checked}>{relative(r.checked)}</span>,
                },
                {
                  key: '',
                  w: '14.27%',
                  render: (r) => (
                    <div className="row end check-row">
                      {r.gsc ? (
                        <a
                          className="btn small"
                          aria-label={tx('在 GSC 中打开')}
                          title={tx('在 GSC 中打开')}
                          href={r.gsc}
                          onClick={(e) => e.stopPropagation()}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <span>{tx('在 GSC 中打开')}</span>
                          <ExternalLink size={14} />
                        </a>
                      ) : (
                        <Btn
                          sm
                          onClick={(e) => {
                            e.stopPropagation();
                            inspect(r.url);
                          }}
                        >
                          {tx('立即检查')}
                        </Btn>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </section>
        </>
      ) : (
        !base.loading &&
        !local.loading && (
          <Empty
            title={tx('尚无检查记录')}
            icon={<FileSearch size={30} />}
            text={tx('输入本站网址查看 Google 收录状态，或导入覆盖率记录。')}
          >
            <div className="row">
              <Btn primary onClick={() => inspect()}>
                {tx('立即检查')}
              </Btn>
              <Btn onClick={() => open('csv')}>{tx('导入 CSV')}</Btn>
            </div>
          </Empty>
        )
      )}
      <div className="fine between wrap">
        <span>
          {base.data?.date ? tx('已导入 ') + tx(dateZH(base.data.date)) + tx(' 的索引记录。') : ''}
          {plan.enabled ? tx('请保持本站前台打开，以便继续每日轮转。') : tx('本站每日轮转未开启。')}
        </span>
        <div className="row wrap">
          {total > 0 && (
            <span className="coverage-mobile-export">
              <Export rows={rows} columns={indexColumns} name="索引情况" small />
            </span>
          )}
          <Btn sm icon={<Upload />} onClick={() => open('csv')}>
            {tx('导入 CSV')}
          </Btn>
          <Btn sm disabled={!state.data} onClick={() => open('auto')}>
            {tx('轮转设置')}
          </Btn>
        </div>
      </div>
      {focus && (
        <Modal
          title={tx('索引情况')}
          width={700}
          close={() => focusOn(null)}
          footer={
            <>
              <Export rows={[focus]} name="索引情况" columns={indexColumns} small />
              <Btn
                sm
                onClick={() => {
                  focusOn(null);
                  w.detail('page', focus.url);
                }}
              >
                {tx('页面详情')}
              </Btn>
              <Btn
                primary
                sm
                onClick={() => {
                  focusOn(null);
                  inspect(focus.url);
                }}
              >
                {tx('立即检查')}
              </Btn>
            </>
          }
        >
          <div className="line-items">
            {Object.entries(indexColumns).map(([k, v]) => {
              if (!focus[k]) return null;
              return (
                <div key={k}>
                  <small>{tx(v)}</small>
                  <div className="break sensitive">
                    {k === 'gsc' ? (
                      <a href={focus[k]} target="_blank" className="blue" rel="noreferrer">
                        {tx('在 GSC 中打开')}
                      </a>
                    ) : (
                      tx(String(focus[k]))
                    )}
                  </div>
                </div>
              );
            })}
            {Object.entries(focus)
              .filter(
                ([k, v]) =>
                  !(k in indexColumns || ['indexed', 'coverage_state'].includes(k)) && v != null && v !== '',
              )
              .map(([k, v]) => (
                <div key={k}>
                  <small>{tx(labels[k] || k)}</small>
                  <div className="break sensitive">
                    {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                  </div>
                </div>
              ))}
          </div>
        </Modal>
      )}
      {pane === 'auto' && (
        <Rotation
          site={w.site}
          plan={plan}
          base={base.data || {}}
          close={() => open('')}
          fill={inspect}
          importCSV={() => open('csv')}
        />
      )}

      {pane === 'check' && (
        <Modal
          title={tx('立即检查')}
          width={650}
          close={() => !saving && open('')}
          footer={
            <>
              <Btn disabled={saving} onClick={() => open('')}>
                {result ? tx('完成') : tx('取消')}
              </Btn>
              {!result && (
                <Btn primary disabled={saving || items.length < 1 || items.length > 10} onClick={submit}>
                  {saving ? tx('检查中…') : tx('检查 ') + items.length + tx(' 个 URL')}
                </Btn>
              )}
            </>
          }
        >
          <div className="stack">
            <label className="field">
              {tx('完整网址（每行一个）')}
              <textarea
                className="textctl"
                value={urls}
                autoFocus
                rows={5}
                disabled={saving}
                placeholder={rootUrl(w.site)}
                onChange={(e) => {
                  edit(e.target.value);
                  show(null);
                }}
              />
            </label>
            <p className="fine">
              {tx(
                '单次最多 10 个网址。每个网址消耗 1 次 Google URL 检查配额，与已连接账号共享每日配额。结果仅保存到这个私有站。',
              )}
            </p>
            {err && <Problem message={err} />}
            {result &&
              (Array.isArray(result) && result[0]?.status ? (
                <Table
                  rows={result}
                  cols={[{ key: 'url', w: '45%' }, { key: 'status', render: asTag }, 'last_crawl']}
                />
              ) : (
                <pre className="result-json">
                  {typeof result === 'string' ? result : JSON.stringify(result, null, 2)}
                </pre>
              ))}
          </div>
        </Modal>
      )}
      {pane === 'csv' && (
        <ImportReport
          close={() => open('')}
          site={w.site}
          existing={full}
          onSave={async (list) => {
            await saveResults(list);
            open('');
            w.notify('已导入 ' + list.length + ' 个 URL');
          }}
        />
      )}
    </div>
  );
}
export { csvCells } from './inspection-data';
function ImportReport({
  site,
  existing,
  onSave,
  close,
}: {
  site: string;
  existing: Obj[];
  onSave: (list: Obj[]) => Promise<void>;
  close: () => void;
}) {
  const tx = useText();
  const [rows, set] = useState<Obj[]>([]),
    [err, fail] = useState(''),
    [busy, save] = useState(false);
  async function read(file: File) {
    fail('');
    set([]);
    try {
      if (file.size > 8e6) throw Error('文件过大。');
      set(inspectionCSV(site, await file.text()));
    } catch (e) {
      fail(errorText(e));
    }
  }
  return (
    <Modal
      title={tx('导入索引检查记录')}
      close={close}
      footer={
        <>
          <Btn disabled={busy} onClick={close}>
            {tx('取消')}
          </Btn>
          <Btn
            primary
            disabled={busy || !rows.length}
            onClick={async () => {
              save(true);
              try {
                await onSave(rows);
              } catch (e) {
                fail(errorText(e));
              } finally {
                save(false);
              }
            }}
          >
            {tx('合并 ')}
            {num(rows.length)}
            {tx(' 条记录')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <input
          type="file"
          accept=".csv,.tsv"
          onChange={(e) => {
            if (e.target.files?.length) read(e.target.files[0]);
          }}
        />
        <p className="fine">
          {tx('需要 URL 和索引状态列。相同网址会采用本次导入的数据，其他记录保留。当前共 ')}
          {num(existing.length)}
          {tx(' 条记录。')}
        </p>
        {err && <Problem message={err} />}
      </div>
    </Modal>
  );
}
