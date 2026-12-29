import { Issue, runTool } from './provider';
import { lock, unlock } from './seal';
import { forgetReports } from './browser-reads';
import { read, put, textArg, type Item } from './store';

type Account = { id: string; name: string; added: number; sealed: string; count: number };
const listKey = '@provider-accounts';
const valid = (id: string) => /^[a-f0-9-]{36}$/.test(id);
export function vault(env: Cloudflare.Env) {
  if (!env.SITE_VAULT_KEY || !/^[A-Za-z0-9_-]{43}$/.test(env.SITE_VAULT_KEY))
    throw new Issue(503, '私有密钥保管库暂时不可用。');
  return env.SITE_VAULT_KEY;
}
export async function decrypt(env: Cloudflare.Env, user: string, kind: string, secret: string) {
  const key = vault(env);
  try {
    return await unlock(secret, key, JSON.stringify([user, kind]));
  } catch {
    throw new Issue(503, '无法读取加密配置，请检查站点的密钥设置。');
  }
}
export const encrypt = (env: Cloudflare.Env, user: string, kind: string, data: any) =>
  lock(data, vault(env), JSON.stringify([user, kind]));
export async function getAccount(env: Cloudflare.Env, user: string, id?: string | null) {
  if (!id) return { env, id: user };
  if (!valid(id)) throw new Issue(400, '无效的账号。');
  const a = (await read<Account[]>(env, user, listKey, [])).value.find((x) => x.id === id);
  if (!a) throw new Issue(410, '此账号已从工作台中移除。');
  const key = await decrypt(env, user, listKey + id, a.sealed);
  return {
    id: user + '::' + id,
    env: {
      ...env,
      DB: env.DB,
      FSEO_API_KEY: key,
      SITE_BOOTSTRAP: '{}',
      SITE_VAULT_KEY: env.SITE_VAULT_KEY,
      profileRef: id,
      profileName: a.name,
    },
  };
}
export async function accounts(env: Cloudflare.Env, user: string, b: Item) {
  const current = await read<Account[]>(env, user, listKey, []);
  const list = () => ({ accounts: current.value.map(({ sealed, ...a }) => a), updated: current.updated });
  if (b.action === 'list') return list();
  if (b.confirmed !== true || b.updated !== current.updated)
    throw new Issue(409, '请加载最新的账号列表再确认。');
  if (b.action === 'add') {
    if (current.value.length >= 12) throw new Issue(400, '此工作台最多可额外连接 12 个账号。');
    const name = textArg(b.name, 80),
      key = textArg(b.token, 500);
    if (!/^fseo_[A-Za-z0-9_.-]{12,}$/.test(key)) throw new Issue(400, '请填写有效的 FuckSEO API Key。');
    if (key.toLowerCase().startsWith('scs_site_')) throw new Issue(400, '请使用数据提供方的 API Key。');
    if (key === env.FSEO_API_KEY || current.value.some((a) => a.name === name))
      throw new Issue(400, '账号已连接或名称重复。');
    for (const a of current.value)
      if ((await decrypt(env, user, listKey + a.id, a.sealed)) === key) throw new Issue(400, '账号已连接。');
    let data;
    try {
      data = await runTool({ ...env, FSEO_API_KEY: key }, 'list_sites', {});
    } catch (e) {
      throw new Issue(
        e instanceof Issue && e.status === 429 ? 429 : 400,
        '账号验证失败，请检查密钥或稍后再试。',
      );
    }
    if (!Array.isArray(data.sites)) throw new Issue(502, '无法读取该账号的站点。');
    const id = crypto.randomUUID(),
      sealed = await encrypt(env, user, listKey + id, key);
    current.value.push({ id, sealed, name, count: data.sites.length, added: Date.now() });
  } else if (b.action === 'remove' && current.value.some((a) => a.id === b.id)) {
    current.value = current.value.filter((a) => a.id !== b.id);
  } else throw new Issue(400, '无效操作。');
  current.updated = await put(env, user, listKey, current.value, current.updated);
  if (b.action === 'remove') await forgetReports(env, user + '::' + b.id).catch(() => {});
  return list();
}
