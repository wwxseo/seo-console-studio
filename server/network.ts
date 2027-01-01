import { Agent } from 'undici';
import ipaddr from 'ipaddr.js';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';

// All outgoing requests, including XML sitemap reads, use the checked address.
// Resolve at connection time and never follow an HTTP redirect with credentials.
export function publicAddress(s: string) {
  try {
    return ipaddr.process(s).range() === 'unicast';
  } catch {
    return false;
  }
}
// Some local TUN resolvers return a synthetic benchmark address. Enable only
// for the fixed HTTPS API paths, with normal TLS and a separate connection pool.
export function officialEndpoint(u: URL) {
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false;
  const p = u.pathname;
  switch (u.hostname) {
    case 'gmail.googleapis.com':
      return p === '/gmail/v1/users/me/messages/send';
    case 'oauth2.googleapis.com':
      return p === '/token';
    case 'www.googleapis.com':
      return p.startsWith('/webmasters/v3/sites/');
    case 'searchconsole.googleapis.com':
      return p === '/v1/urlInspection/index:inspect';
    case 'api.indexnow.org':
      return p === '/indexnow' && !u.search;
    case 'ssl.bing.com':
      return p.startsWith('/webmaster/api.svc/json/');
    case 'api.webmaster.yandex.net':
      return p === '/v4/user' || p.startsWith('/v4/user/');
    default:
      return false;
  }
}
export function validDestination(address: string, tun: boolean) {
  if (publicAddress(address)) return true;
  if (!tun) return false;
  try {
    const parts = ipaddr.process(address).toByteArray();
    return parts.length === 4 && parts[0] === 198 && (parts[1] === 18 || parts[1] === 19);
  } catch {
    return false;
  }
}
export function network(demo: boolean) {
  const original = globalThis.fetch;
  const pool = (tun: boolean) =>
    new Agent({
      connect: {
        lookup(host, options, callback) {
          lookup(host, { all: true, verbatim: false, family: tun ? 4 : 0 }, (error, entries) => {
            const deny = () => callback(error || new Error('Non-public destination'), '', 4);
            if (error || !entries.length || entries.some((v) => !validDestination(v.address, tun)))
              return deny();
            const list = entries.filter((v) => !options.family || v.family === options.family);
            if (!list.length) return deny();
            if (options.all) callback(null, list);
            else callback(null, list[0].address, list[0].family);
          });
        },
      },
    });
  const dispatcher = pool(false);
  const official = !demo && process.env.WEBMASTER_TUN_DNS === '1' ? pool(true) : null;
  globalThis.fetch = (async (target: RequestInfo | URL, options?: RequestInit) => {
    const u = new URL(target instanceof Request ? target.url : String(target));
    if (
      demo ||
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      isIP(u.hostname.replace(/^\[|\]$/g, '')) ||
      !u.hostname.includes('.')
    )
      throw Error('External request denied');
    const init = {
      ...options,
      redirect: options?.redirect === 'manual' ? ('manual' as const) : ('error' as const),
      dispatcher: official && officialEndpoint(u) ? official : dispatcher,
    };
    return original(target, init);
  }) as typeof fetch;
  return {
    async close() {
      await Promise.all([dispatcher.close(), official?.close()]);
    },
    async destroy() {
      await Promise.all([dispatcher.destroy(), official?.destroy()]);
    },
  };
}
