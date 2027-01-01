import {confidence,diagnosis} from './visit-analysis';
import { useRef, useEffect } from 'react';
import {
  ArrowRight,
  ChevronRight,
  ExternalLink,
  FileText,
  Home,
  Layers,
  Package,
  Search,
  ShoppingCart,
  X,
  Mail,
} from 'lucide-react';
import { DeviceIcon, SourceIcon } from './visitor-icons';
import type { Obj } from './data';

const clock = (at: number) => new Date(at + 28800000).toISOString().slice(11, 19);
const elapsed = (s: number) => Math.floor(s / 60) + '分' + (s % 60) + '秒';
function describe(path: string) {
  const clean = path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i, '').replace(/\/$/, '');
  const slug = clean.split('/').pop()?.replace(/[-_]+/g, ' ') || '';
  if (!clean) return { Icon: Home, type: '首页', label: '首页' };
  if (clean.startsWith('/products/') || clean.includes('/products/'))
    return { Icon: Package, type: '产品', label: slug };
  if (clean.startsWith('/collections/')) return { Icon: Layers, type: '系列', label: slug };
  if (clean.startsWith('/blogs/')) return { Icon: FileText, type: '博客', label: slug };
  if (/^\/pages\/contact(?:-us)?$/.test(clean)) return { Icon: Mail, type: '联系', label: '联系我们' };
  if (clean === '/cart') return { Icon: ShoppingCart, type: '购物车', label: '购物车' };
  if (clean === '/search') return { Icon: Search, type: '搜索', label: '站内搜索' };
  return { Icon: FileText, type: '页面', label: slug };
}
export function evidence(r: Obj) {
  return [diagnosis(r),'可信度 '+confidence(r),r.restored&&'跳转前保留',...(r.marks||[]),r.via, r.utm && 'utm_source='+r.utm, r.medium && 'utm_medium='+r.medium, r.click && r.click+' 广告标识', r.host].filter(Boolean).join(' · ');
}
export function JourneyButton({ visit: r, show }: { visit: Obj; show: () => void }) {
  const paths: string[] = r.pages.map((p: Obj) => p.path);
  const name=(path:string)=>{
    const lang=path.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i)?.[1];
    return (lang?lang.toUpperCase()+' · ':'')+describe(path).label
  };
  const first = describe(paths[0]);
  return (
    <button
      type="button"
      className="visit-route"
      aria-haspopup="dialog"
      title={paths.join(' → ')}
      onClick={(e) => {
        e.stopPropagation();
        show();
      }}
    >
      <first.Icon size={15} aria-hidden="true" />
      <span className="vi-journey">
        <span>{name(paths[0])}</span>
        {paths.length>1&&<span className="fine"><ArrowRight size={12} /> {paths.length>2?'+'+(paths.length-2)+' · ':''}{paths.every(p=>p===paths[0])?'同页重复 ×'+paths.length:name(paths[paths.length-1])}</span>}
      </span>
      <ChevronRight size={14} aria-hidden="true" />
    </button>
  );
}
function pageUrl(site: string, path: string) {
  try {
    const origin = new URL(site.startsWith('sc-domain:') ? 'https://' + site.slice(10) : site);
    if (origin.protocol !== 'https:' || !/^\/(?!\/)/.test(path) || /[\\?#]/.test(path)) return;
    const url = new URL(path, origin.origin);
    if (url.origin === origin.origin) return url.href;
  } catch {}
}
export function Journey({
  visit: r,
  replay,
  behavior,
  site,
  close,
  online,
}: {
  visit: Obj;
  replay?: import("react").ReactNode;
  behavior?: (sid:string,pid:string,close:()=>void)=>import("react").ReactNode;
  site: string;
  close: () => void;
  online: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={replay ? "visit-journey v3-playing" : "visit-journey"}
      aria-labelledby="journey-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current && e.clientX < ref.current.getBoundingClientRect().left) close();
      }}
    >
      <header>
        <strong id="journey-title">访客详情</strong>
        <button className="bare" type="button" aria-label="关闭访客详情" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <section>
        <h3>{[r.countryLabel, r.city].filter(Boolean).join(' · ')}</h3>
        <div className="fine">{r.ip || '—'}</div>
        {r.geoSources && <div className="fine">IP · {r.geoSources.ip || '未知'}　国家 · {r.geoSources.country || '未知'}　城市 · {r.geoSources.city || '未知'}</div>}
        <div className="journey-line">
          <DeviceIcon device={r.device} />
          {r.device} · {r.repeat == null ? '访次未知' : r.repeat ? '回访' : '新访'}
          {online ? ' · 近 2 分钟活跃' : ''}
        </div>
        <div className="journey-line">
          <SourceIcon source={r.source} />
          {r.source}
        </div>
        <div className="fine">
          {evidence(r)}
          {r.source === '直接访问' ? '（也可能是来源未传递）' : ''}
        </div>
        <div className="journey-line">
          {r.pages.length} 页 · 累计可见 {elapsed(r.seconds)}
        </div>
      </section>
      {replay}
      <section>
        {r.warning && <p className="fine">疑似机器人 · {r.warning}</p>}
        <strong>访问时间线</strong>
        <ol>
          {r.pages.map((p: Obj, i: number) => {
            const { Icon, type, label } = describe(p.path),
              href = pageUrl(site, p.path);
            return (
              <li key={p.id}>
                <div className="journey-line">
                  <Icon size={16} />
                  {type}
                  <time>{clock(p.at)}</time>
                </div>
                {type !== label && <div className="journey-label">{label}</div>}
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {p.path} <ExternalLink size={12} />
                  </a>
                ) : (
                  p.path
                )}
                <div className="fine">
                  可见 {elapsed(p.seconds)}
                  {i === 0 ? ' · 首个记录页' : ''}
                </div>
                {behavior?.(r.sid,p.id,close)}
                {p.events.length > 0 && (
                  <div className="journey-event">本页事件 · {p.events.join(' · ')}</div>
                )}
              </li>
            );
          })}
        </ol>
        <div className="fine">
          按页面进入时间排序（北京时间）。事件按页面归属展示，联系事件不代表有效询盘。
        </div>
      </section>
    </dialog>
  );
}
