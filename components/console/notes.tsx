'use client';
import { Restore } from './recover';
import { useText } from './i18n';
import { useState } from 'react';
import { Plus, ChevronRight, ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { noteExpressions, scopePages } from '@/lib/seo/compare';
import {
  useWork,
  useRead,
  useAsync,
  day,
  dateZH,
  compact,
  rawArgs,
  split,
  request,
  pct,
  fixed,
  byDay,
  countDays,
  mutate,
  errorText,
  loadData,
  type Obj,
} from './data';
import { Btn, Input, Modal, Seg, Problem, Wait, TotalStrip, Dot, Arrow } from './ui';
import { Signed, statusColor } from './changes';
import { DayField } from './field-picker';
import { ImpactChart } from './impact-chart';
import { noteStatus, visibleNotes, noteClicks, noteStats, combineNoteDays } from './note-model';
export { noteStatus } from './note-model';
export function Notes() {
  const tx = useText();
  const w = useWork(),
    [term, set] = useState(''),
    [opened, open] = useState<number | null>(null);
  const data = useRead('get_notes', { site_url: w.site, limit: 500 });
  const reminders = useRead('get_portfolio_notes', { only_due: true, limit: 200 });
  const changes = useRead('@changes', { action: 'list', site: w.site });
  const [restore, setRestore] = useState(false);
  const gone = changes.data?.notes || [];
  const due = new Set(
    (reminders.data?.notes || [])
      .filter((r: Obj) => r.site_url === w.site && r.remind_due !== false)
      .map((r: Obj) => r.id),
  );
  const all: Obj[] = data.data?.notes || [];
  const rows = visibleNotes(all, term, due as Set<number>);
  const current = opened ?? all.find((n) => !due.has(n.id))?.id ?? all[0]?.id;
  function choose(n: Obj) {
    open(current === n.id ? -1 : n.id);
    if (due.has(n.id))
      request('changes', { action: 'note.seen', id: n.id, site: w.site, confirmed: true })
        .then(() => w.refresh())
        .catch((e) => w.notify(e.message));
  }
  return (
    <div className="stack notes-report">
      <div className="toolsbar note-tools end">
        <Input
          value={term}
          onChange={set}
          placeholder={tx('搜索笔记标题、备注或网址…')}
          className="note-search"
        />
        {!!gone.length && (
          <Btn icon={<Trash2 />} onClick={() => setRestore(true)}>
            {tx('修改与回收站')} ({gone.length})
          </Btn>
        )}
        {restore && (
          <Restore
            mode="notes"
            items={gone}
            version={changes.data?.updated}
            close={() => setRestore(false)}
          />
        )}
        {!w.user.reader && (
          <Btn primary icon={<Plus />} onClick={() => w.detail('note', {})}>
            {tx('新建笔记')}
          </Btn>
        )}
      </div>
      <Wait state={data} table>
        <TotalStrip
          items={[
            ['全部笔记', all.length],
            ['可能受益', all.filter((n) => noteStatus(n) === '可能受益').length, 'good'],
            ['可能受损', all.filter((n) => noteStatus(n) === '可能受损').length, 'bad'],
            ['到期待复盘', due.size, due.size ? 'bad' : 'muted'],
          ]}
        />
        <section className="panel updates-panel">
          <div className="between fine p16">
            <span>
              {tx('变更笔记 · 共 ')}
              {rows.length}
              {tx(' 条')}
            </span>
            <span>{tx('点击任意行展开前后趋势与指标明细')}</span>
          </div>
          {!rows.length && <div className="busy">{term ? tx('没有匹配的笔记') : tx('暂无笔记')}</div>}
          {rows.map((n) => {
            const status = noteStatus(n);
            return (
              <div key={n.id} className="note-entry">
                <button
                  aria-expanded={current === n.id}
                  className="change-row note-row"
                  onClick={() => choose(n)}
                >
                  <span className="row wide note-title">
                    {current === n.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <span className="clip sensitive medium" title={n.title}>
                      {n.title}
                    </span>
                    {due.has(n.id) && <span className="pill bad">{tx('到期')}</span>}
                  </span>
                  <span className="fine">{tx(dateZH(n.date))}</span>
                  <b>{noteClicks(n.before_after?.after?.clicks)}</b>
                  <b className={statusColor(status) || 'muted'}>
                    <Signed v={n.before_after?.click_change_pct} />
                  </b>
                  <span className="impact-badge">
                    <span className={'pill ' + statusColor(status)}>
                      {n.before_after && <Dot color="currentColor" />}
                      {tx(status)}
                    </span>
                  </span>
                </button>
                {current === n.id && <NoteDetails note={n} />}
              </div>
            );
          })}
        </section>
      </Wait>
    </div>
  );
}
function NoteDetails({ note: n }: { note: Obj }) {
  const tx = useText();
  const w = useWork();
  const res = n.before_after?.before && n.before_after.after ? n.before_after : null;
  const urls: string[] = n.scope === 'specific' && Array.isArray(n.page_urls) ? n.page_urls : [];
  const filters = (expression: string) =>
    expression ? [{ dimension: 'page', operator: 'includingRegex', expression }] : [];
  const patterns = noteExpressions(urls);
  const series = useAsync(
    'notes:' + JSON.stringify([w.site, n.id, patterns, res?.before.start, res?.after.end]),
    async () => {
      const parts = await Promise.all(
        (patterns.length ? patterns : ['']).map((rx) =>
          loadData(
            'query_gsc',
            rawArgs(
              { ...w, type: 'web', filters: filters(rx), start: res.before.start, end: res.after.end },
              ['date'],
            ),
          ),
        ),
      );
      return byDay(combineNoteDays(parts), res.before.start, res.after.end);
    },
    !!res,
  );
  const view = () => {
    if (!res) return;

    try {
      const before = {
        site: w.site,
        tab: '',
        type: w.type,
        days: w.days,
        start: w.start,
        end: w.end,
        compare: w.compare,
        filters: w.filters,
        prevStart: w.prevStart,
        prevEnd: w.prevEnd,
        update: w.update,
      };
      w.nav({
        tab: '',
        type: 'web',
        start: res.after.start,
        end: res.after.end,
        days: countDays(res.after.start, res.after.end),
        compare: 'custom',
        prevStart: res.before.start,
        prevEnd: res.before.end,
        filters: scopePages([], urls),
        update: undefined,
        noteCompare: { id: n.id, before: w.noteCompare?.before || before },
      });
    } catch (e) {
      w.notify(errorText(e));
    }
  };
  const number = (metric: string, v: number | null) =>
    v == null ? '—' : metric === 'ctr' ? pct(v) : metric === 'position' ? fixed(v) : compact(v);
  return (
    <div className="update-details stack note-detail">
      <div className="note-meta row wrap">
        <span className={'pill ' + (urls.length ? 'orange' : 'blue')} title={urls.join('\n')}>
          {urls.length ? tx('指定页面') : tx('所有页面')}
        </span>
        {n.remind_on && (
          <small>
            {tx('提醒：')}
            {tx(dateZH(n.remind_on, false))}
          </small>
        )}
        {n.shared && <span className="pill">{tx('团队可见')}</span>}
        {res && (
          <small className="note-period">
            {tx(dateZH(res.before.start))} –{' '}
            {tx(dateZH(res.after.end, res.before.start.slice(0, 4) !== res.after.end.slice(0, 4)))}
          </small>
        )}
        <div className="row note-actions">
          {!w.user.reader && (
            <>
              <Btn sm icon={<Pencil />} onClick={() => w.detail('noteManage', { note: n })}>
                {tx('编辑')}
              </Btn>
              <Btn
                sm
                icon={<Trash2 />}
                className="bad"
                onClick={() => w.detail('noteManage', { note: n, remove: true })}
              >
                {tx('删除')}
              </Btn>
            </>
          )}
          {res && (
            <Btn sm primary onClick={view}>
              {tx('在仪表盘对比')}
            </Btn>
          )}
        </div>
      </div>
      {n.description && <p className="fine break sensitive">{n.description}</p>}
      {res ? (
        <>
          <div className="note-values">
            {noteStats(res).map(({ metric, pre, now, delta }, i) => (
              <div key={metric} className="panel">
                <small>{tx(['点击', '展示', 'CTR', '排名'][i])}</small>
                <div className="row">
                  <strong>{number(metric, now)}</strong>
                  <Arrow n={delta} percent empty={delta === 0 ? '0%' : '—'} />
                </div>
                <small>vs {number(metric, pre)}</small>
              </div>
            ))}
          </div>
          <Wait state={series}>
            <ImpactChart
              event={{ kind: 'note', start: n.date, rows: series.data || [], status: noteStatus(n) }}
            />
          </Wait>
        </>
      ) : (
        <div className="panel note-wait fine">
          {tx('该笔记日期前后尚无足够的完整对比数据，数据就绪后将自动生成前后趋势与判定。')}
        </div>
      )}
    </div>
  );
}
export function NotesAt({ date, notes, close }: { date: string; notes: Obj[]; close: () => void }) {
  const tx = useText();
  const w = useWork();
  return (
    <Modal
      title={tx(dateZH(date))}
      close={close}
      width={720}
      footer={
        <Btn primary icon={<Plus />} onClick={() => w.detail('note', { date })}>
          {tx('新建笔记')}
        </Btn>
      }
    >
      <div className="stack">
        {notes.map((n) => (
          <section className="panel" key={n.id}>
            <h3 className="p16 sensitive">{n.title}</h3>
            <NoteDetails note={n} />
          </section>
        ))}
      </div>
    </Modal>
  );
}
export function ManageNote({ note, remove, close }: { note: Obj; remove: boolean; close: () => void }) {
  const tx = useText(),
    w = useWork();
  const [busy, run] = useState(false),
    [err, fail] = useState('');
  const state = useRead('@changes', { action: 'list', site: w.site }, remove);
  async function erase() {
    run(true);
    try {
      await request('changes', {
        site: w.site,
        action: 'note.delete',
        id: note.id,
        date: note.date,
        title: note.title,
        updated: state.data?.updated,
        confirmed: true,
      });
      w.refresh();
      w.notify('已删除笔记');
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  if (!remove) return <CreateNote initial={note} edit close={close} />;
  return (
    <Modal
      title={tx('删除笔记')}
      width={422}
      close={close}
      footer={
        <>
          <Btn onClick={close}>{tx('取消')}</Btn>
          <Btn className="danger" disabled={busy || !state.data} onClick={erase}>
            {tx('确认删除')}
          </Btn>
        </>
      }
    >
      <div className="stack">
        <p className="break sensitive">{note.title}</p>
        <p className="fine">
          {tx('删除后，本站的笔记、提醒和图表将不再显示这条记录。不会删除上游记录，可从已删除笔记恢复。')}
        </p>
        {(err || state.error) && <Problem message={err || state.error} />}
      </div>
    </Modal>
  );
}
export function CreateNote({
  initial,
  close,
  edit = false,
}: {
  initial: Obj;
  close: () => void;
  edit?: boolean;
}) {
  const basis = useRead('@changes', { site: useWork().site, action: 'list' }, edit);
  const tx = useText();
  const w = useWork(),
    [date, setDate] = useState(initial.date || day(0)),
    [title, setTitle] = useState<string>(initial.title || ''),
    [desc, setDesc] = useState<string>(initial.description || ''),
    [scope, setScope] = useState(initial.scope || (initial.page ? 'specific' : 'all')),
    [urls, setUrls] = useState<string>(initial.page_urls?.join('\n') || initial.page || ''),
    [shared, share] = useState(String(!!initial.shared)),
    [remind, rem] = useState(edit ? (initial.remind_on ? 'custom' : '0') : '28'),
    [custom, pick] = useState<string>(initial.remind_on || day(1)),
    [busy, run] = useState(false),
    [err, fail] = useState('');
  const list = split(urls),
    reminder = remind === 'custom' ? custom : remind === '0' || !date ? '' : day(+remind, date);
  async function save() {
    if (busy) return;
    run(true);
    fail('');
    try {
      if (
        scope === 'specific' &&
        (!list.length || list.length > 100 || list.some((x) => !/^https?:\/\/\S+$/.test(x)))
      )
        throw new Error('指定页面需要 1 至 100 条完整网址，每行一条。');
      if (reminder && reminder < date) throw new Error('提醒日期不能早于笔记日期。');
      if (remind === 'custom' && !custom) throw new Error('请选择提醒日期。');
      const note = {
        site_url: w.site,
        title: title.trim(),
        note_date: date,
        ...(desc.trim() ? { description: desc.trim() } : {}),
        page_scope: scope,
        ...(scope === 'specific' ? { page_urls: list } : {}),
        ...(reminder ? { remind_on: reminder } : {}),
        shared: shared === 'true',
      };
      const result = edit
        ? await request('changes', {
            action: 'note.save',
            id: initial.id,
            note,
            site: w.site,
            updated: basis.data?.updated,
            confirmed: true,
          })
        : await mutate('create_note', note);
      if (result?.error) throw new Error('未能保存笔记。');
      w.refresh();
      w.notify(edit ? '笔记修改已保存到本站' : '笔记已保存至当前数据源');
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      title={tx(edit ? '编辑笔记' : '新建笔记')}
      close={busy ? () => {} : close}
      width={448}
      klass="seg-dialog note-editor"
      footer={
        <>
          {edit && (
            <Btn
              className="plain bad"
              disabled={busy}
              onClick={() => w.detail('noteManage', { note: initial, remove: true })}
            >
              {tx('删除')}
            </Btn>
          )}
          {edit && <small className="note-local">{tx('仅修改本站副本')}</small>}
          <Btn className="plain" onClick={close} disabled={busy}>
            {tx('取消')}
          </Btn>
          <Btn
            primary
            disabled={
              busy ||
              (edit && !basis.data) ||
              !date ||
              date < day(-479) ||
              date > day(0) ||
              !title.trim() ||
              (scope === 'specific' && !list.length)
            }
            onClick={save}
          >
            {busy ? tx('保存中…') : tx('保存')}
          </Btn>
        </>
      }
    >
      <div className="stack note-form">
        <DayField
          value={date}
          minimum={day(-479)}
          maximum={day(0)}
          onChange={(v) => {
            setDate(v);
            if (custom < v) pick(day(1, v));
          }}
        />
        <label className="field">
          {tx('标题')}
          <input
            className="textctl"
            value={title}
            maxLength={200}
            autoFocus
            placeholder={tx('这一天发生了什么？')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="field">
          {tx('描述')}
          <textarea
            rows={3}
            maxLength={2000}
            className="textctl"
            placeholder={tx('可选详情…')}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </label>
        <div className="field">
          {tx('适用于')}
          <div className="row gap16" role="radiogroup" aria-label={tx('适用于')}>
            {['all', 'specific'].map((v, i) => (
              <label key={v} className="row">
                <input
                  type="radio"
                  className="check"
                  checked={scope === v}
                  name="scope"
                  onChange={() => setScope(v)}
                />
                {i ? tx('指定页面') : tx('所有页面')}
              </label>
            ))}
          </div>
        </div>
        {scope === 'specific' && (
          <textarea
            className="textctl"
            aria-label={tx('页面网址')}
            placeholder={'https://example.com/page-1\nhttps://example.com/page-2'}
            rows={3}
            value={urls}
            onChange={(e) => setUrls(e.target.value)}
          />
        )}
        <div className="field">
          {tx('谁能看到')}
          <div>
            <Seg
              small
              options={[
                ['false', '只有我'],
                ['true', '这个网站的成员'],
              ]}
              value={shared}
              onChange={share}
            />
          </div>
        </div>
        {shared === 'true' && !edit && (
          <small className="note-visibility">{tx('获授权的站点成员可以查看这条笔记。')}</small>
        )}
        <div className="field">
          {tx('提醒我回看')}
          <div>
            <Seg
              small
              options={[
                ['0', '不提醒'],
                ['7', '7 天后'],
                ['14', '14 天后'],
                ['28', '28 天后'],
                ['custom', '选日期'],
              ]}
              value={remind}
              onChange={rem}
            />
          </div>
          {remind === 'custom' && <DayField minimum={date} value={custom} onChange={pick} />}
          {!!reminder && (
            <span className="fine">
              {tx('到 ')}
              {tx(dateZH(reminder))}
              {tx('，顶栏「洞察」标签与「笔记」卡片上会出现提醒红标。')}
            </span>
          )}
        </div>
        {(err || basis.error) && <Problem message={err || basis.error} />}
      </div>
    </Modal>
  );
}
