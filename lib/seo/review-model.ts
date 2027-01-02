// Shared rules for the private journal, its timeline and strategy cohorts.
type Row = Record<string, any>;
export const horizons = [3, 7, 14, 28, 56, 90];
export const actions = [
  '内容更新',
  '标题与摘要',
  '发布新页',
  '内链优化',
  '301 合并',
  '多语言翻译',
  '性能优化',
  '结构化数据',
  '转化入口',
  '访客追踪',
] as const;
export const goals: Record<string, string> = {
  内容更新: '比较自然点击、展示、排名，并查看相关关键词覆盖。',
  标题与摘要: '在平均排名变化不超过 1 位时比较 CTR 和点击。',
  发布新页: '观察首次收录记录、首个展示日和首个点击日。新页没有上线前基线。',
  内链优化: '检查目标页点击和排名。范围应选择接收链接的页面。',
  '301 合并': '对比新旧地址合计点击，并逐个检查目标页索引。请同时记录新旧地址。',
  多语言翻译: '按语言核对翻译页的点击与展示，避免全站流量掩盖差异。',
  性能优化: '记录 LCP、INP 或 CLS 的前后测量结果，数值越低越好。',
  结构化数据: '查看富媒体资格，并记录错误数变化。错误越少越好。',
  转化入口: '分别核对关键事件、转化率与有效询盘。点击不代表询盘。',
  访客追踪: '核对采集覆盖率、重复事件率及访客路径。',
};
export function kind(title: string) {
  const rules: [RegExp, number][] = [
    [/追踪代码|采集|计数|访客|埋点|tracking script/i, 9],
    [/301|重定向|redirect/i, 4],
    [/性能|加载速度|提速|瘦身|vitals|performance/i, 6],
    [/结构化|schema|productgroup|videoobject/i, 7],
    [/标题|摘要|title|meta\b/i, 1],
    [/翻译|本地化|语种|localiz/i, 5],
    [/新发|新文章|新增文章|发布.*专题|新增.*页|^发布.*指南|^launch |新建页面/i, 2],
    [/内链|入链|internal link/i, 3],
    [/询盘|询价|转化|kakao|whatsapp|\bcta\b/i, 8],
  ];
  return actions[rules.find(([r]) => r.test(title))?.[1] ?? 0];
}
export function localeOf(url: string) {
  try {
    return (
      new URL(url).pathname.match(/^\/([a-z]{2}(?:-[a-z]{2,4})?)(?=\/|$)/i)?.[1].toLowerCase() || '默认语言'
    );
  } catch {
    return '未知';
  }
}
export function family(url: string) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const l = localeOf(url);
    if (l !== '默认语言') parts.shift();
    return l + '/' + (parts[0] || '首页');
  } catch {
    return '';
  }
}
export const shift = (d: string, by: number) =>
  new Date(Date.parse(d) + by * 86400000).toISOString().slice(0, 10);
export function coincides(a: Row, b: Row) {
  return (
    a.id !== b.id &&
    (a.scope === 'all' || b.scope === 'all' || a.page_urls?.some((u: string) => b.page_urls?.includes(u)))
  );
}
export const technical = ['性能优化', '结构化数据', '转化入口', '访客追踪'];
export const evidence: Record<string, string[]> = {
  性能优化: ['LCP (ms)', 'INP (ms)', 'CLS'],
  结构化数据: ['错误数', '有效项目数'],
  转化入口: ['关键事件', '转化率 (%)', '有效询盘', 'WhatsApp 点击'],
  访客追踪: ['采集覆盖率 (%)', '重复事件率 (%)', '漏记事件数'],
};
// The counts answer "which way?", while the five labels describe magnitude.
// Flags qualify attribution only. Never let them change measured click counts.
export function clickResult(m?: Row) {
  const before = m?.before?.clicks, after = m?.after?.clicks, pct = m?.click_change_pct;
  if (!Number.isFinite(before) || before <= 0 || !Number.isFinite(after) || after < 0 ||
      !Number.isFinite(pct)) return null;
  const delta = after - before;
  const direction = delta > 0 ? '点击增长' : delta < 0 ? '点击下降' : '点击持平';
  const label = pct >= 30 ? '明显增长' : pct >= 10 ? '有所增长' :
    pct <= -30 ? '明显下降' : pct <= -10 ? '有所下降' : '基本稳定';
  return { direction, label, delta, pct };
}

export function verdict(note: Row, history: Row = {}, risks: string[] = []) {
  const r = note.review || {}, type = r.kind || note.category || kind(note.title || '');
  const d = horizons.filter((h) => history[h]?.after).at(-1) || 0;
  const m = history[d] || note.before_after;
  const result = clickResult(m);
  const a = m?.after, b = m?.before;
  const tips: string[] = [];
  let check = '';
  if (technical.includes(type)) {
    const k = r.measure;
    if (evidence[type]?.includes(k) && Number.isFinite(r.first) && Number.isFinite(r.last)) {
      const diff = (r.last - r.first) * (type === '性能优化' || /错误|重复|漏记/.test(k) ? -1 : 1);
      check = diff > 0 ? '实测改善' : diff < 0 ? '实测下降' : '实测持平';
    } else check = type === '转化入口' ? '需核对转化' : '待核验';
  }
  if (type === '301 合并' && (note.scope !== 'specific' || new Set(note.page_urls).size < 2))
    tips.push('请同时指定新旧网址');
  if (type === '标题与摘要' && (m?.position_change == null || Math.abs(m.position_change) > 1 || !b?.ctr || a?.ctr == null))
    tips.push('排名不可比或缺少 CTR 基线。');
  if (result && Math.abs(result.pct) >= 10) {
    const sign = Math.sign(result.pct);
    if ((b.ctr && a.ctr != null && sign * (a.ctr / b.ctr - 1) < -0.1) ||
        sign * m.position_change >= 1 || sign * m.impression_change_pct <= -10)
      tips.push('点击、展示、CTR 或排名方向不一致。');
  }
  if (!result) {
    const fresh = type === '发布新页' && note.scope === 'specific';
    const label = fresh && (note.firstClick || a?.clicks > 0) ? '已有点击' :
      fresh && (note.firstImpression || a?.impressions > 0) ? '已有展示' :
      b?.clicks === 0 ? '无可比基线' :
      note.statsIssue || (!d && note.gaps?.[3] && !note.gaps[3].startsWith('等待')) ? '数据缺失' : '观察中';
    return { direction: '观察中', label, trust: '—', hint: check || '',
      reason: fresh ? '新页按首次展示和点击跟踪。' : b?.clicks === 0 ? '前期点击为零，不计算涨跌幅。' :
        note.statsIssue || note.gaps?.[3] || '等待完整的前后数据', tips, check };
  }
  const small = b.clicks < 10 || Math.max(a.clicks, b.clicks) < 30;
  const trust = d >= 28 && Math.min(a.clicks, b.clicks) >= 100 ? '高' :
    d >= 7 && !small ? '中' : '低';
  const reason = small ? '基线低于 10 次或两期均不足 30 次点击。' :
    d < 7 ? '不足 7 个完整观察日。' :
    trust === '高' ? '至少观察 28 天，两期各有至少 100 次点击。' :
    '至少观察 7 天，前期至少 10 次点击，且至少一期达到 30 次。';
  const hint = check || (small ? '样本偏小' : d < 7 ? '观察期短' :
    risks.length ? '有同期干扰' : tips.length ? '需核对指标' : trust === '高' ? '参考性高' : '参考性中等');
  return { ...result, trust, hint, reason, tips, check };
}

// A page may appear in several notes. Keep its newest comparable observation
// within one strategy, never multiply an aggregate by the number of URLs.
export function strategyRows(rows: Row[], horizon = 0) {
  return actions.map((type) => {
    const pool = rows.filter((n) => n.category === type);
    const samples: NonNullable<ReturnType<typeof clickResult>>[] = [];
    const urls = new Map<string, { date: string; id: number; delta: number }>();
    let flagged = 0, reviewed = 0;
    for (const n of pool) {
      const d = horizon || n.d || 0;
      const m = d ? n.stages?.[d] : n.before_after;
      const sample = clickResult(m);
      if (sample) {
        samples.push(sample);
        if (n.review?.done) reviewed++;
        if ((n.windows?.[d]?.flags || n.flags)?.length) flagged++;
      }
      if (!m || n.scope !== 'specific') continue;
      const pages = [...new Set<string>(n.page_urls || [])];
      const info = n.pageChanges?.[d];
      const matching = info && info.start === m.before?.start && info.end === m.after?.end &&
        info.before === m.before?.clicks && info.after === m.after?.clicks;
      pages.forEach((url, i) => {
        const delta = pages.length === 1 ? sample?.delta : matching ? info.deltas[i] : null;
        if (!Number.isFinite(delta)) return;
        const prev = urls.get(url);
        if (!prev || prev.date < n.date || (prev.date === n.date && prev.id < n.id))
          urls.set(url, { date: n.date, id: n.id, delta });
      });
    }
    const values = samples.map((s) => s.pct).sort((a, b) => a - b);
    const n = values.length, mid = Math.floor(n / 2);
    const up = samples.filter((s) => s.delta > 0).length;
    const down = samples.filter((s) => s.delta < 0).length;
    return { type, total: pool.length, reviewed, n, up, down, flat: n - up - down, flagged,
      pages: urls.size, pageUp: [...urls.values()].filter((p) => p.delta > 0).length,
      rate: n ? (100 * up) / n : null,
      average: n ? samples.reduce((sum, s) => sum + s.delta, 0) / n : null,
      median: n ? (values[mid] + values[n - 1 - mid]) / 2 : null };
  }).filter((r) => r.total);
}

export function cooldownGroup(category:string){
 if(['访客追踪','结构化数据'].includes(category))return 'technical';
 if(['性能优化','转化入口'].includes(category))return 'conversion';
 if(['内容更新','标题与摘要','301 合并','多语言翻译','内链优化'].includes(category))return 'seo';
 return null;
}
