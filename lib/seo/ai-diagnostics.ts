import { crossFilters } from './ga-client';
import { dateAt, needDB, type Item } from './store';
import { Issue } from './provider';
import { pagePath, pageUrl } from './ai-url';
import { searchArchive } from './ai-search';
import { audience, interactions, organic } from './ai-audience';
import { effective, dueOn } from './journal';
import { kind, cooldownGroup } from './review-model';
import { cooling } from './ai-reports';
import { baseline } from './baseline';
import { preference } from './preferences';
import { records } from './coverage';
import { healthFlags } from './inspection';
import { paginate } from './live-reports';

type Env = Cloudflare.Env;
type Priority = 'p0' | 'p1' | 'p2' | 'p3';
const missing = (reason: string) => ({ available: false, reason });
function normalized(site: string, input: string) {
  try {
    return pagePath(site, input);
  } catch {
    return '';
  }
}
async function changes(env: Env, user: string, site: string, today: string) {
  const { notes, state } = await effective(env, user, site);
  const linked = new Map<string, Item>();
  const due = new Map<number, { title: string; date: string; paths: string[] }>();
  const groups = new Map<string, Item[]>(),
    all: Item[] = [];
  for (const n of notes) {
    if (n.date > today) continue;
    const info = {
      category: n.review?.kind || kind(n.title),
      id: n.id,
      date: n.date,
      title: n.title,
      scope: n.scope,
      due: dueOn(n, state, today),
    };
    const action = n.review?.source_action_id;
    if (action && !linked.has(action)) linked.set(action, { ...info, done: !!n.review.done });
    const paths = n.scope === 'all'
      ? []
      : [...new Set<string>((n.page_urls || []).map((url: string) => normalized(site, url)))].filter(Boolean);
    if (info.due && (n.scope === 'all' || paths.length))
      due.set(n.id, { title: n.title, date: n.date, paths });
    if (n.scope === 'all') {
      all.push(info);
      continue;
    }
    for (const path of paths) {
      if (!groups.has(path)) groups.set(path, []);
      groups.get(path)!.push(info);
    }
  }
  return {
    due,
    linked,
    report(path: string) {
      const related = [...all, ...(groups.get(path) || [])].sort((a, b) => b.date.localeCompare(a.date));
      const active = related.filter((n) => cooling(n.date, today));
      const locks = active.filter(
        (n) => n.scope === 'specific' || ['seo', 'conversion'].includes(cooldownGroup(n.category) || ''),
      );
      const last = locks[0]?.date ?? related[0]?.date ?? null;
      return {
        available: true,
        last_note_date: last,
        days_since_change: last ? (Date.parse(today) - Date.parse(last)) / 86400000 : null,
        in_cooldown: !!locks.length,
        specific: locks.some((n) => n.scope === 'specific'),
        site_groups: [
          ...new Set(locks.filter((n) => n.scope === 'all').map((n) => cooldownGroup(n.category))),
        ],
        site_tech_notes: active
          .filter((n) => n.scope === 'all' && cooldownGroup(n.category) === 'technical')
          .slice(0, 10),
        notes: related.slice(0, 10),
        due: related.filter((n) => n.due && (n.scope !== 'all' || !path)).map((n) => n.id),
      };
    },
  };
}
async function inspections(env: Env, user: string, site: string) {
  const [seed, local] = await Promise.all([
    baseline(env, { kind: 'history', site }),
    preference(env, user, { key: 'inspections:' + site }),
  ]);
  const result = new Map<string, Item>();
  for (const r of records(site, seed, local.value || {}).values()) {
    const path = normalized(site, r.url);
    if (!path || (result.has(path) && result.get(path)!.checked >= r.checked)) continue;
    result.set(path, {
      checked: r.checked,
      indexed: r.indexed ?? null,
      status: r.status,
      flags: healthFlags(r),
    });
  }
  return result;
}
async function receipt(env: Env, user: string, site: string, path: string) {
  if (env.profileRef || user.includes('::')) return null;
  return needDB(env)
    .prepare(
      'SELECT at,state,code,evidence FROM indexnow_receipts WHERE owner=? AND site=? AND path IN (?,?) ORDER BY at DESC LIMIT 1',
    )
    .bind(user, site, path, path + '/')
    .first<Item>();
}

function evaluate(
  path: string,
  s: Item | undefined,
  v: Item | null | undefined,
  b: Item | null | undefined,
  index: Item | undefined,
  notes: Item | undefined,
) {
  const flags: Item[] = [],
    items: Item[] = [];
  const add = (code: string, severity: Priority, evidence: Item, sample_ok = true) =>
    flags.push({ code, severity, evidence, sample_ok });
  function task(
    priority: Priority,
    category: string,
    score: number,
    summary: string,
    evidence: Item,
    suggested_action_type: string,
    verification_metric: string,
    tool: string,
    confidence = 'medium',
  ) {
    const codes: Record<string, string> = {
      conversion_bug: evidence.fields?.length ? 'FORM_FRICTION' : 'INTERACTION_FRICTION',
      seo_ctr: evidence.queries ? 'STRIKING_DISTANCE' : 'HIGH_IMPRESSION_LOW_CTR',
      seo_decay: 'TRAFFIC_DECAY',
      seo_cannibal: 'QUERY_OVERLAP',
      index_issue: 'INDEX_RISK',
      ai_growth: evidence.referral ? 'REFERRAL_CONTACTS' : 'AI_DEMAND_RISING',
      funnel_leak: evidence.quote_clicks != null ? 'LOW_QUOTE_ACTIVITY' : 'HIGH_READ_LOW_FLOW',
    };
    const root_cause_code = codes[category];
    if (!flags.some((f) => f.code === root_cause_code))
      add(root_cause_code, priority, evidence, confidence !== 'low');
    items.push({
      root_cause_code,
      priority,
      category,
      impact_score: Math.round(score * 100) / 100,
      summary,
      evidence,
      suggested_action_type,
      verification_metric,
      suggested_next_tools: [...new Set(['get_page_360', tool])],
      confidence,
    });
  }
  const core = /\/(?:products|collections|pages)\//.test(path) || path === '/' || /\/contact\/?$/.test(path);
  const product = path.includes('/products/');
  const fields = b?.fields.filter((x: Item) => x.errors >= 1 || x.drops >= 2) ?? [];
  const dead = b?.dead.filter((x: Item) => x.count >= 2) ?? [];
  const rage = b?.rage.filter((x: Item) => x.count >= 3 && x.sessions >= 2) ?? [];
  if (fields.length)
    add(
      'FORM_FRICTION',
      core ? 'p0' : 'p1',
      { fields },
      fields.some((f: Item) => f.focused >= 3),
    );
  if (dead.length || rage.length) add('INTERACTION_FRICTION', 'p0', { dead, rage });
  const relevant = core ? fields : [];
  if (relevant.length || dead.length || rage.length) {
    const score =
      relevant.reduce((n: number, f: Item) => n + f.errors + f.drops, 0) +
      [...dead, ...rage].reduce((n, x) => n + x.count, 0);
    task(
      'p0',
      'conversion_bug',
      score,
      '发现表单或点击异常样本',
      { fields: relevant, dead, rage },
      relevant.length ? '核对字段校验、必填设置和提交反馈' : '复现点击并检查控件响应',
      '同字段报错和未提交会话、同元素异常点击',
      'get_friction_sessions',
      score < 3 ? 'low' : 'medium',
    );
  }
  if (index?.indexed === false && index.flags.some((f: string) => f === 'loss' || f === 'persistent')) {
    const clicks = Math.max(s?.current.clicks ?? 0, s?.previous.clicks ?? 0);
    add('INDEX_RISK', 'p0', { ...index, observed_clicks: clicks || null }, !index.flags.includes('stale'));
    if (clicks && index.flags.includes('loss'))
      task(
        'p0',
        'index_issue',
        clicks,
        '有点击记录的页面出现索引丢失',
        { ...index, clicks },
        '复查规范网址与最新索引状态',
        '后续收录状态与自然点击',
        'get_index_coverage',
        index.flags.includes('stale') ? 'low' : 'high',
      );
  }
  if (
    v &&
    b &&
    /\/(?:blogs?|guides?)\//.test(path) &&
    v.engaged_sessions >= 10 &&
    b.views >= 10 &&
    b.scroll_50_pct >= 50 &&
    v.product_flow_pct < 3 &&
    !v.contacts
  ) {
    const e = {
      engaged_sessions: v.engaged_sessions,
      views: b.views,
      scroll_50_pct: b.scroll_50_pct,
      product_flow_pct: v.product_flow_pct,
      contacts: v.contacts,
    };
    add('HIGH_READ_LOW_FLOW', 'p1', e);
    task(
      'p1',
      'funnel_leak',
      v.engaged_sessions,
      '文章阅读较深，后续产品访问少',
      e,
      '核对文内相关产品入口和询价按钮可见性',
      '后续产品或系列页访问率、联系会话',
      'get_page_behavior',
    );
  }
  if (
    product &&
    b &&
    v &&
    v.viewed_sessions >= 20 &&
    (v.high_intent >= 3 || v.avg_seconds >= 60) &&
    v.wa_sessions / v.viewed_sessions < 0.03 &&
    v.contacts / v.viewed_sessions < 0.03 &&
    b?.views >= 10 &&
    b.quote_clicks === 0
  ) {
    task(
      'p1',
      'funnel_leak',
      v.viewed_sessions,
      '产品浏览较多，已采集样本中询价点击少',
      {
        views: b.views,
        quote_clicks: b.quote_clicks,
        sessions: v.viewed_sessions,
        high_intent: v.high_intent,
        avg_seconds: v.avg_seconds,
        contacts: v.contacts,
        wa: v.wa_sessions,
      },
      '检查询价入口与移动端操作路径',
      '询价点击与 WhatsApp 联系会话占比',
      'get_page_behavior',
    );
  }
  if (v?.engaged_ai) {
    const e = { ai_sessions: v.ai_sessions, engaged_ai: v.engaged_ai };
    add('AI_DEMAND_RISING', 'p2', e, v.engaged_ai >= 2);
    if (v.engaged_ai >= 2)
      task(
        'p2',
        'ai_growth',
        v.engaged_ai,
        '观察到高停留或高意向 AI 来源会话，未验证增速',
        e,
        '核对事实依据和清晰的联系入口',
        'AI 来源高互动会话和联系会话',
        'get_visitor_sources',
      );
  }
  if (v?.referral && (product || v.landing_sessions >= 5))
    task(
      'p2',
      'ai_growth',
      v.referral.contacts,
      '外链引荐带来较多联系事件',
      { referral: v.referral },
      '核对引荐内容与落地页匹配度',
      '该域名引荐联系会话占比',
      'get_visitor_sources',
    );
  if (s?.available) {
    const m = s.current,
      base = s.ctr_baseline;
    if (m.complete && m.impressions >= 200 && m.ctr != null && base.median > 0 && m.ctr < base.median * 0.7) {
      const e = { impressions: m.impressions, ctr: m.ctr, position: m.position, baseline: base };
      add('HIGH_IMPRESSION_LOW_CTR', 'p1', e);
      task(
        'p1',
        'seo_ctr',
        (m.impressions * (base.median - m.ctr)) / 100,
        '点击率低于同站同排名段中位数的七成',
        e,
        '检查标题、摘要与主要查询意图',
        '相近排名下的 CTR 和点击',
        'get_page_360',
      );
    }
    if (s.striking.length) {
      const e = { queries: s.striking, window: s.query_window, previous_window: s.previous_query_window };
      add('STRIKING_DISTANCE', 'p2', e);
      task(
        'p2',
        'seo_ctr',
        s.striking[0].impressions,
        '连续两期有展示的查询词位于第 4–15 位',
        e,
        '核对主题覆盖和相关内链',
        '同词展示、平均排名和点击',
        'get_page_360',
      );
    }
    const decay = [s.recent_decay, s.monthly_decay]
      .filter((x) => x && x.loss >= 5 && x.drop_pct >= 20 && x.level !== 'recovering')
      .sort((x, y) => y.loss - x.loss)[0];
    if (decay && !s.recently_recovering) {
      const e = { recent: s.recent_decay, monthly: s.monthly_decay };
      add('TRAFFIC_DECAY', 'p3', e);
      task(
        'p3',
        'seo_decay',
        decay.loss,
        '完整窗口内点击下降至少 20%',
        e,
        '复核需求、排名和内容时效',
        '下一完整周期点击与排名',
        'get_page_360',
      );
    }
    const overlap = s.cannibalization?.filter((x: Item) => x.same_intent && x.impressions >= 200);
    if (overlap?.length && s.changes?.clicks_pct <= -20 && s.previous.clicks >= 10)
      task(
        'p3',
        'seo_cannibal',
        s.previous.clicks - m.clicks,
        '同语言同类页面共享查询，且本页点击下滑',
        { overlap, changes: s.changes },
        '核对各页面意图与查询分布，不直接合并',
        '同词多页点击与排名',
        'get_page_360',
        'low',
      );
  }
  if (notes?.in_cooldown)
    add('IN_COOLDOWN', 'p3', {
      last_note_date: notes.last_note_date,
      days_since_change: notes.days_since_change,
    });
  if (notes?.due.length) add('REVIEW_DUE', 'p3', { note_ids: notes.due });
  return { flags, items };
}

export async function diagnoseSite(env: Env, user: string, site: string, name: string, a: Item, main = true) {
  const page = name === 'get_page_360';
  const focus = page ? normalized(site, a.page_url) : '';
  if (page && !focus) throw new Issue(400, '请填写本站页面网址或以 / 开头的路径。');
  const today = dateAt(),
    days = a.days ?? 28,
    behaviorDays = a.behavior_days ?? 7,
    end = dateAt(-2),
    start = dateAt(1 - days, end),
    visitorStart = dateAt(1 - days, today);
  const warnings = ['按路径关联，各来源的窗口、时区与样本不同，不跨来源加总或推断因果。联系事件按会话统计。'];
  async function safe<T>(label: string, work: Promise<T>) {
    try {
      return await work;
    } catch {
      warnings.push(label + '读取失败，相关判断已跳过。');
      return null;
    }
  }
  const [search, visits, behavior, checks, book, ga, latest] = await Promise.all([
    safe('GSC', searchArchive(env, user, site, days, end, warnings)),
    safe('访客', audience(env, user, site, visitorStart, today, focus)),
    safe('行为', interactions(env, user, site, behaviorDays, today, focus)),
    safe('索引', inspections(env, user, site)),
    safe('变更笔记', changes(env, user, site, today)),
    page ? safe('GA4', organic(env, user, site, focus, start, end)) : null,
    page && main ? safe('IndexNow', receipt(env, user, site, focus)) : null,
  ]);
  if ((visits?.covered ?? 0) < days) warnings.push('访客记录未覆盖所有日期，缺日不补零。');
  if ((behavior?.covered ?? 0) < behaviorDays) warnings.push('行为样本未覆盖所有日期。');
  if (!checks?.size) warnings.push('没有已保存的索引检查记录。');
  const windows = {
    search_and_ga4: { start, end },
    visitors: { start: visitorStart, end: today, observed_days: visits?.covered ?? null },
    behavior: {
      start: dateAt(1 - behaviorDays, today),
      end: today,
      observed_days: behavior?.covered ?? null,
    },
  };
  const context = { site_url: site, windows, data_quality: { warnings } };
  if (page) {
    const s = search?.report(focus),
      v = visits?.report(focus),
      b = behavior?.report(focus),
      index = checks?.get(focus),
      notes = book?.report(focus);
    if (b && !b.signal_pages) warnings.push('行为数据缺少结构化信号，无法判断表单和点击异常。');
    else if (b && b.full_signal_pages < b.signal_pages)
      warnings.push('轻量模式不记录死点击，不能据此排除异常。');
    if (!s?.comparable) warnings.push('页面搜索两期不完整，无法计算变化。');
    if (!ga || ga.covered < days || ga.observed_days < days)
      warnings.push('GA4 自然落地页归档缺失或不完整，事件缺值保留为空。');
    if (latest) warnings.push('IndexNow 回执只能确认处理状态，不能证明收录。');
    return {
      ...context,
      page_url: pageUrl(site, focus),
      path: focus,
      search_gsc: s?.available ? s : missing('未找到该路径的可用搜索归档'),
      indexing:
        index || latest
          ? {
              available: true,
              ...(index ?? { checked: null, indexed: null, status: null, flags: [] }),
              indexnow: latest,
            }
          : missing('无可见的已存检查或提交回执'),
      ga4_organic: ga ?? missing('没有该页的 GA4 自然搜索归档或尚未连接'),
      visitors: v ?? missing('没有该路径的可用访客记录'),
      behavior: b ?? missing('没有该路径的行为样本'),
      notes_and_cooldown: notes ?? missing('无法确认冷却期'),
      diagnostic_flags: evaluate(focus, s, v, b, index, notes).flags,
    };
  }
  if (!book)
    return {
      ...context,
      available: false,
      cooldown_summary: null,
      reason: '无法确认冷却期，暂停生成行动队列',
      ...paginate([], a, 50),
    };
  const paths = new Set([
    ...(search?.paths ?? []),
    ...(visits?.paths ?? []),
    ...(behavior?.paths ?? []),
    ...(checks?.keys() ?? []),
  ]);
  const queue = new Map<string, Item>();
  // Review identity belongs to the note, even when the same URLs occur in several notes.
  for (const [note_id, note] of book.due) {
    const id = 'note_due:' + note_id;
    const page_urls = note.paths.map((path) => pageUrl(site, path));
    const evidence = { note_ids: [note_id] };
    const metric = '前后点击差及对照表现';
    const linked_note = book.linked.get(id) ?? null;
    queue.set(id, {
      id,
      note_id,
      page_urls,
      url: page_urls[0] ?? pageUrl(site, '/'),
      title_hint: note.title || note.paths[0] || '全站',
      priority: 'p3',
      category: 'note_due',
      root_cause_code: 'REVIEW_DUE',
      impact_score: 1,
      summary: '已到期的改动尚未复盘',
      evidence,
      suggested_action_type: '复核完整窗口与对照组',
      verification_metric: metric,
      suggested_next_tools: ['get_note_reviews', 'get_page_360'],
      confidence: 'high',
      auto_drilldown: [{ tool: 'get_note_reviews', arguments: { site_url: site, note_id, only_due: true } }],
      linked_note,
      observing: !!linked_note && !linked_note.done,
      success_criteria: { metric, baseline: evidence, review_days: 28 },
      in_cooldown: false,
      specific_lock: false,
      last_note_date: note.date,
    });
  }
  for (const path of paths) {
    const n = book.report(path);
    const url = pageUrl(site, path || '/');
    const { items } = evaluate(
      path,
      search?.report(path),
      visits?.report(path),
      behavior?.report(path),
      checks?.get(path),
      n,
    );
    for (const item of items) {
      const id = item.category + ':' + url;
      const linked_note = book.linked.get(id) ?? null;
      const conversion = ['conversion_bug', 'funnel_leak'].includes(item.category);
      const auto_drilldown: Item[] = [
        { tool: 'get_page_360', arguments: { site_url: site, page_url: url, days } },
      ];
      if (conversion)
        auto_drilldown.push({
          tool: 'get_friction_sessions',
          arguments: { site_url: site, landing_page: path },
        });
      if (path) {
        try {
          const filters = { path_prefix: path };
          crossFilters(filters);
          auto_drilldown.push({
            tool: 'get_ga4_report',
            arguments: { site_url: site, view: 'landing', filters },
          });
        } catch {
          /* Not all indexed URLs are valid GA4 filters. */
        }
      }
      const old = queue.get(id);
      const better =
        !old ||
        item.priority < old.priority ||
        (item.priority === old.priority && item.impact_score > old.impact_score);
      const row = better
        ? {
            ...item,
            auto_drilldown,
            linked_note,
            observing: !!linked_note && !linked_note.done,
            success_criteria: {
              metric: item.verification_metric,
              baseline: item.evidence,
              review_days: conversion ? 7 : 28,
            },
            id,
            url,
            title_hint: path || '全站',
            in_cooldown:
              item.priority !== 'p0' && (n.specific || n.site_groups.includes(conversion ? 'conversion' : 'seo')),
            specific_lock: item.priority !== 'p0' && n.specific,
            last_note_date: n.last_note_date,
          }
        : old;
      if (old) row.evidence = { ...old.evidence, ...item.evidence };
      queue.set(id, row);
    }
  }
  const cooldown_summary = { specific_locked: 0, site_wide_locked: 0, skipped_count: 0 };
  const rows = [...queue.values()]
    .filter(
      (r) =>
        (!a.priority || a.priority === 'all' || r.priority === a.priority) &&
        (!a.category || a.category === 'all' || r.category === a.category),
    )
    .filter((r) => {
      if (!r.in_cooldown) return true;
      if (r.specific_lock) cooldown_summary.specific_locked++;
      else cooldown_summary.site_wide_locked++;
      if (!a.include_cooldown) cooldown_summary.skipped_count++;
      return !!a.include_cooldown;
    })
    .sort(
      (a, b) =>
        a.priority.localeCompare(b.priority) || b.impact_score - a.impact_score || a.id.localeCompare(b.id),
    );
  return {
    ...context,
    available: true,
    cooldown_summary,
    site_tech_notes: book.report('').site_tech_notes,
    include_cooldown: !!a.include_cooldown,
    ...paginate(rows, a, 50),
  };
}
