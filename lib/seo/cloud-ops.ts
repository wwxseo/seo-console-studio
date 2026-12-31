import { read, put, needDB, type Item } from './store';
import { encrypt, decrypt } from './accounts';
import { toBase64 } from './seal';
import { sendGmail } from './gmail';
import { Issue } from './provider';
import { refreshSearchHistory } from './refresh';
import { gzipSync } from 'fflate';
const tables = ['search_days', 'search_runs', 'search_windows'];
const key = '@cloud-ops:v1',
  jobKey = '@cloud-request:v1';
const enc = new TextEncoder();
const hash = async (v: any) =>
  toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(v)))));
export const cloudTools = ['get_cloudflare_status', 'get_cloudflare_runs', 'get_cloudflare_backup'].map(
  (name, i) => ({
    name,
    description: [
      '读取工作台定时采集、Gmail 提醒及 D1 备份状态',
      '读取最近的 Cloudflare 定时任务执行记录',
      '读取 D1 备份一致性、容量和读写统计',
    ][i],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  }),
);
async function pages(env: Cloudflare.Env, id: string, table: string) {
  if (!tables.includes(table)) throw new Issue(400, '不支持的备份范围');
  const col = table === 'search_runs' ? 'finished' : 'collected';
  const len =
    table === 'search_windows'
      ? 'length(payload)'
      : table === 'search_runs'
        ? 'length(detail)'
        : 'length(extra)';
  const { results } = await needDB(env)
    .prepare(
      'SELECT rowid AS n,' +
        col +
        ' AS v,' +
        len +
        ' AS size FROM ' +
        table +
        ' WHERE owner=? ORDER BY rowid',
    )
    .bind(id)
    .all<{ n: number; v: number; size: number }>();
  const parts: Item[] = [];
  let group: typeof results = [],
    size = 0;
  const flush = async () => {
    if (group.length)
      parts.push({
        table,
        first: group[0].n,
        last: group[group.length - 1].n,
        count: group.length,
        version: await hash([id, table, group]),
      });
    group = [];
    size = 0;
  };
  for (const row of results) {
    if (group.length && (group.length >= 600 || size + row.size > 3300000)) await flush();
    group.push(row);
    size += row.size + 450;
  }
  await flush();
  return parts;
}
export async function manifest(env: Cloudflare.Env, id: string) {
  const parts = (await Promise.all(tables.map((t) => pages(env, id, t)))).flat();
  return {
    parts,
    revision: await hash(parts),
    counts: Object.fromEntries(
      tables.map((t) => [t, parts.filter((x) => x.table === t).reduce((a, b) => a + b.count, 0)]),
    ),
  };
}
async function block(env: Cloudflare.Env, id: string, p: Item) {
  if (!tables.includes(p.table)) throw Error();
  const page = (await pages(env, id, p.table)).find((x) => x.version === p.version);
  if (!page) throw Error();
  const rows = (
    await needDB(env)
      .prepare('SELECT * FROM ' + page.table + ' WHERE owner=? AND rowid BETWEEN ? AND ? ORDER BY rowid')
      .bind(id, page.first, page.last)
      .all()
  ).results;
  if (rows.length !== page.count) throw Error();
  const body = toBase64(gzipSync(enc.encode(JSON.stringify(rows)), { level: 1 }));
  const sealed = await encrypt(env, id, 'backup:' + page.version, body);
  return { sealed, digest: await hash(sealed) };
}
const num = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
export async function cloudView(env: Cloudflare.Env, id: string, action = 'status') {
  if (id.includes('::') || env.profileRef) throw new Issue(403, '只允许主账号使用。');
  const info = (await read<Item>(env, id, key, {})).value;
  const job = await read<Item>(env, id, jobKey, {});
  const pending = job.updated > (info.ack || 0) ? job.value.action : null;
  if (action === 'backup' || action === 'retry') {
    if (pending) throw new Issue(409, '已有任务在等待执行。');
    if (!info.heartbeat || Date.now() - info.heartbeat > 1800000)
      throw new Issue(409, '尚未收到 Worker 心跳，请检查连接。');
    await put(env, id, jobKey, { action }, job.updated);
    return { queued: true };
  }
  const sender = await read<Item>(env, id, '@outgoing-mail', {});
  const gmail = !!sender.value.sealed && sender.value.provider === 'gmail';
  const current = await refreshSearchHistory(env, id, { action: 'status' });
  // A pending send is recorded before the Worker posts its final result. Never expose sender details.
  const sending = gmail
    ? await needDB(env)
        .prepare('SELECT updated FROM preferences WHERE user_id=? AND pref_key GLOB ? AND value=? ORDER BY updated DESC LIMIT 1')
        .bind(id, '@cloud-alert:' + current.day + ':*', JSON.stringify('pending'))
        .first<{ updated: number }>()
    : null;
  const sync = info.backup ? await manifest(env, id) : null;
  const backup = info.backup
    ? { ...info.backup, consistent: sync?.revision === info.backup.revision, source: sync?.counts }
    : null;
  return {
    heartbeat: info.heartbeat || 0,
    io: info.io,
    samples: info.samples || [],
    versions: info.versions || [],
    staging: info.staging || null,
    operations: info.operations || [],
    backup,
    current,
    gmail,
    sendingAt: sending?.updated || 0,
    pending,
    alert: info.alert || null,
    database: info.database || null,
    capacity: capacity(info),
  };
}
// Standard single-database limits, in decimal bytes. Exclude incomplete samples and use elapsed calendar days.
export function capacity(state: Item, now = Date.now()) {
  const billing = state.billing || {};
  const fresh = now - num(billing.at) < 86400000;
  const plan = fresh ? billing.plan : 'stale';
  const limit = plan === 'paid' ? 10000000000 : plan === 'free' ? 500000000 : 0;
  const bytes = num(state.database?.bytes);
  const remaining = limit && bytes ? Math.max(0, limit - bytes) : null;
  const samples = (state.samples || []).filter(
    (p: Item) =>
      num(p.bytes) &&
      Number.isFinite(Date.parse(p.day)) &&
      Date.parse(p.day) >= now + 28800000 - 30 * 86400000,
  );
  const n = samples.length;
  const elapsed = n ? (Date.parse(samples[0].day) - Date.parse(samples[n - 1].day)) / 86400000 : 0;
  const perDay = n >= 3 && elapsed >= 2 ? (samples[0].bytes - samples[n - 1].bytes) / elapsed : null;
  const days =
    remaining === 0
      ? 0
      : remaining !== null && perDay !== null && perDay > 0
        ? Math.ceil(remaining / perDay)
        : null;
  const percent = limit && bytes ? (100 * bytes) / limit : null;
  const level = [95, 85, 70].find((x) => percent !== null && percent >= x) || 0;
  return {
    plan: billing.at ? plan : 'missing',
    checked: billing.at || 0,
    limit,
    remaining,
    percent,
    days,
    perDay,
    level,
    observations: n,
    notice: state.capacityNotice || null,
  };
}
async function monitorCapacity(env: Cloudflare.Env, id: string, state: Item, day: string, now: number) {
  const q = capacity(state, now);
  if (q.percent === null) return;
  const previous = state.capacityNotice;
  if (q.level === 0) {
    delete state.capacityNotice;
    return;
  }
  if (
    previous?.level === q.level &&
    previous?.limit === q.limit &&
    (previous.status === 'sent' || previous.day === day)
  )
    return;
  if (previous?.level > q.level && previous.status === 'sent' && previous.limit === q.limit) {
    state.capacityNotice = { ...previous, level: q.level };
    return;
  }
  const message =
    'D1 数据库已使用 ' +
    q.percent.toFixed(2) +
    '%，达到 ' +
    q.level +
    '% 预警线。剩余 ' +
    ((q.remaining || 0) / 1000000).toFixed(2) +
    ' MB。' +
    (q.days === null ? '暂无可靠的用尽日期。' : '按近期净增长估算，约剩 ' + q.days + ' 天。');
  const status = await alertOwner(env, id, day, 'capacity-' + q.level, message);
  state.capacityNotice = { day, at: now, level: q.level, limit: q.limit, status };
}
async function alertOwner(env: Cloudflare.Env, id: string, day: string, kind: string, capacityMessage = '') {
  const token = '@cloud-alert:' + day + ':' + kind;
  const guard = await read<string>(env, id, token, '');
  if (guard.updated) return guard.value;
  const sender = (await read<Item>(env, id, '@outgoing-mail', {})).value;
  if (!env.SITE_OWNER_EMAIL || sender.provider !== 'gmail' || !sender.sealed) return 'unavailable';
  const stamp = await put(env, id, token, 'pending', 0);
  let result = 'failed';
  try {
    const grant = await decrypt(env, id, '@outgoing-mail', sender.sealed);
    const issue = capacityMessage
      ? 'D1 容量预警 ' + kind.slice(9) + '%'
      : kind === 'backup'
        ? '搜索历史备份未通过校验'
        : kind === 'mail'
          ? '定时邮件检查失败'
          : '定时采集未全部完成';
    await sendGmail(
      grant,
      sender.from,
      env.SITE_OWNER_EMAIL,
      'Search Console Studio · ' + issue + ' · ' + day,
      (capacityMessage || issue) + '。请打开工作台的 Cloudflare 管理中心查看任务记录并核对数据。',
      crypto.randomUUID(),
    );
    result = 'sent';
  } catch {}
  await put(env, id, token, result, stamp);
  return result;
}
// Only reached from the signed Worker endpoint. No arbitrary SQL, recipients or URLs.
function nowReady(s: Item) {
  return !s.failedBackup || Date.now() - s.failedBackup > 1800000;
}
export async function cloudJob(env: Cloudflare.Env, id: string, b: Item) {
  if (b.op === 'manifest') return manifest(env, id);
  if (b.op === 'block') return block(env, id, b);
  const rec = await read<Item>(env, id, key, {});
  const state = rec.value;
  if (b.op === 'poll') {
    const job = await read<Item>(env, id, jobKey, {});
    const day = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
    if (job.updated > (state.ack || 0)) return { task: job.value.action, ack: job.updated };
    return {
      inventory: !state.versions,
      checkBilling:
        !state.billing ||
        Date.now() - state.billing.at >= (['paid', 'free'].includes(state.billing.plan) ? 21600000 : 300000),
      task:
        state.backup?.day !== day &&
        nowReady(state) &&
        ((new Date().getUTCHours() >= 1 && new Date().getUTCHours() < 16) || !state.backup)
          ? 'backup'
          : null,
    };
  }
  if (b.op !== 'report') throw Error();
  const now = Date.now();
  const day = new Date(now + 28800000).toISOString().slice(0, 10);
  const kind = String(b.kind);
  if (!['heartbeat', 'backup', 'mail', 'daily', 'retry'].includes(kind)) throw Error();
  state.heartbeat = now;
  if (['free', 'paid', 'denied', 'missing', 'unknown', 'error'].includes(b.billing))
    state.billing = { at: now, plan: b.billing };

  if (b.database)
    state.database = {
      bytes: num(b.database.bytes),
      counts: tables.map((t) => num(b.database.counts?.[t])),
      blocks: num(b.database.blocks),
      rowsRead: num(b.database.rowsRead),
      rowsWritten: num(b.database.rowsWritten),
    };
  if (b.database) {
    if (Array.isArray(b.database.versions))
      state.versions = b.database.versions
        .slice(0, 7)
        .filter((v: Item) => /^[a-zA-Z0-9_-]{43}$/.test(v.revision) && num(v.at))
        .map((v: Item) => ({
          revision: v.revision,
          at: v.at,
          counts: Object.fromEntries(tables.map((k) => [k, num(v.counts?.[k])])),
        }));
    if (b.pending) state.staging = { checked: num(b.checked), total: num(b.total) };

    const samples = state.samples || [];
    const sample = samples[0]?.day === day ? samples.shift() : { day, read: 0, written: 0 };
    sample.bytes = state.database.bytes;
    if (state.versions?.length)
      sample.total = state.database.counts.reduce((a: number, b: number) => a + b, 0);
    sample.read += state.database.rowsRead;
    sample.written += state.database.rowsWritten;
    state.samples = [sample, ...samples].slice(0, 30);
    if (kind === 'backup' || b.pending) {
      const io = state.partial || { rowsRead: 0, rowsWritten: 0 };
      io.rowsRead += state.database.rowsRead;
      io.rowsWritten += state.database.rowsWritten;
      state.partial = io;
    }
  }
  if (kind === 'backup') {
    // Failure reports can omit database metrics even after an earlier partial backup.
    state.staging = false;
    state.failedBackup = b.ok ? 0 : now;
  }
  if (kind !== 'heartbeat') {
    const event = {
      ...(kind === 'backup' && b.ok ? { changed: num(b.changed) } : {}),
      kind,
      at: now,
      ms: num(b.ms),
      ok: b.ok === true,
      complete: num(b.complete),
      failed: num(b.failed),
      warnings: num(b.warnings),
      sent: num(b.sent),
      reason: ['backup', 'mail', 'collect', 'source', 'connection', 'quota'].includes(b.reason)
        ? b.reason
        : '',
    };
    if (kind === 'backup' && event.ok) {
      const live = await manifest(env, id);
      if (live.revision !== b.revision || !live.parts.length || b.checked !== live.parts.length)
        throw Error();
      state.io = state.partial;
      delete state.partial;
      state.backup = {
        at: now,
        day,
        revision: live.revision,
        counts: live.counts,
        total: live.parts.length,
        checked: b.checked,
        changed: num(b.changed),
      };
    }
    state.operations = [event, ...(state.operations || [])].slice(0, 240);
    if (!event.ok)
      state.alert = {
        at: now,
        status: await alertOwner(
          env,
          id,
          day,
          event.reason === 'mail' ? 'mail' : kind === 'backup' ? 'backup' : 'daily',
        ),
      };
    if (b.ack) state.ack = Math.max(state.ack || 0, num(b.ack));
  }
  if (b.database && num(b.database.bytes)) await monitorCapacity(env, id, state, day, now);
  await put(env, id, key, state, rec.updated);
  return { ok: true };
}
