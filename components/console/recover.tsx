'use client';
import { useState } from 'react';
import { useText } from './i18n';
import { useWork, request, errorText, type Obj } from './data';
import { Modal, Input, Problem, Btn } from './ui';

export function Restore({
  mode,
  items,
  version,
  close,
}: {
  mode: 'notes' | 'rank' | 'remove';
  items: any[];
  version?: number;
  close: () => void;
}) {
  const w = useWork(),
    tx = useText(),
    [term, set] = useState(''),
    [error, fail] = useState(''),
    [busy, run] = useState(false);
  const isNote = mode === 'notes',
    remove = mode === 'remove';
  async function perform(item?: any) {
    run(true);
    fail('');
    try {
      await request('changes', {
        site: w.site,
        updated: version,
        confirmed: true,
        action: isNote ? 'note.reset' : remove ? 'rank.remove' : 'rank.restore',
        ...(isNote ? { id: item.id } : { keywords: item ? [item] : items }),
      });
      w.refresh();
      w.notify(remove ? '已取消追踪' : isNote ? '已恢复原始笔记' : '已恢复追踪');
      close();
    } catch (e) {
      fail(errorText(e));
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      title={tx(remove ? '取消追踪' : isNote ? '修改与回收站' : '已移除的关键词')}
      width={485}
      close={close}
      footer={
        <>
          <Btn disabled={busy} onClick={close}>
            {tx(remove ? '取消' : '关闭')}
          </Btn>
          {!isNote && (
            <Btn
              primary={!remove}
              className={remove ? 'danger' : ''}
              disabled={busy || !items.length}
              onClick={() => perform()}
            >
              {tx(remove ? '确认取消追踪' : '全部恢复')}
            </Btn>
          )}
        </>
      }
    >
      <div className="stack">
        <p className="fine">
          {remove
            ? tx('将在本站所有报表中移除选中的关键词，并重新统计排名分布。上游账号保持不变，之后可以恢复。')
            : isNote
              ? tx('恢复会撤销本站对相应笔记的改动，并重新读取上游内容。')
              : tx('选择要重新加入本站报表的关键词。')}
        </p>
        {!remove && items.length > 8 && <Input value={term} onChange={set} placeholder={tx('搜索')} />}
        <div className="stack tight" style={{ overflowY: 'auto', maxHeight: '43vh' }}>
          {items
            .filter((v) =>
              String(v.title || v)
                .toLowerCase()
                .includes(term.trim().toLowerCase()),
            )
            .map((v: any) => (
              <div className="row panel p12" key={v.id || v}>
                <span className="grow break sensitive">{v.title || v}</span>
                {isNote && <small>{tx(v.deleted ? '已删除' : '已修改')}</small>}
                {!remove && (
                  <Btn sm disabled={busy} onClick={() => perform(v)}>
                    {tx('恢复')}
                  </Btn>
                )}
              </div>
            ))}
        </div>
        {error && <Problem message={error} />}
      </div>
    </Modal>
  );
}
