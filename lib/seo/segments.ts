import { check, Issue, runTool } from './provider';
import { read, dateAt, type Item } from './store';
import { webmasterRead } from './connections';

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
function summarize(rows: Item[]) {
  let clicks = 0,
    impressions = 0,
    weighted = 0,
    weight = 0;
  for (const r of rows) {
    clicks += r.clicks || 0;
    impressions += r.impressions || 0;
    if (r.position != null && r.impressions) {
      weighted += r.impressions * r.position;
      weight += r.impressions;
    }
  }
  return {
    clicks,
    impressions,
    position: weight ? round(weighted / weight) : null,
    ctr: impressions ? round((100 * clicks) / impressions, 2) : null,
  };
}
const delta = (a: number, b: number) => (b ? round((a / b - 1) * 100) : null);
export async function metricForGroup(
  env: Cloudflare.Env,
  user: string,
  site: string,
  group: Item,
  current: Item,
  previous: Item | undefined,
  search: string,
  detail: boolean,
) {
  const filters = [group, ...(group.more_conditions || [])].map(({ dimension, operator, expression }) => ({
    dimension,
    operator,
    expression,
  }));
  const q: Item = {
    site_url: site,
    search_type: search,
    dimensions: ['date'],
    row_limit: 500,
    dimension_filter_groups: [{ filters }],
  };
  const byDate = async (range: Item) => {
    if (!range?.start || !range?.end) return new Map<string, Item>();
    const args = { ...q, start_date: range.start, end_date: range.end };
    const result =
      (await webmasterRead(env, user, 'query_gsc', args)) ?? (await runTool(env, 'query_gsc', args));
    return new Map<string, Item>((result.rows || []).map((r: Item) => [r.date, r]));
  };
  const [left, right] = await Promise.all([
    byDate(current),
    previous ? byDate(previous) : new Map<string, Item>(),
  ]);
  const a = summarize([...left.values()]),
    b = summarize([...right.values()]);
  const result: Item = {
    ...group,
    local: true,
    ...a,
    prev_clicks: previous ? b.clicks : null,
    prev_impressions: previous ? b.impressions : null,
    prev_ctr: b.ctr,
    prev_position: b.position,
    click_change_pct: delta(a.clicks, b.clicks),
    impression_change_pct: delta(a.impressions, b.impressions),
    position_change: a.position != null && b.position != null ? round(a.position - b.position) : null,
  };
  if (detail) {
    result.daily = [];
    for (let i = 0; i < 480; i++) {
      const date = dateAt(i, current.start);
      if (date > current.end) break;
      const prev = previous?.start ? dateAt(i, previous.start) : '';
      const hasPrev = !!prev && prev <= previous?.end;
      const row = left.get(date),
        other = right.get(prev);
      result.daily.push({
        date,
        clicks: row?.clicks || 0,
        impressions: row?.impressions || 0,
        prev_date: hasPrev ? prev : null,
        prev_clicks: hasPrev ? other?.clicks || 0 : null,
        prev_impressions: hasPrev ? other?.impressions || 0 : null,
      });
    }
  }
  return result;
}
export async function editedSegments(env: Cloudflare.Env, user: string, args: Item) {
  check('get_segment_trends', args);
  const local = (await read<Item[]>(env, user, 'groups:' + args.site_url, [])).value;
  if (!local?.length) return null;
  const terms = (args.groups || []).map((n: string) => n.toLowerCase());
  const matches = (g: Item) =>
    !terms.length ||
    terms.includes(String(g.name || '').toLowerCase()) ||
    terms.includes(String(g.id || '').toLowerCase());
  const active = local.filter((g) => !g.hidden && matches(g));
  // A site-defined name is not part of the upstream catalog.
  const remoteTerms = terms.filter(
    (t: string) => !local.some((g) => [g.id, g.name].some((x) => String(x).toLowerCase() === t)),
  );
  const upstream = { ...args };
  if (remoteTerms.length) upstream.groups = remoteTerms;
  else delete upstream.groups;
  const base = await runTool(env, 'get_segment_trends', upstream);
  const native: Item[] = base.groups || [];
  const retained = native.filter((g) => matches(g) && !local.some((l) => l.id === g.id));
  const added: Item[] = [];
  const days = args.days || 28,
    current = base.current_period || { start: dateAt(-days - 1), end: dateAt(-2) };
  const preceding =
    base.previous_period ||
    (days <= 240 ? { start: dateAt(-days, current.start), end: dateAt(-1, current.start) } : undefined);
  for (let offset = 0; offset < Math.min(active.length, 10); offset += 2) {
    added.push(
      ...(await Promise.all(
        active.slice(offset, offset + 2).map(async (item) => {
          try {
            return await metricForGroup(
              env,
              user,
              args.site_url,
              item,
              current,
              preceding,
              args.search_type || 'web',
              !!args.include_daily,
            );
          } catch (err) {
            // Keep the other groups available and never turn a failure into a zero.
            return {
              ...item,
              local: true,
              error: err instanceof Issue ? err.message : '暂时无法读取该分组。',
            };
          }
        }),
      )),
    );
  }
  const groups = [...retained, ...added];
  const hidden = local.filter((g) => g.hidden && g.provider).length,
    extra = local.filter((g) => !g.provider && !g.hidden).length;
  return {
    ...base,
    groups,
    total_presets: Math.max(groups.length, (base.total_presets ?? native.length) - hidden + extra),
    ...(active.length > added.length ? { truncated: true } : {}),
  };
}
