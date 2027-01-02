// The lead context supplies a hostname, never a URL. Keep the initial session evidence immutable.
export const aiSources = [
  'ChatGPT',
  'Gemini',
  'Claude',
  'Perplexity',
  'Copilot',
  'Grok',
  'DeepSeek',
  'Kimi',
  '豆包',
  '通义千问',
  'Meta AI',
  'You.com',
];
const providers: [string, string, string][] = [
  ['Gmail', 'mail.google.com', 'gmail'],
  ['Outlook', 'outlook.live.com outlook.office.com outlook.office365.com outlook.com', 'outlook hotmail'],
  ['Gemini', 'gemini.google.com bard.google.com', 'gemini bard'],
  ['ChatGPT', 'chatgpt.com chat.openai.com', 'chatgpt'],
  ['Claude', 'claude.ai', 'claude'],
  ['Perplexity', 'perplexity.ai', 'perplexity'],
  ['Copilot', 'copilot.microsoft.com copilot.cloud.microsoft', 'copilot microsoft_copilot'],
  ['Grok', 'grok.com', 'grok'],
  ['DeepSeek', 'deepseek.com', 'deepseek'],
  ['Kimi', 'kimi.com kimi.moonshot.cn', 'kimi'],
  ['豆包', 'doubao.com', 'doubao 豆包'],
  ['通义千问', 'qwen.ai qianwen.com tongyi.aliyun.com', 'qwen tongyi 通义千问'],
  ['Meta AI', 'meta.ai', 'meta_ai metaai'],
  ['You.com', 'you.com', 'youcom'],
  ['Messenger', 'messenger.com m.me', 'messenger'],
  ['WhatsApp', 'whatsapp.com wa.me', 'whatsapp wa'],
  ['Telegram', 'telegram.org t.me', 'telegram tg'],
  ['微信', 'weixin.qq.com wechat.com', 'wechat weixin 微信'],
  ['Facebook', 'facebook.com fb.com fb.me', 'fb facebook'],
  ['Instagram', 'instagram.com', 'ig instagram'],
  ['LinkedIn', 'linkedin.com lnkd.in', 'linkedin'],
  ['TikTok', 'tiktok.com', 'tiktok'],
  ['YouTube', 'youtube.com youtu.be', 'youtube yt'],
  [
    'Pinterest',
    'pinterest.com pin.it pinterest.co.uk pinterest.ca pinterest.fr pinterest.de pinterest.es pinterest.it pinterest.com.au pinterest.jp pinterest.com.mx pinterest.com.br pinterest.in pinterest.pt pinterest.ch pinterest.at pinterest.nz pinterest.ph',
    'pinterest',
  ],
  ['X', 'x.com twitter.com t.co', 'x twitter'],
  ['Reddit', 'reddit.com redd.it', 'reddit'],
  ['Quora', 'quora.com', 'quora'],
  ['Threads', 'threads.net threads.com', 'threads'],
  ['Bing 搜索', 'bing.com cn.bing.com m.bing.com', 'bing microsoftads microsoft_ads'],
  ['Yahoo 搜索', 'search.yahoo.com search.yahoo.co.jp', 'yahoo'],
  ['Yandex 搜索', 'yandex.ru yandex.com yandex.kz yandex.by yandex.com.tr ya.ru', 'yandex'],
  ['百度搜索', 'baidu.com m.baidu.com', 'baidu 百度'],
  ['Naver 搜索', 'search.naver.com naver.com', 'naver'],
  ['DuckDuckGo 搜索', 'duckduckgo.com', 'duckduckgo ddg'],
  ['Ecosia 搜索', 'ecosia.org', 'ecosia'],
  ['Brave 搜索', 'search.brave.com', 'brave'],
  ['Google 搜索', 'google.com', 'google'],
];
const ads = new Map([
  ['Google 搜索', 'Google Ads'],
  ['Bing 搜索', 'Bing Ads'],
  ...['Facebook', 'Instagram', 'LinkedIn', 'TikTok', 'Pinterest'].map(
    (x) => [x, x + ' Ads'] as [string, string],
  ),
]);
const domains = new Map<string, string>(),
  names = new Map<string, string>();
for (const [label, hosts, aliases] of providers) {
  for (const host of hosts.split(' ')) domains.set(host, label);
  for (const alias of aliases.split(' ')) names.set(alias, label);
}
const google = new Set(
  'com cat ad ae com.af com.ag com.ai am co.ao com.ar as com.au at az ba com.bd com.bh bi bj com.bn com.bo com.br bs bt co.bw by com.bz ca cd cf cg ch ci co.ck cl cm cn com.co co.cr com.cu cv com.cy cz de dj dk dm com.do dz com.ec ee com.eg es com.et fi com.fj fm fr ga ge gg com.gh com.gi gl gm gr com.gt gy com.hk hn hr ht hu co.id ie co.il im co.in iq is it je com.jm jo co.jp co.ke com.kh ki kg co.kr com.kw kz la com.lb li lk co.ls lt lu lv com.ly co.ma md me mg mk ml com.mm mn com.mt mu mv mw com.mx com.my co.mz com.na com.ng com.ni ne nl no com.np nr nu co.nz com.om com.pa com.pe com.pg com.ph com.pk pl pn com.pr ps pt com.py com.qa ro ru rw com.sa com.sb sc se com.sg sh si sk com.sl sn so sm sr st com.sv td tg co.th com.tj tk tl tm tn to com.tr tt com.tw co.tz com.ua co.ug co.uk com.uy co.uz com.vc co.ve vg co.vi com.vn vu ws rs co.za co.zm co.zw'
    .split(' ')
    .map((s) => 'google.' + s),
);
function platform(host: string) {
  if (google.has(host)) return 'Google 搜索';
  for (let part = host; part.includes('.'); part = part.slice(part.indexOf('.') + 1)) {
    const label = domains.get(part);
    if (label && (part === host || !['google.com', 'bing.com', 'baidu.com', 'naver.com'].includes(part)))
      return label;
  }
}
function clean(value: unknown, pattern: RegExp) {
  return typeof value === 'string' && value.length <= 64 && pattern.test(value) ? value : '';
}
export function referrerHost(host: unknown) {
  return typeof host === 'string' &&
    host.length <= 180 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)
      ? host
      : '';
}
export function classify(b: Record<string, unknown>) {
  const host = referrerHost(b.host);
  const utm = clean(b.utm, /^[a-z0-9._+-]+$|^(?:豆包|微信|百度|通义千问)$/);
  const medium = clean(b.medium, /^[a-z0-9_-]+$/);
  const click = b.click === 'google' || b.click === 'bing' ? b.click : '';
  const email = /^(email|e_mail|e-mail|newsletter)$/.test(medium);
  const paid =
    /^(cpc|ppc|paid|paid_social|paid-social|paidsocial|paid_search|paid-search|display|cpm|cpv|cpa|ads?)$/.test(
      medium,
    );
  const via = utm || email || paid ? 'UTM' : click ? '广告标识' : host ? '来源域名' : '无来源信息';
  const tag = utm.replace(/[-_]ads?$/, '');
  const origin =
    utm === 'microsoft_ads' || utm === 'microsoftads'
      ? 'Bing 搜索'
      : utm
        ? names.get(tag) || platform(tag)
        : click
          ? names.get(click)
          : platform(host);
  const ad = origin && ads.get(origin);
  const isAd = paid || utm === 'microsoftads' || tag !== utm || !!(click && origin === names.get(click));
  let source = origin || '其他来源';
  if (email || ['email', 'newsletter'].includes(utm))
    source = origin === 'Gmail' || origin === 'Outlook' ? origin : '邮件推广';
  else if (isAd) source = ad || '其他付费';
  else if (!origin && !utm) source = host ? '外链推荐' : b.direct === true ? '直接访问' : '未知来源';
  else if (origin?.includes('搜索') && medium && !['organic', 'search', 'seo'].includes(medium))
    source = '其他来源';
  const markerPlatforms=new Map([['fbclid','Meta'],['ttclid','TikTok'],['li_fat_id','LinkedIn'],['twclid','X'],['epik','Pinterest']]);
  const marks=Array.isArray(b.marks)?[...markerPlatforms.keys()].filter(k=>(b.marks as unknown[]).includes(k)):[];
  const hint=marks.length===1?markerPlatforms.get(marks[0]):undefined;
  const referred=platform(host);
  const matches=(a?:string,b?:string)=>!a||!b||a===b||(a==='Meta'&&['Facebook','Instagram','Messenger'].includes(b));
  const conflict=marks.length>1||!matches(hint,origin)||!matches(hint,referred)||!!(click&&utm&&origin!==names.get(click))||
    !!(email&&(click||marks.length))||!!(utm&&origin&&referred&&origin!==referred);
  const inferred=!utm&&!click&&!email&&!!hint&&!referred;
  if(inferred)source=paid&&ads.has(hint!)?ads.get(hint!)!:hint!;
  else if(marks.length>1&&!origin&&!utm&&!email)source='未知来源';
  const evidence=marks.length&&!utm&&!click&&!host&&!email?'点击标记':via;
  return {source,via:evidence,host,utm,medium,click,marks,conflict,inferred,restored:b.restored===true};
}
