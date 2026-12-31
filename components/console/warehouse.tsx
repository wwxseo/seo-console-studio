'use client';
import React, { useRef, useState } from 'react';
import { Database, Download, RefreshCw } from 'lucide-react';
import { useWork, useAsync, request, clearReads, errorText, csv, download, day, num, type Obj } from './data';
import { Btn, Select, Notice, Problem, Busy } from './ui';
import { Setup, useConnections } from './connections';

const labels: Record<string, [string, string]> = {
  performance: ['Google 每日表现', 'Google daily'],
  terms: ['查询词', 'Queries'],
  pages: ['页面', 'Pages'],
  countries: ['国家和地区', 'Countries'],
  devices: ['设备', 'Devices'],
  appearances: ['搜索外观', 'Appearance'],
  paths: ['查询词 × 页面', 'Query × page'],
  breakdown: ['查询词 × 页面 × 设备 × 国家', 'Query × page × device × country'],
  surfaces: ['页面 × 设备 × 国家', 'Page × device × country'],
  termDays: ['查询词 × 日期', 'Query × day'],
  pageDays: ['页面 × 日期', 'Page × day'],
  markets: ['国家 × 页面', 'Country × page'],
  bingSearch: ['Bing 搜索', 'Bing search'],
  bingCrawl: ['Bing 抓取', 'Bing crawl'],
  yandexIndex: ['Yandex 索引', 'Yandex indexing'],
  yandexLinks: ['Yandex 外链', 'Yandex links'],
  yandexHealth: ['Yandex 问题', 'Yandex issues'],
  yandexSearch: ['Yandex 搜索', 'Yandex search'],
  notes: ['笔记', 'Notes'],
  bingQueries: ['Bing 搜索词', 'Bing queries'],
  bingPages: ['Bing 页面', 'Bing pages'],
  yandexQueries: ['Yandex 搜索词', 'Yandex queries'],
  yandexPages: ['Yandex 页面', 'Yandex pages'],
  topics: ['主题分组', 'Topics'],
  groups: ['分组规则', 'Segments'],
  tracking: ['追踪词', 'Tracked keywords'],
  google: ['Google 直连', 'Google direct'],
  bing: ['Bing 直连', 'Bing direct'],
  yandex: ['Yandex 直连', 'Yandex direct'],
  bridge: ['迁入历史', 'Migrated history'],
  import: ['文件导入', 'File import'],
  ok: ['成功', 'OK'],
  partial: ['部分数据', 'Partial'],
  error: ['失败', 'Error'],
  empty: ['未返回记录', 'No results'],
  preserved: ['保留原记录', 'Preserved'],
};
const sets = Object.keys(labels).slice(0, Object.keys(labels).indexOf('notes'));
const pnames: Record<string, string> = {
  gsc: 'Google Search Console',
  bing: 'Bing Webmaster',
  yandex: 'Yandex Webmaster',
};
const provider = (d: string) => (d.startsWith('bing') ? 'bing' : d.startsWith('yandex') ? 'yandex' : 'gsc');
const jsonFile = (label: string, data: any) =>
  download(label + '.json', JSON.stringify(data), 'application/json');
const range = (start: string, end: string) => start + ' – ' + end;
const cutoff = (period: number, end: string) => day(1 - period, end);
const read = (data: Obj) => request('warehouse', data);
const states = ['performance', 'bingSearch', 'yandexSearch'];
function DirectAccess({ site, onComplete }: { site: string; onComplete: () => void }) {
  const w = useWork(),
    en = w.profile.lang === 'en',
    c = useConnections(site),
    [edit, set] = useState('');
  const reuse = useAsync(
    'reuse:' + site + ':' + edit,
    () => read({ site, action: 'reusable', provider: edit }),
    !!edit,
  );
  const [refSite, chooseRef] = useState('');
  if (c.state.error) return <Problem message={c.state.error} retry={c.state.retry} />;
  if (!c.saved) return <Busy />;
  const text = (a: string, b: string) => (en ? b : a);
  return (
    <div className="stack tight">
      {Object.entries(pnames).map(([k, name]) => {
        const direct = c.saved.providers[k].connected,
          active = edit === k;
        return (
          <div key={k} className="panel p12 stack tight">
            <div className="row wrap">
              <b className="grow">{name}</b>
              <span className={direct ? 'good' : 'muted'}>
                {direct
                  ? k === 'gsc' && c.saved.providers[k].authKind === 'refresh'
                    ? text('已直连 · OAuth 自动续期', 'Direct · OAuth refresh')
                    : text('已直连', 'Direct')
                  : text('未直连', 'Not connected')}
              </span>
              <Btn
                sm
                disabled={!!c.busy}
                aria-expanded={active}
                onClick={() => {
                  c.fail('');
                  chooseRef('');
                  set(active ? '' : k);
                }}
              >
                {active
                  ? text('收起', 'Close')
                  : direct
                    ? text('更新授权', 'Update')
                    : text('授权', 'Connect')}
              </Btn>
            </div>
            {active && (
              <>
                <div className="fine">
                  {k === 'gsc'
                    ? text(
                        '只读授权会用于搜索数据、品牌分类、索引检查与站点地图。当前属性',
                        'Read access covers search, brand filters, URL Inspection and sitemaps. Property',
                      ) +
                      ' ' +
                      site
                    : k === 'bing'
                      ? text(
                          '使用有权访问该站点的 Bing Webmaster API Key。本站只请求读取接口。',
                          'Enter the Bing Webmaster API key for the verified site. Only read operations are used.',
                        )
                      : text(
                          '使用已验证此站点的 Yandex Webmaster 只读 OAuth 令牌。',
                          'Use the Yandex Webmaster read-only OAuth token for the verified host.',
                        )}
                </div>
                {reuse.data?.sites?.length > 0 && (
                  <>
                    <div className="row wrap">
                      <span>{text('复用其他属性的授权', 'Reuse authorization')}</span>
                      <Select
                        disabled={!!c.busy}
                        options={['', ...reuse.data.sites]}
                        value={refSite}
                        aria-label={text('已连接的属性', 'Connected property')}
                        onChange={chooseRef}
                      />
                      <Btn
                        sm
                        disabled={!refSite || !!c.busy}
                        onClick={async () => {
                          if (
                            !refSite ||
                            !confirm(
                              text(
                                '验证并复用授权？会为当前属性单独保存，今后可分别断开。',
                                'Verify access and save a separate binding for this property?',
                              ),
                            )
                          )
                            return;
                          if (await c.apply(k, 'connect', { reuseSite: refSite })) {
                            set('');
                            chooseRef('');
                            onComplete();
                          }
                        }}
                      >
                        {text('验证并连接', 'Verify access')}
                      </Btn>
                    </div>
                    <small>
                      {text(
                        '每次都会向平台核对该属性的读取权限。',
                        'The platform verifies access for each property.',
                      )}
                    </small>
                  </>
                )}
                <Setup
                  key={k}
                  name={k}
                  c={c}
                  done={() => {
                    set('');
                    onComplete();
                  }}
                />
                {direct && (
                  <button
                    type="button"
                    className="fine bad"
                    disabled={!!c.busy}
                    onClick={async () => {
                      if (
                        confirm(
                          text(
                            '仅移除本站保存的授权，保留历史记录。继续吗？',
                            'Disconnect this credential and keep the history?',
                          ),
                        ) &&
                        (await c.apply(k, 'disconnect'))
                      ) {
                        set('');
                        onComplete();
                      }
                    }}
                  >
                    {text('断开此连接', 'Disconnect')}
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Warehouse({ initial }: { initial: string }) {
  const w = useWork(),
    en = w.profile.lang === 'en',
    t = (a: string, b: string) => (en ? b : a),
    f = (s: string) => labels[s]?.[en ? 1 : 0] || s;
  const [choice, select] = useState(initial || ''),
    site = choice || initial || '';
  const [rev, reload] = useState(0),
    [entry, enter] = useState(''),
    [dataset, pick] = useState('performance'),
    [channel, type] = useState('web'),
    [limit, cap] = useState('5000'),
    [start, from] = useState(day(-29)),
    [end, to] = useState(day(-2));
  const [progress, setProgress] = useState(''),
    [message, setMessage] = useState(''),
    [error, fail] = useState(''),
    [payload, show] = useState<Obj | null>(null),
    [series, open] = useState<Obj | null>(null),
    [report, setReport] = useState('get_dashboard');
  const ctrl = useRef(false);
  const stop = useRef(false);
  const [collecting, setCollecting] = useState(false),
    [progressRows, log] = useState<string[]>([]);
  React.useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  const status = useAsync('data-center:' + site + ':' + rev, () => read({ action: 'status', site }));
  const d = status.data;
  const seenRange = useRef('');
  React.useEffect(() => {
    if (!d || seenRange.current === site || !site) return;
    seenRange.current = site;
    const latest = d.days
      ?.filter((r: Obj) => r.channel === 'web' && r.dataset === 'performance')
      .map((r: Obj) => r.last)
      .sort()
      .at(-1);
    const last = latest || day(-2);
    from(cutoff(28, last));
    to(last);
  }, [d, site]);
  const refresh = () => {
    clearReads();
    reload((i) => i + 1);
  };
  async function run(label: string, task: () => Promise<string>, refreshState = true) {
    if (ctrl.current) return;
    ctrl.current = true;
    setProgress(label);
    fail('');
    setMessage('');
    try {
      setMessage(await task());
    } catch (e) {
      fail(errorText(e));
    } finally {
      ctrl.current = false;
      setProgress('');
      if (refreshState) refresh();
    }
  }
  const busy = !!progress;
  const [runningAll, setRunningAll] = useState(false);
  const [liveBatch, setLiveBatch] = useState<Obj | null>(null);
  const batchStatus = useAsync('official-refresh:' + rev, () => request('refresh', { action: 'status' }));
  const refreshInfo = liveBatch || batchStatus.data;
  const refreshAll = (action: 'next' | 'retry') => {
    if (busy || runningAll || !refreshInfo?.total) return;
    stop.current = false;
    setRunningAll(true);
    run(t('采集已授权站点', 'Collecting connected properties'), async () => {
      let info = refreshInfo;
      try {
        const today = info.day;
        for (let i = 0; i < refreshInfo.total + 1 && !stop.current; i++) {
          info = await request('refresh', { action: i === 0 ? action : 'next', confirmed: true });
          setLiveBatch(info);
          setProgress(t('采集进度 ', 'Progress ') + info.complete + ' / ' + info.total);
          if (info.state !== 'pending' || today !== info.day) break;
        }
        return info.state === 'running'
          ? t('另一轮采集正在进行，请稍后刷新。', 'Another collection is running. Refresh to see progress.')
          : info.state === 'completed'
            ? t('本次数据已保存。', 'Collection saved.')
            : info.failed
              ? t('有未完成的项目，请核对下方记录。', 'Review incomplete items below.')
              : t('进度已保存，可继续采集。', 'Progress saved. Resume at any time.');
      } finally {
        setRunningAll(false);
        setLiveBatch(null);
      }
    });
  };

  const backup = () =>
    run(
      t('正在备份', 'Exporting'),
      async () => {
        const manifest = await read({ site, action: 'manifest' });
        const out: BlobPart[] = [];
        const part = (kind: string, data: Obj) =>
          out.push(new Blob([JSON.stringify({ kind, ...data }) + '\n']));
        part('manifest', { ...manifest, exported: new Date().toISOString() });
        part('work', await read({ site, action: 'records' }));
        const series = new Set<string>();
        for (const r of manifest.days) {
          const id = r.dataset + '|' + r.channel;
          if (series.has(id)) continue;
          series.add(id);
          const subset = manifest.days.filter((d: Obj) => d.dataset === r.dataset && d.channel === r.channel);
          const start = subset.map((v: Obj) => v.first).sort()[0],
            last = subset
              .map((v: Obj) => v.last)
              .sort()
              .at(-1);
          for (let low = start; low <= last; low = day(5000, low)) {
            const value = await read({
              action: 'export',
              site,
              dataset: r.dataset,
              channel: r.channel,
              start: low,
              end: day(4999, low) < last ? day(4999, low) : last,
            });
            part('daily', value);
          }
        }
        let i = 0;
        for (const r of manifest.windows) {
          setProgress(
            t('正在备份 ', 'Exporting ') + ++i + ' / ' + manifest.windows.length + ' · ' + f(r.dataset),
          );
          const item = await read({ action: 'packed', site, ...r });
          part('window', item);
        }
        const verify = await read({ site, action: 'manifest' });
        if (JSON.stringify(verify) !== JSON.stringify(manifest))
          throw Error(t('数据已更新，请重新备份。', 'Data changed, repeat export.'));
        download(
          'search-' + site.replace(/[^a-zA-Z0-9.-]+/g, '-') + day(0) + '.jsonl',
          new Blob(out),
          'application/x-ndjson',
        );
        return t(
          '备份已生成。请将包含真实数据的文件保存在安全位置。',
          'Backup ready. Keep this file private.',
        );
      },
      false,
    );
  const unsupported = (k: string, ch: string) =>
    ['genai', 'discover'].includes(ch) && ['terms', 'termDays', 'paths', 'breakdown'].includes(k);
  const opts = Object.fromEntries(sets.filter((k) => !unsupported(k, channel)).map((k) => [k, f(k)]));
  const source = provider(dataset);
  const selected = {
    site,
    channel: source === 'gsc' ? channel : 'web',
    dataset,
    start,
    end,
    limit: Number(limit),
  };
  const inspect = async (s: Obj) => {
    if (
      ['performance', 'bingSearch', 'bingCrawl', 'yandexIndex', 'yandexSearch', 'yandexLinks'].includes(
        s.dataset,
      )
    ) {
      const data = await read({ ...s, site, action: 'days' });
      open({ ...data, dataset: s.dataset });
    } else {
      const r = await read({ ...s, site, limit: 40, action: 'window' });
      show({ label: f(s.dataset), value: r.data });
    }
  };
  const sync = () => {
    const mode = 'direct';
    const name = f(source === 'gsc' ? 'google' : source);
    run(name, async () => {
      const r = await read({ ...selected, action: 'sync', confirmed: true, mode });
      if (r.count) await inspect(selected);
      return (
        name +
        ' · ' +
        f(r.state) +
        ' · ' +
        num(r.count) +
        ' ' +
        t('条', 'rows') +
        (r.detail ? ' · ' + r.detail : '')
      );
    });
  };
  async function exportWindow(z: Obj) {
    const req = {
      action: 'window',
      site,
      channel: z.channel,
      dataset: z.dataset,
      start: z.start,
      end: z.end,
      limit: 5000,
    };
    const { data, count, ...meta } = await read(req);
    if (Array.isArray(data.rows)) {
      while (data.rows.length < count) {
        const r = await read({ ...req, offset: data.rows.length });
        if (!r.data.rows.length || r.collected !== meta.collected)
          throw Error(t('窗口内容已更新，请重新下载。', 'Window changed, retry export.'));
        data.rows.push(...r.data.rows);
      }
      if (data.rows.length) csv(z.dataset + '-' + z.start + '-' + z.end, data.rows);
      else jsonFile(z.dataset + '-' + z.end, { ...req, ...meta, data });
    } else jsonFile(z.dataset + '-' + z.end, { ...req, ...meta, data });
    return t('已导出', 'Exported');
  }
  const registered = d?.registered;
  const available = Array.from(
    new Set<string>([...w.sites, ...(d?.entries || []).map((v: Obj) => v.site), ...(site ? [site] : [])]),
  );
  const connected = (key: string) => !!d?.providers?.[key]?.connected;
  const canCollect = ['gsc', 'bing', 'yandex'].some(connected);
  const backfill = (monthly = false) => {
    if (!end || end > day(0)) {
      fail(t('请选择有效结束日期。', 'Pick a valid end date.'));
      return;
    }
    const mode = 'direct';
    const jobs: Obj[] = [];
    const add = (dataset: string, n: number, last = end, limit = 5000) =>
      jobs.push({ dataset, start: cutoff(n, last), end: last, limit, channel: 'web' });
    if (monthly) {
      // Use complete calendar months only, anchored at the chosen end date.
      const anchor = new Date(day(1, end).slice(0, 7) + '-01T00:00:00Z');
      for (let i = 0; i < 12; i++) {
        const last = day(-1, anchor.toISOString().slice(0, 10));
        anchor.setUTCMonth(anchor.getUTCMonth() - 1);
        add('pages', Number(last.slice(-2)), last, 25000);
      }
    } else if (connected('gsc')) {
      add('performance', 480);
      for (const last of [end, day(-28, end)]) {
        add('terms', 28, last, 50000);
        add('pages', 28, last, 25000);
        add('countries', 28, last, 1000);
        add('devices', 28, last, 1000);
      }
      add('paths', 28, end, 25000);
      // Daily windows support arbitrary subranges and note comparisons.
      for (let i = 0; i < 8; i++) {
        add('termDays', 7, day(-7 * i, end), 50000);
        add('pageDays', 7, day(-7 * i, end), 25000);
      }
    }
    if (!monthly && connected('bing')) {
      add('bingSearch', 28);
      add('bingSearch', 28, day(-28, end));
      add('bingCrawl', 180);
      add('bingQueries', 180);
      add('bingPages', 180);
    }
    if (!monthly && connected('yandex')) {
      add('yandexSearch', 90);
      add('yandexIndex', 28);
      add('yandexLinks', 28);
      add('yandexHealth', 28);
      add('yandexQueries', 14);
      add('yandexPages', 14);
    }
    if (
      !jobs.length ||
      !confirm(
        t(
          '将从' +
            '已授权的官方平台' +
            '为 ' +
            site +
            ' 读取 ' +
            jobs.length +
            ' 份报表，截至 ' +
            end +
            '。仅保存到本站。请保持此页面打开。',
          'Read ' +
            jobs.length +
            ' reports for ' +
            site +
            ' through ' +
            end +
            ' and save on this site? Keep this page open.',
        ),
      )
    )
      return;
    stop.current = false;
    log([]);
    run(t('批量采集', 'Collecting'), async () => {
      let done = 0,
        failed = 0;
      setCollecting(true);
      try {
        for (const job of jobs) {
          if (stop.current) break;
          const label = f(job.dataset) + ' · ' + job.end;
          setProgress(done + failed + 1 + ' / ' + jobs.length + ' · ' + label);
          try {
            const r = ['bingQueries', 'bingPages', 'yandexQueries', 'yandexPages'].includes(job.dataset)
              ? await request(job.dataset.startsWith('bing') ? 'bing-history' : 'yandex-report', {
                  site_url: site,
                  kind: 'collectDetails',
                  dimension: job.dataset.endsWith('Queries') ? 'QUERY' : 'URL',
                  confirmed: true,
                })
              : await read({ ...job, action: 'sync', site, confirmed: true, mode });
            log((old) => [...old, label + ' · ' + f(r.state) + ' · ' + num(r.count)]);
            done++;
          } catch (e: any) {
            failed++;
            log((old) => [...old, label + ' · ' + errorText(e)]);
            if ([401, 429].includes(e?.status)) {
              stop.current = true;
              break;
            }
          }
        }
      } finally {
        setCollecting(false);
      }
      return (
        (stop.current ? t('已停止', 'Stopped') : t('采集结束', 'Finished')) +
        ' · ' +
        done +
        '/' +
        jobs.length +
        ' · ' +
        t('失败 ', 'Failed ') +
        failed
      );
    });
  };
  const when = (time: number) => new Date(time).toLocaleString(en ? 'en-US' : 'zh-CN', { hour12: false });
  const setSite = (s: string) => {
    log([]);
    select(s);
    show(null);
    open(null);
    fail('');
    setMessage('');
    const url = new URL(location.href);
    url.searchParams.set('site', s);
    url.searchParams.set('section', 'data');
    history.replaceState({}, '', url.pathname + url.search);
  };
  const table = (head: string[], rows: React.ReactNode[][]) => (
    <div className="warehouse-scroll">
      <table>
        <thead>
          <tr>
            {head.map((v, i) => (
              <th key={i}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="stack warehouse">
      <div className="between wrap">
        <h2>{t('数据中心', 'Data center')}</h2>
        <Btn sm disabled={busy} onClick={refresh} icon={<RefreshCw size={14} />}>
          {t('刷新', 'Reload')}
        </Btn>
      </div>
      {status.error && <Problem message={status.error} retry={status.retry} />}
      {refreshInfo?.total > 0 && (
        <div className="panel p12 stack">
          <div className="between wrap">
            <div>
              <strong>
                {t('全站采集', 'All properties')} · {refreshInfo.day}
              </strong>
              <div className="fine">
                Google {refreshInfo.covered.gsc} · Bing {refreshInfo.covered.bing} · Yandex{' '}
                {refreshInfo.covered.yandex}
              </div>
            </div>
            <div className="row wrap">
              {runningAll ? (
                <Btn
                  sm
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  {t('本批结束后暂停', 'Pause after batch')}
                </Btn>
              ) : refreshInfo.state === 'running' ? (
                <span>{t('采集中', 'In progress')}</span>
              ) : refreshInfo.state === 'completed' ? (
                <span>{t('本次已完成', 'Completed')}</span>
              ) : refreshInfo.remaining > 0 ? (
                <Btn sm primary disabled={busy} onClick={() => refreshAll('next')}>
                  {refreshInfo.complete ? t('继续采集', 'Resume') : t('采集全部站点', 'Collect all')}
                </Btn>
              ) : (
                <Btn sm disabled={busy || !refreshInfo.retryable} onClick={() => refreshAll('retry')}>
                  {refreshInfo.retryable
                    ? t('重试失败项', 'Retry failures')
                    : t('接口限流中', 'Rate limited')}
                </Btn>
              )}
            </div>
          </div>
          <div className="fine">
            {t('目标日期截至 ', 'Target through ')}
            {refreshInfo.through} · {t('已完成 ', 'Completed ')}
            {refreshInfo.complete} / {refreshInfo.total} · {t('失败 ', 'Failed ')}
            {refreshInfo.failed} · {t('提示 ', 'Warnings ')}
            {refreshInfo.warnings}
          </div>
          <div className="fine">
            {t(
              '按北京时间分批采集官方数据，重复执行只补缺项。手动采集时请保持页面打开，关闭后可从已保存的进度继续。',
              'Uses official APIs and Beijing time. Keep this page open during a manual run. Resume later without repeating successful work.',
            )}
          </div>
          {(refreshInfo.issues.length > 0 || refreshInfo.samples.length > 0) && (
            <details>
              <summary>{t('查看失败与数据范围提示', 'Review failures and coverage')}</summary>
              {[...refreshInfo.issues, ...refreshInfo.samples].map((x: Obj, i: number) => (
                <div key={i} className="fine break">
                  {d?.entries?.[x.property - 1]?.site || '#' + x.property} · {f(x.dataset)} ·{' '}
                  {x.code
                    ? 'HTTP ' + x.code + (x.retryAfter ? ' · ' + x.retryAfter + ' s' : '')
                    : f(x.state) + ' · ' + num(x.rows)}
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      {batchStatus.error && <Problem message={batchStatus.error} retry={batchStatus.retry} />}

      {available.length > 0 && (
        <Select
          aria-label={t('选择数据站点', 'Property')}
          value={site}
          options={available}
          disabled={busy}
          onChange={setSite}
        />
      )}
      <div role="status" aria-live="polite">
        {error ? <span className="bad">{error}</span> : progress || message || null}
      </div>
      {!d ? (
        !status.error && <Busy />
      ) : (
        <>
          <div className="stack tight">
            <div className="row wrap">
              <strong className="grow">
                {t('本站属性', 'Local properties')} · {d.entries.length}
              </strong>
              <span className="pill">{t('独立模式', 'Independent')}</span>
            </div>
            <form
              className="row wrap"
              onSubmit={(e) => {
                e.preventDefault();
                if (entry.trim())
                  run(t('登记中', 'Registering'), async () => {
                    const v = await read({
                      action: 'register',
                      site: entry.trim(),
                      updated: d.updated,
                      confirmed: true,
                    });
                    const s = v.entries.find((e: Obj) => e.site === entry.trim()) || v.entries.at(-1);
                    enter('');
                    if (s) setSite(s.site);
                    return t('站点已保存', 'Property saved');
                  });
              }}
            >
              <input
                disabled={busy}
                value={entry}
                onChange={(e) => enter(e.target.value)}
                className="textctl grow"
                placeholder="https://example.com/ · sc-domain:example.com"
                aria-label={t('站点地址', 'Site address')}
              />
              <Btn type="submit" sm disabled={busy || !entry.trim()}>
                {t('新增本站属性', 'Register property')}
              </Btn>
            </form>
            <small>
              {t(
                '登记只保存属性地址。登记后可直接授权搜索平台。',
                'Registration saves the property address. Connect official accounts after registration.',
              )}
            </small>
          </div>
          {site && (
            <>
              <h3>{t('直连授权', 'Direct connections')}</h3>
              <DirectAccess key={site} site={site} onComplete={refresh} />
              {d.providers?.gsc?.connected && (
                <Btn
                  sm
                  disabled={busy}
                  onClick={() =>
                    run(
                      'Google',
                      async () => {
                        const r = await read({ action: 'maps', site });
                        show({ label: 'Sitemaps', value: r.sitemaps });
                        return r.sitemaps.length + ' sitemaps';
                      },
                      false,
                    )
                  }
                >
                  {t('查看已提交的站点地图', 'View submitted sitemaps')}
                </Btn>
              )}
              <small>
                {t(
                  '凭据只保存在本站服务端的加密配置中。移除授权后已保存的历史仍可导出。',
                  'Credentials are encrypted server-side. History remains available after disconnection.',
                )}
              </small>
            </>
          )}
          {!registered ? (
            <Notice>
              {t(
                '请选择已登记的站点，或先登记现有账号中的站点。',
                'Register a property to start collecting data.',
              )}
            </Notice>
          ) : (
            <>
              <hr />
              <h3>{t('数据采集', 'Collection')}</h3>
              <div className="row wrap">
                <Select
                  disabled={busy}
                  aria-label={t('采集内容', 'Dataset')}
                  options={opts}
                  value={dataset}
                  onChange={pick}
                />
                {source === 'gsc' && (
                  <Select
                    disabled={busy}
                    aria-label={t('搜索类型', 'Search type')}
                    options={['web', 'image', 'video', 'news', 'discover', 'genai']}
                    value={channel}
                    onChange={(v) => {
                      if (unsupported(dataset, v)) pick('performance');
                      type(v);
                    }}
                  />
                )}
                {source === 'gsc' && dataset !== 'performance' && (
                  <Select
                    aria-label={t('采集上限', 'Row limit')}
                    disabled={busy}
                    options={['1000', '5000', '10000', '25000', '50000']}
                    value={limit}
                    onChange={cap}
                  />
                )}
              </div>
              <div className="row wrap">
                <input
                  type="date"
                  className="textctl"
                  value={start}
                  max={end}
                  disabled={busy}
                  onChange={(e) => from(e.target.value)}
                  aria-label={t('开始日期', 'From')}
                />
                <span>–</span>
                <input
                  type="date"
                  className="textctl"
                  value={end}
                  disabled={busy}
                  max={day(0)}
                  onChange={(e) => to(e.target.value)}
                  aria-label={t('结束日期', 'To')}
                />
              </div>
              <div className="row wrap">
                {[7, 28, 90, 180, 365, 480].map((v) => (
                  <Btn
                    key={v}
                    sm
                    disabled={busy}
                    onClick={() => {
                      from(cutoff(v, day(-2)));
                      to(day(-2));
                    }}
                  >
                    {v}
                    {t(' 天', 'd')}
                  </Btn>
                ))}
              </div>
              <div className="row wrap">
                <Btn primary sm disabled={busy || !d.providers?.[source]?.connected} onClick={sync}>
                  {t('直连采集', 'Collect direct')}
                </Btn>
                <Btn
                  sm
                  disabled={busy}
                  onClick={() =>
                    run(
                      f(dataset),
                      async () => {
                        await inspect(selected);
                        return f(dataset) + ' · ' + range(start, end);
                      },
                      false,
                    )
                  }
                >
                  {t('读取本站记录', 'Read stored data')}
                </Btn>
              </div>
              <small>
                {t(
                  '每日指标按日期更新。查询词和页面等明细按完整时段保存，选同一时段可再次读取。搜索平台可能只返回部分明细。',
                  'Daily metrics are upserted. Dimension reports are saved by exact time window and can be partial.',
                )}
              </small>
              <div className="row wrap">
                <Btn
                  sm
                  icon={<Database size={14} />}
                  disabled={!canCollect || busy}
                  onClick={() => backfill()}
                >
                  {t('一键采集已连接平台', 'Collect connected platforms')}
                </Btn>
                {connected('gsc') && (
                  <Btn sm disabled={busy} onClick={() => backfill(true)}>
                    {t('补采 12 个整月的页面数据', 'Collect 12 complete months of pages')}
                  </Btn>
                )}
                {collecting && (
                  <Btn
                    sm
                    onClick={() => {
                      stop.current = true;
                      setProgress(t('正在完成当前报表', 'Finishing current report'));
                    }}
                  >
                    {t('停止后续采集', 'Stop after this report')}
                  </Btn>
                )}
              </div>
              <small>
                {t(
                  '批量任务按上方结束日期读取近 480 天 Google 网页趋势、最近两期 28 天明细、8 周逐日明细及站长平台报表。只采集已连接的平台，关闭此页会停止后续任务。',
                  'Bulk collection uses the selected end date, up to 480 days of Web history, two 28-day windows, 8 weeks of daily detail and available webmaster reports. Keep this page open.',
                )}
              </small>
              {progressRows.length > 0 && (
                <details open>
                  <summary>
                    {t('本次采集记录', 'This run')} · {progressRows.length}
                  </summary>
                  {progressRows.map((row, i) => (
                    <small style={{ display: 'block' }} key={i}>
                      {row}
                    </small>
                  ))}
                </details>
              )}
              {series && (
                <div className="stack tight">
                  <div className="row">
                    <strong className="grow">
                      {f(series.dataset)} · {range(series.current.start, series.current.end)}
                    </strong>
                    <Btn sm onClick={() => open(null)}>
                      {t('收起', 'Close')}
                    </Btn>
                  </div>
                  <small>
                    {t('已返回天数', 'Observed days')} {series.current.observed} / {series.days} ·{' '}
                    {t('上期', 'Previous')} {series.previous.observed} / {series.days}
                  </small>
                  {states.includes(series.dataset) && series.rows.length > 0 && (
                    <>
                      {table(
                        [
                          t('日期', 'Period'),
                          t('点击', 'Clicks'),
                          t('展示', 'Impressions'),
                          'CTR',
                          t('排名', 'Position'),
                        ],
                        [series.current, series.previous].map((p) => [
                          range(p.start, p.end),
                          p.observed ? num(p.clicks) : '—',
                          p.observed ? num(p.impressions) : '—',
                          p.impressions ? p.ctr.toFixed(2) + '%' : '—',
                          p.position?.toFixed(2) ?? '—',
                        ]),
                      )}
                      <small>
                        {series.comparable
                          ? t('点击环比 ', 'Clicks change ') +
                            (series.changes.clicks == null ? '—' : series.changes.clicks.toFixed(1) + '%') +
                            ' · ' +
                            t('展示环比 ', 'Impressions change ') +
                            (series.changes.impressions == null
                              ? '—'
                              : series.changes.impressions.toFixed(1) + '%')
                          : t(
                              '存在未返回的日期，暂不计算涨跌幅。',
                              'Change is unavailable for incomplete periods.',
                            )}
                      </small>
                    </>
                  )}
                  {series.rows.length === 0 ? (
                    <Notice>{t('所选时段尚无记录。', 'No records in this period.')}</Notice>
                  ) : (
                    <details>
                      <summary>{t('每日明细', 'Daily records')}</summary>
                      <pre>{JSON.stringify(series.rows, null, 2)}</pre>
                    </details>
                  )}
                </div>
              )}
              <h3>{t('每日历史', 'Daily history')}</h3>
              {!d.days.length ? (
                <small>{t('暂无记录', 'No records yet')}</small>
              ) : (
                table(
                  [
                    t('数据', 'Dataset'),
                    t('来源', 'Source'),
                    t('时段', 'Date range'),
                    t('天数', 'Days'),
                    'CSV',
                  ],
                  d.days.map((r: Obj) => [
                    f(r.dataset) + (r.channel === 'web' ? '' : ' · ' + r.channel),
                    f(r.source),
                    range(r.first, r.last),
                    r.days,
                    <Btn
                      sm
                      key="daily"
                      disabled={busy}
                      icon={<Download size={13} />}
                      onClick={() =>
                        run(
                          'CSV',
                          async () => {
                            const data = await read({
                              action: 'export',
                              site,
                              dataset: r.dataset,
                              channel: r.channel,
                              start: r.first,
                              end: r.last,
                            });
                            csv(
                              r.dataset + '-' + r.channel + '-' + r.source,
                              data.days.filter((x: Obj) => x.source === r.source),
                            );
                            return t('已导出', 'Exported');
                          },
                          false,
                        )
                      }
                    >
                      {t('导出', 'Export')}
                    </Btn>,
                  ]),
                )
              )}
              <details>
                <summary>{t('导入每日历史文件', 'Import daily history')}</summary>
                <p className="fine">
                  {t(
                    '选择含日期、点击、展示、排名的本站 JSON 历史文件。导入不会覆盖官方来源。',
                    'Choose a daily JSON file exported here. It cannot replace verified data.',
                  )}
                </p>
                <div className="row wrap">
                  <Btn
                    sm
                    disabled={busy}
                    onClick={() =>
                      run(
                        'JSON',
                        async () => {
                          const s = await read({ ...selected, action: 'export' });
                          if (!s.days.length) throw Error(t('没有可导出的日期。', 'No saved dates.'));
                          jsonFile(dataset + '-' + start + '-' + end, s);
                          return t('已导出', 'Exported');
                        },
                        false,
                      )
                    }
                  >
                    {t('导出所选每日 JSON', 'Export daily JSON')}
                  </Btn>
                  <input
                    type="file"
                    accept=".json,application/json"
                    aria-label={t('导入每日历史', 'Import daily JSON')}
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      run('JSON', async () => {
                        if (file.size > 700000)
                          throw Error(t('请分批导入，每份小于 700 KB。', 'Split into files below 700 KB.'));
                        const v = JSON.parse(await file.text());
                        if (v.site !== site || !Array.isArray(v.days) || !v.days.length)
                          throw Error(t('站点或格式不匹配。', 'Wrong property or file format.'));
                        const list = v.days.map((x: Obj) => x.date).sort();
                        if (
                          !confirm(
                            f(v.dataset) + ' · ' + list.length + t(' 天，确认导入？', ' days, import?'),
                          )
                        )
                          return '';
                        const a = await read({
                          action: 'import',
                          confirmed: true,
                          mode: 'file',
                          site,
                          dataset: v.dataset,
                          channel: v.channel,
                          start: list[0],
                          end: list.at(-1),
                          rows: v.days,
                        });
                        return t('已更新 ', 'Updated ') + a.updated;
                      });
                    }}
                  />
                </div>
              </details>
              <details>
                <summary>
                  {t('时段明细与下载', 'Window history and downloads')} · {d.windows.length}
                </summary>
                {table(
                  [t('数据', 'Dataset'), t('来源', 'Source'), t('日期', 'Period'), t('记录', 'Rows'), ''],
                  d.windows.map((r: Obj) => [
                    f(r.dataset) + ' · ' + r.channel,
                    f(r.source),
                    range(r.start, r.end),
                    num(r.row_count) + (r.clipped ? ' *' : ''),
                    <Btn
                      key="window"
                      sm
                      disabled={busy}
                      onClick={() => run(f(r.dataset), () => exportWindow(r), false)}
                    >
                      {t('下载', 'Download')}
                    </Btn>,
                  ]),
                )}
                <small>
                  {t(
                    '* 已达本次行数限制或返回部分记录。',
                    '* The collection cap was reached or the data is partial.',
                  )}
                </small>
              </details>
              <details>
                <summary>
                  {t('最近采集记录', 'Recent collections')} · {d.runs.length}
                </summary>
                {table(
                  [
                    t('时间', 'Time'),
                    t('数据', 'Data'),
                    t('状态', 'Result'),
                    t('条数', 'Rows'),
                    t('说明', 'Details'),
                  ],
                  d.runs.map((r: Obj) => [when(r.started), f(r.dataset), f(r.state), r.row_count, r.detail]),
                )}
              </details>
              <hr />
              <h3>{t('本站分析', 'Analyze stored data')}</h3>
              <div className="row wrap">
                <Select
                  value={report}
                  onChange={setReport}
                  aria-label={t('本站分析', 'Local report')}
                  disabled={busy}
                  options={{
                    get_dashboard: t('总览', 'Dashboard'),
                    get_query_changes: t('查询词变化', 'Query changes'),
                    get_query_counting: t('排名区间', 'Position buckets'),
                    get_international_seo: t('国际 SEO', 'International SEO'),
                    get_rank_tracking: t('排名追踪', 'Rank tracking'),
                    get_topic_clusters: t('主题分组', 'Topics'),
                    get_striking_distance: t('排名机会', 'Opportunities'),
                    get_cannibalization: t('关键词蚕食', 'Cannibalization'),
                    get_notes: t('笔记', 'Notes'),
                    get_bing_search: 'Bing Search',
                    get_bing_crawl: 'Bing Crawl',
                    get_yandex_indexing: 'Yandex Index',
                    get_yandex_links: 'Yandex Links',
                    get_yandex_diagnostics: 'Yandex Diagnostics',
                  }}
                />
                <Btn
                  sm
                  disabled={busy}
                  onClick={() =>
                    run(
                      t('计算中', 'Calculating'),
                      async () => {
                        const days = 1 + Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
                        const max = [
                          'get_query_changes',
                          'get_query_counting',
                          'get_dashboard',
                          'get_international_seo',
                        ].includes(report)
                          ? 90
                          : ['get_cannibalization', 'get_striking_distance', 'get_new_pages'].includes(report)
                            ? 180
                            : 480;
                        if (
                          !['get_notes', 'get_bing_crawl', 'get_yandex_diagnostics'].includes(report) &&
                          (!Number.isInteger(days) || days < 1 || days > max)
                        )
                          throw Error(
                            t(
                              '请在采集区域选择 1 至 ' + max + ' 天的日期区间。',
                              'Choose a date range of 1–' + max + ' days above.',
                            ),
                          );
                        const args = ['get_notes', 'get_bing_crawl', 'get_yandex_diagnostics'].includes(
                          report,
                        )
                          ? {}
                          : report.startsWith('get_bing_') || report.startsWith('get_yandex_')
                            ? { days, end_date: end }
                            : { days, search_type: channel };
                        const result = await read({ site, action: 'preview', name: report, args, asOf: end });
                        show({ label: report, value: result.data });
                        return t('计算完成，使用本站历史记录。', 'Computed using local history.');
                      },
                      false,
                    )
                  }
                >
                  {t('仅用本站数据计算', 'Run locally')}
                </Btn>
              </div>
              <small>
                {t('按上方所选日期读取已保存的历史记录。', 'Uses saved records for the selected dates.')}
              </small>
              {payload && (
                <div className="stack tight">
                  <div className="row wrap">
                    <b className="grow">{payload.label}</b>
                    <Btn sm onClick={() => jsonFile(payload.label, payload.value)}>
                      JSON
                    </Btn>
                    <Btn sm onClick={() => show(null)}>
                      {t('关闭', 'Close')}
                    </Btn>
                  </div>
                  {(payload.value.truncated || payload.value.partial_failure) && (
                    <Notice>
                      {t(
                        '部分明细未采集或条数受限，请检查区间和采集记录。',
                        'Partial results. Check windows and collection logs.',
                      )}
                    </Notice>
                  )}
                  {payload.value?.totals?.clicks != null &&
                    table(
                      [t('点击', 'Clicks'), t('展示', 'Impressions'), 'CTR', t('排名', 'Rank')],
                      [
                        [
                          num(payload.value.totals.clicks),
                          num(payload.value.totals.impressions),
                          payload.value.totals.ctr?.toFixed(2) + '%',
                          payload.value.totals.position?.toFixed(2) ?? '—',
                        ],
                      ],
                    )}
                  {[
                    ['top_queries', 'query', t('热门查询词', 'Queries')],
                    ['top_pages', 'page', t('热门页面', 'Pages')],
                    ['rows', 'query', t('查询词', 'Queries')],
                    ['rows', 'page', t('页面', 'Pages')],
                  ].map(([k, field, label]) => {
                    const items = payload.value[k];
                    if (!items?.length || !items[0][field] || (field === 'page' && items[0].query))
                      return null;
                    return (
                      <React.Fragment key={k + field}>
                        {table(
                          [
                            label,
                            t('点击', 'Clicks'),
                            t('展示', 'Impressions'),
                            'CTR',
                            t('排名', 'Position'),
                          ],
                          items.slice(0, 20).map((item: Obj) => [
                            <span key="name" title={item[field]}>
                              {String(item[field]).slice(0, 110)}
                            </span>,
                            num(item.clicks),
                            num(item.impressions),
                            item.ctr == null ? '—' : item.ctr.toFixed(2) + '%',
                            item.position?.toFixed(2) ?? '—',
                          ]),
                        )}
                      </React.Fragment>
                    );
                  })}
                  <details open={!payload.value?.totals && !payload.value.rows?.length}>
                    <summary>{t('查看报表明细', 'Report details')}</summary>
                    <pre>{JSON.stringify(payload.value, null, 2).slice(0, 40000)}</pre>
                  </details>
                </div>
              )}
              <hr />
              <h3>{t('本地备份', 'Local backup')}</h3>
              <div className="row wrap">
                <Btn sm icon={<Download size={14} />} disabled={busy} onClick={backup}>
                  {t('备份此站全部搜索历史', 'Export all search history')}
                </Btn>
              </div>
              <small>
                {t(
                  '下载每日指标、时段明细和工作记录。备份不含连接凭据，包含真实业务数据，请勿公开。可使用随源码提供的脚本导入 SQLite。',
                  'Includes daily metrics, report windows and work records without credentials. Keep the backup private. Use the included tool to import it into SQLite.',
                )}
              </small>
              <hr />
              <h3>{t('工作数据', 'Workspace data')}</h3>
              <div className="grid2">
                {['notes', 'tracking', 'topics', 'groups'].map((k) => (
                  <div key={k} className="panel p12 row wrap">
                    <span className="grow">
                      {f(k)} · {num(d.local[k])}
                    </span>
                  </div>
                ))}
              </div>
              <Btn
                sm
                disabled={busy}
                onClick={() =>
                  run(
                    'JSON',
                    async () => {
                      jsonFile('workspace-' + day(0), await read({ action: 'records', site }));
                      return t('已导出', 'Exported');
                    },
                    false,
                  )
                }
              >
                {t('下载本站工作数据', 'Export work records')}
              </Btn>
              <hr />
              <h3>{t('独立模式', 'Independent mode')}</h3>
              <p className="fine">
                {t(
                  '搜索数据直接从官方平台采集。未连接的平台可查询已有历史。新增笔记、关键词和分组仅保存在本站。',
                  'Data comes from official APIs. Saved history remains available if an account is disconnected. New records stay in this workspace.',
                )}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
