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
export const grey = '#94a3b8';
export function indexVerdict(status: string, verdict?: string): boolean | null {
  const v = String(verdict || '').toUpperCase();
  if (v) return v === 'PASS' ? true : ['FAIL', 'NEUTRAL'].includes(v) ? false : null;
  const s = String(status || '')
    .trim()
    .split('\n')[0];
  if (
    /^(?:已提交并已索引|已被索引.*|已索引|indexed(?:, not submitted in sitemap)?|submitted and indexed|pass)$/i.test(
      s,
    )
  )
    return true;
  if (
    /^(?:未索引|已(?:抓取|发现).*(?:未索引|未编入索引)|Google 未知此 URL|重复[，,]|网页会自动重定向|备用网页|已排除.*noindex|未找到.*404|fail$|neutral$|not indexed$|URL is unknown to Google|(?:Crawled|Discovered) [-–] currently not indexed|Duplicate[, ]|Page with redirect|Alternate page with proper canonical tag|Excluded by .?noindex|Not found \(404\)|Soft 404|Blocked by robots\.txt|Server error \(5xx\))/i.test(
      s,
    )
  )
    return false;
  return null;
}
export function normalizeCheck<T extends Obj>(row: T) {
  const indexed =
    row.error || row.indexed === null
      ? null
      : row.verdict
        ? indexVerdict(row.status, row.verdict)
        : row.indexed === true
          ? true
          : indexVerdict(row.status);
  return { ...row, indexed };
}
export function ageDays(value: string, today = day(0)) {
  const d = String(value || '').slice(0, 10);
  const time = Date.parse(d);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === d &&
    d <= today
    ? Math.floor((Date.parse(today) - time) / 86400000)
    : null;
}
export function withHistory<T extends Obj>(prior: Obj | undefined, row: T): T {
  if (!prior) return row;
  const before = String(prior.checked || '').slice(0, 10);
  const date = String(row.checked || '').slice(0, 10);
  if (
    ageDays(before) != null &&
    (ageDays(date) == null ||
      date < before ||
      (date === before && String(prior.checked) > String(row.checked)))
  )
    return prior as T;
  if (ageDays(before) == null || ageDays(date) == null) return row;
  const last = prior.indexed ?? prior.confirmed;
  const lastDay = prior.indexed == null ? prior.confirmedDay : before;
  if (last == null || !lastDay) return row;
  const event = prior.change
    ? { change: prior.change, changed: prior.changed, fromDate: prior.fromDate }
    : {};
  if (row.indexed == null) return { ...row, ...event, confirmed: last, confirmedDay: lastDay };
  if (last !== row.indexed)
    return { ...row, change: row.indexed ? 'gain' : 'loss', changed: date, fromDate: lastDay };
  return {
    ...row,
    ...event,
    ...(row.indexed === false && prior.indexed === false ? { since: prior.since || before } : {}),
  };
}
export function healthFlags(r: Obj, today = day(0)) {
  if (r.pending) return ['pending'];
  const flags: string[] = [];
  const age = ageDays(r.checked, today);
  if (age == null || age > 7) flags.push('stale');
  if (r.indexed == null) flags.push('unknown');
  else {
    if (r.change && (ageDays(r.changed, today) ?? Infinity) < 30) flags.push(r.change);
    if (r.indexed === false && (ageDays(r.since, String(r.checked).slice(0, 10)) ?? 0) >= 14)
      flags.push('persistent');
  }
  return flags;
}
export function indexGroup(url: string) {
  let pathname = '';
  try {
    pathname = new URL(url).pathname;
  } catch {
    return { language: 'root', category: 'other' };
  }
  const parts = pathname.split('/').filter(Boolean);
  const language = /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(parts[0] || '') ? parts.shift()!.toLowerCase() : 'root';
  const category = ['blogs', 'pages', 'collections', 'products'].includes(parts[0]) ? parts[0] : 'other';
  return { language, category };
}
export function indexRate(n: number, total: number) {
  if (!total) return '—';
  if (n === 0 || n === total) return n ? '100%' : '0%';
  const p = (n * 100) / total;
  return p < 0.005 ? '<0.01%' : p >= 99.995 ? '>99.99%' : p.toFixed(2) + '%';
}
export function mergeHistory(existing: Obj[], checks: Obj[], local: Obj[], series: Obj[], today = day(0)) {
  const byUrl = new Map(existing.map((r) => [r.url, r]));
  const edits = new Map<string, Obj>();
  for (const r of checks) {
    const old = byUrl.get(r.url);
    const next = withHistory(old, r);
    if (next === old) continue;
    byUrl.set(r.url, next);
    edits.set(r.url, next);
  }
  const summary = coverageDay(today, byUrl.values());
  return {
    rows: [...edits.values(), ...local.filter((r) => !edits.has(r.url))],
    series: [...series.filter((s) => s.date !== today).slice(-89), summary],
  };
}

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
        status: Object.hasOwn(translated, status) ? translated[status] : String(status),
        indexed: r.error ? null : indexVerdict(status, r.verdict),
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
export const coverageColor = (status: string, indexed: boolean | null) => {
  if (indexed == null) return grey;
  if (indexed) return green;
  const color = statusColor(status);
  return color === green ? red : color;
};
export function coverageDay(date: string, rows: Iterable<Obj>) {
  const groups = new Map<string, CoveragePart>();
  let total = 0,
    indexed = 0,
    unknown = 0;
  for (const row of rows) {
    if (row.pending) continue;
    total++;
    if (row.indexed == null) unknown++;
    if (row.indexed) indexed++;
    const name = String(row.status || '无结果'),
      color = coverageColor(name, row.indexed);
    const id = color + ':' + name;
    const part = groups.get(id);
    if (part) part[1]++;
    else groups.set(id, [color, 1, name]);
  }
  const order = [green, orange, red, amber, blue, grey];
  return {
    date,
    total,
    indexed,
    unknown,
    parts: [...groups.values()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || b[1] - a[1]),
  };
}
export function coverageParts(item: Obj, mode = 'all', reason = ''): CoveragePart[] {
  const result: CoveragePart[] = [];
  for (const [key, n, name] of item.parts || []) {
    const color = palette[String(key).replace(/\s/g, '')] || key;
    if (mode !== 'all' && mode !== (color === green ? 'yes' : color === grey ? 'unknown' : 'no')) continue;
    if (reason && reason !== name) continue;
    result.push(name ? [color, n, name] : [color, n]);
  }
  return result;
}
export function coverageBars(points: Obj[], mode = 'all', reason = '') {
  let previous: number | null = null;
  return points.map((point) => {
    const parts = coverageParts(point, mode, reason);
    // Color-only archives cannot reliably identify an individual exclusion.
    const missing = !!reason && (point.parts || []).some((p: CoveragePart) => !p[2]);
    const size = parts.reduce((n, [, v]) => n + v, 0);
    const delta = previous == null || missing ? 0 : size - previous;
    previous = missing ? null : size;
    return {
      date: point.date,
      parts,
      size,
      delta,
      missing,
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
    if (/^(?:待检查|pending)$/i.test(value)) continue;
    const canonical = canonicalDetails(row[status]);
    parsed.set(u.href, {
      url: u.href,
      status: value,
      indexed: indexVerdict(value),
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
