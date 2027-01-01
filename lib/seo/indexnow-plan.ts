export type Versions = Record<string, number>;
export function eligible(site: string, raw: string) {
  try {
    const url = new URL(raw);
    if (
      url.origin !== new URL(site).origin ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      /[?#\\]/.test(raw) ||
      /%(?:2f|5c|00)/i.test(raw) ||
      url.href.length > 2048
    )
      return '';
    const path = url.pathname.replace(/\/$/, '');
    return /^\/(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*\/)?(?:blogs\/[^/]+\/[^/]+|pages\/[^/]+)$/i.test(path)
      ? path
      : '';
  } catch {
    return '';
  }
}
export function contentMaps(site: string, links: string[]) {
  return [
    ...new Set(
      links.filter((s) => {
        try {
          const url = new URL(s);
          return (
            url.origin === new URL(site).origin &&
            /^\/(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*\/)?sitemap_(articles|pages)(?:_\d+)?\.xml$/i.test(
              url.pathname,
            )
          );
        } catch {
          return false;
        }
      }),
    ),
  ];
}
export function versions(site: string, raw: string) {
  if (!/<\/urlset\s*>/i.test(raw)) throw Error('Incomplete sitemap');
  const items: Versions = {};
  for (const [, body] of raw.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url\s*>/gi)) {
    const loc = /<loc\b[^>]*>\s*([^<]+?)\s*<\/loc>/i.exec(body)?.[1];
    if (!loc) continue;
    const path = eligible(site, loc.replaceAll('&amp;', '&'));
    if (!path) continue;
    const stamp = Date.parse(/<lastmod\b[^>]*>\s*([^<]+?)\s*<\/lastmod>/i.exec(body)?.[1] || '');
    items[path] = Math.max(items[path] || 0, Number.isFinite(stamp) ? stamp : 0);
  }
  return items;
}
// Unlisted URLs remain in the ledger. A partial sitemap or temporary removal cannot
// turn an old page into a new one. A missing timestamp is not an edit.
export function planBatch(known: Versions | undefined, current: Versions, limit = 100) {
  const next = { ...known },
    batch: Versions = {};
  let pending = 0,
    fresh = 0,
    changed = 0;
  for (const [path, stamp] of Object.entries(current)) {
    if (!known || (known[path] === 0 && stamp)) {
      next[path] = stamp;
      continue;
    }
    if (path in known && stamp <= known[path]) continue;
    if (pending++ >= limit) continue;
    batch[path] = stamp;
    if (path in known) changed++;
    else fresh++;
  }
  return { next, batch, pending, fresh, changed };
}
