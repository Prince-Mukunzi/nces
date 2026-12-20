import { clockLabel, dateLabel, shiftStart } from '../../shared/time.ts';
import type { EventInfo } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';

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

export function Ring({ value, max, big, small }: { value: number; max: number; big: string; small: string }) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const round = 2 * Math.PI * 50;
  return (
    <div class="ring" role="img" aria-label={`${big} ${small}`}>
      <svg viewBox="0 0 128 128" aria-hidden="true"><circle class="ring-edge" cx="64" cy="64" r="50" /><circle class="ring-back" cx="64" cy="64" r="50" />
        {share > 0 && <circle class="ring-fill" cx="64" cy="64" r="50" stroke-dasharray={`${share * round} ${round}`} transform="rotate(-90 64 64)" />}</svg>
      <span><b>{big}</b><small>{small}</small></span>
    </div>
  );
}

type ChartProps = { event: EventInfo; shifts: { expected: number; came: number }[]; current: number | null; mine: number[]; selected?: number; onPick?: (shift: number) => void };
export function ShiftChart({ event, shifts, current, mine, selected, onPick }: ChartProps) {
  const most = Math.max(1, ...shifts.flatMap((s) => [s.expected, s.came]));
  const days = [...new Set(shifts.map((_, i) => dayOf(event, i + 1)))];
  return (
    <div class="plot">{days.map((day) => (
      <section class="plot-day" key={day}>
        <div class="plot-cols">{shifts.map((s, i) => {
          const shift = i + 1;
          if (dayOf(event, shift) !== day) return null;
          const part = partOf(event, shift);
          const top = Math.max(s.expected, s.came);
          const inside = <>
            <b class="plot-n">{num(top)}</b>
            <span class="plot-bar">{top > 0 && <i style={`height:${(top / most) * 100}%`}>{s.came > 0 && <u style={`height:${(s.came / top) * 100}%`} />}</i>}</span>
            <span class="plot-x"><Icon name={part.icon} size={22} /><span>{part.name}</span><small>{clockLabel(shiftStart(event, shift))}</small></span>
            {(shift === current || mine.includes(shift)) && <span class="plot-mark">{shift === current ? t('Now') : t('You')}</span>}
          </>;
          const label = `${dayOfShift(event, shift)}, ${part.name}, ${hoursOf(event, shift)}: ${t('{n} expected', { n: s.expected })}${s.came ? `, ${t('{n} came', { n: s.came })}` : ''}`;
          return onPick ? <button type="button" class="plot-col" key={shift} aria-pressed={shift === selected} aria-label={label} onClick={() => onPick(shift)}>{inside}</button> : <div class="plot-col" key={shift} role="img" aria-label={label}>{inside}</div>;
        })}</div>
        <h3>{dayOfShift(event, day * (24 / event.shiftHours) + 1)}</h3>
      </section>
    ))}</div>
  );
}
