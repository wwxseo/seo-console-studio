import {useWork} from './data';
import {useText} from './i18n';
import { useSlide } from './ui';
import { Rank, Flow, Switch, Visual } from './visitor-charts';

import { useState } from 'react';
import { analyze, depthNames } from './visit-analysis';
type Stats = ReturnType<typeof analyze>;
const tabs = [
  '访问深度',
  '入口页面',
  '页面流向',
  '疑似机器人',
  '采集健康',
  '进站来源',
  '来源诊断',
  '进站时段',
];
const pct = (n: number, total: number) => (total ? ((100 * n) / total).toFixed(1) + '%' : '—');
export function Insights({
  stats: s,
  total,
  pick,
  active,
  indices,
}: {
  indices: number[];
  stats: Stats;
  total: number;
  active: string;
  pick: (key: string, label: string) => void;
}) {
  const w=useWork(),t=useText();
  const [tab, setTab] = useState(indices[0]),
    [limit, more] = useState(10),
    [query, search] = useState('');
  const [chart, setChart] = useState(true);
  const [sort, order] = useState('n'),
    [only, restrict] = useState(false);
  const n = s.count,
    repeat = total - n('depth:0');
  const clear = () => {
    if (active) pick('', '');
    more(10);
  };
  const score = (x: Stats['entries'][number]) =>
    sort === 'next' ? x.next : sort === 'contacts' ? x.contacts : x.n;
  const has = (path: string) => path.toLowerCase().includes(query.trim().toLowerCase());
  const entries =
    tab === 1
      ? s.entries
          .filter((x) => has(x.path) && (!only || x.contacts))
          .sort((a, b) => score(b) - score(a) || b.n - a.n)
      : [];
  const edges = tab === 2 ? s.edges.filter((x) => has(x.from) || has(x.to)) : [];
  const actions = tab === 2 ? s.actions.filter((x) => has(x.path) || has(x.event)) : [];
  const metric = (key: string, label: string, hint: string, base = total) => (
    <button
      type="button"
      key={key}
      disabled={!n(key)}
      aria-pressed={active === key}
      className="vi-metric"
      title={label + ' · ' + n(key) + ' 会话 · ' + pct(n(key), base)}
      onClick={() => pick(key, label)}
    >
      <span>
        {label}
        {hint && <small className="fine">{hint}</small>}
      </span>
      <span className="vi-rail">
        {chart && (
          <span className="vi-track" style={{ display: 'block' }}>
            <i style={{ width: pct(n(key), base) }} />
          </span>
        )}
      </span>
      <b>
        {n(key)} <small>{pct(n(key), base)}</small>
      </b>
    </button>
  );
  const tabsRef = useSlide(tab, indices.length);
  return (
    <div className="vi-panel vi-body vi-daily">
      <div className="vi-tools">
        <div ref={tabsRef} className="row wrap motion-tabs">
          {indices.map((i) => (
            <button
              type="button"
              key={i}
              aria-pressed={tab === i}
              onClick={() => {
                if (tab !== i) {
                  clear();
                  setTab(i);
                  search('');
                  restrict(false);
                  order('n');
                }
              }}
            >
              {tabs[i]}
            </button>
          ))}
        </div>
        <Switch chart={chart} set={setChart} />
      </div>
      <p className="fine">
        {s.day} · {total} 条会话　点选图中项目或数字查看明细。
      </p>
      {!total ? (
        <p>暂无匹配会话</p>
      ) : (
        <>
          {tab === 7 && <Hours chart={chart} stats={s} active={active} pick={pick} />}
          {tab === 6 && (
            <>
              <p className="fine">
                识别率含明确与推测来源。缺失率统计未记录或没有来源依据的会话。异常仅作提示，各项可能重叠。
              </p>
              {metric('identified', '来源识别率', '明确来源和推测来源合计')}
              {metric('missing', '依据缺失率', '包含旧记录和没有引荐信息的访问')}
              {metric('bot', '疑似机器人占比', '按当前筛选计算，查看全部请取消隐藏')}
              {metric('reason:来源明确', '来源明确 · 高', '域名、推广标记等支持分类，不能证明访问者身份')}
              {metric('reason:推测来源', '推测来源 · 中', '仅凭平台点击标记，无法确认付费')}
              {metric('reason:标记冲突', '标记冲突 · 低', '多个线索不一致，请查看会话详情')}
              {metric('reason:无法归类', '无法归类 · 未知', '渠道未匹配或采集信息不足')}
              {metric('reason:历史未记录', '历史未记录', '缺少原始来源依据')}
              {metric('direct:无引荐信息', '直接访问 · 无引荐信息', '可能是书签、输入网址或来源被隐藏')}
              {metric('direct:历史未记录', '直接访问 · 历史未记录', '旧数据无法还原')}
              {metric('restored', '保留跳转前来源', '同一标签页短时间内跳转到同路径语言版本')}
            </>
          )}
          {tab === 5 && (
            <>
              <p className="fine">
                首次进站来源 · 按会话统计，联系事件按每页每类去重。直接访问可能缺少来源，历史记录沿用原分类。
              </p>
              <Visual
                mode={2}
                table={!chart}
                data={{
                  total: { sessions: total, contacts: s.sources.reduce((sum, x) => sum + x.contacts, 0) },
                }}
                active={active}
                rows={s.sources.map((x) => ({
                  ...x,
                  info:
                    x.views +
                    ' 次浏览 · 平均 ' +
                    (x.views / x.n).toFixed(2) +
                    ' 页 · 联系 ' +
                    x.events +
                    ' 次',
                }))}
                pick={(r) => pick(r.key, r.label)}
                contactPick={(r) => pick('contact:' + r.key, r.label + ' · 有联系')}
              />
            </>
          )}
          {tab === 0 && (
            <>
              <div className="vi-depth">
                <div>
                  <strong>每次会话浏览页数</strong>
                  <p className="fine">共 {total} 条会话，含同页重复打开</p>
                  {depthNames.map((label, i) => metric('depth:' + i, label, ''))}
                </div>
                <div>
                  <strong>多次浏览的去向</strong>
                  <p className="fine">
                    共 {repeat} 条，占全部会话 {pct(repeat, total)}。下列占比以这 {repeat} 条为基数。
                  </p>
                  {repeat ? (
                    <>
                      {metric('cross', '访问不同路径', '', repeat)}
                      {metric('repeat', '仅重复同一路径', '', repeat)}
                      <p className="fine">访问不同路径的会话占全部 {pct(n('cross'), total)}。</p>
                    </>
                  ) : (
                    <p>尚无多次浏览</p>
                  )}
                </div>
              </div>
            </>
          )}
          {(tab === 1 || tab === 2) && (
            <>
              <div className="row wrap">
                <input
                  aria-label="搜索路径"
                  className="textctl"
                  placeholder="搜索路径"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    clear();
                  }}
                />
                {tab === 1 && (
                  <>
                    <select
                      className="textctl"
                      aria-label="入口排序"
                      value={sort}
                      onChange={(e) => {
                        order(e.target.value);
                        clear();
                      }}
                    >
                      <option value="n">按会话量</option>
                      <option value="next">按续览会话</option>
                      <option value="contacts">按联系会话</option>
                    </select>
                    <label>
                      <input
                        type="checkbox"
                        checked={only}
                        onChange={(e) => {
                          restrict(e.target.checked);
                          clear();
                        }}
                      />{' '}
                      只看有联系
                    </label>
                  </>
                )}
              </div>
              {tab === 1 ? (
                <>
                  <p className="fine">
                    共 {entries.length} 个入口，当前展示 {Math.min(limit, entries.length)}{' '}
                    个。入口取首个记录页。续览率为随后查看其他路径的会话占比，联系按会话去重。
                  </p>
                  {chart ? (
                    <Visual
                      mode={4}
                      data={{ total: { sessions: total } }}
                      active={active}
                      rows={entries
                        .slice(0, limit)
                        .map((x) => ({
                          ...x,
                          label: x.path,
                          info: '续览 ' + x.next + ' · ' + pct(x.next, x.n),
                        }))}
                      pick={(r) => w.detail('page360',r.label)}
                    />
                  ) : (
                    entries.slice(0, limit).map((e) => (
                      <div key={e.key} className="vi-line">
                        <button type="button" className="dc-page" onClick={()=>w.detail('page360',e.path)}>{e.path} ↗</button>
                        <button title={t('查看会话')} aria-pressed={active===e.key} onClick={()=>pick(e.key,'入口 '+e.path)}>
                          {e.n} 会话　续览 {e.next}（{pct(e.next, e.n)}）　联系 {e.contacts}
                        </button>
                      </div>
                    ))
                  )}
                </>
              ) : (
                <>
                  <p className="fine">
                    按进入时间排列，忽略连续同路径。共 {s.transitions}{' '}
                    次跨路径浏览，多标签页顺序不一定代表直接点击。
                  </p>
                  {chart && edges.length > 0 && (
                    <Flow
                      active={active}
                      rows={edges
                        .slice(0, Math.min(limit, 10))
                        .map((e) => ({ ...e, label: e.from + ' → ' + e.to }))}
                      pick={(r) => pick(r.key, r.label)}
                    />
                  )}
                  {edges.slice(0, limit).map((e) => (
                    <button
                      key={e.key}
                      type="button"
                      className="vi-line"
                      aria-pressed={active === e.key}
                      onClick={() => pick(e.key, e.from + ' → ' + e.to)}
                    >
                      <span className="vi-path">
                        <span title={e.from}>{e.from}</span> <b>→</b> <span title={e.to}>{e.to}</span>
                      </span>
                      <span>
                        {e.n} 次　{n(e.key)} 会话
                      </span>
                    </button>
                  ))}
                </>
              )}
              {actions.length > 0 && (
                <>
                  <p className="fine">发生联系事件的页面 · 同一页同类事件只计一次，点击不等于有效询盘。</p>
                  {actions.slice(0, limit).map((e) => (
                    <button
                      key={e.key}
                      type="button"
                      className="vi-line"
                      aria-pressed={active === e.key}
                      onClick={() => pick(e.key, e.path + ' → ' + e.event)}
                    >
                      <span>
                        {e.path} <b>→</b> {e.event}
                      </span>
                      <span>{n(e.key)} 会话</span>
                    </button>
                  ))}
                </>
              )}
              {!entries.length && !edges.length && !actions.length && <p>暂无匹配路径</p>}
              {Math.max(entries.length, edges.length, actions.length) > limit && (
                <button type="button" onClick={() => more(limit + 25)}>
                  显示更多路径
                </button>
              )}
            </>
          )}
          {tab === 3 && (
            <>
              {chart && (
                <Rank
                  ring
                  total={total}
                  active={active}
                  rows={[
                    { key: 'bot', label: '疑似机器人', n: n('bot') },
                    { key: 'normal', label: '未标记', n: total - n('bot') },
                  ]}
                  pick={(r) => pick(r.key, r.label)}
                />
              )}
              {!chart && metric('bot', '疑似机器人', '短时间高频打开页面，明细中可查看原因')}
              <p className="fine">
                12 秒内至少 8 次浏览，或 30 秒内连续打开同一路径至少 6 次。另检查 6 秒内连续打开 5
                个不同路径且每页可见不超过 1
                秒、无联系事件，或自动化客户端伴随快速浏览。快速刷新也可能触发。国家未知、直接访问或停留短均不会单独触发。只标记，不删除。
              </p>
            </>
          )}
          {tab === 4 && (
            <>
              {!!n('geoSample') && (
                <p className="fine">
                  新版定位样本 {n('geoSample')} 条 · IP {pct(n('geoIP'), n('geoSample'))} · 国家{' '}
                  {pct(n('geoCountry'), n('geoSample'))} · 城市 {pct(n('geoCity'), n('geoSample'))} ·
                  服务端提供国家 {n('geoServer')} 条。仅统计字段覆盖率。
                </p>
              )}
              {metric('unknown', '国家未知', '定位尚未返回或不可用，仍计入会话')}
              {metric('zero', '可见时长为零', '可能快速离开或未收到后续上报')}
              {metric('legacy', '缺少来源依据', '包含旧版记录，直接访问已注明无来源信息的除外')}
              {metric('cap', '达到单会话记录上限', '已记录 100 页，后续新页可能缺失')}
              {metric('clock', '时间异常', '单页可见时长超过记录跨度 5 秒以上，检查设备时钟')}
              {s.eligible ? (
                metric('split', '疑似会话断开', '同 IP 和终端在 2 分钟内以新会话访问另一页，统计涉及的会话')
              ) : (
                <p className="fine">缺少完整 IP，无法核对跨会话连续性。</p>
              )}
              <p className="fine">
                连续性可比 {s.eligible}{' '}
                条。共享网络可能误判，不自动合并。各项可重叠。仅检查已收到的记录，无法判断从未上报的访问。
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Hours({
  stats,
  active,
  pick,
  chart,
}: {
  chart: boolean;
  stats: Stats;
  active: string;
  pick: (k: string, l: string) => void;
}) {
  const modes = {
    total: ['进站会话', 'hour'],
    intent: ['高意向会话', 'intentHour'],
    contacts: ['联系会话', 'contactsHour'],
    clicks: ['WhatsApp 点击次数', 'waHour'],
  };
  const [mode, setMode] = useState<keyof typeof modes>('total');
  const [label, prefix] = modes[mode],
    hours = stats.hours,
    clicks = mode === 'clicks';
  const now = new Date(Date.now() + 28800000);
  const current = stats.day === now.toISOString().slice(0, 10) ? now.getUTCHours() : -1;
  const future = (h: number) => current >= 0 && h > current && !hours[h].total;
  const max = Math.max(...hours.map((h) => h[mode])),
    step = Math.max(1, Math.ceil(max / 4)),
    cap = step * 4;
  const hour = (h: number) => String(h).padStart(2, '0') + ':00';
  const peak = hours.filter((h) => h[mode] === max).map((h) => hour(h.hour));
  const legacy = hours.some((h) => h.legacy);
  const carry = stats.count('carry');
  const amount = (h: Stats['hours'][number]) => (clicks && h.legacy ? '≥' : '') + h[mode];
  const select = (h: number) => pick(prefix + ':' + h, hour(h) + ' 进站 · ' + label);
  return (
    <>
      <div className="row wrap">
        {(Object.keys(modes) as Array<keyof typeof modes>).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={mode === k}
            onClick={() => {
              if (k !== mode && active) pick('', '');
              setMode(k);
            }}
          >
            {modes[k][0]}
          </button>
        ))}
      </div>
      <p className="fine">
        按首次进站时间归组（北京时间） ·{' '}
        {max
          ? label +
            '峰值 ' +
            peak[0] +
            (peak.length > 1 ? ' 等 ' + peak.length + ' 个时段' : '') +
            '（' +
            (clicks && legacy ? '≥' : '') +
            max +
            (clicks ? ' 次' : ' 条') +
            '）'
          : '暂无' + label}
        {current >= 0 && ' · 当前小时仍在统计，后续时段尚未开始'}
      </p>
      {!chart ? (
        <div className="vh-grid">
          <table>
            <thead>
              <tr>
                {['时段', label, 'WhatsApp 会话', ...(clicks ? [] : ['点击次数']), '提交表单'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hours.map((h) => (
                <tr key={h.hour}>
                  <td>
                    <button
                      disabled={!h[mode]}
                      aria-pressed={active === prefix + ':' + h.hour}
                      onClick={() => select(h.hour)}
                    >
                      {hour(h.hour)}
                      {current === h.hour ? ' 统计中' : ''}
                    </button>
                  </td>
                  {future(h.hour) ? (
                    <td colSpan={clicks ? 3 : 4}>尚未开始</td>
                  ) : (
                    <>
                      <td>{amount(h)}</td>
                      <td>{h.wa}</td>
                      {!clicks && (
                        <td>
                          {h.legacy ? '≥' : ''}
                          {h.clicks}
                        </td>
                      )}
                      <td>{h.forms}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="vh-scroll">
            <div className="vi-hours">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="vi-tick" style={{ bottom: 28 + 43 * i }}>
                  <span>{i * step}</span>
                </span>
              ))}
              {hours.map((h) => {
                const n = h[mode],
                  k = prefix + ':' + h.hour,
                  later = future(h.hour);
                const title =
                  hour(h.hour) +
                  (later
                    ? ' 尚未开始'
                    : ' 进站 · ' +
                      label +
                      ' ' +
                      amount(h) +
                      (clicks ? ' 次' : ' 条') +
                      ' · ' +
                      h.wa +
                      ' 条会话点击 WhatsApp，' +
                      (h.legacy ? '至少' : '共') +
                      h.clicks +
                      ' 次 · 提交表单 ' +
                      h.forms +
                      ' 条会话');
                return (
                  <button
                    key={k}
                    title={title}
                    aria-label={title}
                    aria-pressed={active === k}
                    data-now={h.hour === current}
                    data-later={later}
                    disabled={!n}
                    type="button"
                    onClick={() => select(h.hour)}
                  >
                    <span className="vi-col" style={{ height: (172 * n) / cap }}>
                      <b>{later ? '—' : amount(h)}</b>
                      {(clicks || h.wa > 0) && <i style={{ height: clicks ? '100%' : (172 * h.wa) / cap }} />}
                    </span>
                    <span>{hour(h.hour).slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="fine">
            {!clicks && (
              <>
                <span className="vh-key" /> 未点击 WhatsApp　
              </>
            )}
            <span className="vh-key vh-green" />{' '}
            {clicks ? 'WhatsApp 点击次数，点柱查看对应会话' : '点击过 WhatsApp 的会话，柱顶为所选会话数'}。
            {legacy ? '≥ 表示含旧记录，只能确认最低点击次数。' : ''}
          </p>
        </>
      )}
      {carry > 0 && (
        <button type="button" aria-pressed={active === 'carry'} onClick={() => pick('carry', '跨日记录')}>
          另有 {carry} 条跨日记录，已计入当日列表，未计入进站时段 ›
        </button>
      )}
    </>
  );
}
