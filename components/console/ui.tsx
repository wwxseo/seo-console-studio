'use client';
import { grantId } from './data';
import { useText } from './i18n';
import React, { type ReactNode as Node, useEffect, useRef, useState, useMemo, useId } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  X,
  Download,
  Search,
  ArrowDown,
  ArrowUp,
  LoaderCircle,
  RefreshCw,
  Check,
  Funnel,
  Link2,
  Maximize2,
  ExternalLink,
  Info,
} from 'lucide-react';
import { csv, domain, num, fixed, pct, compact, path, type Obj, type State, day } from './data';
export const colors = [
  '#4285f4',
  '#5e35b1',
  '#14ac75',
  '#ff9e33',
  '#ef4759',
  '#62c1ce',
  '#db469f',
  '#82af38',
  '#a398d7',
  '#da7723',
];
export const labels: Record<string, string> = {
  query: '查询词',
  keyword: '关键词',
  page: '页面',
  url: '网址',
  site_url: '站点',
  clicks: '点击',
  impressions: '展示',
  ctr: 'CTR',
  position: '排名',
  country: '国家',
  device: '设备',
  date: '日期',
  name: '名称',
  prev_clicks: '上期点击',
  prev_impressions: '上期展示',
  prev_position: '上期排名',
  position_change: '排名变化',
  click_change_pct: '点击变化',
  impression_change_pct: '展示变化',
  status: '状态',
  title: '标题',
  description: '描述',
  scope: '范围',
  before_clicks: '更新前',
  after_clicks: '更新后',
  click_delta: '点击变化',
  days_live: '上线天数',
  first_seen: '首次展示',
  page_count: '页数',
  count: '数量',
  best_page: '排名页面',
  source: '来源',
  destination: '目标',
  event: '事件',
  event_date: '日期',
  last_access: '最近访问',
  size: '大小',
  last_crawled: '上次抓取',
  submitted: '提交日期',
  url_count: '网址数量',
  type: '类型',
  total_clicks: '点击',
  total_impressions: '展示',
  avg_position: '排名',
  prev_ctr: '上期 CTR',
  clicks_delta: '点击变化',
  tracked_keywords: '跟踪词数',
  declined: '下降',
  improved: '上升',
  with_impressions: '有展示',
  decaying_pages: '衰退页面',
  lost_clicks: '流失点击',
  current_clicks: '点击',
  current_impressions: '展示',
  clicks_change_pct: '点击变化',
  impressions_change_pct: '展示变化',
  previous_clicks: '上期点击',
  searchAppearance: '搜索外观',
  old_url: '旧网址',
  new_url: '新网址',
  before_impressions: '此前展示',
  recent_clicks: '最近点击',
  recent_impressions: '最近展示',
  group_name: '语言',
  query_count: '查询词数',
  code: '项目',
  severity: '严重程度',
  last_state_update: '更新日期',
  first_month_clicks: '首月点击',
  last_month_clicks: '末月点击',
  drop_pct: '跌幅',
  clicks_lost: '流失点击',
  phrase: '短语',
  match: '匹配方式',
  remind_on: '提醒日期',
  indexing_state: '索引状态',
  verdict: '结论',
  coverage_state: '索引状态',
  last_crawl: '最新抓取',
  rich_results: '富媒体结果',
  checked: '检查时间',
};
export const valueText = (k: string, v: any) => {
  if (v == null || v === '') return '—';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'number') {
    if (k.includes('ctr') || k.endsWith('_pct')) return pct(v);
    if (k.includes('position') || k.includes('per_day')) return fixed(v);
    return compact(v);
  }
  if (['old_url', 'new_url', 'page', 'destination', 'best_page'].includes(k)) return path(v);
  return String(v);
};
export function useSlide(value: string | number | boolean, count: number) {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = group.current;
    if (!el) return;
    const align = () => {
      const item = el.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!item || !item.offsetWidth) {
        delete el.dataset.slide;
        return;
      }
      const animate = el.dataset.slide === 'true';
      el.style.setProperty('--seg-left', item.offsetLeft + 'px');
      el.style.setProperty('--seg-top', item.offsetTop + 'px');
      el.style.setProperty('--seg-width', item.offsetWidth + 'px');
      el.style.setProperty('--seg-height', item.offsetHeight + 'px');
      el.dataset.slide = 'true';
      if (el.scrollWidth > el.clientWidth + 2) {
        const label = item.getBoundingClientRect(),
          outer = el.getBoundingClientRect();
        if (label.left < outer.left || label.right > outer.right)
          el.scrollLeft += label.left - outer.left - (outer.width - label.width) / 2;
      }
      if (!animate) el.getBoundingClientRect();
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    el.querySelectorAll('button').forEach((b) => observer.observe(b));
    return () => observer.disconnect();
  }, [value, count]);
  return group;
}

export function Seg({
  options,
  value,
  onChange,
  small = false,
  aria = '切换视图',
  className = '',
}: {
  options: (string | [string, Node])[];
  value: string;
  onChange: (v: string) => void;
  small?: boolean;
  aria?: string;
  className?: string;
}) {
  const tx = useText();
  const group = useSlide(value, options.length);
  return (
    <div
      ref={group}
      className={'seg ' + (small ? 'small ' : '') + className}
      role="group"
      aria-label={tx(aria)}
    >
      {options.map((x) => {
        const [id, label] = typeof x === 'string' ? [x, x] : x;
        return (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
            {tx(label)}
          </button>
        );
      })}
    </div>
  );
}
export function Btn({
  children,
  icon,
  primary = false,
  sm = false,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: Node; primary?: boolean; sm?: boolean }) {
  return (
    <button
      type="button"
      className={'btn ' + (primary ? 'primary ' : '') + (sm ? 'small ' : '') + className}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}
export function IconBtn({
  title,
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const tx = useText();
  return (
    <button
      type="button"
      title={tx(title)}
      aria-label={tx(title)}
      className={'iconbtn ' + className}
      {...props}
    >
      {children}
    </button>
  );
}
export function Input({
  value,
  onChange,
  placeholder = '搜索…',
  className = '',
  auto = false,
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
  className?: string;
  auto?: boolean;
}) {
  const tx = useText();
  return (
    <div className={'input-search ' + className}>
      <Search size={14} />
      <input
        value={value}
        autoFocus={auto}
        aria-label={tx(placeholder)}
        placeholder={tx(placeholder)}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? (
        <IconBtn title={tx('清空')} onClick={() => onChange('')}>
          <X />
        </IconBtn>
      ) : null}
    </div>
  );
}
export function Select({
  options,
  value,
  onChange,
  className = '',
  ...props
}: {
  options: Record<string, string> | string[];
  value: string | number;
  onChange: (v: string) => void;
  className?: string;
  'aria-label'?: string;
  disabled?: boolean;
}) {
  const tx = useText();
  return (
    <span className={'select ' + className}>
      <select {...props} value={value} onChange={(e) => onChange(e.target.value)}>
        {(Array.isArray(options) ? options.map((o) => [o, o]) : Object.entries(options)).map(([k, t]) => (
          <option key={k} value={k}>
            {tx(t)}
          </option>
        ))}
      </select>
      <ChevronDown />
    </span>
  );
}
export function Export({
  rows,
  name,
  columns,
  small = false,
  onClick,
  loading = false,
  partial = false,
}: {
  loading?: boolean;
  partial?: boolean;
  rows: Obj[];
  name: string;
  columns?: Record<string, string>;
  small?: boolean;
  onClick?: () => void;
}) {
  const tx = useText();
  if (grantId()) return null;
  return (
    <Btn
      sm={small}
      icon={<Download />}
      disabled={loading || (!rows?.length && !onClick)}
      aria-busy={loading}
      aria-label={loading ? tx('正在读取数据') : partial ? tx('仅导出已读取的记录') : tx('导出 CSV')}
      title={
        loading
          ? tx('数据仍在读取，完成后即可导出')
          : partial
            ? tx('仅导出已读取的 ') + num(rows.length) + tx(' 条记录')
            : tx('导出 CSV')
      }
      onClick={
        onClick ||
        (() =>
          csv(
            tx(name),
            rows,
            columns ? Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, tx(v)])) : undefined,
          ))
      }
    >
      {loading ? tx('正在读取…') : partial ? tx('导出已读行') : tx('导出 CSV')}
    </Btn>
  );
}
export function Arrow({
  n,
  opposite = false,
  percent = false,
  signed = false,
  precision,
  empty = '—',
}: {
  n?: number | null;
  opposite?: boolean;
  percent?: boolean;
  signed?: boolean;
  precision?: number;
  empty?: string;
}) {
  const tx = useText();
  if (n == null || !isFinite(n) || Math.abs(n) < 0.00001) return <span className="muted">{tx(empty)}</span>;
  const pos = opposite ? n < 0 : n > 0;
  return (
    <span className={'delta ' + (pos ? 'good' : 'bad')}>
      {signed ? (n > 0 ? '+' : '-') : pos ? '▲' : '▼'}
      {precision != null
        ? fixed(Math.abs(n), precision)
        : percent
          ? Math.round(Math.abs(n))
          : compact(Math.abs(n))}
      {percent ? '%' : ''}
    </span>
  );
}
export function Busy({ text = '正在读取…' }: { text?: string }) {
  const tx = useText();
  return (
    <div className="busy">
      <LoaderCircle className="spin" size={17} />
      {tx(text)}
    </div>
  );
}
export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  const tx = useText();
  return (
    <div role="alert" className="warning">
      <Info size={16} />
      <span>{tx(message)}</span>
      {retry && (
        <Btn sm icon={<RefreshCw />} onClick={retry}>
          {tx('重试')}
        </Btn>
      )}
    </div>
  );
}
export function Wait({ state, children, table = false }: { state: State; children: Node; table?: boolean }) {
  return state.loading ? (
    table ? (
      <Skeleton />
    ) : (
      <Busy />
    )
  ) : state.error ? (
    <Problem message={state.error} retry={state.retry} />
  ) : (
    <>{children}</>
  );
}
export function Skeleton({ rows = 9 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          {[1, 2, 3, 4, 5].map((k) => (
            <i key={k} />
          ))}
        </div>
      ))}
    </div>
  );
}
export function Dot({ color }: { color: string }) {
  return <i className="dot" style={{ background: color }} />;
}
export function Empty({
  icon,
  title,
  text,
  children,
}: {
  icon?: Node;
  title: string;
  text?: string;
  children?: Node;
}) {
  const tx = useText();
  return (
    <section className="panel empty">
      {icon}
      <strong>{tx(title)}</strong>
      {text && <p>{tx(text)}</p>}
      {children}
    </section>
  );
}
export function Notice({ children }: { children: Node }) {
  return <p className="fine notice">{children}</p>;
}
export function Modal({
  title,
  close,
  children,
  width = 512,
  footer,
  klass = '',
}: {
  title: Node;
  close: () => void;
  children: Node;
  width?: number;
  footer?: Node;
  klass?: string;
}) {
  const tx = useText();
  const ref = useRef<HTMLDivElement>(null),
    id = useId();
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const former = document.activeElement as HTMLElement;
    const element = ref.current;
    const handle = (e: KeyboardEvent) => {
      if (element !== Array.from(document.querySelectorAll('.modal')).at(-1)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        latest.current();
      }
      if (e.key === 'Tab' && element) {
        const el = Array.from(
          element.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select,textarea,a[href]',
          ),
        ).filter((x) => x.offsetWidth > 0);
        if (!el.length) return;
        if (e.shiftKey && document.activeElement === el[0]) {
          el[el.length - 1].focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === el.at(-1)) {
          el[0].focus();
          e.preventDefault();
        }
      }
    };
    document.addEventListener('keydown', handle, true);
    if (!element?.contains(document.activeElement)) element?.focus();
    return () => {
      document.removeEventListener('keydown', handle, true);
      former?.focus?.({ preventScroll: true });
    };
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        ref={ref}
        className={'modal ' + klass}
        style={{ width }}
      >
        <header>
          <h2 id={id}>{tx(title)}</h2>
          <IconBtn title={tx('关闭')} onClick={close}>
            <X />
          </IconBtn>
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
export function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => {
    if (!open) return;
    function mouse(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Element) && !(e.target as Element)?.closest('.shade'))
        fn.current();
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('.shade')) fn.current();
    }
    document.addEventListener('mousedown', mouse);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', mouse);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return ref;
}
export function Favicon({site}:{site:string}) {
 const host=domain(site).split('/')[0];
 return <span className="favicon">{host.charAt(0).toUpperCase()}</span>
}
type TotalToggle = { pressed: boolean; onClick: () => void };
export function TotalStrip({ items }: { items: [Node, Node, (string | TotalToggle)?, Node?][] }) {
  const tx = useText();
  return (
    <div className="panel totals" style={{ '--n': items.length } as React.CSSProperties}>
      {items.map(([label, value, style, sub], i) => {
        const toggle = typeof style === 'object' ? style : undefined;
        const number = (
          <strong className={typeof style === 'string' ? style : undefined}>
            {typeof value === 'number' || typeof value === 'string'
              ? <span className="motion-figure" key={value}>{value}</span> : value}
          </strong>
        );
        if (toggle) {
          const Icon = toggle.pressed ? Check : Funnel;
          return (
            <div key={i} className="total-toggle" data-active={toggle.pressed}>
              <button type="button" aria-pressed={toggle.pressed}
                onClick={toggle.onClick} title={tx(toggle.pressed ? '取消筛选' : '点击筛选')}>
                {number}
                <span>{tx(label)}</span>
                <Icon aria-hidden="true" size={15} strokeWidth={toggle.pressed ? 2.5 : 1.75} />
              </button>
            </div>
          );
        }
        return (
          <div key={i}>
            {number}
            <div>{tx(label)}</div>
            {sub && <div>{sub}</div>}
          </div>
        );
      })}
    </div>
  );
}
export function Bar({
  v,
  max,
  color = colors[0],
  thin = false,
  min = 0,
}: {
  v: number;
  max: number;
  color?: string;
  thin?: boolean;
  min?: number;
}) {
  return (
    <div className={'bar ' + (thin ? 'thin' : '')}>
      <i
        style={{
          backgroundColor: color,
          width: (max && v > 0 ? Math.min(Math.max((100 * v) / max, min), 100) : 0) + '%',
        }}
      />
    </div>
  );
}
export function Copy({ value, label = '复制' }: { value: string; label?: string }) {
  const tx = useText();
  const [ok, set] = useState(false);
  return (
    <Btn
      sm
      icon={ok ? <Check className="motion-check" /> : <Link2 />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1800);
        } catch {
          window.prompt('复制以下内容', value);
        }
      }}
    >
      {ok ? tx('已复制') : tx(label)}
    </Btn>
  );
}
export function Ext({
  href,
  children,
  className = 'btn',
}: {
  href: string;
  children: Node;
  className?: string;
}) {
  return (
    <a href={href} className={className} target="_blank" rel="noreferrer">
      {children}
      <ExternalLink size={13} />
    </a>
  );
}
type Col = {
  key: string;
  label?: Node;
  w?: string | number;
  align?: 'left' | 'center' | 'right';
  render?: (r: any, i: number) => Node;
  sort?: boolean;
  tip?: string;
};
export function Table({
  rows = [],
  cols,
  defaultSort = '',
  desc = true,
  click,
  expand,
  empty = '暂无数据',
  classname = '',
  cap = 100,
  emptyAction,
  selected,
  head,
  sticky = false,
  onWindow,
  onOrder,
  resetKey,
}: {
  rows: Obj[];
  cols: (string | Col)[];
  defaultSort?: string;
  desc?: boolean;
  click?: (r: any, i: number) => void;
  expand?: (r: any, i: number) => Node;
  empty?: string;
  classname?: string;
  cap?: number;
  emptyAction?: Node;
  selected?: (r: any) => boolean;
  head?: Node;
  sticky?: boolean;
  onWindow?: (list: Obj[]) => void;
  onOrder?: (next: [string, boolean]) => void;
  resetKey?: string;
}) {
  const tx = useText();
  const [order, sort] = useState<[string, boolean]>([defaultSort, desc]),
    [limit, inc] = useState(cap);
  const discovery = /\b(new-pages|striking|canni)\b/.test(classname);
  const columns = cols.map((c) => (typeof c === 'string' ? ({ key: c } as Col) : c));
  const data = useMemo(() => {
    if (!order[0]) return rows;
    return [...rows].sort((a, b) => {
      const x = a[order[0]],
        y = b[order[0]];
      if (x === y && order[0] === 'changeCount' && order[1] && (a.changes == null) !== (b.changes == null))
        return a.changes == null ? 1 : -1;
      if (x === y && classname.includes('canni'))
        return order[0] === 'potential'
          ? b.total_impressions - a.total_impressions
          : (b.total_impressions ?? -1) - (a.total_impressions ?? -1);
      if (x == null) return y == null ? 0 : 1;
      if (y == null) return -1;
      return (
        (order[1] ? -1 : 1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'zh-CN', { numeric: true }))
      );
    });
  }, [rows, order, classname]);
  const viewport = useRef<HTMLDivElement>(null);
  // Only measure visible rows on explicit sorts. Never measure during polling or scrolling.
  const positions = useRef<Map<Obj, number> | null>(null);
  function measureRows() {
    const box = viewport.current;
    if (!box || count > 250 || virtual || discovery || expand || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
    const bounds = box.getBoundingClientRect();
    const rows = box.querySelectorAll<HTMLElement>(':scope > table > tbody > tr[data-motion-row]');
    const hover = box.querySelector<HTMLElement>(':scope > table > tbody');
    if (hover) delete hover.dataset.move;
    positions.current = new Map();
    for (const row of rows) {
      const { top, bottom } = row.getBoundingClientRect();
      if (bottom >= Math.max(0,bounds.top) && top < Math.min(innerHeight,bounds.bottom))
        positions.current.set(data[Number(row.dataset.motionRow)],top);
    }
  }
  React.useLayoutEffect(() => {
    const before = positions.current;
    positions.current = null;
    if (!before?.size) return;
    viewport.current?.querySelectorAll<HTMLElement>(':scope > table > tbody > tr[data-motion-row]').forEach(row => {
      const y = before.get(data[Number(row.dataset.motionRow)]);
      if (y === undefined) return;
      const delta = y - row.getBoundingClientRect().top;
      if (delta && Math.abs(delta) < innerHeight)
        row.animate?.([{transform:'translateY('+delta+'px)'},{transform:'none'}],{duration:200,easing:'ease-out'});
    });
  }, [order, data]);
  const [offset, setOffset] = useState(0);
  const count = Math.min(limit, data.length);
  const virtual = classname.includes('striking') && count > 450;
  const heights = useRef<{ width: number; items: number[] }>({ width: 0, items: [] });
  const [layoutVersion, measureAgain] = useState(0);
  const edges = useMemo(() => {
    if (!virtual) return [0];
    const compact = typeof window !== 'undefined' && window.matchMedia('(max-width:767px)').matches;
    const offsets = [0],
      heightsByIndex = heights.current.items;
    for (let i = 0; i < count; i++) offsets.push(offsets[i] + (heightsByIndex[i] ?? (compact ? 80 : 57)));
    return offsets;
  }, [virtual, count, layoutVersion, resetKey]);
  const offsetSafe = virtual ? Math.max(0, Math.min(offset, Math.max(0, count - cap * 2))) : 0;
  const end = virtual ? Math.min(count, offsetSafe + cap * 2) : count;
  const notify = useRef(onWindow);
  notify.current = onWindow;
  const hasWindow = !!onWindow;
  const autoPage =
    discovery ||
    classname
      .split(' ')
      .some(
        (x) =>
          x === 'rank' ||
          x === 'inspection-results' ||
          x === 'yandex-events' ||
          x === 'gsc-dimension' ||
          x === 'gsc-movement' ||
          x === 'bing-dimension' ||
          x === 'bing-movement',
      );
  useEffect(() => {
    const container = viewport.current;
    if (!container || (!autoPage && !notify.current && !classname.startsWith('insight'))) return;
    const outer = discovery ? container.closest('main') : null;
    const pageScroll = () => !!outer && window.matchMedia('(max-width:767px)').matches;
    let h: ReturnType<typeof setTimeout> | null = null;
    function rememberRows() {
      if (!container || !classname.includes('striking')) return;
      const current = heights.current;
      let changed = false;
      if (current.width !== container.clientWidth) {
        current.items = [];
        current.width = container.clientWidth;
        changed = true;
      }
      for (const row of container.querySelectorAll<HTMLElement>('tr[data-insight-row]')) {
        const label = row.previousElementSibling;
        const size =
          row.getBoundingClientRect().height +
          (label?.classList.contains('insight-label') ? label.getBoundingClientRect().height : 0);
        const i = Number(row.dataset.insightRow);
        if (size > 15 && current.items[i] !== size) {
          current.items[i] = size;
          changed = true;
        }
      }
      if (changed && virtual) measureAgain((v) => v + 1);
    }
    function measure() {
      if (!container || !notify.current) return;
      const first = pageScroll()
        ? outer!.getBoundingClientRect().top
        : container.getBoundingClientRect().top + 36;
      const rows = container.querySelectorAll<HTMLElement>('[data-insight-row]');
      let idx = 0;
      for (const el of rows) {
        if (el.getBoundingClientRect().bottom > first) {
          idx = Number(el.dataset.insightRow);
          break;
        }
      }
      const size = discovery ? 50 : 26;
      const start = Math.floor(Math.max(0, idx) / size) * size;
      notify.current(data.slice(start, start + (discovery ? size : 52)));
    }
    function refresh() {
      if (!container) return;
      const page = pageScroll(),
        bounds = container.getBoundingClientRect(),
        frame = outer?.getBoundingClientRect();
      const top = page && frame ? frame.top - bounds.top : container.scrollTop;
      if (virtual) {
        const cursor = Math.max(0, top - 40);
        let lo = 0,
          hi = count;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (edges[mid] <= cursor) lo = mid;
          else hi = mid - 1;
        }
        setOffset(Math.max(0, Math.floor(lo / 25) * 25 - 25));
      }
      const remaining =
        page && frame
          ? bounds.bottom - frame.bottom
          : container.scrollHeight - container.clientHeight - container.scrollTop;
      if (
        (page || !autoPage || container.scrollHeight > container.clientHeight) &&
        remaining < 240 &&
        count < data.length
      ) {
        inc((l) => Math.min(Math.max(l, count + cap), data.length));
      }
      if (h) clearTimeout(h);
      h = setTimeout(measure, 135);
    }
    function resized() {
      rememberRows();
      refresh();
    }
    resized();
    const tail = autoPage && end < data.length ? container.querySelector('.more') : null;
    const observer =
      tail && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (items) => {
              if (items.some((item) => item.isIntersecting))
                inc((l) => Math.min(data.length, Math.max(l, end + cap)));
            },
            { rootMargin: '180px 0px' },
          )
        : null;
    if (tail) observer?.observe(tail);
    container.addEventListener('scroll', refresh, { passive: true });
    outer?.addEventListener('scroll', refresh, { passive: true });
    window.addEventListener('resize', resized);
    return () => {
      observer?.disconnect();
      if (h) clearTimeout(h);
      container.removeEventListener('scroll', refresh);
      outer?.removeEventListener('scroll', refresh);
      window.removeEventListener('resize', resized);
    };
  }, [data, classname, virtual, edges, offsetSafe, end, cap, autoPage, discovery, count, hasWindow]);
  useEffect(() => {
    if (viewport.current && (onWindow || autoPage)) {
      viewport.current.scrollTop = 0;
      if (discovery && window.matchMedia('(max-width:767px)').matches) {
        const outer = viewport.current.closest('main');
        if (outer) outer.scrollTop = 0;
      }
      heights.current = { width: 0, items: [] };
      setOffset(0);
      if (autoPage) inc(cap);
    }
  }, [order, autoPage, cap, resetKey, discovery]);
  const heading = (c: Col) => {
    const text = tx(c.label ?? labels[c.key] ?? c.key);
    const short: Record<string, string> = {
      Impressions: 'Impr.',
      Position: 'Pos.',
      'Position trend': 'Trend',
      'Position change': 'Change',
      'Impression trend': 'Trend',
      'Potential loss': 'Potential',
      Clicks: 'Clicks',
      Change: 'Δ',
      'First seen': 'First seen',
    };
    const size = typeof c.w === 'number' ? c.w : 0;
    if (
      typeof text === 'string' &&
      Object.hasOwn(short, text) &&
      ((size > 0 && size < text.length * 7 + 28) || classname.includes('minitable'))
    ) {
      return (
        <span title={text} aria-label={text}>
          {short[text]}
        </span>
      );
    }
    return text;
  };
  const pos = (c: Col, i: number) =>
    c.align ||
    (!i ||
    /^(page|query|site_url|title|keyword|old_url|new_url|source|destination|best_page|url|description|phrase)$/.test(
      c.key,
    )
      ? 'left'
      : 'right');
  return (
    <div
      ref={viewport}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
        const row = e.target.closest('tr');
        const parent = row?.parentElement;
        if (!row || parent?.tagName !== 'TBODY' || row.closest('.tablebox') !== e.currentTarget) return;
        const top = row.getBoundingClientRect().top - parent.getBoundingClientRect().top;
        const prev = parent.style.getPropertyValue('--hover-y');
        const height = row.offsetHeight + 'px';
        if (
          prev === top + 'px' &&
          height === parent.style.getPropertyValue('--hover-h') &&
          parent.dataset.move
        )
          return;
        if (!parent.dataset.move) parent.style.setProperty('--hover-duration', '0ms');
        else parent.style.setProperty('--hover-duration', '110ms');
        parent.style.setProperty('--hover-y', top + 'px');
        parent.style.setProperty('--hover-h', height);
        parent.dataset.move = '1';
      }}
      onPointerLeave={(e) => {
        const tbody = e.currentTarget.querySelector('tbody');
        if (tbody) delete tbody.dataset.move;
      }}
      className={'tablebox ' + classname + (sticky ? ' scroll-table' : '') + (virtual ? ' virtual' : '')}
    >
      <table>
        <thead>
          {head || (
            <tr>
              {columns.map((c, i) => (
                <th
                  key={i}
                  style={{
                    textAlign: pos(c, i),
                    width:
                      discovery && !classname.includes('canni')
                        ? i === columns.length - 1
                          ? classname.includes('new-pages')
                            ? 96
                            : 80
                          : undefined
                        : c.w,
                  }}
                  title={c.tip}
                  aria-sort={
                    c.key && order[0] === c.key ? (order[1] ? 'descending' : 'ascending') : undefined
                  }
                >
                  {c.sort === false || !c.key ? (
                    heading(c)
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const next: [string, boolean] = [c.key, order[0] === c.key ? !order[1] : true];
                        measureRows();
                        sort(next);
                        onOrder?.(next);
                      }}
                    >
                      {heading(c)}
                      {order[0] === c.key &&
                        (discovery ? order[1] ? ' ↓' : ' ↑' : order[1] ? <ArrowDown /> : <ArrowUp />)}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {virtual && offsetSafe > 0 && (
            <tr className="spacer" aria-hidden="true">
              <td colSpan={columns.length} style={{ height: edges[offsetSafe] }} />
            </tr>
          )}
          {data.slice(offsetSafe, end).map((r, j) => {
            const i = offsetSafe + j;
            return (
              <React.Fragment key={i}>
                {discovery && (
                  <tr className="insight-label" onClick={click ? () => click(r, i) : undefined}>
                    <td colSpan={classname.includes('canni') ? 5 : classname.includes('striking') ? 4 : 3}>
                      {classname.includes('canni') ? (
                        <div className="query-and-loss">
                          {columns[0].render?.(r, i)}
                          {columns[6].render?.(r, i)}
                        </div>
                      ) : (
                        columns[0].render?.(r, i)
                      )}
                    </td>
                  </tr>
                )}
                <tr
                  data-motion-row={i}
                  data-insight-row={onWindow || classname.includes('striking') ? i : undefined}
                  className={(click ? 'action ' : '') + (selected?.(r) ? 'selected' : '')}
                  tabIndex={click ? 0 : undefined}
                  onKeyDown={(e) => {
                    if (click && e.target === e.currentTarget && e.key === 'Enter') click(r, i);
                  }}
                  onClick={click ? () => click(r, i) : undefined}
                >
                  {columns.map((c, j) => (
                    <td key={j} style={{ textAlign: pos(c, j) }}>
                      {c.render ? (
                        c.render(r, i)
                      ) : (
                        <div
                          className={'clip ' + (pos(c, j) === 'left' ? 'sensitive' : 'figures')}
                          title={String(r[c.key] ?? '')}
                        >
                          {valueText(c.key, r[c.key])}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
                {expand && expand(r, i)}
              </React.Fragment>
            );
          })}
          {virtual && end < count && (
            <tr className="spacer" aria-hidden="true">
              <td colSpan={columns.length} style={{ height: edges[count] - edges[end] }} />
            </tr>
          )}
          {!data.length && (
            <tr>
              <td colSpan={cols.length}>
                <div className="busy">
                  {tx(empty)}
                  {emptyAction}
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {!virtual && !discovery && data.length > limit && (
        <div className="more">
          <Btn sm onClick={() => inc((l) => Math.min(l + cap, data.length))}>
            {tx('显示更多（')}
            {num(limit)} / {num(data.length)}
            {tx('）')}
          </Btn>
        </div>
      )}
    </div>
  );
}
export function Expand({ title, children, width = 1060 }: { title: string; children: Node; width?: number }) {
  const tx = useText();
  const [show, set] = useState(false);
  return (
    <>
      <IconBtn title={tx('展开完整表格')} className="bordered" onClick={() => set(true)}>
        <Maximize2 />
      </IconBtn>
      {show && (
        <Modal title={tx(title)} width={width} close={() => set(false)}>
          {children}
        </Modal>
      )}
    </>
  );
}
