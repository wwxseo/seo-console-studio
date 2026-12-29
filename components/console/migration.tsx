'use client';
import { useText } from './i18n';
import React, { useMemo, useRef, useState } from 'react';
import {
  Truck,
  Upload,
  ChevronDown,
  CalendarDays,
  Settings2,
  X,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
} from 'lucide-react';
import {
  useWork,
  useRead,
  useAsync,
  usePref,
  day,
  dateZH,
  num,
  compact,
  pct,
  fixed,
  domain,
  path,
  change,
  byDay,
  countDays,
  delta,
  split,
  loadData,
  rawArgs,
  errorText,
  queryless,
  type Obj,
} from './data';
import {
  Btn,
  Select,
  Seg,
  Modal,
  Table,
  Input,
  Wait,
  Busy,
  Problem,
  Export,
  Arrow,
  IconBtn,
  Notice,
  Empty,
  Dot,
  TotalStrip,
} from './ui';
import { PropertyField, DayField } from './field-picker';
import { mappingFromText, rulePairs, remapPages, type Config } from './migration-model';
import { Chart } from './chart';
import { escapeRx } from './filters';
const defaults = { old_site: '', old_prefix: '', new_prefix: '', migration_date: '', table: [], rules: '' };
const withPrefix = (site: string, prefix: string) =>
  prefix
    ? [
        {
          dimension: 'page',
          operator: 'includingRegex',
          expression: '^' + (prefix.startsWith('/') ? 'https?://[^/]+' : '') + escapeRx(prefix),
        },
      ]
    : [];
function MigrationForm({
  initial,
  close,
  save,
}: {
  initial: Config;
  close: () => void;
  save: (c: Config) => Promise<void>;
}) {
  const tx = useText();
  const w = useWork(),
    [form, set] = useState<Config>(initial),
    [error, fail] = useState(''),
    [busy, run] = useState(false),
    [reset, askReset] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function update(k: string, v: any) {
    askReset(false);
    set((old) => ({ ...old, [k]: v }));
    fail('');
  }
  async function load(f: File) {
    try {
      if (f.size > 5e6) throw Error('文件过大，最多上传 5,000 行。');
      update('table', mappingFromText(await f.text()));
    } catch (e) {
      fail(errorText(e));
    }
  }
  async function submit(clear = false) {
    if (busy) return;
    try {
      run(true);
      if (clear) {
        await save(defaults);
        close();
        return;
      }
      if (form.old_site === w.site && form.old_prefix === form.new_prefix)
        throw Error('相同资源需使用不同的路径前缀。');
      if (form.migration_date > day(0)) throw Error('迁移日期不能晚于今天。');
      rulePairs(form.rules);
      await save(form);
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      title={tx('设置迁移')}
      klass="seg-dialog migration-editor"
      width={576}
      close={close}
      footer={
        <>
          {initial.old_site && (
            <Btn disabled={busy} className="bad" onClick={() => (reset ? submit(true) : askReset(true))}>
              {reset ? tx('确认清除') : tx('清除设置')}
            </Btn>
          )}
          <Btn onClick={close} disabled={busy}>
            {tx('取消')}
          </Btn>
          <Btn primary disabled={!form.old_site || !form.migration_date || busy} onClick={() => submit()}>
            {tx('保存')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <div className="mig-fields">
          <label>{tx('旧网址')}</label>
          <PropertyField
            sites={w.sites}
            current={w.site}
            value={form.old_site}
            onChange={(v) => update('old_site', v)}
          />
          <label>{tx('路径前缀')}</label>
          <input
            className="textctl"
            placeholder={tx('可选，例如 /blog/ 或 http://')}
            value={form.old_prefix}
            onChange={(e) => update('old_prefix', e.target.value.trim())}
          />
          <label>{tx('新网址')}</label>
          <div className="textctl mig-current">
            {domain(w.site)} {tx('（当前站点）')}
          </div>
          <label>{tx('路径前缀')}</label>
          <input
            className="textctl"
            placeholder={tx('可选，例如 /articles/ 或 https://')}
            value={form.new_prefix}
            onChange={(e) => update('new_prefix', e.target.value.trim())}
          />
          <label>{tx('迁移日期')}</label>
          <DayField
            maximum={day(0)}
            value={form.migration_date}
            onChange={(v) => update('migration_date', v)}
          />
          <label className="mig-rules-label">{tx('改写规则')}</label>
          <textarea
            className="textctl mono"
            rows={3}
            placeholder={'^/shop/category/(.*)$ => /collections/\\1'}
            value={form.rules}
            onChange={(e) => update('rules', e.target.value)}
          />
          <label>{tx('对照表')}</label>
          <div className="row mig-file">
            <input
              type="file"
              ref={input}
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) load(f);
              }}
            />
            <Btn sm onClick={() => input.current?.click()}>
              {tx('上传 CSV')}
            </Btn>
            <small>{form.table.length ? num(form.table.length) + tx(' 条') : tx('没有')}</small>
            {form.table.length > 0 && (
              <IconBtn title={tx('移除对照表')} onClick={() => update('table', [])}>
                <X />
              </IconBtn>
            )}
          </div>
        </div>
        <p className="fine mig-guide">
          {tx(
            '旧网址和新网址可以是同一个资源（http 换 https、子域名并到子目录），用路径前缀区分。改写规则一行一条，写成「正则 => 替换」，作用在路径上，\\1 表示分组。对照表是旧网址、新网址两列的 CSV / TSV（Screaming Frog 的重定向导出也可以），最多 5000 行。',
          )}
        </p>
        {error && <Problem message={error} />}
      </div>
    </Modal>
  );
}

const statuses: Obj = { all: '全部', ok: '匹配', missing: '未找到', no_clicks: '无点击', new_only: '仅新站' };
export function Migration() {
  const tx = useText();
  const w = useWork(),
    pref = usePref<Config>('configs:' + w.site, defaults);
  const [pane, show] = useState(false),
    [days, windowSize] = useState('28'),
    [view, choose] = useState('pages'),
    [status, sel] = useState('all'),
    [query, set] = useState(''),
    [error, fail] = useState('');
  const config = pref.value,
    ready = !!config.old_site,
    custom = view === 'pages' && (!!config.rules || !!config.table.length);
  const args = {
    site_url: w.site,
    search_type: w.type,
    days: +days,
    view,
    status,
    limit: 100,
    ...(ready
      ? {
          old_site: config.old_site,
          migration_date: config.migration_date,
          ...(config.old_prefix ? { old_prefix: config.old_prefix } : {}),
          ...(config.new_prefix ? { new_prefix: config.new_prefix } : {}),
        }
      : {}),
  };
  const state = useRead('get_migration_compare', args, !pref.loading);
  const data = state.data;
  const cfg = ready
    ? config
    : data?.settings
      ? ({ ...defaults, ...data.settings, migration_date: data.settings.date, rules: '' } as Config)
      : defaults;
  const points = useAsync(
    'move' + w.site + w.type + days + JSON.stringify(cfg),
    async () => {
      const start =
        day(-Number(days), cfg.migration_date) < day(-480)
          ? day(-480)
          : day(-Number(days), cfg.migration_date);
      const end = day(-2);
      async function get(site: string, prefix: string) {
        return loadData(
          'query_gsc',
          rawArgs({ ...w, site, filters: withPrefix(site, prefix), start, end }, ['date'], {
            row_limit: 500,
          }),
        );
      }
      const [a, b] = await Promise.all([get(cfg.old_site, cfg.old_prefix), get(w.site, cfg.new_prefix)]);
      const next = byDay(b.rows, b.start_date, b.end_date);
      return byDay(a.rows, a.start_date, a.end_date).map((r: Obj, i: number) => ({
        date: r.date,
        before: r.clicks,
        after: next[i]?.clicks,
      }));
    },
    !!cfg.old_site && !!cfg.migration_date && cfg.migration_date <= day(-2),
  );
  const remapped = useAsync(
    'match' + JSON.stringify(cfg) + w.site + w.type + days,
    async () => {
      const read = (site: string, prefix: string, range: Obj) =>
        loadData(
          'query_gsc',
          rawArgs(
            { ...w, site, start: range.start, end: range.end, filters: withPrefix(site, prefix) },
            ['page'],
            { row_limit: 25000 },
          ),
        );
      const [a, b, c] = await Promise.all([
        read(cfg.old_site, cfg.old_prefix, data.before_window),
        read(w.site, cfg.new_prefix, data.recent_window),
        read(cfg.old_site, cfg.old_prefix, data.recent_window),
      ]);
      return { rows: remapPages(cfg, w.site, a, b, c), partial: a.has_more || b.has_more || c.has_more };
    },
    !!data?.before_window && !!data?.recent_window && custom,
  );
  const list: Obj[] = remapped.data?.rows || data?.[view] || [];
  const rows = list.filter(
    (r) =>
      (status === 'all' || status === r.status) &&
      [r.query, r.old_url, r.new_url].some((x) => x?.toLowerCase().includes(query.toLowerCase().trim())),
  );
  const counts = data?.totals;
  return (
    <div className="stack">
      {pref.loading || state.loading ? (
        <Busy />
      ) : !ready && !data?.settings?.old_site ? (
        <section className="panel migration-start">
          <Truck className="muted" size={32} />
          <h2>{tx('把旧网址和这个站放在一起比')}</h2>
          <p className="muted">
            {tx(
              '选旧网址和迁移日期后，这里显示两边的每日点击、迁移前和最近的日均点击，以及旧网址和同路径的新网址的对照。',
            )}
          </p>
          <Btn primary onClick={() => show(true)}>
            {tx('设置迁移')}
          </Btn>
          {state.error && /连接|配额|失败|Key/i.test(state.error) && (
            <Problem message={state.error} retry={state.retry} />
          )}
        </section>
      ) : (
        <>
          <div className="toolsbar">
            <b>{domain(cfg.old_site)}</b>
            <ArrowRight size={16} />
            <b>{domain(w.site)}</b>
            <span className="fine">{cfg.migration_date}</span>
            <span className="right" />
            <Seg value={days} onChange={windowSize} options={['7', '28', '90'].map((v) => [v, v + ' 天'])} />
            <Btn icon={<Settings2 />} onClick={() => show(true)}>
              {tx('设置迁移')}
            </Btn>
          </div>
          <Wait state={state}>
            <TotalStrip
              items={[
                ['迁移前日均点击', num(counts?.before?.clicks_per_day)],
                ['最近日均点击', num(counts?.recent?.clicks_per_day)],
                ['新站日均点击', num(counts?.recent_new?.clicks_per_day)],
                ['旧站日均点击', num(counts?.recent_old?.clicks_per_day)],
              ]}
            />
            <section className="panel p16 stack">
              <div className="between">
                <h3>{tx('每日点击')}</h3>
                <div className="row fine">
                  <Dot color="#a0aec0" />
                  {tx('旧站')}
                  <Dot color="#4285f4" />
                  {tx('新站')}
                </div>
              </div>
              <Wait state={points}>
                <Chart
                  rows={points.data || []}
                  keys={['before', 'after']}
                  compare={false}
                  shared
                  custom={{
                    before: { color: '#a0aec0', title: '旧站' },
                    after: { color: '#4285f4', title: '新站' },
                  }}
                  notes={[{ date: cfg.migration_date, title: '迁移日期' }]}
                  markers
                />
              </Wait>
            </section>
            <div className="toolsbar">
              <Seg
                options={
                  queryless(w.type)
                    ? [['pages', '页面']]
                    : [
                        ['pages', '页面'],
                        ['queries', '查询词'],
                      ]
                }
                value={view}
                onChange={(v) => {
                  choose(v);
                  sel('all');
                }}
              />
              <Select
                value={status}
                onChange={sel}
                options={Object.fromEntries(
                  Object.entries(statuses).filter(
                    ([k]) => k !== (view === 'pages' ? 'no_clicks' : 'missing'),
                  ),
                )}
              />
              <span className="right" />
              <Input value={query} onChange={set} />
              <Export name="迁移对照" rows={rows} />
            </div>
            <div className="panel platform-table">
              <Wait state={remapped}>
                <Table
                  rows={rows}
                  sticky
                  cols={[
                    ...(view === 'pages'
                      ? [
                          { key: 'old_url', w: '26%' },
                          { key: 'new_url', w: '26%' },
                        ]
                      : [{ key: 'query', w: '30%' }, 'before_position', 'recent_position']),
                    { key: 'before_clicks', label: '迁移前 / 天', render: (r) => fixed(r.before_clicks) },
                    { key: 'recent_clicks', label: '最近 / 天', render: (r) => fixed(r.recent_clicks) },
                    {
                      key: 'change',
                      label: '变化',
                      render: (r) => <Arrow n={change(r.recent_clicks, r.before_clicks)} percent />,
                    },
                    {
                      key: 'status',
                      render: (r) => (
                        <span
                          className={
                            'pill ' + (r.status === 'ok' ? 'good' : r.status === 'new_only' ? 'blue' : 'bad')
                          }
                        >
                          {statuses[r.status] || r.status}
                        </span>
                      ),
                    },
                  ]}
                  click={(r) => w.detail('row', r)}
                />
              </Wait>
            </div>
            <p className="fine">
              {custom && remapped.data
                ? tx('按本地映射和两站各最多 25,000 行数据计算')
                : tx('官方统计共 ') + num(data?.matched) + tx(' 条，已返回 ') + list.length + tx(' 条')}{' '}
              {tx('· 表内数据为日均值')}
            </p>
          </Wait>
        </>
      )}
      {pane && <MigrationForm initial={cfg} close={() => show(false)} save={pref.save} />}
    </div>
  );
}
