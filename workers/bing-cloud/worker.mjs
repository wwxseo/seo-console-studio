import { DurableObject } from 'cloudflare:workers';
import { acquire, chromium, endpointURLString, launch } from '@cloudflare/playwright';
import { reportUrl, collect, hasDashboard, inspect } from './reports.mjs';

// Reconnect to the same persistent default tab for the five-minute user sign-in.
const connect = (binding, sessionId) => chromium.connectOverCDP(endpointURLString(binding, { sessionId }));
const enc = new TextEncoder(),
  minute = 60000,
  day = 86400000;
const reply = (state, status = 200) =>
  Response.json(state, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });
const fail = () => reply({ state: 'unavailable' }, 503);
export default {
  async fetch(req, env) {
    if (
      req.method !== 'POST' ||
      new URL(req.url).pathname !== '/v1' ||
      !env.SYNC_KEY ||
      !env.SEAL_KEY ||
      Number(req.headers.get('content-length')) > 8192
    )
      return new Response(null, { status: 404 });
    try {
      const body = await req.text(),
        time = req.headers.get('x-studio-time'),
        signature = req.headers.get('x-studio-mac');
      if (
        body.length > 8192 ||
        !/^\d{13}$/.test(time) ||
        Math.abs(Date.now() - Number(time)) > 90000 ||
        !signature
      )
        return reply({}, 403);
      const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(env.SYNC_KEY),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      if (
        !(await crypto.subtle.verify(
          'HMAC',
          key,
          Uint8Array.from(atob(signature), (c) => c.charCodeAt(0)),
          enc.encode(time + '\n' + body),
        ))
      )
        return reply({}, 403);
      const input = JSON.parse(body);
      if (
        !/^[a-f0-9]{64}$/.test(input.id) ||
        !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/$/.test(input.site) ||
        !['start', 'finish', 'run', 'read', 'disconnect', 'inspect'].includes(input.op)
      )
        return reply({}, 400);
      return await env.REPORTS.getByName(input.id + '|' + input.site).fetch('https://private.invalid/', {
        method: 'POST',
        body,
      });
    } catch {
      return fail();
    }
  },
};
export class BingReports extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.db = ctx.storage;
    this.busy = false;
  }
  async key() {
    const data = enc.encode(this.env.SEAL_KEY + '|' + this.ctx.id.toString());
    return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', data), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
  }
  async seal(v) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return {
      iv,
      bytes: await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await this.key(),
        enc.encode(JSON.stringify(v)),
      ),
    };
  }
  async open(v) {
    return JSON.parse(
      new TextDecoder().decode(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, await this.key(), v.bytes),
      ),
    );
  }
  async close(id) {
    if (!id) return;
    try {
      const b = await connect(this.env.BROWSER, id);
      await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {});
      await b.close().catch(() => {});
    } catch {}
  }
  async fetch(request) {
    const { op, site, after, paths } = await request.json();
    if (this.busy) return reply({ state: 'busy' }, 409);
    this.busy = true;
    try {
      const s = (await this.db.get('status')) || { state: 'login' },
        login = await this.db.get('login');
      if (op === 'disconnect') {
        await this.db.deleteAlarm();
        await this.db.deleteAll();
        await this.close(login?.id);
        return reply({ state: 'off' });
      }
      if (op === 'start') {
        await this.close(login?.id);
        const { sessionId } = await acquire(this.env.BROWSER, { keep_alive: 300000, recording: false });
        const b = await connect(this.env.BROWSER, sessionId);
        try {
          const ctx = b.contexts()[0] || (await b.newContext());
          const p = ctx.pages()[0] || (await ctx.newPage());
          await p.goto(reportUrl(site), { waitUntil: 'domcontentloaded', timeout: 25000 });
          const cdp = await ctx.newCDPSession(p);
          const { devtoolsFrontendUrl: url } = await cdp.send('Cloudflare.getLiveView', {
            mode: 'full',
            expiresInMs: 300000,
          });
          if (new URL(url).origin !== 'https://live.browser.run') throw Error('view');
          const expires = Date.now() + 5 * minute;
          await this.db.put('login', { id: sessionId, expires });
          return reply({ url, expires, state: 'authorizing' });
        } finally {
          await b.close().catch(() => {});
        }
      }
      if (op === 'finish') {
        if (!login || login.expires < Date.now()) return reply({ state: 'expired' });
        const b = await connect(this.env.BROWSER, login.id);
        let done = false;
        try {
          const p = b
            .contexts()
            .flatMap((c) => c.pages())
            .find((p) => p.url().startsWith('https://www.bing.com/webmasters/'));
          if (!p)
            return reply({
              state: 'waiting',
              stage: b.contexts().some((c) => c.pages().length) ? 'signin' : 'window',
            });
          await p.goto(reportUrl(site), { waitUntil: 'domcontentloaded', timeout: 25000 });
          if (!(await hasDashboard(p))) return reply({ state: 'waiting', stage: 'property' });
          await this.saveProfile(p.context());
          await this.db.delete('login');
          done = true;
        } finally {
          if (done) await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {});
          await b.close().catch(() => {});
        }
      }
      if (op === 'finish' || op === 'run') {
        if (!(await this.db.get('profile'))) return reply({ state: 'login' });
        if (op === 'run' && s.at > Date.now() - 10 * minute) return reply(s);
        const queued = { ...s, state: 'queued', next: Date.now() + 1000, site };
        await this.db.put('status', queued);
        await this.db.setAlarm(queued.next);
        return reply(queued);
      }
      if (op === 'inspect') {
        if (s.state !== 'ready' || !Array.isArray(paths) || !paths.length || paths.length > 5)
          return reply({}, 400);
        // Limit interactive inspection time. The API remains available when browser checks are deferred.
        const today = Math.floor(Date.now() / day);
        const usage = await this.db.get('usage');
        const batches = usage?.today === today ? usage.batches : 0;
        if (batches >= 8) return reply({ statuses: {} });
        await this.db.put('usage', { today, batches: batches + 1 });
        const b = await launch(this.env.BROWSER, { recording: false });
        try {
          const ctx = await b.newContext({
            locale: 'en-US',
            storageState: await this.open(await this.db.get('profile')),
          });
          return reply({ statuses: await inspect(ctx, site, paths) });
        } finally {
          await b.close().catch(() => {});
        }
      }
      if (op === 'read') {
        if (s.completed > (Number(after) || 0))
          return reply({ ...s, files: await this.open(await this.db.get('batch')) });
        return reply(s);
      }
      return reply({}, 400);
    } catch {
      return fail();
    } finally {
      this.busy = false;
    }
  }
  async saveProfile(ctx) {
    const v = await ctx.storageState();
    v.origins = v.origins.filter((x) => x.origin === 'https://www.bing.com');
    v.cookies = v.cookies.filter((x) => /^(?:\.)?(?:www\.)?bing\.com$/i.test(x.domain));
    if (!v.cookies.length) throw Error('login');
    await this.db.put('profile', await this.seal(v));
  }
  async alarm() {
    if (this.busy) {
      await this.db.setAlarm(Date.now() + minute);
      return;
    }
    this.busy = true;
    let b;
    try {
      const s = await this.db.get('status');
      if (!s?.site) return;
      const at = Date.now();
      try {
        b = await launch(this.env.BROWSER, { recording: false });
        const ctx = await b.newContext({
          locale: 'en-US',
          acceptDownloads: true,
          storageState: await this.open(await this.db.get('profile')),
        });
        const files = await collect(await ctx.newPage(), s.site);
        await this.saveProfile(ctx);
        const next = Math.floor((Date.now() - 4500000) / day + 1) * day + 4500000;
        await this.db.put({
          status: { site: s.site, state: 'ready', at, next, completed: Date.now() },
          batch: await this.seal(files),
        });
        await this.db.setAlarm(next);
      } catch (e) {
        const state = e.message === 'login' ? 'login' : e.message === 'format' ? 'format' : 'unavailable';
        const next =
          state === 'login' ? 0 : Date.now() + Math.min(24, 2 ** Math.min(5, (s.errors || 0) + 1)) * 3600000;
        await this.db.put('status', { ...s, state, at, next, errors: (s.errors || 0) + 1 });
        if (next) await this.db.setAlarm(next);
        else await this.db.delete('profile');
      }
    } finally {
      await b?.close().catch(() => {});
      this.busy = false;
    }
  }
}
