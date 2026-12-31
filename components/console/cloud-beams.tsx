'use client';
import React, { useState } from 'react';
import { Database } from 'lucide-react';
import type { Obj } from './data';

type T = (zh: string, en: string) => string;
type Tone = 'quiet' | 'busy' | 'ok' | 'warn' | 'bad';
type Node = {
  id: string;
  name: string;
  label: string;
  detail: string;
  tone: Tone;
  target?: string;
  allowIdle?: boolean;
};
const sources = { gsc: 'GSC', bing: 'Bing', yandex: 'Yandex', ga4: 'GA4' };
const marks: Record<string, string> = {
  gsc: '/visitor-icons/google.svg',
  bing: '/visitor-icons/bing.svg',
  yandex: '/visitor-icons/yandex.svg',
  studio: '/favicon.svg',
  gmail: '/visitor-icons/gmail.svg',
};

function collection(job: Obj, done: number, running: boolean, t: T): Pick<Node, 'tone' | 'label'> {
  if (!job.total) return { tone: 'quiet', label: t('未连接', 'Offline') };
  if (running) return { tone: 'busy', label: t('采集中', 'Running') };
  if (job.failed) return { tone: 'bad', label: t('失败 ', 'Failed ') + job.failed };
  if (job.warnings) return { tone: 'warn', label: t('警告 ', 'Warnings ') + job.warnings };
  if (done === job.total) return { tone: 'ok', label: t('已完成', 'Complete') };
  return { tone: 'quiet', label: done ? done + ' / ' + job.total : t('待采集', 'Waiting') };
}

export function flowModel(d: Obj, live: boolean, t: T) {
  const c = d.current, b = d.backup;
  const running = c.state === 'running';
  const inputs: Node[] = Object.entries(sources)
    .filter(([id]) => id !== 'ga4' || c.covered?.[id] || c.bySource?.[id]?.total)
    .map(([id, name]) => {
      const stats = c.bySource?.[id], count = c.covered?.[id] || 0;
      const done = c.progress?.[id] || 0;
      const state = stats ? collection(stats, done, running && c.activeSource === id, t)
        : { tone: 'quiet' as const, label: count ? t('待确认', 'Unknown') : t('未连接', 'Offline') };
      const detail = !count ? t('未绑定此平台，今日没有采集任务。', 'No connected properties or collection jobs.')
        : count + t(' 个属性 · 已完成 ', ' properties · Completed ') + done +
          (stats ? ' / ' + stats.total + t(' · 失败 ', ' · Failed ') + stats.failed +
            t(' · 警告 ', ' · Warnings ') + stats.warnings : '');
      return { id, name, ...state, detail, allowIdle: live && count > 0 };
    });
  const worker: Node = {
    id: 'workers', name: 'Workers',
    tone: !live ? (d.heartbeat ? 'bad' : 'quiet') : running ? 'busy' : 'ok',
    label: !live ? (d.heartbeat ? t('心跳超时', 'Overdue') : t('未连接', 'Offline'))
      : running ? t('运行中', 'Running') : t('正常', 'Online'),
    detail: t('北京时间每天 09:00 调度，09:10 和 09:25 补查邮件。',
      'Daily at 09:00 UTC+8, mail checks at 09:10 and 09:25.'),
  };
  const studio: Node = {
    id: 'studio', name: 'Studio', allowIdle: live && c.total > 0,
    ...collection(c, c.complete, running, t),
    detail: t('今日采集完成 ', 'Completed today ') + c.complete + ' / ' + c.total +
      t(' · 失败 ', ' · Failed ') + (c.failed || 0) + t(' · 警告 ', ' · Warnings ') + (c.warnings || 0),
  };

  // A queued request is not yet a running backup. An older failed run must not hide a retry.
  const last = d.operations.find((r: Obj) => r.kind === 'backup');
  const backup: Node = {
    id: 'd1', name: 'D1', target: 'backup', tone: 'quiet', label: t('待备份', 'Waiting'),
    allowIdle: live && !!(d.database || b || d.pending === 'backup'),
    detail: t('等待首次备份', 'Waiting for first backup'),
  };
  if (d.staging) {
    backup.tone = live ? 'busy' : 'warn';
    backup.label = live ? t('备份中', 'Backing up') : t('待确认', 'Unconfirmed');
    backup.detail = t('已校验分块 ', 'Verified blocks ') + d.staging.checked + ' / ' + d.staging.total;
  } else if (d.pending === 'backup') {
    backup.label = t('排队中', 'Queued');
    backup.detail = t('等待 Worker 领取备份任务。', 'Waiting for the Worker to start the backup.');
  } else if (last?.ok === false) {
    backup.tone = 'bad';
    backup.label = t('备份失败', 'Failed');
    backup.detail = t('最近一次备份失败，请查看备份中心。', 'Latest backup failed. See Backups for details.');
  } else if (b) {
    backup.tone = b.consistent ? 'ok' : 'quiet';
    backup.label = b.consistent ? t('已校验', 'Verified') : t('待同步', 'Out of sync');
    const rows = ['search_days', 'search_runs', 'search_windows'].reduce((n, k) => n + (b.counts?.[k] || 0), 0);
    backup.detail = rows.toLocaleString('en-US') + t(' 条归档记录', ' archived rows');
  }

  // Daily reports are separate from fault/capacity notices. Configuration alone is not a delivery.
  const notice = d.capacity?.notice;
  const alert = (notice?.at || 0) > (d.alert?.at || 0) ? notice : d.alert;
  const mail: Node = {
    id: 'gmail', name: 'Gmail', tone: 'quiet', allowIdle: live && !!d.gmail,
    label: d.gmail ? t('已配置', 'Configured') : t('未配置', 'Not set'),
    detail: d.gmail ? t('发件人已配置，任务失败或容量预警时通知管理员。',
      'Sender configured for task failures and capacity alerts.') : t('尚未配置 Gmail', 'Gmail not configured'),
  };
  if (d.gmail && d.sendingAt && d.sendingAt > (alert?.at || 0)) {
    const fresh = Date.now() - d.sendingAt < 120000;
    mail.tone = fresh ? 'busy' : 'warn';
    mail.label = fresh ? t('发送中', 'Sending') : t('待确认', 'Unconfirmed');
    mail.detail = fresh ? t('正在向管理员发送告警。', 'Sending an administrator alert.')
      : t('尚未收到告警发送结果。', 'Alert delivery has not been confirmed.');
  } else if (d.gmail && alert?.status) {
    const stamp = alert.at ? new Date(alert.at + 28800000).toISOString().slice(0, 16).replace('T', ' ') : '';
    const today = stamp && stamp.slice(0, 10) === c.day;
    const result: Record<string, [Tone, string]> = {
      failed: ['bad', t('发送失败', 'Failed')],
      unavailable: ['warn', t('不可用', 'Unavailable')],
      pending: ['warn', t('待确认', 'Unconfirmed')],
      sent: ['ok', t('已发送', 'Sent')],
    };
    const status = result[alert.status];
    if (status) {
      if (today) [mail.tone, mail.label] = status;
      mail.detail = t('最近告警 ', 'Last alert ') + stamp + ' · ' + status[1];
      if (alert === notice) mail.target = 'db';
    }
  }
  return { inputs, worker, studio, outputs: [backup, mail] };
}

function SymbolMark({ id }: { id: string }) {
  if (id === 'd1') return <Database size={18} strokeWidth={1.7} color="#e67722" />;
  if (id === 'ga4') return (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <rect x="18" y="1" width="8" height="26" rx="4" fill="#f9ab00" />
      <path d="M9 14a3.7 3.7 0 0 1 7.4 0v9a3.7 3.7 0 0 1-7.4 0Z" fill="#e37400" />
      <circle cx="4" cy="23" r="3.6" fill="#e37400" />
    </svg>
  );
  if (id === 'workers') return (
    <svg viewBox="0 0 48 32" width="24" height="18">
      <path fill="#f48120" d="M2 26a7 7 0 0 1 5-7 5 5 0 0 1 7-6 12 12 0 0 1 23 1l-2 5-16 1 15 1-2 5Z" />
      <path fill="#faae40" d="M34 26l2-5-5-1 6-1 2-5a10 10 0 0 1 8 12Z" />
    </svg>
  );
  return <img src={marks[id]} alt="" width={id === 'studio' ? 24 : 18} height={id === 'studio' ? 24 : 18} />;
}

// Ambient motion never changes the state, label or telemetry of a route.
function Pulse({ path, idle = false }: { path: string; idle?: boolean }) {
  return (
    <g className={idle ? 'cvIdle' : 'cvPulse'}>
      <path d={path} pathLength="100" className="cvGlow" />
      <path d={path} pathLength="100" className="cvTrail" />
      <path d={path} pathLength="100" className="cvTip" />
    </g>
  );
}

// The SVG and its neighboring stacks share a height. Transpose both on narrow panels.
function Beams({ nodes, focus, fanOut = false }: { nodes: Node[]; focus: string; fanOut?: boolean }) {
  return (
    <div className="cvTracks" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <g className="cvAxes">
          {nodes.map(({ id, tone, allowIdle }, i) => {
            const highlight = id === focus || (focus === 'workers' && !fanOut);
            const y = (i + 0.5) * 100 / nodes.length;
            const a = fanOut ? 50 : y, b = fanOut ? y : 50;
            const path = 'M0 ' + a + ' C46 ' + a + ' 54 ' + b + ' 100 ' + b;
            return (
              <g key={id} className={'cvBeam cv-' + tone} data-route={id} data-focus={highlight || undefined}>
                <path d={path} className="cvTrack" />
                {allowIdle && (tone === 'quiet' || tone === 'ok') && (
                  <Pulse path={path} idle key={'idle-' + tone} />
                )}
                {tone !== 'quiet' && <Pulse path={path} key={tone} />}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export function Overview({ d, select, t, live }: {
  d: Obj;
  select: (s: string) => void;
  t: T;
  live: boolean;
}) {
  const [id, pick] = useState('');
  const { inputs, worker, studio, outputs } = flowModel(d, live, t);
  const current = [...inputs, worker, studio, ...outputs].find(n => n.id === id) || worker;
  const button = (n: Node) => (
    <button key={n.id} type="button" data-step={n.id} className={'cvNode cv-' + n.tone}
      aria-pressed={current.id === n.id} onClick={() => pick(n.id)}>
      <span className="cvMark" aria-hidden="true"><SymbolMark id={n.id} /></span>
      <b>{n.name}</b>
      <span className="cvSignal"><i aria-hidden="true" />{n.label}</span>
    </button>
  );
  return (
    <section className="panel cvBox cvPipeline">
      <h3>{t('采集与通知流程', 'Collection and notifications')}</h3>
      <div className="cvFlow">
        <div className="cvStack">{inputs.map(button)}</div>
        <Beams focus={id} nodes={inputs} />
        {button(worker)}
        <Beams focus={id} nodes={[studio]} />
        {button(studio)}
        <Beams focus={id} nodes={outputs} fanOut />
        <div className="cvStack cvEnds">{outputs.map(button)}</div>
      </div>
      <div className="cvFoot">
        <span aria-live="polite"><b>{current.name}</b>{current.detail}</span>
        <button type="button" className="cvLink" onClick={() => select(current.target || 'jobs')}>
          {t('查看详情', 'Details')} →
        </button>
      </div>
    </section>
  );
}
