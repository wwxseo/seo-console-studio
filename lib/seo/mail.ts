import { gaRead } from './ga';
import { layout, type MailGroup } from './mail-layout';
import { parseGmail, refreshGmail, sendGmail } from './gmail';
import { Issue, runTool } from './provider';
import { read, put, textArg, siteArg, type Item, dateAt, once } from './store';
import { decrypt, encrypt } from './accounts';
import { emailAddress } from './access';
import { ranked } from './workspace';
const settings = '@report-email:',
  server = '@outgoing-mail';
const variant = (kind: string) => (kind === 'weekly' ? '每周报告' : '突发增长 / 下降提醒');
export const defaultRules = { clicks: 30, impressions: 30, position: 5, minClicks: 20, minViews: 100 };
const labels: Item = { keywords: '已跟踪关键词', pages: '页面分组', topics: '主题分组' };
type Rules = typeof defaultRules;
const init = (email: string) => ({
  email,
  weekly: false,
  alert: false,
  watch: { keywords: true, pages: true, topics: true },
  ...defaultRules,
});
const scope = (data: Item) => {
  if (
    !data.watch ||
    Object.keys(labels).some((k) => typeof data.watch[k] !== 'boolean') ||
    !Object.keys(labels).some((k) => data.watch[k])
  )
    throw new Issue(400, '请至少选择一个监测范围。');
  const rules: Item = {};
  for (const key of Object.keys(defaultRules)) {
    if (
      !Number.isInteger(data[key]) ||
      data[key] < (key.startsWith('min') ? 0 : 1) ||
      data[key] > (key.startsWith('min') ? 1e9 : key === 'position' ? 1000 : 100000)
    )
      throw new Issue(400, '请检查触发阈值。');
    rules[key] = data[key];
  }
  return {
    ...rules,
    email: emailAddress(data.email),
    watch: Object.fromEntries(Object.keys(labels).map((k) => [k, data.watch[k]])),
    ga4: data.ga4 === true,
    weekly: data.weekly === true,
    alert: data.alert === true,
  };
};
export function hits(r: Item, d: Rules) {
  const crosses = (curr: number, prev: number, min: number, threshold: number) =>
    prev > 0 && Math.max(curr, prev) >= min && Math.abs(curr - prev) * 100 >= prev * threshold;
  const checks = [];
  if (crosses(r.clicks, r.prev_clicks, d.minClicks, d.clicks)) checks.push('点击');
  if (crosses(r.impressions, r.prev_impressions, d.minViews, d.impressions)) checks.push('展示');
  if (
    r.position != null &&
    r.prev_position != null &&
    Math.max(r.impressions, r.prev_impressions) >= d.minViews &&
    Math.abs(r.position - r.prev_position) >= d.position
  )
    checks.push('排名');
  return checks;
}
export function due(d: Item, now = new Date(Date.now())) {
  const tz = new Date(now.getTime() + 28800000),
    time = tz.getUTCHours() * 60 + tz.getUTCMinutes(),
    date = tz.toISOString().slice(0, 10);
  return ['alert', 'weekly'].filter(
    (k) =>
      d[k] &&
      d['done_' + k] !== date &&
      !(
        d['attempt_' + k]?.day === date &&
        (d['attempt_' + k].sending || d['attempt_' + k].until > now.getTime() || d['attempt_' + k].tries >= 3)
      ) &&
      (k === 'alert' ? time >= 510 : time >= 540 && tz.getUTCDay() === 1),
  );
}
const asText = (v: any) =>
  v == null || !Number.isFinite(+v) ? '—' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
function line(r: Item) {
  return [
    r.name || r.keyword || '全站',
    '点击 ' + asText(r.prev_clicks) + ' → ' + asText(r.clicks),
    '展示 ' + asText(r.prev_impressions) + ' → ' + asText(r.impressions),
    '排名 ' + asText(r.prev_position) + ' → ' + asText(r.position),
  ].join('   ');
}
const strip = (s: string) => s.replace(/^(?:https?:\/\/|sc-domain:)/, '').replace(/\/$/, '');
async function pageData(env: Cloudflare.Env, user: string, site: string, period: Item) {
  const local = (await read<Item[]>(env, user, 'groups:' + site, [])).value;
  const pref = local.filter((x) => x.kind === 'content' && !x.hidden);
  const remote = await runTool(env, 'get_segment_trends', { site_url: site, days: 7, include_daily: false });
  const rows = (remote.groups || []).filter(
    (g: Item) => g.id?.startsWith('page-') && !local.some((x) => x.id === g.id),
  );
  for (const e of pref.slice(0, 12)) {
    const filters = [e, ...(e.more_conditions || [])].map((c) => ({
      dimension: c.dimension,
      operator: c.operator,
      expression: c.expression,
    }));
    const retrieve = async (range: Item) => {
      const r = await runTool(env, 'query_gsc', {
        site_url: site,
        start_date: range.start,
        end_date: range.end,
        dimension_filter_groups: [{ filters }],
      });
      return r.rows?.[0] || { clicks: 0, impressions: 0 };
    };
    const [a, b] = await Promise.all([retrieve(period.current), retrieve(period.previous)]);
    rows.push({
      name: e.name,
      ...a,
      prev_clicks: b.clicks,
      prev_impressions: b.impressions,
      prev_position: b.position,
    });
  }
  return { rows, partial: pref.length > 12 || remote.total_presets > remote.groups?.length };
}
export async function mailReport(
  env: Cloudflare.Env,
  user: string,
  site: string,
  config: Item,
  kind: string,
) {
  const args = { site_url: site, days: 7 };
  const { totals, period } = await runTool(env, 'get_dashboard', args);
  if (!totals || !period?.current) throw new Issue(502, '没有可用的周对比数据。');
  const changes = await read<Item>(env, user, 'workspace:changes', {});
  const { watch } = config;
  const [kw, pg, tp] = await Promise.all([
    watch.keywords ? ranked(env, user, args, changes.value[site]?.removed || [], true) : null,
    watch.pages ? pageData(env, user, site, period) : null,
    watch.topics ? runTool(env, 'get_topic_clusters', { ...args, include_queries: false }) : null,
  ]);
  const anyPartial = kw?.truncated || pg?.partial || tp?.truncated;
  const available: Record<string, Item[]> = {
    keywords: kw?.keywords || [],
    pages: pg?.rows || [],
    topics: tp?.clusters || [],
  };
  const groups: MailGroup[] = [];
  const sections: string[] = [];
  let matched = 0;
  for (const name of Object.keys(available)) {
    if (!watch[name]) continue;
    const rows = available[name]
      .map((x) => ({ row: x, trigger: hits(x, config as Rules) }))
      .filter((e) => kind === 'weekly' || e.trigger.length)
      .sort(
        (a, b) => Math.abs(b.row.clicks - b.row.prev_clicks) - Math.abs(a.row.clicks - a.row.prev_clicks),
      );
    groups.push({ label: labels[name], rows });
    matched += rows.length;
    sections.push(
      labels[name] +
        ' (' +
        rows.length +
        ')\n' +
        (rows
          .map((v) => line(v.row) + (kind === 'alert' ? '   达到阈值 ' + v.trigger.join('、') : ''))
          .join('\n') || '暂无匹配项'),
    );
  }
  let ga = '';
  if (config.ga4) {
    try {
      const values = await Promise.all(
        [period.previous, period.current].map(async (p) => {
          const out = await gaRead(env, user, {
            site_url: site,
            view: 'totals',
            start_date: p.start,
            end_date: p.end,
          });
          if (out.limited || !out.rows.length) throw Error();
          return out.rows[0] as Item;
        }),
      );
      ga =
        'GA4 · ' +
        [
          ['sessions', '会话'],
          ['whatsapp_click', 'WhatsApp 点击'],
          ['generate_lead', 'generate_lead'],
          ['form_submit', '表单提交'],
        ]
          .map(([k, l]) => {
            const [a, b] = values.map((x) => x[k]);
            const alert =
              a > 0 && Math.max(a, b) >= config.minClicks && Math.abs(b - a) * 100 >= a * config.clicks;
            if (alert) matched++;
            return l + ' ' + a + ' → ' + b + (alert ? '（达到阈值）' : '');
          })
          .join('　') +
        '。事件不代表有效询盘。';
    } catch {
      ga = 'GA4 数据不可用，本次未判定 GA4 异常。';
    }
    sections.push(ga);
  }
  const subject = strip(site) + ' · ' + variant(kind) + ' · ' + period.current.end;
  const text = [
    subject,
    period.current.start +
      ' 至 ' +
      period.current.end +
      '   对比   ' +
      period.previous.start +
      ' 至 ' +
      period.previous.end,
    line(totals),
    ...sections,
    ...(anyPartial ? ['部分明细受接口返回数量限制，以上仅包含已读取的记录。'] : []),
    '数据来源 Google Search Console · Search Console Studio',
  ].join('\n\n');
  return {
    subject,
    text,
    html: layout(strip(site), kind, period, totals, groups, !!anyPartial).replace(
      '</body>',
      ga ? '<div style="max-width:640px;margin:16px auto;font-size:14px">' + ga + '</div></body>' : '</body>',
    ),
    matched,
    kind,
    partial: !!anyPartial,
  };
}
async function deliver(
  from: string,
  token: string | ReturnType<typeof parseGmail>,
  to: string,
  report: Item,
  id: string,
  dispatch?: () => Promise<void>,
) {
  if (typeof token !== 'string')
    return sendGmail(token, from, to, report.subject, report.text, id, report.html, dispatch);
  await dispatch?.();
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
      headers: {
        Authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({ from, to: [to], subject: report.subject, text: report.text, html: report.html }),
    });
  } catch {
    throw new Issue(502, '连接邮件服务中断，请核对服务商记录，避免重复发送。');
  }
  if (!res.ok)
    throw Object.assign(new Issue(502, '邮件服务返回 HTTP ' + res.status + '，请核对发件域名和授权。'), {
      rejected: res.status < 500 && res.status !== 408,
    });
  const info = (await res.json()) as Item;
  if (!info.id) throw new Issue(502, '邮件服务未返回收件编号，请核对发送记录。');
  return { accepted: true };
}
type Actor = { id: string; email: string };
export async function mailControl(env: Cloudflare.Env, user: Actor, b: Item) {
  const site = siteArg(b.site),
    key = settings + site,
    id = user.id;
  const [s, sender] = await Promise.all([
    read<Item>(env, id, key, init(user.email)),
    read<Item>(env, id, server, {}),
  ]);
  const current = () => ({
    ...s.value,
    updated: s.updated,
    from: sender.value.from || '',
    configured: !!sender.value.sealed,
    provider: sender.value.provider || (sender.value.sealed ? 'resend' : 'gmail'),
    senderVersionActive: s.value.senderVersion,
    senderVersion: sender.updated,
  });
  if (b.action === 'status') return current();
  if (b.action === 'configure' || b.action === 'disconnect') {
    if (b.confirmed !== true || b.senderVersion !== sender.updated)
      throw new Issue(409, '请重新加载发件设置。');
    if (b.action === 'configure') {
      if (b.provider === 'gmail') {
        const from = emailAddress(b.from),
          grant = parseGmail(textArg(b.token, 8192));
        await refreshGmail(grant);
        sender.value = { from, provider: 'gmail', sealed: await encrypt(env, id, server, grant) };
      } else {
        if (b.provider !== undefined && b.provider !== 'resend') throw new Issue(400, '请选择发件服务。');
        const from = emailAddress(b.from),
          token = textArg(b.token, 500);
        if (!/^re_[\w.-]{12,}$/.test(token)) throw new Issue(400, '请检查 Resend API Key。');
        sender.value = { from, sealed: await encrypt(env, id, server, token) };
      }
    } else sender.value = {};
    sender.updated = await put(env, id, server, sender.value, sender.updated);
    return current();
  }
  if (b.action === 'save') {
    if (b.confirmed !== true || b.updated !== s.updated) throw new Issue(409, '请重新加载邮件设置。');
    const value = scope(b.config || {});
    if (value.weekly || value.alert) {
      if (!sender.value.sealed) throw new Issue(400, '请先配置发件服务。');
      if (b.consent !== true) throw new Issue(403, '请确认收件邮箱、监测范围与发件时间。');
    }
    s.value = { ...s.value, ...value, senderVersion: sender.updated, error: '' };
    s.updated = await put(env, id, key, s.value, s.updated);
    return current();
  }
  if (!['weekly', 'alert'].includes(b.kind) && b.action !== 'tick') throw new Issue(400, '请选择邮件类型。');
  if (b.action === 'preview') {
    const report = await mailReport(env, id, site, s.value, b.kind);
    const proof = sender.value.sealed
      ? await encrypt(env, id, key + '-test', {
          report,
          to: s.value.email,
          nonce: crypto.randomUUID(),
          expiry: Date.now() + 600000,
          updated: s.updated,
          version: sender.updated,
        })
      : '';
    return { ...report, proof, to: s.value.email };
  }
  if (!sender.value.sealed || (s.value.senderVersion !== sender.updated && b.action === 'tick')) {
    if (b.action === 'tick') return { idle: true };
    throw new Issue(400, '请先配置发件服务。');
  }
  const token = await decrypt(env, id, server, sender.value.sealed);
  if (b.action === 'send') {
    if (b.confirmed !== true || !b.proof) throw new Issue(403, '请先核对测试邮件内容。');
    const p = await decrypt(env, id, key + '-test', b.proof);
    if (
      p.to !== s.value.email ||
      p.expiry < Date.now() ||
      p.updated !== s.updated ||
      p.version !== sender.updated ||
      b.kind !== p.report.kind
    )
      throw new Issue(409, '配置有变更或预览已过期，请重新预览。');
    await once(env, 'mail', p.nonce);
    return deliver(
      sender.value.from,
      token,
      p.to,
      {
        ...p.report,
        subject: (typeof token === 'string' ? '[测试] ' : '[Gmail API 测试] ') + p.report.subject,
      },
      p.nonce,
    );
  }
  if (b.action !== 'tick') throw new Issue(400, '无效的邮件操作。');
  const available = due(s.value);
  const kind = b.kind ? available.find((k) => k === b.kind) : available[0];
  if (!kind) return { idle: true };
  const day = dateAt(),
    slot = 'attempt_' + kind;
  const previous = s.value[slot]?.day === day ? s.value[slot] : undefined;
  const nonce = previous?.nonce || crypto.randomUUID();
  const attempt = {
    day,
    nonce,
    until: Date.now() + 180000,
    tries: (previous?.tries || 0) + 1,
    sending: false,
  };
  s.value[slot] = attempt;
  s.updated = await put(env, id, key, s.value, s.updated);
  try {
    const report = await mailReport(env, id, site, s.value, kind);
    const result =
      kind === 'alert' && !report.matched
        ? { skipped: true }
        : await (async () => {
            const fresh = await read<Item>(env, id, key, {}),
              active = await read<Item>(env, id, server, {});
            if (fresh.updated !== s.updated || active.updated !== sender.updated)
              throw new Issue(409, '发件配置已变更，本次发送已取消。');
            if (dateAt() !== day) throw new Issue(409, '发送日期已变更。');
            // Persist the uncertain state before dispatch. A timeout after
            // acceptance must never cause a second Gmail delivery.
            const dispatch = async () => {
              attempt.sending = true;
              s.updated = await put(env, id, key, s.value, s.updated);
            };
            return deliver(sender.value.from, token, s.value.email, report, nonce, dispatch);
          })();
    s.value['done_' + kind] = day;
    delete s.value[slot];
    s.value.last = { date: day, kind, ...result };
    s.value.error = '';
    await put(env, id, key, s.value, s.updated);
    return result;
  } catch (e) {
    if (attempt.sending && (e as any)?.rejected === true) attempt.sending = false;
    attempt.until = Date.now() + 300000;
    s.value.error = e instanceof Issue ? e.message : '邮件处理失败。';
    try {
      await put(env, id, key, s.value, s.updated);
    } catch {}
    throw e;
  }
}
