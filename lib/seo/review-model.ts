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
export function verdict(note: Row, history: Row = {}, risks: string[] = []) {
  const r = note.review || {},
    type = r.kind || kind(note.title || '');
  const stages = horizons.filter((d) => history[d]?.after);
  const d = stages.at(-1) || 0;
  const m = history[d] || note.before_after;
  const status = (label: string, reason: string, trust = '低', eligible = false, signal = 0) => ({
    label,
    reason,
    trust,
    eligible,
    signal,
  });
  if (technical.includes(type)) {
    const k = r.measure;
    if (!evidence[type]?.includes(k) || r.first == null || r.last == null)
      return status('待核验', goals[type]);
    const better = (r.last - r.first) * (['性能优化'].includes(type) || /错误|重复|漏记/.test(k) ? -1 : 1);
    return status(
      better > 0 ? '初步改善' : better < 0 ? '需要关注' : '无明显变化',
      k + ' · ' + r.first + ' → ' + r.last + '（人工记录）',
      '中',
    );
  }
  if (type === '发布新页') {
    if (note.scope !== 'specific') return status('待核验', '请指定新发布的网址，避免混入全站数据。');
    return status(
      note.firstClick
        ? '已有点击'
        : note.firstImpression
          ? '已有展示'
          : note.statsIssue
            ? '数据缺失'
            : '观察中',
      note.firstClick || note.firstImpression ? goals[type] : note.statsIssue || goals[type],
    );
  }
  if (type === '301 合并' && (note.scope !== 'specific' || new Set(note.page_urls).size < 2))
    return status('待核验', '需要同时指定迁移前后的网址。');
  if (!stages.length && note.gaps?.[3] && !note.gaps?.[3].startsWith('等待'))
    return status('数据缺失', note.gaps[3]);
  if (!m?.before || !m?.after)
    return status(note.statsIssue ? '数据缺失' : '观察中', note.statsIssue || '等待变更后的完整数据');
  if (note.statsIssue && !stages.length) return status('数据缺失', note.statsIssue);
  const a = m.after,
    b = m.before,
    p = m.click_change_pct;
  if (d < 7) return status('观察中', '不足 7 个完整观察日，暂不判断。');
  if (Math.max(a.clicks, b.clicks) < 30 || b.clicks < 10 || p == null)
    return status('样本不足', '基线低于 10 次或两期均不足 30 次点击。');
  if (risks.length) return status('存在干扰', risks.join(' · '));
  if (
    type === '标题与摘要' &&
    (m.position_change == null || Math.abs(m.position_change) > 1 || !b.ctr || a.ctr == null)
  )
    return status('待核验', '排名不可比或缺少 CTR 基线。');
  const change = (z: Row) =>
    type === '标题与摘要'
      ? z.before.ctr && z.after.ctr != null
        ? 100 * (z.after.ctr / z.before.ctr - 1)
        : null
      : z.click_change_pct;
  const score = change(m);
  if (score == null) return status('样本不足', '缺少基线');
  if (
    (p >= 10 &&
      ((a.ctr != null && b.ctr && a.ctr < b.ctr * 0.9) ||
        m.position_change >= 1 ||
        m.impression_change_pct <= -10)) ||
    (p <= -10 &&
      ((a.ctr != null && b.ctr && a.ctr > b.ctr * 1.1) ||
        m.position_change <= -1 ||
        m.impression_change_pct >= 10)) ||
    (type === '标题与摘要' && score * p < 0 && Math.abs(score) >= 10)
  )
    return status('指标分化', '点击、展示、CTR 或排名方向不一致。', '中');
  const older = history[stages.at(-2) || 0];
  const sustained =
    d >= 28 &&
    older &&
    older.before.clicks >= 10 &&
    Math.max(older.before.clicks, older.after.clicks) >= 30 &&
    Math.sign(change(older) ?? 0) === Math.sign(score) &&
    Math.abs(change(older) ?? 0) >= 10;
  const signal = score >= 10 ? 1 : score <= -10 ? -1 : 0;
  const label =
    signal > 0
      ? sustained
        ? '持续改善'
        : '初步改善'
      : signal < 0
        ? sustained
          ? '持续下降'
          : '需要关注'
        : '无明显变化';
  const trust = d >= 28 && Math.min(a.clicks, b.clicks) >= 100 && sustained ? '高' : d >= 14 ? '中' : '低';
  return status(
    label,
    'D+' +
      d +
      ' · ' +
      (type === '标题与摘要' ? 'CTR' : '点击') +
      ' 变化 ' +
      score.toFixed(1) +
      '%' +
      (sustained ? '，连续两个节点同向' : '，按 ±10% 观察'),
    trust,
    d >= 28,
    signal,
  );
}
export function strategyRows(rows: Row[]) {
  return actions
    .map((type) => {
      const pool = rows.filter((n) => n.category === type);
      const comparable = pool.filter(
        (n) => n.review?.done && n.stages?.[28]?.click_change_pct != null && n.formal?.eligible,
      );
      const values = comparable.map((n) => n.stages[28].click_change_pct).sort((a, b) => a - b);
      const k = values.length,
        i = Math.floor(k / 2);
      return {
        type,
        down: comparable.filter((n) => n.formal.signal < 0).length,
        up: comparable.filter((n) => n.formal.signal > 0).length,
        total: pool.length,
        reviewed: pool.filter((n) => n.review?.done).length,
        n: k,
        median: k ? (values[i] + values[k - 1 - i]) / 2 : null,
        rate: k ? (100 * comparable.filter((n) => n.formal.signal > 0).length) / k : null,
      };
    })
    .filter((r) => r.total);
}
