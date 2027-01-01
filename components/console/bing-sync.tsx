'use client';
import {CloudReport} from './bing-cloud';
import React, { useRef, useState } from 'react';
import { CloudDownload, RefreshCw, Upload } from 'lucide-react';
import { type Obj, type State, useWork, request, day, num, errorText, aggregate } from './data';
import { useText } from './i18n';
import { Problem } from './ui';

const names: Record<string, string> = {
  web: 'Web 和聊天',
  images: '图片',
  news: '资讯',
  video: '视频',
  panel: '知识面板',
};
export function BingSync({
  state,
  host,
  choose,
  channel,
}: {
  state: State;
  host: string;
  choose: (v: string) => void;
  channel: string;
}) {
  const w = useWork(),
    tx = useText(),
    snap = state.data?.snapshot;
  const [error, fail] = useState(''),
    [busy, setBusy] = useState(false),
    [success, setSuccess] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const stale = snap && (Date.now() - snap.checked > 36 * 3600000 || snap.end < day(-4));
  const end = w.end || day(-1),
    start = w.start || day(1 - w.days, end);
  async function sync(files: File[]) {
    setBusy(true);
    fail('');
    setSuccess(0);
    try {
      if (files.length !== 5 || files.some((f) => f.size > 118000)) throw Error('请一次同步五种不同来源。');
      const payload = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
      const result = await request('bing-sources', {
        kind: 'sync',
        site_url: w.site,
        bing_site: host,
        files: payload,
      });
      setSuccess(result.checked);
      state.retry();
    } catch (err) {
      fail(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="bing-sync panel" data-bing-host={host}>
      <div className="bs-head">
        <CloudDownload size={16} />
        <b>{tx('五来源同步')}</b>
        <span
          className="fine"
          role="status"
          data-bing-receipt={snap && success === snap.checked ? 'saved' : ''}
        >
          {busy ? (
            tx('正在核对日报')
          ) : state.loading ? (
            tx('读取中…')
          ) : snap ? (
            <>
              {success === snap.checked && tx('同步成功') + ' · '}
              {tx('数据截至')} {snap.end} · {tx('已核对')} {snap.count} {tx('天')}
            </>
          ) : (
            tx('等待首次同步')
          )}
        </span>
        <span className="right" />
        <button
          type="button"
          className="bare"
          aria-label={tx('刷新同步状态')}
          onClick={state.retry}
          disabled={busy || state.loading}
        >
          <RefreshCw size={14} />
        </button>
        <button
          type="button"
          className="bare"
          data-bing-sync="batch"
          onClick={() => input.current?.click()}
          disabled={busy || state.loading}
        >
          <Upload size={14} />
          {tx('批量同步')}
        </button>
        <input
          ref={input}
          type="file"
          aria-label={tx('同步必应官方报表')}
          hidden
          multiple
          accept=".csv"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length) void sync(files);
          }}
        />
      </div>
      {state.data?.cloud && <CloudReport host={host} status={state.data.cloud} reload={state.retry}/>}
      {(error || state.error) && (
        <Problem message={error || state.error} retry={state.error ? state.retry : undefined} />
      )}
      {snap && (
        <>
          <div className="bs-sources">
            {Object.entries(names).map(([id, title]) => {
              const rows = snap.channels[id].filter((r: Obj) => r.date >= start && r.date <= end);
              const data = aggregate(rows);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={channel === id}
                  onClick={() => choose(channel === id ? 'all' : id)}
                  title={tx('点击') + ' / ' + tx('展示')}
                >
                  <span>{tx(title)}</span>
                  <strong>{rows.length ? num(data.clicks) : '—'}</strong>
                  <small> / {rows.length ? num(data.impressions) : '—'}</small>
                </button>
              );
            })}
          </div>
          <details className="fine" open={!!stale || !!snap.skipped.length}>
            <summary>
              {stale
                ? tx('同步延迟，请检查采集与登录状态')
                : tx('上次同步') +
                  ' ' +
                  new Date(snap.checked).toLocaleString(w.profile.lang === 'en' ? 'en-US' : 'zh-CN', {
                    hour12: false,
                  })}{' '}
              · {tx('点击 / 展示')}
              {snap.skipped.length ? ' · ' + tx('有待核对日期') : ''}
            </summary>
            <div>
              {snap.start} – {snap.end} · {tx('点击')} {num(snap.clicks)} · {tx('展示')}{' '}
              {num(snap.impressions)} · {tx('新增或修订')} {snap.changed} {tx('天')} ·{' '}
              {tx('仅保存与 Bing 合计逐日一致的数据。缺失日期留空。')}
            </div>
            {!!snap.skipped.length && (
              <div>
                {tx('合计不同或尚未发布，保留原记录')} · {snap.skipped.join(' · ')}
              </div>
            )}
          </details>
        </>
      )}
    </div>
  );
}
