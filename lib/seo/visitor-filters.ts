import { aiSources } from './traffic';
import type { Item } from './store';

export const emailSlots = {
  contact_copy: '联系页复制',
  contact_click: '联系页点击',
  footer_click: '页脚点击',
};
export const contactFilters = {
  ai_only: { type: 'boolean', description: '仅 AI 来源，与工作台使用同一来源表' },
  high_intent_only: {
    type: 'boolean',
    description: '仅高意向。历史按联系事件、两款不同产品或可见至少 180 秒判断，实时另计询价点击',
  },
  email_action: {
    type: 'string',
    enum: ['any', 'copy', 'click', ...Object.keys(emailSlots)],
    description: '任意、复制、点击，或已记录的具体邮箱入口。旧事件不推断入口',
  },
  min_pages: { type: 'integer', minimum: 1, maximum: 100, description: '最少浏览页数，含同页重复' },
};
export function emailCounts(pages: Item[]) {
  return Object.fromEntries(
    Object.keys(emailSlots).map((k) => [k, pages.reduce((sum, p) => sum + (p.emailActions?.[k] || 0), 0)]),
  ) as Record<string, number>;
}
export function matchesEmail(events: Set<string>, counts: Record<string, number>, filter?: string) {
  const copy = events.has('复制邮箱'),
    click = events.has('点击邮箱');
  if (!filter) return true;
  if (filter === 'any') return copy || click;
  if (filter === 'copy') return copy;
  if (filter === 'click') return click;
  return Object.hasOwn(counts, filter) && counts[filter] > 0;
}
export function highIntent(pages: Item[], seconds: number, contact: boolean) {
  return (
    contact ||
    seconds >= 180 ||
    new Set(pages.filter((p) => p.path.includes('/products/')).map((p) => p.path)).size >= 2
  );
}
export function visitorSignals(r: Item, events: Set<string>, seconds: number) {
  return {
    ai: aiSources.includes(r.source),
    intent: highIntent(r.pages, seconds, events.size > 0),
    email: emailCounts(r.pages),
  };
}
