'use client';
import React, { useState, useEffect, useRef } from 'react';
import { useWork, request, type Obj, errorText } from './data';
import { useText } from './i18n';
import { Btn, Select, Table } from './ui';

const states: Record<string, string> = {
  accepted: '已接收',
  pending: '待验证',
  external: '外部提交',
  failed: '提交失败',
  unknown: '回执不明，已阻止重发',
};
const evidence: Record<string, string> = {
  indexed: '确认收录',
  not_indexed: '确认未收录',
  recrawled: '已重新抓取',
  older: '仅有旧抓取',
  unknown: '暂无结论',
  error: '查询失败',
};
const fmt = (at: number) => (at ? new Date(at).toLocaleString() : '—');
export function IndexCenter({
  enabled,
  refresh,
  scan,
  locked,
}: {
  enabled: boolean;
  refresh: unknown;
  scan: () => void;
  locked: boolean;
}) {
  const tx = useText(),
    w = useWork(),
    [lang, L] = useState(''),
    [filter, F] = useState(''),
    [q, Q] = useState(''),
    [offset, O] = useState(0);
  const [data, D] = useState<Obj>({}),
    [busy, B] = useState(false),
    [error, E] = useState(''),
    [version, V] = useState(0);
  const [url, U] = useState(''),
    [at, A] = useState(''),
    ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let active = true;
    B(true);
    const timer = setTimeout(
      () =>
        request('indexnow', { site: w.site, action: 'center', offset, q, lang, filter })
          .then((x) => {
            if (active) {
              D(x);
              E('');
            }
          })
          .catch((e) => {
            if (active) E(errorText(e));
          })
          .finally(() => {
            if (active) B(false);
          }),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [w.site, offset, q, lang, filter, refresh, version]);
  const language = (k: string) => (k === 'default' ? tx('默认目录') : k);
  const retry = data.rows?.some((r: Obj) => r.retry && r.retry <= Date.now()) && enabled;
  const reason = (r: Obj) =>
    r.state === 'unknown'
      ? tx(states.unknown)
      : r.code === 429
        ? tx('请求限流')
        : r.code === 403
          ? tx('验证文件无效')
          : r.code === 422
            ? tx('网址与站点不匹配')
            : r.code === 400
              ? tx('请求格式错误')
              : r.code >= 500
                ? tx('服务暂不可用')
                : tx(states[r.state]);
  async function track(e: React.FormEvent) {
    e.preventDefault();
    B(true);
    E('');
    try {
      await request('indexnow', {
        site: w.site,
        action: 'track',
        confirmed: true,
        url: url.trim(),
        at: new Date(at).getTime(),
      });
      U('');
      A('');
      O(0);
      Q('');
      L('');
      F('');
      V((x) => x + 1);
      if (ref.current) ref.current.open = false;
    } catch (e) {
      E(errorText(e));
    } finally {
      B(false);
    }
  }
  return (
    <section className="panel p20 stack bing-insights">
      <div className="bs-head">
        <h3>{tx('提交与收录追踪')}</h3>
        <span className="right" />
        <Select
          aria-label={tx('语言目录')}
          value={lang}
          onChange={(s) => {
            L(s);
            O(0);
          }}
          options={{
            '': '全部语言',
            ...Object.fromEntries((data.stats || []).map((s: Obj) => [s.lang, language(s.lang)])),
          }}
        />
        <Select
          aria-label={tx('追踪状态')}
          value={filter}
          onChange={(s) => {
            F(s);
            O(0);
          }}
          options={{
            '': '全部记录',
            waiting: '等待复查',
            indexed: '确认收录',
            not_indexed: '确认未收录',
            failed: '失败或回执不明',
          }}
        />
        <input
          type="search"
          placeholder={tx('搜索页面路径…')}
          aria-label={tx('搜索页面路径…')}
          style={{ width: 175, maxWidth: '100%' }}
          value={q}
          onChange={(e) => {
            Q(e.target.value);
            O(0);
          }}
        />
        {retry && (
          <Btn sm disabled={busy || locked} onClick={scan}>
            {tx('重试到期增量')}
          </Btn>
        )}
        <Btn sm disabled={busy} onClick={() => V((x) => x + 1)}>
          {tx('刷新')}
        </Btn>
      </div>
      <div className="fine">
        {tx(
          '提交后第 1、3、7、14 天复查。202 仅表示待验证，抓取记录不能证明已收录。仅有明确的 Bing 收录结论才计入确认数。',
        )}
      </div>
      {!!data.stats?.length && (
        <div className="bs-tabs" style={{ flexWrap: 'wrap' }}>
          {data.stats.map((s: Obj) => (
            <button
              type="button"
              key={s.lang}
              aria-pressed={lang === s.lang}
              onClick={() => {
                L(lang === s.lang ? '' : s.lang);
                O(0);
              }}
            >
              {language(s.lang)} · {tx('确认收录')} {s.indexed} / {s.total} · {tx('确认未收录')} {s.excluded}{' '}
              · {tx('未定')} {s.total - s.indexed - s.excluded}
            </button>
          ))}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="bs-table" style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 880 }}>
          <Table
            rows={data.rows || []}
            empty={busy ? '读取中…' : '暂没有符合条件的逐条记录'}
            cols={[
              {
                key: 'path',
                label: tx('网址'),
                render: (r: Obj) => (
                  <a
                    className="clip sensitive"
                    style={{ display: 'block', maxWidth: 260 }}
                    target="_blank"
                    rel="noreferrer"
                    title={r.path}
                    href={new URL(r.path, w.site).href}
                  >
                    {r.path}
                  </a>
                ),
              },
              {
                key: 'at',
                label: tx('提交时间'),
                render: (r: Obj) => (
                  <div>
                    {fmt(r.at)}
                    <div className="fine">
                      {language(r.lang)}
                      {r.attempt > 1 ? ' · ' + tx('重试') + ' ' + (r.attempt - 1) : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'state',
                label: tx('提交回执'),
                render: (r: Obj) => (
                  <div>
                    {r.code || ''} {reason(r)}
                    {r.retry > 0 && (
                      <div className="fine">
                        {tx(enabled ? '下次重试不早于' : '自动推送已暂停')} {enabled ? fmt(r.retry) : ''}
                      </div>
                    )}
                  </div>
                ),
              },
              ...[1, 3, 7, 14].map((n) => ({
                key: 'd' + n,
                label: 'D+' + n,
                render: (r: Obj) => {
                  const v = r.checks[n];
                  return v ? (
                    <span
                      style={{ color: v.state === 'indexed' ? '#159862' : undefined }}
                      title={fmt(v.at) + (v.crawled ? ' · ' + tx('最近抓取') + ' ' + fmt(v.crawled) : '')}
                    >
                      {tx(evidence[v.state])}
                    </span>
                  ) : (
                    <span className="fine">{r.due === r.at + 86400000 * n ? tx('待查') : '—'}</span>
                  );
                },
              })),
              { key: 'due', label: tx('下次复查'), render: (r: Obj) => fmt(r.due) },
            ]}
          />
        </div>
      </div>
      <div className="bs-head">
        <span className="fine">
          {tx('近 90 天按提交记录统计，含外部追踪。失败按退避时间重试，回执不明不重发。')}
        </span>
        <span className="right" />
        {(offset > 0 || data.more) && (
          <>
            <Btn sm disabled={!offset || busy} onClick={() => O(offset - 30)}>
              {tx('上一页')}
            </Btn>
            <span>{offset / 30 + 1}</span>
            <Btn sm disabled={!data.more || busy} onClick={() => O(offset + 30)}>
              {tx('下一页')}
            </Btn>
          </>
        )}
      </div>
      <details ref={ref}>
        <summary>{tx('跟踪已在外部提交的网址')}</summary>
        <form className="bs-head" style={{ marginTop: 10 }} onSubmit={track}>
          <input
            required
            type="url"
            placeholder={w.site}
            aria-label={tx('已提交网址')}
            style={{ minWidth: 190, flex: 1 }}
            value={url}
            onChange={(e) => U(e.target.value)}
          />
          <input
            required
            type="datetime-local"
            step="1"
            aria-label={tx('提交时间')}
            value={at}
            onChange={(e) => A(e.target.value)}
          />
          <Btn sm disabled={busy} type="submit">
            {tx('仅追踪，不重发')}
          </Btn>
        </form>
      </details>
    </section>
  );
}
