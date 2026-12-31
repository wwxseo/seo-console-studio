'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useWork, day, useAsync, request, grantId, type Obj } from './data';
const Inbox = createContext<{
  due: Set<number>;
  date: string;
  error: string;
  loading: boolean;
  external: boolean;
}>({ date: '', due: new Set(), error: '', loading: true, external: false });
export function useInbox() {
  return useContext(Inbox);
}
export function NoteInbox({ children }: { children: ReactNode }) {
  const w = useWork(),
    [date, set] = useState(() => day(0)),
    enabled = !!w.site && !grantId() && !w.user.reader && w.sites.includes(w.site);
  useEffect(() => {
    const update = () => set(day(0));
    const timer = setInterval(update, 30000);
    window.addEventListener('focus', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);
  const state = useAsync(
    'note-inbox:' + JSON.stringify([w.site, w.revision, date]),
    async () => {
      const res = await request('changes', { site: w.site, action: 'note.inbox' });
      if (!res.external) return res;
      const source = await request('data', {
        name: 'get_portfolio_notes',
        args: { site_urls: [w.site], only_due: true, limit: 200 },
      });
      return {
        external: true,
        due: (source.data?.notes || [])
          .filter((n: Obj) => n.site_url === w.site && n.remind_due !== false)
          .map((n: Obj) => n.id),
      };
    },
    enabled,
  );
  return (
    <Inbox.Provider
      value={{
        date,
        due: new Set(state.data?.due || []),
        error: state.error,
        loading: state.loading,
        external: !!state.data?.external || !enabled,
      }}
    >
      {children}
    </Inbox.Provider>
  );
}
export function DueCount() {
  const count = useInbox().due.size;
  return count ? <span className="due-count right">{count}</span> : null;
}
