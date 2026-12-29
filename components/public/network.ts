import { type Entry, titleKey } from '@/lib/seo/topics';
export type Vertex = Entry & {
  id: string;
  level: number;
  links: string[];
  parent?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  font: number;
  weight: number;
};
export type Network = { nodes: Vertex[]; pairs: [Vertex, Vertex][]; zoom: number; center: [number, number] };
const round = (n: number) => Math.round(n * 100) / 100;
const idOf = (s: string) => titleKey(s);
export function layout(root: string, first: Entry[], layer: Entry[][], width = 1080, height = 620): Network {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const list: Vertex[] = [],
    map = new Map<string, Vertex>(),
    edges = new Set<string>(),
    pairs: [Vertex, Vertex][] = [];
  const add = (v: Entry, level: number, parent?: Vertex) => {
    const id = idOf(v.title);
    if (!id) return;
    let n = map.get(id);
    if (!n) {
      const font = [59, 36.5, 14][level],
        weight = [700, 500, 400][level];
      if (canvas) canvas.font = weight + ' ' + font + 'px Inter, sans-serif';
      const w = (canvas?.measureText(v.title).width || v.title.length * font * 0.61) + font * 1.69;
      n = { ...v, id, level, links: [], parent: parent?.id, weight, x: 0, y: 0, w: round(w), h: font * 1.6, font };
      map.set(id, n);
      list.push(n);
    }
    if (parent && parent !== n) {
      const key = JSON.stringify([parent.id, n.id].sort());
      if (!edges.has(key)) {
        edges.add(key);
        pairs.push([parent, n]);
        parent.links.push(n.id);
        n.links.push(parent.id);
      }
    }
    return n;
  };
  const center = add({ title: root, summary: '' }, 0)!;
  first.forEach((v) => add(v, 1, center));
  const core = list.slice(1);
  first.forEach((v, i) => {
    const parent = map.get(idOf(v.title))!;
    if (parent !== center) layer[i]?.forEach((b) => add(b, 2, parent));
  });
  const density = Math.max(1, Math.sqrt(list.length / 78)),
    r = 330 * density;
  const points = new Map<Vertex, [number, number]>();
  const per = new Map<string, number>();
  for (const [i, node] of core.entries()) {
    const a = -Math.PI * 0.5 + (2 * Math.PI * i) / Math.max(1, core.length) + 0.16;
    node.x = Math.cos(a) * r * 1.38 * (1 + 0.15 * Math.sin(i * 3.2));
    node.y = Math.sin(a) * r * 0.83 * (1 + 0.1 * Math.cos(i * 2.7));
    points.set(node, [node.x, node.y]);
  }
  for (const n of list)
    if (n.level === 2) {
      const par = map.get(n.parent!)!,
        i = per.get(par.id) || 0;
      per.set(par.id, i + 1);
      const a = Math.atan2(par.y, par.x) + i * 2.39996,
        ring = Math.sqrt(i + 2) * 54;
      n.x = par.x * 1.48 + Math.cos(a) * ring * 1.56;
      n.y = par.y * 1.6 + Math.sin(a) * ring;
      points.set(n, [n.x, n.y]);
    }
  // Keep each primary topic in its sector. Resolve label collisions in the coordinates used for rendering.
  for (let step = 0; step < 80; step++) {
    const pull = (1 - step / 80) * 0.12;
    if (step < 62)
      for (const [node, [x, y]] of points) {
        node.x += (x - node.x) * pull;
        node.y += (y - node.y) * pull;
        if (node.level === 2 && node.links.length > 1) {
          let cx = 0,
            cy = 0;
          for (const id of node.links) {
            const v = map.get(id)!;
            cx += v.x;
            cy += v.y;
          }
          node.x += (cx / node.links.length - node.x) * pull * 0.55;
          node.y += (cy / node.links.length - node.y) * pull * 0.55;
        }
      }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j],
          dy = b.y - a.y,
          oy = (a.h + b.h) * 0.5 + (a.level === 2 ? 8 : 22) - Math.abs(dy);
        if (oy <= 0) continue;
        const dx = b.x - a.x,
          ox = (a.w + b.w) * 0.5 + (a.level === 2 ? 14 : 30) - Math.abs(dx);
        if (ox <= 0) continue;
        const inertia = a.level === 0 ? 0 : a.level < b.level ? 0.12 : 0.5;
        if (ox < oy * 1.2) {
          const d = (dx >= 0 ? 1 : -1) * (ox + 0.08);
          a.x -= d * inertia;
          b.x += d * (1 - inertia);
        } else {
          const d = (dy >= 0 ? 1 : -1) * (oy + 0.08);
          a.y -= d * inertia;
          b.y += d * (1 - inertia);
        }
      }
    }
  }
  const box = {
    left: Math.min(...list.map((n) => n.x - n.w / 2)),
    right: Math.max(...list.map((n) => n.x + n.w / 2)),
    top: Math.min(...list.map((n) => n.y - n.h / 2)),
    bottom: Math.max(...list.map((n) => n.y + n.h / 2)),
  };
  const zoom = Math.min(0.82, (width - 82) / (box.right - box.left), (height - 76) / (box.bottom - box.top));
  const pan: [number, number] = [
    width / 2 - (box.left + box.right) * 0.5 * zoom,
    height / 2 - (box.top + box.bottom) * 0.5 * zoom,
  ];
  return { nodes: list, pairs, center: pan, zoom };
}
