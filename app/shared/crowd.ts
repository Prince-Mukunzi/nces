import { comesTo, shiftNow, shiftStart } from './time.ts';
import type { EventInfo, Visit } from './types.ts';

type Coming = { people: number; days: number[]; shifts: number[]; visits: Visit[]; registered: boolean };
export type Crowd = { total: number; here: number; shifts: { expected: number; came: number }[] };

const HOUR = 3_600_000;

// Many people leave without telling anyone, so an open visit only carries into later shifts the person planned to attend.
export function wasIn(event: EventInfo, guest: Pick<Coming, 'days' | 'shifts' | 'visits'>, shift: number, now: number): boolean {
  const from = shiftStart(event, shift);
  const to = from + event.shiftHours * HOUR;
  if (from > now) return false;
  return guest.visits.some(([cameAt, leftAt]) => {
    const came = Math.max(new Date(cameAt).getTime(), shiftStart(event, 1));
    if (came >= to) return false;
    if (leftAt) return new Date(leftAt).getTime() > from;
    return came >= from || comesTo(event, guest, shift);
  });
}

export const headcount = (guests: { people: number }[]) => guests.reduce((n, g) => n + g.people, 0);

export function crowdOf(event: EventInfo, guests: Coming[], now: number): Crowd {
  const registered = guests.filter((g) => g.registered);
  const current = shiftNow(event, now);
  return {
    total: headcount(registered),
    here: headcount(guests.filter((g) => g.visits.some(([, left]) => !left) && (current === null || wasIn(event, g, current, now)))),
    shifts: Array.from({ length: event.shifts }, (_, i) => ({
      expected: headcount(registered.filter((g) => comesTo(event, g, i + 1))),
      came: headcount(guests.filter((g) => wasIn(event, g, i + 1, now))),
    })),
  };
}
