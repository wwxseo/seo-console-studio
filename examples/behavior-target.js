// Only a fingerprint of the structural path leaves the page. Keep sibling controls distinct.
export const ignore =
  'input,textarea,select,option,iframe,form,[contenteditable],[data-private],[data-studio-ignore],.rr-block,.rr-ignore,[role="textbox"],[id*="chat" i],[class*="chat" i],[id*="account" i],[class*="account" i],[class*="customer" i],cart-drawer,[id*="cart-drawer" i],[class*="review" i],[data-frq-form],[data-frq-panel],[data-frq-chat],[class*="checkout" i],[autocomplete],[data-customer],[class*="search-result" i],[class*="predictive-search" i]';
export const controls =
  'a,button,summary,[role="button"],[data-studio-action],[data-rfq-open],[data-quote-open],[data-frq-open],[data-whatsapp]';
export function identity(el) {
  let path = '',
    p = el;
  for (let i = 0; p && i < 13; i++, p = p.parentElement) {
    let n = 1;
    for (let q = p.previousElementSibling; q && n < 1000; q = q.previousElementSibling)
      if (q.tagName === p.tagName) n++;
    path += '/' + p.tagName + ':' + n;
    if (p.id) {
      path += '#' + p.id;
      break;
    }
  }
  let hash = 2166136261;
  for (let i = 0; i < path.length; i++) hash = Math.imul(hash ^ path.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
export function describe(el) {
  const link = el.getAttribute('href') || '',
    action = el.getAttribute('data-studio-action');
  let label = (
    el.matches(controls) && !el.querySelector(ignore)
      ? el.getAttribute('aria-label') || el.textContent || ''
      : ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 52);
  const tag = el.tagName
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
  if (!el.matches(controls)) {
    let node = el;
    for (let i = 0; node && i <= 3; i++, node = node.parentElement) {
      const zone = node.getAttribute?.('data-studio-zone');
      if (
        zone &&
        /^[a-z][a-z0-9_-]{0,23}$/.test(zone) &&
        !/email|phone|pass|token|secret|name|addr|user|cust|card/.test(zone)
      ) {
        label = tag + ' · ' + zone;
        break;
      }
    }
  }
  const wa =
    action === 'whatsapp' ||
    /^(?:whatsapp:|(?:https?:)?\/\/(?:wa\.me|(?:[a-z]+\.)?whatsapp\.com)(?:\/|$))/i.test(link) ||
    el.matches('[data-whatsapp],.frq-whatsapp,.frq-wa,.fqi-chat,[class*="--whatsapp"]') ||
    /^whats\s?app\b/i.test(label);
  // Accept localized storefront URLs including absolute links, never send the URL or its query.
  let quotePath = false;
  if (link) {
    try {
      const url = new URL(link, location.href);
      quotePath =
        url.origin === location.origin &&
        (/^\/(?:[a-z]{2,3}(?:-[a-z0-9]+)*\/)?pages\/(?:rfq|request-(?:a-|for-(?:a-)?)?quote|get-a-quote|inquiry)\/?$/i.test(
          url.pathname,
        ) ||
          /^#(?:rfq|request-a-quote|request-for-quote|get-a-quote|inquiry)$/i.test(url.hash));
    } catch {}
  }
  const quote =
    action === 'quote' ||
    el.getAttributeNames().some((n) => n.startsWith('data-') && n.endsWith('-rfq-open')) ||
    el.matches(
      '[data-frq-open],[data-rfq-open],[data-quote-open],.fqi-quote,.frq-trigger,.frq-mobile-quote',
    ) ||
    quotePath ||
    /^(?:get (?:a |your )?(?:free )?quote|request (?:for )?(?:a )?quot(?:e|ation)|send (?:an? )?inquiry|询价|获取报价)$/i.test(
      label,
    );
  const safe = label && !/[<>@]|https?:|www\.|\d[\d ()+-]{6,}\d|password|token/i.test(label) ? label : '';
  return [identity(el), wa ? 'WhatsApp' : quote ? '询价' : safe || tag || '区域', wa ? 1 : quote ? 2 : 0];
}
