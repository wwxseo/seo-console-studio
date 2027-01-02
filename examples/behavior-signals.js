// Numeric diagnostics and optional static field aliases. Never read input values, error text, user-entered keys or labels.
export function diagnostics({ options, ok, dirty, portable, light }) {
  const { signal } = options,
    heights = [],
    rage = [],
    dead = [],
    moves = [],
    fields = [],
    submitted = [];
  let first = 0,
    hits = 0,
    lastEl,
    x = 0,
    y = 0,
    lastMove = -Infinity,
    active,
    since = 0,
    order = 0;
  const now = () => Math.round(performance.now());
  let cancel = () => {};
  const secret =
    '[data-private],[data-studio-ignore],.rr-block,.rr-ignore,[data-customer],[contenteditable],[class*="account" i],[class*="checkout" i],[id*="account" i]';
  function contact(form) {
    if (
      !form ||
      !form.matches('form[action]') ||
      form.closest(secret) ||
      form.querySelector('input[type=password],[autocomplete*="cc-" i]')
    )
      return;
    let url;
    try {
      url = new URL(form.action, location.href);
    } catch {
      return;
    }
    if (url.origin !== location.origin || !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?contact\/?$/i.test(url.pathname))
      return;
    // Shopify also posts newsletter signups to /contact. Restrict to inquiry forms.
    if (
      !form.matches('[data-frq-form],.frq-form,[id*="contact" i]') &&
      !form.querySelector('textarea[name^="contact["]')
    )
      return;
    const index = Array.prototype.indexOf.call(document.forms, form);
    if (index >= 0 && index < 64) return index;
  }
  function leave() {
    if (active) {
      active[4] = Math.min(1800000, active[4] + Math.max(0, now() - since));
      active = null;
      dirty();
    }
  }
  function field(e) {
    if (!e.isTrusted || !ok()) return;
    const el = e.target;
    if (
      !el.matches?.('input,select,textarea') ||
      el.closest(secret) ||
      !/^(?:text|email|tel|number|textarea|select-one|select-multiple|checkbox|radio|url|file)$/.test(el.type)
    )
      return;
    const f = contact(el.form);
    if (f === undefined) return;
    const index = Array.prototype.indexOf.call(el.form.elements, el);
    if (index < 0 || index > 127) return;
    let row = fields.find((r) => r[0] === f && r[1] === index);
    if (!row) {
      if (fields.length >= 24) return;
      // Only classify control metadata locally. Never serialize names or validity messages.
      const k = (el.type + ' ' + el.name).toLowerCase();
      const kind =
        [
          /email/,
          /phone|tel|whatsapp/,
          /company|organization/,
          /country|region/,
          /textarea|message|body/,
          /name/,
          /buyer.?type|role|business.?type|occupation|category/,
          /product|sku|model|color|slab/,
          /qty|quantity|area|volume|sqm|m2/,
          /size|thickness|dimension|finish/,
          /project|application|usage|use.?case/,
          /file|upload|drawing|plan/,
        ].findIndex((re) => re.test(k)) + 1;
      fields.push((row = [f, index, kind, 0, 0, 0, 0, 0]));
      const tag = el.getAttribute?.('data-studio-field');
      if (
        tag &&
        /^[a-z][a-z0-9_-]{0,23}$/.test(tag) &&
        !/email|phone|pass|token|secret|name|addr|user|cust|card/.test(tag)
      )
        row.push(tag);
    }
    if (e.type === 'invalid') {
      row[5] = Math.min(255, row[5] + 1);
      const v = el.validity;
      if (v)
        row[7] |=
          (v.valueMissing ? 1 : 0) |
          (v.typeMismatch ? 2 : 0) |
          (v.patternMismatch ? 4 : 0) |
          (v.tooShort ? 8 : 0) |
          (v.tooLong ? 16 : 0) |
          (v.rangeUnderflow || v.rangeOverflow || v.stepMismatch ? 32 : 0);
    } else {
      leave();
      active = row;
      since = now();
      row[3] = Math.min(255, row[3] + 1);
      row[6] = Math.min(65535, ++order);
    }
    dirty();
  }
  const listen = (name, fn) => document.addEventListener(name, fn, options);
  listen('focusin', field);
  listen('focusout', leave);
  listen('invalid', field);
  listen('submit', (e) => {
    if (!e.isTrusted || !ok()) return;
    const f = contact(e.target);
    if (f !== undefined && !submitted.includes(f)) {
      submitted.push(f);
      dirty();
    }
  });
  listen('visibilitychange', () => {
    if (document.hidden) {
      leave();
      cancel();
    }
  });
  signal.addEventListener(
    'abort',
    () => {
      cancel();
      active = lastEl = null;
      heights.length = rage.length = dead.length = moves.length = fields.length = submitted.length = 0;
    },
    { once: true },
  );
  function click(el, i, cx, cy, h, target = el) {
    heights.push(h);
    cancel();
    const t = now();
    if (el !== lastEl || t - first > 1000 || Math.hypot(cx - x, cy - y) > 36) {
      hits = 0;
      first = t;
      x = cx;
      y = cy;
      lastEl = el;
    }
    if (
      target.closest?.(
        '[data-studio-no-rage],.swiper-zoom-container,dialog img,[data-article-lightbox] img,product-modal img',
      )
    )
      hits = 0;
    else if (++hits === 3) rage.push(i);
    if (
      light ||
      !window.MutationObserver ||
      el.matches('a[href],summary,label,[download],[data-whatsapp],audio,video')
    )
      return;
    // One short-lived observer, attached only after a click. A visible response cancels the suspicion.
    const url = location.href,
      top = scrollY,
      left = scrollX,
      focus = document.activeElement;
    const watcher = new MutationObserver(() => cancel());
    const timer = setTimeout(() => {
      cancel();
      if (
        ok() &&
        !document.hidden &&
        el.isConnected &&
        url === location.href &&
        top === scrollY &&
        left === scrollX &&
        focus === document.activeElement
      ) {
        dead.push(i);
        dirty();
      }
    }, 1200);
    cancel = () => {
      clearTimeout(timer);
      watcher.disconnect();
      cancel = () => {};
    };
    watcher.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'open',
        'hidden',
        'aria-expanded',
        'aria-pressed',
        'aria-selected',
        'disabled',
        'class',
      ],
    });
  }
  function motion(p, w, h) {
    if (
      light ||
      portable ||
      !w ||
      !h ||
      !p ||
      document.hidden ||
      moves.length >= 96 ||
      now() - lastMove < 400
    )
      return;
    lastMove = now();
    const unit = (n) => Math.max(0, Math.min(1000, Math.round(n * 1000)));
    moves.push([unit((p.x + scrollX) / w), unit((p.y + scrollY) / h)]);
    dirty();
  }
  return {
    click,
    motion,
    snapshot: () => ({
      v: 2,
      heights,
      rage,
      dead,
      moves,
      submitted,
      fields: fields.map((r) =>
        r !== active
          ? r
          : [...r.slice(0, 4), Math.min(1800000, r[4] + Math.max(0, now() - since)), ...r.slice(5)],
      ),
      light: !!light,
    }),
  };
}
