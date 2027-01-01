import ipaddr from 'ipaddr.js';
import snapshot from './crawler-ranges.json';

export type LiveVisit = {
  sid: string;
  last: number;
  pages: { at: number; path: string; events: string[] }[];
  seconds: number;
  warning: string;
  waCount: number;
  quoted?: boolean;
  ip?: string;
  geoSources?: { ip?: string };
};

export const onlineAt = (last: number, now: number) => now - last < 120_000;
const networks = Object.entries(snapshot.networks).flatMap(([name, prefixes]) =>
  prefixes.map((prefix) => ({ name, range: ipaddr.parseCIDR(prefix) })),
);

// Never send addresses off-site. A masked network is useful only when contained
// entirely within a published range. It must never serve as a shared visitor key.
function network(ip: string) {
  const masked = ip.endsWith('*');
  const v4 = ip.includes('.');
  if (masked && !(v4 ? /^(?:\d{1,3}\.){3}\*$/ : /^(?:[\da-f]{1,4}:){3}\*$/i).test(ip)) return;
  try {
    const address = ipaddr.parse(masked ? ip.slice(0, -1) + (v4 ? '0' : ':') : ip);
    const match = networks.find(
      ({ range }) =>
        (!masked || range[1] <= (v4 ? 24 : 48)) && address.kind() === range[0].kind() && address.match(range),
    );
    return { provider: match?.name, exact: masked ? '' : address.toString() };
  } catch {
    return;
  }
}

const shortSingle = (r: LiveVisit) =>
  r.pages.length === 1 && Number.isFinite(r.seconds) && r.seconds >= 0 && r.seconds < 10;

// One site's Shanghai day, after all pages and quotation events have been joined.
export function liveWarnings(visits: LiveVisit[]) {
  const warnings = new Map<string, string>();
  const clusters = new Map<string, LiveVisit[]>();
  const cache = new Map<string, ReturnType<typeof network>>();
  for (const r of visits) {
    if (r.warning || !r.ip || r.geoSources?.ip !== '服务端') continue;
    if (!cache.has(r.ip)) cache.set(r.ip, network(r.ip));
    const net = cache.get(r.ip);
    if (net?.provider) {
      warnings.set(r.sid, '匹配 ' + net.provider + ' 公开爬虫网段（' + snapshot.asOf + '）');
    } else if (net?.exact && shortSingle(r) && !r.waCount && !r.quoted && !r.pages[0].events.length) {
      const group = clusters.get(net.exact) || [];
      group.push(r);
      clusters.set(net.exact, group);
    }
  }
  for (const group of clusters.values()) {
    if (group.length < 5) continue;
    group.sort((a, b) => a.pages[0].at - b.pages[0].at);
    const paths = new Map<string, number>();
    let start = 0,
      marked = 0;
    for (let i = 0; i < group.length; i++) {
      const page = group[i].pages[0];
      paths.set(page.path, (paths.get(page.path) || 0) + 1);
      while (page.at - group[start].pages[0].at > 60_000) {
        const path = group[start++].pages[0].path;
        const count = paths.get(path)! - 1;
        if (count) paths.set(path, count);
        else paths.delete(path);
      }
      if (paths.size < 5) continue;
      // Mark each qualifying session at most once even for overlapping bursts.
      for (marked = Math.max(marked, start); marked <= i; marked++)
        warnings.set(group[marked].sid, '同一 IP 在 60 秒内短访至少 5 个不同路径，均为单页且无联系事件');
    }
  }
  return warnings;
}

export function liveVisibility<T extends LiveVisit>(
  visits: T[],
  now: number,
  hideBots = true,
  hideShort = true,
) {
  const warnings = liveWarnings(visits);
  const rows: T[] = [];
  let bots = 0,
    short = 0;
  for (const r of visits) {
    const warning = r.warning || warnings.get(r.sid);
    const keep =
      onlineAt(r.last, now) ||
      r.waCount > 0 ||
      r.quoted ||
      r.pages.some((p) => p.events.length) ||
      (r.pages.length > 1 && r.seconds < 10);
    // Disjoint reasons let the operator restore either group independently.
    if (!keep && warning && hideBots) bots++;
    else if (!keep && !warning && hideShort && shortSingle(r)) short++;
    else rows.push(warning && !r.warning ? { ...r, warning } : r);
  }
  return { rows, bots, short };
}
