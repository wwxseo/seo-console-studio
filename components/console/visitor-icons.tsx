import { Mail, Globe, Monitor, MousePointer2, Smartphone, Tablet } from 'lucide-react';

const brands = new Map([
  ['Yahoo 搜索', 'yahoo'],
  ['Yandex 搜索', 'yandex'],
  ['百度搜索', 'baidu'],
  ['Naver 搜索', 'naver'],
  ['DuckDuckGo 搜索', 'duckduckgo'],
  ['Ecosia 搜索', 'ecosia'],
  ['Brave 搜索', 'brave'],
  ['Copilot', 'copilot'],
  ['Grok', 'grok'],
  ['DeepSeek', 'deepseek'],
  ['Kimi', 'kimi'],
  ['豆包', 'doubao'],
  ['通义千问', 'qwen'],
  ['Meta AI', 'metaai'],
  ['You.com', 'you'],
  ['YouTube', 'youtube'],
  ['LinkedIn', 'linkedin'],
  ['X', 'x'],
  ['TikTok', 'tiktok'],
  ['Quora', 'quora'],
  ['Reddit', 'reddit'],
  ['Threads', 'threads'],
  ['WhatsApp', 'whatsapp'],
  ['微信', 'wechat'],
  ['Messenger', 'messenger'],
  ['Telegram', 'telegram'],
  ['Outlook', 'microsoftoutlook'],
  ['Gmail', 'gmail'],

  ['Google 搜索', 'google'],
  ['Google Ads', 'googleads'],
  ['Bing 搜索', 'bing'],
  ['Bing Ads', 'bing'],
  ['ChatGPT', 'openai'],
  ['Gemini', 'gemini'],
  ['Claude', 'claude'],
  ['Perplexity', 'perplexity'],
  ['Instagram', 'instagram'],
  ['Facebook', 'facebook'],
  ['Meta','meta'],
  ['Pinterest', 'pinterest'],
]);

export function SourceIcon({ source }: { source: string }) {
  const brand = brands.get(source) || brands.get(source.replace(/ Ads$/, ''));
  const Icon = source === '直接访问' ? MousePointer2 : source==='邮件推广' ? Mail : Globe;
  return brand ? (
    <img src={`/visitor-icons/${brand}.svg`} width={16} height={16} alt="" />
  ) : (
    <Icon aria-hidden="true" size={16} />
  );
}

export function DeviceIcon({ device }: { device: string }) {
  const Icon = device === '手机' ? Smartphone : device === '电脑' ? Monitor : device === '平板' ? Tablet : null;
  return Icon ? <Icon aria-hidden="true" size={16} strokeWidth={1.8} /> : null;
}
