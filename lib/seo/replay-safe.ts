// Same allowlist before compression and after decoding. Reconstruct fresh objects, never trust inbound DOM.
const tags = new Set(
  'html head body title div span main nav article section aside header footer figure figcaption picture img p a strong em b i u s abbr bdi bdo br hr wbr h1 h2 h3 h4 h5 h6 ul ol dl li dt dd table thead tbody tfoot tr td th col colgroup caption button details summary dialog small sup sub pre code mark time blockquote q address style svg g path circle rect line polyline polygon ellipse text defs clipPath linearGradient stop'
    .toLowerCase()
    .split(' '),
);
const attrs = new Set(
  'id class lang dir role width height hidden open disabled inert colspan rowspan aria-expanded aria-hidden aria-current aria-selected aria-disabled aria-pressed tabindex viewBox viewbox d cx cy r rx ry x x1 x2 y y1 y2 fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin opacity transform preserveAspectRatio points rr_width rr_height rr_scrollTop rr_scrollLeft data-state data-active data-open data-index'.split(
    ' ',
  ),
);
const number = (x: any, max = 150000) => (Number.isFinite(x) ? Math.max(-max, Math.min(max, x)) : 0);
const id = (x: any) => (Number.isInteger(x) && x > 0 && x <= 10000000 ? x : -1);
const publicText = (s: any) =>
  typeof s === 'string'
    ? s
        .slice(0, 12000)
        .replace(
          /\b[\w.+-]{1,90}@[^\s@]+|(?:https?:\/\/|www\.)[^\s]+|(?:\+?\d[ .()-]*){8,}|\b(?:password|token|secret)\s*[:=]\s*\S+/gi,
          '•••',
        )
    : '';
// Keep only static storefront assets. Revalidate on playback, even for historical
// data. Paths cannot carry query parameters, tracking pixels or arbitrary origins.
function css(value: any, shop: string) {
  if (typeof value !== 'string' || value.length > 600000) return '';
  const urls: string[] = [];
  const stripped = value
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@(?:import|charset|namespace)[^;{}]*[;]?/gi, '')
    .replace(/__studio_asset_\d+__/g, '')
    .replace(/url\(\s*["']?([^"'()\s]+)["']?\s*\)/gi, (_, raw: string) => {
      if (urls.length >= 400 || !/^\d{4}\/\d{4}\/\d{4}$/.test(shop)) return 'none';
      const file = raw
        .split(/[?#]/)[0]
        .replace(/^(?:(?:https:)?\/\/[a-z0-9.-]+)?\/cdn\/shop\//i, '')
        .replace(new RegExp('^(?:https:)?//cdn\\.shopify\\.com/s/files/1/' + shop + '/'), '');
      if (
        !/^(?:files|articles|products|collections|t\/\d+\/assets)\/[a-zA-Z0-9_+.-]{1,160}\.(?:woff2?|jpe?g|webp|png|avif|gif)$/i.test(
          file,
        ) ||
        file.includes('..')
      )
        return 'none';
      urls.push('url("https://cdn.shopify.com/s/files/1/' + shop + '/' + file + '")');
      return '__studio_asset_' + (urls.length - 1) + '__';
    })
    .replace(/(?:url|(?:-webkit-)?image-set|expression)\s*\([^)]*\)/gi, 'none')
    .replace(/(?:https?:)?\/\/[^\s'"<>);]+/gi, '')
    .replace(/\\|[<]/g, '');
  return stripped.replace(/__studio_asset_(\d+)__/g, (_, i) => urls[Number(i)] || 'none');
}
// Preserve CSS presence selectors without retaining arbitrary data values.
const presence = (s: string) =>
  /^data-[a-z][a-z-]{0,54}$/.test(s) &&
  !/(?:user|token|private|email|chat|password|account|secret|phone|customer|session|tracking|value|studio|contact|address)/.test(
    s,
  );
function dataAttributes(a: any, tag: string, shop: string) {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(a || {})) {
    if (key === 'style' || key === '_cssText') {
      if (key === 'style' || tag === 'style') out[key] = css(value, shop);
    } else if (
      (key === 'src' || (/^data-(?:[a-z]+-)?src$/.test(key) && !out.src)) &&
      tag === 'img' &&
      typeof value === 'string'
    ) {
      const name = value
        .split(/[?#]/)[0]
        .replace(/^(?:https:)?\/\/[^/]+\/cdn\/shop\//, '')
        .replace('https://cdn.shopify.com/s/files/1/' + shop + '/', '');
      if (
        /^\d{4}\/\d{4}\/\d{4}$/.test(shop) &&
        /^(?:files|products|articles|collections|t\/\d+\/assets)\/[\w.%+-]{1,180}\.(?:jpe?g|webp|png|gif|avif|svg)$/i.test(
          name,
        ) &&
        !/\.\.|%2[ef]|%5c/i.test(name)
      )
        out.src = 'https://cdn.shopify.com/s/files/1/' + shop + '/' + name + '?width=1200';
    } else if (key === 'data-article-studio' && tag === 'article') {
      // This boolean theme selector affects responsive type. Never copy its value.
      out[key] = '';
    } else if (key === 'data-studio-key' && typeof value === 'string' && /^[a-f0-9]{8}$/.test(value))
      out[key] = value;
    else if (presence(key) && !attrs.has(key)) {
      out[key] =
        typeof value === 'string' &&
        /^(?:open|closed|true|false|light|dark|left|right|top|bottom|active|inactive|mobile|desktop)$/.test(
          value,
        )
          ? value
          : '';
    } else if (attrs.has(key)) {
      if (typeof value === 'number') out[key] = number(value);
      else if (
        typeof value === 'string' &&
        value.length <= (key === 'd' ? 20000 : 350) &&
        !/[<>@\\]|url\s*\(|\/\/|javascript:|data:/i.test(value) &&
        (key === 'class' || key === 'id' || !/[\w-]{40,}/i.test(value))
      )
        out[key] = value;
      else if (value === null) out[key] = '';
    }
  }
  return out;
}
type Lookup = (nodeId: number) => string | null;
export function cleanEvent(e: any, shop: string, lookup?: Lookup): any {
  if (!e || !Number.isSafeInteger(e.timestamp) || e.timestamp < 0 || !e.data) return;
  const { type, timestamp, data: d } = e;
  const pack = (data: any) => ({ type, timestamp, data });
  let remaining = 22000;
  function node(n: any, level = 0): any {
    if (!n || --remaining < 0 || level > 110 || id(n.id) < 0) return;
    const key = lookup?.(n.id);
    if (key === null) return;
    const base = { type: n.type, id: n.id, ...(n.isShadow ? { isShadow: true } : {}) };
    const children = () =>
      Array.isArray(n.childNodes) ? n.childNodes.map((v: any) => node(v, level + 1)).filter(Boolean) : [];
    if (n.type === 0) return { ...base, childNodes: children() };
    if (n.type === 1) return { ...base, name: 'html', publicId: '', systemId: '' };
    if (n.type === 3)
      return {
        ...base,
        textContent: n.isStyle ? css(n.textContent, shop) : publicText(n.textContent),
        ...(n.isStyle ? { isStyle: true } : {}),
      };
    if (n.type !== 2) return;
    const tag = String(n.tagName).toLowerCase(),
      styleLink = tag === 'link' && !!n.attributes?._cssText;
    if (!tags.has(tag) && !styleLink && !tag.includes('-')) return;
    const tagName = styleLink ? 'style' : tags.has(tag) ? tag : 'div';
    const attributes = dataAttributes(n.attributes, tagName, shop);
    if (key) attributes['data-studio-key'] = key;
    if (tagName === 'button') attributes.type = 'button';
    if (tagName === 'a') attributes.href = '#';
    return {
      ...base,
      tagName,
      attributes,
      childNodes: children(),
      ...(n.isSVG ? { isSVG: true } : {}),
      ...(n.isShadowHost ? { isShadowHost: true } : {}),
    };
  }
  if (type === 4)
    return pack({
      href: 'about:blank',
      width: Math.max(1, number(d.width, 8192)),
      height: Math.max(1, number(d.height, 8192)),
    });
  if (type === 2) {
    const root = node(d.node);
    if (root?.type === 0)
      return pack({
        node: root,
        initialOffset: { left: number(d.initialOffset?.left), top: number(d.initialOffset?.top) },
      });
  }
  if (type !== 3) return;
  const source = d.source,
    valid = (n: any) => id(n) > 0 && lookup?.(n) !== null;
  const xy = (p: any) => ({ id: id(p.id), x: number(p.x), y: number(p.y) });
  if (source === 0) {
    const removes = d.removes
      .filter((r: any) => id(r.id) > 0)
      .map((r: any) => ({ parentId: id(r.parentId), id: r.id }));
    const adds = d.adds
      .filter((a: any) => valid(a.parentId))
      .map((a: any) => ({
        parentId: a.parentId,
        nextId: id(a.nextId) > 0 ? a.nextId : null,
        node: node(a.node),
      }))
      .filter((a: any) => a.node);
    const texts = d.texts
      .filter((t: any) => valid(t.id))
      .map((t: any) => ({ id: t.id, value: publicText(t.value) }));
    const attributes = d.attributes
      .filter((a: any) => valid(a.id))
      .map((a: any) => {
        const changes: Record<string, any> = dataAttributes(a.attributes, 'img', shop);
        for (const [k, v] of Object.entries(a.attributes))
          if ((attrs.has(k) || presence(k) || k === 'style' || k === 'src') && v === null) changes[k] = null;
        if (a.attributes.style && typeof a.attributes.style === 'object') {
          const styles: Record<string, string | false> = {};
          for (const [k, v] of Object.entries(a.attributes.style))
            if (/^(?:--)?[a-z][a-z0-9-]{0,60}$/i.test(k) && k !== 'constructor')
              styles[k] = v === false ? false : css(Array.isArray(v) ? v[0] : v, shop);
          changes.style = styles;
        }
        return { id: a.id, attributes: changes };
      })
      .filter((a: any) => Object.keys(a.attributes).length);
    if (adds.length + removes.length + texts.length + attributes.length)
      return pack({ source, adds, removes, texts, attributes });
  }
  if (source === 1 || source === 6) {
    const positions = d.positions
      .slice(0, 80)
      .filter((p: any) => valid(p.id))
      .map((p: any) => ({ ...xy(p), timeOffset: number(p.timeOffset, 60000) }));
    if (positions.length) return pack({ source, positions });
  }
  if (source === 2 && valid(d.id) && [0, 1, 2, 3, 4, 7, 9].includes(d.type))
    return pack({ source, type: d.type, ...xy(d) });
  if (source === 3 && valid(d.id)) return pack({ source, ...xy(d) });
  if (source === 4)
    return pack({
      source,
      width: Math.max(1, number(d.width, 8192)),
      height: Math.max(1, number(d.height, 8192)),
    });
}
