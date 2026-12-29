export type Entry = { title: string; summary: string };
export type Lookup = { q: string; lang: string; type: 'versus' | 'topic' | 'search' | 'summary'; region?: string };
export const wikilangs: Record<string, string[]> = {
  en: ['英语', 'English'],
  zh: ['中文', 'Chinese'],
  ja: ['日语', 'Japanese'],
  ko: ['韩语', 'Korean'],
  de: ['德语', 'German'],
  fr: ['法语', 'French'],
  es: ['西班牙语', 'Spanish'],
  pt: ['葡萄牙语', 'Portuguese'],
  it: ['意大利语', 'Italian'],
  ru: ['俄语', 'Russian'],
  nl: ['荷兰语', 'Dutch'],
  pl: ['波兰语', 'Polish'],
  tr: ['土耳其语', 'Turkish'],
  ar: ['阿拉伯语', 'Arabic'],
  vi: ['越南语', 'Vietnamese'],
  id: ['印尼语', 'Indonesian'],
  th: ['泰语', 'Thai'],
};
export const regions: Record<string, string[]> = {
  us: ['en', '美国', 'US'],
  gb: ['en', '英国', 'UK'],
  au: ['en', '澳大利亚', 'Australia'],
  in: ['en', '印度', 'India'],
  cn: ['zh-CN', '中国大陆', 'Mainland China'],
  tw: ['zh-TW', '台湾', 'Taiwan'],
  hk: ['zh-HK', '香港', 'Hong Kong'],
  jp: ['ja', '日本', 'Japan'],
  kr: ['ko', '韩国', 'Korea'],
  de: ['de', '德国', 'Germany'],
  fr: ['fr', '法国', 'France'],
  es: ['es', '西班牙', 'Spain'],
  mx: ['es', '墨西哥', 'Mexico'],
  br: ['pt', '巴西', 'Brazil'],
  it: ['it', '意大利', 'Italy'],
  ru: ['ru', '俄罗斯', 'Russia'],
  nl: ['nl', '荷兰', 'Netherlands'],
  pl: ['pl', '波兰', 'Poland'],
  tr: ['tr', '土耳其', 'Türkiye'],
  sa: ['ar', '沙特阿拉伯', 'Saudi Arabia'],
  vn: ['vi', '越南', 'Vietnam'],
  id: ['id', '印度尼西亚', 'Indonesia'],
  th: ['th', '泰国', 'Thailand'],
};
export function titleKey(text: string) {
  return text.trim().replace(/[_ ]+/g, ' ').toLowerCase();
}
function snippet(s: string) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 720)
    .trim();
}
export async function wikiRead({ lang, q, type }: Lookup, signal: AbortSignal, server = false): Promise<Entry[]> {
  if (!Object.hasOwn(wikilangs, lang)) throw Error('不支持此语言。');
  const u = new URL('https://' + lang + '.wikipedia.org/w/api.php');
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    utf8: '1',
  });
  if (type === 'summary') {
    for (const [k, v] of Object.entries({
      prop: 'extracts',
      exintro: '1',
      explaintext: '1',
      exchars: '560',
      redirects: '1',
      titles: q,
    }))
      query.set(k, v);
  } else {
    for (const [k, v] of Object.entries({
      list: 'search',
      srsearch: type === 'search' ? q : 'morelike:' + q,
      srnamespace: '0',
      srlimit: type === 'search' ? '7' : '20',
      srprop: 'snippet',
    }))
      query.set(k, v);
  }
  u.search = query.toString();
  const ua = 'SEOConsoleStudio/1.0 (https://github.com/wwxseo/seo-console-studio)';
  const r = await fetch(u, {
    headers: { [server ? 'User-Agent' : 'Api-User-Agent']: ua },
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!r.ok) throw Error('Wikipedia · ' + r.status);
  const d = (await r.json()) as any;
  if (d.error) throw Error(d.error.info || 'Wikipedia request failed');
  const items: any[] = type === 'summary' ? d.query?.pages : d.query?.search;
  return (items || [])
    .filter((it) => !it.missing && it.title && (type !== 'topic' || titleKey(it.title) !== titleKey(q)))
    .map((it) => ({ title: it.title, summary: snippet(it.extract || it.snippet || '') }));
}
export function searchURL(q: string, region: string) {
  const u = new URL('https://www.google.com/search');
  u.search = new URLSearchParams({ q, hl: regions[region]?.[0] || 'en', gl: region }).toString();
  return u.href;
}
export function wikiURL(title: string, lang: string) {
  return (
    'https://' +
    (Object.hasOwn(wikilangs, lang) ? lang : 'en') +
    '.wikipedia.org/wiki/' +
    encodeURIComponent(title.replaceAll(' ', '_'))
  );
}
