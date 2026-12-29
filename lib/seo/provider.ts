import schema from './schema.json';

type Item = Record<string, any>;
type Spec = { name: string; description: string; inputSchema: Item };
export const tools: Spec[] = schema;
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
function validate(schema: Item, value: any, key: string, depth = 0) {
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
export const clean = (s: string) => s.replace(/(?:scs_site_|fseo_|Bearer\s+)[a-z0-9._-]+/gi, '[已隐藏]').slice(0, 650);
async function reserve(db: D1Database, receipt: string) {
  if (!/^[A-Za-z0-9_:.-]{12,210}$/.test(receipt)) fail('需要有效的提交编号。');
  const results = await db.batch([
    db.prepare('DELETE FROM operations WHERE until<?').bind(Date.now()),
    db
      .prepare('INSERT OR IGNORE INTO operations(id,until) VALUES (?,?)')
      .bind(receipt, Date.now() + 24 * 3600000),
  ]);
  if (!results[1].meta.changes) throw new Issue(409, '该操作已经提交。请刷新数据确认结果后再操作。');
}
export async function runTool(env: Cloudflare.Env, name: string, args: Item, receipt?: string) {
  check(name, args);
  if (env.seo) {
    const resolved = await env.seo.resolve(name, args, receipt);
    if (resolved) return resolved.data;
    if (env.seo.strict) throw new Issue(409, '独立模式不允许回退，请在数据中心连接平台或导入所需数据。');
  }
  if (!env.FSEO_API_KEY) throw new Issue(503, '未配置服务端 API Key。');
  const write = writes.has(name);
  if (write) {
    if (!env.DB) throw new Issue(503, '写入保护暂不可用。');
    await reserve(env.DB, name + ':' + (receipt || crypto.randomUUID()));
  }
  const canRetry = !write && name !== 'inspect_urls';
  const forward = async () =>
    fetch('https://fuckseo.io/api/v1/tools/' + name, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.FSEO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain',
        'User-Agent': 'SEOConsoleStudio/1.0 (optional import)',
      },
      body: JSON.stringify(args),
      redirect: 'manual',
      signal: AbortSignal.timeout(105000),
    });
  let response: Response;
  try {
    try {
      response = await forward();
      if (canRetry && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        throw new Error('temporary');
      }
    } catch (cause) {
      if (!canRetry) throw cause;
      await new Promise((r) => setTimeout(r, 350));
      response = await forward();
    }
  } catch (e) {
    throw new Issue(
      502,
      write
        ? '连接中断，写入结果未知。请先刷新查看记录，避免重复提交。'
        : '未能连接到 Search Console Studio，请稍后重试。',
    );
  }
  if (response.status >= 300 && response.status < 400) throw new Issue(502, '上游服务意外重定向。');
  let value: any;
  const raw = await response.text();
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }
  if (!response.ok || value?.isError || value?.error || (typeof value === 'string' && /^\s*</.test(value))) {
    const s = value?.detail ?? value?.error?.message ?? value?.error ?? value?.message ?? value;
    const category =
      typeof value === 'string' && /^\s*</.test(value)
        ? /cf-chl|challenge-platform|just a moment/i.test(value)
          ? '访问验证页'
          : /access denied|blocked/i.test(value)
            ? '访问被拒绝'
            : /bad gateway/i.test(value)
              ? '网关错误'
              : 'HTML 页面'
        : Array.isArray(s)
          ? '参数验证失败'
          : typeof s === 'object'
            ? '错误对象'
            : '数据错误';
    const text =
      typeof s === 'string' && s.trim() && !/^\s*</.test(s)
        ? clean(s)
        : 'Search Console Studio API 返回了' + category + '（HTTP ' + response.status + '）。';
    if (response.status === 429)
      throw new Issue(429, '正在等待接口配额恢复，请稍后重试。', response.headers.get('retry-after') || '60');
    if (response.status === 401) throw new Issue(502, 'Search Console Studio 专用 Key 已失效或已被撤销。');
    throw new Issue(
      response.ok ? 400 : response.status,
      (write && response.status >= 500 ? '操作结果未知，请先刷新记录。' : '') + text,
    );
  }
  // The REST facade wraps the native text-based URL inspection report in { raw }.
  if (name === 'inspect_urls' && typeof value?.raw === 'string') return value.raw;
  if (value?.structuredContent !== undefined) return value.structuredContent;
  if (value?.content?.[0]?.type === 'text') {
    const s = value.content[0].text;
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }
  return value;
}
