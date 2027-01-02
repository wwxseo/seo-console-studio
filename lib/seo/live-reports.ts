import { dateAt, localDate, siteArg, type Item } from './store';
import { Issue } from './provider';
import { referrerHost } from './traffic';
import { visitorControl } from './visitors';
import { behaviorReport } from './behavior';
import { suspect, markProbes } from '../../components/console/visit-analysis';
import { liveVisibility, onlineAt } from '../../components/console/visitor-visibility';
import { fieldMetrics, friction, funnel, validSteps } from '../../components/console/behavior-stats';
import type { Row } from '../../components/console/behavior';
import { visitorSignals, matchesEmail } from './visitor-filters';

function summary(r: Item, signals: Map<string, Row[]>, now: number, current: boolean) {
  const pages: (Item & { id: string; path: string; at: number; seconds: number; events: string[] })[] =
    r.pages;
  const behavior = signals.get(r.sid) || [];
  const quotes = behavior.reduce((sum, b) => sum + (b.targets?.filter((t) => t[2] === 2).length || 0), 0);
  const events = new Set<string>(pages.flatMap((p) => p.events));
  const seconds = pages.reduce((n, p) => n + p.seconds, 0);
  const { ai, intent, email } = visitorSignals(r, events, seconds);
  const wa = pages.filter((p) => p.events.includes('WhatsApp'));
  return {
    host: referrerHost(r.host),
    ip: r.ip,
    geoSources: r.geoSources,
    sid: r.sid,
    last: r.last,
    pages,
    seconds,
    ai,
    email,
    events,
    quotes,
    quoted: !!quotes,
    intent: intent || !!quotes,
    video: behavior.some((b) => b.replay),
    online: current && onlineAt(r.last, now),
    warning: suspect(r.pages, r.automatedClient),
    waCount: wa.reduce((sum, p) => sum + (p.waClicks || 1), 0),
    waMinimum: wa.some((p) => !p.waClicks),
    source: r.source || '未知来源',
    country: r.country || '未知',
    device: r.device,
    city: r.city,
    repeat: r.repeat,
  };
}
type Visit = ReturnType<typeof summary>;
export const stamp = (n: number) => new Date(n + 28800000).toISOString().slice(0, 19).replace('T', ' ');
export function safeSession(r: Visit) {
  return {
    entered: stamp(r.pages[0].at),
    last_seen: stamp(r.last),
    online: r.online,
    source: r.source,
    referrer_host: r.host,
    ai: r.ai,
    country: r.country,
    city: r.city || '',
    device: r.device,
    repeat: !!r.repeat,
    high_intent: r.intent,
    suspected_bot: !!r.warning,
    views: r.pages.length,
    seconds: r.seconds,
    events: [...r.events],
    wa_clicks: r.waCount,
    wa_minimum: r.waMinimum,
    email_actions: r.email,
    quote_clicks: r.quotes,
    has_replay: r.video,
    paths: r.pages.slice(0, 10).map((p: Item) => p.path),
    more_pages: r.pages.length > 10,
  };
}
export function paginate(rows: Item[], input: Item, max = 100) {
  const offset = input.offset ?? 0,
    part = rows.slice(offset, offset + Math.min(input.limit ?? 20, max));
  return {
    count: rows.length,
    rows: part,
    next_offset: offset + part.length < rows.length ? offset + part.length : null,
  };
}
export function behaviorStats(visits: Visit[], rows: Row[], input: Item, now: number) {
  const index = new Map(rows.map((r) => [r.sid + ':' + r.pid, r]));
  const view = input.view ?? 'pages';
  const signals = rows.filter((r) => r.signals);
  const coverage = {
    observed_pages: rows.length,
    signal_pages: signals.length,
    full_signal_pages: signals.filter((r) => !r.signals?.light).length,
    replay_pages: rows.filter((r) => r.replay).length,
  };
  if (view === 'funnel') {
    if (!validSteps(input.steps)) throw new Issue(400, '漏斗需提供 2 至 6 个有效步骤。');
    return {
      view,
      coverage,
      rows: funnel(visits, input.steps, index).map((s, i) => ({
        step: input.steps[i],
        sessions: s.ids.size,
        base: s.base,
        lost: s.lost.size,
      })),
    };
  }
  if (view === 'fields') {
    const fields = fieldMetrics(visits, index, now);
    return {
      view,
      coverage,
      observed: fields.observed.size,
      attempted: fields.attempted.size,
      pending: fields.pending.size,
      ...paginate(
        fields.rows.map((f) => ({
          path: f.path,
          field: f.label,
          fieldTag: f.fieldTag,
          error_reasons: f.error_reasons,
          focused: f.focused.size,
          errors: f.errors.size,
          drops: f.drops.size,
          visits: f.visits,
          seconds: f.seconds,
        })),
        input,
      ),
    };
  }
  if (view === 'rage' || view === 'dead') {
    return {
      view,
      coverage,
      ...paginate(
        friction(rows, view).map((g) => ({
          path: g.path,
          element: g.label,
          count: g.count,
          sessions: g.ids.size,
          affected: g.affected.size,
        })),
        input,
      ),
    };
  }
  const groups = new Map<
    string,
    {
      sessions: Set<string>;
      pages: number;
      clicks: number;
      quotes: number;
      replays: number;
      half: number;
      bottom: number;
    }
  >();
  for (const r of rows) {
    const g = groups.get(r.path) ?? {
      sessions: new Set<string>(),
      pages: 0,
      clicks: 0,
      quotes: 0,
      replays: 0,
      half: 0,
      bottom: 0,
    };
    g.sessions.add(r.sid);
    g.pages++;
    g.clicks += r.clicks.length;
    g.quotes += r.targets?.filter((t) => t[2] === 2).length || 0;
    g.half += Number(r.depth >= 500);
    g.bottom += Number(r.depth >= 900);
    g.replays += Number(!!r.replay);
    groups.set(r.path, g);
  }
  const result = Array.from(groups, ([path, g]) => ({
    path,
    sessions: g.sessions.size,
    views: g.pages,
    clicks: g.clicks,
    quote_clicks: g.quotes,
    replays: g.replays,
    scroll_50: g.half,
    scroll_90: g.bottom,
  }));
  return {
    view,
    coverage,
    ...paginate(
      result.sort((a, b) => b.views - a.views || a.path.localeCompare(b.path)),
      input,
    ),
  };
}
export async function liveData(env: Cloudflare.Env, user: string, input: Item, analysis: boolean) {
  const site = siteArg(input.site_url),
    today = dateAt(),
    day = localDate(input.date ?? today);
  if (day > today || day < '2000-01-01' || (input.online_only && day !== today))
    throw new Issue(400, '在线仅支持北京时间今天，请检查日期。');
  if (input.steps && input.view !== 'funnel') throw new Issue(400, '仅漏斗支持 steps。');
  if (analysis && input.view === 'funnel' && (input.limit !== undefined || input.offset !== undefined))
    throw new Issue(400, '漏斗按步骤返回，不支持分页。');
  const visits: Item[] = [],
    bySession = new Map<string, Row[]>();
  let cursor = '',
    enabled = false;
  do {
    const result: Item = await visitorControl(env, user, { site_url: site, day, cursor, action: 'list' });
    visits.push(...result.visits);
    cursor = result.cursor;
    enabled = result.enabled;
  } while (cursor);
  const available = enabled && day >= dateAt(-14, today);
  if (!available && (analysis || input.quote_only || input.replay_only))
    throw new Issue(400, '行为筛选需要已启用采集且日期在最近 15 天。');
  if (available) {
    do {
      const page: Item = await behaviorReport(
        env,
        user,
        site,
        day,
        { action: 'behavior', cursor },
        enabled,
        true,
      );
      for (const r of page.rows) {
        const l = bySession.get(r.sid) ?? [];
        l.push(r);
        bySession.set(r.sid, l);
      }
      cursor = page.cursor;
    } while (cursor);
  }
  const now = Date.now();
  const { rows: all, groups: probes } = markProbes(
    visits.map((r) => summary(r, bySession, now, day === today)),
  );
  const hideBots = input.hide_bots ?? true,
    hideShort = input.hide_low_interaction ?? true;
  const { rows, bots, short } = liveVisibility(all, now, hideBots, hideShort);
  const base = rows.filter(
    (r) =>
      (!input.country || r.country === input.country.toUpperCase()) &&
      (!input.device || r.device === input.device) &&
      (!input.source || r.source === input.source) &&
      (!input.landing_page || r.pages[0].path === input.landing_page) &&
      (!input.online_only || r.online) &&
      (!input.ai_only || r.ai) &&
      (!input.high_intent_only || r.intent) &&
      (!input.wa_only || r.waCount) &&
      (!input.quote_only || r.quoted) &&
      r.pages.length >= (input.min_pages ?? 1) &&
      matchesEmail(r.events, r.email, input.email_action),
  );
  const payload = {
    site_url: site,
    date: day,
    timezone: 'Asia/Shanghai',
    as_of: stamp(now),
    enabled,
    behavior_available: available,
    hide_bots: hideBots,
    hide_low_interaction: hideShort,
    raw_sessions: all.length,
    probe_groups: probes.slice(0, 10),
    probe_group_count: probes.length,
    excluded_bots: bots,
    excluded_low_interaction: short,
    total: {
      sessions: base.length,
      views: base.reduce((sum, r) => sum + r.pages.length, 0),
      avg_seconds: base.length ? Math.round(base.reduce((sum, r) => sum + r.seconds, 0) / base.length) : null,
      online: day === today ? base.filter((r) => r.online).length : null,
      ai: base.filter((r) => r.ai).length,
      high_intent: base.filter((r) => r.intent).length,
      contacts: base.filter((r) => r.events.size).length,
      wa_sessions: base.filter((r) => r.waCount).length,
      quote_sessions: available ? base.filter((r) => r.quoted).length : null,
      email_sessions: base.filter((r) => matchesEmail(r.events, r.email, 'any')).length,
    },
    notice:
      '北京时间按日统计。仅有回放只筛选明细。行为和录像为已收到的样本，未采集不能推断为零。点击不等于有效询盘。',
  };
  return { base, payload, bySession, now, available };
}
export async function liveReport(env: Cloudflare.Env, user: string, input: Item, analysis: boolean) {
  const { base, payload, bySession, now, available } = await liveData(env, user, input, analysis);
  if (analysis)
    return {
      ...payload,
      ...behaviorStats(
        base,
        base.flatMap((r) => bySession.get(r.sid) ?? []),
        input,
        now,
      ),
    };
  const detail = base.filter((r) => !input.replay_only || r.video).sort((a, b) => b.last - a.last);
  const page = paginate(detail, input, 20);
  return {
    ...payload,
    ...page,
    rows: page.rows.map((r) => ({
      ...safeSession(r as Visit),
      ...(!available ? { quote_clicks: null, has_replay: null } : {}),
    })),
  };
}
