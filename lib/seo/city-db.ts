import type { EdgeLocation } from './visit-location';
type ReadRange = (offset: number, length: number) => Promise<ArrayBuffer>;
type Index = [string, number, number];
type Entry = [string, string, string, string];
function floor<T extends Index | Entry>(rows: T[], key: string) {
  let l = 0,
    r = rows.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (rows[m][0] <= key) l = m + 1;
    else r = m;
  }
  return rows[l - 1];
}
// IPs are canonicalized by the trusted edge adapter before lookup.
function key(ip: string) {
  if (ip.includes('.'))
    return (
      '4' +
      ip
        .split('.')
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    );
  const [left, right] = ip.split('::'),
    a = left ? left.split(':') : [],
    b = right ? right.split(':') : [];
  return (
    '6' + [...a, ...Array(8 - a.length - b.length).fill('0'), ...b].map((n) => n.padStart(4, '0')).join('')
  );
}
export function cityReader() {
  let index: Index[] | undefined;
  const cache = new Map<number, Entry[]>();
  return async (read: ReadRange, ip: string) => {
    if (!index) {
      const [magic, items] = JSON.parse(new TextDecoder().decode(await read(0, 524288)));
      if (magic !== 'DBIP1' || !Array.isArray(items)) throw Error('invalid city database');
      index = items;
    }
    const k = key(ip),
      chunk = floor(index, k);
    if (!chunk) return;
    const [, offset, length] = chunk;
    if (!(length > 0 && length <= 524288 && offset >= 524288)) return;
    let rows = cache.get(offset);
    if (!rows) {
      const raw = await read(offset, length);
      const stream = new Response(raw).body!.pipeThrough(new DecompressionStream('gzip'));
      const entries: Entry[] = await new Response(stream).json();
      if (cache.size >= 8) cache.delete(cache.keys().next().value!);
      cache.set(offset, entries);
      rows = entries;
    }
    const e = floor(rows, k);
    if (e && k <= e[1]) return { country: e[2], city: e[3] };
  };
}
const lookup = cityReader();
export async function enrich(edge: EdgeLocation, read?: ReadRange) {
  if (!read || !edge.ip || edge.city || !edge.country) return edge;
  let cancel = () => {};
  try {
    const match = await Promise.race([
      lookup(read, edge.ip),
      new Promise<undefined>((resolve) => {
        const timer = setTimeout(() => resolve(undefined), 650);
        cancel = () => clearTimeout(timer);
      }),
    ]);
    if (match && match.country === edge.country && match.city)
      return { ...edge, city: match.city, localCity: true };
  } catch {
    /* An unavailable database must not break collection. */
  } finally {
    cancel();
  }
  return edge;
}
