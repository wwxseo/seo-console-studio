// Never send billing credentials, subscription identifiers or invoices to Studio.
export function detectPlan(rows) {
  if (!Array.isArray(rows)) return 'unknown';
  let ambiguous = false;
  for (const sub of rows) {
    const plan = sub?.rate_plan;
    if (!plan || (!plan.id && !plan.public_name && !plan.name)) return 'unknown';
    const name = [plan.id, plan.public_name, plan.name]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ');
    const state = String(sub.state || '').toLowerCase();
    if (['expired', 'cancelled', 'canceled', 'terminated'].includes(state)) continue;
    if (/\benterprise\b/.test(name) || plan.is_contract) ambiguous = true;
    if (!/\bworkers?\b/.test(name)) continue;
    if (/\bfree\b/.test(name) && !plan.is_contract) continue;
    if (
      /\b(paid|bundled|unbound|standard)\b/.test(name) &&
      ['paid', 'active', 'trialing'].includes(state) &&
      !plan.is_contract
    )
      return 'paid';
    ambiguous = true;
  }
  return ambiguous ? 'unknown' : 'free';
}
export async function billing(env) {
  if (!env.CF_BILLING_TOKEN || !/^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID || '')) return 'missing';
  try {
    const res = await fetch(
      'https://api.cloudflare.com/client/v4/accounts/' + env.CF_ACCOUNT_ID + '/subscriptions',
      {
        headers: { Authorization: 'Bearer ' + env.CF_BILLING_TOKEN },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.status === 401 || res.status === 403) return 'denied';
    if (!res.ok) return 'error';
    const data = await res.json();
    if (data.success !== true || !Array.isArray(data.result)) return 'error';
    if (data.result_info?.total_pages > 1 || data.result_info?.total_count > data.result.length)
      return 'unknown';
    return detectPlan(data.result);
  } catch {
    return 'error';
  }
}
const enc = new TextEncoder();
async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(value)));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export async function call(env, action, body) {
  const url = new URL('/api/daily-run', env.STUDIO_ORIGIN);
  if (url.protocol !== 'https:' || !env.STUDIO_CRON_SECRET || env.STUDIO_CRON_SECRET.length < 40)
    throw Error('Configuration');
  const time = String(Date.now());
  const data = body ? JSON.stringify(body) : undefined;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(env.STUDIO_CRON_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    enc.encode(['studio-daily-v1', time, action, ...(data ? [data] : [])].join('\n')),
  );
  const response = await fetch(url, {
    method: 'POST',
    body: data,
    headers: {
      'X-Job-Time': time,
      'X-Job-Action': action,
      'X-Job-Mac': btoa(String.fromCharCode(...new Uint8Array(mac))),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(100000),
  });
  if (!response.ok) throw Error(response.status === 429 ? 'quota' : 'connection');
  return response.json();
}
export async function mirror(api, db, stats, budget = 9) {
  const manifest = await api({ op: 'manifest' });
  if (!manifest.parts?.length) throw Error('source');
  let checked = 0,
    changed = 0;
  // Stage immutable ciphertext. Only publish a manifest after every referenced block has been read back.
  const previous = await db
    .prepare('SELECT content FROM studio_manifest ORDER BY created DESC LIMIT 1')
    .first();
  const prior = new Set(previous ? JSON.parse(previous.content).parts.map((p) => p.version) : []);
  for (const p of manifest.parts) {
    const read = async () => {
      const list = await db
        .prepare('SELECT body,digest FROM studio_archive WHERE version=? ORDER BY part')
        .bind(p.version)
        .all();
      stats.rowsRead += list.results.length;
      if (!list.results.length) return false;
      const sealed = list.results.map((r) => r.body).join('');
      return (await hash(sealed)) === list.results[0].digest;
    };
    if (!(await read())) {
      if (--budget < 0) return { pending: true, checked, total: manifest.parts.length };
      const { sealed, digest } = await api({ op: 'block', table: p.table, version: p.version });
      if ((await hash(sealed)) !== digest) throw Error('backup');
      const stmts = [db.prepare('DELETE FROM studio_archive WHERE version=?').bind(p.version)];
      for (let i = 0; i < sealed.length; i += 700000)
        stmts.push(
          db
            .prepare('INSERT INTO studio_archive(version,part,body,digest) VALUES (?,?,?,?)')
            .bind(p.version, i / 700000, sealed.slice(i, i + 700000), digest),
        );
      await db.batch(stmts);
      stats.rowsWritten += stmts.length - 1;
      if (!(await read())) throw Error('backup');
    }
    if (!prior.has(p.version)) changed++;
    checked++;
  }
  if ((await api({ op: 'manifest' })).revision !== manifest.revision) throw Error('source');
  await db
    .prepare('INSERT OR REPLACE INTO studio_manifest(revision,created,content) VALUES(?,?,?)')
    .bind(manifest.revision, Date.now(), JSON.stringify(manifest))
    .run();
  const restored = await db
    .prepare('SELECT content FROM studio_manifest WHERE revision=?')
    .bind(manifest.revision)
    .first();
  if (restored?.content !== JSON.stringify(manifest)) throw Error('backup');
  await db.batch([
    db.prepare(
      'DELETE FROM studio_manifest WHERE revision NOT IN (SELECT revision FROM studio_manifest ORDER BY created DESC LIMIT 7)',
    ),
    db.prepare(
      "DELETE FROM studio_archive WHERE version NOT IN (SELECT json_extract(j.value,'$.version') FROM studio_manifest AS m,json_each(m.content,'$.parts') AS j)",
    ),
  ]);
  return { revision: manifest.revision, checked, changed };
}
async function database(db, stats) {
  const row = await db.prepare('SELECT count(*) AS blocks FROM studio_archive').all();
  const history = await db
    .prepare(
      "SELECT revision,created,json_extract(content,'$.counts') AS totals FROM studio_manifest ORDER BY created DESC LIMIT 7",
    )
    .all();
  const versions = history.results.map((r) => ({
    revision: r.revision,
    at: r.created,
    counts: JSON.parse(r.totals),
  }));
  return {
    ...stats,
    bytes: row.meta.size_after,
    blocks: row.results[0].blocks,
    versions,
    counts: versions[0]?.counts || {},
  };
}
export async function execute(event, env, request = (action, b) => call(env, action, b)) {
  const api = (b) => request('ops', b);
  const started = Date.now(),
    stats = { rowsRead: 0, rowsWritten: 0 };
  const r = {
    op: 'report',
    kind: event.cron === '0 1 * * *' ? 'daily' : event.cron === '10,25 1 * * *' ? 'mail' : 'heartbeat',
    sent: 0,
    ok: true,
  };
  try {
    if (r.kind === 'heartbeat') {
      const task = await api({ op: 'poll' });
      r.inventory = !!task.inventory;
      if (task.checkBilling) {
        r.billing = await billing(env);
        r.inventory = true;
      }
      if (task.task) {
        r.kind = task.task;
        r.ack = task.ack;
      }
    }
    if (r.kind === 'backup') {
      const result = await mirror(api, env.DB, stats);
      if (result.pending) {
        r.kind = 'heartbeat';
        Object.assign(r, result);
        delete r.ack;
      } else Object.assign(r, result);
    }
    if (r.kind === 'daily' || r.kind === 'mail') {
      try {
        for (let i = 0; i < 40; i++) {
          const m = await request('mail');
          r.sent += m.sent || 0;
          if (m.failed || (i === 39 && m.remaining)) {
            r.ok = false;
            r.reason = 'mail';
          }
          if (!m.remaining) break;
        }
      } catch {
        r.ok = false;
        r.reason = 'mail';
      }
    }
    if (r.kind === 'daily' || r.kind === 'retry') {
      let state = await request('status'),
        retry = false;
      const day = state.day;
      for (let i = 0; i < 45 && day === state.day; i++) {
        if (state.state === 'pending') {
          const n = state.remaining;
          state = await request('next');
          if (state.state === 'pending' && state.remaining >= n) break;
        } else if (state.retryable && !retry) {
          retry = true;
          state = await request('retry');
        } else break;
      }
      Object.assign(r, { complete: state.complete, failed: state.failed, warnings: state.warnings });
      if (
        day !== state.day ||
        state.state !== 'completed' ||
        !state.total ||
        state.complete !== state.total ||
        state.failed
      ) {
        r.ok = false;
        r.reason = 'collect';
      }
    }
  } catch (e) {
    r.ok = false;
    r.reason = ['backup', 'source', 'quota', 'connection'].includes(e.message)
      ? e.message
      : r.kind === 'backup'
        ? 'backup'
        : 'connection';
  }
  try {
    if (r.kind !== 'heartbeat' || r.pending || r.inventory || new Date().getUTCMinutes() < 5)
      r.database = await database(env.DB, stats);
  } catch {
    if (r.kind === 'backup') {
      r.ok = false;
      r.reason = 'backup';
    }
  }
  r.ms = Date.now() - started;
  await api(r);
  console.log(JSON.stringify({ kind: r.kind, ok: r.ok, ms: r.ms, checked: r.checked, changed: r.changed }));
  if (!r.ok) throw Error(r.reason);
  return r;
}
export default { scheduled: (event, env) => execute(event, env) };
