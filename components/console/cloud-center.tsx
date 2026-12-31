'use client';
import { PlatformTiles } from './platform-tiles';
import { cloudCalendar } from './platform-trend';
import { Overview, Jobs, Storage, Versions } from './cloud-visual';
import React, { useState, useEffect } from 'react';
import { RefreshCw, Download, RotateCw } from 'lucide-react';
import { useAsync, request, useWork, errorText, type Obj } from './data';
import { Btn, Seg, Busy, Problem } from './ui';
export function CloudCenter({ children }: { children: React.ReactNode }) {
  const w = useWork(),
    en = w.profile.lang === 'en',
    t = (zh: string, eng: string) => (en ? eng : zh);
  const [selected, choose] = useState('');
  const [tab, select] = useState('home'),
    [rev, set] = useState(0),
    [busy, toggle] = useState(false);
  const r = useAsync('cloud-ops:' + rev, () => request('cloud-ops', { action: 'status' }), tab !== 'bots');
  const reload = () => set((n) => n + 1);
  useEffect(() => {
    if (tab === 'bots') return;
    const h = setInterval(() => {
      if (!document.hidden) reload();
    }, 90000);
    return () => clearInterval(h);
  }, [tab]);
  const d = r.data,
    db = d?.database,
    b = d?.backup,
    c = d?.current;
  const date = (n: number) =>
    n
      ? new Date(n).toLocaleString(en ? 'en-GB' : 'zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
      : '—';
  const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString() : '—');
  const live = d?.heartbeat && Date.now() - d.heartbeat < 1800000;
  const action = async (name: string) => {
    if (busy) return;
    toggle(true);
    try {
      await request('cloud-ops', { action: name, confirmed: true });
      w.notify(t('已排队，等待 Worker 领取', 'Queued for the Worker'));
      reload();
    } catch (e) {
      w.notify(errorText(e));
    } finally {
      toggle(false);
    }
  };
  const kinds: Obj = {
    daily: t('每日采集', 'Collection'),
    retry: t('重试采集', 'Retry'),
    backup: t('增量备份', 'Backup'),
    mail: t('邮件补查', 'Mail check'),
  };
  const reasons: Obj = {
    collect: t('采集未完成', 'Incomplete'),
    mail: t('发件检查失败', 'Mail error'),
    backup: t('备份校验失败', 'Backup error'),
    connection: t('接口异常', 'API error'),
    source: t('源数据变动或为空', 'Source changed or empty'),
    quota: t('额度限制', 'Rate limited'),
  };
  const days = React.useMemo(() => d ? cloudCalendar(d) : [], [d]);
  const cards = (items: [string, string | number, string, string?, string?, string?][]) => (
    <PlatformTiles rows={days} items={items.map(([title, value, hint, metric, caption, unit]) =>
      ({ title, value: String(value), hint, metric, caption, unit }))} />
  );
  const runs = (d?.operations || []).filter((x: Obj) =>
    ['db', 'backup'].includes(tab)
      ? x.kind === 'backup'
      : tab === 'jobs'
        ? x.kind !== 'backup' &&
          (!selected || new Date(x.at + 28800000).toISOString().slice(0, 10) === selected)
        : true,
  );
  const next = new Date(Date.now() + 28800000);
  next.setUTCHours(9, 0, 0, 0);
  if (next.getTime() <= Date.now() + 28800000) next.setUTCDate(next.getUTCDate() + 1);
  return (
    <div className="stack cf280">
      <div className="between wrap">
        <div>
          <h2>{t('Cloudflare 管理中心', 'Cloudflare center')}</h2>
          <div className="fine muted">
            {tab === 'bots'
              ? w.site
              : t('主账号 · 全工作台 · 北京时间', 'Primary account · Workspace · UTC+8')}
          </div>
        </div>
        {tab !== 'bots' && (
          <Btn sm icon={<RefreshCw />} aria-busy={r.loading} disabled={r.loading} onClick={reload}>
            {t('刷新', 'Refresh')}
          </Btn>
        )}
      </div>
      <div className="row wrap">
        <Seg
          options={[
            ['home', t('运行概览', 'Overview')],
            ['jobs', 'Workers'],
            ['db', t('D1 数据库', 'D1 database')],
            ['backup', t('备份中心', 'Backups')],
            ['bots', t('爬虫分析', 'Crawlers')],
          ]}
          value={tab}
          onChange={select}
        />
      </div>
      {tab === 'bots' ? (
        children
      ) : r.error ? (
        <Problem message={r.error} retry={reload} />
      ) : !d ? (
        <Busy />
      ) : (
        <>
          {d.pending && (
            <div className="fine">
              {kinds[d.pending]} · {t('排队中，等待 Worker 领取', 'Queued for the Worker')}
            </div>
          )}
          {tab === 'home' &&
            cards([
              [
                'Worker',
                !d.heartbeat ? t('未连接', 'Offline') : live ? t('正常', 'Online') : t('心跳超时', 'Overdue'),
                date(d.heartbeat), 'runs', t('每日任务次数', 'Daily runs'),
              ],
              [
                t('今日采集', 'Today'),
                c.complete + ' / ' + c.total,
                t('失败 ', 'Failed ') + c.failed + t(' · 警告 ', ' · Warnings ') + c.warnings,
                'complete', t('每日完成项', 'Items completed per day'),
              ],
              [
                'D1',
                db?.bytes ? (db.bytes / 1048576).toFixed(2) + ' MiB' : '—',
                b ? date(b.at) : t('暂无已校验备份', 'No verified backup'),
                'mib', t('容量', 'Storage') + ' · MiB', ' MiB',
              ],
              [
                t('故障提醒', 'Failure alerts'),
                d.gmail ? t('Gmail 已配置', 'Gmail configured') : t('未配置', 'Not configured'),
                d.alert
                  ? date(d.alert.at) + ' · ' + d.alert.status
                  : t('仅在任务失败时通知管理员', 'Failures only · admin inbox'),
                'failures', t('每日失败任务', 'Failed runs per day'),
              ],
            ])}
          {tab === 'home' && <Overview d={d} t={t} live={!!live} select={select} />}
          {tab === 'jobs' && (
            <Jobs
              records={d.operations.filter((x: Obj) => x.kind !== 'backup')}
              selected={selected}
              choose={choose}
              t={t}
            />
          )}
          {tab === 'jobs' && (
            <>
              <div className="between wrap">
                <div>
                  <h3>{t('定时采集', 'Scheduled collection')}</h3>
                  <div className="muted">
                    {t('下次采集 ', 'Next run ')}
                    {date(next.getTime() - 28800000)} · {t('邮件补查', 'Mail checks')} 09:10 / 09:25
                  </div>
                </div>
                <Btn
                  sm
                  disabled={busy || !live || !!d.pending || !c.retryable}
                  icon={<RotateCw />}
                  onClick={() => action('retry')}
                >
                  {t('重试失败项', 'Retry failed jobs')}
                </Btn>
              </div>
              {cards([
                [t('已完成', 'Completed'), c.complete + ' / ' + c.total, date(c.updated), 'complete'],
                [t('失败', 'Failed'), c.failed, t('可重试 ', 'Retryable ') + c.retryable, 'failed'],
                [t('警告', 'Warnings'), c.warnings, t('数据截止 ', 'Through ') + c.through, 'warnings'],
                [t('记录数', 'Rows'), fmt(c.rows), c.day],
              ])}
              {c.issues?.map((x: Obj, i: number) => (
                <div className="fine" key={i}>
                  {x.dataset} · {x.code || t('采集失败', 'Failed')}
                </div>
              ))}
            </>
          )}
          {tab === 'db' && <Storage d={d} t={t} />}
          {tab === 'backup' && <Versions d={d} t={t} date={date} />}
          {tab === 'backup' && (
            <>
              <div className="between wrap">
                <div>
                  <h3>{t('搜索历史备份', 'Search history backup')}</h3>
                  <span className="fine muted">
                    {t(
                      '每日增量 · 保留最近 7 个不同版本 · 不含凭据和访客明细',
                      'Daily · Last 7 distinct revisions · No credentials or visitors',
                    )}
                  </span>
                </div>
                <div className="row wrap">
                  <Btn sm disabled={busy || !live || !!d.pending} onClick={() => action('backup')}>
                    {t('立即排队备份', 'Queue backup')}
                  </Btn>
                  {b && (
                    <Btn
                      sm
                      icon={<Download />}
                      onClick={() => {
                        const a = document.createElement('a');
                        a.download = 'cloudflare-check.json';
                        a.href = URL.createObjectURL(
                          new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }),
                        );
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                      }}
                    >
                      {t('下载校验报告', 'Download audit')}
                    </Btn>
                  )}
                </div>
              </div>
              {cards([
                [
                  t('数据库大小', 'Database size'),
                  db?.bytes ? (db.bytes / 1048576).toFixed(2) + ' MiB' : '—',
                  date(d.heartbeat), 'mib', undefined, ' MiB',
                ],
                [
                  t('备份校验', 'Verification'),
                  !b ? '—' : b.consistent ? t('一致', 'Matched') : t('有新变化', 'Changed'),
                  date(b?.at),
                ],
                [
                  t('校验分块', 'Verified blocks'),
                  fmt(b?.checked),
                  t('变更分块 ', 'Changed ') + fmt(b?.changed),
                  'changes', t('每日变更分块', 'Changed blocks per day'),
                ],
                [
                  t('最近备份读 / 写', 'Backup reads / writes'),
                  fmt(d.io?.rowsRead) + ' / ' + fmt(d.io?.rowsWritten),
                  t('归档分片行数', 'Archive fragment rows'),
                ],
              ])}
              <div className="muted fine">
                {t(
                  '按采集版本与行数比对，密文在备份时回读校验。',
                  'Compares collection revisions and counts. Ciphertext verified during backup.',
                )}
              </div>
              <section className="panel tablebox">
                <table>
                  <thead>
                    <tr>
                      <th>{t('数据表', 'Table')}</th>
                      <th>Studio</th>
                      <th>{t('D1 快照', 'D1 snapshot')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {['search_days', 'search_runs', 'search_windows'].map((k) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td>{fmt(b?.source?.[k])}</td>
                        <td>{fmt(b?.counts?.[k])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
          {tab === 'db' && !!d.samples?.length && (
            <section className="panel tablebox">
              <table>
                <thead>
                  <tr>
                    <th>{t('日期（北京时间）', 'Day (UTC+8)')}</th>
                    <th>D1 (MiB)</th>
                    <th>{t('归档分片读取', 'Fragments read')}</th>
                    <th>{t('归档分片写入', 'Fragments written')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.samples.map((x: Obj) => (
                    <tr key={x.day}>
                      <td>{x.day}</td>
                      <td>{x.bytes ? (x.bytes / 1048576).toFixed(2) : '—'}</td>
                      <td>{fmt(x.read)}</td>
                      <td>{fmt(x.written)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <div className="between wrap">
            <h3>{t('执行记录', 'Run history')}</h3>
            <small>{t('最近 240 次 · 北京时间', 'Last 240 runs · UTC+8')}</small>
          </div>
          {runs.length ? (
            <div className="panel tablebox">
              <table>
                <thead>
                  <tr>
                    {[
                      t('时间', 'Time'),
                      t('任务', 'Task'),
                      t('状态', 'Status'),
                      t('耗时', 'Duration'),
                      t('成功 / 失败 / 警告', 'Done / Failed / Warnings'),
                      t('已发送', 'Sent'),
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.map((x: Obj, i: number) => (
                    <tr key={i}>
                      <td>{date(x.at)}</td>
                      <td>{kinds[x.kind]}</td>
                      <td>{x.ok ? t('成功', 'Success') : reasons[x.reason] || t('失败', 'Failed')}</td>
                      <td>{(x.ms / 1000).toFixed(1)} s</td>
                      <td>
                        {['daily', 'retry'].includes(x.kind)
                          ? [x.complete, x.failed, x.warnings].join(' / ')
                          : '—'}
                      </td>
                      <td>{x.sent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="panel cf280-empty muted">
              {t('当前筛选范围暂无执行记录。', 'No runs in this selection.')}
            </div>
          )}
        </>
      )}
    </div>
  );
}
