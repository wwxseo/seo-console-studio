'use client';
import React, { useState } from 'react';
import { type Obj, useWork, useAsync, request, keyOf, num, pct, fixed, countDays, day, path } from './data';
import { Export, Input, Modal, Seg, Table, Wait } from './ui';
import { useText } from './i18n';
import { anomaly, candidates, languageGroups } from './bing-signals';

function columns(page: boolean, tx: (s: string) => string) {
  return [
    {
      key: 'text',
      label: tx(page ? '页面' : '查询词'),
      w: '44%',
      render: (r: Obj) => (
        <div className="clip sensitive" title={r.text}>
          {r.locale && <b>{tx(r.locale)} · </b>}
          {page ? path(r.text) : r.text}
        </div>
      ),
    },
    { key: 'clicks', label: tx('点击'), render: (r: Obj) => num(r.clicks) },
    { key: 'impressions', label: tx('展示'), render: (r: Obj) => num(r.impressions) },
    {
      key: 'ctr',
      label: 'CTR',
      render: (r: Obj) => (anomaly(r) ? <span className="bs-flag">{tx('异常')}</span> : pct(r.ctr, 2)),
    },
    { key: 'position', label: tx('排名'), render: (r: Obj) => fixed(r.position, 2) },
  ];
}

export function BingRelated({ value, close }: { value: Obj; close: () => void }) {
  const w = useWork(),
    tx = useText(),
    { row, scope } = value;
  const page = !!row.query,
    target = page ? row.query : row.page;
  const args = { ...scope, kind: 'related', by: page ? 'query' : 'page', value: target };
  const state = useAsync(keyOf('bing-related', args), () => request('bing-sources', args));
  const rows: Obj[] = state.data?.rows || [];
  const dates: string[] = state.data?.dates || [];
  const multi = page && rows.filter((r) => !anomaly(r) && r.impressions > 0).length > 1;
  return (
    <Modal title={tx(page ? '相关页面' : '相关查询词')} width={840} close={close}>
      <div className="stack loose bing-detail">
        <h3 className="sensitive break">{target}</h3>
        <div className="bs-head">
          <span>
            {scope.start} – {scope.end}
          </span>
          <span>
            {tx('点击')} {num(row.clicks)}
          </span>
          <span>
            {tx('展示')} {num(row.impressions)}
          </span>
          <span>
            {tx('排名')} {fixed(row.position, 2)}
          </span>
          <button type="button" className="bare" onClick={() => w.detail('row', row)}>
            {tx('原始数据')}
          </button>
        </div>
        <Wait state={state}>
          <div className="stack">
            <div className="bs-head fine">
              {dates.length ? dates[0] + ' – ' + dates.at(-1) + ' · ' : ''}
              {dates.length} {tx('个报告日')} · {rows.length} / {state.data?.total || 0}
              <span className="right" />
              <Export small rows={rows} name="Bing-related" />
            </div>
            {multi && <div className="fine">{tx('同一查询词出现多个页面，请结合语言和搜索意图复核。')}</div>}
            <div className="bs-table">
              <Table
                rows={rows}
                cols={columns(page, tx)}
                cap={20}
                empty={tx('Bing 在此区间没有返回关联明细。')}
                click={(r) =>
                  w.detail('bingRelated', { scope, row: { ...r, [page ? 'page' : 'query']: r.text } })
                }
              />
            </div>
          </div>
        </Wait>
      </div>
    </Modal>
  );
}

const tips: Record<string, string> = {
  rank: '至少 50 次展示，平均排名第 4 至 20 名。优先检查高展示页面的搜索意图。',
  ctr: '至少 100 次展示，点击率低于 2%。建议检查标题、摘要和排名。',
  decline: '最近三个连续周报的点击逐次下降，首周至少 5 次，累计降幅至少 30%。',
  new: '两期周报覆盖完整且周数相同，上期未上榜、本期出现。不能据此判断发布日期。',
  language: '按去掉语言前缀的路径汇总。点击展开各语言页面，未上榜不计作零。',
  issues: '点击多于展示，原始数值保留。这些记录不参与机会筛选。',
};
export function BingInsights({ scope, prior }: { scope: Obj; prior?: Obj }) {
  const w = useWork(),
    tx = useText();
  const [mode, select] = useState('lists'),
    [which, side] = useState('URL'),
    [q, search] = useState(''),
    [group, expand] = useState('');
  const dimension = ['language', 'decline', 'new'].includes(mode) ? 'URL' : which;
  const { start, end } = scope;
  const page = dimension === 'URL';
  const long = countDays(start, end) > 480;
  const args = {
    ...scope,
    start: long ? day(-479, end) : start,
    kind: 'history',
    signals: true,
    dimension,
    ...(mode === 'new' && prior ? { prior } : {}),
  };
  const state = useAsync(
    keyOf('bing-insights', args),
    () => request('bing-history', args),
    mode !== 'lists' && !(mode === 'new' && (!prior || long || countDays(prior.start, prior.end) > 480)),
  );
  const data = state.data;
  const rows: Obj[] = data?.rows || [];
  const list: Obj[] = mode === 'language' ? languageGroups(rows) : candidates(rows, mode);
  const needle = q.trim().toLowerCase();
  const matches = list.filter(
    (r) =>
      !needle ||
      r.text.toLowerCase().includes(needle) ||
      r.items?.some((v: Obj) => v.text.toLowerCase().includes(needle)),
  );
  const variants = matches.find((r) => r.text === group)?.items;
  const open = (r: Obj) =>
    w.detail('bingRelated', {
      scope: { ...scope, start: args.start },
      row: { ...r, [page ? 'page' : 'query']: r.text },
    });
  const cols: Obj[] = columns(page, tx);
  if (mode === 'language')
    cols.splice(1, 0, {
      key: 'languages',
      label: tx('语言'),
      render: (r: Obj) => r.locales.map(tx).join(' · '),
    });
  if (mode === 'decline')
    cols.splice(1, 0, { key: 'trend', label: tx('近三周点击'), render: (r: Obj) => r.trend.join(' / ') });
  return (
    <section className="panel p20 stack bing-insights">
      <div className="bs-head">
        <h3>{tx('搜索洞察')}</h3>
        <div className="bs-tabs">
          <Seg
            small
            aria="搜索洞察"
            value={mode}
            options={[
              ['lists', '概览'],
              ['rank', '排名机会'],
              ['ctr', '低点击率'],
              ['decline', '持续衰退'],
              ['new', '新上榜页面'],
              ['language', '多语言'],
              ['issues', '数据异常'],
            ]}
            onChange={(v) => {
              select(v);
              search('');
              expand('');
            }}
          />
        </div>
      </div>
      {mode === 'lists' ? (
        <div className="fine">
          {tx('点击下方查询词或页面，查看 Bing 返回的关联明细。周报仅覆盖上榜样本。')}
        </div>
      ) : (
        <>
          <div className="fine">{tx(tips[mode])}</div>
          {mode === 'new' && (!prior || long || countDays(prior.start, prior.end) > 480) ? (
            <div className="fine">{tx('请开启对比并选择不超过 480 天的两个周期。')}</div>
          ) : (
            <>
              <div className="bs-head">
                {['rank', 'ctr', 'issues'].includes(mode) && (
                  <Seg
                    small
                    value={which}
                    options={[
                      ['URL', '页面'],
                      ['QUERY', '查询词'],
                    ]}
                    onChange={(v) => {
                      side(v);
                      search('');
                    }}
                  />
                )}
                <div className="fine">
                  {tx('本站历史')} · {args.start} – {end} · {data?.observed ?? '—'} {tx('个报告日')}
                  {long && ' · ' + tx('仅分析最近 480 天')}
                  {data?.incomplete && ' · ' + tx('部分明细未载入')}
                </div>
                <span className="right" />
                <Export
                  name={'Bing-' + mode}
                  small
                  rows={mode === 'language' ? matches.flatMap((r) => r.items) : matches}
                />
              </div>
              <Wait state={state}>
                <div className="stack">
                  {mode === 'new' && !data?.complete ? (
                    <div className="fine">{tx('周报覆盖不足或两期周数不同，暂停判断新上榜。')}</div>
                  ) : (
                    <>
                      <Input
                        value={q}
                        onChange={search}
                        placeholder={page ? '搜索页面路径…' : '搜索查询词…'}
                      />
                      <div className="bs-table">
                        <Table
                          key={mode + which + q}
                          rows={matches}
                          cols={cols as ReturnType<typeof columns>}
                          cap={12}
                          empty={tx('当前样本中没有符合条件的记录')}
                          click={mode === 'language' ? (r) => expand(group === r.text ? '' : r.text) : open}
                          selected={(r) => mode === 'language' && group === r.text}
                        />
                      </div>
                      {mode === 'language' && variants && (
                        <Modal title={group} width={820} close={() => expand('')}>
                          <div className="bs-table">
                            <Table cols={columns(true, tx)} rows={variants} click={open} />
                          </div>
                        </Modal>
                      )}
                    </>
                  )}
                </div>
              </Wait>
            </>
          )}
        </>
      )}
    </section>
  );
}
