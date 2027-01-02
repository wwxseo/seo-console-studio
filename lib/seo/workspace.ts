import { metadata } from './experiment';
import { recordReviewTool } from './experiment-schema';
import { validate } from './provider';
import { journal, dueOn, effective } from './journal';
import { actions, evidence } from './review-model';
import { addNoteStats } from './local-note-stats';
import { put } from './store';
import { lock, unlock } from './seal';
import { registry } from './source-router';
import { localBook } from './owned-records';
import { noteExpressions } from './compare';
import { editedSegments } from './segments';
import { runTool, Issue, check } from './provider';
import { baseline } from './baseline';
import { withKeywords } from './tracking';
import { type Item, read, modify, textArg, localDate, siteArg, dateAt } from './store';

type Changes = {
  reviews?: Record<string, Item>;
  notes: Record<string, Item>;
  removed: string[];
  seen: number[];
};
const empty = (): Changes => ({ notes: {}, removed: [], seen: [] });
const changesKey = 'workspace:changes';
type AccountEdits = Record<string, Changes>;
function normalize(s: string) {
  return s.trim().toLowerCase();
}
function words(list: unknown) {
  if (!Array.isArray(list) || !list.length || list.length > 1500) throw new Issue(400, '请选择有效关键词。');
  return [...new Set(list.map((w) => textArg(w)))];
}
// A successful addition through REST or MCP should have the same effect as
// restoring a removed keyword in the UI. Leave rejected terms untouched.
export async function restoreKeywords(env: Cloudflare.Env, user: string, site: string, accepted: string[]) {
  if (!env.DB || !accepted.length) return;
  const current = await read<AccountEdits>(env, user, changesKey, {});
  const removed = current.value[site]?.removed || [];
  const names = new Set(accepted.map(normalize));
  const keywords = removed.filter((q) => names.has(normalize(q)));
  if (keywords.length)
    await workspaceEdit(env, user, {
      action: 'rank.restore',
      site,
      keywords,
      confirmed: true,
      updated: current.updated,
    });
}
export async function recordReview(env:Cloudflare.Env,user:string,args:Item){
 validate(recordReviewTool.inputSchema,args,recordReviewTool.name);
 const site=siteArg(args.site_url);
 if(!(await registry(env,user)).value.entries.some(e=>e.site===site))throw new Issue(403,'请选择当前账号的站点。');
 const {notes,updated}=await effective(env,user,site);
 const previous=notes.find(n=>n.id===args.note_id)?.review;
 if(!previous)throw new Issue(404,'笔记已移除或不属于当前站点。');
 const count=['first','last','measure'].filter(k=>args[k]!=null).length;
 if(count!==0 && count!==3)throw new Issue(400,'请同时提供实测指标、前值和后值。');
 const values:Item={...previous,...args,conclusion:textArg(args.conclusion,1500)};
 if(!count&&previous.kind!==args.kind)delete values.measure;
 const result=await workspaceEdit(env,user,{...values,site,id:args.note_id,action:'note.review',confirmed:true,updated});
 return {site_url:site,note_id:args.note_id,mode:args.mode,...result};
}
export async function workspaceEdit(env: Cloudflare.Env, user: string, b: Item) {
  const site = siteArg(b.site);
  const op = b.action;
  if (op === 'note.journal' || op === 'note.inbox' || op === 'note.fill') return journal(env, user, b);
  if (op === 'note.review') {
    if (
      !b.confirmed ||
      b.confirmed !== true ||
      !Number.isSafeInteger(b.id) ||
      !Number.isSafeInteger(b.updated)
    )
      throw new Issue(400, '无效复盘，请刷新重试。');
    const { notes } = await effective(env, user, site);
    if (!notes.some((n) => n.id === b.id)) throw new Issue(404, '笔记已移除或不属于当前站点。');
    const mode = b.mode;
    if (!['done', 'later', 'watch', 'save', 'task', 'finishTask'].includes(mode) || !actions.includes(b.kind))
      throw new Issue(400, '请选择复盘操作和变更类型。');
    const result = await modify<AccountEdits>(
      env,
      user,
      changesKey,
      {},
      (all) => {
        const v = all[site] || empty();
        v.reviews ??= {};
        const item: Item = {
          ...v.reviews[b.id],
          ...metadata(site, { ...v.reviews[b.id], ...b }, notes),
          kind: b.kind,
          competition: b.competition === true,
          project: textArg(b.project, 64, true),
          keyword: textArg(b.keyword, 120, true),
          conclusion: textArg(b.conclusion, 1500, true),
          modified: dateAt(),
        };
        if (mode === 'task') {
          const task = textArg(b.task, 300);
          if (item.task && !item.finished) throw new Issue(409, '请先完成上一项任务。');
          item.tasks = [
            ...(item.tasks || []),
            ...(item.task ? [{ title: item.task, finished: item.finished }] : []),
          ].slice(-20);
          item.task = task;
          item.finished = null;
        }
        if (mode === 'finishTask' && item.task) item.finished = dateAt();
        if (mode === 'done') {
          item.done = dateAt();
          item.later = null;
        }
        if (mode === 'later' || mode === 'watch') {
          item.later = dateAt(mode === 'later' ? 7 : 14);
          item.done = null;
        }
        if (b.measure) {
          if (
            !evidence[b.kind]?.includes(b.measure) ||
            ![b.first, b.last].every(
              (x) => Number.isFinite(x) && x >= 0 && x < 1e12 && (!b.measure.includes('%') || x <= 100),
            )
          )
            throw new Issue(400, '请填写有效的前后测量值。');
          Object.assign(item, { measure: b.measure, first: b.first, last: b.last });
        } else {
          delete item.measure;
          delete item.first;
          delete item.last;
        }
        v.reviews[b.id] = item;
        all[site] = v;
        return all;
      },
      b.updated,
    );
    return { ok: true, updated: result.updated };
  }
  if (op === 'list') {
    const { value, updated } = await read<AccountEdits>(env, user, changesKey, {});
    const v = value[site] || empty();
    return {
      updated,
      removed: v.removed,
      notes: Object.values(v.notes).map((n) => ({
        id: n.id,
        title: n.title,
        deleted: n.deleted,
        date: n.date,
      })),
    };
  }
  if (!['note.save', 'note.delete', 'note.reset', 'note.seen', 'rank.remove', 'rank.restore'].includes(op))
    throw new Issue(400, '未知操作');
  if (b.confirmed !== true) throw new Issue(403, '请先确认更改。');
  const state = await modify<AccountEdits>(
    env,
    user,
    changesKey,
    {},
    (all) => {
      const v = all[site] || empty();
      if (op.startsWith('note.')) {
        const id = Number(b.id);
        if (!Number.isSafeInteger(id) || id <= 0) throw new Issue(400, '笔记无效');
        if ((op === 'note.save' || op === 'note.reset') && v.reviews?.[id]) {
          v.reviews[id] = { ...v.reviews[id], done: null, later: null };
        }
        if (op === 'note.reset') {
          delete v.notes[id];
          v.seen = v.seen.filter((n) => n !== id);
        }
        if (op === 'note.seen') v.seen = [...new Set([...v.seen, id])];
        if (op === 'note.delete')
          v.notes[id] = {
            ...v.notes[id],
            id,
            title: textArg(b.title),
            date: localDate(b.date),
            deleted: true,
          };
        if (op === 'note.save') {
          const input = b.note || {};
          check('create_note', { ...input, site_url: site });
          const date = localDate(input.note_date);
          if (date > dateAt(0) || date < dateAt(-479)) throw new Issue(400, '请选择可用的日期。');
          v.notes[id] = {
            id,
            title: textArg(input.title),
            description: textArg(input.description, 2000, true),
            date,
            remind_on: input.remind_on ? localDate(input.remind_on) : null,
            page_urls: input.page_scope === 'specific' ? input.page_urls : [],
            scope: input.page_scope === 'specific' ? 'specific' : 'all',
            shared: input.shared === true,
          };
          v.seen = v.seen.filter((n) => n !== id);
        }
      } else {
        const set = new Map(v.removed.map((x) => [normalize(x), x]));
        for (const term of words(b.keywords)) {
          if (op === 'rank.remove') set.set(normalize(term), term);
          else set.delete(normalize(term));
        }
        v.removed = [...set.values()];
      }
      all[site] = v;
      return all;
    },
    b.updated,
  );
  return { updated: state.updated, ok: true };
}

async function metrics(env: Cloudflare.Env, site: string, n: Item) {
  const days = Math.min(28, Math.floor((Date.parse(dateAt(-2)) - Date.parse(n.date)) / 86400000));
  if (days < 1) return null;
  const from = dateAt(-days, n.date),
    to = dateAt(days, n.date);
  const expressions = n.scope === 'specific' ? noteExpressions(n.page_urls) : [''];
  if (!expressions.length) return null;
  const rows: Item[] = [];
  for (const expression of expressions) {
    const response = await runTool(env, 'query_gsc', {
      site_url: site,
      dimensions: ['date'],
      start_date: from,
      end_date: to,
      ...(expression
        ? {
            dimension_filter_groups: [
              { filters: [{ dimension: 'page', operator: 'includingRegex', expression }] },
            ],
          }
        : {}),
    });
    if (!Array.isArray(response.rows)) return null;
    rows.push(...response.rows);
  }
  const sum = (start: string, end: string) => {
    const data = rows.filter((r: Item) => r.date >= start && r.date <= end);
    const clicks = data.reduce((s: number, r: Item) => s + r.clicks, 0),
      impressions = data.reduce((s: number, r: Item) => s + r.impressions, 0);
    return {
      start,
      end,
      clicks,
      impressions,
      ctr: impressions ? +((100 * clicks) / impressions).toFixed(2) : null,
      position: impressions
        ? +(data.reduce((s: number, r: Item) => s + r.position * r.impressions, 0) / impressions).toFixed(1)
        : null,
    };
  };
  const b = sum(from, dateAt(-1, n.date)),
    a = sum(dateAt(1, n.date), to);
  const pct = (v: number, p: number) => (p ? +(100 * (v / p - 1)).toFixed(1) : null);
  return {
    before: b,
    after: a,
    click_change_pct: pct(a.clicks, b.clicks),
    impression_change_pct: pct(a.impressions, b.impressions),
    position_change: a.position && b.position ? +(a.position - b.position).toFixed(1) : null,
  };
}
async function applyNotes(env: Cloudflare.Env, user: string, name: string, args: Item, edits: AccountEdits) {
  const account = name === 'get_portfolio_notes',
    limit = args.limit ?? 50,
    max = account ? 200 : 500;
  const local = !!env.seo?.strict;
  const params: Item = {
    ...args,
    limit: max,
    ...(local ? { include_metrics: false } : {}),
    ...(account ? { only_due: false } : {}),
  };
  // Apply the age limit to the revised date, including older notes moved into this window.
  if (account && args.days) delete params.days;
  const data = await runTool(env, name, params);
  if (local && account && args.only_due && data.notes?.length === max) {
    const keys = (await registry(env, user)).value.entries.filter(
      (e) => !args.site_urls || args.site_urls.includes(e.site),
    );
    if (!args.tag) {
      data.notes = [];
      for (const e of keys) {
        const book = await localBook(env, user, e.site);
        for (const n of book.notes)
          data.notes.push({
            ...n,
            site_url: e.site,
            remind_due: !!n.remind_on && n.remind_on <= dateAt(),
            before_after: null,
          });
      }
    }
  }
  if (!Array.isArray(data.notes)) return data;
  const kept: Item[] = [],
    recalc: Item[] = [];
  let deleted = 0;
  for (const previous of data.notes) {
    const site = previous.site_url || args.site_url;
    const state = edits[site];
    const change = state?.notes[previous.id];
    if (change?.deleted) {
      deleted++;
      continue;
    }
    const r = change ? { ...previous, ...change } : { ...previous };
    const due =
      state?.reviews?.[r.id] || local
        ? dueOn(r, state)
        : !state?.seen.includes(r.id) &&
          (change ? Boolean(r.remind_on && r.remind_on <= dateAt()) : previous.remind_due);
    if (account || local) r.remind_due = !!due;
    if (state?.reviews?.[r.id]?.later) r.remind_on = state.reviews[r.id].later;
    if (args.only_due && !due) continue;
    if (args.days && r.date < dateAt(1 - args.days)) continue;
    if (
      change &&
      args.include_metrics !== false &&
      (!account || args.include_metrics) &&
      (r.date !== previous.date ||
        r.scope !== previous.scope ||
        (r.scope === 'specific' && JSON.stringify(r.page_urls) !== JSON.stringify(previous.page_urls)))
    ) {
      r.before_after = null;
      recalc.push({ r, site });
    }
    kept.push(r);
  }
  kept.sort((a, b) => b.date.localeCompare(a.date));
  const notes = kept.slice(0, limit);
  if (local && (!account ? args.include_metrics !== false : args.include_metrics))
    await addNoteStats(env, user, account ? notes.slice(0, 20) : notes);
  else
    for (const { r, site } of recalc.filter((t) => notes.slice(0, account ? 20 : 50).includes(t.r))) {
      try {
        r.before_after = await metrics(env, site, r);
      } catch {
        r.before_after = null;
      }
    }
  if (!account)
    return {
      ...data,
      total: Math.max(kept.length, (data.total ?? kept.length) - deleted),
      returned: notes.length,
      notes,
    };
  return {
    ...data,
    only_due: !!args.only_due,
    totals: {
      ...data.totals,
      sites_with_notes: new Set(kept.map((k) => k.site_url)).size,
      total_notes:
        args.only_due || args.days
          ? kept.length
          : Math.max(kept.length, (data.totals?.total_notes || 0) - deleted),
      due_reminders: kept.filter((k) => k.remind_due).length,
      returned: notes.length,
    },
    notes,
  };
}
const bands = ['1-3', '4-10', '11-20', '21-50', '51-100', '100+'];
export function distribution(rows: Item[], key = 'position') {
  const d = Object.fromEntries(bands.map((k) => [k, 0]));
  for (const r of rows) {
    const v = r[key];
    if (v != null && v > 0)
      d[bands[v <= 3 ? 0 : v <= 10 ? 1 : v <= 20 ? 2 : v <= 50 ? 3 : v <= 100 ? 4 : 5]]++;
  }
  return d;
}
export async function ranked(
  env: Cloudflare.Env,
  user: string,
  args: Item,
  omitted: string[] = [],
  full = false,
) {
  const site = args.site_url;
  const base = { ...args, limit: args.insights ? 1000 : 100, view: 'all', search: '' };
  const answer = await runTool(env, 'get_rank_tracking', base);
  if (!Array.isArray(answer.keywords)) return answer;
  const map = new Map<string, Item>(answer.keywords.map((n: Item) => [normalize(n.keyword), n]));
  if (answer.tracked_keywords > map.size) {
    const hint = await withKeywords(env, user, site, await baseline(env, { site, kind: 'tracking' }));
    const terms: string[] = (hint.tracked || []).map(normalize);
    const left = new Set(terms.filter((s) => !map.has(s)));
    for (let i = 0; i < 12 && left.size && map.size < answer.tracked_keywords; i++) {
      const hits = new Map<string, number>();
      for (const t of left)
        for (const ch of new Set(t.replace(/[^\p{L}\p{N}]/gu, ''))) hits.set(ch, (hits.get(ch) || 0) + 1);
      const needle =
        [...hits.entries()]
          .sort((a, b) => b[1] - a[1])
          .find(([q]) => terms.filter((x) => x.includes(q)).length <= 98)?.[0] || [...left][0];
      const rec = await runTool(env, 'get_rank_tracking', { ...base, search: needle });
      for (const r of rec.keywords || []) {
        const s = normalize(r.keyword);
        map.set(s, r);
        left.delete(s);
      }
      if ((rec.keywords || []).length >= rec.matched)
        for (const t of left) if (t.includes(needle)) left.delete(t);
    }
  }
  const skip = new Set(omitted.map(normalize));
  const all = [...map.values()].filter((r) => !skip.has(normalize(r.keyword)));
  const incomplete = answer.tracked_keywords > map.size;
  const rows = all.filter(
    (r) =>
      (!args.search || normalize(r.keyword).includes(normalize(args.search))) &&
      (!args.view ||
        args.view === 'all' ||
        (args.view === 'improved' ? r.position_change < 0 : r.position_change > 0)),
  );
  const limit = full ? rows.length : args.limit || 20;
  const remaining = Math.max(0, answer.tracked_keywords - map.size);
  return {
    ...answer,
    tracked_keywords: all.length + remaining,
    matched: rows.length + (!args.search && (!args.view || args.view === 'all') ? remaining : 0),
    distribution: distribution(all),
    prev_distribution: args.insights && !answer.previous_window ? null : distribution(all, 'prev_position'),
    no_impressions: all.filter((r) => !r.impressions).length,
    keywords: rows.slice(0, limit),
    truncated: incomplete || rows.length > limit,
  };
}
async function portfolioRank(env: Cloudflare.Env, user: string, args: Item, edits: AccountEdits) {
  const v = await runTool(env, 'get_portfolio_rank_tracking', args);
  if (!Array.isArray(v.sites)) return v;
  const visible = (r: Item) => !edits[r.site_url]?.removed.some((x) => normalize(x) === normalize(r.keyword));
  for (const k of ['top_declined', 'top_improved', 'url_changed_keywords'])
    if (Array.isArray(v[k])) v[k] = v[k].filter(visible);
  for (const site of v.sites) {
    const removed = edits[site.site_url]?.removed || [];
    if (!removed.length) continue;
    const result = await ranked(
      env,
      user,
      { site_url: site.site_url, days: args.days ?? 28, search_type: args.search_type || 'web' },
      removed,
      true,
    );
    const active = result.keywords.filter((r: Item) => r.impressions > 0 && r.position);
    Object.assign(site, {
      tracked_keywords: result.tracked_keywords,
      with_impressions: active.length,
      avg_position: active.length
        ? +(active.reduce((n: number, k: Item) => n + k.position, 0) / active.length).toFixed(1)
        : null,
      improved: active.filter((k: Item) => k.position_change < 0).length,
      declined: active.filter((k: Item) => k.position_change > 0).length,
      url_changed: active.filter((r: Item) => r.page && r.prev_page && r.page !== r.prev_page).length,
      truncated: result.truncated,
    });
    if (v.sites.length === 1) v.totals.distribution = result.distribution;
  }
  for (const k of ['tracked_keywords', 'with_impressions', 'improved', 'declined', 'url_changed'])
    v.totals[k] = v.sites.reduce((n: number, r: Item) => n + (r[k] || 0), 0);
  v.totals.sites_with_keywords = v.sites.filter((r: Item) => r.tracked_keywords > 0).length;
  return v;
}
export async function editedRead(env: Cloudflare.Env, user: string, name: string, args: Item) {
  if (env.DB && name === 'get_segment_trends') return editedSegments(env, user, args);
  if (
    !env.DB ||
    !['get_notes', 'get_portfolio_notes', 'get_rank_tracking', 'get_portfolio_rank_tracking'].includes(name)
  )
    return null;
  check(name, args);
  const edits = (await read<AccountEdits>(env, user, changesKey, {})).value;
  const selected = args.site_url
    ? [edits[args.site_url]]
    : Object.values(edits).filter(
        (_, i) => !args.site_urls || args.site_urls.includes(Object.keys(edits)[i]),
      );
  if (
    name.endsWith('_notes') &&
    selected.some(
      (s) => s && (Object.keys(s.notes).length || s.seen.length || Object.keys(s.reviews || {}).length),
    )
  )
    return applyNotes(env, user, name, args, edits);
  if (name.endsWith('rank_tracking') && selected.some((s) => s?.removed?.length))
    return args.site_url
      ? ranked(env, user, args, edits[args.site_url].removed)
      : portfolioRank(env, user, args, edits);
  return null;
}

export const noteTools = ['preview_note_change', 'apply_note_change'].map((name, i) => ({
  name,
  description: i
    ? '仅在用户明确确认本次预览后原样提交参数和令牌，软删除或合并本站私有笔记。'
    : '预览本站私有笔记删除或同日合并。先用 get_notes 查 ID。合并保留首条，展示完整结果并等待用户确认。',
  annotations: { readOnlyHint: !i, destructiveHint: !!i, openWorldHint: false, idempotentHint: false },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      site_url: { type: 'string' },
      action: { type: 'string', enum: ['delete', 'merge'] },
      note_ids: {
        type: 'array',
        items: { type: 'integer', minimum: 1 },
        minItems: 1,
        maxItems: 20,
        uniqueItems: true,
      },
      title: { type: 'string', description: '仅合并时可指定新标题' },
      ...(i ? { confirmed: { type: 'boolean', enum: [true] }, preview_token: { type: 'string' } } : {}),
    },
    required: ['site_url', 'action', 'note_ids', ...(i ? ['confirmed', 'preview_token'] : [])],
  },
}));
export async function noteChange(env: Cloudflare.Env, user: string, name: string, b: Item) {
  const site = siteArg(b?.site_url),
    ids: number[] = b.note_ids,
    merge = b.action === 'merge',
    apply = name === 'apply_note_change';
  if (
    !noteTools.some((t) => t.name === name) ||
    Object.keys(b).some(
      (k) =>
        ![
          'site_url',
          'action',
          'note_ids',
          ...(merge ? ['title'] : []),
          ...(apply ? ['confirmed', 'preview_token'] : []),
        ].includes(k),
    ) ||
    (!merge && b.action !== 'delete') ||
    !Array.isArray(ids) ||
    ids.length < (merge ? 2 : 1) ||
    ids.length > 20 ||
    new Set(ids).size !== ids.length ||
    ids.some((n) => !Number.isSafeInteger(n) || n <= 0)
  )
    throw new Issue(400, '请检查操作和笔记 ID，最多选择 20 条。');
  const secret = env.SITE_VAULT_KEY;
  if (!secret || !env.seo?.strict || !(await registry(env, user)).value.entries.some((e) => e.site === site))
    throw new Issue(403, '仅支持已登记的本站独立数据。');
  const { value: all, updated } = await read<AccountEdits>(env, user, changesKey, {});
  const v = all[site] || empty(),
    book = await localBook(env, user, site);
  const before = ids.map((n) => {
    const found = book.notes.filter((r) => r.id === n);
    const r: Item = { ...found[0], ...v.notes[n] };
    if (found.length !== 1 || found[0].shared || r.shared || r.deleted)
      throw new Issue(409, '仅可选择当前站点有效的私有笔记。');
    return r;
  });
  let kept: Item | null = null;
  if (merge) {
    const first = before[0];
    if (before.some((r) => r.date !== first.date || (r.remind_on || null) !== (first.remind_on || null)))
      throw new Issue(400, '合并需要相同的日期和提醒设置。');
    const scope = before.some((r) => r.scope === 'all') ? 'all' : 'specific';
    const page_urls = scope === 'all' ? [] : [...new Set(before.flatMap((r) => r.page_urls))];
    const title = textArg(b.title === undefined ? first.title : b.title);
    const description = textArg(
      [...new Set(before.map((r) => [r.title, r.description].filter(Boolean).join('\n')))].join('\n\n'),
      2000,
    );
    if (page_urls.length > 100) throw new Issue(400, '合并后页面超过 100 个。');
    check('create_note', {
      site_url: site,
      title,
      description,
      note_date: first.date,
      page_scope: scope,
      ...(scope === 'specific' ? { page_urls } : {}),
      shared: false,
    });
    kept = {
      id: first.id,
      date: first.date,
      title,
      description,
      scope,
      page_urls,
      shared: false,
      remind_on: first.remind_on || null,
    };
  }
  const result = { site_url: site, action: b.action, before, kept, deleted_ids: ids.slice(merge ? 1 : 0) };
  const context = JSON.stringify(['note-change-v1', user, updated, result]);
  if (!apply) {
    const expires_at = Date.now() + 600000;
    return { ...result, expires_at, preview_token: await lock(expires_at, secret, context) };
  }
  if (
    b.confirmed !== true ||
    typeof b.preview_token !== 'string' ||
    b.preview_token.length > 256 ||
    (await unlock(b.preview_token, secret, context).catch(() => 0)) <= Date.now()
  )
    throw new Issue(409, '请重新预览并确认。');
  if (kept) v.notes[kept.id] = kept;
  for (const r of before.slice(merge ? 1 : 0))
    v.notes[r.id] = { ...v.notes[r.id], id: r.id, title: r.title, date: r.date, deleted: true };
  all[site] = v;
  await put(env, user, changesKey, all, updated);
  return { success: true, ...result };
}
