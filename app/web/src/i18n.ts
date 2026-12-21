import type { Lang } from '../../shared/time.ts';
import { rw } from './rw.ts';

function initial(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    if (saved === 'en' || saved === 'rw') return saved;
  } catch { /* storage can be blocked */ }
  return /^rw/i.test(navigator.language) ? 'rw' : 'en';
}

let words = rw;
export const addWords = (more: Record<string, string>) => { words = { ...words, ...more }; };

let current = initial();
document.documentElement.lang = current;

export const lang = () => current;

export function setLang(next: Lang) {
  current = next;
  document.documentElement.lang = next;
  try { localStorage.setItem('lang', next); } catch { /* storage can be blocked */ }
}

export function t(text: string, values: Record<string, string | number> = {}, language = current): string {
  const found = language === 'rw' ? words[text] ?? text : text;
  return found.replace(/\{(\w+)\}/g, (blank, key: string) => String(values[key] ?? blank));
}
