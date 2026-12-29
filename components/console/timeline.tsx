'use client';
import React from 'react';
import { Calendar, Pencil, X, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useWork, type Obj, day, compact, countDays, num, pct, fixed, change, dateZH } from './data';
import { useText } from './i18n';
import { Btn, IconBtn } from './ui';
import { compareWindow } from '@/lib/seo/compare';
export function NoteIcon({ svg = false }: { svg?: boolean }) {
  const paths = (
    <g>
      <path d="M1 1H3.4V11H1Z" fill="#8b5cf6" />
      <path d="M8.6 1H11V11H8.6Z" fill="#f59e0b" />
      <path d="M1 1H3.6L11 11H8.4Z" fill="#ea4335" />
    </g>
  );
  return svg ? (
    <g transform="translate(-5,-5) scale(.8333)">{paths}</g>
  ) : (
    <svg width={14} height={14} viewBox="0 0 12 12" aria-hidden>
      {paths}
    </svg>
  );
}
export function shortRange(start: string, end: string, tx: (s: string) => string) {
  return tx(dateZH(start)) + ' – ' + tx(dateZH(end, start?.slice(0, 4) !== end?.slice(0, 4)));
}
function Stats({ n }: { n: Obj }) {
  const tx = useText();
  const b = n.before_after?.before,
    a = n.before_after?.after;
  if (!b || !a) return null;
  const dt = (s: string, e: string) => [s, e].map((x) => +x.slice(5, 7) + '/' + +x.slice(8)).join('–');
  return (
    <div className="timeline-box timeline-stats">
      <div className="between">
        <b>
          {tx('前后')} {countDays(b.start, b.end)} {tx('天')}
        </b>
        <span className="muted">
          {dt(b.start, b.end)} → {dt(a.start, a.end)}
        </span>
      </div>
      <div className="timeline-figures">
        {[
          ['clicks', '点击'],
          ['impressions', '展示'],
          ['ctr', 'CTR'],
          ['position', '排名'],
        ].map(([k, l]) => {
          const rank = k === 'position',
            delta = a[k] == null || b[k] == null ? null : rank ? b[k] - a[k] : change(a[k], b[k]);
          const v = delta == null ? 0 : +delta?.toFixed(rank ? 1 : 0);
          const fmt = (m: Obj) => (rank ? fixed(m[k]) : k === 'ctr' ? pct(m[k]) : compact(m[k]));
          return (
            <div key={k}>
              <span className="muted">{tx(l)}</span>
              <div className="between">
                <b>{fmt(a)}</b>
                <b className={v > 0 ? 'good' : v < 0 ? 'bad' : 'muted'}>
                  {v ? (v > 0 ? '▲' : '▼') + Math.abs(v) + (rank ? '' : '%') : '—'}
                </b>
              </div>
              <span className="muted">vs {fmt(b)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
export type Anchor = { kind: 'day' | 'note' | 'google'; date: string; update?: Obj; pinned: boolean };
export type Comparison = (base: string, end: string, kind: string, title: string, urls?: string[]) => void;
export function TimelineCard({
  anchor,
  notes,
  x,
  width,
  compare,
  close,
  pin,
  stay,
  leave,
  logo,
}: {
  anchor: Anchor;
  notes: Obj[];
  x: number;
  width: number;
  compare: Comparison;
  close: () => void;
  pin: () => void;
  stay: () => void;
  leave: () => void;
  logo: React.ReactNode;
}) {
  const tx = useText(),
    w = useWork();
  const google = anchor.kind === 'google',
    isNote = anchor.kind === 'note',
    date = anchor.date;
  const last = google ? anchor.update?.end || '' : date;
  const { prevStart, prevEnd, start, end, pending } = compareWindow(date, last, w.user.asOf || day(-2));
  const dialogWidth = Math.min(width - 16, isNote ? 300 : 280),
    left = Math.max(8, Math.min(x - dialogWidth / 2, width - dialogWidth - 8));
  const message =
    pending === null
      ? tx('更新仍在进行中，结束后才能对比。')
      : pending
        ? tx(isNote ? '笔记日期后还差' : google ? '更新后还差' : '基准日后还差') +
          ' ' +
          pending +
          ' ' +
          tx('天满 14 天完整数据。')
        : '';
  const title = google ? anchor.update?.name : isNote ? notes[0]?.title || tx('笔记') : tx(dateZH(date));
  const action = (n?: Obj) => (
    <Btn
      primary
      sm
      disabled={!!message}
      onClick={() => {
        close();
        compare(date, last, anchor.kind, n?.title || title, n?.scope === 'specific' ? n.page_urls || [] : []);
      }}
    >
      {tx(google ? '对比更新前后 14 天' : '对比前后 14 天')}
    </Btn>
  );
  const line = (label: string, value: string) => (
    <div className="between">
      <span className="muted">{tx(label)}</span>
      <b>{value}</b>
    </div>
  );
  const footer = (n?: Obj) => (
    <>
      {message && <div className="timeline-box muted">{message}</div>}
      {action(n)}
    </>
  );
  const tags = (n: Obj) => (
    <div className="between">
      <span className="muted">{tx(dateZH(n.date))}</span>
      {n.scope === 'specific' && (
        <span className="time-scope">{tx('指定') + ' ' + num(n.page_urls?.length) + ' ' + tx('个页面')}</span>
      )}
    </div>
  );
  const header = (text: string, dismiss = true) => (
    <header>
      {isNote ? <NoteIcon /> : google ? logo : <Calendar size={14} />}
      <b className={isNote ? 'sensitive' : ''}>{text}</b>
      {dismiss && (
        <IconBtn title={tx('关闭')} onClick={close}>
          <X size={14} />
        </IconBtn>
      )}
    </header>
  );
  const noteList = (
    <Btn
      sm
      onClick={() => {
        close();
        w.nav({ tab: 'notes' });
      }}
    >
      {tx('全部笔记')}
    </Btn>
  );
  return (
    <section
      className={'timeline-card timeline-' + anchor.kind}
      role="dialog"
      aria-label={title}
      style={{ width: dialogWidth, left }}
      onMouseEnter={stay}
      onMouseLeave={leave}
      onPointerMove={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onFocus={pin}
    >
      <div className="timeline-scroll">
        {isNote ? (
          notes.map((n, i) => (
            <section className="timeline-slot" key={n.id || i}>
              {header(n.title, i === 0)}
              <div className="timeline-row">
                <div className="timeline-note-info">
                  {tags(n)}
                  {n.description && (
                    <p className="muted sensitive" title={n.description}>
                      {n.description}
                    </p>
                  )}
                </div>
                <Stats n={n} />
                {footer(n)}
                {!w.user.reader && (
                  <div className="row">
                    <Btn
                      sm
                      icon={<Pencil />}
                      onClick={() => {
                        close();
                        w.detail('noteManage', { note: n });
                      }}
                    >
                      {tx('编辑笔记')}
                    </Btn>
                    {i === notes.length - 1 && noteList}
                  </div>
                )}
              </div>
            </section>
          ))
        ) : (
          <section className="timeline-slot">
            {header(title)}
            <div className="timeline-row">
              {google && (
                <div className="timeline-note-info">
                  {line(
                    '推送时间',
                    last ? shortRange(date, last, tx) : tx(dateZH(date)) + ' – ' + tx('进行中'),
                  )}
                </div>
              )}
              <div className="timeline-box">
                {line(google ? '更新前' : '之前', shortRange(prevStart, prevEnd, tx))}
                {last && line(google ? '更新后' : '之后', shortRange(start, end, tx))}
                {!google && <p className="muted">{tx('跳过基准日当天')}</p>}
              </div>
              {footer()}
              {google ? (
                <>
                  <Btn
                    sm
                    onClick={() => {
                      close();
                      w.nav({ tab: 'google_updates' });
                    }}
                  >
                    {tx('全部更新影响')}
                  </Btn>
                  <a
                    href={
                      'https://status.search.google.com/' +
                      (anchor.update?.incident
                        ? 'incidents/' + encodeURIComponent(anchor.update.incident)
                        : '')
                    }
                    rel="noreferrer"
                    target="_blank"
                    className="btn small"
                  >
                    {tx('查看官方说明')}
                    <ArrowUpRight />
                  </a>
                </>
              ) : (
                !w.user.reader && (
                  <Btn
                    sm
                    onClick={() => {
                      close();
                      w.detail('note', { date });
                    }}
                  >
                    {tx('在这一天记笔记')}
                  </Btn>
                )
              )}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
