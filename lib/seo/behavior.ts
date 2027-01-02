import { cleanEvent } from './replay-safe';
import { decrypt, encrypt } from './accounts';
import { dateAt, needDB, put, read, type Item } from './store';
import { Issue } from './provider';

type Env = Cloudflare.Env;
const id = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{10,64}$/.test(s);
const int = (n: any, max: number, min = 0) => Number.isInteger(n) && n >= min && n <= max;
const prefix = (site: string, day: string) => '@behavior:' + day + ':' + encodeURIComponent(site) + ':';
const cdn =
  /^\d{4}\/\d{4}\/\d{4}\/(?:files|articles|products|collections|t\/\d+\/assets)\/[\w.%+-]{1,160}\.(?:webp|png|jpe?g|avif|gif)$/i;
function box(a: any) {
  if (
    !Array.isArray(a) ||
    (a.length !== 7 && a.length !== 9) ||
    !a.slice(7).every((c) => typeof c === 'string' && /^(?:#[a-f0-9]{6})?$/.test(c))
  )
    return false;
  const [kind, x, y, w, h, font, text] = a;
  return (
    int(kind, 4) &&
    int(x, 8192) &&
    int(y, 150000) &&
    int(w, 8192) &&
    int(h, 150000) &&
    int(font, 100) &&
    typeof text === 'string' &&
    text.length <= 220 &&
    (kind === 1
      ? cdn.test(text) && !text.includes('..') && !/%2f|%5c|%2e/i.test(text)
      : !/[<>@]|\d[\d ()+-]{7,}\d|https?:\/\/|password/i.test(text))
  );
}

function validSignals(s: any, n: number, sampled: boolean) {
  const indices = (list: any, max: number) =>
    Array.isArray(list) &&
    list.length <= max &&
    new Set(list).size === list.length &&
    list.every((i) => int(i, max - 1));
  return (
    (s?.v === 1 || s?.v === 2) &&
    typeof s.light === 'boolean' &&
    Object.keys(s).every((k) =>
      ['v', 'light', 'heights', 'rage', 'dead', 'moves', 'fields', 'submitted'].includes(k),
    ) &&
    (s.heights === undefined ||
      (Array.isArray(s.heights) &&
        s.heights.length === n &&
        s.heights.every((h: any) => int(h, 150000, 1)))) &&
    indices(s.rage, n) &&
    s.rage.every((i: number) => i >= 2) &&
    indices(s.dead, n) &&
    (!s.light || !s.dead.length) &&
    indices(s.submitted, 64) &&
    Array.isArray(s.moves) &&
    s.moves.length <= (sampled && !s.light ? 96 : 0) &&
    s.moves.every((p: any) => Array.isArray(p) && p.length === 2 && p.every((c) => int(c, 1000))) &&
    Array.isArray(s.fields) &&
    s.fields.length <= 24 &&
    s.fields.every(
      (p: any) =>
        Array.isArray(p) &&
        (s.v === 1 ? p.length === 7 : p.length >= 7 && p.length <= 9) &&
        p.slice(0, 7).every((v, i) => int(v, [63, 127, s.v === 1 ? 6 : 12, 255, 1800000, 255, 65535][i])) &&
        (p.length < 8 || int(p[7], 63)) &&
        (p.length < 9 || (typeof p[8] === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(p[8]) &&
          !/email|phone|pass|token|secret|name|addr|user|cust|card/.test(p[8]))),
    ) &&
    new Set(s.fields.map((p: number[]) => p[0] + ':' + p[1])).size === s.fields.length
  );
}
export function validateBehavior(b: Item) {
  if (
    (b.revision !== undefined && !int(b.revision, 4294967295)) ||
    !id(b.sid) ||
    !id(b.pid) ||
    b.consent !== true ||
    !int(b.seq, b.signals ? 56 : 36, 1) ||
    !int(b.ms, 1800000) ||
    !int(b.w, 8192, 1) ||
    !int(b.v, 8192, 1) ||
    !int(b.h, 150000, b.v) ||
    !int(b.depth, 1000) ||
    typeof b.path !== 'string' ||
    b.path.length > 240 ||
    b.path.includes('..') ||
    !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?(?:(?:products|collections|blogs|pages)\/[\p{L}\p{N}_./-]+)?$/iu.test(
      b.path,
    )
  )
    return false;
  const { layout, events, clicks, updates } = b;
  if (
    !Array.isArray(clicks) ||
    clicks.length > 90 ||
    !clicks.every((a) => Array.isArray(a) && a.length === 2 && a.every((n) => int(n, 1000)))
  )
    return false;
  if (
    !Array.isArray(layout) ||
    layout.length > 220 ||
    !layout.every(box) ||
    !Array.isArray(updates) ||
    updates.length > 2 ||
    !updates.every(
      (u) =>
        Array.isArray(u) &&
        u.length === 2 &&
        int(u[0], b.ms) &&
        Array.isArray(u[1]) &&
        u[1].every(
          (a: any) => Array.isArray(a) && a.length === 2 && int(a[0], layout.length - 1) && box(a[1]),
        ),
    )
  )
    return false;
  if (
    !Array.isArray(events) ||
    events.length > 480 ||
    !events.every(
      (a, i) =>
        Array.isArray(a) &&
        a.length === 4 &&
        int(a[0], b.ms, i ? events[i - 1][0] : 0) &&
        int(a[1], 2) &&
        int(a[2], 8192) &&
        int(a[3], 150000),
    )
  )
    return false;
  const sampled = [...b.sid].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0) % 5 === 0;

  if (b.signals !== undefined && (b.format !== 2 || !validSignals(b.signals, clicks.length, sampled)))
    return false;
  if (b.ended !== undefined && typeof b.ended !== 'boolean') return false;
  if (b.format === 2) {
    if (
      (b.capture !== undefined &&
        (![
          'out',
          'unsupported',
          'network',
          'device',
          'pending',
          'large',
          'error',
          'started',
          'ready',
          'oversize',
          'encode',
        ].includes(b.capture) ||
          (b.capture === 'out') === sampled)) ||
      (b.limited !== undefined && typeof b.limited !== 'boolean') ||
      layout.length ||
      updates.length ||
      events.length ||
      !Array.isArray(b.targets) ||
      b.targets.length !== clicks.length
    )
      return false;
    if (
      !b.targets.every(
        (t: any) =>
          Array.isArray(t) &&
          t.length === 6 &&
          typeof t[0] === 'string' &&
          /^[0-9a-f]{8}$/.test(t[0]) &&
          typeof t[1] === 'string' &&
          t[1].length <= 52 &&
          !/[<>@]|\d[\d ()+-]{6,}\d|https?:|password|token/i.test(t[1]) &&
          int(t[2], 2) &&
          int(t[3], 1000) &&
          int(t[4], 1000) &&
          int(t[5], 1),
      )
    )
      return false;
    if (
      !sampled &&
      (b.rr !== undefined || b.changes !== undefined || b.tail !== undefined || b.cdn !== undefined)
    )
      return false;
    const gzip = (x: any, max: number) =>
      typeof x === 'string' &&
      x.length <= max &&
      x.length >= 24 &&
      x.length % 4 === 0 &&
      /^H4sI[A-Za-z0-9+/]+={0,2}$/.test(x);
    if (
      b.rr !== undefined &&
      (!gzip(b.rr, 390000) || typeof b.cdn !== 'string' || !/^\d{4}\/\d{4}\/\d{4}$/.test(b.cdn))
    )
      return false;
    if (b.changes !== undefined && b.changes !== '' && !gzip(b.changes, 34000)) return false;
    if (
      b.tail !== undefined &&
      (!Array.isArray(b.tail) ||
        b.tail.length > 250 ||
        JSON.stringify(b.tail).length > 14500 ||
        !b.tail.every((e: any) => e?.type === 3))
    )
      return false;
    return true;
  }
  if (
    b.rr !== undefined ||
    b.changes !== undefined ||
    b.cdn !== undefined ||
    b.tail !== undefined ||
    b.targets !== undefined
  )
    return false;
  return sampled || !(events.length || layout.length || updates.length);
}

// Limit reads to 15 Shanghai calendar dates even before the physical purge runs.
export async function purgeBehavior(env: Env, user: string) {
  const db = needDB(env);
  const old = await db
    .prepare('SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>=? AND pref_key<? LIMIT 12')
    .bind(user, '@behavior:', '@behavior:' + dateAt(-14) + ':')
    .all<{ pref_key: string; value: string }>();
  if (!old.results.length) return;
  const doomed = old.results;
  if (env.BUCKET) {
    const blobs = await Promise.all(
      doomed.map(async (row) => (await decrypt(env, user, row.pref_key, JSON.parse(row.value))).blob),
    );
    const keys = blobs.filter(Boolean);
    if (keys.length) await env.BUCKET.delete(keys);
  }
  await db.batch(
    doomed.flatMap((row) =>
      [row.pref_key, '@frame:' + row.pref_key].map((k) =>
        db.prepare('DELETE FROM preferences WHERE user_id=? AND pref_key=?').bind(user, k),
      ),
    ),
  );
}
export async function ingestBehavior(env: Env, user: string, site: string, b: Item) {
  if (!validateBehavior(b)) return;
  // Two uploads can overlap when the visitor closes a tab during the first snapshot.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await persistBehavior(env, user, site, b);
    } catch (e) {
      if (!(e instanceof Issue && e.status === 409) || attempt === 2) throw e;
    }
  }
}
async function persistBehavior(env: Env, user: string, site: string, b: Item) {
  const day = dateAt(),
    key = prefix(site, day) + b.sid + ':' + b.pid;
  // Installation and Origin have already been verified. Require a matching recent visit.
  const visitKey = '@visits:' + encodeURIComponent(site) + ':' + day + ':' + b.sid;
  // The first visit POST can still be in flight. Only retry a validated early
  // snapshot on the server. Never create a visit from a recording.
  let session: Item | undefined, page: Item | undefined;
  const delays = b.rr && b.seq <= 3 && b.ms <= 10000 ? [0, 80, 220] : [0];
  for (const delay of delays) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const visit = (await read(env, user, visitKey, '')).value;
    if (!visit) continue;
    session = await decrypt(env, user, visitKey, visit);
    if (!session || session.automatedClient) return;
    page = session.pages.find((p: Item) => p.id === b.pid);
    if (page) break;
  }
  if (!session || !page || page.path !== b.path || Date.now() - page.at > 1860000) return;
  const current = await read(env, user, key, '');
  const old = current.value ? await decrypt(env, user, key, current.value) : null;
  if (old && old.seq >= b.seq) {
    if (old.rrweb || !b.rr || old.format !== 2 || old.revision !== b.revision || old.path !== b.path) return;
    // Late initial snapshot. Keep the latest counters and any cumulative end patch.
    b = { ...b, ...old, capture: 'ready', limited: !old.pending || old.pending.limited, ...old.pending };
  }
  const { sid, pid, path, w, h, v, ms, depth, seq, clicks, layout, updates, events } = b;
  if (old && (old.format === 2) !== (b.format === 2)) return;
  const rrweb = b.format === 2 && !!(b.rr || old?.rrweb);
  const replay = rrweb || !!(layout.length && events.length);
  let recording: Item = { layout, events, updates };
  if (rrweb) {
    if (!b.rr) {
      const stored = old.blob
        ? await (await env.BUCKET?.get(old.blob))?.text()
        : (await read(env, user, '@frame:' + key, '')).value;
      if (!stored) throw new Issue(409, '请重试');
      recording = await decrypt(env, user, '@frame:' + key, stored);
    } else {
      recording.rr = b.rr;
      recording.cdn = b.cdn;
    }
    // The compressed prefix is cumulative. A small final uncompressed suffix survives pagehide.
    if (b.changes !== undefined) recording.changes = b.changes;
    if (b.tail !== undefined)
      recording.tail = b.tail.map((e: any) => cleanEvent(e, recording.cdn)).filter(Boolean);
    else if (b.changes !== undefined) recording.tail = [];
    recording.limited = !!(b.limited || recording.limited);
  }
  const row: Item = {
    sid,
    pid,
    path,
    w,
    h,
    v,
    ms,
    depth,
    seq,
    clicks,
    ...(b.format === 2
      ? {
          format: 2,
          targets: b.targets,
          ...(b.signals ? { signals: b.signals, updatedAt: Date.now(), ended: !!b.ended } : {}),
          ...(b.revision !== undefined ? { revision: b.revision } : {}),
          rrweb,
          ...(b.capture ? { capture: b.capture } : {}),
          ...(rrweb
            ? {
                limited: recording.limited,
                encodedBytes: recording.rr.length + (recording.changes?.length || 0),
              }
            : {}),
        }
      : {}),
    at: page.at,
    source: session.source,
    device: session.device,
    country: session.country || '',
    replay,
  };
  // Hold a validated final patch in the encrypted index only until the delayed base arrives.
  if (
    !rrweb &&
    b.capture === 'ready' &&
    b.format === 2 &&
    (b.changes !== undefined || b.tail !== undefined)
  ) {
    row.pending = {
      changes: b.changes || '',
      tail: (b.tail || []).map((e: any) => cleanEvent(e, '0000/0000/0000')).filter(Boolean),
      limited: !!b.limited,
    };
  }
  let frame = '';
  if (replay) {
    frame = await encrypt(env, user, '@frame:' + key, recording);
    if (env.BUCKET) {
      row.blob = 'behavior/' + day + '/' + crypto.randomUUID();
      await env.BUCKET.put(row.blob, frame);
    }
  }
  try {
    const sealed = await encrypt(env, user, key, row);
    if (!env.BUCKET && frame) {
      // Keep the frame and index atomic under cumulative retries on self-hosted SQLite.
      const db = needDB(env);
      const saved = Math.max(current.updated + 1, Date.now());
      const up =
        'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES(?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value,updated=excluded.updated WHERE preferences.updated=?';
      const result = await db.batch([
        db.prepare(up).bind(user, key, JSON.stringify(sealed), saved, current.updated),
        db
          .prepare(
            'INSERT INTO preferences(user_id,pref_key,value,updated) SELECT ?,?,?,? WHERE changes()=1 ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value,updated=excluded.updated',
          )
          .bind(user, '@frame:' + key, JSON.stringify(frame), saved),
      ]);
      if (!result[0].meta.changes) throw new Issue(409, '请重试');
    } else await put(env, user, key, sealed, current.updated);
  } catch (error) {
    if (row.blob) await env.BUCKET?.delete(row.blob);
    throw error;
  }
  if (old?.blob) await env.BUCKET?.delete(old.blob);
  if (!old) await purgeBehavior(env, user);
}
export async function behaviorReport(
  env: Env,
  user: string,
  site: string,
  day: string,
  b: Item,
  enabled: boolean,
  readOnly = false,
) {
  if (day < dateAt(-14) || day > dateAt()) throw new Issue(400, '请选择最近 15 天内的日期。');
  const start = prefix(site, day);
  if (b.action === 'replay') {
    if (!id(b.sid) || !id(b.pid)) throw new Issue(400, '无效的录像编号。');
    const key = start + b.sid + ':' + b.pid;
    const value = (await read(env, user, key, '')).value;
    const row = value ? await decrypt(env, user, key, value) : null;
    if (b.afterSeq !== undefined) {
      if (!int(b.afterSeq, 56, 1) || !enabled || !row?.rrweb || !row?.signals)
        throw new Issue(400, '无法跟随该录像。');
      if (b.afterSeq === row.seq)
        return { sid: b.sid, pid: b.pid, seq: row.seq, unchanged: true, updatedAt: row.updatedAt };
    }
    const frame =
      row?.replay &&
      (row.blob
        ? await (await env.BUCKET?.get(row.blob))?.text()
        : (await read(env, user, '@frame:' + key, '')).value);
    if (!frame) throw new Issue(404, '未找到这段录像。');
    const { blob, ...info } = row;
    const recording = await decrypt(env, user, '@frame:' + key, frame);
    if (b.afterSeq !== undefined) {
      const { sid, pid, seq, revision, ms, updatedAt, ended } = info;
      const { changes, tail, limited } = recording;
      return { sid, pid, seq, revision, ms, updatedAt, ended, changes, tail, limited };
    }
    return { ...info, ...recording };
  }
  if (!b.cursor && !readOnly) await purgeBehavior(env, user);
  const after = typeof b.cursor === 'string' && /^[\w-]{10,64}:[\w-]{10,64}$/.test(b.cursor) ? b.cursor : '';
  const data = await needDB(env)
    .prepare(
      'SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>? AND pref_key<? ORDER BY pref_key LIMIT 151',
    )
    .bind(user, start + after, start + '~')
    .all<{ pref_key: string; value: string }>();
  const rows = await Promise.all(
    data.results.slice(0, 150).map(async (r) => {
      const { blob, pending, ...row } = await decrypt(env, user, r.pref_key, JSON.parse(r.value));
      return row;
    }),
  );
  return {
    day,
    enabled,
    rows,
    cursor: data.results.length > 150 ? data.results[149].pref_key.slice(start.length) : '',
  };
}
