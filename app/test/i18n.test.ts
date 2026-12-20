import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { rw } from '../web/src/rw.ts';

const read = (dir: string) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && f !== 'rw.ts').map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');

function phrases(): string[] {
  const web = read('web/src');
  const server = read('server');
  const found = new Set<string>();
  const add = (re: RegExp, text: string) => { for (const m of text.matchAll(re)) if (m[1] && /[A-Za-z]{2}/.test(m[1])) found.add(m[1].replace(/\\'/g, "'")); };
  for (const call of web.matchAll(/\bt\(((?:[^()]|\([^()]*\))*)\)/g)) {
    for (const m of (call[1] ?? '').matchAll(/([=!]==\s*)?'((?:[^'\\]|\\.)*)'/g)) if (!m[1] && m[2]) found.add(m[2]);
  }
  add(/<Button[^>]*onClick=\{\(\) => run\([^)]*, '([A-Z][^']+)'\)/g, web);
  for (const m of (/\{\['We can’t find[^\]]*\]/.exec(web)?.[0] ?? '').matchAll(/'([^']+)'/g)) if (m[1]) found.add(m[1]);
  add(/label: '([^']+)', need/g, web);
  add(/\['\w+', '([^']+)'\]/g, web);
  add(/\['\w+', '([^']+)', '[^']+'\]/g, web);
  add(/\['\w+', '[^']+', '([^']+)'\]/g, web);
  add(/(?:number|text|clock)\('([^']+)'/g, web);
  add(/\['([^']+)', (?:staff|orders|food|'show|'(?:new|accepted|onway|delivered)')/g, web);
  add(/\['([A-Z][^']+ room)', \d/g, web);
  add(/new Fail\(\d+, '\w+', '((?:[^'\\]|\\.)*)'/g, server);
  add(/message: '((?:[^'\\]|\\.)*)'/g, server);
  const seed = readFileSync('server/seed.ts', 'utf8');
  for (const m of seed.matchAll(/\['([^']+)', '([^']*)', \d+\]/g)) { if (m[1]) found.add(m[1]); if (m[2]) found.add(m[2]); }
  return [...found].filter((p) => /^[A-Z{]|^(full day|shift|someone else|hasn)/.test(p) && !/^(POST|PUT|GET|DELETE)$/.test(p)).sort();
}

test('every phrase on screen has Kinyarwanda', () => {
  expect(phrases().filter((p) => !(p in rw))).toEqual([]);
});

test('translations keep their blanks', () => {
  const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
  expect(Object.entries(rw).filter(([en, text]) => blanks(en) !== blanks(text)).map(([en]) => en)).toEqual([]);
});
