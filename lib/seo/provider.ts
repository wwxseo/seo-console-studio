import { fields } from './experiment-schema';
import schema from './schema.json';

type Item = Record<string, any>;
type Spec = { name: string; description: string; inputSchema: Item };
export const tools: Spec[] = schema;
if(tools)Object.assign(tools.find(t=>t.name==='create_note')!.inputSchema.properties,fields);
export const writes = new Set(['save_topic_clusters', 'create_note', 'add_rank_tracking_keywords']);
export class Issue extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: string,
  ) {
    super(message);
  }
}
const fail = (message: string): never => {
  throw new Issue(400, message);
};
export function validate(schema: Item, value: any, key: string, depth = 0) {
  if (depth > 10) fail('参数层级过多');
  if (schema.oneOf) {
    for (const s of schema.oneOf) {
      try {
        validate(s, value, key, depth + 1);
        return;
      } catch {}
    }
    fail(key + ' 格式有误');
  }
  if (schema.enum && !schema.enum.includes(value)) fail(key + ' 可用值为 ' + schema.enum.join(' / '));
  switch (schema.type) {
    case 'object':
      if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(key + ' 应为对象');
      for (const name of schema.required || [])
        if (value[name] === undefined || value[name] === '') fail('缺少 ' + name);
      for (const [name, v] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties || {}, name)) fail('未知参数 ' + name);
        validate(schema.properties[name], v, name, depth + 1);
      }
      break;
    case 'array':
      if (
        !Array.isArray(value) ||
        value.length < (schema.minItems ?? 0) ||
        value.length > (schema.maxItems ?? 1000)
      )
        fail(key + ' 的条数不符合要求');
      for (const v of value) validate(schema.items, v, key, depth + 1);
      break;
    case 'integer':
    case 'number':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (schema.type === 'integer' && !Number.isInteger(value)) ||
        value < (schema.minimum ?? -Infinity) ||
        value > (schema.maximum ?? Infinity)
      )
        fail(key + ' 的数值超出范围');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') fail(key + ' 应为布尔值');
      break;
    case 'string':
      if (
        typeof value !== 'string' ||
        value.length < (schema.minLength ?? 0) ||
        value.length > (schema.maxLength ?? 18000)
      )
        fail(key + ' 格式有误');
      if (
        [
          'start_date',
          'end_date',
          'update_date',
          'update_end',
          'note_date',
          'remind_on',
          'migration_date',
        ].includes(key)
      ) {
        if (
          !/^\d{4}-\d\d-\d\d$/.test(value) ||
          !Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value
        )
          fail(key + ' 请输入有效日期');
      }
      break;
  }
}
export function check(name: string, args: Item) {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Issue(404, '未知工具');
  validate(t.inputSchema, args, name);
  if (name === 'query_gsc' && !!args.dimensions?.includes('hour') !== (args.data_state === 'hourly_all'))
    fail('小时维度和 hourly_all 数据状态须一起使用。');
  if (['site_url', 'query', 'page_url'].some((k) => typeof args[k] === 'string' && !args[k].trim()))
    fail('站点、页面和查询词不能留空。');
  if (name === 'inspect_urls' && args.urls?.some((s: string) => !/^https?:\/\/\S+$/i.test(s)))
    fail('请输入完整的检查网址。');
  if (
    args.start_date > args.end_date ||
    args.update_date > args.update_end ||
    args.note_date > args.remind_on
  )
    fail('结束日期不能早于开始日期');
  if (args.min_position > args.max_position) fail('最低数值不能大于最高数值');
  if (
    ['genai', 'discover'].includes(args.search_type) &&
    (args.dimensions?.includes('query') ||
      args.dimension_filter_groups?.some((g: Item) => g.filters.some((v: Item) => v.dimension === 'query')) ||
      [
        'get_query_changes',
        'get_query_detail',
        'get_cannibalization',
        'get_rank_tracking',
        'get_striking_distance',
        'get_portfolio_rank_tracking',
      ].includes(name))
  )
    fail('当前搜索类型不提供查询词或排名数据。');
  if (name === 'get_rank_tracking') {
    if (!args.insights && (args.days < 7 || args.days > 480 || args.limit > 100 || args.months ||
        args.country || args.device || args.end_date)) fail('扩展日期、筛选和整表读取需要 insights 模式。');
    if (args.country && !/^[a-z]{3}$/i.test(args.country)) fail('请使用三字母国家代码。');
    if (args.months && args.days) fail('月份和天数不能同时指定。');
  }
  if (name === 'create_note') {
    if (!args.title.trim() || args.title.length > 200 || (args.description?.length || 0) > 2000)
      fail('标题须为 1–200 字，描述最多 2,000 字。');
    if (
      args.page_scope === 'specific' &&
      (!args.page_urls?.length ||
        args.page_urls.length > 100 ||
        args.page_urls.some((s: string) => !/^https?:\/\/\S+$/i.test(s)))
    )
      fail('请提供 1–100 个完整的页面 URL');
  }
  if (name === 'add_rank_tracking_keywords' && args.keywords.some((s: string) => !s.trim() || s.length > 200))
    fail('每个关键词为 1–200 字。');
  if (name === 'save_topic_clusters') {
    if (args.delete_names?.some((s: string) => !s.trim())) fail('请指定需要删除的分组。');
    if (!args.clusters?.length && !args.delete_names?.length) fail('请添加关键词规则或填写删除的分组名。');
    if (
      args.clusters?.length > 50 ||
      args.clusters?.some(
        (g: Item) =>
          !g.name.trim() ||
          g.name.length > 100 ||
          [...g.rules, ...(g.exclude || [])].some((v: any) => !(typeof v === 'string' ? v : v.value).trim()),
      )
    )
      fail('请检查分组名称与规则。');
  }
  return t;
}
export const clean = (s: string) =>
  s.replace(/(?:scs_site_|fseo_|Bearer\s+)[a-z0-9._-]+/gi, '[已隐藏]').slice(0, 650);
export async function runTool(env: Cloudflare.Env, name: string, args: Item, receipt?: string) {
  check(name, args);
  const result = await env.seo?.resolve(name, args, receipt);
  if (result) return result.data;
  throw new Issue(409, '请在数据中心连接官方平台或导入所需历史。');
}
