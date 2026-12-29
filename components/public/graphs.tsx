'use client';
import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import {
  Download,
  Globe,
  Network,
  GitCompareArrows,
  Search,
  X,
  Maximize2,
  Plus,
  Minus,
  LoaderCircle,
  ArrowRight,
  Check,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import { request, csv, errorText } from '../console/data';
import { Paper, useLang } from './chrome';
import {
  regions,
  wikilangs,
  wikiRead,
  searchURL,
  wikiURL,
  titleKey,
  type Lookup,
  type Entry,
} from '@/lib/seo/topics';
import { layout, type Network as Graph, type Vertex } from './network';
export function ToolsHome() {
  return (
    <Paper>
      <Index />
    </Paper>
  );
}
function Index() {
  const { en } = useLang();
  const content = en
    ? [
        [
          'Topic Graph',
          'Wikipedia',
          'Explore two levels of related articles, with 20 matches for each topic. Read summaries and export links to CSV.',
        ],
        [
          'Versus Graph',
          'Google suggestions',
          'Explore suggested comparisons for products, brands and tools. See alternatives in a two-level network and export a CSV.',
        ],
      ]
    : [
        [
          '主题图谱',
          '浏览器直连',
          '输入任意维基百科条目，展开两层最相似的条目网络（每层取 20 个），点击查看简介并支持导出 CSV。',
        ],
        [
          '对比图谱',
          '谷歌搜索联想',
          '输入产品、品牌或工具名，绘制谷歌搜索框「<词> vs …」两层对比联想网络，挖掘竞品对比与替代词并支持导出 CSV。',
        ],
      ];
  return (
    <div className="press-subpage">
      <div className="press-wrap">
        <span className="press-badge press-mono">{en ? 'Free SEO tools' : '免费 SEO 工具'}</span>
        <h1 className="press-title press-serif">
          {en ? 'Explore public search data with free SEO tools' : '无需登录即可使用的公开 SEO 工具'}
        </h1>
        <p className="press-subtitle">
          {en
            ? 'No Search Console or webmaster authorization required.'
            : '这些工具不依赖 Google Search Console 或第三方平台授权，打开页面就能直接使用。'}
        </p>
        <hr className="press-dash" style={{ marginTop: 40 }} />
        <div className="directory">
          {content.map(([title, info, desc], i) => {
            const link = '/tools/' + (i ? 'versus' : 'topic') + '-graph/';
            return (
              <article className="press-card press-card-hover" key={link}>
                <div>
                  <div className="press-lab press-mono">
                    <span>0{i + 1}</span>
                    <span className="press-badge">
                      {en ? 'Free' : '免登录'} · {info}
                    </span>
                  </div>
                  <h2 className="press-serif">
                    <a href={link}>{title}</a>
                  </h2>
                  <p>{desc}</p>
                </div>
                <div className="directory-action">
                  <a href={link} className="press-btn press-btn-blue press-btn-sm">
                    <span>{en ? 'Use tool' : '立即使用'}</span>
                    <i>→</i>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
export function GraphPage({ versus }: { versus: boolean }) {
  return (
    <Paper>
      <GraphTool versus={versus} />
    </Paper>
  );
}
const cache = new Map<string, { data: Entry[]; ttl: number }>();
const abortErr = () => new DOMException('Aborted', 'AbortError');
async function lookup(args: Lookup, signal: AbortSignal) {
  if (signal.aborted) throw abortErr();
  const key = JSON.stringify(args),
    earlier = cache.get(key);
  if (earlier && earlier.ttl > Date.now()) return earlier.data;
  let data: Entry[] | undefined;
  if (args.type !== 'versus') {
    try {
      data = await wikiRead(args, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  if (!data) {
    const r = await fetch('/api/graph', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal,
    });
    const res = (await r.json()) as { message?: string } & Entry[];
    if (!r.ok) throw Error(res.message || 'HTTP ' + r.status);
    data = res as Entry[];
  }
  if (signal.aborted) throw abortErr();
  if (cache.size > 450) cache.delete(cache.keys().next().value!);
  cache.set(key, { data, ttl: Date.now() + (args.type === 'versus' ? 86400000 : 1800000) });
  return data;
}
async function retryLookup(b: Lookup, signal: AbortSignal) {
  try {
    return await lookup(b, signal);
  } catch (e) {
    if (signal.aborted || String(e).includes('401')) throw e;
    await new Promise((r) => setTimeout(r, 700));
    return lookup(b, signal);
  }
}
function GraphTool({ versus }: { versus: boolean }) {
  const { en } = useLang(),
    t = (zh: string, eng: string) => (en ? eng : zh);
  const title = versus ? t('对比图谱', 'Versus Graph') : t('主题图谱', 'Topic Graph');
  const [lang, pick] = useState(versus ? 'us' : 'en'),
    [q, change] = useState(''),
    [root, setRoot] = useState(''),
    [error, fail] = useState(''),
    [progress, track] = useState(''),
    [map, draw] = useState<Graph | null>(null);
  const [suggestions, suggest] = useState<Entry[]>([]),
    [focus, setFocus] = useState(false),
    [current, mark] = useState(-1),
    [vertex, select] = useState<Vertex | null>(null);
  const token = useRef<AbortController | null>(null),
    box = useRef<HTMLDivElement>(null);
  const langs = versus ? Object.keys(regions) : Object.keys(wikilangs);
  function label(code: string) {
    const [key, zh, name] = regions[code] || [],
      locale = wikilangs[(versus ? key?.split('-')[0] : code) || 'en'];
    return versus
      ? (en ? name : zh) + ' · ' + locale[+en]
      : en
        ? locale[1] + ' Wikipedia'
        : locale[0] + '维基百科';
  }
  useEffect(() => () => token.current?.abort(), []);
  useEffect(() => {
    const ac = new AbortController();
    suggest([]);
    mark(-1);
    if (!focus || !q.trim() || versus || progress) return;
    const id = setTimeout(
      () =>
        lookup({ q: q.trim(), lang, type: 'search' }, ac.signal)
          .then((v) => {
            if (!ac.signal.aborted) suggest(v);
          })
          .catch(() => {}),
      300,
    );
    return () => {
      clearTimeout(id);
      ac.abort();
    };
  }, [focus, q, lang, versus, !!progress]);
  async function generate(term: string, locale = lang) {
    let text = term.trim();
    if (!text) return;
    token.current?.abort();
    const task = new AbortController();
    token.current = task;
    select(null);
    setFocus(false);
    change(text);
    setRoot(text);
    draw(null);
    fail('');
    suggest([]);
    const { signal } = task,
      req = (q: string): Lookup => ({
        q,
        lang: versus ? regions[locale][0] : locale,
        region: versus ? locale : undefined,
        type: versus ? 'versus' : 'topic',
      });
    const report = versus
      ? t('正在读取谷歌联想', 'Reading Google suggestions')
      : t('正在读取维基百科', 'Reading Wikipedia');
    track(report + ' 1 / ' + (versus ? 11 : 21));
    try {
      let first = await retryLookup(req(text), signal);
      if (!first.length && !versus) {
        const hits = await lookup({ q: text, lang: locale, type: 'search' }, signal);
        if (hits.length && titleKey(hits[0].title) !== titleKey(text)) {
          text = hits[0].title;
          change(text);
          setRoot(text);
          first = await retryLookup(req(text), signal);
        }
      }
      if (signal.aborted) return;
      if (!first.length) {
        fail(t('没有找到相关内容，请换一个搜索词或切换语言。', 'No matches. Try a different term or language.'));
        return;
      }
      const layers: Entry[][] = first.map(() => []);
      let count = 1,
        idx = 0,
        errors = 0;
      const intro = versus
        ? Promise.resolve('')
        : retryLookup({ q: text, type: 'summary', lang: locale }, signal)
            .then((data) => data[0]?.summary || '')
            .catch(() => '');
      const render = () => {
        const d = box.current?.getBoundingClientRect();
        draw(layout(text, first, layers, d?.width || 1090, d?.height || 620));
      };
      render();
      const batch = async () => {
        while (idx < first.length && !signal.aborted) {
          const pos = idx++;
          try {
            layers[pos] = await retryLookup(req(first[pos].title), signal);
          } catch {
            if (!signal.aborted) errors++;
          }
          if (signal.aborted) return;
          track(report + ' ' + ++count + ' / ' + (1 + first.length));
          if (count % 5 === 0) render();
        }
      };
      await Promise.all(Array.from({ length: versus ? 3 : 4 }, batch));
      const summary = await intro;
      if (!signal.aborted) {
        const bounds = box.current?.getBoundingClientRect();
        const network = layout(text, first, layers, bounds?.width || 1090, bounds?.height || 620);
        network.nodes[0].summary = summary;
        draw(network);
        if (errors)
          fail(
            t(
              errors + ' 个分支暂时无法读取，已显示其余结果。',
              errors + ' branches unavailable. Showing the remaining results.',
            ),
          );
      }
    } catch (e) {
      if (!signal.aborted) fail(errorText(e));
    } finally {
      if (!signal.aborted) track('');
    }
  }
  const samples = versus
    ? ['notion', 'python', 'iphone']
    : lang === 'zh'
      ? ['搜索引擎优化', '咖啡', '电动汽车']
      : ['Search engine optimization', 'Coffee', 'Electric vehicle'];
  const link = (v: string) => (versus ? searchURL(v, lang) : wikiURL(v, lang));
  const count = (level: number) => map?.nodes.filter((n) => n.level === level).length || 0;
  const exportMap = () => {
    if (!map) return;
    const rows = map.nodes.map((n) => ({
      title: n.title,
      level: n.level,
      description: n.summary,
      connections: n.links.length,
      related: n.links.map((id) => map.nodes.find((z) => z.id === id)?.title).join(' | '),
      url: link(n.title),
    }));
    csv(
      title + '-' + root.replace(/[^\p{L}\p{N}.\- ]/gu, '_'),
      rows,
      en
        ? undefined
        : {
            title: versus ? '对比词' : '条目',
            level: '层级',
            description: '简介',
            connections: '连接数',
            related: '相连条目',
            url: '网址',
          },
    );
  };

  return (
    <div className="press-subpage">
      <div className="press-wrap graph-tool">
        <p className="press-crumb press-mono">
          <a href="/tools/">{t('免费工具', 'Free tools')}</a> / {title}
        </p>
        <h1 className="press-title press-serif">{title}</h1>
        <p className="press-subtitle">
          {versus
            ? t(
                '输入一个产品、品牌或工具名，展开两层谷歌搜索框「<词> vs …」联想出的对比词，支持 23 个语言地区与 CSV 导出。',
                'Map suggested comparisons for a product, brand or tool. Explore two levels of Google suggestions across 23 regions and export to CSV.',
              )
            : t(
                '输入一个维基百科条目，画出和它最相似的 20 个条目并展开两层，直接读取维基百科，无需额外授权。',
                'Choose a Wikipedia article to discover its 20 closest topics and explore two levels of connections.',
              )}
        </p>
        <form
          className="graph-controls"
          onSubmit={(e) => {
            e.preventDefault();
            generate(current >= 0 && suggestions[current] ? suggestions[current].title : q);
          }}
        >
          <div className="graph-entry">
            <div className="graph-search">
              <button type="submit" aria-label={t('搜索', 'Search')}>
                <Search size={16} />
              </button>
              <input
                value={q}
                maxLength={110}
                autoComplete="off"
                aria-label={versus ? t('词', 'Term') : t('维基百科条目', 'Wikipedia article')}
                placeholder={
                  versus
                    ? t('输入一个词，比如产品或工具名', 'Product, brand or tool')
                    : t('输入一个维基百科条目', 'Enter a Wikipedia article')
                }
                onChange={(e) => {
                  change(e.target.value);
                  setFocus(true);
                }}
                onFocus={() => setFocus(true)}
                onBlur={() => setFocus(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setFocus(false);
                    return;
                  }
                  if (!suggestions.length) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    mark((current + 1) % suggestions.length);
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    mark(current <= 0 ? suggestions.length - 1 : current - 1);
                  }
                }}
              />
              {versus && <span>vs …</span>}
            </div>
            {focus && !!suggestions.length && (
              <div className="graph-suggestions">
                {suggestions.map((v, i) => (
                  <button
                    type="button"
                    className={i === current ? 'picked' : ''}
                    key={v.title}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => generate(v.title)}
                  >
                    {v.title}
                    <small>{v.summary}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="graph-button language">
            <Globe size={16} />
            {label(lang)}
            <select
              aria-label={t('语言和地区', 'Language and region')}
              value={lang}
              onChange={(e) => {
                const l = e.target.value;
                pick(l);
                if (root) generate(root, l);
              }}
            >
              {langs.map((l) => (
                <option value={l} key={l}>
                  {label(l)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="graph-button right" disabled={!map || !!progress} onClick={exportMap}>
            <Download size={16} />
            {t('导出 CSV', 'Export CSV')}
          </button>
        </form>
        <div className="press-card press-card-flush graph-surface" ref={box}>
          {map ? (
            <Stage key={root} map={map} title={title} select={select} en={en} parent={box} />
          ) : (
            <div className="graph-empty">
              {progress ? <LoaderCircle className="spin" /> : versus ? <GitCompareArrows /> : <Network />}
              <p>
                {progress ||
                  error ||
                  (versus
                    ? t(
                        '输入一个词，画出谷歌搜索框里「这个词 vs …」联想出的词，再对每个词继续查，展开两层。',
                        'Enter a term to see what people compare it to.',
                      )
                    : t(
                        '输入一个维基百科条目，画出和它相似的条目，每个条目取 20 个，展开两层。',
                        'Explore 20 related topics at a time, two layers deep.',
                      ))}
              </p>
              {!progress && (
                <div>
                  {error && (
                    <button className="graph-button" onClick={() => generate(root)}>
                      {t('重试', 'Try again')}
                    </button>
                  )}
                  {samples.map((s) => (
                    <button key={s} className="graph-button" onClick={() => generate(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {map && progress && (
            <div className="graph-tag">
              <LoaderCircle className="spin" size={15} />
              {progress}
            </div>
          )}
          {map && !progress && (
            <div className="graph-caption">
              {count(1)} {versus ? t('个对比词', 'comparisons') : t('个相似条目', 'related topics')} · {count(2)}{' '}
              {versus ? t('个二级词', 'secondary terms') : t('个二级条目', 'secondary topics')} ·{' '}
              {t('数据来自', 'Source: ')}
              {versus ? t('谷歌联想', 'Google Suggest') : t('维基百科', 'Wikipedia')}
            </div>
          )}
        </div>
        {!!map && error && (
          <div className="graph-error">
            {error} <button onClick={() => generate(root)}>{t('重试', 'Retry')}</button>
          </div>
        )}
        <Help versus={versus} />
        {vertex && map && (
          <InfoPanel
            map={map}
            entry={map.nodes.find((x) => x.id === vertex.id) || vertex}
            select={select}
            key={vertex.id}
            versus={versus}
            lang={lang}
            generate={generate}
            link={link}
          />
        )}
      </div>
    </div>
  );
}
function Stage({
  map,
  title,
  select,
  en,
  parent,
}: {
  map: Graph;
  title: string;
  select: (v: Vertex) => void;
  en: boolean;
  parent: React.RefObject<HTMLDivElement | null>;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const fit = useCallback(() => {
    const width = parent.current?.clientWidth || 1090,
      height = parent.current?.clientHeight || 620;
    const x1 = Math.min(...map.nodes.map((v) => v.x - v.w / 2)),
      x2 = Math.max(...map.nodes.map((v) => v.x + v.w / 2)),
      y1 = Math.min(...map.nodes.map((v) => v.y - v.h / 2)),
      y2 = Math.max(...map.nodes.map((v) => v.y + v.h / 2));
    const z = Math.max(0.08, Math.min(0.92, (width - 58) / (x2 - x1), (height - 68) / (y2 - y1)));
    return { x: width / 2 - ((x1 + x2) * z) / 2, y: height / 2 - ((y1 + y2) * z) / 2, z };
  }, [map, parent]);
  const [pos, move] = useState(fit),
    [hover, light] = useState<Vertex | null>(null),
    [offsets, setOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    pos: typeof pos;
    vertex?: Vertex;
    offset: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const active = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  useEffect(() => {
    const el = parent.current;
    if (!el) return;
    setOffsets({});
    move(fit());
    light(null);
    const r = new ResizeObserver(() => move(fit()));
    r.observe(el);
    return () => r.disconnect();
  }, [fit]);
  const zoom = useCallback((f: number, x?: number, y?: number) => {
    const el = svg.current;
    if (!el) return;
    const a = x ?? el.clientWidth / 2,
      b = y ?? el.clientHeight / 2;
    move((p) => {
      const z = Math.min(4, Math.max(0.06, p.z * f));
      return { x: a - (a - p.x) * (z / p.z), y: b - (b - p.y) * (z / p.z), z };
    });
  }, []);
  useEffect(() => {
    const el = svg.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0017), e.clientX - b.left, e.clientY - b.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoom]);
  const pointerPos = (e: React.PointerEvent) => ({ x: e.clientX, y: e.clientY });
  function apart() {
    const [a, b] = [...active.current.values()];
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  function down(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    active.current.set(e.pointerId, pointerPos(e));
    svg.current?.setPointerCapture(e.pointerId);
    if (active.current.size === 2) {
      pinch.current = { d: apart(), z: pos.z };
      drag.current = null;
      return;
    }
    const n = (e.target as Element).closest('[data-order]')?.getAttribute('data-order');
    const vertex = n != null ? map.nodes[+n] : undefined;
    drag.current = {
      id: e.pointerId,
      pos,
      ...pointerPos(e),
      vertex,
      moved: false,
      offset: (vertex && offsets[vertex.id]) || { x: 0, y: 0 },
    };
  }
  function motion(e: React.PointerEvent<SVGSVGElement>) {
    if (!active.current.has(e.pointerId)) return;
    active.current.set(e.pointerId, pointerPos(e));
    if (pinch.current && active.current.size === 2) {
      const p = pinch.current;
      zoom(((apart() / Math.max(1, p.d)) * p.z) / pos.z);
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    light(null);
    if (d.vertex) {
      const id = d.vertex.id;
      setOffsets((o) => ({ ...o, [id]: { x: d.offset.x + dx / d.pos.z, y: d.offset.y + dy / d.pos.z } }));
    } else move({ ...d.pos, x: d.pos.x + dx, y: d.pos.y + dy });
  }
  function release(e: React.PointerEvent) {
    active.current.delete(e.pointerId);
    pinch.current = null;
    const d = drag.current;
    drag.current = null;
    if (e.type === 'pointerup' && d && !d.moved && d.vertex) select(d.vertex);
  }
  const X = (n: Vertex) => n.x + (offsets[n.id]?.x || 0),
    Y = (n: Vertex) => n.y + (offsets[n.id]?.y || 0);
  const visible = hover ? new Set([hover.id, ...hover.links]) : null;
  const reset = () => {
    move(fit());
    setOffsets({});
  };
  return (
    <>
      <svg
        className="graph-canvas"
        ref={svg}
        aria-label={title}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={motion}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') zoom(1.3);
          if (e.key === '-') zoom(1 / 1.3);
          if (e.key === '0') reset();
        }}
        onMouseLeave={() => light(null)}
      >
        <g transform={'translate(' + pos.x + ' ' + pos.y + ') scale(' + pos.z + ')'}>
          <g className="graph-lines">
            {map.pairs.map(([a, b], i) => (
              <line
                key={i}
                x1={X(a)}
                y1={Y(a)}
                x2={X(b)}
                y2={Y(b)}
                strokeWidth={a.level === 0 ? 5 : 2}
                opacity={hover ? (a === hover || b === hover ? 0.85 : 0.035) : a.level === 0 ? 0.38 : 0.21}
              />
            ))}
          </g>
          {map.nodes.map((v, i) => (
            <g
              key={v.id}
              className={'graph-node level' + v.level + (hover === v ? ' selected' : '')}
              data-order={i}
              transform={'translate(' + X(v) + ' ' + Y(v) + ')'}
              opacity={visible && !visible.has(v.id) ? 0.17 : 1}
              onMouseEnter={() => {
                if (!drag.current) light(v);
              }}
              onMouseLeave={() => light(null)}
              role="button"
              aria-label={v.title}
              tabIndex={v.level < 2 ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  select(v);
                }
              }}
            >
              <rect
                x={-v.w / 2}
                y={-v.h / 2}
                width={v.w}
                height={v.h}
                rx={[17, 9.5, 2][v.level]}
                strokeWidth={[5, 3, 1][v.level]}
              />
              <text textAnchor="middle" y={v.font * 0.3} fontSize={v.font} fontWeight={v.weight}>
                {v.title}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <div className="graph-zoom">
        {[en ? 'Zoom out' : '缩小', en ? 'Zoom in' : '放大', en ? 'Fit view' : '回到全图'].map((k, i) => (
          <button
            className="graph-button"
            aria-label={k}
            title={k}
            key={i}
            onClick={() => (i === 2 ? reset() : zoom(i === 1 ? 1.4 : 1 / 1.4))}
          >
            {i === 0 ? <Minus /> : i === 1 ? <Plus /> : <Maximize2 />}
          </button>
        ))}
      </div>
    </>
  );
}

function InfoPanel({
  map,
  entry,
  select,
  versus,
  lang,
  generate,
  link,
}: {
  map: Graph;
  entry: Vertex;
  select: (v: Vertex | null) => void;
  versus: boolean;
  lang: string;
  generate: (q: string) => void;
  link: (s: string) => string;
}) {
  const { en } = useLang(),
    t = (zh: string, eng: string) => (en ? eng : zh);
  const [intro, set] = useState(entry.summary),
    button = useRef<HTMLButtonElement>(null);
  const neighbors = entry.links.map((k) => map.nodes.find((v) => v.id === k)!).filter(Boolean);
  useEffect(() => {
    const active = document.activeElement;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') select(null);
    };
    document.addEventListener('keydown', close);
    const ctrl = new AbortController();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus({ preventScroll: true });
    if (!versus)
      lookup({ q: entry.title, lang, type: 'summary' }, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted && r[0]?.summary) set(r[0].summary);
        })
        .catch(() => {});
    return () => {
      ctrl.abort();
      document.removeEventListener('keydown', close);
      document.body.style.overflow = overflow;
      if (active instanceof HTMLElement) active.focus({ preventScroll: true });
    };
  }, [entry.title, lang, versus]);
  return (
    <div
      className="graph-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) select(null);
      }}
    >
      <aside role="dialog" className="graph-panel" aria-label={entry.title} aria-modal="true">
        <div className="graph-heading">
          <div>
            <small className="press-mono">
              {versus ? t('谷歌联想词', 'Google suggestion') : t('维基百科条目', 'Wikipedia article')}
            </small>
            <h2 className="press-serif">{entry.title}</h2>
          </div>
          <button
            className="graph-button"
            ref={button}
            onClick={() => select(null)}
            aria-label={t('关闭', 'Close')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="graph-detail">
          <div>
            {entry.level !== 0 && (
              <button className="graph-button strong" onClick={() => generate(entry.title)}>
                {t('以此为中心展开', 'Explore this term')}
                <ArrowRight size={14} />
              </button>
            )}
            <a className="graph-button" href={link(entry.title)} target="_blank" rel="noreferrer">
              {versus ? t('在 Google 搜索', 'Search Google') : t('在维基百科打开', 'Open on Wikipedia')}
            </a>
          </div>
          {!versus && intro && (
            <>
              <h3>{t('简介', 'Overview')}</h3>
              <p>{intro}</p>
            </>
          )}
          <h3>
            {t('图上相连的条目', 'Connections')}（{neighbors.length}）
          </h3>
          {neighbors.map((n) => (
            <button key={n.id} className="graph-neighbor" onClick={() => select(n)}>
              {n.title}
              <small>{n.summary}</small>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
function Help({ versus }: { versus: boolean }) {
  const { en } = useLang();
  const items = versus
    ? en
      ? [
          [
            'How it works',
            'Google suggestions for a term followed by “vs” form the first layer. Each match then starts a new comparison.',
          ],
          [
            'Explore and export',
            'Choose a region and click a node to open a local Google search or start a new graph. Download all connections as CSV.',
          ],
          [
            'Suggestions and caching',
            'This private workspace asks Google for suggestions and can reuse recent responses for up to 24 hours. Results vary by location.',
          ],
        ]
      : [
          [
            '工作原理',
            '根据谷歌对“关键词 vs ”的自动补全得到第一层词，再分别使用这些词检索下一层，绘制产品、品牌或工具间的对比关系。',
          ],
          [
            '探索与导出',
            '切换 23 个语言地区。点击节点查看相连词、展开新的图谱或在指定地区用谷歌搜索。也可以将关系导出为 CSV。',
          ],
          [
            '联想词与缓存',
            '私有工作台通过服务端查询谷歌联想。同一地区和词条的结果最多缓存 24 小时。联想词随语言、地区和查询时间而变化。',
          ],
        ]
    : en
      ? [
          [
            'How it works',
            'For each topic, Wikipedia’s morelike: search identifies up to 20 related articles. Repeat once to see a two-level map in 17 languages.',
          ],
          [
            'Read and export',
            'Choose a topic to read its summary, see its neighbors and start a new map. The CSV includes article URLs and connections.',
          ],
          [
            'Data sources',
            'Results link to Wikipedia articles. The browser queries Wikipedia first. The site can retry a failed request. Search Console data is never included.',
          ],
        ]
      : [
          [
            '图谱是怎么生成的',
            '从中心条目出发，用维基百科的 morelike: 搜索最多 20 个相关文章，再分别查找下一层。可切换 17 种语言。',
          ],
          [
            '查看简介与导出',
            '点击条目在右侧查看简介和相连的主题，也可将它设为中心重新展开。CSV 包含条目网址、简介、层级和连接关系。',
          ],
          [
            '隐私与数据来源',
            '浏览器优先直连维基百科，无法访问时由站点服务端重试。检索不使用 Search Console 数据。条目内容由维基百科贡献者提供。',
          ],
        ];
  return (
    <section className="graph-docs">
      {items.map(([k, v], i) => (
        <article className="press-card press-prose" key={k}>
          <div className="press-mono">0{i + 1}</div>
          <h2>{k}</h2>
          <p>{v}</p>
        </article>
      ))}
    </section>
  );
}
