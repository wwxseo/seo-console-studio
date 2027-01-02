import { useSlide } from './ui';
import { WhatsAppCheck } from './wa-check';
import { Switch, HistoryCharts, WhatsAppPath } from './visitor-charts';
import { useState, useEffect } from 'react';
import { useWork,request, type Obj } from './data';
import { countryName } from './filter-model';

const reports = [
  ['每日趋势', 'get_visitor_summary', '日期'],
  ['周期对比', 'compare_visitor_periods', '指标'],
  ['进站来源', 'get_visitor_sources', '来源'],
  ['国家与城市', 'get_visitor_countries', '国家'],
  ['落地页', 'get_landing_page_performance', '入口路径'],
  ['页面流向', 'get_visitor_paths', '相邻页面'],
  ['联系事件', 'get_visitor_conversions', '事件'],
  ['进站时段', 'get_visitor_hours', '进站时间'],
  ['访客质量', 'get_visitor_quality', '分类'],
  ['会话明细', 'get_visitor_sessions', '进站时间'],
];
const metrics = [
  ['sessions', '会话'],
  ['views', '浏览量'],
  ['avg_seconds', '平均可见秒数'],
  ['high_intent', '高意向'],
  ['contacts', '联系会话'],
  ['wa_sessions', 'WhatsApp 会话'],
  ['wa_clicks', 'WhatsApp 点击'],
  ['forms', '提交表单'],
  ['contact_pct', '联系率'],
  ['suspected_bots', '疑似机器人'],
];
const shift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
function value(r: Obj, k: string) {
  if (r[k] == null) return '—';
  return (k === 'wa_clicks' && r.wa_minimum ? '≥' : '') + r[k] + (k === 'contact_pct' ? '%' : '');
}
type HistoryProps = { site: string; day: string; indices: number[]; scope: Obj };
export function VisitorHistory({ site, day, indices,scope }: HistoryProps) {
  const [open, setOpen] = useState(false);
  return (
    <details className="panel vi-panel vhistory" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        多日分析 <span className="fine">近 7 天 · 28 天 · 自定义区间，独立设置筛选</span>
      </summary>
      {open && <HistoryBody site={site} day={day} indices={indices} scope={scope} />}
    </details>
  );
}
function HistoryBody({site,day,indices,scope}:HistoryProps) {
  const [compareTrend, setCompareTrend] = useState(false);
  const [mode, change] = useState(indices[0]),
    [offset, page] = useState(0);
  const [chart, setChart] = useState(true),
    [back, remember] = useState<Obj[]>([]);
  const initial = {
    start_date: shift(day, -6),
    end_date: day,
    hide_bots: !!scope.hideBots,
    wa_only: !!scope.wa,
    country: '',
    source: scope.source || '',
    device: scope.device || '',
    landing_page: '',
  };
  const [draft, set] = useState<Obj>(initial),
    [filters, apply] = useState<Obj>(initial);
  const [state, save] = useState<Obj>({});
  const [title, baseReport, label] = reports[mode],
    size = mode === 9 ? 20 : mode === 0 ? 90 : mode === 2 || mode === 3 ? 100 : 30;
  const report = mode === 0 && compareTrend && chart ? reports[1][1] : baseReport;
  const w=useWork();
  const tabsRef = useSlide(mode, indices.length);
  const key = JSON.stringify([mode, site, report, filters, offset]);
  useEffect(() => {
    let stop = false;
    const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));
    request('visitors', {
      action: 'history',
      report,
      filters: { ...clean, site_url: site, limit: size, offset },
    })
      .then((data) => {
        if (!stop) save({ key, data: mode === 0 && data.previous ? { ...data, rows: data.daily } : data });
      })
      .catch((e) => {
        if (!stop) save({ key, error: String(e) });
      });
    return () => {
      stop = true;
    };
  }, [site, report, filters, offset, size, key, mode]);
  const data = key === state.key ? state.data : null,
    err = key === state.key ? state.error : '';
  const field = (k: string, v: string | boolean) => set({ ...draft, [k]: v });
  function drill(o: Obj, target = 9) {
    remember([...back, { filters, mode, offset, chart }]);
    change(target);
    setChart(target !== 9);
    run({ ...filters, ...o }, true);
  }
  function run(d: Obj, keep = false) {
    if (!keep) remember([]);
    page(0);
    set(d);
    apply({ ...d });
    save({});
  }
  const invalid =
    !draft.start_date ||
    !draft.end_date ||
    draft.start_date > draft.end_date ||
    draft.end_date > day ||
    Date.parse(draft.end_date) - Date.parse(draft.start_date) > 89 * 86400000;
  const sessions = mode === 9;

  const cols = sessions
    ? ['进站时间', '国家 / 城市', '来源', '终端', '浏览量', '可见秒数', '联系事件', filters.wa_only ? '访问路径与点击位置' : '访问路径（前 10 页）']
    : mode === 1
      ? ['指标', '当前周期', '上个等长周期', '变化']
      : [
          mode === 3 && filters.country ? '城市' : label,
          '会话',
          mode === 6 ? '事件页数' : '浏览量',
          '高意向',
          '联系会话',
          '联系率',
          'WhatsApp 点击',
          '提交表单',
        ];
  return (
    <div className="vi-body">
      <div className="vi-tools"><div ref={tabsRef} className="row wrap motion-tabs">
        {indices.map(i => (
          <button
            key={i}
            type="button"
            aria-pressed={i === mode}
            onClick={() => {
              change(i);
              remember([]);
              page(0);
            }}
          >
            {reports[i][0]}
          </button>
        ))}
      </div>
      <Switch chart={chart} set={setChart} /></div>
      {mode === 0 && chart && (
        <label>
          <input type="checkbox" checked={compareTrend} onChange={(e) => setCompareTrend(e.target.checked)} />{' '}
          对比上个等长周期
        </label>
      )}
      {!!back.length && (
        <button
          type="button"
          onClick={() => {
            const prev = back[back.length - 1];
            remember(back.slice(0, -1));
            change(prev.mode);
            run(prev.filters, true);
            page(prev.offset);
            setChart(prev.chart);
          }}
        >
          返回上级分析
        </button>
      )}
      {filters.segment && (
        <p className="fine" style={{ overflowWrap: 'anywhere' }}>
          筛选 ·{' '}
          {filters.segment
            .replace(/^slot:(\d)-/, (_: string, n: number) => '周' + '日一二三四五六'[n] + ' ')
            .replace(/^step:(\d)$/, (_: string, n: number) => ['进站', '浏览产品', '浏览产品后联系'][n])
            .replace(/^[a-z]+:/, '')}{' '}
          <button onClick={() => run({ ...filters, segment: '' })}>清除筛选</button>
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && (data || err)) run(draft);
        }}
        className="row wrap"
      >
        {[7, 28, 90].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={filters.end_date === day && filters.start_date === shift(day, 1 - n)}
            onClick={() => run({ ...draft, end_date: day, start_date: shift(day, 1 - n) })}
          >
            近 {n} 天
          </button>
        ))}
        {['start_date', 'end_date'].map((k, i) => (
          <input
            key={k}
            type="date"
            className="textctl"
            aria-label={i ? '结束日期' : '开始日期'}
            value={draft[k]}
            max={day}
            required
            onChange={(e) => field(k, e.target.value)}
          />
        ))}
        <label>
          <input
            type="checkbox"
            checked={draft.hide_bots}
            onChange={(e) => field('hide_bots', e.target.checked)}
          />{' '}
          隐藏疑似机器人
        </label>
        <WhatsAppCheck checked={draft.wa_only} onChange={checked => {
          if (invalid) field('wa_only', checked);
          else run({ ...draft, wa_only: checked });
        }} />
        <select
          className="textctl"
          aria-label="历史终端"
          value={draft.device}
          onChange={(e) => field('device', e.target.value)}
        >
          <option value="">全部终端</option>
          {['电脑', '手机', '平板', '未知'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {['country', 'source', 'landing_page'].map((k, i) => (
          <input
            key={k}
            className="textctl"
            value={draft[k]}
            aria-label={k}
            placeholder={['国家代码，如 US', '来源，如 Google 搜索', '落地页路径，如 /'][i]}
            onChange={(e) => field(k, e.target.value.trimStart())}
          />
        ))}
        <button type="submit" aria-busy={!data && !err} disabled={invalid || (!data && !err)}>
          查询
        </button>
        <button type="button" onClick={() => run(initial)}>
          重置
        </button>
      </form>
      {invalid && <p role="alert">请选择截至 {day} 的连续 1 至 90 天。</p>}
      {!data ? (
        <div role="status">{err || <><span className="fine">正在读取访客历史…</span><div className="motion-skeleton" aria-hidden="true"><i/><i/><i/></div></>}</div>
      ) : (
        <>
          <p className="fine">
            {filters.wa_only && <strong>仅看 WhatsApp 点击 · </strong>}
            {title} · {data.start} 至 {data.end}（北京时间） · {data.days_with_records} 天有匹配记录 · 已隐藏{' '}
            {data.excluded_bots} 条疑似机器人会话
            {data.previous &&
              ' · 对比 ' +
                data.previous.start +
                ' 至 ' +
                data.previous.end +
                '（' +
                data.previous.days_with_records +
                ' 天有记录）'}
          </p>
          <div className="vh-totals">
            {[0, 1, 3, 4, 6, 8].map((i) => (
              <span key={i}>
                {metrics[i][1]}
                <b>{data.days_with_records ? value(data.total, metrics[i][0]) : '—'}</b>
              </span>
            ))}
          </div>
          <p className="fine">
            {filters.wa_only && '当前仅统计点击过 WhatsApp 的会话，联系率仅反映筛选结果。'}
            无记录日期不代表零流量。联系含开始填表等操作，不等于询盘。≥ 表示旧记录只能确认最低次数。
            {mode === 3
              ? '输入国家代码查询该国城市。'
              : mode === 4
                ? '点击入口路径查看对应会话。'
                : mode === 5
                  ? '同一会话对同一流向只计一次。'
                  : mode === 8 || mode === 6
                    ? '分类可重叠。'
                    : ''}
          </p>
          {chart ? (
            <HistoryCharts
              data={data}
              mode={mode}
              filters={filters}
              drill={drill}
              metrics={metrics}
              value={value}
            />
          ) : (
            <div className="vh-grid">
              <table>
                <thead>
                  <tr>
                    {cols.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.previous
                    ? metrics.map(([k, t]) => {
                        const a = data.total,
                          b = data.previous.total;
                        const diff = a[k] - b[k];
                        return (
                          <tr key={k}>
                            <td>{t}</td>
                            <td>{data.days_with_records ? value(a, k) : '无记录'}</td>
                            <td>{data.previous.days_with_records ? value(b, k) : '无记录'}</td>
                            <td>
                              {!data.days_with_records ||
                              !data.previous.days_with_records ||
                              a[k] == null ||
                              b[k] == null ||
                              (k === 'wa_clicks' && (a.wa_minimum || b.wa_minimum))
                                ? '—'
                                : (diff > 0 ? '+' : '') +
                                  Number(diff.toFixed(2)) +
                                  (k === 'contact_pct' ? ' 个百分点' : '')}
                            </td>
                          </tr>
                        );
                      })
                    : data.rows.map((r: Obj, i: number) => (
                        <tr key={i}>
                          {sessions ? (
                            <>
                              <td>{r.entered}</td>
                              <td>
                                {countryName(r.country) || r.country} {r.city}
                              </td>
                              <td>{r.source}</td>
                              <td>{r.device}</td>
                              <td>{r.views}</td>
                              <td>{r.seconds}</td>
                              <td>
                                {r.events.join(' · ') || '—'}
                                {filters.wa_only && <div>点击 {value(r, 'wa_clicks')} 次</div>}
                              </td>
                              <td>
                                {filters.wa_only ? (
                                  <WhatsAppPath visit={r} />
                                ) : r.pages.map((p: Obj) => p.path).join(' → ')}
                                {r.more_pages ? '…' : ''}
                              </td>
                            </>
                          ) : (
                            <>
                              <td>
                                <button
                                  type="button"
                                  disabled={!r.sessions}
                                  onClick={() => {
                                    if (mode === 0) drill({ start_date: r.key, end_date: r.key });
                                    else if (mode === 2) drill({ source: r.key });
                                    else if (mode === 3 && !filters.country) drill({ country: r.key }, 3);
                                    else if (mode === 4) w.detail('page360',r.key);
                                    else
                                      drill({
                                        segment:
                                          (
                                            {
                                              3: 'city',
                                              5: 'flow',
                                              6: 'event',
                                              7: 'hour',
                                              8: 'quality',
                                            } as Record<number, string>
                                          )[mode] +
                                          ':' +
                                          r.key,
                                      });
                                  }}
                                >
                                  {mode === 3 && !filters.country && r.key !== '未知'
                                    ? (countryName(r.key) || r.key) + ' · ' + r.key
                                    : r.key}
                                </button>
                                {mode===4&&<button className="dc-page" type="button" onClick={()=>drill({landing_page:r.key})}> · 查看会话</button>}
                              </td>
                              {[
                                'sessions',
                                mode === 6 ? 'event_pages' : 'views',
                                'high_intent',
                                'contacts',
                                'contact_pct',
                                'wa_clicks',
                                'forms',
                              ].map((k) => (
                                <td key={k}>{!r.sessions ? '—' : value(r, k)}</td>
                              ))}
                            </>
                          )}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          )}
          {mode !== 1 && data.total.sessions > 0 && !data.rows.length && <p>没有匹配的记录</p>}
          {data.count > size && (
            <div className="row wrap">
              <button disabled={!offset} onClick={() => page(Math.max(0, offset - size))}>
                上一页
              </button>
              {offset + 1}–{offset + data.rows.length} / {data.count}
              <button disabled={data.next_offset == null} onClick={() => page(data.next_offset)}>
                下一页
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
