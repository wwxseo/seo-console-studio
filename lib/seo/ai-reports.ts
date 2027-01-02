import { reviewContext } from './note-context';
import { dateAt, localDate, type Item } from './store';
import { Issue } from './provider';
import { dueOn, effective, readReviews } from './journal';
import { cooldownGroup, horizons, kind, strategyRows, verdict } from './review-model';
import { liveData, paginate, safeSession, stamp } from './live-reports';
import type { Probe } from '../../components/console/visit-analysis';
import { visitRange } from './visitor-history';
import {
  fieldLabel,
  errorReasons,
  type FieldTuple,
  fieldMetrics,
  friction,
  funnel,
  type Step,
} from '../../components/console/behavior-stats';
import type { Row } from '../../components/console/behavior';
import { compareDays, readDays } from './warehouse';
import { gaRead } from './ga';
import { events } from './ga-client';
type Env = Cloudflare.Env;
type Live = Awaited<ReturnType<typeof liveData>>;
type Visit = Live['base'][number];

export const cooling = (day: string, today: string, days = 28) => day <= today && day >= dateAt(-days, today);
export async function noteReviews(env: Env, user: string, site: string, a: Item) {
  const { notes, due, today, warnings } = await readReviews(env, user, site);
  const dueIds = new Set(due);
  const cooldown = a.cooldown_days ?? 28;
  const eligible: Item[] = [];
  for (const n of notes) {
    const category = n.review.kind || n.category || kind(n.title);
    if (a.category && a.category !== category) continue;
    const stages: Item = {};
    for (const d of horizons) {
      const m = n.stages[d];
      if (!m || !m.before || !m.after || m.after.end >= today) continue;
      const { before, after, click_change_pct, impression_change_pct, position_change } = m;
      stages[d] = { before, after, click_change_pct, impression_change_pct, position_change };
    }
    const d = Number(Object.keys(stages).at(-1) ?? 0);
    eligible.push({
      ...n,
      category,
      stages,
      d,
      before_after: stages[d],
      page_urls: n.page_urls || [],
      due: dueIds.has(n.id),
      in_cooldown:
        cooling(n.date, today, cooldown) &&
        (n.scope === 'specific' || ['conversion', 'seo'].includes(cooldownGroup(category) || '')),
    });
  }
  const selected = eligible.filter((n) => (!a.note_id || a.note_id === n.id) && (!a.only_due || n.due));
  const page = a.summary_only
    ? { rows: [] as Item[], count: selected.length, next_offset: null }
    : paginate(selected, { limit: 30, ...a });
  const context = await reviewContext(env, user, site, page.rows, today, a.horizon, warnings);
  const rows = page.rows.map((n) => {
    const { id, date, title, scope, category, due, in_cooldown, stages, page_urls } = n;
    const { kind, keyword, conclusion, done, measure } = n.review;
    return {
      id,
      date,
      title,
      scope,
      category,
      due,
      in_cooldown,
      stages,
      page_urls: page_urls.slice(0, 20),
      total_urls: page_urls.length,
      ...context.get(n.id),
      control:
        n.control && stages[28]
          ? { url: n.control.url, delta: n.control.delta, change: n.control.change }
          : null,
      verdict: verdict(n, stages),
      review: {
        hypothesis: n.review.hypothesis || '',
        verification_metric: n.review.verification_metric || '',
        source_action_id: n.review.source_action_id || '',
        first: n.review.first ?? null,
        last: n.review.last ?? null,
        done_on: done || null,
        kind: kind || '',
        keyword: keyword || '',
        conclusion: conclusion || '',
        done: !!done,
        measure: measure || '',
      },
    };
  });
  const active = selected.filter((n) => n.in_cooldown);
  const urls = [...new Set<string>(active.flatMap((n) => n.page_urls))];
  if (rows.some((r) => r.total_urls > 20) || (a.include_strategy !== false && urls.length > 100))
    warnings.push('网址清单已截断，请按笔记核对完整范围。');
  if (selected.some((n) => !n.d)) warnings.push('部分笔记尚无完整观察窗口，未计入胜率。');
  return {
    site_url: site,
    today,
    cooldown_days: cooldown,
    ...page,
    rows,
    data_quality: { warnings },
    ...(a.include_strategy === false
      ? {}
      : {
          strategy_summary: strategyRows(eligible),
          recent_learnings: eligible
            .filter((n) => n.review.done && n.review.conclusion)
            .sort((x, y) => String(y.review.done).localeCompare(String(x.review.done)))
            .slice(0, 15)
            .map((n) => ({
              id: n.id,
              category: n.review.kind || kind(n.title),
              verdict: verdict(n, n.stages),
              control: { delta: n.stages[28] ? (n.control?.delta ?? null) : null },
              conclusion: n.review.conclusion,
              done: n.review.done,
            })),
          completed_count: eligible.filter((n) => n.review.done && n.review.conclusion).length,
          cooldown_all: active.some((n) => n.scope === 'all' && cooldownGroup(n.category) === 'seo'),
          cooldown_all_categories: [
            ...new Set(active.filter((n) => n.scope === 'all').map((n) => n.category)),
          ],
          cooldown_urls: urls.slice(0, 100),
          total_cooldown_urls: urls.length,
        }),
  };
}

export function joined({ base, bySession, now }: Live) {
  const index = new Map<string, Row>();
  for (const r of base) {
    const ids = new Map(r.pages.map((p: Item) => [p.id, p.path]));
    for (const b of bySession.get(r.sid) || [])
      if (ids.get(b.pid) === b.path) index.set(r.sid + ':' + b.pid, b);
  }
  return { index, fields: fieldMetrics(base, index, now), rows: [...index.values()] };
}
function timelineStep(p: Item, b: Row | undefined, dropped: WeakSet<FieldTuple>) {
  const labels = (indices?: number[]) =>
    [...new Set((indices || []).map((i) => b?.targets?.[i]?.[1]).filter(Boolean))].slice(0, 10);
  const s = b?.signals;
  return {
    at: stamp(p.at),
    path: p.path,
    seconds: p.seconds,
    scroll_depth_pct: b ? b.depth / 10 : null,
    events: p.events,
    clicks_count: b ? b.clicks.length : null,
    target_labels: labels(b?.targets?.map((_, i) => i)),
    rage_elements: labels(s?.rage),
    dead_elements: labels(s?.dead),
    signals: s ? (s.light ? 'light' : 'full') : null,
    form_fields:
      s?.fields.map((f) => ({
        label: fieldLabel(f),
        ...(s.v === 2 ? { fieldTag: f[8], error_reasons: errorReasons(f[7]) } : {}),
        visits: f[3],
        seconds: f[4] / 1000,
        errors: f[5],
        dropped: dropped.has(f),
        submitted: s.submitted.includes(f[0]) || p.events.includes('提交表单'),
      })) ?? [],
  };
}
export async function frictionSessions(env: Env, user: string, a: Item) {
  const live = await liveData(env, user, { hide_low_interaction: false, ...a }, true);
  const { index, fields, rows } = joined(live);
  const results: { r: Visit; severity: number; reasons: string[] }[] = [];
  for (const r of live.base) {
    const signals = r.pages.map((p: Item) => index.get(r.sid + ':' + p.id)?.signals);
    const matches = [
      signals.some((s) => s?.fields.some((f) => f[5] > 0)),
      signals.some((s) => s?.fields.some((f) => fields.dropped.has(f))),
      signals.some((s) => !!s?.dead.length),
      signals.some((s) => !!s?.rage.length),
      r.intent && !r.events.size,
    ];
    const reasons = ['form_error', 'form_drop', 'dead', 'rage', 'high_intent_no_contact'].filter(
      (_, i) => matches[i],
    );
    if (!reasons.length || (a.reason && a.reason !== 'all' && !reasons.includes(a.reason))) continue;
    results.push({ r, severity: Math.max(1, matches.indexOf(true)), reasons });
  }
  results.sort((a, b) => a.severity - b.severity || b.r.last - a.r.last);
  const page = paginate(results, a, 20);
  const detail = page.rows.map(({ r, reasons }) => {
    const {
      entered,
      country,
      city,
      device,
      source,
      referrer_host,
      repeat,
      views,
      seconds,
      events,
      quote_clicks,
      more_pages,
    } = safeSession(r);
    return {
      entered,
      country,
      city,
      device,
      source,
      referrer_host,
      repeat,
      views,
      seconds,
      events,
      quote_clicks,
      more_pages,
      friction_reasons: reasons,
      timeline: [...r.pages]
        .sort((a, b) => a.at - b.at)
        .slice(0, 10)
        .map((p) => timelineStep(p, index.get(r.sid + ':' + p.id), fields.dropped)),
    };
  });
  const warnings = ['按表单、死点击、怒点和高意向未联系排序。缺信号不能判断有无摩擦，活跃会话暂不计弃填。'];
  if (detail.some((r) => r.more_pages)) warnings.push('原因按整段会话判断，时间线只展示前 10 步。');
  return {
    ...live.payload,
    total_scope: '按原因筛选前的会话',
    signal_pages: rows.filter((r) => r.signals).length,
    ...page,
    rows: detail,
    data_quality: { warnings },
  };
}

function alerts(live: Live) {
  const { index, fields, rows } = joined(live);
  const signalPages = rows.filter((r) => r.signals);
  const top = (key: 'rage' | 'dead') =>
    friction(rows, key)
      .slice(0, 5)
      .map((g) => ({ path: g.path, element: g.label, count: g.count, affected: g.affected.size }));
  const steps = (...names: Step['kind'][]) =>
    funnel(
      live.base,
      names.map((kind) => ({ kind })),
      index,
    ).map((x) => x.ids.size);
  return {
    available: !!rows.length,
    observed_pages: rows.length,
    signal_pages: signalPages.length,
    full_signal_pages: signalPages.filter((r) => !r.signals?.light).length,
    fields: fields.rows
      .filter((g) => g.errors.size || g.drops.size)
      .slice(0, 5)
      .map((g) => ({
        path: g.path,
        field: g.label,
        fieldTag: g.fieldTag,
        error_reasons: g.error_reasons,
        errors: g.errors.size,
        drops: g.drops.size,
      })),
    rage: top('rage'),
    dead: top('dead'),
    funnels: live.base.length
      ? {
          entry_blog_product: steps('进站', '博客文章', '产品页'),
          entry_product_quote: rows.some((r) => r.targets) ? steps('进站', '产品页', '询价点击') : null,
          entry_product_whatsapp: steps('进站', '产品页', 'WhatsApp'),
        }
      : null,
  };
}
async function periodVisitors(env: Env, user: string, site: string, end: string, days: number) {
  const start = dateAt(1 - days, end);
  const byDay = new Map<string, number>(),
    sources = new Map<string, number>(),
    countries = new Map<string, number>(),
    landings = new Map<string, number>();
  function add(group: Map<string, number>, key: string) {
    group.set(key, (group.get(key) || 0) + 1);
  }
  const top = (g: Map<string, number>) =>
    [...g]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([key, sessions]) => ({ key, sessions }));
  let sessions = 0,
    views = 0,
    contacts = 0;
  const probes = new Set<Probe>();
  for await (const { r, day, probe } of visitRange(env, user, site, { start, end }, true)) {
    if (probe) probes.add(probe);
    sessions++;
    views += r.pages.length;
    contacts += Number(r.pages.some((p: Item) => p.events.length));
    add(byDay, day);
    add(sources, r.source || '未知来源');
    add(countries, r.country || '未知');
    add(landings, r.pages[0].path);
  }
  return {
    available: !!sessions,
    probe_groups: [...probes].sort((a, b) => b.count - a.count).slice(0, 5),
    probe_group_count: probes.size,
    start,
    end,
    observed_days: byDay.size,
    total: sessions ? { sessions, views, contacts } : null,
    daily_sessions: Array.from({ length: days }, (_, i) => byDay.get(dateAt(i, start)) ?? null),
    top_sources: top(sources),
    top_countries: top(countries),
    top_landing_pages: top(landings),
  };
}
async function gscSummary(env: Env, user: string, site: string, end: string, days: number) {
  const start = dateAt(1 - days, end);
  const slice = { site, channel: 'web', dataset: 'performance', start, end };
  const rows = (await readDays(env, user, { ...slice, start: dateAt(-days, start) })).filter(
    (r) => Number.isFinite(r.clicks) && Number.isFinite(r.impressions),
  );
  const result = compareDays(rows, slice);
  const window = (r: Item) =>
    r.observed === days
      ? { ...r, ctr: r.impressions ? r.ctr : null }
      : {
          start: r.start,
          end: r.end,
          observed: r.observed,
          clicks: null,
          impressions: null,
          position: null,
          ctr: null,
        };
  return {
    available: !!rows.length,
    ...result,
    current: window(result.current),
    previous: window(result.previous),
    changes: result.changes
      ? {
          ...result.changes,
          ctr: result.current.impressions && result.previous.impressions ? result.changes.ctr : null,
        }
      : null,
  };
}
async function gaSummary(env: Env, user: string, site: string, end: string, days: number) {
  const { rows, zone } = await gaRead(
    env,
    user,
    { site_url: site, view: 'archive', start_date: dateAt(-89, end), end_date: end },
    true,
  );
  if (!rows.length) return { available: false };
  const latest = rows.at(-1)!.date,
    start = dateAt(1 - days, latest);
  const selected = rows.filter((r) => r.date >= start);
  const sum = (k: string) =>
    selected.every((r) => Number.isFinite(r[k])) ? selected.reduce((n, r) => n + r[k], 0) : null;
  return {
    available: true,
    zone,
    start,
    end: latest,
    observed_days: selected.length,
    sessions: sum('sessions'),
    engaged_sessions: sum('engagedSessions'),
    views: sum('screenPageViews'),
    events: Object.fromEntries(events.map((k) => [k, sum(k)])),
  };
}
async function notesStatus(env: Env, user: string, site: string) {
  const { notes, state } = await effective(env, user, site);
  const today = dateAt(),
    due = notes.filter((n) => dueOn(n, state, today));
  return {
    available: true,
    as_of: today,
    due: due.length,
    in_cooldown: notes.filter(
      (n) =>
        cooling(n.date, today) &&
        (n.scope === 'specific' ||
          ['conversion', 'seo'].includes(cooldownGroup(n.review?.kind || kind(n.title)) || '')),
    ).length,
    top_due: due.slice(0, 5).map(({ id, title, date }) => ({ id, title: title.slice(0, 80), date })),
  };
}
export async function digest(env: Env, user: string, site: string, a: Item) {
  const today = dateAt(),
    day = localDate(a.date ?? today),
    days = a.days ?? 7;
  if (day > today || day < dateAt(-14, today)) throw new Issue(400, '简报日期请选择最近 15 天。');
  const warnings: string[] = [];
  const [gsc, live, period, ga, notes] = await Promise.all([
    gscSummary(env, user, site, dateAt(-2, today), days).catch(() => null),
    liveData(env, user, a, false).catch(() => null),
    periodVisitors(env, user, site, day, days).catch(() => null),
    a.include_ga4 === false ? null : gaSummary(env, user, site, dateAt(-1, today), days).catch(() => null),
    notesStatus(env, user, site).catch(() => null),
  ]);
  const unavailable = { available: false };
  const behavior = live ? alerts(live) : null;
  if (!gsc?.comparable) warnings.push('GSC Web 两期日归档不完整，缺日的窗口总数和跨期变化均置空。');
  if (!live?.payload.raw_sessions) warnings.push('当日访客记录不可用，不能推断为零。');
  if (day === today) warnings.push('今天尚未结束。访客历史含短访问和疑似机器人，实时采用工作台默认筛选。');
  if (period?.observed_days !== days)
    warnings.push('访客历史缺日，汇总仅含已记录日期。daily_sessions 从 start 起逐日排列，缺日为 null。');
  if (!behavior?.signal_pages) warnings.push('当日缺少结构化信号，不能判断表单流失、怒点或死点击。');
  else if (behavior.signal_pages !== behavior.full_signal_pages) warnings.push('轻量样本不采集死点击。');
  if (a.include_ga4 !== false && !ga?.available) warnings.push('GA4 未连接或近 90 天没有可读的归档。');
  else if (ga?.available && ga.observed_days !== days)
    warnings.push('GA4 汇总仅覆盖已有记录，不能当作完整周期。');
  if (!notes) warnings.push('无法读取笔记，未推断到期数。');
  const count = (event: string) => live?.base.filter((r) => r.events.has(event)).length;
  const visitors = live?.payload.raw_sessions
    ? {
        available: true,
        raw_sessions: live.payload.raw_sessions,
        probe_groups: live.payload.probe_groups.slice(0, 5),
        probe_group_count: live.payload.probe_group_count,
        excluded_bots: live.payload.excluded_bots,
        excluded_low_interaction: live.payload.excluded_low_interaction,
        ...live.payload.total,
        engaged_sessions: live.base.filter(
          (r) => r.seconds >= 10 || r.pages.length > 1 || r.events.size || r.quoted,
        ).length,
        form_starts: count('开始填表'),
        form_submits: count('提交表单'),
        email_clicks: count('点击邮箱'),
        email_copies: count('复制邮箱'),
      }
    : unavailable;
  return {
    site_url: site,
    date: day,
    days,
    timezone: 'Asia/Shanghai',
    gsc: gsc ?? unavailable,
    visitors_today: visitors,
    visitors_period: period ?? unavailable,
    behavior_alerts: behavior ?? unavailable,
    ...(a.include_ga4 === false ? {} : { ga4: ga ?? unavailable }),
    notes_status: notes ?? unavailable,
    data_quality: { warnings },
  };
}
