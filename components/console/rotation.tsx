'use client';
import React, { useEffect, useState } from 'react';
import { FileSearch, RefreshCw, Check, Globe, Upload, ChevronDown, LoaderCircle } from 'lucide-react';
import { request, useAsync, useWork, domain, num, errorText, day, path, type Obj } from './data';
import { Btn, IconBtn, Problem, Wait, Select, Modal, Seg, Notice } from './ui';
import { useText } from './i18n';

export const changeCoverage = 'seo:coverage';
export const publishCoverage = (site: string, rows = false) =>
  window.dispatchEvent(new CustomEvent(changeCoverage, { detail: { site, rows } }));
export function OnSiteTasks({ site }: { site: string }) {
  const w = useWork();
  useEffect(() => {
    if (!site) return;
    let done = false,
      active = false,
      lastMail = 0,
      lastIndex = '',
      job: ReturnType<typeof setTimeout>;
    const cycle = async () => {
      if (done || active || document.visibilityState !== 'visible') return;
      clearTimeout(job);
      active = true;
      let ms = 60000;
      if (Date.now() - lastMail >= 55000) {
        lastMail = Date.now();
        request('mail', { action: 'tick', site })
          .then((r) => {
            if (!done && !r.idle) window.dispatchEvent(new Event('seo:mail'));
          })
          .catch((e) => {
            if (!done && e.status !== 409) w.notify(errorText(e));
          });
      }
      try {
        const r = await request('coverage', { action: 'tick', site });
        if (done) return;
        if (r.rows?.length || (lastIndex && r.last && r.last !== lastIndex)) publishCoverage(site, true);
        lastIndex = r.last || '-';
        if (r.enabled && !r.error && r.used < r.limit)
          ms = Math.max(15000, Math.min(60000, (r.delay || 0) - Date.now() + 200));
      } catch (e: any) {
        if (!done && e.status !== 409) {
          w.notify(errorText(e));
          publishCoverage(site);
        }
      } finally {
        active = false;
        if (!done) job = setTimeout(cycle, ms);
      }
    };
    const again = (e: Event) => {
      if ((e as CustomEvent).detail?.site === site) void cycle();
    };
    window.addEventListener('seo:rotation', again);
    document.addEventListener('visibilitychange', cycle);
    // Let the first report requests leave before background checks.
    job = setTimeout(cycle, 1800);
    return () => {
      done = true;
      clearTimeout(job);
      document.removeEventListener('visibilitychange', cycle);
      window.removeEventListener('seo:rotation', again);
    };
  }, [site]);
  return null;
}
export function usePlan(site: string) {
  const [rev, refresh] = useState(0);
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail?.site === site) refresh((n) => n + 1);
    };
    window.addEventListener(changeCoverage, on);
    return () => window.removeEventListener(changeCoverage, on);
  }, [site]);
  return useAsync('rotation-' + site + rev, () => request('coverage', { action: 'status', site }));
}
export function Sitemap({ base, source, configure }: { base: Obj; source: string; configure: () => void }) {
  const tx = useText(),
    [open, show] = useState(false);
  useEffect(() => {
    function close(e: Event) {
      if (!(e.target as Element)?.closest?.('.map-info')) show(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') show(false);
    }
    if (open) {
      document.addEventListener('pointerdown', close);
      document.addEventListener('keydown', key);
    }
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <span className="relative map-info">
      <Btn sm title={source} aria-expanded={open} onClick={() => show(!open)}>
        <i className="map-dot" />
        <code>{path(source)}</code>
        {!!base.ignored && (
          <span className="muted">
            · {tx('历史导入忽略 ')}
            {base.ignored}
            {tx(' 个次要地图')}
          </span>
        )}
      </Btn>
      {open && (
        <div role="dialog" className="menu p16 stack map-popup">
          <div className="stack tight">
            <b>{tx('当前地图与导入范围')}</b>
            <small>
              {tx('下方列出当前地图和历史导入时排除的地图。覆盖率只统计已导入、同步或单独检查过的网址。')}
            </small>
          </div>
          {[path(source), ...(base.ignoredPaths || [])].map((s: string, i: number) => (
            <div key={i} className="row between">
              <code className="clip" title={s}>
                {s}
              </code>
              <small className={i ? '' : 'good'}>{tx(i ? '忽略' : '主源')}</small>
            </div>
          ))}
          <Btn
            sm
            onClick={() => {
              show(false);
              configure();
            }}
          >
            {tx('管理站点地图')}
          </Btn>
        </div>
      )}
    </span>
  );
}
export function Rotation({
  site,
  base,
  plan,
  close,
  fill,
  importCSV,
}: {
  site: string;
  base: Obj;
  plan: Obj;
  close: () => void;
  fill: (s: string) => void;
  importCSV: () => void;
}) {
  const tx = useText(),
    w = useWork();
  const [on, enable] = useState(!!plan.enabled),
    [limit, adjust] = useState(String(plan.limit || 10)),
    [mode, set] = useState(plan.mode || 'priority');
  const [source, edit] = useState(plan.source || '/sitemap.xml'),
    [error, fail] = useState(''),
    [success, say] = useState(''),
    [busy, wait] = useState(''),
    [consent, agree] = useState(false);
  const next = useAsync('preview-' + site + '-' + plan.updated + '-' + success, () =>
    request('coverage', { action: 'next', site }),
  );
  const confirm = on && (!plan.enabled || +limit > plan.limit);
  const disabled =
    !!busy || !next.data || !Number.isInteger(+limit) || +limit < 1 || +limit > 1800 || (confirm && !consent);
  async function save(action: string, method = '') {
    if (busy || !next.data) return;
    wait(method || action);
    fail('');
    say('');
    try {
      const res = await request('coverage', {
        action,
        method,
        site,
        source: source.trim(),
        enabled: on,
        limit: +limit,
        mode,
        consent,
        updated: next.data.updated,
        confirmed: true,
      });
      publishCoverage(site);
      if (action === 'save') {
        close();
        w.notify('已保存');
        window.dispatchEvent(new CustomEvent('seo:rotation', { detail: { site } }));
      } else {
        say(
          tx('发现 ') +
            num(res.found) +
            tx(' 个 URL') +
            (res.skipped ? ' · ' + tx('未读取子地图') + ' ' + res.skipped : '') +
            (res.truncated ? ' · ' + tx('未纳入') + ' ' + num(res.truncated) : ''),
        );
      }
    } catch (e: any) {
      fail(errorText(e));
      if (e.status === 409) next.retry();
    } finally {
      wait('');
    }
  }
  return (
    <Modal
      title={tx('每日自动检查')}
      width={556}
      close={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <Btn disabled={!!busy} onClick={close}>
            {tx('取消')}
          </Btn>
          <Btn disabled={disabled} primary onClick={() => save('save')}>
            {tx('保存设置')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <div className="between">
          <b className="sensitive break">{domain(site)}</b>
          <button
            className="row"
            role="switch"
            aria-checked={on}
            onClick={() => {
              enable(!on);
              agree(false);
            }}
          >
            {tx('每日自动')}
            <i className={'switch ' + (on ? 'on' : '')} />
          </button>
        </div>
        <p className="fine">
          {tx(
            '启用后由后台任务分批检查，打开页面也会继续轮转。后台任务需保持运行。每日按北京时间重置，每个 URL 消耗一次共享检查配额。',
          )}
        </p>
        {base.automatic && (
          <Notice>
            {tx(
              '导入时此属性已有每日检查。两处使用同一份 Google 配额，本站无法统计其他客户端之后用掉的次数。',
            )}
          </Notice>
        )}
        <div className="grid2">
          <label className="field">
            {tx('每日上限')}
            <input
              type="number"
              min="1"
              max="1800"
              className="textctl"
              value={limit}
              onChange={(e) => {
                adjust(e.target.value);
                agree(false);
              }}
            />
          </label>
          <label className="field">
            {tx('检查顺序')}
            <Select value={mode} options={{ priority: '优先轮转', oldest: '最早检查优先' }} onChange={set} />
          </label>
        </div>
        <Wait state={next}>
          <div className="panel p12 stack tight">
            <div className="between wrap">
              <span>
                {tx('今日本站轮转')} {num(next.data?.used)} / {num(next.data?.limit)}
              </span>
              <small>
                {tx('共发现 ')}
                {num(next.data?.discovered)} URL · {tx('待检查')} {num(next.data?.backlog)}
              </small>
            </div>
            {next.data?.last && (
              <small>
                {tx('上次轮转')} {new Date(next.data.last).toLocaleString('zh-CN')}
              </small>
            )}
            {next.data?.next?.length > 0 && (
              <details>
                <summary>
                  {tx('下一批')} · {next.data.next.length}
                </summary>
                <div className="stack tight p12">
                  {next.data.next.map((s: string) => (
                    <small className="break" key={s}>
                      {path(s)}
                    </small>
                  ))}
                  <Btn sm onClick={() => fill(next.data.next.join('\n'))}>
                    {tx('手动检查这一批')}
                  </Btn>
                </div>
              </details>
            )}
            {next.data?.error && <Problem message={next.data.error} />}
          </div>
        </Wait>
        <div className="stack tight">
          <label className="field">
            {tx('主站点地图')}
            <input className="textctl" value={source} onChange={(e) => edit(e.target.value)} />
          </label>
          <div className="toolsbar wrap">
            <Btn
              disabled={!!busy || !next.data}
              sm
              icon={busy === 'map' ? <LoaderCircle /> : <RefreshCw />}
              onClick={() => save('discovery', 'map')}
            >
              {tx('同步站点地图')}
            </Btn>
            <Btn disabled={!!busy || !next.data} sm onClick={() => save('discovery', 'gsc')}>
              {tx('从 GSC 发现网址')}
            </Btn>
            <Btn sm disabled={!!busy} onClick={importCSV}>
              {tx('导入 CSV')}
            </Btn>
          </div>
          <p className="fine">
            {tx(
              '同步只将发现的网址加入待检查列表，最多保留 10,000 条。选择优先轮转时，优先检查掉索引、新网址和未索引页面，保留部分名额复查旧记录。',
            )}
          </p>
        </div>
        {confirm && (
          <label className="row">
            <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} />
            {tx('我确认使用每日检查配额。')}
          </label>
        )}
        {success && <div className="good">{success}</div>}
        {error && <Problem message={error} />}
      </div>
    </Modal>
  );
}
