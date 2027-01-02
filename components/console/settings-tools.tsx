'use client';
import React, { useState } from 'react';
import { maxApiKeys, maxApiKeyName } from '@/lib/seo/key-policy';
import {
  Link2,
  Copy as Clipboard,
  Check,
  ExternalLink,
  KeyRound,
  Plus,
  Trash2,
  Shield,
  LogIn,
  Mail,
  Download,
  Search,
  CheckCircle,
  ArrowRight,
  Sparkles,
  FileJson,
  Users,
} from 'lucide-react';
import {
  useWork,
  useAsync,
  usePref,
  request,
  download,
  openAccount,
  domain,
  errorText,
  type Obj,
} from './data';
import { Btn, IconBtn, Seg, Select, Copy, Modal, Problem, Wait, Notice, Empty } from './ui';
import { useText } from './i18n';

function useConfig(route: string) {
  const [ver, refresh] = useState(0),
    [cache, update] = useState<Obj | null>(null),
    [busy, wait] = useState(false),
    [err, fail] = useState('');
  const state = useAsync(route + '-' + ver, () => request(route, { action: 'list' }));
  const db = cache && cache.updated >= (state.data?.updated || 0) ? cache : state.data;
  async function send(payload: Obj) {
    if (!db || busy) return;
    wait(true);
    fail('');
    try {
      const res = await request(route, { updated: db.updated, confirmed: true, ...payload });
      const { token, ...next } = res;
      update(next);
      return res;
    } catch (e: any) {
      if (e.status === 409) {
        update(null);
        refresh((x) => x + 1);
      }
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return { state, db, busy, err, fail, send };
}
function Code({ s, link = false }: { s: string; link?: boolean }) {
  const tx = useText(),
    [ok, show] = useState(false);
  return (
    <div className="panel row info-code">
      <code className="grow">{s}</code>
      {link && (
        <a className="iconbtn" href={s} target="_blank" rel="noreferrer" aria-label={tx('查看文档')}>
          <ExternalLink />
        </a>
      )}
      <IconBtn
        title={tx(ok ? '已复制' : '复制')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(s);
            show(true);
            setTimeout(() => show(false), 1700);
          } catch {
            window.prompt(tx('复制以下内容'), s);
          }
        }}
      >
        {ok ? <Check /> : <Clipboard />}
      </IconBtn>
    </div>
  );
}
export function Keys({ kind }: { kind: 'api' | 'mcp' }) {
  const tx = useText(),
    data = useConfig('keys');
  const [name, edit] = useState(''),
    [scope, select] = useState('read'),
    [days, duration] = useState('0'),
    [ack, agree] = useState(false);
  const [manageNotes, setManageNotes] = useState(false);
  const [modal, set] = useState(''),
    [id, choose] = useState(''),
    [token, show] = useState('');
  const mcp = kind === 'mcp';
  const list = (data.db?.keys || []).filter((x: Obj) => x.kind === kind);
  const full = !mcp && list.length >= maxApiKeys;
  const busy = data.busy || !data.db;
  function close() {
    if (busy) return;
    set('');
    show('');
    data.fail('');
    agree(false);
    setManageNotes(false);
    select('read');
    duration('0');
  }
  async function commit() {
    if (modal === 'create') {
      const r = await data.send({
        action: 'create',
        name: name.trim(),
        kind,
        scope,
        days: +days,
        writeConfirmed: ack,
        manageNotes: mcp && scope === 'write' && manageNotes,
      });
      if (r) {
        show(r.token);
        edit('');
        set('token');
      }
    } else {
      if (await data.send({ action: 'revoke', id })) close();
    }
  }
  const input = (
    <div className="row key-create">
      <input
        className="textctl grow"
        placeholder={tx(mcp ? '应用名称' : 'Key 名称（如 Python 脚本、n8n）')}
        maxLength={mcp ? 80 : maxApiKeyName}
        disabled={full}
        value={name}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !busy && !full && name.trim()) set('create');
        }}
      />
      <Btn icon={<Plus />} primary disabled={busy || full || !name.trim()} onClick={() => set('create')}>
        {tx(mcp ? '连接应用' : '创建 Key')}
      </Btn>
    </div>
  );
  return (
    <div className="stack tight key-settings">
      <h3>
        {tx(mcp ? '已连接的应用' : 'API Keys')}
        {!mcp && data.db && (
          <span>
            ({list.length}/{maxApiKeys})
          </span>
        )}
      </h3>
      {!mcp && input}
      {full && <small>{tx('请先撤销不使用的密钥。')}</small>}
      <Wait state={data.state}>
        {list.map((k: Obj) => (
          <div key={k.id} className="key-line row">
            <div className="grow">
              <b className="break">{k.name}</b>
              <small>
                {k.hint} {k.manageNotes ? tx('允许删除与合并私有笔记') : null} ·{' '}
                {tx(k.scope === 'write' ? '读写' : '只读')} ·{' '}
                {new Date(k.created).toLocaleDateString('zh-CN')}
                {k.until > 0 &&
                  ' · ' +
                    (k.until < Date.now()
                      ? tx('已到期')
                      : new Date(k.until).toLocaleDateString('zh-CN') + tx('到期'))}
              </small>
            </div>
            <Btn
              sm
              onClick={() => {
                choose(k.id);
                set('revoke');
              }}
            >
              {tx('撤销')}
            </Btn>
          </div>
        ))}
      </Wait>
      {mcp && input}
      <small>{tx('请按用途分别创建 REST 或 MCP 密钥，使用 Bearer 请求头访问本站。')}</small>
      {modal && (
        <Modal
          title={tx(
            modal === 'token'
              ? '请立即复制密钥'
              : modal === 'create'
                ? mcp
                  ? '连接应用'
                  : '创建 Key'
                : '撤销访问权限',
          )}
          close={close}
          width={470}
          footer={
            modal === 'token' ? (
              <Btn primary onClick={close}>
                {tx('我已保存')}
              </Btn>
            ) : (
              <>
                <Btn disabled={busy} onClick={close}>
                  {tx('取消')}
                </Btn>
                <Btn
                  primary={modal === 'create'}
                  className={modal === 'revoke' ? 'danger' : ''}
                  disabled={busy || (modal === 'create' && scope === 'write' && !ack)}
                  onClick={commit}
                >
                  {tx(modal === 'create' ? '确认创建' : '撤销')}
                </Btn>
              </>
            )
          }
        >
          <div className="stack">
            {modal === 'create' ? (
              <>
                <b className="break">{name}</b>
                <div className="between">
                  {tx('权限')}
                  <Seg
                    value={scope}
                    options={[
                      ['read', '只读'],
                      ['write', '读写'],
                    ]}
                    onChange={(v) => {
                      select(v);
                      agree(false);
                      setManageNotes(false);
                    }}
                  />
                </div>
                <div className="between">
                  {tx('有效期')}
                  <Select
                    value={days}
                    options={{
                      '0': '长期有效',
                      '1': '1 天',
                      '7': '7 天',
                      '30': '30 天',
                      '90': '90 天',
                      '365': '365 天',
                    }}
                    onChange={duration}
                  />
                </div>
                {mcp && scope === 'write' ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={manageNotes}
                      onChange={(e) => setManageNotes(e.target.checked)}
                    />{' '}
                    {tx('允许删除与合并私有笔记')}
                  </label>
                ) : null}
                {scope === 'write' ? (
                  <label className="row">
                    <input type="checkbox" checked={ack} onChange={(e) => agree(e.target.checked)} />
                    {tx('允许此应用读取所有站点、消耗检查配额，并创建笔记、添加追踪词及修改或删除主题分组。')}
                  </label>
                ) : (
                  <p className="fine">{tx('允许读取当前账号所有站点的分析数据，不含写入及网址实时检查。')}</p>
                )}
              </>
            ) : modal === 'token' ? (
              <>
                <Notice>
                  {tx('密钥仅显示一次。请保存在密码管理器中，勿放入聊天记录、网址或前端代码。')}
                </Notice>
                <input
                  readOnly
                  type="password"
                  autoComplete="off"
                  className="textctl"
                  value={token}
                  onFocus={(e) => e.target.select()}
                />
                <Copy value={token} label={tx('复制密钥')} />
              </>
            ) : (
              <p>
                {tx('撤销后使用这枚密钥的应用将无法继续访问。')}{' '}
                <b>{list.find((x: Obj) => x.id === id)?.name}</b>
              </p>
            )}
            {data.err && <Problem message={data.err} />}
          </div>
        </Modal>
      )}
    </div>
  );
}
export function APISettings() {
  const tx = useText(),
    root = location.origin + '/api/v1',
    w = useWork();
  const msg =
    'Read the API documentation at ' +
    root +
    '/llms.txt. Use a locally issued API key kept in a server-side secret store. Ask me for the exact change before invoking any write or inspection tool. Never print access tokens.';
  return (
    <div className="stack config-panel api-settings">
      <div className="stack tight">
        <div className="between">
          <h2>{tx('开放 API')}</h2>
          <Btn
            sm
            icon={<Sparkles />}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(msg);
                w.notify('已复制');
              } catch {
                window.prompt(tx('复制以下内容'), msg);
              }
            }}
          >
            {tx('复制给 AI 的提示词')}
          </Btn>
        </div>
        <p className="fine">
          {tx(
            '把下方的 API 文档地址交给已授权的 AI 客户端（Claude、ChatGPT、Cursor、Codex、n8n 等），把密钥存入客户端的加密设置。通过本站的 32 个工具编写脚本、搭建看板或运行查询。',
          )}
        </p>
      </div>
      <div className="stack tight">
        <small>{tx('AI 文档地址（llms.txt）')}</small>
        <Code s={root + '/llms.txt'} link />
        <div className="row wrap info-links">
          <a target="_blank" href={root + '/tools'} rel="noreferrer">
            JSON Schema (/api/v1/tools)
          </a>
          <a target="_blank" href={root + '/openapi.json'} rel="noreferrer">
            OpenAPI 3.1 (/api/v1/openapi.json)
          </a>
        </div>
      </div>
      <Keys kind="api" />
    </div>
  );
}
import { templates, renderPrompt } from '@/lib/seo/prompts';
import { day } from './data';
export function PromptBuilder() {
  const tx = useText(),
    w = useWork();
  const [which, select] = useState(templates[0].name);
  const [input, edit] = useState<Record<string, string>>({
    site_url: w.site || w.sites[0] || '',
    days: '28',
    search_type: w.type,
    start_date: day(-29),
    end_date: day(-2),
    previous_start_date: day(-57),
    previous_end_date: day(-30),
  });
  const template = templates.find((t) => t.name === which)!;
  let text = '',
    error = '';
  try {
    text = renderPrompt(which, input).messages[0].content.text;
  } catch (e) {
    error = errorText(e);
  }
  return (
    <details className="prompt-builder">
      <summary>{tx('提示词模板')} · 4</summary>
      <div className="stack tight">
        <label className="field">
          {tx('选择模板')}
          <select className="textctl" value={which} onChange={(e) => select(e.target.value)}>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {tx(t.title)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid2">
          {template.arguments.map((a) => (
            <label key={a.name} className="field">
              <span>{a.name}</span>
              {a.name === 'site_url' ? (
                <select
                  className="textctl"
                  value={input.site_url}
                  onChange={(e) => edit({ ...input, site_url: e.target.value })}
                >
                  <option value="">{tx('选择站点')}</option>
                  {w.sites.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              ) : a.name === 'search_type' ? (
                <select
                  className="textctl"
                  value={input.search_type}
                  onChange={(e) => edit({ ...input, search_type: e.target.value })}
                >
                  {['web', 'image', 'video', 'news', 'discover', 'genai'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="textctl"
                  type={a.name.endsWith('date') ? 'date' : 'number'}
                  min={a.name.endsWith('date') ? undefined : 1}
                  placeholder={tx(a.description)}
                  value={input[a.name] || ''}
                  onChange={(e) => edit({ ...input, [a.name]: e.target.value })}
                />
              )}
            </label>
          ))}
        </div>
        {error ? (
          <small className="bad">{error}</small>
        ) : (
          <div>
            <pre>{text}</pre>
            <Copy value={text} label={tx('复制给 AI 的提示词')} />
          </div>
        )}
      </div>
    </details>
  );
}
export function MCPSettings() {
  const w = useWork(),
    tx = useText(),
    endpoint = location.origin + '/api/mcp';
  const [tab, show] = useState('Claude Code');
  return (
    <div className="stack config-panel mcp-settings">
      <div className="stack tight">
        <h2>{tx('MCP 服务')}</h2>
        <p className="fine">{tx('连接本站的 MCP 服务，供支持自定义请求头的 AI 客户端使用。')}</p>
      </div>
      <Code s={endpoint} />
      <a className="link" href="/api/v1/mcp.md" download>下载 MCP 使用手册（Markdown）</a>
      <div className="stack tight">
        <h3>{tx('怎么连接')}</h3>
        <div>
          <Seg
            className="mcp-clients"
            options={['Claude Desktop', 'Claude Code', 'Codex', '其他']}
            value={tab}
            onChange={show}
            small
          />
        </div>
        <ol className="connect-steps">
          {tab === 'Claude Code' ? (
            <li>
              {tx('在终端运行')}
              <Code
                s={
                  'claude mcp add --transport http --scope user studio ' +
                  endpoint +
                  ' --header "Authorization: Bearer $SEO_MCP_KEY"'
                }
              />
            </li>
          ) : tab === 'Codex' ? (
            <li>
              {tx('在 Codex 中使用已连接的 Search Console Studio 工具。也可以在自定义 MCP 配置中添加')}
              <Code
                s={'[mcp_servers.studio]\nurl = "' + endpoint + '"\nbearer_token_env_var = "SEO_MCP_KEY"'}
              />
            </li>
          ) : (
            <li>
              {tab === 'Claude Desktop'
                ? tx(
                    '打开设置中的连接器，添加自定义连接器，填入上方地址。仅支持能配置私有访问请求头的客户端。',
                  )
                : tx(
                    '使用 Streamable HTTP，向上方地址发送 POST。把 Authorization 设置为 Bearer 加空格和应用密钥。',
                  )}
            </li>
          )}
          <li>{tx('确认客户端有权访问此私有站，并在下方为应用创建 MCP 密钥。')}</li>
          <li>{tx('请使用本站签发的 MCP 专用密钥。调用时通过 Authorization 请求头传递。')}</li>
        </ol>
        <div>
          <button className="blue" onClick={() => w.nav({ tab: 'tools' })}>
            {tx('查看全部工具')} ({w.user.count})
          </button>
        </div>
      </div>
      <Keys kind="mcp" />
      <PromptBuilder />
    </div>
  );
}

export function Accounts({ close }: { close: () => void }) {
  const w = useWork(),
    tx = useText(),
    a = useConfig('accounts');
  const [name, edit] = useState(''),
    [remove, choose] = useState('');
  const selected = a.db?.accounts?.find((x: Obj) => x.id === remove);
  const action = selected?.local ? (selected.disabled ? 'enable' : 'disable') : 'remove';
  const verb = action === 'enable' ? '启用账号' : action === 'disable' ? '停用账号' : '移除账号';
  const busy = a.busy || !a.db;
  async function save() {
    if (busy) return;
    if (remove) {
      const res = await a.send({ action, id: remove });
      if (res) {
        if (w.user.account === remove) openAccount('');
        choose('');
      }
    } else {
      const res = await a.send({ action: 'create-local', name });
      if (res) {
        edit('');
        w.notify('独立账号已创建');
        {
          const local = res.accounts.find((item: Obj) => item.local && item.name === name.trim());
          if (local) openAccount(local.id);
        }
      }
    }
  }
  return (
    <Modal
      title={tx(remove ? verb : '添加账号')}
      width={470}
      close={close}
      footer={
        <>
          <Btn onClick={() => (remove ? choose('') : close())} disabled={a.busy}>
            {tx(remove ? '取消' : '完成')}
          </Btn>
          <Btn
            primary={!remove}
            className={remove && action !== 'enable' ? 'danger' : ''}
            onClick={save}
            disabled={busy || (!remove && !name.trim())}
          >
            {tx(a.busy ? '处理中…' : remove ? (action === 'remove' ? '移除' : verb) : '创建账号')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        {remove ? (
          <p>
            {tx(
              action === 'enable'
                ? '重新启用后，该账号原有的站点、团队权限、分享链接和应用密钥将恢复使用。'
                : action === 'disable'
                  ? '停用后保留数据，暂停该账号的登录访问、团队权限、分享链接和应用密钥。可在这里重新启用。'
                  : '将移除本地加密凭据，该账号的团队、分享和应用密钥将无法再使用。数据提供方的登录和授权不受影响。',
            )}
          </p>
        ) : (
          <>
            <Wait state={a.state}>
              <div>
                {[{ name: tx('主账号'), id: '' }, ...(a.db?.accounts || [])].map((c: Obj) => (
                  <div className="key-line row" key={c.id}>
                    <button
                      className="grow text-left break"
                      disabled={c.disabled || c.id === w.user.account}
                      onClick={() => openAccount(c.id)}
                    >
                      {c.name}
                    </button>
                    {c.disabled ? (
                      <span className="fine">{tx('已停用')}</span>
                    ) : c.id === w.user.account ? (
                      <Check size={16} />
                    ) : (
                      <Btn sm onClick={() => openAccount(c.id)}>
                        {tx('切换')}
                      </Btn>
                    )}
                    {!!c.id && c.local && (
                      <Btn sm disabled={busy} onClick={() => choose(c.id)}>
                        {tx(c.disabled ? '启用账号' : '停用账号')}
                      </Btn>
                    )}
                    {!!c.id && !c.local && (
                      <IconBtn title={tx('移除账号')} onClick={() => choose(c.id)}>
                        <Trash2 />
                      </IconBtn>
                    )}
                  </div>
                ))}
              </div>
            </Wait>
            <label className="field">
              {tx('账号名称')}
              <input
                autoComplete="off"
                className="textctl"
                maxLength={80}
                value={name}
                onChange={(e) => edit(e.target.value)}
                placeholder={tx('账号名称')}
              />
            </label>
            <p className="fine">{tx('每个账号有独立的站点、授权和历史记录。创建后会在当前标签页打开。')}</p>
          </>
        )}
        {a.err && <Problem message={a.err} />}
      </div>
    </Modal>
  );
}
export function Feedback({ close }: { close: () => void }) {
  const w = useWork(),
    tx = useText(),
    pref = usePref<Obj[]>('history:feedback', []);
  const [msg, edit] = useState(''),
    [err, fail] = useState(''),
    [busy, wait] = useState(false);
  async function change(next: Obj[]) {
    wait(true);
    fail('');
    try {
      await pref.save(next);
      edit('');
      w.notify('已保存');
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal close={close} title={tx('联系与反馈')} width={480}>
      <div className="stack">
        <p className="fine">{tx('反馈仅保存在当前工作台。可以复制或导出记录，交给维护人员处理。')}</p>
        <textarea
          className="textctl"
          rows={5}
          placeholder={tx('描述遇到的问题或建议…')}
          value={msg}
          maxLength={2400}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="row wrap">
          <Btn
            disabled={busy || pref.loading || !msg.trim()}
            primary
            onClick={() =>
              change(
                [
                  { id: crypto.randomUUID(), date: new Date().toLocaleString(), text: msg.trim() },
                  ...pref.value,
                ].slice(0, 80),
              )
            }
          >
            {tx('保存反馈')}
          </Btn>
          {pref.value.length > 0 && (
            <Btn
              onClick={() =>
                download(
                  'feedback.txt',
                  pref.value.map((x) => x.date + '\n' + x.text).join('\n\n'),
                  'text/plain;charset=utf-8',
                )
              }
            >
              {tx('导出')}
            </Btn>
          )}
        </div>
        {pref.value.map((x) => (
          <article key={x.id} className="panel stack tight p12">
            <div className="row">
              <small className="grow">{x.date}</small>
              <Copy value={x.text} />
              <IconBtn
                title={tx('删除')}
                disabled={busy}
                onClick={() => {
                  if (confirm(tx('确认删除？'))) change(pref.value.filter((v) => v.id !== x.id));
                }}
              >
                <Trash2 />
              </IconBtn>
            </div>
            <p className="break">{x.text}</p>
          </article>
        ))}
        {(err || pref.error) && <Problem message={err || pref.error} />}
      </div>
    </Modal>
  );
}
export function propertyFor(sites: string[], value: string) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
    return (
      sites
        .filter((s) =>
          s.startsWith('sc-domain:')
            ? u.hostname === domain(s) || u.hostname.endsWith('.' + domain(s))
            : u.href.startsWith(s),
        )
        .sort(
          (a, b) =>
            Number(a.startsWith('sc-domain:')) - Number(b.startsWith('sc-domain:')) || b.length - a.length,
        )[0] || ''
    );
  } catch {
    return '';
  }
}
async function extension() {
  const { strToU8, zipSync } = await import('fflate');
  const manifest = {
    manifest_version: 3,
    name: 'GSC Analytics · Private',
    version: '1.2.0',
    description: 'View search metrics for this page using an open signed-in Studio tab.',
    permissions: ['activeTab', 'scripting'],
    host_permissions: [location.origin + '/*'],
    action: { default_title: 'GSC Analytics', default_popup: 'report.html' },
  };
  const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><style>
    body{width:340px;margin:18px;color:#172d25;font:14px/1.6 system-ui}h1{font-size:17px}
    #page{overflow-wrap:anywhere;color:#57675e}strong{display:block;font-size:16px;color:#006b45}
    button,select{padding:6px 10px;background:#eff6f1;border:0;border-radius:6px}button{cursor:pointer}
    p{white-space:pre-line;overflow-wrap:anywhere}canvas{width:100%}
    </style><h1>Search Console Studio</h1><div id="page"></div><p><select><option value="28">近 28 天</option><option value="7">近 7 天</option><option value="90">近 90 天</option></select> <button id="open">打开完整报告 ↗</button></p><strong></strong><canvas width="680" height="110" hidden></canvas><p id="detail"></p><script src="report.js"></script></html>`;
  const worker = `const origin=${JSON.stringify(location.origin)};
 const el=q=>document.querySelector(q);
 async function show(){
  el('select').disabled=true;el('canvas').hidden=true;
  el('strong').textContent='正在读取…';el('#detail').textContent='';
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    const u=new URL(tab.url);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.origin===origin)throw Error();
    u.search='';u.hash='';
    el('#page').textContent=u.href;
    el('#open').onclick=()=>chrome.tabs.create({url:origin+'/app#analyze='+encodeURIComponent(u.href)});
    const target=(await chrome.tabs.query({url:origin+'/*'})).find(t=>t.url&&new URL(t.url).origin===origin&&new URL(t.url).pathname==='/app');
    if(!target){el('strong').textContent='请先打开完整报告并登录，保留工作台标签页后再点插件。';return}
    const [{result:r}]=await chrome.scripting.executeScript({target:{tabId:target.id},args:[origin,u.href,+el('select').value],func:async(host,page,days)=>{
      if(location.origin!==host||location.pathname!=='/app')return null;
      async function read(name,args){
        const res=await fetch('/api/data',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({name,args,viewRead:true})});
        if(!res.ok)return null;
        return (await res.json()).data;
      }
      const book=await read('list_sites',{});
      if(!book)return null;
      const h=new URL(page).hostname;
      const site=book.sites.map(x=>x.site_url).filter(s=>s.startsWith('sc-domain:')?h===s.slice(10)||h.endsWith('.'+s.slice(10)):page.startsWith(s)).sort((a,b)=>Number(a.startsWith('sc-domain:'))-Number(b.startsWith('sc-domain:'))||b.length-a.length)[0];
      return site?read('get_page_detail',{site_url:site,page_url:page,days,limit:5}):{missing:true};
    }});
    if(!r)throw Error();
    if(r.missing){el('strong').textContent='主账号未登记该站点';return}
    const c=r.total_clicks,i=r.total_impressions;
    el('strong').textContent=c+' 点击 · '+i+' 展示 · CTR '+(i?(100*c/i).toFixed(2)+'%':'—');
    const series=(r.daily||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
    const canvas=el('canvas'),ctx=canvas.getContext('2d');
    if(series.length>1){
      canvas.hidden=false;ctx.clearRect(0,0,680,110);ctx.strokeStyle='#00865c';ctx.lineWidth=4;ctx.beginPath();
      const max=Math.max(1,...series.map(x=>x.clicks));
      series.forEach((x,k)=>ctx.lineTo(4+672*k/(series.length-1),103-94*x.clicks/max));ctx.stroke();
    }
    el('#detail').textContent=[series.length?'点击趋势 · '+series[0].date+' — '+series.at(-1).date:'暂无每日趋势','热门搜索词 · 点击',...(r.top_queries||[]).map(x=>x.query+'   '+x.clicks)].join('\\n');
  }catch{el('strong').textContent='无法读取，请检查页面、登录状态和站点授权。'}finally{el('select').disabled=false}
 }
 el('select').onchange=show;show();`;
  const zip = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'report.js': strToU8(worker),
    'report.html': strToU8(html),
    'README.txt': strToU8(
      'GSC Analytics · Private\n解压后在扩展程序管理页开启开发者模式并选择加载已解压的扩展程序。保留登录的工作台 /app 标签页，点击图标可查看当前页面趋势、点击、展示和热门搜索词，不会发送地址中的查询参数或片段。无后台抓取。',
    ),
  });
  download('GSC-Analytics-Private.zip', new Uint8Array(zip), 'application/zip');
}
export function Extension() {
  const tx = useText(),
    w = useWork(),
    [address, set] = useState(''),
    [err, fail] = useState(''),
    [instructions, show] = useState(false),
    [lookup, toggleLookup] = useState(false);
  function inspect() {
    const site = propertyFor(w.sites, address.trim());
    if (!site) {
      fail(tx('请输入已连接站点中的完整网址。'));
      return;
    }
    const url = new URL(address.trim());
    url.hash = '';
    if (w.site !== site) w.nav({ site });
    w.detail('page', url.href);
  }
  return (
    <div className="stack config-panel extension-settings">
      <div className="stack tight">
        <h2>{tx('浏览器插件')}</h2>
        <p className="fine">
          {tx('插件名叫 ')}
          <button
            type="button"
            title={tx('查看网址表现')}
            aria-expanded={lookup}
            aria-controls="page-lookup"
            onClick={() => toggleLookup((v) => !v)}
          >
            GSC Analytics
          </button>
          {tx(
            '。在自己网站的任意页面上点它的图标，就能看到这一页的点击、展示、CTR、排名和查询词，也可以记一条变更笔记。用的是你在本站的登录状态。',
          )}
        </p>
      </div>
      <div>
        <Btn
          primary
          sm
          onClick={async () => {
            try {
              await extension();
              show(true);
              toggleLookup(true);
            } catch (e) {
              fail(errorText(e));
            }
          }}
        >
          {tx('下载 Chrome 浏览器插件')}
        </Btn>
      </div>
      {instructions && (
        <p className="fine">
          {tx(
            '解压文件。在 Chrome 的扩展程序管理中开启开发者模式，点击「加载已解压的扩展程序」，选择解压目录。保留已登录的工作台标签页。点击图标查看主账号的 7、28 或 90 天数据，忽略查询参数和片段。',
          )}
        </p>
      )}
      {lookup && (
        <div id="page-lookup" className="stack tight">
          <h3>{tx('查看网址表现')}</h3>
          <div className="row wrap">
            <input
              type="url"
              className="textctl grow"
              placeholder="https://example.com/page"
              value={address}
              onChange={(e) => {
                set(e.target.value);
                fail('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') inspect();
              }}
            />
            <Btn onClick={inspect} disabled={!address.trim()} icon={<Search />}>
              {tx('查询')}
            </Btn>
          </div>
        </div>
      )}
      {err && <Problem message={err} />}
    </div>
  );
}
