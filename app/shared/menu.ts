import { clockLabel } from './time.ts';
import type { Line, Section } from './types.ts';

/** `where` is the line under the title. `collect` is where a paid order is shown. No hours means all day. */
export type SectionInfo = { key: Section; title: string; where: string; collect: string; hours: [string, string] | null };
export const SECTIONS: SectionInfo[] = [
  { key: 'snacks', title: 'Snacks & drinks', where: 'Main hall and Big tent, all day', collect: 'Main hall or Big tent', hours: null },
  { key: 'lunch', title: 'Lunch', where: 'Restaurant, self-service', collect: 'Restaurant', hours: ['13:00', '15:00'] },
  { key: 'breakfast', title: 'Breakfast', where: 'Restaurant, self-service', collect: 'Restaurant', hours: ['07:00', '10:00'] },
  { key: 'hot', title: 'Hot drinks', where: 'Restaurant', collect: 'Restaurant', hours: null },
];

export const hoursOf = ({ hours }: SectionInfo) => (hours ? hours.join('–') : '');
export function sectionOpen(key: Section, now: number): boolean {
  const hours = SECTIONS.find((s) => s.key === key)?.hours;
  const clock = clockLabel(now);
  return !hours || (clock >= hours[0] && clock < hours[1]);
}

/** The sections of an order, in menu order, each with its own lines. */
export const partsOf = (lines: Line[]) => SECTIONS.map((section) => ({ section, lines: lines.filter((l) => l.section === section.key) })).filter((p) => p.lines.length > 0);
export const lineLabel = (l: Pick<Line, 'name' | 'choice' | 'qty'>, t = (text: string) => text) => `${l.qty} ${t(l.name)}${l.choice ? ` (${t(l.choice)})` : ''}`;
