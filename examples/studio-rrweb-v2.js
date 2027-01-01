import { record } from '@rrweb/record';
import { cleanEvent } from '../lib/seo/replay-safe';
import { identity, controls, ignore } from './behavior-target';
async function zip(json) {
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
window.studioRecorderV2 = ({ shop, ok, signal, ready, failed, activity }) => {
  if (!ok()) return;
  const cdn = String(shop).padStart(12, '0').match(/.{4}/g).join('/');
  const encoder = new TextEncoder(),
    length = (s) => encoder.encode(s).length;
  const excluded =
    ignore +
    ',script,noscript,video,audio,canvas,object,embed,[data-studio-ignore],.frq-drawer,.shopify-challenge__container';
  let meta,
    started = false,
    hist = [],
    prev = '',
    busy = false,
    size = 0,
    changed = false,
    halted = false,
    halt;
  let known = new WeakMap();
  function blocked(el) {
    if (!el) return false;
    if (known.has(el)) return known.get(el);
    const result = el.matches(excluded) || blocked(el.parentElement || el.getRootNode()?.host);
    known.set(el, result);
    return result;
  }
  const lookup = (id) => {
    const n = record.mirror.getNode(id);
    if (!n) return null;
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (blocked(el)) return null;
    return n === el && el.matches(controls) ? identity(el) : '';
  };
  function abandon(reason = 'encode') {
    if (!signal.aborted) failed?.(reason);
    stop();
  }
  function stop() {
    halted = true;
    queueMicrotask(() => {
      halt?.();
      halt = undefined;
    });
  }
  signal.addEventListener(
    'abort',
    () => {
      stop();
      hist = [];
      prev = '';
      meta = null;
    },
    { once: true },
  );
  async function compress() {
    if (busy || !changed || !ok()) return;
    busy = true;
    changed = false;
    try {
      const n = hist.length;
      const compressed = await zip(JSON.stringify(hist));
      if (!ok()) return;
      if (compressed.length <= 34000) {
        prev = compressed;
        packed = n;
      } else {
        stop();
        hist = hist.slice(0, packed);
      }
    } catch {
      stop();
    } finally {
      busy = false;
    }
  }
  let packed = 0;
  function idle(fn) {
    if (window.requestIdleCallback) requestIdleCallback(fn);
    else setTimeout(fn, 50);
  }
  // Copy already-loaded same-shop theme rules in short idle slices. Never refetch CSS.
  function collectStyles(root, done) {
    const links = [];
    function visit(n) {
      if (n.tagName === 'link' && n.attributes?.rel === 'stylesheet') links.push(n);
      else n.childNodes?.forEach(visit);
    }
    visit(root);
    let i = 0,
      j = 0,
      total = 0,
      parts = [];
    function next(deadline) {
      if (!ok()) return;
      const start = performance.now();
      for (; i < links.length; i++) {
        const link = links[i],
          el = record.mirror.getNode(link.id);
        try {
          const url = new URL(el.href, location.href);
          if (
            el.sheet &&
            !el.sheet.disabled &&
            ((url.origin === location.origin && url.pathname.startsWith('/cdn/shop/')) ||
              (url.origin === 'https://cdn.shopify.com' &&
                url.pathname.startsWith('/s/files/1/' + cdn + '/')))
          ) {
            const rules = el.sheet.cssRules;
            for (; j < rules.length && total < 1300000; j++) {
              const rule = rules[j].cssText;
              total += rule.length;
              parts.push(rule);
              if (performance.now() - start > 4 || deadline?.timeRemaining() < 1) {
                j++;
                idle(next);
                return;
              }
            }
            const media = el.media && el.media !== 'all' ? el.media : '';
            const text = parts.join('\n');
            link.attributes._cssText = media ? '@media ' + media + '{' + text + '}' : text;
          }
        } catch {}
        j = 0;
        parts = [];
      }
      idle(done);
    }
    idle(next);
  }
  function emit(raw) {
    if (halted || !ok()) return;
    try {
      if (raw.type === 2 && meta && !started) {
        started = true;
        // Separate rrweb's synchronous walk from filtering and compression.
        collectStyles(raw.data.node, () => {
          if (!ok()) return;
          known = new WeakMap();
          const event = cleanEvent(raw, cdn, lookup);
          known = new WeakMap();
          if (!event) return abandon();
          const json = JSON.stringify([meta, event]);
          if (length(json) > 3600000) return abandon('oversize');
          zip(json)
            .then((rr) => {
              if (!ok()) return stop();
              if (rr.length > 390000) return abandon('oversize');
              ready(rr, cdn, () => {
                const tail = hist.slice(packed),
                  parts = [];
                let budget = 14000;
                for (const e of tail) {
                  budget -= length(JSON.stringify(e)) + 1;
                  if (budget < 0) break;
                  parts.push(e);
                }
                return { changes: prev, tail: parts, limited: halted || parts.length < tail.length };
              });
            })
            .catch(() => abandon());
        });
        return;
      }
      known = new WeakMap();
      const event = cleanEvent(raw, cdn, lookup);
      if (!event) return;
      if (event.type === 4) meta = event;
      else if (event.type === 3 && started) {
        const len = length(JSON.stringify(event));
        if (hist.length >= 1600 || size + len > 460000) return stop();
        hist.push(event);
        activity?.(event.data);
        size += len;
        changed = true;
        if (hist.length - packed === 15 || len > 4000) idle(compress);
      }
    } catch {
      stop();
    }
  }
  const timer = setInterval(() => {
    if (!document.hidden && changed && !busy) idle(compress);
  }, 2800);
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  try {
    halt = record({
      emit,
      blockSelector: excluded,
      ignoreSelector: excluded,
      maskAllInputs: true,
      inlineStylesheet: false,
      recordCanvas: false,
      inlineImages: false,
      collectFonts: false,
      recordCrossOriginIframes: false,
      slimDOMOptions: 'all',
      sampling: { mousemove: 190, scroll: 180, media: 1000, input: 'last' },
      errorHandler: () => true,
    });
  } catch {
    abandon();
  }
};
