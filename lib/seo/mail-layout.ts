import type { Item } from './store';
export type MailGroup = { label: string; rows: { row: Item; trigger: string[] }[] };
const escape = (v: unknown) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const valid = (n: any) => n != null && Number.isFinite(+n);
const fmt = (n: any) => (valid(n) ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 }) : '—');
const table =
  'width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px;line-height:1.55;font-variant-numeric:tabular-nums"';
const metrics = ['clicks', 'impressions', 'position'];
const labels = ['点击', '展示', '平均排名'];
function diff(now: number, prev: number, rank: boolean) {
  if (!valid(now) || !valid(prev)) return '';
  const change = Number((rank ? prev - now : now - prev).toFixed(1));
  if (!change) return '<span style="color:#767676">持平</span>';
  const amount = rank
    ? fmt(Math.abs(change)) + ' 位'
    : prev
      ? fmt(Math.abs(change / prev) * 100) + '%'
      : fmt(change);
  return (
    '<span style="color:' +
    (change > 0 ? '#007956' : '#ca3035') +
    '">' +
    (change > 0 ? '↑ ' : '↓ ') +
    (prev === 0 && !rank ? '新增 ' : '') +
    amount +
    '</span>'
  );
}
export function layout(
  site: string,
  kind: string,
  period: Item,
  total: Item,
  groups: MailGroup[],
  partial: boolean,
) {
  const alert = kind === 'alert',
    count = groups.reduce((n, g) => n + g.rows.length, 0);
  const title = alert ? '搜索异常提醒' : '搜索表现周报';
  const range = (p: Item) => escape(p.start) + ' – ' + escape(p.end);
  const cards = metrics
    .map(
      (key, i) =>
        '<td width="33%" style="vertical-align:top;padding:12px 3px;background:#f7f8fa;border-top:3px solid ' +
        ['#4285f4', '#8257cc', '#e49b26'][i] +
        ';text-align:center;color:#666">' +
        labels[i] +
        '<div style="color:#121212;font-size:20px;font-weight:650">' +
        fmt(total[key]) +
        '</div>上期 ' +
        fmt(total['prev_' + key]) +
        '<br>' +
        diff(total[key], total['prev_' + key], i === 2) +
        '</td>',
    )
    .join('');
  const detail: string[] = [];
  const sections = groups
    .map(({ label, rows }) => {
      const render = ({ row: r, trigger }: MailGroup['rows'][number], idx: number) => {
        const name = escape(r.name || r.keyword || '—');
        const mark = alert
          ? '<br><span style="font-size:11px;color:#365f9b">触发 · ' + escape(trigger.join('、')) + '</span>'
          : '';
        if (idx >= 8 && rows.length > 10)
          return (
            '<tr><td dir="auto">' +
            name +
            mark +
            '</td>' +
            metrics
              .map((k) => '<td align="right">' + fmt(r['prev_' + k]) + ' → ' + fmt(r[k]) + '</td>')
              .join('') +
            '</tr>'
          );
        return (
          '<tr style="border-bottom:1px solid #e5e5e5"><td style="padding:11px 4px 11px 0;font-weight:500"><span dir="auto">' +
          name +
          '</span>' +
          mark +
          '</td>' +
          metrics
            .map(
              (k, i) =>
                '<td align="right" style="padding:10px 0"><div style="color:#757575;font-size:11px">' +
                fmt(r['prev_' + k]) +
                ' →</div><b>' +
                fmt(r[k]) +
                '</b><br>' +
                diff(r[k], r['prev_' + k], i === 2) +
                '</td>',
            )
            .join('') +
          '</tr>'
        );
      };
      const heading =
        '<tr style="color:#686868;font-size:12px"><th width="36%" align="left" style="padding:6px 0">名称</th><th align="right">点击</th><th align="right">展示</th><th align="right">排名</th></tr>';
      const list = rows.map(render);
      if (list.length > 10)
        detail.push(
          '<h3 style="font-size:14px">' +
            label +
            ' · 其余 ' +
            (list.length - 8) +
            ' 项</h3><table ' +
            table +
            '>' +
            heading +
            list.splice(8).join('') +
            '</table>',
        );
      return (
        '<h2 style="margin:26px 0 5px;font-size:16px">' +
        label +
        ' <span style="color:#767676;font-weight:400;font-size:13px">' +
        rows.length +
        '</span></h2>' +
        (rows.length ? '<table ' + table + '>' + heading + list.join('') + '</table>' : '暂无匹配项')
      );
    })
    .join('');
  const head =
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f6f7f9;color:#121212;font:14px/1.6 Inter,Arial,sans-serif"><div style="max-width:640px;margin:0 auto;background:#fff;padding:22px 4%;overflow-wrap:anywhere;word-break:break-word"><div style="font-weight:bold;font-size:14px"><span style="color:#4285f4">▮▮▮</span> Search Console Studio</div><div style="margin:16px 0 4px;color:#626262">' +
    escape(site) +
    '</div><h1 style="font-size:24px;margin:0 0 6px">' +
    title +
    '</h1><div style="font-size:13px;color:#606060;margin-bottom:18px">本期　' +
    range(period.current) +
    '<br>上期　' +
    range(period.previous) +
    '</div><table role="presentation" ' +
    table +
    '><tr>' +
    cards +
    '</tr></table><p style="margin:16px 0;padding:10px 12px;border-left:3px solid #4285f4;background:#f0f6ff">' +
    (alert ? count + ' 项达到提醒阈值' : '共 ' + count + ' 项监测记录') +
    ' · 各组按点击变化量排序<br><span style="font-size:12px;color:#555">上期 → 本期　排名 ↑ 表示排名提升</span></p>' +
    sections;
  const tail =
    '<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e5e5;color:#696969;font-size:12px">' +
    (partial ? '部分明细受接口返回数量限制，仅统计已读取的记录。<br>' : '') +
    'Google Search Console　·　Search Console Studio</div></div></body></html>';
  const html = head + detail.join('') + tail;
  return new TextEncoder().encode(html).length > 88000
    ? head + '<p>长表已精简，更多明细请查看工作台或纯文本版本。</p>' + tail
    : html;
}
