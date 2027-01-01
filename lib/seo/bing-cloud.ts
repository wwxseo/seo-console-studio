import { Issue } from './provider';
import { read, put, type Item } from './store';
import { boundSecret } from './connections';
import { registry } from './source-router';

type Job = {
  site: string;
  host: string;
  state: string;
  due: number;
  expires?: number;
  next?: number;
  checked?: number;
  completed?: number;
  imported?: number;
  days?: number;
  skipped?: number;
  binding?: string;
};
const jobsKey = '@bing:cloud:v1',
  min = 60000;
const utf = new TextEncoder();
const hex = async (text: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', utf.encode(text))), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
const owner = (env: Cloudflare.Env, user: string) =>
  !env.profileRef && !user.includes('::') && user !== 'demo';
const eligible = (env: Cloudflare.Env, user: string, host: string) =>
  owner(env, user) &&
  !!(env as any).BING_CLOUD_KEY &&
  /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/$/.test(host) &&
  /^https:\/\/[a-z0-9.-]+\/v1$/.test((env as any).BING_CLOUD_URL || '');
const list = (env: Cloudflare.Env, user: string) => read<Job[]>(env, user, jobsKey, []);
const view = (job?: Job) => {
  if (!job) return { state: 'off' };
  const { binding, ...rest } = job;
  return {
    ...rest,
    state: job.state === 'authorizing' && (job.expires || 0) < Date.now() ? 'expired' : job.state,
  };
};
export async function cloudStatus(env: Cloudflare.Env, user: string, site: string, host: string) {
  if (!eligible(env, user, host)) return null;
  return view((await list(env, user)).value.find((j) => j.site === site && j.host === host));
}
export async function remote(
  env: Cloudflare.Env,
  user: string,
  site: string,
  host: string,
  op: string,
  extra: Item = {},
) {
  if (!eligible(env, user, host)) throw new Issue(403, '云端采集暂不可用。');
  const id = await hex(JSON.stringify([user, site, host]));
  const time = String(Date.now()),
    body = JSON.stringify({ ...extra, id, op, site: host });
  const key = await crypto.subtle.importKey(
    'raw',
    utf.encode((env as any).BING_CLOUD_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = btoa(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.sign('HMAC', key, utf.encode(time + '\n' + body))),
    ),
  );
  const r = await fetch((env as any).BING_CLOUD_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-studio-time': time, 'x-studio-mac': signature },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(op === 'inspect' ? 65000 : 48000),
  });
  if (!r.ok)
    throw new Issue(
      r.status === 409 ? 409 : 502,
      r.status === 409 ? '云端采集进行中，请稍后刷新。' : '云端采集暂不可用。',
    );
  return (await r.json()) as Item;
}
type Commit = (input: Item) => Promise<Item>;
export async function manageCloud(
  env: Cloudflare.Env,
  user: string,
  site: string,
  host: string,
  op: string,
  commit: Commit,
) {
  if (!eligible(env, user, host) || !['start', 'finish', 'disconnect', 'read', 'run'].includes(op))
    throw new Issue(403, '不支持此操作。');
  const binding = await boundSecret(env, user, site, 'bing');
  if (
    !binding?.sites?.includes(host) ||
    !(await registry(env, user)).value.entries.some((e) => e.site === site)
  )
    throw new Issue(403, '请先连接 Bing Webmaster。');
  const saved = await list(env, user),
    jobs = saved.value;
  let j = jobs.find((v) => v.site === site && v.host === host);
  if (!j) {
    if (op !== 'start' || jobs.length >= 50) throw new Issue(400, '请先连接云端浏览器。');
    j = { site, host, state: 'off', due: 0 };
    jobs.push(j);
  }
  const fp = await hex(binding.token);
  if (op !== 'start' && op !== 'disconnect' && j.binding !== fp)
    throw new Issue(403, '请重新连接云端浏览器。');
  if (op === 'start' && j.expires && Date.now() < j.expires - 4 * min) throw new Issue(429, '请稍后重试。');
  if (op === 'run' && j.state === 'queued') throw new Issue(409, '云端采集进行中，请稍后刷新。');
  const data = await remote(env, user, site, host, op, { after: j.completed || 0 });
  let url: string | undefined;
  if (op === 'disconnect') jobs.splice(jobs.indexOf(j), 1);
  else if (op === 'start') {
    if (!/^https:\/\/live\.browser\.run\//.test(data.url)) throw new Issue(502, '云端采集暂不可用。');
    j.binding = fp;
    j.state = 'authorizing';
    j.expires = data.expires;
    j.due = 0;
    url = data.url;
  } else if (data.state === 'waiting') throw new Issue(409, '请先在云端窗口完成 Bing 登录，并打开搜索性能。');
  else {
    j.state = data.state;
    j.next = data.next;
    j.checked = Date.now();
    delete j.expires;
    j.due = ['login', 'expired', 'off'].includes(data.state)
      ? 0
      : Date.now() + (data.state === 'queued' ? min : 15 * min);
    if (data.files && data.completed > (j.completed || 0)) {
      try {
        const snap = await commit({ kind: 'sync', site_url: site, bing_site: host, files: data.files });
        j.imported = snap.checked;
        j.days = snap.count;
        j.skipped = snap.skipped.length;
        j.completed = data.completed;
      } catch {
        j.state = 'mismatch';
        j.due = Date.now() + 60 * min;
      }
    }
  }
  await put(env, user, jobsKey, jobs, saved.updated);
  return { ...view(op === 'disconnect' ? undefined : j), url };
}
export async function runBingCloud(env: Cloudflare.Env, user: string, commit: Commit) {
  if (!owner(env, user) || !(env as any).BING_CLOUD_KEY) return;
  const saved = await list(env, user);
  const j = saved.value.filter((v) => v.due && v.due <= Date.now()).sort((a, b) => a.due - b.due)[0];
  if (!j) return;
  try {
    await manageCloud(env, user, j.site, j.host, 'read', commit);
  } catch (e) {
    j.state = e instanceof Issue && e.status === 403 ? 'login' : 'unavailable';
    j.due = j.state === 'login' ? 0 : Date.now() + 15 * min;
    j.checked = Date.now();
    await put(env, user, jobsKey, saved.value, saved.updated);
  }
}
