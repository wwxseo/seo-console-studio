// Load this asset only after storefront load, privacy approval and the first visit.
window.studioBehaviorV1 = ({ endpoint, install, sid, pid, path, shop, allowed }) => {
  if (!allowed() || window.__studioBehaviorActive) return;
  const permitted = () => allowed() && decodeURIComponent(location.pathname) === path;
  const skip =
    'input,textarea,select,option,iframe,form,[contenteditable],[data-private],[data-studio-ignore],[role="textbox"],[role="dialog"],[id*="chat" i],[class*="chat" i],[id*="account" i],[class*="account" i],[class*="customer" i],cart-drawer,[id*="cart-drawer" i],[class*="review" i],[hidden],[aria-hidden="true"]';
  const sample = [...sid].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0) % 5 === 0;
  const start = performance.now(),
    now = () => Math.max(0, Math.round(performance.now() - start));
  const limit = 1800000,
    round = Math.round,
    cap = (n, max) => Math.min(max, Math.max(0, round(n)));
  const listeners = new AbortController(),
    { signal } = listeners,
    options = { signal, passive: true, capture: true };
  window.__studioBehaviorActive = true;
  let lastSent = 0;
  let w,
    h,
    v,
    depth = 0,
    lastY = -1,
    dirty = true,
    seq = 0,
    busy = false,
    lastMove = -500,
    version = 0;
  let clicks = [],
    events = [],
    layout = [],
    updates = [],
    pending = new Set();
  const idle = (fn) =>
    window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2400 }) : setTimeout(fn, 180);
  function stop() {
    listeners.abort();
    clearInterval(timer);
    clearTimeout(initial);
    clearTimeout(expire);
    for (const c of pending) c.abort();
    layout = [];
    updates = [];
    clicks = [];
    events = [];
    window.__studioBehaviorActive = false;
  }
  function ok() {
    if (signal.aborted) return false;
    if (!permitted()) {
      stop();
      return false;
    }
    return true;
  }
  const mark = (kind, x, y) => {
    if (!sample || events.length >= 480) return;
    events.push([Math.min(now(), limit), kind, cap(x, 8192), cap(y, 150000)]);
    dirty = true;
  };
  function measure() {
    w = cap(innerWidth, 8192);
    v = cap(innerHeight, 8192);
    h = cap(Math.max(v, document.documentElement.scrollHeight), 150000);
    const y = cap(scrollY, Math.max(0, h - v));
    if (y !== lastY) {
      mark(0, 0, y);
      lastY = y;
    }
    const reach = cap(((y + v) * 1000) / h, 1000);
    if (reach > depth) {
      depth = reach;
      dirty = true;
    }
  }
  // Public storefront primitives only. No HTML, selectors, form values, query strings or external resources.
  const cdn = String(shop).padStart(12, '0').match(/.{4}/g).join('/');
  const bytes = new TextEncoder();
  function snapshot() {
    if (!ok() || !sample || busy || version >= 3 || document.hidden) return;
    busy = true;
    const els = [
      ...document.querySelectorAll('header img,main :is(img,h1,h2,h3,button),footer img'),
      ...document.querySelectorAll('header nav a,main :is(h4,p,a,li,th,td,summary),footer :is(h2,a)'),
    ];
    let i = 0,
      size = 0,
      boxes = [],
      started = now();
    function scan(deadline) {
      if (!ok()) return;
      const ts = performance.now();
      for (let n = 0; i < Math.min(els.length, 900) && boxes.length < 220 && size < 19000; i++, n++) {
        if (n > 0 && (performance.now() - ts > 3 || deadline?.timeRemaining() < 1)) {
          idle(scan);
          return;
        }
        const el = els[i];
        if (el.closest(skip)) continue;
        const image = el.tagName === 'IMG',
          heading = /^H[1-4]$/.test(el.tagName);
        if (
          !image &&
          el.querySelector(
            'input,textarea,select,[contenteditable],img,li,p,h1,h2,h3,form,iframe,[data-private],[data-studio-ignore]',
          )
        )
          continue;
        const r = el.getBoundingClientRect();
        if (
          r.width < 12 ||
          r.height < 6 ||
          r.right <= 0 ||
          r.left >= w ||
          r.top + scrollY < -1 ||
          r.top + scrollY > h
        )
          continue;
        const css = getComputedStyle(el);
        if (css.visibility !== 'visible' || css.opacity === '0') continue;
        let content = '';
        if (image) {
          try {
            const url = new URL(el.currentSrc || el.src, location.href);
            if (url.origin !== location.origin && url.hostname !== 'cdn.shopify.com') continue;
            const name = url.pathname.replace(/^\/cdn\/shop\//, '').replace('/s/files/1/' + cdn + '/', '');
            if (
              /\.\.|%2f|%5c|%2e/i.test(name) ||
              !/^(?:files|products|articles|collections|t\/\d+\/assets)\/[\w.%+-]{1,160}\.(?:webp|png|jpe?g|avif|gif)$/i.test(
                name,
              )
            )
              continue;
            content = cdn + '/' + name;
          } catch {
            continue;
          }
        } else {
          content = Array.from(el.childNodes)
            .filter((t) => t.nodeType === 3)
            .map((t) => t.nodeValue)
            .join(' ')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 220);
          if (!content || /[<>@]|\d[\d ()+-]{7,}\d|https?:\/\/|password/i.test(content)) continue;
        }
        const type = image ? 1 : heading ? 2 : el.tagName === 'BUTTON' ? 3 : el.tagName === 'A' ? 4 : 0;
        const color = (val) => {
          const rgb = val.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
          return rgb
            ? '#' +
                rgb
                  .slice(1)
                  .map((n) => (+n).toString(16).padStart(2, '0'))
                  .join('')
            : '';
        };
        const ink = color(css.color),
          bg = color(css.backgroundColor);
        const box = [
          type,
          cap(r.left, w),
          cap(r.top + scrollY, h),
          cap(r.width, w),
          cap(r.height, h),
          cap(parseFloat(css.fontSize) || 14, 100),
          content,
          ink,
          bg || (ink === '#ffffff' || ink === '#fff' ? '#262626' : ''),
        ];
        size += bytes.encode(JSON.stringify(box)).length + 1;
        boxes.push(box);
      }
      busy = false;
      if (!version) {
        layout = boxes;
        dirty = true;
        version++;
        return;
      }
      if (layout.length !== boxes.length) return;
      const diff = [];
      const prior = layout.slice();
      for (const [, edits] of updates) for (const [j, box] of edits) prior[j] = box;
      for (let j = 0; j < boxes.length; j++) {
        if (JSON.stringify(prior[j]) !== JSON.stringify(boxes[j])) diff.push([j, boxes[j]]);
      }
      if (diff.length && bytes.encode(JSON.stringify(diff)).length < 2300) {
        updates.push([started, diff]);
        version++;
        dirty = true;
      }
    }
    idle(scan);
  }
  let wait = false,
    nextLayout = 0;
  function scroll() {
    if (wait || signal.aborted) return;
    wait = true;
    setTimeout(() => {
      wait = false;
      if (ok()) measure();
    }, 160);
  }
  function refresh() {
    if (sample && now() >= nextLayout && version < 3) {
      nextLayout = now() + 3500;
      setTimeout(() => {
        if (ok()) {
          measure();
          idle(snapshot);
        }
      }, 600);
    }
  }
  function send(end = false) {
    if (!ok() || seq >= 36) return;
    measure();
    if ((!dirty && (!end || now() - lastSent < 3500)) || !w || !h || !v) return;
    const b = {
      install,
      sid,
      pid,
      path,
      w,
      h,
      v,
      depth,
      clicks,
      events,
      layout,
      updates,
      seq: ++seq,
      ms: Math.min(limit, now()),
      consent: true,
    };
    let body = JSON.stringify(b);
    if (bytes.encode(body).length > 40960) {
      b.updates = [];
      b.layout = layout.slice(0, 85);
      body = JSON.stringify(b);
    }
    if (bytes.encode(body).length > 40960) return;
    dirty = false;
    lastSent = now();
    const c = new AbortController();
    pending.add(c);
    fetch(endpoint, {
      method: 'POST',
      mode: 'no-cors',
      referrerPolicy: 'strict-origin',
      credentials: 'omit',
      keepalive: end,
      signal: c.signal,
      body,
    })
      .catch(() => {
        dirty = true;
      })
      .finally(() => pending.delete(c));
  }
  const initial = setTimeout(() => send(), 5500);
  const timer = setInterval(() => {
    if (!document.hidden) send();
  }, 60000);
  const expire = setTimeout(() => {
    send(true);
    stop();
  }, limit);
  document.addEventListener('visitorConsentCollected', ok, options);
  window.addEventListener('scroll', scroll, options);
  window.addEventListener('resize', scroll, options);
  window.addEventListener('pagehide', () => send(true), options);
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
      if (
        !e.isTrusted ||
        !ok() ||
        e.target?.closest?.(skip) ||
        (!e.clientX && !e.clientY) ||
        clicks.length >= 90
      )
        return;
      measure();
      clicks.push([cap((e.pageX * 1000) / w, 1000), cap((e.pageY * 1000) / h, 1000)]);
      dirty = true;
      mark(2, e.pageX, e.pageY);
      refresh();
    },
    options,
  );
  if (sample)
    document.addEventListener(
      'pointermove',
      (e) => {
        if (
          !e.isTrusted ||
          now() - lastMove < 240 ||
          events.length >= 440 ||
          !ok() ||
          e.target?.closest?.(skip)
        )
          return;
        lastMove = now();
        mark(1, e.pageX, e.pageY);
      },
      options,
    );
  measure();
  if (sample) idle(snapshot);
};
