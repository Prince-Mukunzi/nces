import { clockLabel, dateLabel, shiftStart } from '../../shared/time.ts';
import type { EventInfo } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import type { IconName } from './icons.tsx';

type Part = { name: string; icon: IconName; night: boolean };
export function partOf(event: EventInfo, shift: number): Part {
  const hour = Number(clockLabel(shiftStart(event, shift)).slice(0, 2));
  if (hour >= 4 && hour < 11) return { name: t('Morning'), icon: 'morning', night: false };
  if (hour >= 11 && hour < 17) return { name: t('Afternoon'), icon: 'afternoon', night: false };
  if (hour >= 17 && hour < 22) return { name: t('Evening'), icon: 'evening', night: false };
  return { name: t('Night'), icon: 'night', night: true };
}
export const dayOf = (event: EventInfo, shift: number) => Math.floor(((shift - 1) * event.shiftHours) / 24);
export const dayOfShift = (event: EventInfo, shift: number) => dateLabel(shiftStart(event, dayOf(event, shift) * (24 / event.shiftHours) + 1), lang());
export const hoursOf = (event: EventInfo, shift: number) => `${clockLabel(shiftStart(event, shift))}–${clockLabel(shiftStart(event, shift + 1))}`;
export const num = (n: number) => n.toLocaleString('en-US');
