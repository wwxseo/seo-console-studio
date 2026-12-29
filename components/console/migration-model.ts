import { csvCells } from '../../lib/seo/inspection';
import type { Obj } from './data';
const countDays = (a: string, b: string) =>
  Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1);
const root = (s: string) =>
  s.startsWith('sc-domain:') ? 'https://' + s.slice('sc-domain:'.length) : s.replace(/\/$/, '');
type Mapping = [string, string][];
export type Config = {
  old_site: string;
  old_prefix: string;
  new_prefix: string;
  migration_date: string;
  table: Mapping;
  rules: string;
};
const convert = (s: string) => {
  if (/^https?:\/\/$/i.test(s)) return '/';
  if (!/^https?:\/\//i.test(s)) return s.startsWith('/') ? s : '/' + s;
  try {
    const u = new URL(s);
    const str = u.pathname + u.search;
    try {
      return decodeURI(str);
    } catch {
      return str;
    }
  } catch {
    throw Error('网址格式不正确。');
  }
};
const trim = (s: string) => s.replace(/\/$/, '') || '/';
const full = (s: string, prefix: string) => (prefix && !prefix.startsWith('/') ? prefix : root(s) + prefix);
export function rulePairs(raw: string) {
  return Array.from(
    new Set(
      raw
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ).map((v) => {
    const at = v.indexOf('=>');
    if (at < 1) throw new Error('路径改写规则需用 => 分隔。');
    const pattern = v.slice(0, at).trim();
    if (pattern.length > 512) throw new Error('规则表达式过长。');
    return {
      regex: new RegExp(pattern),
      replacement: v
        .slice(at + 2)
        .trim()
        .replace(/\\(\d+)/g, '$$$1'),
    };
  });
}

export function mappingFromText(source: string) {
  const matrix = csvCells(source.replace(/^\uFEFF/, ''));
  const head = (matrix[0] || []).map((x) => x.toLowerCase().replace(/[_-]+/g, ' ').trim());
  const origin = head.findIndex((t) =>
    /^(address|source|from|old|旧网址|旧地址|旧链接|old url|from url|source url|original url|original address|redirect from|url)$/.test(
      t,
    ),
  );
  const final = head.findIndex((t) =>
    /^(destination|to|new|新网址|新地址|新链接|new url|to url|destination url|redirect url|redirect uri|redirect to|redirect address|final address|final url|location)$/.test(
      t,
    ),
  );
  const a = origin >= 0 ? origin : final === 0 ? 1 : 0,
    b = final >= 0 ? final : a === 1 ? 0 : 1;
  const list: Mapping = [];
  for (const row of matrix.slice(origin >= 0 || final >= 0 ? 1 : 0)) {
    if (!row[a] || !row[b]) continue;
    list.push([row[a], row[b]]);
  }
  if (!list.length || list.length > 5000)
    throw Error('请提供 1 至 5,000 行旧网址、新网址两列的 CSV 或 TSV。');
  return list;
}
export function remapPages(config: Config, newSite: string, before: Obj, recent: Obj, oldRecent?: Obj) {
  const map = new Map(config.table.map(([a, b]) => [trim(convert(a)), convert(b)]));
  const rules = rulePairs(config.rules),
    newPages = new Map<string, Obj>((recent.rows || []).map((r: Obj) => [trim(convert(r.page)), r]));
  const prefixPath = (site: string, prefix: string) =>
    !prefix || /^https?:\/\/$/i.test(prefix) ? '' : trim(convert(full(site, prefix))).replace(/^\/$/, '');
  const prevPrefix = prefixPath(config.old_site, config.old_prefix),
    nextPrefix = prefixPath(newSite, config.new_prefix);
  const matched = new Set<string>(),
    previous = new Map<string, Obj>((oldRecent?.rows || []).map((r: Obj) => [trim(convert(r.page)), r]));
  const beforeDays = countDays(before.start_date, before.end_date),
    afterDays = countDays(recent.start_date, recent.end_date);
  const originals = new Map<string, Obj>((before.rows || []).map((r: Obj) => [trim(convert(r.page)), r]));
  for (const [key, r] of previous)
    if (!originals.has(key)) originals.set(key, { page: r.page, clicks: 0, impressions: 0 });
  const rows: Obj[] = [...originals.values()].map((r: Obj) => {
    const k = trim(convert(r.page)),
      rewrite = rules.find((rule) => rule.regex.test(k));
    const key = trim(
      map.get(k) ??
        (rewrite
          ? k.replace(rewrite.regex, rewrite.replacement)
          : nextPrefix + (prevPrefix && k.startsWith(prevPrefix) ? k.slice(prevPrefix.length) : k)
        ).replace(/\/{2,}/g, '/'),
    );
    const dest = newPages.get(key),
      legacy = previous.get(k);
    matched.add(key);
    return {
      old_url: r.page,
      new_url: dest?.page ?? null,
      target: map.has(k) || rewrite ? root(newSite) + (key.startsWith('/') ? '' : '/') + key : null,
      match: map.has(k) ? 'map' : rewrite ? 'rule' : 'path',
      before_clicks: r.clicks / beforeDays,
      recent_clicks: (dest?.clicks || 0) / afterDays,
      before_impressions: r.impressions / beforeDays,
      recent_impressions: (dest?.impressions || 0) / afterDays,
      old_recent_clicks: (legacy?.clicks || 0) / afterDays,
      old_recent_impressions: (legacy?.impressions || 0) / afterDays,
      status: dest ? 'ok' : 'missing',
    };
  });
  for (const [k, r] of newPages)
    if (!matched.has(k))
      rows.push({
        old_url: null,
        new_url: r.page,
        target: null,
        match: null,
        before_clicks: null,
        before_impressions: null,
        old_recent_clicks: null,
        old_recent_impressions: null,
        recent_clicks: r.clicks / afterDays,
        recent_impressions: r.impressions / afterDays,
        status: 'new_only',
      });
  // The comparison service rounds daily values before ranking. Exact
  // half-tenths use the nearest even tenth, including 3.25 -> 3.2.
  for (const row of rows) {
    for (const key of [
      'before_clicks',
      'before_impressions',
      'recent_clicks',
      'recent_impressions',
      'old_recent_clicks',
      'old_recent_impressions',
    ]) {
      if (row[key] == null) continue;
      const v = row[key] * 10,
        base = Math.floor(v);
      row[key] = (v - base === 0.5 ? base + (base % 2) : Math.round(v)) / 10;
    }
  }
  const volume = (row: Obj) => Math.max(row.before_impressions || 0, row.recent_impressions || 0);
  return rows.sort(
    (a, b) =>
      volume(b) - volume(a) ||
      Number(!!b.old_url) - Number(!!a.old_url) ||
      (a.old_url || a.new_url).localeCompare(b.old_url || b.new_url),
  );
}
