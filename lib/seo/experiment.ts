import { metric } from './experiment-schema';
import { kind } from './review-model';
import { pagePath } from './ai-url';
import { dateAt, read, textArg, needDB, type Item } from './store';
import { Issue, validate } from './provider';

export function metadata(site: string, b: Item, notes: Item[]) {
  const source = textArg(b.source_action_id, 2200, true);
  if (/^note_due:[1-9]\d*$/.test(source)) {
    if (!notes.some((n) => !n.deleted && source === 'note_due:' + n.id))
      throw new Issue(400, '请使用本站行动队列中的任务编号。');
  } else if (source) {
    // Earlier clients may still submit a URL-based review ID.
    const at = source.indexOf(':'),
      url = source.slice(at + 1);
    try {
      if (
        !/^(seo_ctr|seo_decay|seo_cannibal|index_issue|conversion_bug|funnel_leak|ai_growth|note_due)$/.test(
          source.slice(0, at),
        ) ||
        !/^https?:\/\//.test(url) ||
        /[?#\s]/.test(url)
      )
        throw Error();
      pagePath(site, url);
    } catch {
      throw new Issue(400, '请使用本站行动队列中的任务编号。');
    }
  }
  if (b.verification_metric) validate(metric, b.verification_metric, 'verification_metric');
  return {
    hypothesis: textArg(b.hypothesis, 500, true),
    verification_metric: b.verification_metric || '',
    source_action_id: source,
  };
}

// One SQLite statement across both preference rows. Either both versions match or neither row changes.
export async function createExperiment(
  env: Cloudflare.Env,
  user: string,
  key: string,
  b: Item,
  initial: Item,
  edit: (v: any) => Item,
) {
  const site = b.site_url,
    changes = 'workspace:changes';
  const [book, work] = await Promise.all([read(env, user, key, initial), read<Item>(env, user, changes, {})]);
  const meta = metadata(site, b, book.value.notes);
  const next = edit(book.value),
    note = next.notes[0];
  const category = b.change_kind || kind(note.title);
  const review = {
    ...meta,
    kind: category,
    keyword: textArg(b.target_keyword, 120, true),
    modified: dateAt(),
  };
  const state = (work.value[site] ??= { notes: {}, removed: [], seen: [] });
  (state.reviews ??= {})[note.id] = review;
  if (!note.remind_on)
    note.remind_on = dateAt(
      /^conversion_bug:|^funnel_leak:/.test(review.source_action_id) ? 7 : 28,
      note.date,
    );
  const data = [next, work.value].map((x) => JSON.stringify(x));
  if (data.some((v) => new TextEncoder().encode(v).length > 1200000))
    throw new Issue(413, '笔记或复盘已超出容量。');
  const stamp = Math.max(Date.now(), book.updated + 1, work.updated + 1);
  const saved = await needDB(env)
    .prepare(
      'WITH incoming(k,v) AS (VALUES (?,?),(?,?)), matches(ok) AS MATERIALIZED (SELECT COALESCE((SELECT updated FROM preferences WHERE user_id=? AND pref_key=?),0)=? AND COALESCE((SELECT updated FROM preferences WHERE user_id=? AND pref_key=?),0)=?) ' +
        'INSERT INTO preferences(user_id,pref_key,value,updated) SELECT ?,k,v,? FROM incoming,matches WHERE ok ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value,updated=excluded.updated',
    )
    .bind(key, data[0], changes, data[1], user, key, book.updated, user, changes, work.updated, user, stamp)
    .run();
  if (!saved.meta.changes) throw new Issue(409, '笔记已更新，请刷新后重试。');
}
