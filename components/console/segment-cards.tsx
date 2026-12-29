'use client';
import React, { useState } from 'react';
import { Plus, Pencil, CircleMinus } from 'lucide-react';
import {
  useWork,
  useAsync,
  useRead,
  loadData,
  byDay,
  rawArgs,
  num,
  fixed,
  pct,
  compact,
  change,
  mutate,
  errorText,
  ops,
  dims,
  type Obj,
} from './data';
import { useText } from './i18n';
import { brandDim, brandLabel } from './filter-model';
import { groupFilters } from './filters';
import { Chart, metrics } from './chart';
import { labels, Btn, IconBtn, Arrow, Problem, Modal, Bar, Wait } from './ui';
import { cardData, orderedClusterRows, rootBatch } from './segment-model';

export function SegmentCard({
  g,
  kind,
  period,
  previous,
}: {
  g: Obj;
  kind: 'preset' | 'content' | 'directory' | 'topic';
  period: Obj;
  previous?: Obj;
}) {
  const w = useWork(),
    tx = useText();
  const directory = kind === 'directory',
    topic = kind === 'topic',
    filters = groupFilters(g, kind === 'content' ? 'page' : 'query');
  const title = directory && g.name === '/' ? tx('/（首页）') : g.name;
  const args = rawArgs(
    { ...w, start: previous?.start || period?.start, end: period?.end, days: 90, filters },
    ['date'],
    { row_limit: 500 },
  );
  const series = useAsync(
    'segment-card:' + JSON.stringify(args),
    async () => {
      const result = await loadData('query_gsc', args);
      const days = byDay(result.rows, period.start, period.end);
      const prior = previous?.start ? byDay(result.rows, previous.start, previous.end) : [];
      return cardData(days, prior);
    },
    !!period?.start && !!period?.end && !g.error,
  );
  const live = series.data || (!directory && g.daily?.length ? g : null);
  const details =
    topic || kind === 'content'
      ? (g.rules || []).map((x: Obj | string) => (typeof x === 'string' ? x : x.value)).join('、')
      : g.dimension === brandDim
        ? tx(brandLabel(g.expression))
        : g.expression;
  const open = () => w.nav({ tab: '', filters });
  const hover = tx('在仪表盘套用这组条件');
  return (
    <div
      className={'panel segment-card ' + (directory ? 'directory-segment' : '')}
      role="button"
      tabIndex={0}
      title={hover}
      aria-label={hover + ' · ' + title}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          open();
        }
      }}
    >
      <div className="row segment-name">
        <div className="grow semibold clip sensitive" title={title}>
          {title}
        </div>
        {topic && (
          <Btn
            className="phrase-hits"
            sm
            onClick={(e) => {
              e.stopPropagation();
              w.detail('clusterView', g);
            }}
          >
            {tx('命中词 ') + num(g.query_count)}
          </Btn>
        )}
        {!directory && !w.user.reader && (
          <IconBtn
            title={tx(topic ? '编辑' : kind === 'content' ? '编辑页面分组' : '编辑预设')}
            onClick={(e) => {
              e.stopPropagation();
              w.detail(topic ? 'cluster' : 'preset', g);
            }}
          >
            <Pencil />
          </IconBtn>
        )}
      </div>
      <div className="segment-rule clip fine" title={details}>
        {directory ? (
          num(g.page_count) + tx(' 个页面')
        ) : (
          <>
            {tx(topic ? '查询词' : g.dimension === brandDim ? '品牌分类' : dims[g.dimension] || '查询词')} ·{' '}
            {!(topic || kind === 'content') && <>{tx(ops[g.operator] || '正则')} · </>}
            <code className="sensitive">{details}</code>
            {g.more_conditions?.length ? ' +' + g.more_conditions.length : ''}
          </>
        )}
      </div>
      {live ? (
        <>
          <div className="grid4 segment-numbers">
            {metrics.map((k) => (
              <div key={k}>
                <div className="fine clip">{tx(labels[k])}</div>
                <div className="semibold">
                  {k === 'position' ? fixed(live[k]) : k === 'ctr' ? pct(live[k]) : compact(live[k])}
                </div>
                {k !== 'ctr' && (
                  <div className="segment-change">
                    <Arrow
                      n={k === 'position' ? live.position_change : change(live[k], live['prev_' + k])}
                      percent={k !== 'position'}
                      opposite={k === 'position'}
                      precision={k === 'position' ? 1 : undefined}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          <Chart rows={live.daily} height={64} mini segment compare={!!previous?.start} />
          {series.error && (
            <span className="segment-warn" title={series.error}>
              {tx('数据不完整')}
            </span>
          )}
        </>
      ) : g.error || series.error ? (
        <div onClick={(e) => e.stopPropagation()}>
          <Problem message={g.error || series.error} retry={g.error ? w.refresh : series.retry} />
        </div>
      ) : (
        <div className="segment-wait" aria-busy="true">
          <div className="pulse" />
          <div className="pulse" />
        </div>
      )}
    </div>
  );
}

export function Roots({ ideas, clusters, close }: { ideas: Obj[]; clusters: Obj[]; close: () => void }) {
  const w = useWork(),
    tx = useText();
  const [picked, choose] = useState<string[]>([]),
    [saving, setBusy] = useState(false),
    [error, fail] = useState(''),
    [confirm, ask] = useState(false);
  const batch = rootBatch(picked.length ? picked : ideas.slice(0, 8).map((x) => x.phrase), clusters);
  const toggle = (key: string) => {
    choose((old) => (old.includes(key) ? old.filter((s) => s !== key) : [...old, key]));
    ask(false);
    fail('');
  };
  async function save() {
    if (!batch.length || saving) return;
    if (!confirm) {
      ask(true);
      return;
    }
    setBusy(true);
    fail('');
    try {
      const latest = (
        await loadData('get_topic_clusters', { site_url: w.site, days: 90, include_queries: false }, true)
      )?.clusters;
      if (
        !Array.isArray(latest) ||
        rootBatch(
          batch.map((x) => x.name),
          latest,
        ).length !== batch.length
      )
        throw Error('主题列表已更新，请刷新后重试。');
      if (latest.length + batch.length > 50) throw Error('每个站点最多 50 个主题。');
      await mutate('save_topic_clusters', { site_url: w.site, clusters: batch });
      w.notify(tx('主题已保存'));
      w.refresh();
      close();
    } catch (e) {
      fail(errorText(e));
      ask(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={tx('未归类查询词中的高频词根')}
      close={saving ? () => {} : close}
      width={672}
      klass="seg-dialog roots-panel"
    >
      <div className="between roots-info">
        <p className="fine">
          {confirm
            ? tx('确认添加以下主题？') + batch.map((x) => x.name).join('、')
            : tx('勾选词根可一键批量建主题，或点击右侧 + 自定义规则后保存。')}
        </p>
        <Btn sm disabled={!batch.length || saving} onClick={save}>
          {saving
            ? tx('处理中…')
            : confirm
              ? tx('确认添加')
              : picked.length
                ? tx('添加所选') + ' (' + batch.length + ')'
                : tx('一键添加前 ') + Math.min(8, ideas.length) + tx(' 个')}
        </Btn>
      </div>
      {error && <Problem message={error} />}
      {!ideas.length && <p className="fine">{tx('暂无数据')}</p>}
      <div className="root-grid">
        {ideas.map((x) => (
          <div key={x.phrase} className={'root-card ' + (picked.includes(x.phrase) ? 'chosen' : '')}>
            <button
              className="text-left grow"
              role="checkbox"
              aria-checked={picked.includes(x.phrase)}
              disabled={saving}
              onClick={() => toggle(x.phrase)}
            >
              <div className="row semibold clip sensitive">
                <span className="root-mark" aria-hidden="true">
                  {picked.includes(x.phrase) ? '✓' : ''}
                </span>
                {x.phrase}
              </div>
              <div className="fine clip">
                {num(x.query_count)}
                {tx(' 个词')} · {compact(x.clicks)} {tx('点击')} · {compact(x.impressions)} {tx('展示')}
              </div>
              <div className="fine clip sensitive" title={x.sample_queries?.join(' · ')}>
                {x.sample_queries?.slice(0, 3).join(' · ')}
              </div>
            </button>
            <button
              className="root-add"
              disabled={saving}
              title={tx('新建主题') + ' · ' + x.phrase}
              onClick={() => {
                close();
                w.detail('cluster', { name: x.phrase, rules: [x.phrase] });
              }}
            >
              +
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function PhraseHits({ g, close }: { g: Obj; close: () => void }) {
  const w = useWork(),
    tx = useText(),
    [all, expand] = useState(false);
  const state = useRead(
    'query_gsc',
    rawArgs(
      {
        ...w,
        days: w.tab === 'preset_trends' ? 90 : w.days,
        start: w.tab === 'preset_trends' ? '' : w.start,
        end: w.tab === 'preset_trends' ? '' : w.end,
        filters: groupFilters(g),
      },
      ['query'],
      { row_limit: 25000 },
    ),
  );
  const rows = orderedClusterRows(state.data?.rows || g.matched_queries || []),
    cap = Math.max(1, rows[0]?.clicks || 0);
  const shown = all ? rows : rows.slice(0, 30);
  return (
    <Modal title={g.name + ' · ' + tx('查询词')} width={672} close={close} klass="seg-dialog hits-panel">
      <Wait state={state} table>
        <div className="hits-scroll">
          <table>
            <thead>
              <tr>
                {['查询词', '点击', '展示', 'CTR', '排名', '操作'].map((x) => (
                  <th key={x}>{tx(x)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.query}>
                  <td>
                    <button className="text-left wfull sensitive" onClick={() => w.detail('query', x.query)}>
                      <div className="clip" title={x.query}>
                        {x.query}
                      </div>
                      <Bar v={x.clicks} max={cap} thin />
                    </button>
                  </td>
                  <td className="semibold">{compact(x.clicks)}</td>
                  <td>{compact(x.impressions)}</td>
                  <td>{pct(x.ctr)}</td>
                  <td>{fixed(x.position)}</td>
                  <td>
                    {!w.user.reader && (
                      <Btn
                        sm
                        icon={<CircleMinus />}
                        onClick={() =>
                          w.detail('cluster', {
                            ...g,
                            exclude: [...(g.exclude || []), { type: 'exact', value: x.query }],
                          })
                        }
                      >
                        {tx('排除')}
                      </Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="busy">{tx('暂无数据')}</p>}
        </div>
        {!all && rows.length > 30 && (
          <button className="hits-expand" onClick={() => expand(true)}>
            {tx('展开全部 ')}
            {num(rows.length)}
            {tx(' 个命中查询词')}
          </button>
        )}
      </Wait>
    </Modal>
  );
}
