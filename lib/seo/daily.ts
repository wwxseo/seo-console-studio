import { registry, scopedSources } from './source-router';
import { mailControl, due } from './mail';
import { read, type Item } from './store';

// Never accept recipients, URLs or message text from a scheduled caller.
export async function runDueMail(env: Cloudflare.Env, owner: string) {
  const tally = { sent: 0, skipped: 0, failed: 0, remaining: 0 };
  const sender = await read<Item>(env, owner, '@outgoing-mail', {});
  if (!sender.value.sealed) return tally;
  const scoped = await scopedSources(env, owner);
  const book = await registry(scoped, owner);
  let budget = 1;
  for (const { site } of book.value.entries) {
    const conf = await read<Item>(env, owner, '@report-email:' + site, {});
    if (conf.value.senderVersion !== sender.updated) continue;
    for (const kind of due(conf.value)) {
      if (!budget) {
        tally.remaining++;
        continue;
      }
      budget--;
      try {
        const outcome: Item = await mailControl(
          scoped,
          { id: owner, email: env.SITE_OWNER_EMAIL || '' },
          { site, action: 'tick', kind },
        );
        if (outcome.accepted) tally.sent++;
        else tally.skipped++;
      } catch {
        tally.failed++;
      }
    }
  }
  return tally;
}
