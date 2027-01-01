import type { Obj } from './data';

type VisitSet = Set<string>;
const dimensions = ['来源', '国家', '入口页', '产品页', '博客文章'] as const;
export type Attribution = (typeof dimensions)[number];
export const attributionOptions = [...dimensions];
function segment(label: string) {
  return {
    label,
    sessions: new Set<string>(),
    intent: new Set<string>(),
    wa: new Set<string>(),
    quote: new Set<string>(),
    start: new Set<string>(),
    email: new Set<string>(),
    form: new Set<string>(),
    contact: new Set<string>(),
    measured: new Set<string>(),
  };
}
export type Metric = Exclude<keyof ReturnType<typeof segment>, 'label'>;
export type Drill = (label: string, ids: VisitSet) => void;

// A page contributes once per session. For products and articles, only credit
// events on that page or later in the observed path. Never add across groups.
export function conversionGroups(
  visits: Obj[],
  by: Attribution,
  events: Map<string, { targets?: number[][] | (string | number)[][] }>,
) {
  const groups = new Map<string, ReturnType<typeof segment>>();
  const all = segment('全部');
  for (const r of visits) {
    let wa = false,
      quote = false,
      form = false,
      measured = false,
      start = false,
      email = false;
    for (let i = r.pages.length - 1; i >= 0; i--) {
      const page = r.pages[i],
        targets = events.get(r.sid + ':' + page.id)?.targets;
      wa ||= page.events.includes('WhatsApp');
      quote ||= !!targets?.some((t) => t[2] === 2);
      form ||= page.events.includes('提交表单');
      measured ||= !!targets;
      start ||= page.events.includes('开始填表');
      email ||= page.events.includes('点击邮箱') || page.events.includes('复制邮箱');
      const add = (g: ReturnType<typeof segment>) => {
        g.sessions.add(r.sid);
        if (r.intent) g.intent.add(r.sid);
        if (wa) g.wa.add(r.sid);
        if (quote) g.quote.add(r.sid);
        if (start) g.start.add(r.sid);
        if (email) g.email.add(r.sid);
        if (form) g.form.add(r.sid);
        if (measured) g.measured.add(r.sid);
        if (wa || form || quote || start || email) g.contact.add(r.sid);
      };
      if (!i) add(all);
      if (
        by === '产品页'
          ? !page.path.includes('/products/')
          : by === '博客文章'
            ? !page.path.includes('/blogs/')
            : !!i
      )
        continue;
      // Repeated pages belong to the earliest observed visit (superset of later events).
      const key = by === '来源' ? r.source : by === '国家' ? r.countryLabel : page.path;
      if (!groups.has(key)) groups.set(key, segment(key));

      add(groups.get(key)!);
    }
  }
  return { all, rows: [...groups.values()].sort((a, b) => b.sessions.size - a.sessions.size) };
}

export function pageGroup(r: { path: string; device: string; w: number; revision?: number }) {
  const width =
    r.w < 480 ? 0 : r.w < 750 ? 480 : r.w < 990 ? 750 : r.w < 1200 ? 990 : r.w < 1600 ? 1200 : 1600;
  return JSON.stringify([r.path, r.device, width, r.revision ?? 'legacy']);
}
export function chooseBackdrop<T extends { rrweb?: boolean; replay: boolean; limited?: boolean; at: number }>(
  rows: T[],
) {
  return rows
    .filter((r) => r.rrweb && r.replay)
    .sort((a, b) => Number(!!a.limited) - Number(!!b.limited) || b.at - a.at)[0] as T | undefined;
}
export function participantIds(rows: { sid: string; targets?: [string, ...unknown[]][] }[], element: string) {
  return new Set(rows.filter((r) => !element || r.targets?.some((t) => t[0] === element)).map((r) => r.sid));
}
