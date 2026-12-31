'use client';
import { mailParts } from '../../lib/seo/mail-parts';
import React, { useEffect, useState } from 'react';
import { Mail, Send, SlidersHorizontal, Download, Eye, Server, Check } from 'lucide-react';
import { useRead, usePref, request, errorText, useAsync, domain, num, download, type Obj } from './data';
import { Btn, Modal, Busy, Problem, Wait, Seg, Notice, Copy } from './ui';
import { mergeGroups, isContent } from './filter-model';
import { useText } from './i18n';
export function MailSettings({ site }: { site: string }) {
  const [ver, reload] = useState(0);
  const state = useAsync('mail-' + site + ver, () => request('mail', { action: 'status', site }), !!site);
  useEffect(() => {
    const changed = () => reload((v) => v + 1);
    window.addEventListener('seo:mail', changed);
    return () => window.removeEventListener('seo:mail', changed);
  }, []);
  if (!site) return <p>请选择站点</p>;
  return (
    <Wait state={state}>
      {state.data && <MailForm initial={state.data} site={site} retry={state.retry} />}
    </Wait>
  );
}
const labels: Obj = { weekly: '每周报告', alert: '突发增长 / 下降提醒' };
const fields: Obj = {
  clicks: '点击变化（±%）',
  impressions: '展示变化（±%）',
  position: '排名变化（±位）',
  minClicks: '最小点击基数',
  minViews: '最小展示基数',
};
const watch: Obj = { keywords: '已跟踪关键词', pages: '页面分组', topics: '主题分组' };
function MailForm({ initial, site, retry }: { initial: Obj; site: string; retry: () => void }) {
  const tx = useText();
  const [d, set] = useState(initial),
    [draft, edit] = useState<Obj>(initial),
    [modal, open] = useState(''),
    [selected, pick] = useState('weekly'),
    [err, fail] = useState(''),
    [busy, wait] = useState(false);
  const [from, sender] = useState(initial.from || ''),
    [provider, choose] = useState(initial.provider || 'gmail'),
    [token, enter] = useState(''),
    [ack, agree] = useState(false),
    [preview, show] = useState<Obj | null>(null),
    [note, tell] = useState('');
  const kw = useRead('get_portfolio_rank_tracking', { site_urls: [site], days: 28, limit: 1 }),
    topics = useRead('get_topic_clusters', { site_url: site, days: 28, include_queries: false });
  const pg = useRead('get_segment_trends', { site_url: site, days: 28, include_daily: false }),
    groups = usePref<Obj[]>('groups:' + site, []);
  const counts: Obj = {
    keywords: kw.data?.totals?.tracked_keywords,
    topics: topics.data?.cluster_count,
    pages: mergeGroups(pg.data?.groups || [], groups.value).filter(isContent).length,
  };
  const ready = d.configured && d.senderVersion === d.senderVersionActive;
  const update = (o: Obj) => {
    edit({ ...draft, ...o });
    agree(false);
  };
  const make = (s: string) => {
    open(s);
    fail('');
    tell('');
    agree(false);
    show(null);
  };
  const close = () => {
    if (busy) return;
    enter('');
    make('');
    edit(d);
  };
  async function send(action: string, params: Obj = {}) {
    if (busy) return;
    wait(true);
    fail('');
    tell('');
    try {
      const r = await request('mail', {
        action,
        site,
        kind: selected,
        updated: d.updated,
        senderVersion: d.senderVersion,
        confirmed: true,
        ...params,
      });
      if (action === 'preview') {
        show(r);
        open('preview');
      } else if (action === 'send') {
        make('');
        tell(tx('邮件服务已接受测试邮件，请检查收件箱。'));
      } else {
        set(r);
        edit(r);
        sender(r.from);
        choose(r.provider);
        enter('');
        make('');
        tell(tx('已保存'));
      }
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  function toggle(k: string) {
    if (!d.configured) {
      make('server');
      return;
    }
    const next = { ...draft, [k]: !(d[k] && ready) };
    edit(next);
    make('settings');
  }
  function runPreview() {
    if (d.email !== draft.email) {
      make('settings');
      return;
    }
    send('preview');
  }
  function asMessage() {
    if (!preview) return;
    const utf8 = (text: string) =>
      btoa(Array.from(new TextEncoder().encode(text), (u) => String.fromCharCode(u)).join(''));
    download(
      'SEO-' + selected + '.eml',
      [
        'To: ' + preview.to,
        'Subject: =?UTF-8?B?' + utf8(preview.subject) + '?=',
        'X-Unsent: 1',
        'MIME-Version: 1.0',
        mailParts(preview.text, preview.html),
      ].join('\r\n'),
      'message/rfc822',
    );
  }
  const email = (
    <label className="field">
      <h3>{tx('收件邮箱')}</h3>
      <input
        type="email"
        placeholder="you@example.com"
        autoFocus={modal === 'settings'}
        autoComplete="off"
        className="textctl sensitive"
        maxLength={254}
        value={draft.email}
        onChange={(e) => update({ email: e.target.value })}
      />
    </label>
  );
  const authorize = draft.alert || draft.weekly;
  const caution = (
    <p className="fine">
      {tx('后台任务运行时检查已启用的提醒。打开站点也会补查，同一站点每天每类最多发送一次。')}
    </p>
  );
  const error = err && <Problem message={err} retry={err.includes('加载') ? retry : undefined} />;
  return (
    <div className="stack mail-stage">
      <div className="stack tight">
        <div className="between">
          <h2 className="row">
            <Mail size={16} />
            {tx('邮件提醒')}
          </h2>
          <small className="sensitive">{domain(site)}</small>
        </div>
        <p className="fine">
          {tx('针对当前站点已跟踪的关键词和内容组，在出现突然增长或下降时发送邮件提醒，并支持每周报告。')}
        </p>
      </div>
      <p className="fine mail-counts">
        {tx('已跟踪 ')}
        {num(counts.keywords)} {tx('个关键词')} · {num(counts.pages)} {tx('个页面分组')} ·{' '}
        {num(counts.topics)} {tx('个主题分组')}
      </p>
      <div className="mail-address">{email}</div>
      {['alert', 'weekly'].map((k) => (
        <button
          key={k}
          className="panel between wrap p12 text-left notify-row"
          role="switch"
          aria-checked={!!d[k] && ready}
          disabled={busy}
          onClick={() => toggle(k)}
        >
          <div className="stack tight grow">
            <h3>{tx(labels[k])}</h3>
            <p className="fine">
              {tx(
                k === 'alert'
                  ? '每天 08:30（北京时间）实时对比近 7 天与前 7 天，仅在超过阈值时发送。'
                  : '每周一 09:00（北京时间）发送，汇总全站总览、已跟踪关键词变动与各内容组表现。',
              )}
            </p>
          </div>
          <i className={'switch ' + (d[k] && ready ? 'on' : '')} />
        </button>
      ))}
      <div className="stack tight mail-rules">
        <small>
          {tx('当前规则')}
          {tx('：')}
          {tx('点击')} ±{d.clicks}% · {tx('展示')} ±{d.impressions}% · {tx('排名')} ±{d.position} {tx('位')}（
          {tx('最小基数')} {d.minClicks} {tx('点击')} / {d.minViews} {tx('展示')}）
        </small>
        {d.error && (
          <p className="bad fine">
            {tx('上次发送失败')} · {d.error}
          </p>
        )}
        <div className="between wrap">
          <small>
            {!d.configured
              ? tx('暂未配置发件服务，可在本站预览和下载报告。')
              : !ready
                ? tx('发件服务已更改。请重新确认提醒设置。')
                : d.last
                  ? d.last.date + ' · ' + tx(d.last.skipped ? '未触发提醒' : '邮件服务已受理')
                  : d.from}
          </small>
          <button className="blue fine" onClick={() => make('server')}>
            {tx('发件服务')}
            {d.configured ? (d.provider === 'gmail' ? ' · Gmail API' : ' · Resend') : ''}
          </button>
        </div>
        {d.configured && authorize && caution}
      </div>
      <div className="row wrap mail-actions">
        <Btn sm primary icon={<SlidersHorizontal />} onClick={() => make('settings')}>
          {tx('设置')}
        </Btn>
        <div className="right row wrap">
          <Seg
            small
            options={[
              ['weekly', '周报'],
              ['alert', '突发'],
            ]}
            value={selected}
            onChange={(v) => {
              if (!busy) pick(v);
            }}
          />
          <Btn sm title={tx('先预览，再确认发送')} disabled={busy} icon={<Send />} onClick={runPreview}>
            {tx(busy ? '生成中…' : '发送测试邮件')}
          </Btn>
        </div>
      </div>
      {!modal && error}
      {note && (
        <small className="good" role="status">
          {note}
        </small>
      )}
      {modal === 'settings' && (
        <Modal
          title={tx('邮件提醒设置')}
          klass="compact mail-modal mail-preferences"
          close={close}
          footer={
            <>
              <Btn sm onClick={close} disabled={busy}>
                {tx('取消')}
              </Btn>
              <Btn
                sm
                primary
                disabled={
                  busy ||
                  !draft.email ||
                  !Object.values(draft.watch).some(Boolean) ||
                  (authorize && (!ack || !d.configured))
                }
                onClick={() => send('save', { config: draft, consent: ack })}
              >
                {tx('保存设置')}
              </Btn>
            </>
          }
        >
          <div className="stack">
            <p className="fine">{tx('自定义监测范围与突发变动的触发阈值，保存后立即生效。')}</p>
            {email}
            <label>
              <input
                type="checkbox"
                checked={!!draft.ga4}
                onChange={(e) => update({ ga4: e.target.checked })}
              />{' '}
              包含 GA4 会话和联系事件（沿用点击变化阈值及最低基数）
            </label>
            <div className="stack tight">
              <h3>{tx('监测范围')}</h3>
              <div className="row wrap">
                {Object.keys(watch).map((k) => (
                  <button
                    key={k}
                    aria-pressed={draft.watch[k]}
                    className="watch-option"
                    onClick={() => update({ watch: { ...draft.watch, [k]: !draft.watch[k] } })}
                  >
                    {tx(watch[k])}（{num(counts[k])}）
                  </button>
                ))}
              </div>
            </div>
            <div className="stack tight">
              <h3>{tx('触发阈值')}</h3>
              <div className="mail-fields">
                {Object.keys(fields).map((k) => (
                  <label className="field" key={k}>
                    <small>{tx(fields[k])}</small>
                    <input
                      type="number"
                      className="textctl"
                      min={k.startsWith('min') ? 0 : 1}
                      value={draft[k]}
                      onChange={(e) => update({ [k]: e.target.value === '' ? '' : +e.target.value })}
                    />
                  </label>
                ))}
              </div>
            </div>
            {(d.configured || authorize) && (
              <div className="row wrap">
                {Object.keys(labels).map((k) => (
                  <label className="row" key={k}>
                    <input type="checkbox" checked={draft[k]} onChange={() => update({ [k]: !draft[k] })} />
                    {tx(labels[k])}
                  </label>
                ))}
              </div>
            )}
            {authorize && (
              <>
                {caution}
                <label className="row">
                  <input type="checkbox" checked={ack} onChange={(e) => agree(e.target.checked)} />
                  {tx('确认将所选报告通过已配置的发件服务发送至')} {draft.email}
                </label>
              </>
            )}
            {error}
          </div>
        </Modal>
      )}
      {modal === 'server' && (
        <Modal
          title={tx('发件服务')}
          close={close}
          footer={
            <>
              {d.configured && (
                <Btn
                  className="bad"
                  disabled={busy}
                  onClick={() => {
                    if (confirm(tx('断开后所有站点将暂停邮件发送。'))) send('disconnect');
                  }}
                >
                  {tx('断开')}
                </Btn>
              )}
              <Btn disabled={busy} onClick={close}>
                {tx('取消')}
              </Btn>
              <Btn
                primary
                disabled={busy || !token || !from}
                onClick={() => send('configure', { from, token, provider })}
              >
                {tx('保存')}
              </Btn>
            </>
          }
        >
          <div className="stack">
            <label className="field">
              {tx('发件服务')}
              <select
                className="textctl"
                value={provider}
                onChange={(e) => {
                  choose(e.target.value);
                  enter('');
                }}
              >
                <option value="gmail">Gmail API</option>
                <option value="resend">Resend</option>
              </select>
            </label>
            <p className="fine">
              {provider === 'gmail'
                ? tx(
                    '使用 gmail-authorize.mjs 获取仅发信授权，填写同一 Google 账号。账号内各站点共用发件服务，更换后须逐站确认。',
                  )
                : tx(
                    '当前账号的所有站点共用这一项发件配置。请使用 Resend 已验证域名下的邮箱和仅发送邮件权限的密钥。保存后须另行确认各站点的收件人和开关。',
                  )}
            </p>
            <label className="field">
              {tx('发件邮箱')}
              <input
                type="email"
                autoComplete="off"
                className="textctl"
                value={from}
                placeholder="reports@example.com"
                onChange={(e) => sender(e.target.value)}
              />
            </label>
            {provider === 'gmail' ? (
              <label className="field">
                {tx('导入 Gmail 发信授权文件')}
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const input = e.currentTarget,
                      file = input.files?.[0];
                    enter('');
                    if (!file) return;
                    try {
                      if (file.size > 8192) throw Error();
                      const { client_id, client_secret, refresh_token } = JSON.parse(await file.text());
                      if (
                        !client_id ||
                        !client_secret ||
                        !refresh_token ||
                        input.files?.[0] !== file ||
                        !input.isConnected
                      )
                        throw Error();
                      enter(JSON.stringify({ client_id, client_secret, refresh_token }));
                      fail('');
                    } catch {
                      fail(tx('请导入 Gmail 发信授权文件。'));
                    }
                  }}
                />
              </label>
            ) : (
              <label className="field">
                Resend API Key
                <input
                  type="password"
                  autoComplete="new-password"
                  className="textctl"
                  value={token}
                  placeholder="re_…"
                  onChange={(e) => enter(e.target.value)}
                />
              </label>
            )}
            {error}
          </div>
        </Modal>
      )}
      {modal === 'preview' && preview && (
        <Modal
          title={tx('预览测试邮件')}
          close={close}
          width={750}
          footer={
            <>
              <Btn disabled={busy} onClick={close}>
                {tx('关闭')}
              </Btn>
              <Btn icon={<Download />} onClick={asMessage}>
                {tx('下载邮件')}
              </Btn>
              {preview.proof ? (
                <Btn disabled={busy} primary onClick={() => send('send', { proof: preview.proof })}>
                  {tx('确认发送测试邮件')}
                </Btn>
              ) : (
                <Btn primary onClick={() => make('server')}>
                  {tx('配置发件服务')}
                </Btn>
              )}
            </>
          }
        >
          <div className="stack">
            <div className="between wrap">
              <strong className="sensitive break">
                {tx('收件邮箱')} · {preview.to}
              </strong>
              <Copy value={preview.text} />
            </div>
            {preview.html ? (
              <iframe
                title={preview.subject}
                sandbox=""
                srcDoc={preview.html}
                style={{ width: '100%', height: '55vh', border: 0 }}
              />
            ) : (
              <pre className="api-data mail-preview">{preview.text}</pre>
            )}
            {error}
          </div>
        </Modal>
      )}
    </div>
  );
}
