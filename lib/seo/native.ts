import { baseline } from './baseline';
import { Issue, runTool, writes } from './provider';
import { dateAt, read, type Item, localDate } from './store';
import { googleAnalytics, googleInspect } from './gsc';
import { boundSecret } from './connections';
import { localBook, writeRecord, notesFor } from './owned-records';
import { distribution } from './workspace';
import { span, summarize } from './warehouse';
import { queryRunner, latestDay, period, prior, archiveQuery, pctDelta, simpleReport } from './source-query';
import { rankWindows, rankReport, keywordReport, clusterReport } from './computed';
import { pageReports, countries, decayReport, migrationReport } from './page-reports';
import { metricForGroup } from './segments';
export { localInventory } from './owned-records';

async function updateRange(args: Item, latest: string) {
  let first = args.update_date,
    last = args.update_end;
  if (!first && args.update_name) {
    const result = await fetch('https://status.search.google.com/incidents.json', {
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    if (!result.ok) throw new Issue(502, 'Google 更新日志暂不可用，请指定日期。');
    const row = ((await result.json()) as Item[]).find(
      (i) =>
        i.service_name === 'Ranking' && i.external_desc?.toLowerCase() === args.update_name.toLowerCase(),
    );
    first = row?.begin?.slice(0, 10);
    last = row?.end?.slice(0, 10);
  }
  if (!first) throw new Issue(400, '请指定有效的更新时间。');
  first = localDate(first);
  last = localDate(last || first);
  const days = Math.min(14, span(last, latest) - 1);
  if (days < 1 || first > last) throw new Issue(409, '更新后还没有可分析的日期。');
  return { a: period(days, dateAt(days, last)), b: period(days, dateAt(-1, first)), first, last };
}
const sum = (list: Item[], k: string) => list.reduce((s, r) => s + Number(r[k] || 0), 0);
async function multi(env: Cloudflare.Env, id: string, name: string, args: Item, known: string[]) {
  const channel = args.search_type || 'web';
  const tagged = args.tag
    ? (await runTool(env, 'list_sites', { tag: args.tag })).sites.map((s: Item) => s.site_url)
    : known;
  let sites = known.filter((x) => tagged.includes(x) && (!args.site_urls || args.site_urls.includes(x)));
  if (name === 'get_portfolio_notes') return notesFor(env, id, sites, args, true);
  const totalSites = sites.length,
    failed: string[] = [],
    out: Item[] = [],
    flat: Item[] = [];
  sites = sites.slice(0, name === 'get_portfolio_decay_overview' ? Math.min(args.max_sites || 10, 12) : 40);
  const update = args.update_name || args.update_date ? await updateRange(args, dateAt(-2)) : null;
  const days = update ? span(update.a.start, update.a.end) : args.days || 28;
  for (const site of sites) {
    const auth = await boundSecret(env, id, site, 'gsc'),
      end = auth ? dateAt(-2) : await latestDay(env, id, site, channel);
    const q = queryRunner(env, id, site, channel, auth);
    const a = update?.a || period(days, end),
      b = update?.b || prior(a);
    try {
      if (name === 'get_portfolio_summary') {
        const [p, r] = await Promise.all([q.read(['date'], a, 500), q.optional(['date'], b, 500)]),
          v = summarize(p),
          u = summarize(r);
        const both = p.length > 0 && r.length > 0;
        out.push({
          site_url: site,
          has_data: !!p.length,
          current_period: a,
          previous_period: b,
          current_clicks: v.clicks,
          previous_clicks: r.length ? u.clicks : null,
          clicks_delta: both ? v.clicks - u.clicks : null,
          clicks_change_pct: both ? pctDelta(v.clicks, u.clicks) : null,
          current_impressions: v.impressions,
          previous_impressions: r.length ? u.impressions : null,
          impressions_delta: both ? v.impressions - u.impressions : null,
          impressions_change_pct: both ? pctDelta(v.impressions, u.impressions) : null,
          observed_days: p.length, previous_observed_days: r.length,
          partial: p.length < days || r.length < days,
        });
      } else if (name === 'get_portfolio_rank_tracking') {
        const reg = await localBook(env, id, site);
        const z = await rankReport(q, a, b, reg.words, { limit: 5000 });
        const all = z.keywords as Item[],
          active = all.filter((x) => x.impressions);
        out.push({
          site_url: site,
          window: a,
          tracked_keywords: reg.words.length,
          with_impressions: active.length,
          avg_position: summarize(active).position,
          improved: active.filter((x) => x.position_change < 0).length,
          declined: active.filter((x) => x.position_change > 0).length,
          url_changed: active.filter((x) => x.page && x.prev_page && x.page !== x.prev_page).length,
          truncated: !!q.info.truncated,
        });
        flat.push(...all.map(({ trend, ...v }) => ({ ...v, site_url: site })));
      } else {
        const r = await decayReport(q, end, args, new Set()),
          pages = r.declining_pages;
        out.push({
          site_url: site,
          first_month: r.months_analyzed[0],
          last_month: r.months_analyzed.at(-1),
          decaying_pages: r.total_decay_count,
          lost_clicks: r.total_clicks_lost,
          top_page: r.top_page,
          top_page_clicks_lost: r.top_page_clicks_lost,
        });
        flat.push(
          ...pages.map((x) => ({
            ...x,
            site_url: site,
            clicks_lost: -x.delta_clicks,
            drop_pct: x.delta_pct == null ? null : -x.delta_pct,
          })),
        );
      }
    } catch (e) {
      if (!(e instanceof Issue) || e.status !== 409) throw e;
      failed.push(site);
      if (name === 'get_portfolio_summary')
        out.push({ site_url: site, has_data: false, current_period: a, previous_period: b });
    }
  }
  const common = {
    search_type: channel,
    days,
    source: 'independent',
    unavailable_sites: failed,
    truncated: totalSites > sites.length || failed.length > 0,
  };
  if (name === 'get_portfolio_rank_tracking') {
    const totals: Item = {
      sites_in_scope: totalSites,
      sites_with_keywords: out.filter((x) => x.tracked_keywords).length,
      distribution: distribution(flat),
    };
    for (const k of ['tracked_keywords', 'with_impressions', 'improved', 'declined', 'url_changed'])
      totals[k] = sum(out, k);
    const limit = args.limit || 20;
    return {
      ...common,
      totals,
      sites: out,
      top_declined: flat
        .filter((x) => x.position_change > 0)
        .sort((a, b) => b.position_change - a.position_change)
        .slice(0, limit),
      top_improved: flat
        .filter((x) => x.position_change < 0)
        .sort((a, b) => a.position_change - b.position_change)
        .slice(0, limit),
      url_changed_keywords: flat
        .filter((x) => x.page && x.prev_page && x.page !== x.prev_page)
        .slice(0, limit),
    };
  }
  if (name === 'get_portfolio_decay_overview')
    return {
      ...common,
      months: args.months || 3,
      min_first_clicks: args.min_first_clicks ?? 5,
      totals: {
        sites_in_scope: totalSites,
        sites_evaluated: out.length,
        sites_truncated: totalSites - out.length,
        sites_with_decay: out.filter((x) => x.decaying_pages).length,
        total_decaying_pages: sum(out, 'decaying_pages'),
        total_lost_clicks: sum(out, 'lost_clicks'),
      },
      sites: out,
      top_decaying_pages: flat.sort((a, b) => b.clicks_lost - a.clicks_lost).slice(0, args.top_pages || 20),
    };
  const sort_by = args.sort_by || 'clicks_delta',
    order = args.order || (sort_by === 'clicks' ? 'desc' : 'asc'),
    field =
      sort_by === 'clicks_pct'
        ? 'clicks_change_pct'
        : sort_by === 'clicks'
          ? 'current_clicks'
          : 'clicks_delta';
  const totals: Item = {
    sites_up: out.filter((t) => t.clicks_delta > 0).length,
    sites_down: out.filter((t) => t.clicks_delta < 0).length,
    sites_flat: out.filter((t) => t.clicks_delta === 0).length,
    sites_no_data: out.filter((t) => !t.has_data).length,
  };
  for (const k of ['clicks', 'impressions']) {
    const comparable = out.filter((x) => x[k + '_delta'] != null);
    const x = sum(comparable, 'current_' + k),
      y = sum(comparable, 'previous_' + k);
    totals['current_' + k] = sum(out, 'current_' + k);
    totals['previous_' + k] = y;
    totals[k + '_delta'] = x - y;
    totals[k + '_change_pct'] = pctDelta(x, y);
  }
  out.sort((a, b) =>
    a[field] == null
      ? b[field] == null
        ? 0
        : 1
      : b[field] == null
        ? -1
        : (a[field] - b[field]) * (order === 'asc' ? 1 : -1),
  );
  return {
    ...common,
    mode: update ? 'update' : 'period',
    sort_by,
    order,
    update: update
      ? {
          start: update.first,
          end: update.last,
          before_period: update.b,
          after_period: update.a,
          compare_days: days,
        }
      : null,
    total_accessible_sites: known.length,
    evaluated_sites: out.length,
    comparable_sites: out.filter(r => r.has_data && !r.partial).length,
    totals,
    sites: out.slice(0, args.limit || 50),
    truncated: common.truncated || out.length > (args.limit || 50),
  };
}

export async function resolveNative(
  env: Cloudflare.Env,
  id: string,
  name: string,
  args: Item,
  auth: Item | null,
  known: string[],
  receipt?: string,
  asOf?: string,
): Promise<any> {
  const site = args.site_url,
    channel = args.search_type || 'web';
  if (writes.has(name)) return writeRecord(env, id, name, args, receipt);
  if (name.startsWith('get_portfolio_')) return multi(env, id, name, args, known);
  if (name === 'get_notes') return notesFor(env, id, [site], args);
  if (name === 'query_gsc') return auth ? googleAnalytics(auth, args) : archiveQuery(env, id, args);
  if (name === 'inspect_urls') {
    if (!auth) throw new Issue(409, '实时检查需要 Google 只读权限，请在数据连接中授权。');
    return googleInspect(auth, args);
  }
  const end = asOf || (auth ? dateAt(-2) : await latestDay(env, id, site, channel));
  const q = queryRunner(env, id, site, channel, auth);
  const win = name === 'get_core_update_impact' ? await updateRange(args, end) : null;
  const a =
      win?.a ||
      period(
        args.days ||
          (name === 'get_site_sparkline'
            ? 91
            : [
                  'get_cannibalization',
                  'get_page_detail',
                  'get_query_detail',
                  'get_striking_distance',
                  'get_new_pages',
                  'get_rank_tracking',
                ].includes(name)
              ? 90
              : 28),
        end,
      ),
    b = win?.b || prior(a);
  const common = { site_url: site, search_type: channel, source: auth ? 'google' : 'history' };
  const urls = async () => new Set<string>((await read<string[]>(env, id, '@map-queue:' + site, [])).value);
  let data: Item;
  switch (name) {
    case 'get_dashboard':
    case 'get_site_sparkline':
      data = await simpleReport(
        q,
        name,
        a,
        b,
        args.limit || 20,
        args,
        args.sitemap_only ? await urls() : new Set(),
      );
      break;
    case 'get_query_changes':
    case 'get_query_counting':
    case 'get_page_detail':
    case 'get_query_detail':
      data = await keywordReport(q, a, b, name, args, args.sitemap_only ? await urls() : new Set());
      break;
    case 'get_cannibalization':
    case 'get_new_pages':
    case 'get_striking_distance':
    case 'get_core_update_impact':
      data = await pageReports(q, a, b, name, args, args.sitemap_only ? await urls() : new Set());
      break;
    case 'get_international_seo':
      data = await countries(q, a, b);
      break;
    case 'get_decay_map': {
      const history = args.sitemap_only === false ? null : await baseline(env, { kind: 'history', site });
      const paths = new Set<string>((history?.rows || []).map((r: string[]) => r[0]));
      data = await decayReport(q, end, args, paths, true);
      break;
    }
    case 'get_migration_compare': {
      const old = args.old_site || site;
      if (old !== site && !known.includes(old)) throw new Issue(403, '请先登记旧站点并授权。');
      const credential = old === site ? auth : await boundSecret(env, id, old, 'gsc');
      data = await migrationReport(q, queryRunner(env, id, old, channel, credential), end, args);
      break;
    }
    case 'get_rank_tracking': {
      const book = await localBook(env, id, site);
      if (args.insights) {
        const win = await rankWindows(q, args, asOf || (auth ? dateAt(-1) : end));
        data = await rankReport(q, win.current, win.previous, book.words, args, book.topics);
        data.latest_final = win.latest;
      } else data = await rankReport(q, a, b, book.words, args);
      break;
    }
    case 'get_topic_clusters':
      data = await clusterReport(q, a, b, (await localBook(env, id, site)).topics, args);
      break;
    case 'get_segment_trends': {
      const list = (await localBook(env, id, site)).groups;
      const selected = list.filter(
        (g) =>
          !args.groups?.length ||
          args.groups.some((s: string) =>
            [String(g.id).toLowerCase(), String(g.name).toLowerCase()].includes(s.toLowerCase()),
          ),
      );
      const groups = [];
      for (const g of selected.slice(0, 10)) {
        try {
          groups.push(await metricForGroup(env, id, site, g, a, b, channel, !!args.include_daily));
        } catch (e) {
          if (e instanceof Issue && e.status === 429) throw e;
          groups.push({ ...g, error: e instanceof Issue ? e.message : '暂时无法读取' });
        }
      }
      data = {
        days: span(a.start, a.end),
        current_period: a,
        previous_period: b,
        total_presets: list.length,
        groups,
      };
      break;
    }
    default:
      throw new Issue(409, '此功能要求先在数据中心配置相应来源。');
  }
  return {
    ...common,
    ...data,
    truncated: !!data.truncated || q.info.truncated,
    ...(q.info.unavailable.length ? { partial_failure: q.info.unavailable } : {}),
  };
}
