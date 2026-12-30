import { type Item } from './store';
const prefix = '@recent-report:';
export async function forgetReports(env: Cloudflare.Env, user: string) {
  if (!env.DB) return;
  await env.DB.prepare('DELETE FROM preferences WHERE user_id=? AND pref_key GLOB ?')
    .bind(user, prefix + '*')
    .run();
}
export async function browserRead(
  env: Cloudflare.Env,
  user: string,
  name: string,
  args: Item,
  fresh: () => Promise<any>,
  refresh = false,
) {
  return { data: await fresh(), reused: false };
}
