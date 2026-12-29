import { type Entry, type Lookup, wikiRead, regions, titleKey } from './topics';
import { Issue } from './provider';
const cache = new Map<string, { data: Entry[]; until: number }>();
function clean(s: string) {
  return s
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
async function suggest(q: string, region: string, signal: AbortSignal): Promise<Entry[]> {
  if (!Object.hasOwn(regions, region)) throw new Issue(400, '不支持此地区。');
  const lang = regions[region][0];
  const u = new URL('https://suggestqueries.google.com/complete/search');
  u.search = new URLSearchParams({
    client: 'firefox',
    hl: lang,
    gl: region,
    q: q + ' vs ',
    ie: 'utf-8',
    oe: 'utf-8',
  }).toString();
  const res = await fetch(u, { headers: { 'Accept-Language': lang, Accept: 'application/json' }, signal });
  if (!res.ok) throw new Issue(502, 'Google 联想暂不可用 (' + res.status + ')。');
  const data = JSON.parse(await res.text())[1] || [];
  const prefix = titleKey(q) + ' vs ';
  const terms = new Set<string>();
  for (const raw of data) {
    if (typeof raw !== 'string') continue;
    const text = titleKey(clean(raw));
    const term = text.startsWith(prefix) ? text.slice(prefix.length).trim() : '';
    if (term && term !== titleKey(q) && term.length <= 140) terms.add(term);
  }
  return [...terms].slice(0, 10).map((title) => ({ title, summary: '' }));
}
export async function graph(b: Record<string, any>) {
  const q = clean(String(b.q || '')).slice(0, 140);
  if (!q || !['versus', 'topic', 'search', 'summary'].includes(b.type))
    throw new Issue(400, '请输入关键词并选择图谱。');
  const id = JSON.stringify([b.type, titleKey(q), b.lang, b.region]);
  const old = cache.get(id);
  if (old && old.until > Date.now()) return old.data;
  const signal = AbortSignal.timeout(14000);
  const data =
    b.type === 'versus'
      ? await suggest(q, String(b.region || 'us').toLowerCase(), signal)
      : await wikiRead({ type: b.type, q, lang: b.lang }, signal, true);
  if (cache.size > 450) cache.delete(cache.keys().next().value!);
  cache.set(id, { data, until: Date.now() + (b.type === 'versus' ? 86400000 : 1800000) });
  return data;
}
