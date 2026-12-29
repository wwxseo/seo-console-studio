// The provider occasionally returns no percentage (e.g. no prior clicks).
// Empty values belong after all measurements, including negative and zero.
export function sortPortfolio(
  sites: string[],
  mode: string,
  pins: string[],
  order: string[],
  delta: (site: string) => number | null | undefined,
  due: (site: string) => number,
) {
  const pinSet = new Set(pins);
  const saved = new Map(order.map((s, i) => [s, i]));
  const index = (s: string) => saved.get(s) ?? order.length;
  return [...sites].sort((a, b) => {
    const group = Number(pinSet.has(b)) - Number(pinSet.has(a));
    if (group) return group;
    if (mode === 'due') return due(b) - due(a) || index(a) - index(b);
    if (mode === 'gain' || mode === 'loss') {
      const aa = delta(a),
        bb = delta(b);
      const haveA = Number.isFinite(aa),
        haveB = Number.isFinite(bb);
      if (haveA !== haveB) return Number(haveB) - Number(haveA);
      if (haveA && aa !== bb) return mode === 'gain' ? bb! - aa! : aa! - bb!;
    }
    return index(a) - index(b);
  });
}
export const siteTagLimit = 10;
export const tagLength = 32;
export function tagChoices(raw: string, choices: string[]) {
  const name = raw.trim();
  const find = name.toLowerCase();
  const matches = choices.filter((s) => s.toLowerCase().includes(find));
  const exact = matches.find((s) => s.toLowerCase() === find);
  return { name, matches, exact, canCreate: !!name && !exact && name.length <= tagLength };
}
export function toggleSiteTag(current: string[], value: string) {
  const tag = value.trim();
  if (current.includes(tag)) return current.filter((s) => s !== tag);
  if (
    !tag ||
    tag.length > tagLength ||
    current.length >= siteTagLimit ||
    current.some((s) => s.toLowerCase() === tag.toLowerCase())
  )
    return current;
  return [...current, tag];
}

export function portfolioDay(value: string | undefined, english = false) {
  if (!value) return ['—', '—'];
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime())) return ['—', value];
  const locale = english ? 'en-US' : 'zh-CN';
  const week = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(date);
  const label = new Intl.DateTimeFormat(locale, {
    month: english ? 'short' : 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  return [week + ' · ' + date.getUTCFullYear(), label];
}

export function portfolioCursor(key: string, index: number, length: number) {
  if (length < 1 || key === 'Escape') return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (key === 'ArrowRight' || key === 'ArrowUp') return Math.min(length - 1, index + 1);
  if (key === 'ArrowLeft' || key === 'ArrowDown') return index < 0 ? length - 1 : Math.max(0, index - 1);
  return index;
}
