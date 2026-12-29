import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
export function settings(demo = false) {
  const host = demo ? '127.0.0.1' : process.env.HOST || '127.0.0.1';
  const port = Number(demo ? process.env.DEMO_PORT || 3471 : process.env.PORT || 3470);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT 无效');
  const origin = demo
    ? 'http://127.0.0.1:' + port
    : (process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + port).replace(/\/$/, '');
  const parsed = new URL(origin);
  if (
    parsed.origin !== origin ||
    (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.protocol !== 'https:') ||
    !['http:', 'https:'].includes(parsed.protocol)
  )
    throw Error('PUBLIC_ORIGIN 须为本机地址或完整 HTTPS 域名');
  const admin = demo ? 'demo@example.test' : (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = demo ? randomBytes(32).toString('hex') : process.env.ADMIN_PASSWORD || '';
  const vault = demo ? randomBytes(32).toString('base64url') : process.env.SITE_VAULT_KEY || '';
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin) ||
    password.length < 16 ||
    password.length > 256 ||
    !/^[A-Za-z0-9_-]{43}$/.test(vault) ||
    vault === password
  )
    throw Error('请先运行 npm run setup 并检查 .env 内的管理员及加密配置。');
  const dir = resolve(process.env.DATA_DIR || 'data');
  return {
    admin,
    password,
    origin,
    host,
    port,
    vault,
    dir,
    demo,
    secure: parsed.protocol === 'https:',
    bridge: demo ? undefined : process.env.FSEO_API_KEY?.trim() || undefined,
  };
}
export type Config = ReturnType<typeof settings>;
