import { registry, scopedSources } from './source-router';
import { indexControl } from './coverage';
import { read, dateAt, type Item } from './store';

// Pick a single eligible property per wake-up. Never accept a site, user or
// list of URLs from the worker. The same CAS reservation guards foreground runs.
export async function runIndexRotation(env: Cloudflare.Env, owner: string) {
  const sites = (await registry(env, owner)).value.entries;
  const today = dateAt();
  let candidate = '',
    oldest = Infinity;
  for (const { site } of sites) {
    const { value: p } = await read<Item>(env, owner, '@rotation:' + site, {});
    if (p.enabled !== true || (p.date === today && (p.error || p.delay > Date.now() || p.used >= p.limit)))
      continue;
    const last = Date.parse(p.last) || 0;
    if (last < oldest) {
      candidate = site;
      oldest = last;
    }
  }
  if (!candidate) return;
  return indexControl(await scopedSources(env, owner), owner, { action: 'tick', site: candidate });
}
