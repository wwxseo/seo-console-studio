import { read, put, siteArg, dateAt, type Item } from './store';
import { localBook } from './owned-records';
import { addNoteStats } from './local-note-stats';
import { registry } from './source-router';
import { baseline } from './baseline';
import { preference } from './preferences';
import { records } from './coverage';
import { Issue, runTool } from './provider';
import { noteExpressions } from './compare';
import { observe } from './local-note-stats';
import { shift } from './review-model';
import { QueryPages } from '../../components/console/discovery';
import { readWindow } from './warehouse';

export function dueOn(n: Item, state: Item = {}, today = dateAt()) {
  const r = state.reviews?.[n.id];
  const when = r?.later || n.remind_on;
  return !!when && when <= today && !r?.done;
}
export async function effective(env: Cloudflare.Env, user: string, site: string) {
  const [book, edits] = await Promise.all([
    localBook(env, user, site),
    read<Item>(env, user, 'workspace:changes', {}),
  ]);
  const state = edits.value[site] || {};
  const notes: Item[] = book.notes
    .map((raw) => ({
      ...raw,
      ...state.notes?.[raw.id],
      site_url: site,
      review: state.reviews?.[raw.id] || {},
    }))
    .filter((n) => !n.deleted && Number.isFinite(Date.parse(n.date)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  return { notes, state, updated: edits.updated };
}
async function stamp(n: Item) {
  const k = JSON.stringify([n.date, n.scope, [...new Set(n.page_urls || [])].sort()]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k));
  return Array.from(new Uint8Array(bytes).slice(0, 16), (v) => v.toString(16).padStart(2, '0')).join('');
}
// A checkpoint belongs to the exact date and URL set. Never reuse it
// after a scope change, or erase a complete window when an archive expires.
async function checkpoints(env: Cloudflare.Env, user: string, site: string, notes: Item[], persist = true) {
  let pending = false;
  const chunks = new Map<number, Item[]>();
  for (const n of notes) {
    const k = Number(n.id) % 16;
    if (!chunks.has(k)) chunks.set(k, []);
    chunks.get(k)!.push(n);
  }
  for (const [part, rows] of chunks) {
    const key = '@review:stages:1:' + part + ':' + site;
    const current = await read<Item>(env, user, key, {});
    const data = current.value;
    let dirty = false;
    for (const n of rows) {
      const identity = await stamp(n);
      const old = data[n.id]?.identity === identity ? data[n.id] : {};
      const stages = { ...n.stages, ...old.stages };
      for (const d of Object.keys(stages)) delete n.gaps[d];
      n.stages = stages;
      n.baseline = old.baseline || n.baseline;
      n.firstClick = [old.firstClick, n.firstClick].filter(Boolean).sort()[0];
      n.firstImpression = [old.firstImpression, n.firstImpression].filter(Boolean).sort()[0];
      if (n.index?.earliest || old.firstIndex)
        n.firstIndex = [old.firstIndex, n.index?.earliest].filter(Boolean).sort()[0];
      const entry = {
        identity,
        baseline: n.baseline,
        firstClick: n.firstClick,
        firstIndex: n.firstIndex,
        firstImpression: n.firstImpression,
        stages,
      };
      if (
        JSON.stringify(entry) !== JSON.stringify(old) &&
        (Object.keys(stages).length || n.baseline || n.firstClick || n.firstIndex || n.firstImpression)
      ) {
        data[n.id] = entry;
        dirty = true;
      }
      if (Object.keys(stages).length) {
        n.before_after = stages[Math.max(...Object.keys(stages).map(Number))];
        n.statsIssue = '';
      }
    }
    if (dirty && persist)
      try {
        await put(env, user, key, data, current.updated);
      } catch {
        pending = true;
      }
  }
  return pending;
}
async function indexContext(env: Cloudflare.Env, user: string, site: string, notes: Item[]) {
  const [base, local] = await Promise.all([
    baseline(env, { kind: 'history', site }),
    preference(env, user, { key: 'inspections:' + site }),
  ]);
  const index = records(site, base, (local as Item).value || {});
  for (const n of notes)
    if (n.scope === 'specific' && n.page_urls?.length) {
      const match = n.page_urls.map((u: string) => index.get(u)).filter(Boolean) as Item[];
      const recent = match.filter((r) => r.checked?.slice(0, 10) >= n.date);
      const lost = recent.filter((r) => r.change === 'loss' && r.changed >= n.date && r.indexed === false);
      const evidence = recent
        .filter((r) => r.indexed === true)
        .map((r) => (r.change === 'gain' && r.changed >= n.date ? r.changed : r.checked.slice(0, 10)));
      n.index = {
        count: recent.length,
        total: n.page_urls.length,
        loss: lost.length,
        lossDay: lost.map((r) => r.changed).sort()[0],
        earliest: evidence.sort()[0],
        indexed: evidence.length,
        crawled: match.filter((r) => r.last_crawl?.slice(0, 10) > n.date).length,
        rich: recent.filter((r) => r.rich_results?.length).length,
      };
    }
}
// Use the existing competition rules only if an archived query/page window
// actually falls within the observation period for the selected keyword.
async function queryContext(env: Cloudflare.Env, user: string, site: string, notes: Item[]) {
  const targets = notes.filter((n) => n.review?.keyword && n.scope === 'specific');
  if (!targets.length) return;
  const words = new Set(targets.map((n) => n.review.keyword.trim().toLowerCase()));
  const slices = await env
    .DB!.prepare(
      "SELECT start,end FROM search_windows WHERE owner=? AND site=? AND channel='web' AND dataset='paths' AND part=0 AND clipped=0 ORDER BY end DESC,collected DESC LIMIT 12",
    )
    .bind(user, site)
    .all<{ start: string; end: string }>();
  for (const { start, end } of slices.results) {
    const matching = targets.filter(
      (n) => !n.competitionWindow && start > n.date && end <= shift(n.date, 90),
    );
    if (!matching.length) continue;
    const snapshot = await readWindow(env, user, { site, channel: 'web', dataset: 'paths', start, end });
    if (!snapshot || snapshot.clipped || !Array.isArray(snapshot.data.rows)) continue;
    const q = new QueryPages(site, false);
    q.append(snapshot.data.rows.filter((r: Item) => words.has(r.query?.toLowerCase())));
    const rows = q.cannibals(10).rows;
    for (const n of matching) {
      const found = rows.find(
        (r) =>
          r.query.toLowerCase() === n.review.keyword.toLowerCase() &&
          r.pages.some((v: Item) => n.page_urls.includes(v.url)),
      );
      if (found) n.competitionWindow = { start, end, pages: found.pages.length };
    }
  }
}
export async function journal(env: Cloudflare.Env, user: string, b: Item, internal = false) {
  const site = siteArg(b.site);
  if (!internal) {
    const sites = (await registry(env, user)).value;
    const item = sites.entries.find((e) => e.site === site);
    if (!item || !(env.seo?.strict || sites.independent || item.origin === 'user')) return { external: true };
  }
  const { notes, state, updated } = await effective(env, user, site);
  const today = dateAt();
  const due = notes.filter((n) => dueOn(n, state, today)).map((n) => n.id);
  if (b.action === 'note.inbox') return { due, today };
  if (b.confirmed !== true) throw new Issue(403, '请确认保存复盘快照。');
  if (b.action === 'note.fill') {
    if (!env.seo?.strict) throw new Issue(409, '请先切换到独立数据源。');
    const n = notes.find((x) => x.id === b.id);
    if (!n || !Number.isSafeInteger(b.id) || b.updated !== updated)
      throw new Issue(409, '笔记已变化，请刷新后再试。');
    const high = [shift(n.date, 90), dateAt(-2)].sort()[0];
    if (high <= n.date) throw new Issue(409, '尚无完整的观察日。');
    const expr = n.scope === 'specific' ? noteExpressions(n.page_urls) : [''];
    if (!expr.length || expr.length > 24) throw new Issue(400, '请检查网址范围，网址过多时请拆分。');
    const rows: Item[] = [];
    for (const e of expr) {
      const result = await runTool(env, 'query_gsc', {
        site_url: site,
        search_type: 'web',
        dimensions: ['date'],
        start_date: shift(n.date, -90),
        end_date: high,
        ...(e
          ? {
              dimension_filter_groups: [
                { filters: [{ dimension: 'page', operator: 'includingRegex', expression: e }] },
              ],
            }
          : {}),
      });
      if (!Array.isArray(result.rows) || result.truncated || result.has_more || result.clipped)
        throw new Issue(409, '数据不完整，未保存补查结果。');
      rows.push(...result.rows);
    }
    observe(
      n,
      rows,
      rows
        .map((r) => r.date)
        .sort()
        .at(-1) || '',
      true,
    );
    const filled = Object.keys(n.stages).length;
    if (await checkpoints(env, user, site, [n])) throw new Issue(409, '复盘保存冲突，请刷新重试。');
    return { ok: true, filled, first: n.firstClick || n.firstImpression || null };
  }
  return reviewData(env, user, site, { notes, state, updated }, true, !internal);
}
// MCP never dispatches the fill action, calls Google or writes review checkpoints.
export async function readReviews(env: Cloudflare.Env, user: string, site: string) {
  return reviewData(env, user, site, await effective(env, user, site), false, false);
}
async function reviewData(
  env: Cloudflare.Env,
  user: string,
  site: string,
  { notes, state, updated }: Awaited<ReturnType<typeof effective>>,
  persist: boolean,
  includeContext: boolean,
) {
  const today = dateAt();
  const due = notes.filter((n) => dueOn(n, state, today)).map((n) => n.id);
  const warnings: string[] = [];
  if (!notes.length) return { notes, updated, warnings, due, today };
  try {
    await addNoteStats(env, user, notes, true);
  } catch {
    warnings.push('搜索归档读取失败，请重试。');
    for (const n of notes)
      if (!n.stages) {
        n.stages = {};
        n.gaps = {};
        n.statsIssue = '归档读取失败';
      }
  }
  for (const n of notes) {
    n.gaps ??= {};
    n.stages ??= {};
  }
  if (persist)
    try {
      await indexContext(env, user, site, notes);
    } catch {
      warnings.push('索引快照暂时不可用。');
    }
  if (includeContext)
    try {
      await queryContext(env, user, site, notes);
    } catch {
      warnings.push('关键词竞争归档暂时不可用。');
    }
  if (await checkpoints(env, user, site, notes, persist)) warnings.push('部分复盘快照尚未保存，请刷新重试。');
  return { notes, updated, warnings, due, today };
}
// One registered property per wake-up, with a lease. No new Google quota.
export async function runReviews(env: Cloudflare.Env, user: string) {
  const sites = (await registry(env, user)).value.entries;
  if (!sites.length) return;
  const key = '@review:cursor:1';
  const { value, updated } = await read<Item>(env, user, key, {});
  if (value.next > Date.now()) return;
  const i = (value.i || 0) % sites.length;
  await put(
    env,
    user,
    key,
    { i: i + 1, next: Date.now() + Math.max(60000, Math.floor(43200000 / sites.length)) },
    updated,
  );
  const site = sites[i].site;
  const { notes } = await effective(env, user, site);
  if (!notes.some((n) => n.date >= shift(dateAt(), -100))) return;
  await journal(env, user, { site, action: 'note.journal', confirmed: true }, true);
}
