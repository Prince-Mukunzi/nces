import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { rwTeam } from '../web/src/rw-team.ts';
import { rw } from '../web/src/rw.ts';

const TEAM = new Set(['team.tsx', 'book.tsx', 'admin.tsx', 'guests.tsx', 'money.tsx', 'shell.tsx', 'desk.ts', 'list.tsx', 'today.tsx', 'places.tsx', 'charts.tsx', 'care.tsx', 'clear.tsx', 'people.tsx', 'scan.tsx', 'rooms.tsx']);
const read = (dir: string, guestOnly = false) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/^rw/.test(f) && !(guestOnly && TEAM.has(f))).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');

function phrases(guestOnly = false): string[] {
  const web = read('web/src', guestOnly);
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
  add(/'((?:1|\{n\}|And 1|And \{n\}) (?:[^'\\]|\\.)*)'/g, web);
  add(/\['\w+', '([^']+)', '\w+'\]/g, web);
  add(/\[stats\.\w+, '([^']+)'\]/g, web);
  add(/^ +(?:<Sheet title=\{)?t\('((?:[^'\\]|\\.)*)'/gm, web);
  add(/new Fail\(\d+, '\w+', '((?:[^'\\]|\\.)*)'/g, server);
  add(/message: '((?:[^'\\]|\\.)*)'/g, server);
  const menu = readFileSync('shared/menu.ts', 'utf8');
  add(/(?:title|where|collect): '([^']+)'/g, menu);
  const seed = readFileSync('server/seed.ts', 'utf8');
  for (const m of seed.matchAll(/\['([^']+)', '([^']*)', \d+, '\w+'(?:, \[([^\]]*)\])?\]/g)) { if (m[1]) found.add(m[1]); if (m[2]) found.add(m[2]); for (const c of (m[3] ?? '').matchAll(/'([^']+)'/g)) if (c[1]) found.add(c[1]); }
  return [...found].filter((p) => /^[A-Z{1]|^(full day|shift|someone else|hasn)|^[a-z]+[a-z’]* [a-z{]/.test(p) && !/^(POST|PUT|GET|DELETE)$/.test(p)).sort();
}

test('every phrase on screen has Kinyarwanda', () => {
  expect(phrases().filter((p) => !(p in rw || p in rwTeam))).toEqual([]);
  expect(phrases(true).filter((p) => !(p in rw))).toEqual([]);
});

test('translations keep their blanks', () => {
  const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
  expect(Object.entries({ ...rw, ...rwTeam }).filter(([en, text]) => blanks(en) !== blanks(text)).map(([en]) => en)).toEqual([]);
});
