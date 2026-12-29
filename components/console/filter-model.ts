import type { Filter, Obj } from './data';
import regions from '../../lib/seo/regions.json';

export const presetNames: Obj = {
  cheat1: '内容选题',
  cheat2: '长尾词（5 个词及以上）',
  cheat3: '对比与替代品搜索',
  cheat4: '故障排查与痛点',
  cheat5: '资讯类宽泛过滤',
  cheat6: '排除子目录语言版本',
};
const displayNames = new Map<string, Intl.DisplayNames>();
export function countryName(code: string, lang = 'zh') {
  try {
    const cc = (regions as Obj)[code.toLowerCase()] || code.toUpperCase();
    const key = lang === 'en' ? 'en' : 'zh-CN';
    if (!displayNames.has(key)) displayNames.set(key, new Intl.DisplayNames([key], { type: 'region' }));
    return displayNames.get(key)?.of(cc) || code;
  } catch {
    return code;
  }
}
/** The country picker reports shares within the twenty ranked markets.
 * All remaining ISO regions are searchable but have no metric in this picker. */
export function filterChoices(
  rows: Obj[],
  kind: string,
  search = '',
  selected = '',
): { rows: Obj[]; total: number } {
  if (kind !== 'country' && kind !== 'device') return { rows: [], total: 0 };
  const order = ['DESKTOP', 'MOBILE', 'TABLET'];
  const ranked =
    kind === 'country'
      ? rows.slice(0, 20)
      : rows.slice().sort((a, b) => order.indexOf(a.device) - order.indexOf(b.device));
  const total = ranked.reduce((n, row) => n + (Number(row.clicks) || 0), 0);
  if (kind === 'device') return { rows: ranked, total };
  const query = search.toLocaleLowerCase().trim();
  const present = new Set(ranked.map((r) => r.country.toLowerCase()));
  const available: Obj[] = [...ranked];
  const extra = (id: string) => {
    if (id && !present.has(id)) {
      available.push({ country: id });
      present.add(id);
    }
  };
  extra(selected.toLowerCase());
  if (query) for (const id of Object.keys(regions)) extra(id);
  return {
    total,
    rows: query
      ? available.filter(({ country: c }) =>
          [c, (regions as Obj)[c.toLowerCase()], countryName(c, 'en'), countryName(c, 'zh')].some(
            (v) => v && String(v).toLocaleLowerCase().includes(query),
          ),
        )
      : available,
  };
}
export const escapeRx = (s: string) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
export const brandDim = 'brandedClassification';
export const brandLabel = (value: string) =>
  value === 'BRANDED' ? '品牌词' : value === 'NON_BRANDED' ? '非品牌词' : '全部';
export const deviceLabel = (v: string) =>
  (({ DESKTOP: '电脑', MOBILE: '手机', TABLET: '平板' }) as Obj)[v?.toUpperCase()] || v;
export const keyForFilter = (f: Filter) => (f.dimension === brandDim ? 'brand' : f.dimension);
export function normalizedFilter(f: Filter) {
  const raw = f.expression.trim();
  if (
    !['query', 'page'].includes(f.dimension) ||
    !['contains', 'notContains', 'equals', 'notEquals'].includes(f.operator)
  )
    return { ...f, expression: raw };
  const words = [
    ...new Set(
      raw
        .split(/[,，\n]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  if (words.length < 2) return { ...f, expression: words[0] || '' };
  const neg = f.operator === 'notContains' || f.operator === 'notEquals';
  const exact = f.operator === 'equals' || f.operator === 'notEquals';
  const or = '(' + words.map(escapeRx).join('|') + ')';
  return {
    ...f,
    operator: neg ? 'excludingRegex' : 'includingRegex',
    expression: exact ? '^' + or + '$' : '(?i)' + or,
  };
}
export function compactFilters(filters: Filter[]) {
  const out: Filter[] = [];
  for (const current of filters) {
    if (!current.expression.trim()) continue;
    if (['country', 'device', brandDim].includes(current.dimension)) {
      const old = out.findIndex((f) => f.dimension === current.dimension);
      if (old !== -1) out.splice(old, 1);
    }
    if (
      !out.some(
        (f) =>
          f.dimension === current.dimension &&
          f.expression === current.expression &&
          f.operator === current.operator,
      )
    )
      out.push(current);
  }
  return out;
}
export function compatible(filters: Filter[]) {
  const branded = filters.some((f) => f.dimension === brandDim);
  return !(branded && filters.some((f) => f.dimension === 'query'));
}
export function mergeGroups(native: Obj[], custom: Obj[], lang = 'zh') {
  const overrides = new Map(custom.map((x) => [x.id, x]));
  const visible = native.map((x) => {
    const local = overrides.get(x.id);
    if (local) {
      overrides.delete(x.id);
      return x.local ? x : local;
    }
    return !x.local && lang !== 'en' && presetNames[x.id]
      ? { ...x, name: presetNames[x.id], sourceName: x.name }
      : x;
  });
  return [...visible, ...overrides.values()].filter((x) => !x.hidden);
}
export const isContent = (g: Obj) => g.kind === 'content' || String(g.id??'').startsWith('page-') === true;
