'use client';
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Link2, Printer, FileDown, LockKeyhole, Trash2 } from 'lucide-react';
import {
  linkScope,
  useWork,
  useAsync,
  download,
  domain,
  day,
  errorText,
  Failure,
  href,
  type Obj,
  type View,
} from './data';
import { Btn, IconBtn, Busy, Modal, Copy, Problem, Seg, Wait } from './ui';
import { useAccess } from './team';
import { useText } from './i18n';
import { useDaily } from './dashboard';
import { reportPart } from './paper-data';
import { paperKeys as sections, partCache } from './paper-model';
import { CardReport } from './paper-view';
import { paperCSS } from './paper-style';
import { randomSecret, lock } from '@/lib/seo/seal';
export { CardReport };
export const encLabel = 'private-site-report-v1';
const sectionKeys = Object.keys(sections);
const defaultSections = ['totals', 'series', 'query', 'page', 'notes'];
function Preview({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, zoom] = useState(0.6);
  useEffect(() => {
    const e = box.current;
    if (!e) return;
    const measure = () => {
      if (e.clientWidth) zoom(Math.min(0.6, (e.clientWidth - 12) / 1040));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(e);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <div className="snap-window" ref={box}>
      <div className="pr-zoom" style={{ zoom: scale }}>
        {children}
      </div>
    </div>
  );
}
function asFile() {
  const root = document.querySelector('.paper-report')?.cloneNode(true) as HTMLElement;
  if (!root) return;
  root
    .querySelectorAll('button,script,iframe,object,embed,form,foreignObject,link,style')
    .forEach((e) => e.remove());
  for (const n of root.querySelectorAll('*'))
    for (const a of [...n.attributes])
      if (a.name.toLowerCase().startsWith('on') || /href|src|action/i.test(a.name)) n.removeAttribute(a.name);
  const css =
    'body{margin:0;background:#f6f8fc;color:#1f1f1f;font-family:system-ui,sans-serif}*{box-sizing:border-box}' +
    paperCSS;
  download(
    'GSC-' + day(0) + '.html',
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';base-uri \'none\'"><title>GSC</title><style>' +
      css +
      '</style><body>' +
      root.outerHTML +
      '</body></html>',
    'text/html;charset=utf-8',
  );
}
export function ReportActions({ disabled = false }: { disabled?: boolean }) {
  const tx = useText();
  return (
    <div className="row wrap print-hide">
      <Btn disabled={disabled} icon={<Printer />} onClick={() => window.print()}>
        {tx('保存为 PDF')}
      </Btn>
      <Btn disabled={disabled} icon={<FileDown />} onClick={asFile}>
        {tx('下载 HTML')}
      </Btn>
    </div>
  );
}
export function ShareDialog({ close }: { close: () => void }) {
  const w = useWork(),
    tx = useText(),
    access = useAccess();
  const [mode, select] = useState('live'),
    [remark, note] = useState(''),
    [n, pick] = useState('7'),
    [url, set] = useState(''),
    [err, fail] = useState(''),
    [busy, wait] = useState(false);
  const [included, change] = useState<string[]>(defaultSections),
    [message, edit] = useState('');
  const snap = mode === 'snapshot';
  const view: View = {
    site: w.site,
    days: w.days,
    tab: w.tab === 'indexing' ? '' : w.tab,
    type: w.type,
    start: w.start,
    end: w.end,
    filters: w.filters,
    compare: w.compare,
    prevStart: w.prevStart,
    prevEnd: w.prevEnd,
  };
  const daily = useDaily(view);
  const lookup = useMemo(
    () => partCache(),
    [w.revision, JSON.stringify(w.profile), JSON.stringify(view), daily.data?.start, daily.data?.end],
  );
  const more = useAsync(
    'snap-' + JSON.stringify([view, w.profile, included, daily.data?.start, daily.data?.end]),
    async () => {
      const pairs = await Promise.all(
        included
          .filter((k) => !['totals', 'series'].includes(k))
          .map(async (k) => {
            try {
              return [
                k,
                await lookup('part:' + k, () =>
                  reportPart(
                    view,
                    w.profile,
                    k,
                    daily.data.start,
                    daily.data.end,
                    lookup,
                    daily.data.totals.clicks,
                  ),
                ),
              ];
            } catch (e) {
              const message = tx(sections[k]) + ' · ' + errorText(e);
              if (e instanceof Failure) throw new Failure(e.status, message, e.wait);
              throw Error(message);
            }
          }),
      );
      return Object.fromEntries(pairs);
    },
    snap && !!daily.data,
    true,
  );
  const r = daily.data;
  const preview =
    r && snap
      ? {
          schema: 2,
          site: w.site,
          start: r.start,
          end: r.end,
          days: w.days,
          type: w.type,
          filters: w.filters.map((f) => f.dimension + ' ' + f.operator + ' ' + f.expression).join(' · '),
          prev: r.hasCompare ? r.rows[0]?.prev_date + ' – ' + r.rows.at(-1)?.prev_date : null,
          created: day(0),
          message,
          totals: included.includes('totals') ? r.totals : null,
          series: included.includes('series') ? r.rows : null,
          parts: more.data || lookup.preview(included),
        }
      : null;
  const report = more.data && included.length ? preview : null;
  function reset() {
    set('');
    access.fail('');
    fail('');
  }
  function toggle(k: string) {
    if (busy) return;
    change((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
    reset();
  }
  const group = (list: string[]) => (
    <div className="snap-checks">
      {list.map((k) => (
        <label key={k}>
          <input type="checkbox" checked={included.includes(k)} onChange={() => toggle(k)} />
          {tx(sections[k])}
        </label>
      ))}
    </div>
  );
  async function save() {
    if (busy || access.busy || (snap && !report)) return;
    wait(true);
    fail('');
    try {
      const key = snap ? randomSecret() : '';
      const sealed = snap ? await lock(report, key, encLabel) : undefined;
      const result = await access.save({
        action: 'link.create',
        kind: mode,
        site: w.site,
        path: href(view),
        remark,
        days: +n,
        sealed,
      });
      if (result)
        set(location.origin + '/app?report=' + result.created + linkScope() + (key ? '#k=' + key : ''));
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  const disabled = busy || !access.records || access.busy || (snap && (!report || !included.length));
  const box = (
    <div className="stack tight">
      {url ? (
        <>
          <div className="row">
            <input className="textctl grow" readOnly value={url} onFocus={(e) => e.target.select()} />
            <Copy value={url} label={tx('复制链接')} />
          </div>
          {snap && <small>{tx('请现在复制链接。解密密钥只保存在链接中，关闭后无法再次复制。')}</small>}
          <Btn onClick={reset}>{tx('再生成一条')}</Btn>
        </>
      ) : (
        <>
          <input
            className="textctl"
            placeholder={tx('备注（可选）')}
            maxLength={100}
            value={remark}
            onChange={(e) => note(e.target.value)}
          />
          <div className="toolsbar">
            <Seg
              options={[
                ['1', '1 天'],
                ['7', '7 天'],
                ['30', '30 天'],
              ]}
              value={n}
              onChange={pick}
            />
            <Btn icon={<Link2 />} primary disabled={disabled} onClick={save}>
              {tx(busy ? '生成中…' : '生成链接')}
            </Btn>
          </div>
        </>
      )}
      {(err || access.err || access.state.error) && (
        <Problem message={err || access.err || access.state.error} />
      )}
      <p className="fine">
        {tx(
          snap
            ? '快照先在浏览器加密再上传。打开链接需要本实例的查看者账号，链接过期后无法读取。'
            : '对方打开就是只读的分析页面，只能看这个站，可以切换页面、日期和筛选（不含笔记、索引情况和导出数据）。对方需要有这个私有站点的访问权限。登录后可在到期前打开。所有站点最多同时保留 10 条互动链接。',
        )}
      </p>
    </div>
  );
  return (
    <Modal
      title={tx('分享报告')}
      close={close}
      klass={'compact share-dialog ' + (snap ? 'snap-modal' : '')}
      width={snap ? 1024 : 512}
    >
      <div className="stack">
        <div>
          <Seg
            value={mode}
            onChange={(v) => {
              if (!busy) {
                reset();
                select(v);
              }
            }}
            options={[
              ['live', '互动链接'],
              ['snapshot', '报告'],
            ]}
          />
        </div>
        {!snap ? (
          box
        ) : (
          <div className="snap-layout">
            <div className="stack snap-options">
              <p className="fine">
                {tx(
                  '报告按仪表盘当前的周期、搜索类型和筛选生成。勾选「其他页面」里的板块时，才读取那一页的数据。',
                )}
              </p>
              <div>
                <small>{tx('包含内容')}</small>
                {group(sectionKeys.slice(0, 7))}
              </div>
              <div>
                <small>{tx('其他页面')}</small>
                {group(sectionKeys.slice(7))}
              </div>
              <label className="field">
                <small>{tx('说明（可选，显示在报告顶部）')}</small>
                <textarea
                  rows={4}
                  className="textctl"
                  placeholder={tx('写给看报告的人')}
                  maxLength={1500}
                  value={message}
                  onChange={(e) => {
                    edit(e.target.value);
                    reset();
                  }}
                />
              </label>
              <div className="stack tight">
                <small>{tx('快照链接（固定内容）')}</small>
                {box}
              </div>
              <div className="stack tight">
                <small>{tx('或者保存为文件')}</small>
                <ReportActions disabled={!report || !included.length} />
                {!report && (
                  <div className="pr-load-mobile">
                    {daily.error || more.error ? (
                      <Problem
                        message={daily.error || more.error}
                        retry={daily.error ? daily.retry : more.retry}
                      />
                    ) : (
                      <Busy />
                    )}
                  </div>
                )}
                <p className="fine">{tx('文件发出去后无法收回。报告是此刻的数据，不会自动更新。')}</p>
              </div>
            </div>
            <Preview>
              {daily.error ? (
                <Problem message={daily.error} retry={daily.retry} />
              ) : !preview ? (
                <Busy />
              ) : !included.length ? (
                <p className="busy">{tx('请选择报告内容')}</p>
              ) : (
                <>
                  {more.error ? <Problem message={more.error} retry={more.retry} /> : !report && <Busy />}
                  <CardReport report={preview} remove={toggle} />
                </>
              )}
            </Preview>
          </div>
        )}
      </div>
    </Modal>
  );
}
export function ManageLinks() {
  const tx = useText(),
    a = useAccess(),
    [pending, ask] = useState('');
  return (
    <div className="stack">
      <div className="between shared-title">
        <div className="stack tight">
          <h2>{tx('已分享的链接')}</h2>
          <p className="fine">
            {tx(
              '你生成的、还没到期的分享链接，包括所有站点。互动链接可以再次复制；快照链接的解密钥匙只在网址里，服务器没有保存，不能再次复制。',
            )}
          </p>
        </div>
        {a.records && !a.records.links.length && <span>{tx('还没有有效的分享链接。')}</span>}
      </div>
      {(!a.records || a.records.links.length > 0) && (
        <Wait state={a.state}>
          {!a.records?.links.length
            ? null
            : a.records.links.map((r: Obj) => (
                <div key={r.id} className="panel p16 row wrap">
                  <div className="grow stack tight">
                    <b className="break">{r.remark || domain(r.site)}</b>
                    <small>
                      {tx(r.kind === 'snapshot' ? '快照链接' : '互动链接')} · {domain(r.site)} ·{' '}
                      {new Date(r.until).toLocaleDateString('zh-CN')} {tx('到期')}
                    </small>
                  </div>
                  {r.kind === 'live' ? (
                    <Copy
                      label={tx('复制链接')}
                      value={location.origin + '/app?report=' + r.id + linkScope()}
                    />
                  ) : (
                    <LockKeyhole size={16} />
                  )}
                  <Btn sm onClick={() => ask(r.id)}>
                    {tx('撤销')}
                  </Btn>
                </div>
              ))}
        </Wait>
      )}
      {pending && (
        <Modal
          title={tx('撤销此链接？')}
          close={() => ask('')}
          width={420}
          footer={
            <>
              <Btn onClick={() => ask('')}>{tx('取消')}</Btn>
              <Btn
                disabled={a.busy}
                className="danger"
                onClick={async () => {
                  if (await a.save({ action: 'link.revoke', id: pending })) ask('');
                }}
              >
                {tx('撤销')}
              </Btn>
            </>
          }
        >
          <p>{tx('撤销后，此链接立即失效。原始报告不受影响。')}</p>
          {a.err && <Problem message={a.err} />}
        </Modal>
      )}
    </div>
  );
}
