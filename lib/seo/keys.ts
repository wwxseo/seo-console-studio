import { version } from './version';
import { getAccount } from './accounts';
import { type Item, read, put, textArg } from './store';
import { tools, writes, Issue } from './provider';
import { randomSecret, toBase64 } from './seal';
import { maxApiKeys, maxApiKeyName } from './key-policy';
type Entry = {
  id: string;
  name: string;
  hash: string;
  hint: string;
  owner: string;
  profile: string;
  scope: 'read' | 'write';
  manageNotes?: boolean;
  created: number;
  kind: 'api' | 'mcp';
  until: number;
};
const base = '@workspace-keys',
  storage = 'private';
const prefix = 'scs_site_';
const digest = async (s: string) =>
  toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
function details(entries: Entry[], user: string, profile: string) {
  return entries
    .filter((k) => k.owner === user && k.profile === profile)
    .map(({ hash, owner, profile, ...k }) => k);
}
export async function manageKeys(env: Cloudflare.Env, user: string, b: Item) {
  const profile = env.profileRef || '';
  const current = await read<Entry[]>(env, base, storage, []);
  const list = () => ({ keys: details(current.value, user, profile), updated: current.updated });
  if (b.action === 'list') return list();
  if (b.confirmed !== true || b.updated !== current.updated)
    throw new Issue(409, '请重新读取密钥列表再确认。');
  let token = '';
  if (b.action === 'create') {
    if (!['read', 'write'].includes(b.scope) || !['api', 'mcp'].includes(b.kind))
      throw new Issue(400, '请检查密钥类型与权限。');
    if (b.scope === 'write' && b.writeConfirmed !== true)
      throw new Issue(403, '请先确认允许该应用读写账号。');
    const name = textArg(b.name, b.kind === 'api' ? maxApiKeyName : 80);
    if (
      current.value.length >= 100 ||
      (b.kind === 'api' && list().keys.filter((k) => k.kind === 'api').length >= maxApiKeys)
    )
      throw new Issue(400, '请先撤销不使用的密钥。');
    const ttl = b.days ?? 0;
    if (![0, 1, 7, 30, 90, 365].includes(ttl)) throw new Issue(400, '无效的有效期。');
    token = prefix + randomSecret();
    current.value.push({
      id: crypto.randomUUID(),
      hash: await digest(token),
      hint: prefix + '…' + token.slice(-4),
      name,
      owner: user,
      profile,
      created: Date.now(),
      scope: b.scope,
      manageNotes: b.kind === 'mcp' && b.scope === 'write' && b.manageNotes === true,
      kind: b.kind,
      until: ttl ? Date.now() + ttl * 86400000 : 0,
    });
  } else if (b.action === 'revoke') {
    if (!list().keys.some((k) => k.id === b.id)) throw new Issue(404, '密钥已撤销。');
    current.value = current.value.filter((k) => k.id !== b.id);
  } else throw new Issue(400, '无效的密钥操作。');
  current.updated = await put(env, base, storage, current.value, current.updated);
  return { ...list(), ...(token ? { token } : {}) };
}
export function usesLocalKey(req: Request) {
  return /^Bearer\s+scs_site_/i.test(req.headers.get('authorization') || '');
}
export async function serviceIdentity(req: Request, env: Cloudflare.Env, kind: 'api' | 'mcp', name: string) {
  const auth = req.headers.get('authorization')?.match(/^Bearer (scs_site_[A-Za-z0-9_-]{43})$/i);
  if (!auth) throw new Issue(401, '请提供本站创建的有效密钥。');
  const hash = await digest(auth[1]);
  const records = (await read<Entry[]>(env, base, storage, [])).value;
  const k = records.find((k) => k.hash === hash && k.kind === kind);
  if (!k || (k.until && k.until <= Date.now())) throw new Issue(401, '密钥无效、已撤销或已到期。');
  const actor = req.headers.get('x-workspace-user-id');
  if (actor && actor !== k.owner) throw new Issue(403, '请以密钥所有者的身份访问。');
  if (
    ['preview_note_change', 'apply_note_change'].includes(name) &&
    (kind !== 'mcp' || k.scope !== 'write' || !k.manageNotes)
  )
    throw new Issue(403, '请创建允许删除与合并私有笔记的 MCP 读写密钥。');
  if (k.scope !== 'write' && (writes.has(name) || name === 'record_note_review' || name === 'inspect_urls'))
    throw new Issue(403, '该密钥不允许写入或消耗 URL 检查配额。');
  return { ...await getAccount(env, k.owner, k.profile), scope:k.scope, manageNotes:!!k.manageNotes };
}
export const documentation = (origin: string, kind: string) => {
  const api = origin + '/api/v1';
  const auth = {
    type: 'bearer',
    header: 'Authorization: Bearer <your_api_key>',
    obtain_at: origin + '/app?tab=settings_general&section=api',
  };
  const notice =
    'Use a locally issued Bearer token with a matching scope. Never include API keys in URLs. Read-only tokens cannot submit changes or spend URL inspection quota.';
  if (kind === 'tools')
    return {
      version: 'v1',
      base_url: api,
      auth,
      access: notice,
      endpoint_pattern: 'POST /api/v1/tools/{tool_name}',
      docs: { mcp_markdown: api + '/mcp.md', mcp_catalog: api + '/mcp-tools', llms_txt: api + '/llms.txt', openapi: api + '/openapi.json' },
      tool_count: tools.length,
      tools,
    };
  if (kind === 'llms.txt')
    return [
      '# Search Console Studio · Private API v1',
      notice,
      'Full MCP documentation (separate MCP key): ' + api + '/mcp.md',
      'REST schema: ' + api + '/tools',
      'OpenAPI: ' + api + '/openapi.json',
      auth.header,
      'Content-Type: application/json',
      'Write requests can send an Idempotency-Key (12-100 letters, digits, period, underscore, dash). Confirm the specific change with the owner before writing.',
      ...tools.map((t) =>
        [
          '## ' + t.name,
          'POST ' + api + '/tools/' + t.name,
          t.description,
          JSON.stringify(t.inputSchema),
        ].join('\n'),
      ),
    ].join('\n\n');
  if (kind !== 'openapi.json') throw new Issue(404, '未找到该文档。');
  return {
    openapi: '3.1.0',
    info: { title: 'Search Console Studio · Private API', version, description: notice },
    servers: [{ url: origin }],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Site API Key' } },
    },
    paths: {
      '/api/v1/tools': {
        get: {
          operationId: 'listTools',
          summary: 'All tools and schemas',
          responses: { 200: { description: 'Tool catalog' } },
        },
      },
      ...Object.fromEntries(
        tools.map((t) => [
          '/api/v1/tools/' + t.name,
          {
            post: {
              operationId: t.name,
              summary: t.description.split('. ')[0],
              description: t.description,
              security: [{ bearerAuth: [] }],
              requestBody: { required: true, content: { 'application/json': { schema: t.inputSchema } } },
              responses: {
                200: { description: 'Tool result', content: { 'application/json': { schema: {} } } },
                400: { description: 'Invalid arguments' },
                401: { description: 'Invalid key' },
                403: { description: 'Access denied' },
                429: { description: 'Limit reached' },
              },
            },
          },
        ]),
      ),
    },
  };
};
