type Row = Record<string, any>;
export type EdgeLocation = { ip?: string; country?: string; city?: string; localCity?: boolean };
const origin = (server: boolean, value: string) => (!value ? '' : server ? '服务端' : '浏览器');

function country(v: unknown) {
  return typeof v === 'string' && /^(?!XX|ZZ)[A-Z]{2}$/i.test(v) ? v.toUpperCase() : '';
}
function city(v: unknown) {
  return typeof v === 'string' && /^[\p{L}\p{M} .’'-]{1,80}$/u.test(v) && /\p{L}/u.test(v) ? v.trim() : '';
}

// Do not use addresses supplied in forwarding lists or Cloudflare's cross-zone Worker sentinel.
function address(value: unknown) {
  if (typeof value !== 'string' || value.length > 45) return '';
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    const [a, b] = value.split('.').map(Number);
    if (
      [0, 10, 127].includes(a) ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 100 && b >= 64 && b <= 127)
    )
      return '';
    return value.split('.').every((n) => String(Number(n)) === n && Number(n) < 256) ? value : '';
  }
  if (!/^[\da-f:]+$/i.test(value) || !value.includes(':')) return '';
  try {
    const ip = new URL('https://[' + value + ']/').hostname.slice(1, -1);
    if (!/^[23][a-f\d]{3}:/i.test(ip) || ip === '2a06:98c0:3600::103') return '';
    return ip;
  } catch {
    return '';
  }
}
function serverAddress(v: unknown) {
  const ip = address(v);
  if (!ip) return '';
  if (ip.includes('.')) return ip.split('.').slice(0, 3).join('.') + '.*';
  const [l, r] = ip.split('::');
  const left = l ? l.split(':') : [],
    right = r ? r.split(':') : [];
  return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right].slice(0, 3).join(':') + ':*';
}
function browserAddress(v: unknown) {
  if (typeof v !== 'string') return '';
  if (/^(?:\d{1,3}\.){3}\*$/.test(v)) return serverAddress(v.slice(0, -1) + '1');
  return /^(?:[a-f\d]{1,4}:){3}\*$/i.test(v) ? v.toLowerCase() : '';
}
// Only use metadata from an explicitly configured direct peer which overwrites all three headers.
export function proxyLocation(
  peer: string,
  allow: string,
  h: Record<string, string | string[] | undefined>,
): EdgeLocation {
  const normalize = (s: string) => s.trim().replace(/^::ffff:/i, '');
  if (!peer || !allow.split(',').some((v) => normalize(v) === normalize(peer))) return {};
  const ip = address(h['cf-connecting-ip']);
  if (!ip) return {};
  const code = country(h['cf-ipcountry']);
  let town = '';
  if (code && typeof h['cf-ipcity'] === 'string') {
    try {
      town = city(decodeURIComponent(h['cf-ipcity']));
    } catch {
      /* malformed city */
    }
  }
  return { ip, country: code, city: town };
}

export function locate(old: Row | null, body: Row, edge: EdgeLocation = {}) {
  const serverIP = serverAddress(edge.ip);
  const clientIP = browserAddress(body.ip);
  const prior = old?.geoSources;
  const ip = serverIP || (prior?.ip === '服务端' && old?.ip) || clientIP || old?.ip || '';
  const changed = !!(ip && old?.ip && ip !== old.ip);
  const sameClient = !clientIP || ip === clientIP;
  const ec =
      (serverIP && country(edge.country)) ||
      (!changed && prior?.country === '服务端' && country(old?.country)) ||
      '',
    bc = sameClient ? country(body.country) : '';
  const code = ec || bc || (!changed && old?.country) || '';
  const keep = !changed && old?.country === code;
  const serverCity =
    (serverIP && country(edge.country) && city(edge.city)) ||
    (keep && (prior?.city === '服务端' || prior?.city === '服务端城市库') && city(old?.city)) ||
    '';
  const clientCity = sameClient && bc === code && bc ? city(body.city) : '';
  const alternate =
    clientCity || (keep && (old?.browserCity || (prior?.city === '浏览器' && old?.city))) || '';
  const town = serverCity || clientCity || (keep && old?.city) || '';
  return {
    ip,
    country: code,
    city: town,
    browserCity:
      serverCity && alternate && alternate.toLowerCase() !== town.toLowerCase() ? alternate : undefined,
    geoSources: {
      ip: origin(!!serverIP || prior?.ip === '服务端', serverIP || clientIP) || old?.geoSources?.ip || '',
      country: origin(!!ec, ec || bc) || (!changed && old?.geoSources?.country) || '',
      city: serverCity
        ? edge.localCity || (!edge.city && prior?.city === '服务端城市库')
          ? '服务端城市库'
          : '服务端'
        : origin(false, clientCity) || (keep && old?.geoSources?.city) || '',
    },
  };
}
