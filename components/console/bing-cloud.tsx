'use client';
import React, { useState, useEffect } from 'react';
import { request, errorText, useWork, type Obj } from './data';
import { useText } from './i18n';
import { Btn } from './ui';
const labels: Record<string, string> = {
  off: '未连接',
  authorizing: '等待授权',
  expired: '授权窗口已过期',
  queued: '正在准备五份日报',
  ready: '云端运行中',
  unavailable: '采集延迟，稍后重试',
  login: '登录已失效',
  format: '报表格式变化',
  mismatch: '核对未通过，保留原数据',
};
export function CloudReport({
  host,
  status: initial,
  reload,
}: {
  host: string;
  status: Obj;
  reload: () => void;
}) {
  const w = useWork(),
    tx = useText(),
    [link, setLink] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [login, selectLogin] = useState<Obj | null>(null),
    status = login || initial;
  const [now, clock] = useState(Date.now());
  const pending = status.state === 'authorizing' && status.expires > now;
  const connect = ['off', 'login', 'expired', 'authorizing'].includes(status.state);
  const fmt = (n: number) => new Date(n).toLocaleString();
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(
      () => {
        clock(Date.now());
        setLink('');
      },
      Math.max(0, status.expires - Date.now()),
    );
    return () => clearTimeout(id);
  }, [pending, status.expires]);
  async function act(op: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await request('bing-sources', {
        kind: 'cloud',
        op,
        confirmed: true,
        site_url: w.site,
        bing_site: host,
      });
      setLink(r.url || '');
      clock(Date.now());
      if (op === 'start') {
        selectLogin(r);
        return;
      }
      selectLogin(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (status.state !== 'queued' || busy) return;
    const id = setTimeout(() => void act('read'), 20000);
    return () => clearTimeout(id);
  }, [status.state, status.checked, busy]);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <b>{tx('云端自动同步')}</b>
        <span className="fine" role="status">
          {tx(labels[status.state === 'authorizing' && !pending ? 'expired' : status.state] || '等待授权')}
        </span>
        {status.imported && (
          <span className="fine">
            {tx('云端写入')} {fmt(status.imported)} · {status.days} {tx('天')}
          </span>
        )}
        {status.next > now && !connect && (
          <span className="fine">
            {tx('下次采集')} {fmt(status.next)}
          </span>
        )}
        <span className="right" />
        {pending && link && (
          <a target="_blank" rel="noreferrer noopener" href={link}>
            {tx('打开云端 Bing 登录')}
          </a>
        )}
        {pending && (
          <Btn sm disabled={busy} onClick={() => act('finish')}>
            {tx('已登录，开始同步')}
          </Btn>
        )}
        {(!pending || !link) && (
          <Btn sm disabled={busy} onClick={() => act(connect ? 'start' : 'run')}>
            {tx(connect ? '连接云端 Bing' : '立即采集')}
          </Btn>
        )}
        {!connect && (
          <Btn sm disabled={busy} onClick={() => act('read')}>
            {tx('刷新')}
          </Btn>
        )}
        {status.state !== 'off' && (
          <Btn
            sm
            disabled={busy}
            onClick={() => {
              if (confirm(tx('停止云端采集并清除云端登录？已核对日报会保留。'))) void act('disconnect');
            }}
          >
            {tx('断开云端')}
          </Btn>
        )}
      </div>
      {connect && (
        <div className="fine">
          {tx(
            pending
              ? '在 5 分钟内登录 Bing 并打开搜索性能，再回来点“已登录，开始同步”。请勿分享登录链接。'
              : '首次连接需本人在独立的 Cloudflare 浏览器登录。仅加密保存 Bing 会话，每天北京时间 09:15 采集，电脑关机也能运行。',
          )}
        </div>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
