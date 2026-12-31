'use client';
import React, { useEffect, useState } from 'react';
import { Cloud, Database, Mail, Server, Search, Clock, ArrowRight } from 'lucide-react';
import type { Obj } from './data';
type T = (zh: string, en: string) => string;
const tableNames = ['search_days', 'search_runs', 'search_windows'];
const colors = ['var(--blue)', 'var(--green)', 'var(--orange)'];
const sum = (a: Obj) => tableNames.reduce((s, k) => s + (a?.[k] || 0), 0);
const day = (at: number) => new Date(at + 28800000).toISOString().slice(0, 10);
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export function Trend({
  title,
  points,
  labels,
  unit = '',
  bars = false,
  t,
}: {
  title: string;
  points: Obj[];
  labels: string[];
  unit?: string;
  bars?: boolean;
  t: T;
}) {
  const [focus, set] = useState(-1);
  const max = Math.max(1, ...points.flatMap((p) => p.values).filter(Number.isFinite));
  const index = focus >= 0 && focus < points.length ? focus : points.length - 1;
  const x = (i: number) => (points.length === 1 ? 50 : 4 + (92 * i) / (points.length - 1));
  const min = Math.min(0, ...points.flatMap((p) => p.values).filter(Number.isFinite));
  const y = (v: number) => 95 - (86 * (v - min)) / (max - min);
  const label = (p: Obj) =>
    p.label +
    ' · ' +
    p.values
      .map((v: number, i: number) => labels[i] + ' ' + (Number.isFinite(v) ? fmt(v) + unit : '—'))
      .join(' · ');
  return (
    <section className="panel cvBox">
      <h3>{title}</h3>
      {!points.length ? (
        <div className="cvBlank muted">{t('暂无记录', 'No observations')}</div>
      ) : (
        <>
          <div className="cvLegend">
            <span>{points[index].label}</span>
            {labels.map((l, j) => (
              <span key={l}>
                <i style={{ background: colors[j] }} />
                {l}{' '}
                <b>{Number.isFinite(points[index].values[j]) ? fmt(points[index].values[j]) + unit : '—'}</b>
              </span>
            ))}
          </div>
          <div className="cvPlot" onMouseLeave={() => set(-1)}>
            <svg
              width="100%"
              height="100%"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {[9, 52, 95].map((k) => (
                <path
                  key={k}
                  d={'M0 ' + k + 'H100'}
                  stroke="var(--line)"
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={k === 95 ? '' : '3 4'}
                />
              ))}
              {labels.map((l, j) => (
                <g key={l}>
                  {points.map((p, i) => {
                    const v = p.values[j],
                      last = points[i - 1]?.values[j],
                      w = Math.min(4, 34 / points.length);
                    if (!Number.isFinite(v)) return null;
                    if (bars)
                      return (
                        <rect
                          key={i}
                          x={x(i) + (j - 0.95) * w}
                          y={y(v)}
                          width={w * 0.88}
                          height={y(0) - y(v)}
                          fill={colors[j]}
                          opacity={index === i ? 1 : 0.67}
                        />
                      );
                    return Number.isFinite(last) && !p.break ? (
                      <line
                        key={i}
                        x1={x(i - 1)}
                        y1={y(last)}
                        x2={x(i)}
                        y2={y(v)}
                        stroke={colors[j]}
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null;
                  })}
                </g>
              ))}
            </svg>
            {points.map((p, i) => (
              <button
                type="button"
                key={i}
                aria-label={label(p)}
                onFocus={() => set(i)}
                onClick={() => set(i)}
                onMouseEnter={() => set(i)}
                style={{ left: x(i) + '%', width: Math.min(8, 92 / points.length) + '%' }}
                className={index === i ? 'cvActive' : ''}
              >
                {!bars &&
                  p.values.map(
                    (v: number, j: number) =>
                      Number.isFinite(v) && <i key={j} style={{ top: y(v) + '%', background: colors[j] }} />,
                  )}
              </button>
            ))}
          </div>
          <div className="between muted fine">
            <span>{points[0].label}</span>
            <span>{points.length === 1 ? t('仅一个采样点', 'One observation') : points.at(-1)?.label}</span>
          </div>
        </>
      )}
    </section>
  );
}
export function Overview({
  d,
  select,
  t,
  live,
}: {
  d: Obj;
  select: (s: string) => void;
  t: T;
  live: boolean;
}) {
  const [node, pick] = useState(1);
  const c = d.current,
    b = d.backup,
    last = d.operations.find((r: Obj) => r.kind === 'backup');
  const nodes: [any, string, string, string, string][] = [
    [
      Search,
      t('搜索平台', 'Sources'),
      t('采集范围', 'Sources'),
      t(
        '可接入 GSC、Bing、Yandex，实际采集取决于各站点绑定。',
        'GSC, Bing and Yandex depend on per-site connections.',
      ),
      'jobs',
    ],
    [
      Cloud,
      'Workers',
      !live ? 'idle' : c.state === 'running' ? 'busy' : c.failed ? 'bad' : 'ok',
      t(
        '北京时间每天 09:00 调度，09:10 和 09:25 补查邮件。',
        'Daily at 09:00 UTC+8, mail checks at 09:10 and 09:25.',
      ),
      'jobs',
    ],
    [
      Server,
      'Studio',
      c.failed ? 'bad' : c.state === 'running' ? 'busy' : c.total && c.complete === c.total ? 'ok' : 'idle',
      t('今日采集完成 ', 'Completed today ') + c.complete + ' / ' + c.total,
      'jobs',
    ],
    [
      Database,
      'D1',
      last && !last.ok ? 'bad' : d.pending === 'backup' || d.staging ? 'busy' : b?.consistent ? 'ok' : 'idle',
      b
        ? fmt(sum(b.counts)) + t(' 条归档记录', ' archived rows')
        : t('等待首次备份', 'Waiting for first backup'),
      'backup',
    ],
    [
      Mail,
      'Gmail',
      !d.gmail
        ? 'idle'
        : d.alert?.status === 'failed'
          ? 'bad'
          : d.alert?.status === 'pending'
            ? 'busy'
            : 'ok',
      d.gmail
        ? t('发件人已配置，任务失败后通知管理员。', 'Sender configured for administrator alerts.')
        : t('尚未配置 Gmail', 'Gmail not configured'),
      'jobs',
    ],
  ];
  const labels: Obj = {
    ok: t('正常', 'Ready'),
    idle: t('待确认', 'Pending'),
    busy: t('处理中', 'Working'),
    bad: t('异常', 'Error'),
  };
  return (
    <section className="panel cvBox">
      <h3>{t('采集与通知流程', 'Collection and notifications')}</h3>
      <div className="cvFlow">
        {nodes.map(([Icon, name, state], i) => (
          <React.Fragment key={name}>
            {(i === 1 || i === 2) && (
              <span className={'cvWire ' + (c.state === 'running' ? 'cvMove' : '')}>
                <ArrowRight size={15} />
              </span>
            )}
            <button type="button" aria-pressed={node === i} onClick={() => pick(i)}>
              <Icon size={21} />
              <b>{name}</b>
              <span className={'cvState ' + state}>
                <i />
                {i === 4 && state === 'ok' ? t('已配置', 'Configured') : labels[state] || state}
              </span>
            </button>
          </React.Fragment>
        ))}
      </div>
      <div className="between wrap fine">
        <span>{nodes[node][3]}</span>
        <button type="button" className="cvLink" onClick={() => select(nodes[node][4])}>
          {t('查看详情', 'Details')} →
        </button>
      </div>
    </section>
  );
}
function Timer({ t }: { t: T }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const h = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);
  const n = Math.ceil((86400000 - ((now + 23 * 3600000) % 86400000)) / 1000);
  return (
    <span className="cvTimer">
      <Clock size={15} />
      {t('距离下次采集', 'Next collection in')}{' '}
      {[Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
        .map((k) => String(k).padStart(2, '0'))
        .join(':')}
    </span>
  );
}
export function Jobs({
  records,
  selected,
  choose,
  t,
}: {
  records: Obj[];
  selected: string;
  choose: (s: string) => void;
  t: T;
}) {
  const days = Array.from({ length: 30 }, (_, i) => day(Date.now() - (29 - i) * 86400000));
  const rows = records.filter((r) => days.includes(day(r.at)));
  const failed = rows.filter((r) => !r.ok).length;
  const [over, set] = useState('');
  const buckets = days.map((date) => {
    const a = rows.filter((r) => day(r.at) === date);
    return {
      date,
      count: a.length,
      fail: a.filter((r) => !r.ok).length,
      seconds: a.length ? a.reduce((s, r) => s + r.ms, 0) / 1000 : null,
    };
  });
  const detail = (p: Obj) =>
    p.date +
    ' · ' +
    (p.count ? p.count + t(' 次执行，失败 ', ' runs, failed ') + p.fail : t('无记录', 'No records'));
  return (
    <>
      <section className="panel cvBox">
        <div className="between wrap">
          <h3>{t('近 30 天任务', 'Last 30 days')}</h3>
          <Timer t={t} />
        </div>
        <div className="cvLegend">
          {t('成功率', 'Success rate')}{' '}
          <b>{rows.length ? fmt((100 * (rows.length - failed)) / rows.length) + '%' : '—'}</b>
          {t('执行', 'Runs')} <b>{rows.length}</b>
          {t('失败', 'Failed')} <b>{failed}</b>
        </div>
        <div className="cvDays" onMouseLeave={() => set('')}>
          {buckets.map((p) => (
            <button
              type="button"
              key={p.date}
              onMouseEnter={() => set(p.date)}
              onFocus={() => set(p.date)}
              onClick={() => choose(p.date === selected ? '' : p.date)}
              className={p.fail ? 'bad' : p.count ? 'ok' : ''}
              title={detail(p)}
              aria-label={detail(p)}
              aria-pressed={selected === p.date}
            >
              {p.date.slice(-2)}
            </button>
          ))}
        </div>
        <div className="between wrap fine muted">
          <span>{detail(buckets.find((p) => p.date === (over || selected)) || buckets[29])}</span>
          {selected ? (
            <button type="button" className="cvLink" onClick={() => choose('')}>
              {t('清除日期筛选', 'Clear day')}
            </button>
          ) : (
            t('绿色成功 · 红色含失败 · 灰色无记录', 'Green success · Red failures · Gray no records')
          )}
        </div>
      </section>
      <Trend
        title={t('每日任务累计耗时', 'Total duration per day')}
        points={buckets.map((p) => ({ label: p.date.slice(5), values: [p.seconds] }))}
        labels={[t('耗时', 'Duration')]}
        unit=" s"
        t={t}
      />
    </>
  );
}
export function Storage({ d, t }: { d: Obj; t: T }) {
  const counts = d.database?.counts || [0, 0, 0],
    total = counts.reduce((a: number, b: number) => a + b, 0);
  const samples: Obj[] = [...d.samples].reverse();
  const size = d.database?.bytes / 1048576;
  const q = d.capacity || {};
  let a = 0;
  const ring = counts
    .map((v: number, i: number) => {
      const from = a;
      a += (100 * v) / (total || 1);
      return colors[i] + ' ' + from + '% ' + a + '%';
    })
    .join(',');
  return (
    <div className="cvPair">
      <section className="panel cvBox">
        <h3>{t('整库容量', 'Database size')}</h3>
        <strong className="cvBig">{size ? fmt(size) + ' MiB' : '—'}</strong>
        <div className="cvLegend">
          {q.limit ? (
            <b>
              Workers {q.plan === 'paid' ? 'Paid' : 'Free'} · {q.plan === 'paid' ? '10 GB' : '500 MB'}
            </b>
          ) : (
            <b>
              {q.plan === 'denied'
                ? t('账单读取权限不足', 'Billing access denied')
                : q.plan === 'missing'
                  ? t('等待 Billing Read 授权', 'Awaiting Billing Read')
                  : t('套餐暂时无法确认', 'Plan unconfirmed')}
            </b>
          )}
          {q.checked > 0 && (
            <span>
              {t('最近检查', 'Checked')}{' '}
              {new Date(q.checked).toLocaleString(undefined, { timeZone: 'Asia/Shanghai', hour12: false })}
            </span>
          )}
        </div>
        {q.percent != null && (
          <>
            <progress
              aria-label={t('单库已用', 'Storage used')}
              style={{
                accentColor: q.level >= 85 ? 'var(--red)' : q.level ? 'var(--orange)' : 'var(--blue)',
              }}
              max={100}
              value={Math.min(100, q.percent)}
            />
            <div className="between wrap fine">
              <b>{fmt(q.percent)}%</b>
              <span>
                {t('剩余', 'Remaining')} {fmt(q.remaining / 1000000)} MB
              </span>
            </div>
          </>
        )}
        <div className="fine">
          {t('预计可用', 'Estimated runway')} ·{' '}
          {q.days != null
            ? fmt(q.days) + t(' 天', ' days')
            : !q.limit
              ? t('等待套餐确认', 'Awaiting plan')
              : q.perDay == null
                ? t('至少需要 3 天采样', 'Needs 3 daily samples')
                : t('近期无净增长', 'No recent growth')}
        </div>
        <small>
          {t('按近 30 天实际采样净增估算', 'Based on available samples over 30 days')} · {q.observations || 0}{' '}
          {t('天', 'days')}
        </small>
        <small>
          Gmail · 70% / 85% / 95% ·{' '}
          {!d.gmail
            ? t('未配置发件人', 'Not configured')
            : !q.limit
              ? t('等待授权或同步', 'Awaiting sync')
              : q.notice?.status === 'sent'
                ? t('已提醒', 'Notified')
                : q.notice
                  ? t('请检查发件状态', 'Check delivery')
                  : t('监测中', 'Monitoring')}
        </small>
      </section>
      <section className="panel cvBox">
        <h3>{t('备份记录分布', 'Snapshot rows')}</h3>
        <div className="cvRing">
          <div style={{ background: total ? 'conic-gradient(' + ring + ')' : 'var(--line)' }}>
            <b>{total ? fmt(total) : '—'}</b>
          </div>
          <div>
            {tableNames.map((k, i) => (
              <div key={k}>
                <i style={{ background: colors[i] }} />
                {k} <b>{total ? fmt(counts[i]) : '—'}</b>
              </div>
            ))}
          </div>
        </div>
      </section>
      <Trend
        title={t('容量变化', 'Storage history')}
        points={samples.map((p) => ({ label: p.day, values: [p.bytes ? p.bytes / 1048576 : null] }))}
        labels={['D1']}
        unit=" MiB"
        t={t}
      />
      <Trend
        title={t('归档分片读写', 'Archive fragments')}
        points={samples.map((p) => ({ label: p.day, values: [p.read, p.written] }))}
        labels={[t('读', 'Read'), t('写', 'Written')]}
        bars
        t={t}
      />
      <Trend
        title={t('相邻快照记录净增', 'Net change between snapshots')}
        points={samples
          .map((p, i) => ({
            label: p.day,
            values: [
              p.total != null && samples[i - 1]?.total != null ? p.total - samples[i - 1].total : null,
            ],
          }))
          .filter((p) => p.values[0] != null)}
        labels={[t('净增', 'Net')]}
        t={t}
      />
    </div>
  );
}
export function Versions({ d, t, date }: { d: Obj; t: T; date: (n: number) => string }) {
  const versions: Obj[] = d.versions || [],
    b = d.backup;
  const [id, pick] = useState('');
  const progress = d.staging || b;
  const v = versions.find((x) => x.revision === id) || versions[0];
  const history: Obj[] = [...d.operations]
    .reverse()
    .filter((x) => x.kind === 'backup' && x.ok && x.changed != null);
  if (!history.length && b?.changed != null) history.push(b);
  return (
    <>
      <div className="cvPair">
        <section className="panel cvBox">
          <h3>{d.staging ? t('本轮校验进度', 'Current progress') : t('最近校验', 'Latest verification')}</h3>
          <strong className="cvBig">
            {progress
              ? progress.checked + (progress.total ? ' / ' + progress.total : t(' 块', ' blocks'))
              : '—'}
          </strong>
          {progress?.total > 0 && <progress max={progress.total} value={progress.checked} />}
          <div className="fine muted">
            {d.staging
              ? t('新版本分批传输中', 'New transfer in progress')
              : b
                ? t('分块已回读 · ', 'Verified blocks · ') + date(b.at)
                : t('暂无已验证版本', 'No verified snapshot')}
          </div>
        </section>
        <Trend
          title={t('增量备份变化', 'Incremental backups')}
          points={history.map((x) => ({ label: date(x.at), values: [x.changed] }))}
          labels={[t('变更块', 'Changed blocks')]}
          t={t}
        />
      </div>
      <section className="panel cvBox">
        <h3>{t('D1 版本时间线', 'D1 version timeline')}</h3>
        {!v ? (
          <div className="muted">{t('等待 Worker 回传版本清单', 'Waiting for version inventory')}</div>
        ) : (
          <>
            {versions.map((x) => (
              <button
                type="button"
                className="cvVersion"
                aria-pressed={x === v}
                onClick={() => pick(x.revision)}
                key={x.revision}
              >
                <span>{date(x.at)}</span>
                <code>{x.revision.slice(0, 10)}</code>
                <b>
                  {fmt(sum(x.counts))} {t('条', 'rows')}
                </b>
              </button>
            ))}
            <div className="cvLegend">
              {tableNames.map((k) => (
                <span key={k}>
                  {k} <b>{fmt(v.counts[k])}</b>
                </span>
              ))}
              <button
                type="button"
                className="cvLink"
                onClick={() => {
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(
                    new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' }),
                  );
                  a.download = 'D1-' + v.revision + '.json';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                }}
              >
                {t('下载版本信息', 'Download metadata')}
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
