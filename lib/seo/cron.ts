import { cloudJob } from './cloud-ops';
import { runDueMail } from './daily';
import { refreshSearchHistory } from './refresh';
import { needDB } from './store';

export async function cron(req: Request, env: Cloudflare.Env) {
  const reply = (status: number, body: unknown = {}) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  const secret = (env as Cloudflare.Env & { STUDIO_CRON_SECRET?: string }).STUDIO_CRON_SECRET;
  const time = req.headers.get('X-Job-Time') || '';
  const action = req.headers.get('X-Job-Action') || '';
  const token = req.headers.get('X-Job-Mac') || '';
  if (
    req.method !== 'POST' ||
    req.headers.has('origin') ||
    !secret ||
    secret.length < 40 ||
    !['status', 'next', 'retry', 'mail', 'ops'].includes(action) ||
    !/^\d{13}$/.test(time) ||
    Math.abs(Date.now() - Number(time)) > 90000 ||
    !/^[-A-Za-z0-9+/]{43}=$/.test(token) ||
    token.includes('-')
  )
    return reply(403);
  try {
    const body = action === 'ops' ? await req.text() : '';
    if (body.length > 8192) return reply(413);
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const mac = Uint8Array.from(atob(token), (c) => c.charCodeAt(0));
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        key,
        mac,
        enc.encode(['studio-daily-v1', time, action, ...(action === 'ops' ? [body] : [])].join('\n')),
      ))
    )
      return reply(403);
    const id = 'owner';
    if (action === 'ops') return reply(200, await cloudJob(env, id, JSON.parse(body)));
    if (action === 'mail') return reply(200, await runDueMail(env, id));
    const { day, state, complete, remaining, failed, total, warnings, retryable } =
      await refreshSearchHistory(env, id, { action });
    return reply(200, { day, state, complete, remaining, failed, total, warnings, retryable });
  } catch {
    return reply(503);
  }
}
