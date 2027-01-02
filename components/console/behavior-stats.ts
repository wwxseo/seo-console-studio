import type { Obj } from './data';
import type { Row } from './behavior';
// Lazy sections can expand when a static snapshot is stretched to full height.
// Never rescale the whole document around an expanded footer. Prefer an element anchor.
export function mapY(
  y: number,
  row: { h: number; w: number; v: number },
  frame: { w: number; v: number } | undefined,
  height: number,
  fixed = false,
  clickHeight = row.h,
) {
  if (!frame || !height) return y;
  if (fixed) return Math.min(1000, (((y * clickHeight) / row.v) * frame.v) / height);
  if (Math.abs(row.w - frame.w) <= 2 && Math.abs(clickHeight - height) > clickHeight * 0.02)
    return Math.min(1000, (y * clickHeight) / height);
  return y;
}
export type FieldTuple = [number, number, number, number, number, number, number, number?, string?];
export type Signals = {
  v: 1 | 2;
  heights?: number[];
  light: boolean;
  rage: number[];
  dead: number[];
  moves: number[][];
  fields: FieldTuple[];
  submitted: number[];
};
export const actions = [
  '进站',
  '博客文章',
  '系列页',
  '产品页',
  '指定路径',
  '询价点击',
  'WhatsApp',
  '邮箱操作',
  '开始填表',
  '提交表单',
] as const;
export type Step = { kind: (typeof actions)[number]; path?: string };
export const defaults: Step[] = [{ kind: '进站' }, { kind: '产品页' }, { kind: 'WhatsApp' }];
export function validSteps(steps: Step[]) {
  return (
    Array.isArray(steps) &&
    steps.length >= 2 &&
    steps.length <= 6 &&
    steps.every(
      (s, i) =>
        s &&
        actions.includes(s.kind) &&
        (!i || s.kind !== '进站') &&
        (s.kind !== '指定路径' ||
          (typeof s.path === 'string' &&
            /^\/[\p{L}\p{N}_./-]{0,239}$/u.test(s.path) &&
            !s.path.includes('..'))),
    )
  );
}
export function funnel(visits: Obj[], steps: Step[], index: Map<string, Row>) {
  const sets = steps.map(() => new Set<string>());
  if (!validSteps(steps)) return [];
  for (const r of visits) {
    let step = 0;
    const pages = [...r.pages].sort((a, b) => a.at - b.at);
    for (const [i, p] of pages.entries()) {
      const row = index.get(r.sid + ':' + p.id);
      const at = (kind: Step['kind']) => steps[step]?.kind === kind;
      function hit() {
        sets[step++].add(r.sid);
      }
      // One page can supply its view and a subsequent action. Event lists are unordered.
      if (i === 0 && at('进站')) hit();
      const path = p.path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i, '');
      if (
        (at('产品页') && path.startsWith('/products/')) ||
        (at('系列页') && path.startsWith('/collections/')) ||
        (at('博客文章') && /^\/blogs\/[^/]+\/(?!tagged\/)[^/]+/.test(path)) ||
        (at('指定路径') && steps[step].path === p.path)
      )
        hit();
      const events: string[] = p.events || [];
      const started = events.includes('开始填表') || row?.signals?.fields.some((x) => x[3]);
      const success = events.includes('提交表单');
      if (at('开始填表') && started) {
        hit();
        if (at('提交表单') && success) hit();
      } else if (
        (at('提交表单') && success) ||
        (at('WhatsApp') && events.includes('WhatsApp')) ||
        (at('询价点击') && (events.includes('询价点击') || row?.targets?.some((t) => t[2] === 2))) ||
        (at('邮箱操作') && events.some((e) => e === '点击邮箱' || e === '复制邮箱'))
      )
        hit();
      if (step === steps.length) break;
    }
  }
  return sets.map((ids, i) => {
    const previous = i ? sets[i - 1] : new Set<string>(visits.map((r) => r.sid));
    return { ids, base: previous.size, lost: new Set([...previous].filter((id) => !ids.has(id))) };
  });
}
export function friction(rows: Row[], kind: 'rage' | 'dead') {
  const data = new Map<
    string,
    { path: string; label: string; count: number; ids: Set<string>; affected: Set<string> }
  >();
  for (const r of rows) {
    if (!r.signals || (kind === 'dead' && r.signals.light)) continue;
    const selected = new Set(r.signals[kind]);
    r.targets?.forEach(([id, label], i) => {
      const key = JSON.stringify([r.path, r.device, r.revision, id]);
      const group = data.get(key) || {
        path: r.path,
        label: r.device + ' · ' + label,
        count: 0,
        ids: new Set<string>(),
        affected: new Set<string>(),
      };
      group.ids.add(r.sid);
      if (selected.has(i)) {
        group.count++;
        group.affected.add(r.sid);
      }
      data.set(key, group);
    });
  }
  return [...data.values()]
    .filter((r) => r.count)
    .sort((a, b) => b.affected.size - a.affected.size || b.count - a.count);
}
const categories = [
  '其他',
  '邮箱',
  '电话',
  '公司',
  '国家或地区',
  '留言',
  '姓名',
  '买家身份',
  '产品或型号',
  '数量或面积',
  '规格或厚度',
  '应用或项目',
  '附件或图纸',
];
const reasons = ['必填未填', '格式不符', '正则不符', '过短', '过长', '范围或步长不符'];
export const errorReasons = (mask = 0) => reasons.filter((_, i) => mask & (1 << i));
export function fieldLabel(tuple: FieldTuple) {
  const [form, field, category] = tuple;
  return (
    '表单 ' +
    (form + 1) +
    ' · ' +
    categories[category] +
    ' #' +
    (field + 1) +
    (tuple[8] ? ' · ' + tuple[8] : '')
  );
}
function groupFor(path: string, tuple: FieldTuple) {
  return {
    path,
    label: fieldLabel(tuple),
    fieldTag: tuple[8],
    mask: 0,
    get error_reasons() {
      return errorReasons(this.mask);
    },
    focused: new Set<string>(),
    errors: new Set<string>(),
    drops: new Set<string>(),
    seconds: 0,
    visits: 0,
  };
}
export function fieldMetrics(visits: Obj[], index: Map<string, Row>, now: number) {
  const groups = new Map<string, ReturnType<typeof groupFor>>();
  const dropped = new WeakSet<FieldTuple>();
  const observed = new Set<string>(),
    pending = new Set<string>(),
    attempted = new Set<string>();
  for (const r of visits) {
    const exits = new Map<string, { group: ReturnType<typeof groupFor>; tuple: FieldTuple }>();
    let confirmed = false;
    for (const page of [...r.pages].sort((a, b) => a.at - b.at)) {
      if (page.events?.includes('提交表单')) confirmed = true;
      const row = index.get(r.sid + ':' + page.id);
      if (!row?.signals) continue;
      const { fields, submitted } = row.signals;
      if (submitted.length) attempted.add(r.sid);
      for (const tuple of [...fields].sort((a, b) => a[6] - b[6])) {
        const [form, field, category, count, ms, invalid] = tuple;
        const key = JSON.stringify([page.path, row.device, row.revision, form]);
        const id = key + ':' + field + ':' + category + ':' + (tuple[8] ?? '');
        const g = groups.get(id) || groupFor(row.device + ' · ' + page.path, tuple);
        g.mask |= tuple[7] ?? 0;
        if (invalid) g.errors.add(r.sid);
        if (count) {
          observed.add(r.sid);
          g.focused.add(r.sid);
          g.visits += count;
          g.seconds += ms / 1000;
          exits.set(key, { group: g, tuple });
        }
        groups.set(id, g);
      }
      for (const form of submitted) exits.delete(JSON.stringify([page.path, row.device, row.revision, form]));
    }
    if (confirmed || !exits.size) continue;
    if (now - r.last < 120000) {
      pending.add(r.sid);
      continue;
    }
    for (const { group, tuple } of exits.values()) {
      group.drops.add(r.sid);
      dropped.add(tuple);
    }
  }
  return {
    dropped,
    observed,
    pending,
    attempted,
    rows: [...groups.values()].sort(
      (a, b) =>
        b.drops.size - a.drops.size || b.errors.size - a.errors.size || b.focused.size - a.focused.size,
    ),
  };
}
