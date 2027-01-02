import { dateAt, needDB, type Item } from './store';
import { visitRange } from './visitor-history';
import { gaRead } from './ga';
import { organicArchive } from './ga-history';
import { aggregateRows } from './ga-model';
import { horizons } from './review-model';
import { pagePath } from './ai-url';
import { suspect } from '../../components/console/visit-analysis';

function local(site: string, path: string) {
  try {
    return pagePath(site, path);
  } catch {
    return '';
  }
}
// All consumers share daily aggregates. Only paths in this page of notes are held in memory.
export async function reviewContext(
  env: Cloudflare.Env,
  user: string,
  site: string,
  notes: Item[],
  today: string,
  requested: number | undefined,
  warnings: string[],
) {
  const out = new Map<number, Item>(),
    keys = new Set<string>(),
    dates = new Set<string>();
  const jobs = notes.flatMap((n) => {
    const d = requested || n.d || horizons.filter((h) => dateAt(h, n.date) < today).pop();
    const target: Item = { ga4_before_after: null, visitor_before_after: null, comparison_window: null };
    out.set(n.id, target);
    if (!d || dateAt(d, n.date) >= today) return [];
    const paths: string[] =
      n.scope === 'specific'
        ? [...new Set<string>((n.page_urls || []).map((s: string) => local(site, s)))]
        : ['*'];
    if (paths.includes('') || !paths.length) return [];
    const before = Array.from({ length: d }, (_, i) => dateAt(i - d, n.date)),
      after = Array.from({ length: d }, (_, i) => dateAt(i + 1, n.date));
    target.comparison_window = {
      days: d,
      before: [before[0], before[d - 1]],
      after: [after[0], after[d - 1]],
    };
    for (const p of paths) keys.add(p);
    for (const day of [...before, ...after]) dates.add(day);
    return [{ target, paths, before, after }];
  });
  if (!jobs.length) return out;
  const sorted = Array.from(dates).sort(),
    end = sorted.at(-1)!,
    start = sorted[0];
  if (dateAt(479, start) < end) {
    warnings.push('笔记跨度超过 480 天，请按 note_id 查询三源对比。');
    return out;
  }
  const ga = new Map<string, Item[]>(),
    visits = new Map<string, Item>();
  function keep(day: string, path: string, r: Item) {
    const k = day + path;
    if (!ga.has(k)) ga.set(k, []);
    ga.get(k)!.push(r);
  }
  let zone = '';
  if (keys.has('*'))
    try {
      const totals = await gaRead(env, user, {
        site_url: site,
        view: 'archive',
        start_date: start,
        end_date: end,
      });
      zone = totals.zone;
      for (const r of totals.rows) keep(r.date, '*', r);
    } catch {
      warnings.push('GA4 全站归档不可用。');
    }
  if ([...keys].some((k) => k !== '*'))
    try {
      for await (const day of organicArchive(env, user, site, start, end)) {
        zone = day.zone;
        for (const r of day.rows) {
          const p = local(site, r.landingPage || r.name);
          if (keys.has(p)) keep(day.date, p, r);
        }
      }
    } catch {
      warnings.push('GA4 自然落地页归档不可用。');
    }
  try {
    const prefix = '@visits:' + encodeURIComponent(site) + ':';
    const counts = await needDB(env)
      .prepare(
        'SELECT substr(pref_key,?,10) AS day,count(*) AS n FROM preferences WHERE user_id=? AND pref_key>? AND pref_key<? GROUP BY 1 ORDER BY 1 DESC',
      )
      .bind(prefix.length + 1, user, prefix + start + ':', prefix + end + ':~')
      .all<{ day: string; n: number }>();
    let remaining = 30000;
    const ranges: { start: string; end: string }[] = [];
    for (const { day, n } of counts.results) {
      if (!dates.has(day)) continue;
      if (n > remaining) {
        warnings.push('访客样本超过单次读取上限，可按 note_id 或更短窗口查询。');
        break;
      }
      remaining -= n;
      const last = ranges.at(-1);
      if (last && dateAt(1, day) === last.start) last.start = day;
      else if (ranges.length < 24) ranges.push({ start: day, end: day });
      else {
        warnings.push('访客归档不连续，请按笔记查询。');
        break;
      }
    }
    for (const range of ranges)
      for await (const { r, day, probe } of visitRange(env, user, site, range, true)) {
        if (probe || !r.pages.length || suspect(r.pages, r.automatedClient)) continue;
        const paths = r.pages.map((p: Item) => local(site, p.path));
        const events = new Set(r.pages.flatMap((p: Item) => p.events));
        for (const p of ['*', paths[0]]) {
          if (!keys.has(p)) continue;
          const k = day + p;
          const v = visits.get(k) ?? { sessions: 0, seconds: 0, cross: 0, contact: 0, wa: 0 };
          v.sessions++;
          v.seconds += r.pages.reduce((n: number, r: Item) => n + r.seconds, 0);
          v.cross += Number(new Set(paths.filter(Boolean)).size > 1);
          v.contact += Number(events.size > 0);
          v.wa += Number(events.has('WhatsApp'));
          visits.set(k, v);
        }
      }
  } catch {
    visits.clear();
    warnings.push('访客历史读取失败。');
  }
  for (const { paths, target, before, after } of jobs) {
    function summarize(days: string[], isGA: boolean) {
      const ids = days.flatMap((day) => paths.map((p) => day + p));
      if (isGA) {
        if (!ids.every((k) => ga.has(k))) return null;
        const { sessions, engagementRate, whatsapp_click, form_start, form_submit } = aggregateRows(
          ids.flatMap((k) => ga.get(k)!),
        );
        return { sessions, engagementRate, whatsapp_click, form_start, form_submit };
      }
      if (!ids.every((k) => visits.has(k))) return null;
      const sum = (key: string) => ids.reduce((n, k) => n + visits.get(k)![key], 0);
      const sessions = sum('sessions');
      return {
        sessions,
        avg_seconds: sum('seconds') / sessions,
        cross_path_rate: sum('cross') / sessions,
        contact_rate: sum('contact') / sessions,
        wa_sessions: sum('wa'),
      };
    }
    for (const isGA of [true, false]) {
      const a = summarize(before, isGA),
        b = summarize(after, isGA);
      if (a && b)
        target[isGA ? 'ga4_before_after' : 'visitor_before_after'] = {
          zone: isGA ? zone : 'Asia/Shanghai',
          scope: paths[0] === '*' ? 'all' : isGA ? 'google_organic_landing' : 'landing',
          before: a,
          after: b,
        };
    }
  }
  if (jobs.some((j) => !j.target.ga4_before_after || !j.target.visitor_before_after))
    warnings.push(
      '部分窗口缺少完整日期或落地页记录，缺失来源保持为空。各来源按各自时区统计，排除变更日，联系不等于询盘。',
    );
  return out;
}
