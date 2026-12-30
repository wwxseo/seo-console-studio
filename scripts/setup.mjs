import { randomBytes } from 'node:crypto';
import { writeFileSync, existsSync } from 'node:fs';
process.umask(0o077);
if (existsSync('.env')) {
  console.log('.env 已存在，保持原样。');
  process.exit(0);
}
const secret = () => randomBytes(32).toString('base64url');
const config = [
  'PUBLIC_ORIGIN=http://127.0.0.1:3470',
  'HOST=127.0.0.1',
  'PORT=3470',
  'ADMIN_EMAIL=admin@example.test',
  'ADMIN_PASSWORD=' + secret(),
  'SITE_VAULT_KEY=' + secret(),
  'DATA_DIR=./data',
  'WEBMASTER_TUN_DNS=0',
  '',
].join('\n');
writeFileSync('.env', config, { flag: 'wx', mode: 0o600 });
console.log('已生成独立配置。请在 .env 查看登录名与随机密码，并单独备份 SITE_VAULT_KEY。');
