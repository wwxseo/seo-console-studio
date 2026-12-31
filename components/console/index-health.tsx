'use client';
import React, { useEffect, useState } from 'react';
import { useAsync, useWork, grantId, activeAccount, request, num, day, type Obj } from './data';
import { Select, Dot } from './ui';
import { ageDays, indexRate, green, red, grey } from './inspection-data';

type T = (zh: string, en: string) => string;
function useLabel(): T {
  const en = useWork().profile.lang === 'en';
  return (zh, enText) => (en ? enText : zh);
}
// An in-memory handoff survives the tab remount, without putting private paths in a shared URL.
let target: { key: string; url: string } | undefined;
export function linkPage(site: string, tab: string, url: string) {
  target = { key: JSON.stringify([activeAccount(), site, tab]), url };
}
export function useLinkedPage(site: string, tab: string) {
  const key = JSON.stringify([activeAccount(), site, tab]);
  const [url] = useState(() => (target?.key === key ? target.url : ''));
  useEffect(() => {
    if (target?.key === key) target = undefined;
  }, [key]);
  return url;
}
export function IndexLink({ url }: { url: string }) {
  const w = useWork(),
    t = useLabel();
  const allowed = !w.user.reader && !grantId();
  const state = useAsync(
    JSON.stringify(['decay-index', activeAccount(), w.site, url]),
    () => request('coverage', { site: w.site, action: 'lookup', url }),
    allowed,
  );
  if (!allowed) return null;
  const r = state.data?.row;
  const stale = r && (ageDays(r.checked) ?? Infinity) > 7;
  return (
    <div className="ih-link">
      <button
        className="dec-link"
        type="button"
        onClick={() => {
          linkPage(w.site, 'indexing', url);
          w.nav({ tab: 'indexing' });
        }}
      >
        {t('索引情况', 'Indexing')} ↗
      </button>
      <span>
        {state.loading
          ? '…'
          : state.error
            ? t('读取失败', 'Read failed')
            : !r
              ? t('暂无检查记录', 'No checks')
              : r.indexed == null
                ? t('结果待确认', 'Inconclusive')
                : r.indexed
                  ? t('已索引', 'Indexed')
                  : t('未索引', 'Not indexed')}
      </span>
      {r && (
        <small>
          {r.status} · {r.checked || '—'} {stale ? t(' · 请复查', ' · Recheck') : ''}
        </small>
      )}
      {r?.indexed === false && (
        <p>
          {t(
            '先复查索引和规范网址，再判断内容是否需要更新。',
            'Check indexing and canonical URLs before editing content.',
          )}
        </p>
      )}
    </div>
  );
}
function labels(t: T): Record<string, string> {
  return {
    loss: t('近 30 天掉索引', 'Lost in 30d'),
    gain: t('近 30 天转入索引', 'Gained in 30d'),
    persistent: t('持续未索引 ≥14 天', 'Not indexed ≥14d'),
    pending: t('待检查', 'Pending'),
    unknown: t('结果待确认', 'Inconclusive'),
    stale: t('超过 7 天或日期未知', 'Over 7d or undated'),
  };
}
export function IndexFlag({ row }: { row: Obj }) {
  const t = useLabel(),
    names = labels(t);
  return (
    <>
      {row.flags?.length > 0 && (
        <small className={'ih-flag ' + row.flags[0]}>
          {row.flags.map((s: string) => names[s]).join(' · ')}
          {row.traffic != null ? ' · ' + t('近 28 天点击 ', '28d clicks ') + num(row.traffic) : ''}
        </small>
      )}
    </>
  );
}
export function Advice({ row: r }: { row: Obj }) {
  const t = useLabel(),
    text = r.status || '';
  const advice = r.pending
    ? t('已发现，等待首次检查。', 'Waiting for the first check.')
    : r.indexed == null
      ? t('检查授权及额度，再重新检查。', 'Check access and quota, then retry.')
      : r.indexed
        ? t('如流量下降，请对比点击率、排名和搜索需求。', 'Compare CTR, rankings and demand if traffic fell.')
        : /重复|规范|canonical|duplicate/i.test(text)
          ? t(
              '对照 Google 选择与页面声明的规范网址，核对内链和多语言映射。',
              'Compare canonical URLs, internal links and language alternates.',
            )
          : /抓取|crawled/i.test(text)
            ? t(
                '核对渲染内容、重复页面、规范网址和内容独特性。',
                'Check rendered content, duplication and canonical URLs.',
              )
            : /发现|未知|discovered|unknown/i.test(text)
              ? t(
                  '检查站点地图、内部链接和抓取可达性，近期新页可稍后复查。',
                  'Review sitemaps, internal links and crawl access. Recheck new pages later.',
                )
              : t(
                  '检查返回码、重定向、robots.txt 及 noindex 设置。',
                  'Review response codes, redirects, robots.txt and noindex.',
                );
  return (
    <div>
      <small>{t('建议', 'Next steps')}</small>
      <div>{advice}</div>
      <IndexFlag row={r} />
      {r.change && r.indexed != null && (
        <p>
          {r.fromDate} → {r.changed} ·{' '}
          {r.change === 'loss'
            ? t('已索引 → 未索引', 'Indexed → Not indexed')
            : t('未索引 → 已索引', 'Not indexed → Indexed')}
        </p>
      )}
      {r.since && (
        <p>
          {t('本轮首次观察到未索引 ', 'First observed exclusion ')}
          {r.since}
        </p>
      )}
    </div>
  );
}
export function IndexHealth({
  all,
  scope,
  plan,
  language,
  category,
  flag,
  onLanguage,
  onCategory,
  onFlag,
  mode,
  onMode,
  checked,
  trafficError,
}: {
  all: Obj[];
  scope: Obj[];
  plan: Obj;
  language: string;
  category: string;
  flag: string;
  onLanguage: (s: string) => void;
  onCategory: (s: string) => void;
  onFlag: (s: string) => void;
  mode: string;
  onMode: (s: string) => void;
  checked: number;
  trafficError: string;
}) {
  const t = useLabel(),
    names = labels(t);
  const inspected = scope.filter((r) => !r.pending),
    yes = inspected.filter((r) => r.indexed === true).length,
    no = inspected.filter((r) => r.indexed === false).length;
  const uncertain = inspected.length - yes - no;
  const dates = inspected
    .map((r) => r.checked?.slice(0, 10))
    .filter((d) => ageDays(d) != null)
    .sort();
  const lang = Object.fromEntries(
    [...new Set(all.map((r) => r.language))]
      .sort()
      .map((x) => [x, x === 'root' ? t('无语言前缀', 'No locale prefix') : x.toUpperCase()]),
  );
  const counts: Record<string, number> = {};
  for (const r of scope) for (const k of r.flags) counts[k] = (counts[k] || 0) + 1;
  return (
    <section className="panel p20 stack ih">
      <div className="between wrap">
        <h3>{t('索引覆盖率', 'Index coverage')}</h3>
        <div className="row wrap fine">
          <Select
            aria-label={t('语言', 'Language')}
            value={language}
            options={{ '': t('全部语言', 'All languages'), ...lang }}
            onChange={onLanguage}
          />
          <Select
            aria-label={t('页面类型', 'Page type')}
            value={category}
            options={{
              '': t('全部类型', 'All types'),
              blogs: t('博客', 'Blogs'),
              products: t('产品', 'Products'),
              collections: t('集合', 'Collections'),
              pages: t('页面', 'Pages'),
              other: t('其他', 'Other'),
            }}
            onChange={onCategory}
          />
        </div>
      </div>
      <div className="ih-metrics">
        <div>
          <small>{t('索引率', 'Indexed among conclusive results')}</small>
          <strong>{indexRate(yes, yes + no)}</strong>
          <small>
            {num(yes)} / {num(yes + no)} {t('个结果明确', 'conclusive')}
          </small>
        </div>
        <div>
          <small>{t('已检查 / 已发现', 'Checked / discovered')}</small>
          <strong>
            {num(inspected.length)} / {num(scope.length)}
          </strong>
          <small>
            {t('检查日期', 'Checks')}　
            {dates.length ? dates[0] + (dates.at(-1) !== dates[0] ? ' – ' + dates.at(-1) : '') : '—'}
          </small>
        </div>
        <div>
          <small>{t('全站今日已检查', 'Checked today across site')}</small>
          <strong>{num(checked)}</strong>
          <small>
            {plan.enabled
              ? t('自动轮转 ', 'Auto ') + num(plan.used) + ' / ' + num(plan.limit)
              : t('自动轮转关闭', 'Auto off')}{' '}
            · {t('每日上限 1,800 次', 'Daily cap 1,800')}
          </small>
        </div>
      </div>
      <div className="ih-track">
        {[
          [green, yes],
          [red, no],
          [grey, uncertain],
          ['var(--line)', scope.length - inspected.length],
        ].map(([color, n]) => (
          <i
            key={color}
            style={{ background: String(color), width: (100 * Number(n)) / (scope.length || 1) + '%' }}
          />
        ))}
      </div>
      <div className="row wrap ih-status">
        <button type="button" aria-pressed={mode === 'yes'} onClick={() => onMode('yes')}>
          <Dot color={green} />
          {t('已索引', 'Indexed')} <b>{num(yes)}</b>
        </button>
        <button type="button" aria-pressed={mode === 'no'} onClick={() => onMode('no')}>
          <Dot color={red} />
          {t('未索引', 'Not indexed')} <b>{num(no)}</b>
        </button>
        <small>
          {t('同一网址前后两次有明确结果才判断变化。', 'Changes require two conclusive checks per URL.')}
        </small>
      </div>
      <div className="ih-flags">
        {Object.entries(names).map(([k, v]) => (
          <button
            key={k}
            type="button"
            className={k}
            aria-pressed={flag === k}
            onClick={() => onFlag(flag === k ? '' : k)}
          >
            {v}
            <b>{num(counts[k] || 0)}</b>
          </button>
        ))}
      </div>
      <small>
        {t(
          '趋势按全站已检查快照统计。语言、类型和预警用于筛选明细，预警可能重叠。',
          'Trends cover all checked URLs. Language, type and alerts filter the table. Alerts may overlap.',
        )}
        {trafficError ? t(' 近期点击读取失败。', ' Click data unavailable.') : ''}
      </small>
    </section>
  );
}
