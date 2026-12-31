'use client';
import React, { useState } from 'react';
import { Search, StickyNote, ChevronRight, ChevronDown } from 'lucide-react';
import {
  useWork,
  useAsync,
  useRead,
  request,
  errorText,
  day,
  compact,
  path,
  num,
  pct,
  fixed,
  queryless,
  rawArgs,
  loadData,
  dateZH,
  type View,
  type Obj,
} from './data';
import {
  Modal,
  Btn,
  IconBtn,
  Copy,
  Ext,
  Wait,
  Table,
  Seg,
  Input,
  Export,
  Problem,
  Empty,
  Arrow,
  labels,
} from './ui';
import { Chart, KPIs } from './chart';
import { pairQueries, alignRows, useDaily, useMetrics } from './dashboard';
import { shortRange } from './timeline';
import { useText } from './i18n';
import { publishCoverage } from './rotation';
import { statusColor } from './inspection-data';
type Item = { type: string; value: string };
function urlMatches(a: string, b: string) {
  try {
    const u = new URL(a),
      v = new URL(b);
    return (
      u.origin === v.origin &&
      u.pathname.replace(/\/$/, '') === v.pathname.replace(/\/$/, '') &&
      u.search === v.search
    );
  } catch {
    return a === b;
  }
}

function Inspection({ url }: { url: string }) {
  const w = useWork(),
    tx = useText(),
    [busy, wait] = useState(false),
    [err, fail] = useState(''),
    [output, show] = useState<Obj | null>(null),
    [confirm, setConfirm] = useState(false);
  const last = useAsync('last-inspection-' + w.site + '-' + url, () =>
    request('coverage', { action: 'lookup', site: w.site, url }),
  );
  const current = output?.row || last.data?.row;
  async function submit() {
    wait(true);
    fail('');
    try {
      const data = await request('coverage', {
        action: 'inspect',
        site: w.site,
        urls: [url],
        requestId: crypto.randomUUID(),
        confirmed: true,
      });
      if (data.rows?.length) {
        show({ row: data.rows[0] });
        publishCoverage(w.site, true);
        w.notify('已更新索引记录');
      } else show({ raw: typeof data.raw === 'string' ? data.raw : JSON.stringify(data.raw) });
      setConfirm(false);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel p16 stack tight">
      <div className="between wrap">
        <b>{tx('索引情况')}</b>
        <Btn sm disabled={busy} onClick={() => setConfirm(true)}>
          {tx('检查收录')}
        </Btn>
      </div>
      {confirm && (
        <div className="stack tight">
          <p className="fine">{tx('将使用 1 次实时网址检查额度，结果保存在索引情况。')}</p>
          <div className="row">
            <Btn sm disabled={busy} onClick={() => setConfirm(false)}>
              {tx('取消')}
            </Btn>
            <Btn sm primary disabled={busy} onClick={submit}>
              {tx(busy ? '检查中…' : '确认检查')}
            </Btn>
          </div>
        </div>
      )}
      {err && <Problem message={err} />}
      {output?.raw ? (
        <pre className="break">{output.raw}</pre>
      ) : current ? (
        <>
          <div className="row">
            <span className="dot" style={{ background: statusColor(current.status || '') }} />
            <b>{current.status}</b>
          </div>
          <div className="fine row wrap">
            <span>
              {tx('检查时间')} {current.checked || '—'}
            </span>
            <span>
              {tx('上次抓取')} {current.last_crawl || '—'}
            </span>
          </div>
          {current.rich_results && (
            <small className="break">
              {typeof current.rich_results === 'string'
                ? current.rich_results
                : JSON.stringify(current.rich_results)}
            </small>
          )}
        </>
      ) : (
        <small>{last.loading ? tx('正在读取…') : last.error || tx('暂无检查记录')}</small>
      )}
    </section>
  );
}
function RelevantNotes({ url }: { url: string }) {
  const w = useWork(),
    tx = useText();
  const notes = useRead('get_notes', { site_url: w.site, limit: 500 });
  const relevant = (notes.data?.notes || []).filter(
    (n: Obj) => n.scope === 'specific' && n.page_urls?.some((s: string) => urlMatches(s, url)),
  );
  return (
    <section className="panel p16 stack tight">
      <div className="between">
        <b>
          {tx('相关笔记')}
          {notes.data ? ' · ' + relevant.length : ''}
        </b>
        <Btn sm onClick={() => w.detail('note', { page: url })}>
          {tx('新建笔记')}
        </Btn>
      </div>
      <Wait state={notes}>
        {relevant.length === 0 ? (
          <small>{tx('暂无指定此页面的笔记')}</small>
        ) : (
          relevant.map((n: Obj) => (
            <button key={n.id} className="detail-note" onClick={() => w.detail('noteManage', { note: n })}>
              <span className="fine">{tx(dateZH(n.date))}</span>
              <span className="break">{n.title}</span>
              <ChevronRight size={12} />
            </button>
          ))
        )}
      </Wait>
    </section>
  );
}
function LinkedPlatform({ url, view }: { url: string; view: View }) {
  const tx = useText(),
    w = useWork(),
    [kind, pick] = useState('');
  const days = Math.min(480, view.days),
    range = { site_url: view.site, days, ...(view.end ? { end_date: view.end } : {}), limit: 100 };
  const isBing = kind === 'bing';
  const result = useAsync(
    'joined-' + kind + JSON.stringify(range) + url,
    async () => {
      const [a, b] = await Promise.allSettled(
        isBing
          ? [
              loadData('get_bing_search', range),
              loadData('get_bing_crawl', { site_url: view.site, limit: 100 }),
            ]
          : [loadData('get_yandex_indexing', range), loadData('get_yandex_links', range)],
      );
      const first = a.status === 'fulfilled' ? a.value : {},
        second = b.status === 'fulfilled' ? b.value : {};
      const rows = (
        isBing ? [...(first.pages || []), ...(first.lost_pages || [])] : first.events || []
      ).filter((r: Obj) => urlMatches(r.page || r.url, url));
      const detail = (isBing ? second.issues || [] : second.links || []).filter((r: Obj) =>
        urlMatches(r.destination || r.url, url),
      );
      return {
        rows,
        detail,
        errors: [a, b].flatMap((t) => (t.status === 'rejected' ? [errorText(t.reason)] : [])),
        period: first.period,
      };
    },
    !!kind,
  );
  const { rows = [], detail = [], errors = [], period } = result.data || {};
  return (
    <section className="panel p16 stack tight">
      <div className="between wrap">
        <b>{tx('其他搜索引擎')}</b>
        <div className="row">
          {['bing', 'yandex'].map((v) => (
            <Btn key={v} sm primary={kind === v} onClick={() => pick(kind === v ? '' : v)}>
              {v === 'bing' ? 'Bing' : 'Yandex'}
            </Btn>
          ))}
        </div>
      </div>
      {kind && (
        <Wait state={result}>
          {period && <small>{shortRange(period.start, period.end, tx)}</small>}
          {!!errors.length && (
            <div className="row wrap">
              <span className="fine break">{errors.join(' ')}</span>
              <Btn sm onClick={() => w.nav({ tab: 'settings_general' })}>
                {tx('管理连接')}
              </Btn>
            </div>
          )}
          {rows.length > 0 && (
            <Table
              rows={rows}
              cols={
                isBing ? ['clicks', 'impressions', 'ctr', 'position'] : ['event', 'event_date', 'last_access']
              }
            />
          )}
          {detail.length > 0 && (
            <Table
              rows={detail}
              cols={isBing ? ['http_code', 'issue', 'inlinks'] : ['source', 'discovered']}
            />
          )}
          {!rows.length && !detail.length && errors.length < 2 && (
            <small>{tx('当前平台返回的样本中没有匹配的网址。')}</small>
          )}
          <small>{tx('每组最多查看 100 条匹配前的记录。')}</small>
        </Wait>
      )}
    </section>
  );
}

export function Detail({ type, value, close }: { type: string; value: string; close: () => void }) {
  const [stack, change] = useState<Item[]>([{ type, value }]);
  const tx = useText(),
    w = useWork();
  const current = stack[stack.length - 1];
  const page = current.type === 'page';
  return (
    <Modal
      title={
        <span className="row">
          {stack.length > 1 && (
            <Btn sm onClick={() => change((s) => s.slice(0, -1))}>
              {tx('返回')}
            </Btn>
          )}
          {tx(page ? '页面详情' : '查询词详情')}
        </span>
      }
      close={close}
      klass="detail-drawer"
      width={730}
    >
      <Panel
        key={current.type + ':' + current.value}
        item={current}
        jump={(i) => change((prev) => [...prev.slice(-19), i])}
      />
    </Modal>
  );
}
function Panel({ item, jump }: { item: Item; jump: (v: Item) => void }) {
  const { type, value } = item,
    tx = useText(),
    w = useWork(),
    page = type === 'page',
    other = page ? 'query' : 'page';
  const [duration, set] = useState('current'),
    [term, search] = useState(''),
    [exclude, omit] = useState(false),
    [sitemap, restrict] = useState(false);
  const view: View = {
    site: w.site,
    tab: w.tab,
    type: !page && queryless(w.type) ? 'web' : w.type,
    days: w.days,
    compare: w.compare,
    start: w.start,
    end: w.end,
    prevStart: w.prevStart,
    prevEnd: w.prevEnd,
    ...(duration === 'current'
      ? { live: w.live, gsc: w.gsc, finalOnly: w.finalOnly }
      : {
          days: +duration,
          start: '',
          end: '',
          prevStart: '',
          prevEnd: '',
          compare: w.compare === 'off' ? 'off' : 'previous',
        }),
    filters: [
      ...w.filters.filter(
        (f) => f.dimension !== type && !(type === 'query' && f.dimension === 'brandedClassification'),
      ),
      { dimension: type, operator: 'equals', expression: value },
    ],
  };
  const unsupported = page && queryless(view.type);
  const daily = useDaily(view),
    metrics = useMetrics();
  const detail = useAsync(
    'detail-' + other + JSON.stringify(view) + sitemap + exclude,
    async () => {
      if (!page && !view.live && (exclude || sitemap)) {
        const x = await loadData('get_query_detail', {
          site_url: w.site,
          query: value,
          days: Math.max(7, Math.min(view.days, 180)),
          exclude_locale_prefix: exclude,
          sitemap_only: sitemap,
          limit: 100,
          search_type: view.type,
        });
        return {
          rows: x.top_pages || [],
          truncated: x.truncated || x.top_pages?.length >= 100,
          filtered: true,
        };
      }
      const { a, b } = await pairQueries(view, [other], 1000);
      const v = alignRows(a, b, other);
      return { rows: v.rows, lost: v.lost, truncated: a.has_more || b?.has_more };
    },
    !unsupported,
  );
  const r = daily.data,
    all = detail.data?.rows || [];
  const lower = term.trim().toLowerCase();
  const rows = all.filter((x: Obj) => !lower || x[other]?.toLowerCase().includes(lower));
  const target = page ? value : 'https://www.google.com/search?q=' + encodeURIComponent(value);
  const clicks = all.reduce((s: number, p: Obj) => s + (p.clicks || 0), 0);
  const impressions = all.reduce((s: number, p: Obj) => s + (p.impressions || 0), 0);
  const anon =
    page &&
    r?.totals &&
    detail.data &&
    !detail.data?.truncated &&
    !view.filters.some((f) => f.dimension === 'query') &&
    r.totals.impressions > impressions;
  const label = page ? '查询词' : '页面';
  return (
    <div className="stack panel-flow">
      <div>
        <h2 className="break sensitive">{value}</h2>
        <div className="row wrap">
          <Copy value={value} />
          {/^https?:\/\//i.test(target) && (
            <Ext href={target} className="btn small">
              {tx(page ? '打开页面' : 'Google 搜索')}
            </Ext>
          )}
          {!page && !w.user.reader && (
            <Btn sm onClick={() => w.detail('rankImport', { keywords: [value] })}>
              {tx('添加追踪')}
            </Btn>
          )}
          <Btn sm onClick={() => w.nav({ ...view, gsc: undefined, tab: '' })}>
            {tx('筛选 GSC')}
          </Btn>
        </div>
      </div>
      <div className="row wrap">
        <Seg
          options={[
            ['current', tx('当前周期')],
            ['7', tx('7 天')],
            ['28', tx('28 天')],
            ['90', tx('90 天')],
            ['180', tx('180 天')],
          ]}
          small
          value={duration}
          onChange={set}
        />
        {r && <span className="fine">{shortRange(r.start, r.end, tx)}</span>}
      </div>
      <Wait state={daily}>
        {r && (
          <>
            <KPIs data={r.totals} active={metrics.active} toggle={metrics.toggle} compare={r.hasCompare} />
            <section className="panel">
              <div className="headrow">
                <b>{tx('搜索表现')}</b>
                <div className="grow" />
                <Export rows={r.rows} name="每日趋势" small />
              </div>
              <Chart rows={r.rows} height={206} keys={metrics.active} compare={r.hasCompare} />
            </section>
          </>
        )}
      </Wait>
      {page && !w.user.reader && <Inspection url={value} />}
      {!unsupported && (
        <section className="panel">
          <div className="headrow wrap">
            <b>
              {tx(label)}
              {detail.data ? ' · ' + num(all.length) : ''}
            </b>
            <div className="grow" />
            <Input placeholder={tx(page ? '搜索查询词…' : '搜索页面…')} value={term} onChange={search} />
            <Export rows={rows} name={label} small />
          </div>
          {!page && !view.live && (
            <div className="row wrap p12">
              <label className="label-row">
                <input type="checkbox" checked={exclude} onChange={(e) => omit(e.target.checked)} />
                {tx('排除多语言前缀')}
              </label>
              <label className="label-row">
                <input type="checkbox" checked={sitemap} onChange={(e) => restrict(e.target.checked)} />
                {tx('仅站点地图')}
              </label>
              {detail.data?.filtered && (
                <small>
                  {tx('仅筛选此列表，取近')} {Math.max(7, Math.min(view.days, 180))} {tx('天')}
                </small>
              )}
            </div>
          )}
          {anon && (
            <p className="fine p12">
              {tx('匿名查询贡献了 ')}
              {num(Math.max(0, r.totals.clicks - clicks))}
              {tx(' 次点击和 ')}
              {num(r.totals.impressions - impressions)} {tx('次展示')}
            </p>
          )}
          <Wait state={detail} table>
            <Table
              rows={rows}
              cols={[{ key: other, w: '44%' }, 'clicks', 'impressions', 'ctr', 'position']}
              defaultSort="clicks"
              click={(v) => jump({ type: other, value: v[other] })}
              cap={100}
            />
          </Wait>
          {detail.data?.truncated && (
            <p className="fine p12">{tx('仅展示部分数据。可在导出数据里获取更多。')}</p>
          )}
        </section>
      )}
      {page && !w.user.reader && (
        <>
          <RelevantNotes url={value} />
          <LinkedPlatform url={value} view={view} />
        </>
      )}
    </div>
  );
}
