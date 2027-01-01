import { controls, describe, ignore } from './behavior-target';
window.studioBehaviorV2 = ({ endpoint, install, sid, pid, path, shop, allowed, recorder }) => {
  if (!allowed() || window.__studioBehaviorActive) return;
  const listeners = new AbortController(),
    { signal } = listeners,
    options = { signal, capture: true, passive: true };
  const sample = [...sid].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0) % 5 === 0;
  const cap = (x, max = 1000) => Math.min(max, Math.max(0, Math.round(x)));
  const start = performance.now(),
    limit = 1800000;
  // Reuse resource names, no layout reads or extra requests. Never send a URL.
  let revision = 0;
  const styles = document.styleSheets;
  for (let i = 0; styles && i < Math.min(48, styles.length); i++) {
    const url = styles[i].href;
    if (!url || !url.includes('/cdn/shop/t/')) continue;
    for (let j = 0; j < Math.min(256, url.length); j++)
      revision = (Math.imul(revision, 31) + url.charCodeAt(j)) >>> 0;
  }
  const clicks = [],
    targets = [],
    pending = new Set();
  let seq = 0,
    depth = 0,
    dirty = true,
    waiting = false,
    rr = '',
    cdn = '',
    patch,
    sending = false,
    again = false;
  window.__studioBehaviorActive = true;
  function stop() {
    if (signal.aborted) return;
    listeners.abort();
    clearInterval(timer);
    clearTimeout(expire);
    clearTimeout(initial);
    for (const job of pending) job.abort();
    rr = '';
    patch = null;
    clicks.length = targets.length = 0;
    window.__studioBehaviorActive = false;
  }
  function ok() {
    if (signal.aborted) return false;
    try {
      if (allowed() && decodeURIComponent(location.pathname) === path) return true;
    } catch {}
    stop();
    return false;
  }
  function measure() {
    const w = cap(innerWidth, 8192),
      v = cap(innerHeight, 8192),
      h = cap(Math.max(v, document.documentElement.scrollHeight), 150000);
    const reach = cap(((scrollY + v) * 1000) / h);
    if (reach > depth) {
      depth = reach;
      dirty = true;
    }
    return { w, v, h, depth };
  }
  function scroll() {
    if (waiting) return;
    waiting = true;
    setTimeout(() => {
      waiting = false;
      if (ok()) measure();
    }, 200);
  }
  async function send(end = false) {
    if (!ok() || seq >= 36) return;
    if (sending && !end) {
      again = true;
      return;
    }
    const dims = measure();
    if (!dims.w || !dims.v || (!dirty && !patch)) return;
    const b = {
      install,
      sid,
      pid,
      path,
      ...dims,
      format: 2,
      revision,
      capture,
      seq: ++seq,
      clicks,
      targets,
      events: [],
      layout: [],
      updates: [],
      ms: cap(performance.now() - start, limit),
      consent: true,
    };
    if (patch) Object.assign(b, patch());
    if (rr && (!end || rr.length < 34000) && !sending) Object.assign(b, { rr, cdn });
    let body = JSON.stringify(b);
    const bytes = new TextEncoder();
    if (end && bytes.encode(body).length > 59000) {
      delete b.tail;
      delete b.rr;
      delete b.cdn;
      b.limited = true;
      body = JSON.stringify(b);
    }
    if (end && bytes.encode(body).length > 59000) {
      delete b.changes;
      body = JSON.stringify(b);
    }
    dirty = false;
    const job = new AbortController();
    pending.add(job);
    if (!end) sending = true;
    try {
      await fetch(endpoint + '?rr=1', {
        method: 'POST',
        mode: 'no-cors',
        credentials: 'omit',
        referrerPolicy: 'strict-origin',
        keepalive: end,
        priority: 'low',
        signal: job.signal,
        body,
      });
      if (b.rr) rr = '';
    } catch {
      dirty = true;
    } finally {
      pending.delete(job);
      if (!end) {
        sending = false;
        if (again) {
          again = false;
          send();
        }
      }
    }
  }
  const initial = setTimeout(() => send(), 5000);
  const timer = setInterval(() => {
    if (ok() && !document.hidden) send();
  }, 60000);
  const expire = setTimeout(() => {
    send(true);
    setTimeout(stop, 1200);
  }, limit);
  document.addEventListener('visitorConsentCollected', ok, options);
  window.addEventListener('scroll', scroll, options);
  window.addEventListener('resize', scroll, options);
  window.addEventListener(
    'pagehide',
    () => {
      if (dirty || (!document.hidden && patch)) send(true);
    },
    options,
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) send(true);
      else if (ok()) measure();
    },
    options,
  );
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !ok() || clicks.length >= 90 || !(e.target instanceof Element)) return;
      const el = e.target.closest(controls) || e.target;
      if (
        e.target.closest(ignore) &&
        !(
          el.matches('a.fqi-chat') &&
          /^(?:https:\/\/wa\.me\/|whatsapp:)/i.test(el.getAttribute('href') || '') &&
          !el.closest('form,[data-private],[data-studio-ignore]')
        )
      )
        return;
      const { w, h } = measure(),
        r = el.getBoundingClientRect();
      if (!w || !h || !r.width || !r.height) return;
      const x = e.detail === 0 ? r.x + r.width / 2 : e.clientX,
        y = e.detail === 0 ? r.y + r.height / 2 : e.clientY;
      let fixed = false;
      for (let p = el; p; p = p.parentElement)
        if (getComputedStyle(p).position === 'fixed') {
          fixed = true;
          break;
        }
      clicks.push([cap(((x + scrollX) * 1000) / w), cap(((y + (fixed ? 0 : scrollY)) * 1000) / h)]);
      targets.push([
        ...describe(el),
        cap(((x - r.left) * 1000) / r.width),
        cap(((y - r.top) * 1000) / r.height),
        fixed ? 1 : 0,
      ]);
      dirty = true;
    },
    options,
  );
  measure();
  // Classify locally. Only the reason travels with the ordinary heatmap batch.
  const network = navigator.connection;
  const handheld =
    navigator.maxTouchPoints > 0 && (innerWidth <= 1024 || window.matchMedia?.('(pointer: coarse)').matches);
  const weak =
    navigator.deviceMemory < 2 ||
    (handheld &&
      (navigator.deviceMemory <= 4 ||
        navigator.hardwareConcurrency <= 4 ||
        (!navigator.deviceMemory && !navigator.hardwareConcurrency)));
  let capture = !sample
    ? 'out'
    : !recorder || !window.CompressionStream
      ? 'unsupported'
      : network?.saveData || /2g/.test(network?.effectiveType)
        ? 'network'
        : weak
          ? 'device'
          : 'pending';
  if (capture !== 'pending') return;
  function skip(reason) {
    capture = reason;
    dirty = true;
  }
  function large() {
    return document.getElementsByTagName?.('*').length > (handheld ? 5000 : 9000);
  }
  function idle(fn) {
    if (window.requestIdleCallback) requestIdleCallback(fn);
    else setTimeout(fn, 350);
  }
  function load() {
    if (!ok() || document.hidden) return;
    if (large()) return skip('large');
    function run() {
      idle(() => {
        if (!ok() || document.hidden) return;
        if (large()) return skip('large');
        if (!window.studioRecorderV2) return skip('error');
        capture = 'started';
        window.studioRecorderV2?.({
          shop,
          ok,
          signal,
          ready: (encoded, number, getPatch) => {
            if (!ok()) return;
            capture = 'ready';
            rr = encoded;
            cdn = number;
            patch = getPatch;
            dirty = true;
            setTimeout(
              () => {
                if (rr) send();
              },
              Math.max(0, 900 - (performance.now() - start)),
            );
          },
        });
      });
    }
    if (window.studioRecorderV2) return run();
    const script = document.createElement('script');
    script.src = recorder;
    script.async = true;
    script.fetchPriority = 'low';
    script.onload = run;
    script.onerror = () => skip('error');
    document.head.appendChild(script);
  }
  idle(load);
};
