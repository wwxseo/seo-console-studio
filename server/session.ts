import { randomBytes, scryptSync, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import type { Config } from './config';
import type { Store } from './store';
const derive = promisify(scrypt);
export type Actor = { email: string; id: string };
const validity = 12 * 60 * 60 * 1000;
const normal = (v: string) => v.trim().toLowerCase();
const sessionId = () => randomBytes(32).toString('base64url');
export class Sessions {
  readonly entries = new Map<string, { until: number; actor: Actor }>();
  readonly failed = new Map<string, { count: number; until: number }>();
  private readonly salt = randomBytes(16).toString('hex');
  private readonly digest: Buffer;
  private pending = 0;
  readonly cookie: string;
  constructor(
    private config: Config,
    private store: Store,
  ) {
    this.digest = scryptSync(config.password, this.salt, 64);
    this.cookie = config.secure ? '__Host-studio' : 'studio';
    this.store.sql.exec(
      'CREATE TABLE IF NOT EXISTS _readers(email TEXT PRIMARY KEY, id TEXT NOT NULL, salt TEXT NOT NULL, digest BLOB NOT NULL)',
    );
  }
  private token(req: Request) {
    return (
      req.headers
        .get('cookie')
        ?.split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(this.cookie + '='))
        ?.slice(this.cookie.length + 1) || ''
    );
  }
  current(req: Request) {
    if (this.config.demo) return { id: 'demo', email: this.config.admin };
    const value = this.entries.get(this.token(req));
    if (!value || value.until <= Date.now()) return null;
    if (
      value.actor.id !== 'owner' &&
      !this.store.sql
        .prepare('SELECT 1 FROM _readers WHERE id=? AND email=?')
        .get(value.actor.id, value.actor.email)
    )
      return null;
    return value.actor;
  }
  header(token: string) {
    return (
      this.cookie +
      '=' +
      token +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      (token ? validity / 1000 : 0) +
      (this.config.secure ? '; Secure' : '')
    );
  }
  logout(req: Request) {
    this.entries.delete(this.token(req));
    return this.header('');
  }
  async login(req: Request, ip: string) {
    if (
      req.headers.get('origin') !== this.config.origin ||
      !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
    )
      return { status: 403 };
    const form = new URLSearchParams(await req.text()),
      email = normal(form.get('email') || ''),
      password = form.get('password') || '';
    const now = Date.now();
    for (const [k, v] of this.failed) if (v.until <= now) this.failed.delete(k);
    for (const [k, v] of this.entries) if (v.until <= now) this.entries.delete(k);
    const limits = [ip, 'login:' + email];
    if (
      this.pending >= 4 ||
      this.failed.size > 2000 ||
      limits.some((k) => (this.failed.get(k)?.count || 0) >= 10)
    )
      return { status: 429 };
    if (!email || email.length > 254 || !password || password.length > 256) return { status: 400 };
    const record =
      email === this.config.admin
        ? { id: 'owner', salt: this.salt, digest: this.digest }
        : (this.store.sql.prepare('SELECT id,salt,digest FROM _readers WHERE email=?').get(email) as
            | { id: string; salt: string; digest: Uint8Array }
            | undefined);
    this.pending++;
    let b: Buffer;
    try {
      b = (await derive(password, record?.salt || this.salt, 64)) as Buffer;
    } finally {
      this.pending--;
    }
    if (!timingSafeEqual(b, record?.digest || this.digest) || !record) {
      for (const k of limits) {
        const old = this.failed.get(k) || { count: 0, until: now + 60000 };
        old.count++;
        this.failed.set(k, old);
      }
      return { status: 401 };
    }
    for (const k of limits) this.failed.delete(k);
    if (this.entries.size > 2000) return { status: 429 };
    this.entries.delete(this.token(req));
    const token = sessionId();
    this.entries.set(token, { until: now + validity, actor: { id: record.id, email } });
    return { status: 303, cookie: this.header(token) };
  }
}
export function nextPage(req: Request) {
  const path = new URL(req.url).searchParams.get('return_to') || '';
  if (!/^\/(?:app|tools)(?:[/?#]|$)/.test(path) || /[\\\r\n]/.test(path)) return '/app';
  const url = new URL(path, req.url);
  return url.origin === new URL(req.url).origin ? url.pathname + url.search + url.hash : '/app';
}
export function authPage(status = 200, logout = false) {
  const label = logout ? '退出工作台' : '登录工作台';
  const warning =
    status === 429
      ? '尝试次数过多，请一分钟后再试。'
      : status === 401
        ? '邮箱或密码不正确。'
        : status === 400
          ? '请填写邮箱与密码。'
          : '';
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' +
    label +
    ' · SEO Studio</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/login.css"></head><body><main><img src="/wordmark.svg" alt="SEO Studio" width="130" height="36"><h1>' +
    label +
    '</h1><form method="post">' +
    (logout
      ? ''
      : '<label>邮箱<input type="email" name="email" autocomplete="username" maxlength="254" required autofocus></label><label>密码<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label>') +
    (warning ? '<p role="alert">' + warning + '</p>' : '') +
    '<button type="submit">' +
    label +
    '</button></form>' +
    (logout ? '<a href="/app">返回</a>' : '<small>使用此服务器配置的账号。</small>') +
    '</main></body></html>'
  );
}
