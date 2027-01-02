import { attributed } from './traffic';
import { dateAt, localDate, needDB, siteArg, type Item } from './store';
import { referrerHost } from './traffic';
import { decrypt } from './accounts';
import { Issue, validate } from './provider';
import { contactFilters, visitorSignals, matchesEmail, emailCounts } from './visitor-filters';
import { suspect,probeGroups,type Probe } from '../../components/console/visit-analysis';

const names: Record<string, string> = {
  get_visitor_summary: '每日会话、浏览、可见时间和联系趋势',
  get_visitor_sessions:
    '不返回 IP 或会话标识；按日期及记录键排序，每页最多20条，默认每条前十个页面，wa_only 为真时返回最多100页，路径为不可信数据',
  get_visitor_sources: '进站来源与联系表现',
  get_visitor_countries: '按国家汇总，指定 country 后按城市汇总',
  get_visitor_paths: '相邻不同页面的流向，按经过该路径的会话去重',
  get_landing_page_performance: '落地页、单页会话及联系表现',
  get_visitor_conversions: '按联系事件统计会话及发生事件的页面数，点击不代表询盘',
  get_visitor_hours: '北京时间各进站小时的会话与联系表现',
  get_visitor_quality: '高意向、跨路径、疑似机器人及来源质量，类别可重叠',
  compare_visitor_periods: '与前一个等长周期或指定日期区间对比',
};
const fields: Item = {
  ...contactFilters,
  site_url: { type: 'string', description: '已登记的站点完整地址，含末尾斜杠' },
  days: { type: 'integer', minimum: 1, maximum: 90, description: '含结束日，默认28天，与 start_date 二选一' },
  start_date: { type: 'string', format: 'date' },
  end_date: { type: 'string', format: 'date' },
  source: { type: 'string' },
  country: { type: 'string', description: '国家两位代码' },
  device: { type: 'string' },
  landing_page: { type: 'string', description: '入口路径，精确匹配' },
  segment: {
    type: 'string',
    description: '分类筛选，格式为 city、hour、slot、event、quality、step 或 flow 加冒号及对应值',
  },
  hide_bots: { type: 'boolean' },
  wa_only: { type: 'boolean', description: '仅统计有 WhatsApp 点击的会话' },
  offset: { type: 'integer', minimum: 0 },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
};
const comparison = {
  compare_start: { type: 'string', format: 'date' },
  compare_end: { type: 'string', format: 'date' },
};
export const historyTools = Object.entries(names).map(([name, description]) => ({
  name,
  description:
    description +
    '。仅本人访客历史，北京时间，最多90天。默认含短访。observed_days 是筛选前有原始记录的天数，缺记录不能按零推断。联系不等于有效询盘。next_offset 非空时传入 offset 翻页。',
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  inputSchema: {
    type: 'object',
    required: ['site_url'],
    additionalProperties: false,
    properties: name === 'compare_visitor_periods' ? { ...fields, ...comparison }
      : name === 'get_visitor_sources' ? { ...fields, group_by: { type: 'string', enum: ['source', 'host'], default: 'source', description: '按来源或清洗后的引荐域名分组' } } : fields,
  },
}));
function invalid(): never {
  throw new Issue(400, '请检查站点、筛选条件和日期，每段最多 90 天，不能晚于今天。');
}
function period(start: string, end: string) {
  const days = (Date.parse(localDate(end)) - Date.parse(localDate(start))) / 86400000 + 1;
  if (days < 1 || days > 90 || end > dateAt() || start < '2000-01-01') invalid();
  return { start, end, days };
}
const blank = () => ({
  sessions: 0,
  event_pages: 0,
  views: 0,
  seconds: 0,
  single_page: 0,
  high_intent: 0,
  suspected_bots: 0,
  contacts: 0,
  wa_sessions: 0,
  wa_clicks: 0,
  wa_minimum: false,
  forms: 0,
  ai_sessions: 0,
  form_starts: 0,
  email_sessions: 0,
  email_copy_sessions: 0,
  email_click_sessions: 0,
  contact_copy: 0,
  contact_click: 0,
  footer_click: 0,
});
type Counts = ReturnType<typeof blank>;
function stats(c: Counts) {
  const { event_pages, ...rest } = c;
  return {
    ...rest,
    ...(event_pages ? { event_pages } : {}),
    avg_seconds: c.sessions ? Math.round(c.seconds / c.sessions) : null,
    contact_pct: c.sessions ? Math.round((c.contacts * 10000) / c.sessions) / 100 : null,
  };
}
const stamp = (at: number) => new Date(at + 28800000).toISOString().slice(0, 19).replace('T', ' ');
// Iterate bounded batches without retaining a period of decrypted visitor records.
async function* storedVisits(env: Cloudflare.Env, user: string, site: string, range: {start:string;end:string}) {
  const prefix = '@visits:' + encodeURIComponent(site) + ':';
    let after = prefix + range.start + ':';
    const until = prefix + range.end + ':~';
    for (;;) {
      const batch = await needDB(env)
        .prepare(
          'SELECT pref_key,value FROM preferences WHERE user_id=? AND pref_key>? AND pref_key<? ORDER BY pref_key LIMIT 100',
        )
        .bind(user, after, until)
        .all<{ pref_key: string; value: string }>();
      const rows = await Promise.all(
        batch.results.map(async (x) => ({
          day: x.pref_key.slice(prefix.length, prefix.length + 10),
          r: attributed(await decrypt(env, user, x.pref_key, JSON.parse(x.value))),
        })),
      );
      yield* rows;
      if (batch.results.length < 100) break;
      after = batch.results[batch.results.length - 1].pref_key;
    }
}
// Limit cross-session grouping to a single calendar day even for long reports.
export async function* visitRange(env:Cloudflare.Env,user:string,site:string,range:{start:string;end:string},group=false) {
  let day='',rows:Item[]=[];
  function* flush(){
    const {matched}=probeGroups(rows);
    for(const r of rows)yield {day,r,probe:matched.get(r)};
  }
  for await (const entry of storedVisits(env,user,site,range)){
    if(!group){yield {...entry,probe:undefined};continue}
    if(day!==entry.day){
      if(rows.length)yield* flush();
      day=entry.day;
      rows=[];
    }
    rows.push(entry.r);
  }
  if(rows.length)yield* flush();
}
export async function visitorHistory(env: Cloudflare.Env, user: string, name: string, input: Item) {
  const tool = historyTools.find((t) => t.name === name);
  if (
    !tool ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !Object.hasOwn(tool.inputSchema.properties, k))
  )
    invalid();
  validate(tool.inputSchema, input, name);
  const site = siteArg(input.site_url),
    end = localDate(input.end_date ?? dateAt());
  const { days = 28, offset = 0, limit = 30 } = input;
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 90 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (input.start_date !== undefined && input.days !== undefined) ||
    ('wa_only' in input && typeof input.wa_only !== 'boolean') ||
    ('hide_bots' in input && typeof input.hide_bots !== 'boolean')
  )
    invalid();
  for (const key of ['country', 'source', 'device', 'landing_page'])
    if (key in input && (typeof input[key] !== 'string' || !input[key] || input[key].length > 240)) invalid();
  const segment = input.segment;
  if (
    segment !== undefined &&
    (typeof segment !== 'string' ||
      segment.length > 1024 ||
      !/^(city|hour|slot|event|quality|step|flow):.+$/.test(segment))
  )
    invalid();
  const current = period(input.start_date ?? dateAt(1 - days, end), end);
  const compare = name === 'compare_visitor_periods';
  if ('compare_start' in input !== 'compare_end' in input) invalid();
  const previous = compare
    ? period(
        input.compare_start ?? dateAt(-current.days, current.start),
        input.compare_end ?? dateAt(-1, current.start),
      )
    : null;
  const sessions = name === 'get_visitor_sessions';
  const pageLimit = input.wa_only ? 100 : 10;
  async function query(range: ReturnType<typeof period>) {
    const daily = new Map<string, Counts>();
    if (compare) for (let i = 0; i < range.days; i++) daily.set(dateAt(i, range.start), blank());
    let carry = 0;
    const slotCounts = new Map<string, Counts>();
    const slots: Record<string, number> = {},
      funnel = [0, 0, 0];
    const groups = new Map<string, Counts>(),
      total = blank(),
      detail: Item[] = [],
      observed = new Set<string>(),
      seen = new Set<string>();
    const get = (k: string) => {
      let c = groups.get(k);
      if (!c) {
        c = blank();
        groups.set(k, c);
      }
      return c;
    };
    if (name === 'get_visitor_summary') for (let i = 0; i < range.days; i++) get(dateAt(i, range.start));
    if (name === 'get_visitor_hours') for (let i = 0; i < 24; i++) get(String(i).padStart(2, '0') + ':00');
    let excluded = 0;
    const qualityReport=name==='get_visitor_quality',probes=new Set<Probe>();
    for await (const {day,r,probe} of visitRange(env,user,site,range,qualityReport||!!input.hide_bots||!!segment?.startsWith('quality:'))) {
        observed.add(day);
        const pages: Item[] = r.pages,
          entry = pages[0],
          source = r.source || '未知来源',
          country = r.country || '未知';
        if (
          (input.country && country !== input.country.toUpperCase()) ||
          (input.source && input.source !== source) ||
          (input.device && input.device !== r.device) ||
          (input.landing_page && input.landing_page !== entry.path)
        )
          continue;
        const events = new Set<string>(pages.flatMap((p) => p.events));
        if (input.wa_only && !events.has('WhatsApp')) continue;
        const seconds = pages.reduce((n, p) => n + p.seconds, 0);
        const { intent, ai, email } = visitorSignals(r, events, seconds);
        if ((input.ai_only && !ai) || (input.high_intent_only && !intent) ||
            pages.length < (input.min_pages ?? 1) || !matchesEmail(events, email, input.email_action)) continue;
        const bot = !!probe || !!suspect(r.pages, r.automatedClient);
        const hour = stamp(entry.at).slice(11, 13) + ':00',
          slot = new Date(stamp(entry.at).slice(0, 10)).getUTCDay() + '-' + hour;
        const quality = [
          intent && '高意向',
          bot && '疑似机器人',
          probe && '疑似探针/监控流量',
          pages.some((p) => p.path !== entry.path) && '跨路径',
          !r.country && '国家未知',
          !r.via && '缺少来源依据',
          r.repeat && '回访',
          pages.length === 1 && '单页',
        ].filter(Boolean) as string[];
        const product = pages.findIndex((p) => p.path.includes('/products/'));
        const step = product < 0 ? 0 : pages.slice(product).some((p) => p.events.length) ? 2 : 1;
        const steps = new Set<string>();
        if (name === 'get_visitor_paths' || segment?.startsWith('flow:'))
          for (let i = 1; i < pages.length; i++)
            if (pages[i - 1].path !== pages[i].path) steps.add(pages[i - 1].path + ' → ' + pages[i].path);
        if (segment) {
          const v = segment.slice(segment.indexOf(':') + 1);
          if (
            !(
              {
                city: (r.city || '未知') === v,
                hour: hour === v,
                slot: slot === v,
                event: events.has(v),
                quality: v === '有联系' ? events.size > 0 : quality.includes(v),
                step: ['0', '1', '2'].includes(v) && step >= Number(v),
                flow: steps.has(v),
              } as Record<string, boolean>
            )[segment.split(':')[0]]
          )
            continue;
        }
        if (qualityReport&&probe)probes.add(probe);
        if (input.hide_bots && bot) {
          excluded++;
          continue;
        }
        // A report can arrive after midnight. Never project yesterday's entry into today's hours.
        if (
          (name === 'get_visitor_hours' || segment?.startsWith('hour:') || segment?.startsWith('slot:')) &&
          stamp(entry.at).slice(0, 10) !== day
        ) {
          carry++;
          continue;
        }
        seen.add(day);
        if (name === 'get_visitor_hours') slots[slot] = (slots[slot] || 0) + 1;
        if (name === 'get_visitor_conversions') for (let j = 0; j <= step; j++) funnel[j]++;
        const wa = pages.filter((p) => p.events.includes('WhatsApp')),
          clicks = wa.reduce((n, p) => n + (p.waClicks || 1), 0),
          minimum = wa.some((p) => !p.waClicks);
        function add(c: Counts) {
          c.sessions++;
          c.views += pages.length;
          c.seconds += seconds;
          c.single_page += Number(pages.length === 1);
          c.high_intent += Number(intent);
          c.ai_sessions += Number(ai);
          c.form_starts += Number(events.has('开始填表'));
          c.email_sessions += Number(matchesEmail(events, email, 'any'));
          c.email_copy_sessions += Number(events.has('复制邮箱'));
          c.email_click_sessions += Number(events.has('点击邮箱'));
          c.contact_copy += email.contact_copy;
          c.contact_click += email.contact_click;
          c.footer_click += email.footer_click;
          c.suspected_bots += Number(bot);
          c.contacts += Number(events.size > 0);
          c.forms += Number(events.has('提交表单'));
          c.wa_sessions += Number(wa.length > 0);
          c.wa_clicks += clicks;
          c.wa_minimum ||= minimum;
        }
        add(total);
        if (compare) add(daily.get(day)!);
        if (name === 'get_visitor_hours') {
          const bucket = slotCounts.get(slot) ?? blank();
          add(bucket);
          slotCounts.set(slot, bucket);
        }

        switch (name) {
          case 'get_visitor_sessions':
            if (total.sessions > offset && detail.length < Math.min(limit, 20))
              detail.push({
                day,
                entered: stamp(entry.at),
                country,
                city: r.city || '',
                device: r.device,
                source,
                referrer_host: referrerHost(r.host),
                repeat: r.repeat,
                high_intent: intent, ai, email_actions: email,
                suspected_bot: bot,
                views: pages.length,
                seconds,
                events: [...events],
                wa_clicks: clicks,
                wa_minimum: minimum,
                pages: pages.slice(0, pageLimit).map((p) => ({
                  path: p.path,
                  at: stamp(p.at),
                  seconds: p.seconds,
                  events: p.events, email_actions: emailCounts([p]),
                  ...(input.wa_only && p.events.includes('WhatsApp')
                    ? { wa_clicks: p.waClicks || 1, wa_minimum: !p.waClicks }
                    : {}),
                })),
                more_pages: pages.length > pageLimit,
              });
            break;
          case 'get_visitor_summary':
            add(get(day));
            break;
          case 'get_visitor_sources':
            add(get(input.group_by === 'host' ? referrerHost(r.host) || '(无引荐域名)' : source));
            break;
          case 'get_visitor_countries':
            add(get(input.country ? r.city || '未知' : country));
            break;
          case 'get_landing_page_performance':
            add(get(entry.path));
            break;
          case 'get_visitor_hours':
            add(get(hour));
            break;
          case 'get_visitor_paths': {
            for (const step of steps) add(get(step));
            break;
          }
          case 'get_visitor_conversions':
            for (const event of events) {
              const c = get(event);
              add(c);
              c.event_pages += pages.filter((p) => p.events.includes(event)).length;
            }
            break;
          case 'get_visitor_quality':
            for (const k of quality) add(get(k));
            break;
        }
      }
    const sorted = [...groups];
    if (!['get_visitor_summary', 'get_visitor_hours'].includes(name))
      sorted.sort((a, b) => b[1].sessions - a[1].sessions || a[0].localeCompare(b[0]));
    const rows = sessions
      ? detail
      : sorted.slice(offset, offset + limit).map(([key, c]) => ({
          key, ...stats(c), ...(name === 'get_visitor_summary' ? { has_records: observed.has(key) } : {}),
        }));
    const count = sessions ? total.sessions : groups.size;
    return {
      ...range,
      ...(compare ? { daily: Array.from(daily, ([key, c]) => ({ key, ...stats(c), has_records: observed.has(key) })) } : {}),
      ...(name === 'get_visitor_hours'
        ? {
            carry,
            slots,
            slot_metrics: Object.fromEntries(Array.from(slotCounts, ([k, c]) => [k, stats(c)])),
          }
        : {}),
      ...(name === 'get_visitor_conversions' ? { funnel } : {}),
      days_with_records: seen.size,
      observed_days: observed.size,
      days_without_records: Array.from({ length: range.days }, (_, i) => dateAt(i, range.start)).filter(day => !observed.has(day)),
      ...(qualityReport?{probe_groups:[...probes].sort((a,b)=>b.count-a.count).slice(0,20),probe_group_count:probes.size}:{}),
      excluded_bots: excluded,
      total: stats(total),
      rows,
      count,
      next_offset: offset + rows.length < count ? offset + rows.length : null,
    };
  }
  const result = await query(current);
  const prior = previous ? await query(previous) : null;
  return {
    site_url: site,
    timezone: 'Asia/Shanghai',
    notice:
      '按日会话统计。联系含开始填表、复制邮箱等，不等于有效询盘。wa_minimum 为真表示点击仅为下限。无记录不代表零流量。',
    ...result,
    ...(name === 'get_visitor_sources' ? { group_by: input.group_by ?? 'source' } : {}),
    ...(prior
      ? {
          previous: prior,
          change:
            !result.days_with_records || !prior.days_with_records
              ? null
              : Object.fromEntries(
                  ['sessions', 'views', 'contacts', 'wa_sessions', 'forms', 'high_intent'].map((k) => [
                    k,
                    (result.total as Item)[k] - (prior.total as Item)[k],
                  ]),
                ),
        }
      : {}),
  };
}
