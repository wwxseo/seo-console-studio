'use client';
import React, { useState } from 'react';
import {
  Plus,
  Pencil,
  Users,
  ChevronDown,
  Globe,
  Trash2,
  UserPlus,
  MessageSquare,
  RotateCw,
} from 'lucide-react';
import { linkScope, type Obj, useWork, useAsync, request, errorText, domain } from './data';
import { Btn, IconBtn, Select, Modal, Problem, Busy, Copy, Wait, Favicon, Seg } from './ui';
import { useText } from './i18n';

export function useAccess() {
  const [rev, refresh] = useState(0);
  const [current, set] = useState<Obj | null>(null);
  const state = useAsync('site-access-' + rev, () => request('access', { action: 'list' }));
  const records = current && current.updated >= (state.data?.updated || 0) ? current : state.data;
  const [busy, wait] = useState(false);
  const [err, fail] = useState('');
  async function save(payload: Obj) {
    if (!records || busy) return null;
    wait(true);
    fail('');
    try {
      const r = await request('access', { ...payload, confirmed: true, updated: records.updated });
      set(r);
      return r;
    } catch (e: any) {
      fail(errorText(e));
      if (e.status === 409) {
        set(null);
        refresh((n) => n + 1);
      }
      return null;
    } finally {
      wait(false);
    }
  }
  return { state, records, save, busy, err, fail };
}
export const inviteUrl = (id: string) => location.origin + '/app?invite=' + id + linkScope();
export function Board({
  site,
  team,
  invite,
  canWrite = true,
}: {
  site: string;
  team: string;
  invite?: string;
  canWrite?: boolean;
}) {
  const tx = useText();
  const [body, set] = useState(''),
    [title, change] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [rev, refresh] = useState(0);
  const api = (v: Obj) =>
    request(invite ? 'reader' : 'team-notes', { id: invite, action: 'team.notes', site, team, ...v });
  const state = useAsync('board-' + team + site + rev, () => api({}), !!site);
  async function add(payload: Obj) {
    wait(true);
    fail('');
    try {
      await api({ ...payload, updated: state.data.updated, confirmed: true });
      set('');
      change('');
      refresh((n) => n + 1);
    } catch (e) {
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      {site && (
        <Wait state={state}>
          {canWrite && (
            <>
              <input
                className="textctl"
                placeholder={tx('标题')}
                value={title}
                maxLength={200}
                onChange={(e) => change(e.target.value)}
              />
              <textarea
                className="textctl"
                placeholder={tx('添加团队笔记…')}
                maxLength={1500}
                rows={3}
                value={body}
                onChange={(e) => set(e.target.value)}
              />
              <Btn
                primary
                className="right"
                disabled={!title.trim() || busy}
                onClick={() => add({ note: { title, text: body } })}
              >
                {tx('添加团队笔记')}
              </Btn>
            </>
          )}
          {error && <Problem message={error} />}
          {state.data?.value?.map((n: Obj) => (
            <section className="panel p16 stack tight" key={n.id}>
              <div className="between">
                <b className="break">{n.title}</b>
                {!invite && (
                  <IconBtn
                    title={tx('删除')}
                    onClick={() => {
                      if (confirm(tx('确认删除这条团队笔记？'))) add({ remove: n.id });
                    }}
                  >
                    <Trash2 />
                  </IconBtn>
                )}
              </div>
              <p className="break" style={{ whiteSpace: 'pre-wrap' }}>
                {n.text}
              </p>
              <small className="sensitive">
                {n.date} · {n.author}
              </small>
            </section>
          ))}
          {!state.data?.value?.length && <small>{tx('暂无团队笔记')}</small>}
        </Wait>
      )}
    </div>
  );
}
export function Team() {
  const tx = useText(),
    w = useWork(),
    a = useAccess();
  const [mode, show] = useState(''),
    [key, pick] = useState(''),
    [name, set] = useState(''),
    [person, edit] = useState<Obj>({}),
    [email, address] = useState(''),
    [role, grant] = useState('viewer'),
    [sites, order] = useState<string[]>([]),
    [board, open] = useState('');
  const teams: Obj[] = a.records?.teams || [];
  const item = teams.find((t) => t.id === key);
  const toggle = (s: string) => order((r) => (r.includes(s) ? r.filter((n) => n !== s) : [...r, s]));
  function begin(action: string, t: Obj = {}, m: Obj = {}) {
    pick(t.id || '');
    show(action);
    a.fail('');
    set(t.name || '');
    edit(m);
    address(m.email || '');
    grant(m.role || 'viewer');
    order(m.sites || t.sites || []);
    open(t.sites?.[0] || '');
  }
  const close = () => show('');
  const titles: Obj = {
    'team.create': '新建团队',
    'team.sites': '管理站点',
    'team.name': '重命名团队',
    'team.delete': '解散团队',
    'member.add': '邀请成员',
    'member.update': '设置权限',
    'member.remove': '移除成员',
    'member.renew': '重新生成邀请链接',
    board: '团队笔记',
  };
  const isName = mode === 'team.create' || mode === 'team.name';
  const invite = mode === 'member.add' || mode === 'member.update';
  const danger = mode === 'team.delete' || mode === 'member.remove';
  async function commit() {
    const saved = await a.save({ action: mode, team: key, name, sites, email, role, id: person.id });
    if (!saved) return;
    if (mode === 'member.add' || mode === 'member.renew') {
      edit({ id: saved.created });
      show('copy');
      return;
    }
    w.notify(mode === 'team.create' ? '团队已创建' : '已保存');
    close();
  }
  const create = () => begin('team.create');
  return (
    <div className="portfolio team-view">
      <div className="between wrap">
        <div className="stack tight">
          <h1>{tx('团队管理')}</h1>
          <p className="fine">
            {tx(
              '无需在 Google Search Console 逐一开权限，按站点粒度给团队成员授权看站、共享协作配置、笔记与第三方集成。',
            )}
          </p>
        </div>
        <Btn icon={<Plus />} onClick={create}>
          {tx('新建团队')}
        </Btn>
      </div>
      <Wait state={a.state}>
        {!teams.length && (
          <div className="panel empty team-empty">
            <span className="round-ico">
              <Users size={20} />
            </span>
            <strong>{tx('还没有加入任何团队')}</strong>
            <p>
              {tx(
                '创建一个团队，即可按站点粒度与同事共享 GSC 数据、排名追踪词、分组规则、笔记和第三方集成。',
              )}
            </p>
            <Btn primary icon={<Plus />} onClick={create}>
              {tx('新建团队')}
            </Btn>
          </div>
        )}
        {teams.map((t) => (
          <section className="panel stack p20" key={t.id}>
            <div className="row wrap">
              <h2 className="break">{t.name}</h2>
              <span className="pill">{tx('管理员')}</span>
              <IconBtn title={tx('重命名团队')} onClick={() => begin('team.name', t)}>
                <Pencil />
              </IconBtn>
              <Btn className="right" icon={<Globe />} onClick={() => begin('team.sites', t)}>
                {tx('管理站点')}
              </Btn>
              {!!t.sites.length && (
                <Btn icon={<MessageSquare />} onClick={() => begin('board', t)}>
                  {tx('团队笔记')}
                </Btn>
              )}
              <Btn
                primary
                icon={<UserPlus />}
                disabled={!t.sites.length}
                onClick={() => begin('member.add', t)}
              >
                {tx('邀请成员')}
              </Btn>
            </div>
            <div className="row wrap">
              {t.sites.map((s: string) => (
                <button key={s} className="btn small" onClick={() => w.nav({ site: s, tab: '' })}>
                  <Favicon site={s} />
                  {domain(s)}
                </button>
              ))}
              {!t.sites.length && <small>{tx('先添加站点，再按成员分配权限。')}</small>}
            </div>
            <div className="between">
              <h3>
                {tx('成员')} · {t.members.length + 1}
              </h3>
              <small>{tx('仅在此私有站内生效')}</small>
            </div>
            <div className="row wrap">
              <b className="sensitive">{w.user.email}</b>
              <span className="pill">{tx('管理员')}</span>
            </div>
            {t.members.map((m: Obj) => (
              <div key={m.id} className="row wrap team-row">
                <div className="stack tight grow">
                  <strong className="sensitive break">{m.email}</strong>
                  <small>
                    {tx(m.role === 'contributor' ? '可协作' : '只读')} ·{' '}
                    {m.sites.map(domain).join(' · ') || tx('尚未分配站点')}
                  </small>
                </div>
                <span className="pill">
                  {tx(m.joined ? '已加入' : m.until > Date.now() ? '待接受' : '已过期')}
                </span>
                {!m.joined && m.until < Date.now() ? (
                  <Btn sm onClick={() => begin('member.renew', t, m)}>
                    {tx('重新邀请')}
                  </Btn>
                ) : (
                  <Copy label={tx(m.joined ? '复制链接' : '复制邀请链接')} value={inviteUrl(m.id)} />
                )}
                <Btn sm onClick={() => begin('member.update', t, m)}>
                  {tx('设置权限')}
                </Btn>
                <IconBtn title={tx('移除成员')} onClick={() => begin('member.remove', t, m)}>
                  <Trash2 />
                </IconBtn>
              </div>
            ))}
            <div className="row wrap">
              <small>
                {tx('请先为成员创建本站查看者账号。邀请链接仅供指定邮箱使用，不会自动发送邮件。')}
              </small>
              <Btn sm className="plain bad right" onClick={() => begin('team.delete', t)}>
                {tx('解散团队')}
              </Btn>
            </div>
          </section>
        ))}
      </Wait>
      {mode && (
        <Modal
          klass={'team-modal' + (isName ? ' team-name-modal' : '')}
          title={tx(mode === 'copy' ? '复制邀请链接' : titles[mode])}
          width={mode === 'team.create' ? 448 : 512}
          close={close}
          footer={
            mode === 'board' || mode === 'copy' ? (
              <Btn primary onClick={close}>
                {tx('完成')}
              </Btn>
            ) : (
              <>
                <Btn onClick={close} disabled={a.busy}>
                  {tx('取消')}
                </Btn>
                <Btn
                  disabled={
                    a.busy ||
                    !a.records ||
                    (isName && !name.trim()) ||
                    (invite && (!email.trim() || !sites.length))
                  }
                  primary={!danger}
                  className={danger ? 'danger' : ''}
                  onClick={commit}
                >
                  {tx(
                    danger || mode === 'team.create'
                      ? titles[mode]
                      : mode === 'member.add'
                        ? '生成邀请链接'
                        : '保存',
                  )}
                </Btn>
              </>
            )
          }
        >
          <div className="stack">
            {isName && (
              <>
                <input
                  autoFocus
                  placeholder={tx('例如：核心站增长团队')}
                  aria-label={tx('团队名称')}
                  className="textctl"
                  value={name}
                  maxLength={60}
                  onChange={(e) => set(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && name.trim() && !a.busy) commit();
                  }}
                />
                {mode === 'team.create' && (
                  <p className="fine">
                    {tx('创建后你将自动成为该团队管理员，可添加你的 GSC 站点并邀请成员。')}
                  </p>
                )}
              </>
            )}
            {danger && (
              <p>
                {tx(
                  mode === 'team.delete'
                    ? '解散团队后，所有该团队的邀请和成员权限将失效。'
                    : '移除后，该成员的访问权限将立即失效。',
                )}{' '}
                <b>{person.email || name}</b>
              </p>
            )}
            {mode === 'member.renew' && <p>{tx('旧邀请会立即失效。新链接有效期为 7 天。')}</p>}
            {mode === 'copy' && (
              <>
                <p>{tx('邀请已生成，只能由受邀邮箱在 7 天内接受。')}</p>
                <div className="row">
                  <input readOnly className="textctl grow" value={inviteUrl(person.id)} />
                  <Copy value={inviteUrl(person.id)} />
                </div>
                <small>{tx('请为该邮箱创建查看者账号。未向成员发送邮件。')}</small>
              </>
            )}
            {invite && (
              <>
                <label className="field">
                  {tx('成员邮箱')}
                  <input
                    type="email"
                    className="textctl"
                    placeholder="name@example.com"
                    autoFocus
                    disabled={!!person.id}
                    value={email}
                    onChange={(e) => address(e.target.value)}
                  />
                </label>
                <div>
                  <Seg
                    options={[
                      ['viewer', '只读'],
                      ['contributor', '可协作'],
                    ]}
                    value={role}
                    onChange={grant}
                  />
                </div>
                <small>
                  {tx('协作成员可记录团队笔记。仅开放下方勾选站点的只读报表，不允许访问账号设置或密钥。')}
                </small>
              </>
            )}
            {(mode === 'team.sites' || invite) && (
              <>
                <div className="between">
                  <strong>
                    {tx('选择站点')} · {sites.length}
                  </strong>
                  <button
                    className="blue"
                    onClick={() => order(sites.length ? [] : invite ? item?.sites || [] : w.sites)}
                  >
                    {tx(sites.length ? '清空' : '全选')}
                  </button>
                </div>
                {(invite ? item?.sites || [] : w.sites).map((s: string) => (
                  <label key={s} className="row">
                    <input type="checkbox" checked={sites.includes(s)} onChange={() => toggle(s)} />
                    <Favicon site={s} />
                    <span className="sensitive break">{s}</span>
                  </label>
                ))}
              </>
            )}
            {mode === 'board' && item && (
              <>
                <Select options={item.sites} value={board} onChange={open} />
                <Board key={board} site={board} team={item.id} />
              </>
            )}
            {a.err && <Problem message={a.err} />}
          </div>
        </Modal>
      )}
    </div>
  );
}
