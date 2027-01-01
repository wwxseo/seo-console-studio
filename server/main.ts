import { bingCloudBindings } from '../lib/seo/bing-cloud-bindings';
import {cron} from '../lib/seo/cron';
import { proxyLocation } from '../lib/seo/visit-location';
import { startBackground } from './background';
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { handle } from '../lib/seo/backend';
import { settings } from './config';
import { network } from './network';
import { Store } from './store';
import { Sessions, authPage, nextPage } from './session';
import { seed } from './seed';

async function boot() {
  process.umask(0o077);
  const demo = process.argv.includes('--demo');
  const config = settings(demo);
  const store = new Store(config.dir, demo);
  const sessions = new Sessions(config, store);
  const env: Cloudflare.Env = {
    DB: store,
    SITE_OWNER_EMAIL: config.admin,
    SITE_VAULT_KEY: config.vault,
    ...(!demo && bingCloudBindings(process.env)),
    SITE_BOOTSTRAP: JSON.stringify({ demo }),
  };
  const networkClient = network(demo);
  if (demo) await seed(env);
  const web = 'dist/web',
    files = new Set(
      (readdirSync(web, { recursive: true }) as string[]).map((s) => '/' + s.replaceAll('\\', '/')),
    );
  const types: Record<string, string> = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.html': 'text/html; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
  };
  const html = (text: string, status = 200) =>
    new Response(text, { status, headers: { 'content-type': types['.html'] } });
  const redirect = (location: string, cookie?: string) =>
    new Response(null, { status: 303, headers: { location, ...(cookie ? { 'set-cookie': cookie } : {}) } });
  const fail = (status: number, message: string) => Response.json({ message }, { status });
  async function route(input: IncomingMessage) {
    const method = input.method || 'GET';
    if (input.headers.host !== new URL(config.origin).host)
      return fail(400, '请求域名与 PUBLIC_ORIGIN 不一致。');
    if (!['GET', 'POST', 'HEAD'].includes(method)) return fail(405, '不支持此方法。');
    const url = new URL(input.url || '/', config.origin);
    if (url.origin !== config.origin || url.username || url.password) return fail(403, '地址不匹配。');
    const path = url.pathname;
    if (demo && ['/api/visit', '/api/behavior', '/api/visitors'].includes(path)) return fail(403, '演示模式禁用采集。');
    if (path !== '/api/visit' && path !== '/api/behavior' && input.headers.origin && input.headers.origin !== config.origin) return fail(403, '来源不匹配。');
    if (path === '/healthz' && method === 'GET') return Response.json({ ok: true });
    // Never copy client-provided identity headers or proxy headers.
    const headers = new Headers();
    for (const h of [
      'user-agent',
      'authorization',
      'content-type',
      'cookie',
      'origin',
      'sec-fetch-site',
      'x-seo-account',
      'x-studio-start','x-job-time','x-job-mac','x-job-action',
      'idempotency-key',
    ]) {
      const v = input.headers[h];
      if (typeof v === 'string') headers.set(h, v);
    }
    if (
      method === 'POST' &&
      !headers.has('origin') &&
      !['/api/mcp', '/mcp','/api/daily-run'].includes(path) &&
      !path.startsWith('/api/v1/')
    )
      return fail(403, '仅接受同源请求。');
    const max = path === '/api/behavior' ? (url.searchParams.get('rr')==='1'?465000:40960) : path === '/api/visit' ? 2048 : path === '/login' ? 8192 : ['/api/prefs', '/api/access'].includes(path) ? 8000000 : 768000;
    let body: string | undefined;
    if (method === 'POST') {
      if (Number(input.headers['content-length']) > max) return fail(413, '内容过大。');
      const blocks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of input) {
        bytes += chunk.length;
        if (bytes > max) return fail(413, '内容过大。');
        blocks.push(chunk);
      }
      body = Buffer.concat(blocks).toString('utf8');
    }
    const req = new Request(url, { method, headers, body });
    if(path==='/api/daily-run'&&!demo)return cron(req,{...env,...{STUDIO_CRON_SECRET:process.env.STUDIO_CRON_SECRET}});
    const actor = sessions.current(req);
    if (path === '/login') {
      if (actor) return redirect(nextPage(req));
      if (method === 'POST') {
        const r = await sessions.login(req, input.socket.remoteAddress || 'local');
        if (r.cookie) return redirect(nextPage(req), r.cookie);
        return html(authPage(r.status), r.status);
      }
      return html(authPage());
    }
    if (path === '/logout') {
      if (method === 'POST') return redirect('/login', sessions.logout(req));
      return html(authPage(200, true));
    }
    if (path === '/mcp' || path.startsWith('/api/')) {
      const service = path === '/api/behavior' || path === '/api/visit' || path === '/mcp' || path === '/api/mcp' || path.startsWith('/api/v1/');
      if (!actor && !service) return fail(401, '请先登录工作台。');
      if (
        demo &&
        ['/api/connect', '/api/accounts', '/api/keys', '/api/mail'].includes(path) &&
        method === 'POST'
      ) {
        const action = JSON.parse(body || '{}').action;
        if (!['list', 'get', 'status', 'settings', 'read'].includes(action))
          return fail(403, '演示模式不接收真实凭据。');
      }
      if (demo && path === '/api/updates')
        return Response.json((await import('../lib/seo/updates.json')).default);
      if (actor && (!service || (!headers.has('authorization') && headers.get('origin') === config.origin))) {
        req.headers.set('x-workspace-user-id', actor.id);
        req.headers.set('x-workspace-user-email', actor.email);
      }
      req.headers.delete('cookie');
      const location = path === '/api/visit'
        ? proxyLocation(input.socket.remoteAddress || '', process.env.VISIT_TRUSTED_PROXIES || '', input.headers)
        : undefined;
      return handle(req, env, location);
    }
    if (method === 'POST') return fail(405, '不支持此方法。');
    const asset = path === '/visitor-world.json' && files.has(path) ? 'application/json' : files.has(path) && extname(path) !== '.html' && types[extname(path)];
    if (asset) {
      return new Response(new Uint8Array(readFileSync(web + path)), {
        headers: {
          'content-type': asset,
          'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        },
      });
    }
    if (!actor) return redirect('/login?return_to=' + encodeURIComponent(path + url.search));
    if (path === '/') return redirect('/app');
    if (!/^\/(app|tools(?:\/(?:topic-graph|versus-graph))?)\/?$/.test(path)) return fail(404, '无此页面。');
    return html(readFileSync(web + '/index.html', 'utf8'));
  }
  const server = createServer(async (req, res) => {
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' https://cdn.shopify.com; img-src 'self' data: blob: https://cdn.shopify.com; connect-src 'self'" +
        (demo ? '' : ' https://*.wikipedia.org') +
        "; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    res.setHeader('x-content-type-options', 'nosniff');
    // A native HTML form submitted under no-referrer can send Origin: null.
    // Keep the browser's same-origin checks for login and logout.
    res.setHeader(
      'referrer-policy',
      /^\/(login|logout)(\?|$)/.test(req.url || '') ? 'same-origin' : 'no-referrer',
    );
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-robots-tag', 'noindex, nofollow');
    try {
      const response = await route(req);
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      if (req.method === 'HEAD' || response.status === 204) res.end();
      else res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      res.statusCode = e instanceof SyntaxError ? 400 : 500;
      res.setHeader('content-type', 'application/json');
      res.end('{"message":"请求未完成，请检查配置或请求格式。"}');
    }
  });
  server.headersTimeout = 12000;
  server.requestTimeout = 30000;
  server.listen(config.port, config.host, () =>
    console.log((demo ? 'DEMO · ' : '') + 'Search Console Studio · ' + config.origin + '/app'),
  );
  const cancel = demo || process.env.STUDIO_BACKGROUND === '0' ? () => {} : startBackground(env);
  const finish = () => {
    cancel();
    // A browser may leave a preconnected socket open without issuing a request.
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      void networkClient.destroy();
    }, 7000);
    timeout.unref();
    server.close(() => {
      store.close();
      networkClient.close().finally(() => {
        clearTimeout(timeout);
        process.exit(0);
      });
    });
  };
  process.once('SIGTERM', finish);
  process.once('SIGINT', finish);
}
boot().catch((err) => {
  console.error('启动失败。', err.message);
  process.exitCode = 1;
});
