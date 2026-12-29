type Obj = Record<string, any>;
const day = (n: number) => new Date(Date.now() + 28800000 + n * 86400000).toISOString().slice(0, 10);
export const green = '#22c55e',
  red = '#ef4444',
  amber = '#f59e0b',
  orange = '#f97316',
  blue = '#0ea5e9';
export const translated: Obj = {
  'Submitted and indexed': '已提交并已索引',
  'URL is unknown to Google': 'Google 未知此 URL',
  'Crawled - currently not indexed': '已抓取 - 当前未索引',
  'Discovered - currently not indexed': '已发现 - 当前未索引',
  'Indexed, not submitted in sitemap': '已被索引，但未在站点地图中提交',
  'Duplicate, Google chose different canonical than user': '重复，Google 选择了与用户不同的规范网址',
};
export const statusColor = (s: string) =>
  s.includes('已提交并已索引') || s.includes('已被索引')
    ? green
    : s.includes('未知')
      ? orange
      : s.includes('已抓取')
        ? amber
        : s.includes('重复')
          ? blue
          : red;
export function parseInspection(input: any) {
  if (typeof input?.raw === 'string') input = input.raw;
  let rows: any[] = Array.isArray(input) ? input : input?.results || input?.inspections || input?.urls || [];
  if (typeof input === 'string') {
    const lines = input.split(/\r?\n/),
      i = lines.findIndex((s) => s.includes('verdict') && s.includes('coverage_state'));
    if (i >= 0) {
      const keys = lines[i].split(' | ');
      rows = lines
        .slice(i + 1)
        .filter((s) => s.includes(' | '))
        .map((line) => Object.fromEntries(line.split(' | ').map((v, k) => [keys[k]?.trim(), v.trim()])));
    }
  }
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r: Obj) => {
      const status = r.coverage_state || r.coverageState || r.error || r.verdict || '无结果';
      return {
        ...r,
        status: translated[status] || status,
        indexed: r.verdict === 'PASS',
        url: r.url || r.page_url,
        rich_results: Array.isArray(r.rich_results) ? r.rich_results.join(', ') : r.rich_results || '—',
        checked:
          day(0) +
          ' ' +
          new Date().toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: 'Asia/Shanghai',
          }),
        last_crawl: String(r.last_crawl || r.last_crawl_time || '')
          .slice(0, 10)
          .replaceAll('/', '-'),
      };
    })
    .filter((r) => r.url && /^https?:\/\//.test(r.url));
}

// The first import stored only display colors. Every new check keeps the
// reason as well, since multiple coverage states can share the same color.
const palette: Record<string, string> = {
  'rgb(34,197,94)': green,
  'rgb(249,115,22)': orange,
  'rgb(239,68,68)': red,
  'rgb(245,158,11)': amber,
  'rgb(14,165,233)': blue,
};
export type CoveragePart = [string, number, string?];
export const coverageColor = (status: string, indexed: boolean) => {
  if (indexed) return green;
  const color = statusColor(status);
  return color === green ? red : color;
};
export function coverageDay(date: string, rows: Iterable<Obj>) {
  const groups = new Map<string, CoveragePart>();
  let total = 0,
    indexed = 0;
  for (const row of rows) {
    total++;
    if (row.indexed) indexed++;
    const name = String(row.status || '无结果'),
      color = coverageColor(name, !!row.indexed);
    const id = color + ':' + name;
    const part = groups.get(id);
    if (part) part[1]++;
    else groups.set(id, [color, 1, name]);
  }
  const order = [green, orange, red, amber, blue];
  return {
    date,
    total,
    indexed,
    parts: [...groups.values()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || b[1] - a[1]),
  };
}
export function coverageParts(item: Obj, mode = 'all', reason = ''): CoveragePart[] {
  const result: CoveragePart[] = [];
  for (const [key, n, name] of item.parts || []) {
    const color = palette[String(key).replace(/\s/g, '')] || key;
    if (mode !== 'all' && (color === green) !== (mode === 'yes')) continue;
    if (reason && (name ? reason !== name : statusColor(reason) !== color)) continue;
    result.push(name ? [color, n, name] : [color, n]);
  }
  return result;
}
export function coverageBars(points: Obj[], mode = 'all', reason = '') {
  return points.map((point, i) => {
    const parts = coverageParts(point, mode, reason);
    return {
      date: point.date,
      parts,
      size: parts.reduce((n, [, v]) => n + v, 0),
      delta: i ? point.indexed - points[i - 1].indexed : 0,
    };
  });
}
export function canonicalDetails(coverage: string) {
  const capture = (key: string) =>
    coverage
      .split('\n')
      .find((v) => v.startsWith(key))
      ?.slice(key.length)
      .replace(/^[：:\s]+/, '')
      .trim() || '';
  return {
    google_canonical: capture('Google 选择的规范网址'),
    user_canonical: capture('用户声明的规范网址'),
  };
}

export function csvCells(s: string) {
  const list: string[][] = [];
  let row: string[] = [],
    quoted = false,
    value = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      if (quoted && s[i + 1] === '"') {
        i++;
        value += '"';
      } else quoted = !quoted;
    } else if (!quoted && (ch === ',' || ch === '\t' || ch === '\n' || ch === '\r')) {
      row.push(value.trim());
      value = '';
      if (ch === '\r' || ch === '\n') {
        if (row.some(Boolean)) list.push(row);
        row = [];
        if (ch === '\r' && s[i + 1] === '\n') i++;
      }
    } else value += ch;
  }
  row.push(value.trim());
  if (row.some(Boolean)) list.push(row);
  return list;
}

function googleInspectionLink(raw: string, site: string) {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (
      u.origin !== 'https://search.google.com' ||
      u.pathname !== '/search-console/inspect' ||
      u.username ||
      u.password ||
      u.searchParams.get('resource_id') !== site ||
      !u.searchParams.get('id')
    )
      return '';
    return u.href;
  } catch {
    return '';
  }
}
export function inspectionCSV(site: string, source: string) {
  const [keys = [], ...data] = csvCells(source.replace(/^\uFEFF/, ''));
  const col = (...names: string[]) => keys.findIndex((s) => names.includes(s.toLowerCase()));
  const url = col('url', '网址', '页面'),
    status = col(
      '索引状态',
      'status',
      'index status',
      'coverage',
      'coverage_state',
      'coverage state',
      '覆盖状态',
    ),
    checked = col('检查时间', 'checked', 'checked_at'),
    last = col('最近抓取', 'last_crawl', 'last crawl'),
    rich = col('富媒体结果', 'rich_results', 'rich results'),
    google = col('google 规范网址', 'google canonical', 'google_canonical'),
    user = col('用户规范网址', 'user canonical', 'user_canonical'),
    gsc = col('gsc');
  if (url < 0 || status < 0) throw Error('表头需要 URL 和索引状态两列。');
  const parsed = new Map<string, Obj>(),
    isDomain = site.startsWith('sc-domain:'),
    root = new URL(isDomain ? 'https://' + site.slice(10) + '/' : site);
  for (const row of data) {
    if (!row[url] || !row[status]) continue;
    let u: URL;
    try {
      u = new URL(row[url], root);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) continue;
    if (
      isDomain
        ? u.hostname !== root.hostname && !u.hostname.endsWith('.' + root.hostname)
        : u.origin !== root.origin || !u.pathname.startsWith(root.pathname)
    )
      continue;
    const raw = row[status].split(/\r?\n/)[0],
      value = Object.hasOwn(translated, raw) ? translated[raw] : raw;
    const canonical = canonicalDetails(row[status]);
    parsed.set(u.href, {
      url: u.href,
      status: value,
      indexed: statusColor(value) === green || ['已索引', 'indexed', 'pass'].includes(value.toLowerCase()),
      last_crawl: (row[last] || '').replaceAll('/', '-'),
      checked: (row[checked] || '').replaceAll('/', '-'),
      rich_results: row[rich] || '',
      google_canonical: row[google] || canonical.google_canonical,
      user_canonical: row[user] || canonical.user_canonical,
      gsc: googleInspectionLink(row[gsc], site),
    });
  }
  if (!parsed.size) throw Error('没有找到本站的有效 URL。');
  return [...parsed.values()];
}
