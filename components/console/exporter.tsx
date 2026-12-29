'use client';
import { useText } from './i18n';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ArrowDown, ArrowUp, Download, FileJson, Settings2, LoaderCircle } from 'lucide-react';
import {
  useWork,
  useRead,
  day,
  num,
  compact,
  fixed,
  pct,
  queryless,
  path,
  csv,
  loadData,
  rawArgs,
  download,
  errorText,
  dims,
  type Obj,
} from './data';
import { FilterBar } from './filters';
import { Btn, Select, Wait, Problem, labels } from './ui';
import { countryName } from './filter-model';
const chunk = 100;
const devices: Record<string, string> = { MOBILE: '手机', DESKTOP: '电脑', TABLET: '平板' };
const metrics = ['clicks', 'impressions', 'ctr', 'position'];
function defaultDims(type: string) {
  return queryless(type) ? ['page'] : ['query', 'page'];
}
function display(k: string, v: any, lang?: string) {
  if (v == null || v === '') return '—';
  if (k === 'country') return countryName(v, lang);
  if (k === 'device') return devices[String(v).toUpperCase()] || v;
  if (k === 'page') return path(v);
  if (k === 'ctr') return pct(v);
  if (k === 'position') return fixed(v);
  if (typeof v === 'number') return compact(v);
  return v;
}
function scoreFilter(settings: Obj, fields: string[], lang: string, tx: <T>(s: T) => T) {
  const predicates: ((row: Obj) => boolean)[] = [];
  let error = '';
  for (const k of fields) {
    const val = settings[k];
    if (['query', 'page'].includes(k) && val) {
      try {
        const re = new RegExp(val, 'i');
        predicates.push((r: Obj) => re.test(r[k]) || (k === 'page' && re.test(path(r[k]))));
      } catch {
        error = '请检查 ' + labels[k] + ' 的正则表达式。';
      }
    } else if (metrics.includes(k)) {
      const a = settings[k + 'Min'],
        b = settings[k + 'Max'];
      if (a && b && +a > +b) error = labels[k] + ' 的最小值不能超过最大值。';
      if (a) predicates.push((r) => r[k] != null && r[k] >= +a);
      if (b) predicates.push((r) => r[k] != null && r[k] <= +b);
    } else if (val)
      predicates.push((r) =>
        [r[k], display(k, r[k], lang), tx(display(k, r[k], lang))].some((v) =>
          String(v).toLowerCase().includes(val.toLowerCase()),
        ),
      );
  }
  return { error, allow: (r: Obj) => predicates.every((fn) => fn(r)) };
}
export function ExportData() {
  const tx = useText();
  const w = useWork(),
    [selection, select] = useState<string[]>(defaultDims(w.type)),
    [filter, update] = useState<Obj>({}),
    [sort, order] = useState<[string, boolean]>(['', true]);
  const [expanded, show] = useState(false),
    [dataState, setState] = useState('final'),
    [busy, setBusy] = useState(''),
    [error, fail] = useState(''),
    [limit, more] = useState(chunk),
    [pageSize, size] = useState('25000');
  const active = selection.filter((k) => !queryless(w.type) || k !== 'query');
  const fields = [
    ...active.filter((k) => ['query', 'page'].includes(k)),
    ...metrics.filter((k) => !queryless(w.type) || k !== 'position'),
    ...active.filter((k) => !['query', 'page'].includes(k)),
  ];
  const args = rawArgs(w, active, { row_limit: Number(pageSize), data_state: dataState });
  const signature = JSON.stringify(args),
    data = useRead('query_gsc', args);
  const [extra, add] = useState<Obj[]>([]),
    [ending, end] = useState(false);
  const version = useRef(0);
  const tableBox = useRef<HTMLDivElement>(null),
    marker = useRef<HTMLDivElement>(null);
  const isFiltered = fields.some((k) =>
    metrics.includes(k) ? filter[k + 'Min'] || filter[k + 'Max'] : filter[k],
  );
  useEffect(() => {
    version.current++;
    add([]);
    more(chunk);
    end(false);
    setBusy('');
    fail('');
    return () => {
      version.current++;
    };
  }, [signature]);
  const loaded = useMemo<Obj[]>(() => [...(data.data?.rows || []), ...extra], [data.data, extra]);
  const conditions = useMemo(
    () => scoreFilter(filter, fields, w.profile.lang, tx),
    [signature, filter, w.profile.lang, tx],
  );
  function process(rows: Obj[]) {
    const filtered = rows.filter(conditions.allow);
    const [k, down] = sort;
    if (!k) return filtered;
    return filtered.sort(
      (x, y) =>
        (down ? -1 : 1) *
        (typeof x[k] === 'number'
          ? x[k] - y[k]
          : String(x[k] || '').localeCompare(String(y[k] || ''), 'zh-CN')),
    );
  }
  const rows = useMemo(() => process(loaded), [loaded, conditions, sort]);
  const remaining = !!data.data?.has_more && !ending;
  useEffect(() => {
    more(chunk);
    if (tableBox.current) tableBox.current.scrollTop = 0;
  }, [signature, sort, filter]);
  useEffect(() => {
    if (!marker.current || limit >= rows.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) more((x) => (x === limit ? x + chunk : x));
      },
      { rootMargin: '0px 0px 200px' },
    );
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, [limit, rows.length, data.loading]);
  async function getNext() {
    if (busy || !remaining) return;
    const n = version.current;
    setBusy('读取中…');
    fail('');
    try {
      const next = await loadData('query_gsc', { ...args, start_row: loaded.length });
      if (n !== version.current) return;
      add((a) => a.concat(next.rows));
      end(!next.has_more || !next.rows.length);
      more((x) => x + chunk);
    } catch (e) {
      if (n === version.current) fail(errorText(e));
    } finally {
      if (n === version.current) setBusy('');
    }
  }
  const downloadCSV = (list: Obj[]) =>
    csv('GSC-导出', list, Object.fromEntries(fields.map((k) => [k, tx(labels[k] || dims[k] || k)])));
  async function exportAll() {
    if (busy || !conditions || conditions.error) return;
    const n = version.current;
    fail('');
    try {
      let start = loaded.length,
        morePages = remaining;
      const list = [...loaded];
      while (morePages && n === version.current) {
        setBusy('已读取 ' + num(start) + ' 行');
        const page = await loadData('query_gsc', { ...args, row_limit: 25000, start_row: start });
        if (n !== version.current) return;
        list.push(...page.rows);
        start += page.rows.length;
        morePages = page.has_more && page.rows.length > 0;
        if (page.has_more && !page.rows.length) throw new Error(tx('分页读取中断，请重试。'));
      }
      if (n !== version.current) return;
      const matches = process(list);
      if (!matches.length) {
        fail(tx('没有符合条件的行'));
        return;
      }
      downloadCSV(matches);
    } catch (e) {
      if (n === version.current) fail(errorText(e));
    } finally {
      if (n === version.current) setBusy('');
    }
  }
  const ctl = (key: string, placeholder: string, type = 'text') => (
    <input
      type={type}
      step={type === 'number' ? 'any' : undefined}
      placeholder={tx(placeholder)}
      aria-label={tx(labels[key.replace(/(Min|Max)$/, '')] || key) + ' ' + tx(placeholder)}
      value={filter[key] || ''}
      onChange={(e) => {
        update({ ...filter, [key]: e.target.value });
        more(chunk);
      }}
    />
  );
  const alignRight = (k: string) => metrics.includes(k) || k === 'country' || k === 'device';
  return (
    <>
      <FilterBar />
      <div className="stack export-wrap">
        <div className="row end wrap export-top">
          <div className={'row export-options' + (expanded ? ' open' : '')}>
            {isFiltered && (
              <Btn sm onClick={() => update({})}>
                {tx('清空列筛选')}
              </Btn>
            )}
            <IconToggle value={expanded} change={show} />
          </div>
          {busy ? (
            <Btn disabled icon={<LoaderCircle className="spin" />}>
              {busy}
            </Btn>
          ) : (
            <Btn
              icon={<Download />}
              disabled={!!conditions.error || data.loading || !!data.error || (!rows.length && !remaining)}
              onClick={exportAll}
            >
              {tx('导出 CSV')}
            </Btn>
          )}
        </div>
        {data.data?.truncated && (
          <div className="fine">{tx('此时段仅保存了部分明细，导出范围以已采集的记录为准。')}</div>
        )}
        {expanded && (
          <div className="panel p16 stack">
            <div className="toolsbar gap16">
              <b>{tx('维度')}</b>
              {Object.entries(dims)
                .filter(([k]) => k !== 'query' || !queryless(w.type))
                .map(([k, t]) => (
                  <label className="row" key={k}>
                    <input
                      type="checkbox"
                      className="check"
                      checked={active.includes(k)}
                      onChange={() =>
                        select(active.includes(k) ? active.filter((x) => x !== k) : [...active, k])
                      }
                    />
                    {t}
                  </label>
                ))}
            </div>
            <div className="row wrap">
              <Select
                options={{ final: '完整数据', all: '包含最新未定稿数据' }}
                value={dataState}
                onChange={setState}
              />
              <Select
                options={{ '1000': '每批 1,000 行', '5000': '每批 5,000 行', '25000': '每批 25,000 行' }}
                value={pageSize}
                onChange={size}
              />
              <Btn
                sm
                disabled={!rows.length}
                onClick={() =>
                  download('GSC-' + day(0) + '.json', JSON.stringify(rows, null, 2), 'application/json')
                }
                icon={<FileJson />}
              >
                {tx('导出已载入 JSON')}
              </Btn>
              <Btn
                sm
                onClick={() => {
                  select(defaultDims(w.type));
                  setState('final');
                  size('25000');
                  update({});
                }}
              >
                {tx('恢复默认')}
              </Btn>
            </div>
          </div>
        )}
        {(conditions.error || error) && <Problem message={conditions.error || error} />}
        <div className="panel">
          <Wait state={data} table>
            <div
              ref={tableBox}
              className="tablebox export-table scroll-table"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight > el.scrollHeight - 240 && limit < rows.length)
                  more((x) => (x === limit ? x + chunk : x));
              }}
            >
              <table>
                <thead>
                  <tr>
                    {fields.map((k) => (
                      <th
                        key={k}
                        className={'ex-' + k}
                        aria-sort={sort[0] !== k ? 'none' : sort[1] ? 'descending' : 'ascending'}
                        style={{ textAlign: alignRight(k) ? 'right' : 'left' }}
                      >
                        <button onClick={() => order([k, sort[0] === k ? !sort[1] : true])}>
                          {tx(labels[k] || dims[k] || k)}
                          {sort[0] === k && (sort[1] ? <ArrowDown /> : <ArrowUp />)}
                        </button>
                        {metrics.includes(k) ? (
                          <div className="row gap4">
                            {ctl(k + 'Min', '最小', 'number')}
                            <small>-</small>
                            {ctl(k + 'Max', '最大', 'number')}
                          </div>
                        ) : (
                          ctl(k, ['page', 'query'].includes(k) ? '正则…' : '筛选…')
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((r, i) => (
                    <tr key={i} className="action" onClick={() => w.detail('row', r)}>
                      {fields.map((k) => (
                        <td
                          key={k}
                          title={String(r[k] ?? '')}
                          className={'ex-' + k + (metrics.includes(k) ? ' figures' : ' sensitive')}
                          style={{ textAlign: alignRight(k) ? 'right' : 'left' }}
                        >
                          <span>
                            {k === 'device' ? tx(display(k, r[k])) : display(k, r[k], w.profile.lang)}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <div className="busy">{tx('没有符合条件的行')}</div>}
              {limit < rows.length && (
                <div ref={marker} className="ex-end fine" role="status">
                  {tx('正在加载更多…')}
                </div>
              )}
              {limit >= rows.length && remaining && (!isFiltered || expanded) && (
                <div className="ex-end">
                  <Btn sm disabled={!!busy} onClick={getNext}>
                    {tx('读取下一批')}
                  </Btn>
                </div>
              )}
            </div>
          </Wait>
        </div>
        {data.data && expanded && (
          <div className="row fine wrap">
            {tx('已载入 ')}
            {num(loaded.length)}
            {tx(' 行 · 匹配 ')}
            {num(rows.length)}
            {tx(' 行')}
            {remaining && (
              <Btn sm disabled={!!busy} onClick={getNext}>
                {tx('读取下一批')}
              </Btn>
            )}
            <span className="right">
              {data.data.start_date} – {data.data.end_date}
            </span>
          </div>
        )}
      </div>
    </>
  );
}
function IconToggle({ value, change }: { value: boolean; change: (v: boolean) => void }) {
  const tx = useText();
  return (
    <button
      className="iconbtn"
      title={tx('维度与导出设置')}
      aria-pressed={value}
      onClick={() => change(!value)}
    >
      <Settings2 />
    </button>
  );
}
