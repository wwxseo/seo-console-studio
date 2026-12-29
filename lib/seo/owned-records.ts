import { RE2JS } from 're2js';
import { dateAt, type Item, read, modify, once } from './store';
import { Issue, runTool } from './provider';
import { withKeywords } from './tracking';
import { addNoteStats } from './local-note-stats';
import { baseline } from './baseline';

export type Records = {
  notes: Item[];
  words: string[];
  topics: Item[];
  groups: Item[];
  imports: Record<string, number>;
};
const empty = (): Records => ({ notes: [], words: [], topics: [], groups: [], imports: {} });
const key = (site: string) => '@owned:v1:' + site;
export const localBook = async (env: Cloudflare.Env, id: string, site: string) =>
  (await read<Records>(env, id, key(site), empty())).value;
const norm = (v: string) => v.trim().toLowerCase();
export async function localInventory(env: Cloudflare.Env, id: string, site: string) {
  const r = await localBook(env, id, site);
  return {
    notes: r.notes.length,
    tracking: r.words.length,
    topics: r.topics.length,
    groups: r.groups.length,
    imports: r.imports,
  };
}
export function safeTest(expr: string, insensitive = true) {
  if (!expr || expr.length > 4096) throw new Issue(400, '表达式为空或太长。');
  try {
    const pattern = RE2JS.compile(expr, insensitive ? RE2JS.CASE_INSENSITIVE : 0);
    return (text: string) => pattern.test(text);
  } catch {
    throw new Issue(400, '请使用有效的 RE2 正则表达式。');
  }
}
export const rules = (items: any[] = []) =>
  items.map((rule: any) => {
    const value = typeof rule === 'string' ? rule : rule.value;
    if (typeof value !== 'string' || !value.trim()) throw new Issue(400, '分组规则不能为空。');
    return { type: typeof rule === 'string' ? 'contains' : rule.type || 'contains', value };
  });
export const testRule = (r: { type: string; value: string }) => {
  const term = norm(r.value);
  if (r.type === 'regex') return safeTest(r.value);
  return (v: string) => {
    const text = norm(v);
    return r.type === 'exact'
      ? text === term
      : r.type === 'prefix'
        ? text.startsWith(term)
        : r.type === 'suffix'
          ? text.endsWith(term)
          : text.includes(term);
  };
};
export async function importWork(env: Cloudflare.Env, id: string, site: string, kind: string) {
  const args = { site_url: site };
  if (!['notes', 'tracking', 'topics', 'groups'].includes(kind)) throw new Issue(400, '未知的工作数据。');
  let records: Item[] = [];
  let tracked: string[] = [];
  if (kind === 'notes') {
    const r = await runTool(env, 'get_notes', { ...args, limit: 500, include_metrics: false });
    if (!Array.isArray(r.notes)) throw new Issue(502, '无法读取笔记。');
    records = r.notes.map(
      ({ id, date, title, description, scope, page_urls, shared, author, remind_on }: Item) => ({
        id,
        date,
        title,
        description,
        scope,
        page_urls,
        shared,
        author,
        remind_on,
      }),
    );
  } else if (kind === 'tracking') {
    const r = await runTool(env, 'get_rank_tracking', { ...args, days: 28, limit: 100 });
    const seed = await withKeywords(env, id, site, await baseline(env, { site, kind: 'tracking' }));
    tracked = [...(r.keywords || []).map((k: Item) => k.keyword), ...(seed.tracked || [])].filter(
      (v) => typeof v === 'string' && v.trim(),
    );
    if (!Array.isArray(r.keywords)) throw new Issue(502, '无法读取追踪词。');
  } else if (kind === 'topics') {
    const r = await runTool(env, 'get_topic_clusters', { ...args, days: 28, include_queries: false });
    if (!Array.isArray(r.clusters)) throw new Issue(502, '无法读取主题。');
    records = r.clusters.map(({ id, name, rules: all, exclude }: Item) => ({
      id,
      name,
      rules: rules(all),
      exclude: rules(exclude),
    }));
  } else {
    const r = await runTool(env, 'get_segment_trends', { ...args, days: 28 });
    if (!Array.isArray(r.groups)) throw new Issue(502, '无法读取分组。');
    records = r.groups.map(({ id, name, dimension, operator, expression, more_conditions }: Item) => ({
      id,
      name,
      dimension,
      operator,
      expression,
      more_conditions,
    }));
  }
  let added = 0;
  const merged = await modify<Records>(env, id, key(site), empty(), (v) => {
    if (kind === 'tracking') {
      const seen = new Set(v.words.map(norm));
      for (const text of tracked) {
        if (!seen.has(norm(text))) {
          v.words.push(text.trim());
          seen.add(norm(text));
          added++;
        }
      }
    } else {
      const list = kind === 'notes' ? v.notes : kind === 'topics' ? v.topics : v.groups;
      for (const item of records) {
        if (
          list.some((old) => old.id === item.id || (kind !== 'notes' && norm(old.name) === norm(item.name)))
        )
          continue;
        list.push(item);
        added++;
      }
    }
    v.imports[kind] = Date.now();
    return v;
  });
  return {
    kind,
    added,
    total: (kind === 'tracking'
      ? merged.value.words
      : kind === 'notes'
        ? merged.value.notes
        : kind === 'topics'
          ? merged.value.topics
          : merged.value.groups
    ).length,
  };
}
export async function writeRecord(
  env: Cloudflare.Env,
  id: string,
  name: string,
  args: Item,
  receipt?: string,
) {
  await once(env, 'owned:' + id + ':' + name, receipt || crypto.randomUUID());
  const site = args.site_url;
  let result: Item = {};
  await modify<Records>(env, id, key(site), empty(), (v) => {
    if (name === 'create_note') {
      const note = {
        id: Math.max(Date.now(), ...v.notes.map((n) => Number(n.id) + 1)),
        title: args.title.trim(),
        date: args.note_date || dateAt(),
        description: args.description || '',
        scope: args.page_scope || 'all',
        page_urls: args.page_scope === 'specific' ? args.page_urls : [],
        remind_on: args.remind_on || null,
        shared: !!args.shared,
        author: '本站',
      };
      v.notes.unshift(note);
      result = { success: true, note, id: note.id, created: note };
    } else if (name === 'add_rank_tracking_keywords') {
      const seen = new Set(v.words.map(norm)),
        added: string[] = [],
        skipped: string[] = [];
      for (const keyword of args.keywords) {
        const word = keyword.trim();
        if (seen.has(norm(word))) skipped.push(word);
        else {
          seen.add(norm(word));
          added.push(word);
          v.words.push(word);
        }
      }
      if (v.words.length > 5000) throw new Issue(413, '每站最多保存 5,000 个追踪词。');
      result = { added, skipped, total_tracked: v.words.length, success: true };
    } else if (name === 'save_topic_clusters') {
      const drop = new Set((args.delete_names || []).map(norm));
      const deleted = v.topics.filter((t) => drop.has(norm(t.name))).map((t) => t.name);
      v.topics = v.topics.filter((t) => !drop.has(norm(t.name)));
      const saved: string[] = [];
      for (const g of args.clusters || []) {
        const index = v.topics.findIndex((t) => norm(t.name) === norm(g.name));
        const record = {
          id: v.topics[index]?.id || crypto.randomUUID(),
          name: g.name.trim(),
          rules: rules(g.rules),
          exclude: rules(g.exclude),
        };
        for (const r of [...record.rules, ...record.exclude]) testRule(r);
        if (index === -1) v.topics.push(record);
        else v.topics[index] = record;
        saved.push(record.name);
      }
      if (v.topics.length > 250) throw new Issue(413, '每站最多 250 个主题。');
      result = { success: true, saved, deleted, cluster_count: v.topics.length };
    } else throw new Issue(400, '不支持此操作。');
    return v;
  });
  return { site_url: site, source: 'local', ...result };
}
export async function notesFor(
  env: Cloudflare.Env,
  id: string,
  sites: string[],
  args: Item,
  portfolio = false,
) {
  const all: Item[] = [];
  let withNotes = 0;
  for (const site of sites) {
    const book = await localBook(env, id, site);
    if (book.notes.length) withNotes++;
    for (const n of book.notes) {
      const due = !!n.remind_on && n.remind_on <= dateAt();
      if ((args.days && n.date < dateAt(1 - args.days)) || (args.only_due && !due)) continue;
      all.push({ ...n, site_url: site, remind_due: due, before_after: null });
    }
  }
  all.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const notes = all.slice(0, args.limit || 50);
  if (portfolio ? args.include_metrics : args.include_metrics !== false)
    await addNoteStats(env, id, notes.slice(0, portfolio ? 20 : 50));
  if (portfolio)
    return {
      totals: {
        sites_in_scope: sites.length,
        sites_with_notes: withNotes,
        total_notes: all.length,
        returned: notes.length,
        due_reminders: all.filter((r) => r.remind_due).length,
      },
      only_due: !!args.only_due,
      notes,
    };
  return { site_url: sites[0], search_type: 'web', total: all.length, returned: notes.length, notes };
}
