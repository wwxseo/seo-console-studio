import { Globe, Monitor, MousePointer2, Smartphone, Tablet } from 'lucide-react';

const brands = new Map([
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
  ['Pinterest', 'pinterest'],
]);

export function SourceIcon({ source }: { source: string }) {
  const brand = brands.get(source);
  const Icon = source === '直接访问' ? MousePointer2 : Globe;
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
