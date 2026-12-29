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
export function network(demo: boolean) {
  const original = globalThis.fetch;
  const dispatcher = new Agent({
    connect: {
      lookup(host, options, callback) {
        lookup(host, { all: true, verbatim: false }, (error, entries) => {
          const deny = () => callback(error || new Error('Non-public destination'), '', 4);
          if (error || !entries.length || entries.some((v) => !publicAddress(v.address))) return deny();
          const list = entries.filter((v) => !options.family || v.family === options.family);
          if (!list.length) return deny();
          if (options.all) callback(null, list);
          else callback(null, list[0].address, list[0].family);
        });
      },
    },
  });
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
      dispatcher,
    };
    return original(target, init);
  }) as typeof fetch;
  return dispatcher;
}
