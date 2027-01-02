import { diagnoseSite } from './ai-diagnostics';
import { dateAt, localDate, siteArg, type Item } from './store';
import { validate, Issue } from './provider';
import { registry } from './source-router';
import { indexNow } from './indexnow';
import { history } from './detail-archive';
import { yandexSearch } from './yandex-search';
import { validateRange } from './warehouse';
import { botList } from './cloud-data';
import { connections } from './connections';
import { records, indexControl } from './coverage';
import { baseline } from './baseline';
import { preference } from './preferences';
import { healthFlags, indexGroup } from './inspection';
import { contactFilters } from './visitor-filters';
import { liveReport, paginate } from './live-reports';
import { actions as categories } from './review-model';
import { noteReviews, frictionSessions, digest } from './ai-reports';
import { actions } from '../../components/console/behavior-stats';

const str = { type: 'string', minLength: 1, maxLength: 300 },
  date = { type: 'string', format: 'date' },
  flag = { type: 'boolean' };
const choice = (...values: string[]) => ({ type: 'string', enum: values });
const offset = { type: 'integer', minimum: 0, maximum: 500000 },
  page = { offset, limit: { type: 'integer', minimum: 1, maximum: 100 } };
const range = {
  days: { type: 'integer', minimum: 1, maximum: 90, description: '默认28天，含结束日，默认截至前天' },
  end_date: date,
};
const archive = {
  ...range,
  ...page,
  dimension: choice('QUERY', 'URL'),
  focus: { ...str, maxLength: 2048, description: '精确指定词或网址，附时间序列' },
  compare: { ...flag, description: '与上个等长周期对比，默认关闭' },
};
const live = {
  date: { ...date, description: '北京时间，默认今天' },
  country: { ...str, description: '国家两位代码' },
  source: str,
  device: str,
  landing_page: { ...str, maxLength: 2048 },
  ...contactFilters,
  online_only: { ...flag, description: '今天近120秒有上报' },
  hide_bots: { ...flag, default: true },
  hide_low_interaction: { ...flag, default: true },
  wa_only: flag,
  quote_only: flag,
};
function report(name: string, description: string, fields: Item = {}, external = false) {
  return {
    name,
    description,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: external,
    },
    inputSchema: {
      type: 'object',
      required: name === 'get_page_360' ? ['site_url', 'page_url'] : ['site_url'],
      additionalProperties: false,
      properties: {
        site_url: { ...str, maxLength: 520, description: 'list_sites 登记的精确属性' },
        ...fields,
      },
    },
  };
}
const windows = {
  days: { type: 'integer', minimum: 7, maximum: 90, default: 28 },
  behavior_days: { type: 'integer', minimum: 1, maximum: 15, default: 7 },
};
export const diagnostics = [
  report('get_page_360', '按本站路径关联搜索、索引、GA4 自然落地页、访客、行为和笔记，仅查归档。', {
    ...windows,
    page_url: { ...str, maxLength: 2048 },
  }),
  report('get_action_queue', '本地归档生成的检查队列。默认跳过 28 天冷却期内的相关 P1–P3 页面任务。P0 与按 note_id 合并的到期复盘始终保留。分数仅供排序。', {
    ...windows,
    include_cooldown: { ...flag, default: false },
    priority: { ...choice('all', 'p0', 'p1', 'p2', 'p3'), default: 'all' },
    category: {
      ...choice(
        'all',
        'conversion_bug',
        'funnel_leak',
        'seo_ctr',
        'seo_decay',
        'seo_cannibal',
        'ai_growth',
        'index_issue',
        'note_due',
      ),
      default: 'all',
    },
    limit: { ...page.limit, maximum: 50, default: 20 },
    offset,
  }),
  report('get_note_reviews', '读取已保存的复盘和本地搜索归档。冷却期默认28天，策略胜率仅计算可比样本。', {
    ...page,
    limit: { ...page.limit, default: 30 },
    note_id:{type:'integer',minimum:1},
    horizon:{type:'integer',enum:[3,7,14,28,56,90]},
    summary_only:flag,
    only_due: flag,
    category: choice(...categories),
    include_strategy: { ...flag, default: true },
    cooldown_days: { type: 'integer', minimum: 1, maximum: 90, default: 28 },
  }),
  report(
    'get_friction_sessions',
    '单日摩擦会话与前10步时间线，最近15天，默认保留短访问。未提交仅表示未观测到提交。',
    {
      ...live,
      hide_low_interaction: { ...flag, default: false },
      offset,
      limit: { type: 'integer', minimum: 1, maximum: 20 },
      reason: {
        ...choice('all', 'form_drop', 'form_error', 'rage', 'dead', 'high_intent_no_contact'),
        default: 'all',
      },
    },
  ),
  report('get_site_digest', '站点简报，仅查本地归档。date 指访客和行为日期，搜索截至前天，默认7天。', {
    date,
    days: { type: 'integer', enum: [7, 28], default: 7 },
    include_ga4: { ...flag, default: true },
  }),
];
export const reports = [
  ...diagnostics,
  report(
    'get_live_visitors',
    '单日访客，默认采用工作台实时筛选。仅回放条件只作用于明细。可见时间不代表持续阅读，联系不代表询盘。',
    { ...live, offset, limit: { type: 'integer', minimum: 1, maximum: 20 }, replay_only: flag },
  ),
  report(
    'get_page_behavior',
    '近15天内单日行为样本，默认 pages。仅汇总，不含回放内容、表单值。漏斗必须传 steps，指定路径步骤需 path。',
    {
      ...live,
      ...page,
      view: choice('pages', 'rage', 'dead', 'fields', 'funnel'),
      steps: {
        type: 'array',
        minItems: 2,
        maxItems: 6,
        items: {
          type: 'object',
          required: ['kind'],
          additionalProperties: false,
          properties: { kind: choice(...actions), path: str },
        },
      },
    },
  ),
  report(
    'get_indexnow_status',
    '主账号查看 IndexNow 开关、基线、待处理数、最近扫描时间与历史。不提交、不改配置。',
  ),
  report(
    'get_indexnow_receipts',
    '主账号按路径、语言和状态查看回执。每页30条，stats 是全站汇总。受理不代表收录。',
    {
      q: str,
      lang: { ...str, maxLength: 36 },
      filter: choice('waiting', 'indexed', 'not_indexed', 'failed'),
      offset,
    },
  ),
  report('get_bing_history', 'Bing 已归档的热门词或页面，默认 QUERY。按报告日统计，未上榜不代表零流量。', {
    ...archive,
    bing_site: str,
  }),
  report('get_yandex_history', 'Yandex 已归档的查询词或页面，默认 QUERY。比较前检查 complete。', {
    ...archive,
    yandex_site: str,
  }),
  report(
    'get_yandex_search',
    'Yandex 日趋势，优先归档，按需补读。缺失日期不能按零计算。',
    { ...range, yandex_site: str },
    true,
  ),
  report('get_index_coverage', '仅查已保存的索引检查与排队记录，不消耗检查配额。分母仅含有明确判定的样本。', {
    ...page,
    language: str,
    category: choice('blogs', 'products', 'collections', 'pages', 'other'),
    flag: choice('loss', 'gain', 'persistent', 'stale', 'unknown', 'pending'),
  }),
  report(
    'get_cloudflare_crawlers',
    '按爬虫标识查看 Cloudflare 请求记录，默认 Googlebot 最近7个完整 UTC 日。请求不等于收录。',
    { ...page, days: { type: 'integer', enum: [1, 7, 30] }, bot: choice('all', ...botList) },
    true,
  ),
  report(
    'get_merchant_report',
    'Merchant Center 商品表现、商品、数据源或价格。仅表现为日期区间，默认28天，其余是快照。',
    {
      ...page,
      days: { type: 'integer', enum: [7, 28, 30, 90] },
      view: choice('performance', 'products', 'sources', 'prices'),
    },
    true,
  ),
];
type Env = Cloudflare.Env;
async function coverage(env: Env, user: string, site: string, a: Item) {
  const [seed, local, plan]: Item[] = await Promise.all([
    baseline(env, { kind: 'history', site }),
    preference(env, user, { key: 'inspections:' + site }),
    indexControl(env, user, { action: 'status', site }),
  ]);
  const stored = records(site, seed, local.value || {});
  const queue = new Set<string>(plan.queue);
  const pages: Item[] = [
    ...stored.values(),
    ...[...queue].filter((url) => !stored.has(url)).map((url) => ({ url, pending: true })),
  ];
  const rows = pages
    .map((r) => ({
      url: r.url,
      ...indexGroup(r.url),
      checked: r.checked ?? null,
      indexed: r.indexed ?? null,
      status: r.status ?? null,
      queued: queue.has(r.url),
      flags: healthFlags(r),
    }))
    .filter(
      (r) =>
        (!a.flag || r.flags.includes(a.flag)) &&
        (!a.category || a.category === r.category) &&
        (!a.language || a.language === r.language),
    )
    .sort((x, y) => x.url.localeCompare(y.url));
  const indexed = rows.filter((r) => r.indexed === true).length,
    known = rows.filter((r) => typeof r.indexed === 'boolean').length;
  return {
    indexed,
    known,
    unknown: rows.length - known,
    indexed_pct: known ? (100 * indexed) / known : null,
    ...paginate(rows, a),
  };
}
export async function readReport(env: Env, user: string, name: string, a: Item, main = true): Promise<Item> {
  const tool = reports.find((t) => t.name === name);
  if (!tool) throw new Issue(400, '未知报表');
  validate(tool.inputSchema, a, name);
  const site = siteArg(a.site_url);
  if (!(await registry(env, user)).value.entries.some((e) => e.site === site))
    throw new Issue(403, '请先用 list_sites 核对已登记的站点。');
  if (name === 'get_page_360' || name === 'get_action_queue')
    return diagnoseSite(env, user, site, name, a, main);
  if (name === 'get_note_reviews') return noteReviews(env, user, site, a);
  if (name === 'get_friction_sessions') return frictionSessions(env, user, a);
  if (name === 'get_site_digest') return digest(env, user, site, a);
  const context = { site_url: site };
  if (name === 'get_live_visitors' || name === 'get_page_behavior')
    return liveReport(env, user, a, name === 'get_page_behavior');
  if (name === 'get_indexnow_status')
    return { ...context, ...(await indexNow(env, user, { site, action: 'status' })) };
  if (name === 'get_indexnow_receipts') {
    const c: Item = await indexNow(env, user, {
      site,
      action: 'center',
      q: a.q,
      lang: a.lang,
      filter: a.filter,
      offset: a.offset,
    });
    return { ...context, ...c, stats_scope: 'all', next_offset: c.more ? (a.offset || 0) + 30 : null };
  }
  if (name === 'get_index_coverage') return { ...context, ...(await coverage(env, user, site, a)) };
  if (name === 'get_cloudflare_crawlers' || name === 'get_merchant_report') {
    const cf = name === 'get_cloudflare_crawlers',
      view = a.view ?? 'performance';
    if (!cf && view !== 'performance' && a.days !== undefined) throw new Issue(400, '仅商品表现支持 days。');
    const data: Item = await connections(env, user, {
      site,
      action: 'data',
      provider: cf ? 'cloudflare' : 'gmc',
      bot: a.bot,
      view,
      days: a.days,
    });
    const rows = data.rows.map(({ file, account, ...safe }: Item) => safe);
    return {
      ...context,
      truncated: data.truncated,
      ...(cf
        ? {
            bot: a.bot ?? 'Googlebot',
            missing: data.missing,
            end: data.end,
            days: data.days,
            timezone: 'UTC',
          }
        : { view, ...(view === 'performance' ? { start: data.start, end: data.end } : { snapshot: true }) }),
      ...paginate(rows, a),
    };
  }
  const end = localDate(a.end_date ?? dateAt(-2)),
    days = a.days ?? 28,
    start = dateAt(1 - days, end);
  validateRange(start, end, 90);
  const query = { ...context, start, end, yandex_site: a.yandex_site, bing_site: a.bing_site };
  if (name === 'get_yandex_search')
    return { ...context, ...(await yandexSearch(env, user, { ...query, kind: 'search' })) };
  const bing = name === 'get_bing_history',
    dimension = a.dimension ?? 'QUERY';
  const prior = a.compare ? { start: dateAt(-days, start), end: dateAt(-1, start) } : undefined;
  if (prior) validateRange(prior.start, prior.end, 90);
  const data = await history(
    env,
    user,
    { ...query, kind: 'history', dimension, prior, focus: a.focus, signals: true },
    bing,
  );
  if (!('rows' in data)) throw new Issue(502, '历史报表不可用。');
  const rows = data.rows
    .filter((r) => !a.focus || r.text === a.focus)
    .sort((x, y) => (y.clicks ?? 0) - (x.clicks ?? 0) || x.text.localeCompare(y.text));
  return { ...context, ...data, dimension, comparison_requested: !!prior, ...paginate(rows, a) };
}
