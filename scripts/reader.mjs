import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { randomBytes, scryptSync, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
const [action, raw] = process.argv.slice(2);
const email = (raw || '').trim().toLowerCase();
if (
  !['add', 'remove'].includes(action) ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  email === process.env.ADMIN_EMAIL?.toLowerCase()
)
  throw Error('请指定 add 或 remove 和有效的非管理员邮箱。');
const file = resolve(process.env.DATA_DIR || 'data', 'studio.sqlite');
if (!existsSync(file)) throw Error('请先启动一次服务。');
const db = new DatabaseSync(file);
if (action === 'add') {
  const salt = randomBytes(16).toString('hex'),
    password = randomBytes(24).toString('base64url');
  const result = db
    .prepare('INSERT OR IGNORE INTO _readers VALUES(?,?,?,?)')
    .run(email, randomUUID(), salt, scryptSync(password, salt, 64));
  if (!result.changes) throw Error('此账号已存在。');
  console.log('已创建查看者。一次性显示登录密码，请通过安全方式保存。\n' + password);
} else {
  const result = db.prepare('DELETE FROM _readers WHERE email=?').run(email);
  console.log(result.changes ? '已删除查看者登录权限。' : '没有找到该账号。');
}
db.close();
