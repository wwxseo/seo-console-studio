import { dateAt, type Item } from './store';
import { pagePath } from './ai-url';
import { visitRange } from './visitor-history';
import { organicArchive } from './ga-history';
import { referrerHost } from './traffic';
import { visitorSignals } from './visitor-filters';
import { liveData } from './live-reports';
import { joined } from './ai-reports';
import { suspect } from '../../components/console/visit-analysis';

type Env = Cloudflare.Env;
export const pct = (x: number, n: number) => (n ? +((100 * x) / n).toFixed(2) : null);
function clean(site: string, value: string) {
  try {
    return pagePath(site, value);
  } catch {
    return '';
  }
}
export async function organic(
  env: Env,
  user: string,
  site: string,
  path: string,
  start: string,
  end: string,
) {
  const rows: Item[] = [];
  let zone = '',
    covered = 0;
  for await (const day of organicArchive(env, user, site, start, end)) {
    covered++;
    zone = day.zone;
    for (const row of day.rows)
      if (clean(site, row.landingPage || row.name) === path) rows.push({ ...row, date: day.date });
  }
  if (!rows.length) return null;
  const sum = (k: string) =>
    rows.every((r) => Number.isFinite(r[k])) ? rows.reduce((n, r) => n + r[k], 0) : null;
  const sessions = sum('sessions'),
    engaged = sum('engagedSessions');
  const rate = sessions && engaged != null ? engaged / sessions : null;
  return {
    available: true,
    start,
    end,
    zone,
    covered,
    observed_days: new Set(rows.map((r) => r.date)).size,
    sessions,
    engagementRate: rate,
    bounceRate: rate == null ? null : 1 - rate,
    whatsapp_click: sum('whatsapp_click'),
    generate_lead: sum('generate_lead'),
    email_click: sum('email_click'),
    email_copy: sum('email_copy'),
  };
}
function traffic() {
  return {
    landing: 0,
    sessions: 0,
    engaged: 0,
    single: 0,
    cross: 0,
    seconds: 0,
    intent: 0,
    ai: 0,
    engaged_ai: 0,
    contacts: 0,
    wa: 0,
    email: 0,
    starts: 0,
    forms: 0,
    flow: 0,
    sources: new Map<string, { source: string; host: string; sessions: number; contacts: number }>(),
    countries: new Map<string, number>(),
    next: new Map<string, number>(),
  };
}
function top(g: Map<string, number>) {
  return [...g]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([key, sessions]) => ({ key, sessions }));
}
function inc(g: Map<string, number>, key: string) {
  g.set(key, (g.get(key) || 0) + 1);
}
export async function audience(
  env: Env,
  user: string,
  site: string,
  start: string,
  end: string,
  focus: string,
) {
  const groups = new Map<string, ReturnType<typeof traffic>>(),
    days = new Set<string>();
  for await (const { r, day, probe } of visitRange(env, user, site, { start, end }, true)) {
    days.add(day);
    const pages: Item[] = r.pages;
    if (probe || suspect(pages as any, r.automatedClient)) continue;
    const events = new Set<string>(pages.flatMap((p) => p.events)),
      seconds = pages.reduce((n, p) => n + p.seconds, 0);
    const { intent, ai } = visitorSignals(r, events, seconds);
    const paths = pages.map((p) => clean(site, p.path));
    const source = r.source || '未知来源',
      host = referrerHost(r.host);
    // One contribution per path per dated session. Only attribute onward flow after first view.
    for (const path of new Set(paths)) {
      if (!path || (focus && focus !== path)) continue;
      const first = paths.indexOf(path),
        rest = paths.slice(first + 1);
      const g = groups.get(path) ?? traffic();
      g.landing += Number(first === 0);
      g.sessions++;
      const visible = pages.reduce((n, p, i) => n + (paths[i] === path ? p.seconds : 0), 0);
      const engaged = visible >= 10 || rest.some((p) => p && p !== path) || pages[first].events.length > 0;
      g.engaged += Number(engaged);
      g.seconds += visible;
      g.single += Number(pages.length === 1);
      g.cross += Number(paths.some((p) => p && p !== path));
      g.intent += Number(intent);
      g.ai += Number(ai);
      g.engaged_ai += Number(ai && (intent || visible >= 60));
      g.contacts += Number(!!events.size);
      g.wa += Number(events.has('WhatsApp'));
      g.email += Number(events.has('点击邮箱') || events.has('复制邮箱'));
      g.starts += Number(events.has('开始填表'));
      g.forms += Number(events.has('提交表单'));
      g.flow += Number(engaged && rest.some((p) => /\/(products|collections)\//.test(p)));
      const key = source + '|' + host;
      const bucket = g.sources.get(key) ?? { source, host, sessions: 0, contacts: 0 };
      bucket.sessions++;
      bucket.contacts += Number(!!events.size);
      g.sources.set(key, bucket);
      const next = rest.find((p) => p && p !== path);
      if (next) inc(g.next, next);
      inc(g.countries, r.country || '未知');
      groups.set(path, g);
    }
  }
  return {
    paths: groups.keys(),
    covered: days.size,
    report(path: string) {
      const g = groups.get(path);
      if (!g) return null;
      const sources = [...g.sources.values()].sort((a, b) => b.sessions - a.sessions);
      return {
        available: true,
        start,
        end,
        covered: days.size,
        landing_sessions: g.landing,
        viewed_sessions: g.sessions,
        engaged_sessions: g.engaged,
        avg_seconds: Math.round(g.seconds / g.sessions),
        single_page_pct: pct(g.single, g.sessions),
        cross_path_pct: pct(g.cross, g.sessions),
        high_intent: g.intent,
        ai_sessions: g.ai,
        engaged_ai: g.engaged_ai,
        contacts: g.contacts,
        wa_sessions: g.wa,
        email_sessions: g.email,
        form_starts: g.starts,
        form_submits: g.forms,
        product_flow_pct: pct(g.flow, g.engaged),
        top_sources: sources.slice(0, 5),
        top_countries: top(g.countries),
        next_paths: top(g.next),
        referral: sources.find(
          (s) =>
            s.source === '外链推荐' &&
            s.host &&
            s.sessions >= 5 &&
            s.contacts >= 2 &&
            s.contacts / s.sessions >= 0.2,
        ),
      };
    },
  };
}
function samples() {
  return {
    views: 0,
    half: 0,
    deep: 0,
    quote: 0,
    tracked: 0,
    signals: 0,
    full: 0,
    fields: new Map<string, Item>(),
    rage: new Map<string, Item>(),
    dead: new Map<string, Item>(),
  };
}
export async function interactions(
  env: Env,
  user: string,
  site: string,
  days: number,
  end: string,
  focus: string,
) {
  const start = dateAt(1 - days, end),
    groups = new Map<string, ReturnType<typeof samples>>();
  let covered = 0;
  for (let i = 0; i < days; i++) {
    const live = await liveData(
      env,
      user,
      { site_url: site, date: dateAt(i, start), hide_low_interaction: false },
      false,
    );
    if (!live.available) continue;
    const { rows, fields } = joined(live);
    if (rows.length) covered++;
    for (const b of rows) {
      const path = clean(site, b.path);
      if (!path || (focus && path !== focus)) continue;
      const g = groups.get(path) ?? samples();
      g.views++;
      g.half += Number(b.depth >= 500);
      g.deep += Number(b.depth >= 900);
      g.tracked += Number(!!b.targets);
      g.quote += b.targets?.filter((t) => t[2] === 2).length ?? 0;
      if (b.signals) {
        g.signals++;
        g.full += Number(!b.signals.light);
        for (const kind of ['rage', 'dead'] as const) {
          for (const j of b.signals[kind]) {
            const t = b.targets?.[j];
            if (!t) continue;
            const key = [b.revision, b.device, t[0]].join(':');
            const x = g[kind].get(key) ?? {
              element: b.device + ' · ' + t[1],
              count: 0,
              ids: new Set<string>(),
            };
            x.count++;
            x.ids.add(i + ':' + b.sid);
            g[kind].set(key, x);
          }
        }
      }
      groups.set(path, g);
    }
    for (const f of fields.rows) {
      const [device, raw] = f.path.split(' · '),
        g = groups.get(clean(site, raw));
      if (!g) continue;
      const key = device + ' · ' + f.label;
      const x = g.fields.get(key) ?? {
        label: key,
        fieldTag: f.fieldTag,
        error_reasons: [],
        errors: 0,
        drops: 0,
        focused: 0,
      };
      x.error_reasons = [...new Set([...x.error_reasons, ...f.error_reasons])];
      x.errors += f.errors.size;
      x.drops += f.drops.size;
      x.focused += f.focused.size;
      g.fields.set(key, x);
    }
  }
  return {
    paths: groups.keys(),
    covered,
    report(path: string) {
      const g = groups.get(path);
      if (!g) return null;
      const topElements = (kind: 'rage' | 'dead') =>
        [...g[kind].values()]
          .map((x) => ({ element: x.element, count: x.count, sessions: x.ids.size }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5);
      return {
        available: true,
        start,
        end,
        covered,
        views: g.views,
        signal_pages: g.signals,
        full_signal_pages: g.full,
        scroll_50_pct: pct(g.half, g.views),
        scroll_90_pct: pct(g.deep, g.views),
        quote_clicks: g.tracked ? g.quote : null,
        rage: topElements('rage'),
        dead: topElements('dead'),
        fields: [...g.fields.values()]
          .filter((f) => f.drops || f.errors)
          .sort((a, b) => b.errors + b.drops - a.errors - a.drops)
          .slice(0, 5),
      };
    },
  };
}
