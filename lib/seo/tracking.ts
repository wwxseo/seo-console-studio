// Search terms help retrieve keywords outside the provider's first 100
// results. They never count as tracked rows unless the live API returns them.
type Result = Record<string, any>;
const keyFor = (site: string) => 'rank-query-hints:' + site;
function keywords(list: any): string[] {
  return Array.isArray(list)
    ? list
        .map((x) => (typeof x === 'string' ? x : x?.keyword))
        .filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 200)
    : [];
}
async function row(env: Cloudflare.Env, user: string, site: string) {
  if (!env.DB) return { words: [] as string[], updated: 0 };
  const found = await env.DB.prepare('SELECT value,updated FROM preferences WHERE user_id=? AND pref_key=?')
    .bind(user, keyFor(site))
    .first<{ value: string; updated: number }>();
  return { words: found ? keywords(JSON.parse(found.value)) : [], updated: found?.updated || 0 };
}
export function addedKeywords(submitted: string[], result: Result) {
  if (!result || typeof result !== 'object' || result.error || result.success === false) return [];
  const skipped = new Set(keywords(result.skipped).map((x) => x.toLowerCase()));
  const confirmed = ['added', 'newly_added', 'already_tracked', 'existing', 'added_keywords'].flatMap((k) =>
    keywords(result[k]),
  );
  const candidates = confirmed.length
    ? confirmed
    : typeof result.total_tracked === 'number'
      ? keywords(submitted)
      : [];
  return candidates.filter((x) => !skipped.has(x.toLowerCase()));
}
export async function recordKeywords(
  env: Cloudflare.Env,
  user: string,
  site: string,
  submitted: string[],
  result: Result,
) {
  if (!env.DB) return;
  const fresh = addedKeywords(submitted, result);
  if (!fresh.length) return;
  const key = keyFor(site);
  for (let retry = 0; retry < 3; retry++) {
    const before = await row(env, user, site);
    const next = [...new Set([...fresh, ...before.words])].slice(0, 1000);
    const saved = await env.DB.prepare(
      'INSERT INTO preferences(user_id,pref_key,value,updated) VALUES (?,?,?,?) ON CONFLICT(user_id,pref_key) DO UPDATE SET value=excluded.value, updated=excluded.updated WHERE preferences.updated=?',
    )
      .bind(user, key, JSON.stringify(next), Math.max(Date.now(), before.updated + 1), before.updated)
      .run();
    if (saved.meta.changes) return;
  }
}
export async function withKeywords(env: Cloudflare.Env, user: string, site: string, seed: Result) {
  const { words, updated } = await row(env, user, site);
  if (!words.length) return seed;
  return { ...seed, tracked: [...new Set([...words, ...keywords(seed.tracked)])], updated };
}
