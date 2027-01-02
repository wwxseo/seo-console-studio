'use client';
import { useContext } from 'react';
import { Work } from './data';
import dictionary from './en.json';

import upgrade from './upgrade-en.json';

const english: Record<string, string> = { ...dictionary, ...upgrade };
export function translate<T>(v: T): T {
  if (typeof v !== 'string') return v;
  const raw = v.trim().replace(/\s+/g, ' ');
  if (!raw) return v;
  if (Object.hasOwn(english, raw)) {
    const prefix = v.match(/^\s*/)?.[0] || '';
    const suffix = v.match(/\s*$/)?.[0] || '';
    return (prefix + english[raw] + suffix) as T;
  }
  const duration = raw.match(/^(\d+) (天|个月|天前)$/);
  if (duration)
    return (duration[1] +
      ' ' +
      (duration[2] === '天前' ? 'days ago' : duration[2] === '个月' ? 'months' : 'days')) as T;
  const date = raw.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日$/);
  if (date)
    return ((date[1] ? date[1] + '-' : '') + date[2].padStart(2, '0') + '-' + date[3].padStart(2, '0')) as T;
  return v;
}
const passthrough = <T>(s: T): T => s;
export function useText() {
  const context = useContext(Work);
  return context?.profile?.lang === 'en' ? translate : passthrough;
}
