'use client';
import { Warehouse } from './warehouse';
import { useText } from './i18n';
import React, { useEffect, useState } from 'react';
import {
  Database,
  Link2,
  Mail,
  Plus,
  ClipboardList,
  Printer,
  KeyRound,
  Globe,
  Puzzle,
  Plug,
  Cpu,
  Trash2,
  FileText,
  StickyNote,
  Filter,
  TrendingUp,
} from 'lucide-react';
import {
  useWork,
  blankView,
  useRead,
  usePref,
  domain,
  day,
  dateZH,
  pct,
  num,
  compact,
  errorText,
  href,
  download,
  queryless,
  type Obj,
} from './data';
import {
  Busy,
  Wait,
  Btn,
  Notice,
  IconBtn,
  Empty,
  Copy,
  Export,
  Ext,
  Input,
  Modal,
  Problem,
  Seg,
  Select,
  Table,
  TotalStrip,
  labels,
} from './ui';
import { Chart } from './chart';
type Close = { close: () => void };
const isURL = (v: any) => typeof v === 'string' && /^https?:\/\/[^/\s]+/i.test(v);
export { Detail } from './detail-pane';
export function RowInfo({ value, close }: Close & { value: Obj }) {
  const tx = useText();
  const w = useWork();
  return (
    <Modal
      title={tx('详细信息')}
      width={700}
      close={close}
      footer={
        <>
          <Copy value={JSON.stringify(value, null, 2)} label={tx('复制数据')} />
          <Export name="详细信息" rows={[value]} small />
          <Btn sm onClick={close}>
            {tx('关闭')}
          </Btn>
        </>
      }
    >
      <div className="line-items">
        {Object.entries(value).map(([k, v]) => (
          <div key={k}>
            <small>{tx(labels[k] || k)}</small>
            <div className="break sensitive">
              {v == null || v === '' ? (
                '—'
              ) : isURL(v) ? (
                <Ext href={v} className="blue">
                  {v}
                </Ext>
              ) : typeof v === 'object' ? (
                <pre className="api-data">{JSON.stringify(v, null, 2)}</pre>
              ) : typeof v === 'boolean' ? (
                v ? (
                  tx('是')
                ) : (
                  tx('否')
                )
              ) : (
                String(v)
              )}
            </div>
          </div>
        ))}
      </div>
      {w.site && (
        <div className="toolsbar">
          {isURL(value.page || value.url) && (
            <Btn onClick={() => w.detail('page', value.page || value.url)}>{tx('页面详情')}</Btn>
          )}
          {!!(value.query || value.keyword) && (
            <Btn onClick={() => w.detail('query', value.query || value.keyword)}>{tx('查询词详情')}</Btn>
          )}
        </div>
      )}
    </Modal>
  );
}
export { ShareDialog } from './share';
import { ManageLinks } from './share';
export function OpenShare() {
  return <Busy />;
}
const settingSections: [string, [string, string, typeof Mail][]][] = [
  [
    '连接与集成',
    [
      ['connect', '数据连接', Plug],
      ['data', '数据中心', Database],
      ['mcp', 'MCP 服务', Cpu],
      ['api', 'API', KeyRound],
      ['chrome', '浏览器插件', Puzzle],
    ],
  ],
  ['提醒', [['alerts', '邮件提醒', Mail]]],
  ['分享', [['links', '已分享的链接', Link2]]],
];
export function Settings() {
  const tx = useText();
  const w = useWork(),
    [mode, set] = useState(() => {
      const s = new URLSearchParams(location.search).get('section') || w.profile.panel || 'connect';
      return settingSections.some((g) => g[1].some((r) => r[0] === s)) ? s : 'connect';
    });
  const site = w.site || w.profile.pins?.[0] || w.sites[0];
  const nav = React.useRef<HTMLElement>(null);
  useEffect(() => {
    const list = nav.current;
    if (!list) return;
    const align = () => {
      const button = list.querySelector<HTMLElement>('button.on');
      if (!button || !button.offsetWidth || list.scrollWidth <= list.clientWidth) return;
      const visible = button.getBoundingClientRect(),
        box = list.getBoundingClientRect();
      if (visible.left < box.left || visible.right > box.right)
        list.scrollLeft += visible.left - box.left - (box.width - visible.width) / 2;
    };
    align();
  }, [mode, w.profile.lang]);
  const select = (section: string) => {
    set(section);
    const url = new URL(location.href);
    url.searchParams.set('section', section);
    history.replaceState({}, '', url.pathname + url.search);
  };
  return (
    <div className="settings-view">
      <nav ref={nav} aria-label={tx('设置')}>
        {settingSections.map(([group, subs]) => (
          <section key={group}>
            <div className="nav-cat">{tx(group)}</div>
            {subs.map(([id, label, Icon]) => (
              <button
                key={id}
                data-setting={id}
                aria-current={id === mode ? 'page' : undefined}
                className={'navlink ' + (mode === id ? 'on' : '')}
                onClick={() => select(id)}
              >
                <Icon />
                {tx(label)}
              </button>
            ))}
          </section>
        ))}
      </nav>
      <div className="panel p24 setting-stage">
        {mode === 'connect' && <Connections key={site} site={site} />}
        {mode === 'data' && <Warehouse key={site} initial={site} />}
        {mode === 'mcp' && <MCPSettings />}
        {mode === 'api' && <APISettings />}
        {mode === 'chrome' && <Extension />}
        {mode === 'alerts' && <MailSettings site={site} key={site} />}

        {mode === 'links' && <ManageLinks />}
      </div>
    </div>
  );
}
import { MCPSettings, APISettings, Extension } from './settings-tools';
import { MailSettings } from './mail';
import { Connections } from './connections';
import historyLog from './releases.json';
function EventItem({ entry, initial = false, version }: { entry: string[]; initial?: boolean; version?: string }) {
  const [open, show] = useState(initial);
  const tx = useText();
  const [kind, title, detail] = entry;
  return (
    <li className="log-item">
      <span className={'pill ' + (kind === '新功能' ? 'log-new' : kind === '修复' ? 'log-fixed' : '')}>
        {tx(kind)}
      </span>
      <div>
        <p>{version && <small className="muted">{version} · </small>}{tx(title)}</p>
        {detail &&
          (open ? (
            <p className="muted log-more">{tx(detail)}</p>
          ) : (
            <button className="fine" onClick={() => show(true)}>
              {tx('展开说明')}
            </button>
          ))}
      </div>
    </li>
  );
}
type Change = { entry: string[]; version?: string };
type Day = { date: string; versions: string[]; changes: Change[] };

const days = new Map<string, Day>();
for (const [label, entries] of historyLog as [string, string[][]][]) {
  const match = label.match(/^(?:(.+) · )?(v\d+\.\d+\.\d+)$/);
  const date = match ? match[1] || '早期版本' : label;
  const version = match?.[2];
  const day: Day = days.get(date) ?? { date, versions: [], changes: [] };
  if (version) day.versions.push(version);
  for (const [kind, ...text] of entries) {
    day.changes.push({ entry: [kind === '新增' ? '新功能' : kind, ...text], version });
  }
  days.set(date, day);
}

const highlights: Record<string, string> = {
  '2026年12月31日': '新增实时访客、访问路径和进站来源分析，改进 IP 定位与显示，扩展 GA4、Bing 和 Yandex 报表。',
  '2026年12月30日': '加快工作台和排名追踪的加载速度，优化报表缓存。',
};

function EventDay({ day }: { day: Day }) {
  const { date, versions, changes } = day;
  const [open, show] = useState(false);
  const tx = useText();
  const grouped = versions.length > 1;
  const visible = grouped ? [] : changes.filter(({ entry }) => entry[0] === '新功能');
  const hidden = grouped ? changes : changes.filter(({ entry }) => entry[0] !== '新功能');
  const counts = new Map<string, number>();
  for (const { entry: [kind] } of hidden) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const summary = Array.from(counts, ([kind, n]) => n + ' ' + tx('项') + tx(kind)).join('、');
  return (
    <section>
      <h2>
        {tx(date)}
        {versions.length > 0 && ' · ' + versions[0]}
        {grouped && ' · ' + versions.length + ' ' + tx('个版本')}
      </h2>
      {grouped && highlights[date] && <p>{tx(highlights[date])}</p>}
      <ul>
        {[...visible, ...(open ? hidden : [])].map(({ entry, version }, i) => (
          <EventItem key={i} entry={entry} version={grouped ? version : undefined} />
        ))}
      </ul>
      {!!hidden.length && (
        <div className="fine">
          {!open && visible.length > 0 && tx('另有 ')}
          {!open && summary}{' '}
          <button aria-expanded={open} onClick={() => show(!open)}>
            {tx(open ? '收起' : '展开')}
          </button>
        </div>
      )}
    </section>
  );
}
export function Changelog() {
  const tx = useText();
  return (
    <div className="changelog stack loose">
      <h1>{tx('更新日志')}</h1>
      {Array.from(days.values()).map((day) => (
        <EventDay day={day} key={day.date} />
      ))}
    </div>
  );
}
