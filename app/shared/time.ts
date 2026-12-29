import type { EventInfo, Slots, Stay, StayKind, UnitKind } from './types.ts';

const KIGALI = '+02:00';
const HOUR = 3_600_000;

/** `day` is null for a choice that takes every day. */
export type Choice = { slots: Slots; day: number | null; full: boolean; label: string };

type Times = Pick<EventInfo, 'firstDay' | 'days' | 'nights' | 'dayStarts' | 'midday' | 'dayEnds'>;
type Shifts = Pick<EventInfo, 'firstDay' | 'dayStarts' | 'shiftHours' | 'shifts' | 'openEarly'>;

const dayAt = (event: Pick<Times, 'firstDay'>, day: number, clock: string) =>
  new Date(`${event.firstDay}T${clock.slice(0, 5)}:00${KIGALI}`).getTime() + day * 24 * HOUR;

export type Lang = 'en' | 'rw';
const DAYS_RW = ['Ku cyumweru', 'Kuwa mbere', 'Kuwa kabiri', 'Kuwa gatatu', 'Kuwa kane', 'Kuwa gatanu', 'Kuwa gatandatu'];
const MONTHS_RW = ['Mutarama', 'Gashyantare', 'Werurwe', 'Mata', 'Gicurasi', 'Kamena', 'Nyakanga', 'Kanama', 'Nzeri', 'Ukwakira', 'Ugushyingo', 'Ukuboza'];
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const inKigali = (ms: number) => new Date(ms + 2 * HOUR);

export function dateLabel(ms: number, lang: Lang = 'en'): string {
  const d = inKigali(ms);
  const [days, months] = lang === 'rw' ? [DAYS_RW, MONTHS_RW] : [DAYS_EN, MONTHS_EN];
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}
export function clockLabel(ms: number): string {
  return inKigali(ms).toISOString().slice(11, 16);
}

export const localTime = (ms: number) => inKigali(ms).toISOString().slice(0, 16);
export const momentOf = (local: string) => new Date(`${local}:00${KIGALI}`).toISOString();

/** Today, then every day the event still has, as dates in Kigali. */
export function daysLeft(event: Shifts, now: number): string[] {
  const today = localTime(now).slice(0, 10);
  const last = localTime(shiftStart(event, event.shifts + 1)).slice(0, 10);
  const days = [today];
  for (let at = dayAt(event, 0, '12:00'); localTime(at).slice(0, 10) <= last; at += 24 * HOUR) days.push(localTime(at).slice(0, 10));
  return [...new Set(days.filter((day) => day >= today))];
}

export const dayName = (event: Times, day: number, lang: Lang = 'en') => dateLabel(dayAt(event, day, '12:00'), lang);

export function shiftStart(event: Shifts, shift: number): number {
  return dayAt(event, 0, event.dayStarts) + (shift - 1) * event.shiftHours * HOUR;
}
export function shiftNow(event: Shifts, now: number): number | null {
  const shift = Math.floor((now - shiftStart(event, 1)) / (event.shiftHours * HOUR)) + 1;
  return shift >= 1 && shift <= event.shifts ? shift : null;
}
export type Phase = 'before' | 'open' | 'after';
export const phaseOf = (event: Shifts, now: number): Phase => (now < shiftStart(event, 1) && !event.openEarly ? 'before' : now < shiftStart(event, event.shifts + 1) ? 'open' : 'after');

export function shiftLabel(event: Shifts, shift: number, lang: Lang = 'en'): string {
  const from = shiftStart(event, shift);
  return `${dateLabel(from, lang)}, ${clockLabel(from)}–${clockLabel(from + event.shiftHours * HOUR)}`;
}

const shiftDay = (event: Shifts, shift: number) => Math.floor(((shift - 1) * event.shiftHours) / 24);

export function slotsEnd(event: Times, kind: StayKind, slots: Slots): number {
  const day = Math.floor((slots[1] - 1) / 2);
  if (kind === 'room') return dayAt(event, day + 1, event.dayStarts);
  return dayAt(event, day, slots[1] % 2 === 1 ? event.midday : event.dayEnds);
}

export function slotsLabel(event: Times, kind: StayKind, slots: Slots, lang: Lang = 'en'): string {
  const day = Math.floor(slots[0] / 2);
  if (kind === 'room') {
    const nights = (slots[1] - slots[0]) / 2;
    const name = dayName(event, day, lang);
    if (lang === 'rw') return nights > 1 ? `Amajoro ${nights} guhera ${name}` : `Ijoro ryo ${name}`;
    return nights > 1 ? `${nights} nights from ${name}` : `Night of ${name}`;
  }
  if (slots[1] - slots[0] > 2) {
    const [days, from] = [(slots[1] - slots[0]) / 2, dayName(event, day, lang)];
    return lang === 'rw' ? `Iminsi ${days} yose guhera ${from}` : `${days} full days from ${from}`;
  }
  const parts = lang === 'rw' ? ['umunsi wose', 'mu gitondo', 'nyuma ya saa sita'] : ['full day', 'morning', 'afternoon'];
  const part = slots[1] - slots[0] === 2 ? parts[0] : slots[0] % 2 === 0 ? parts[1] : parts[2];
  return `${dayName(event, day, lang)}, ${part}`;
}

type Booking = { kind: StayKind | 'food'; stays: Stay[] };
export function staysLabel(event: Times, { kind, stays }: Booking, lang: Lang = 'en'): string {
  if (kind === 'food') return '';
  const times = stays.map((s) => slotsLabel(event, kind, s.slots, lang));
  return new Set(times).size > 1 ? stays.map((s, i) => `${s.unit}: ${times[i]}`).join('; ') : times[0] ?? '';
}
/** A room with the type that was booked, such as "ROOM 203 (Twin room)". */
const fullName = (s: Stay) => (s.unitId && s.type ? `${s.unit} (${s.type})` : s.unit);
export function placesOf(stays: Stay[], name = fullName): string {
  const names = stays.map(name);
  return [...new Set(names)].map((n) => { const many = names.filter((x) => x === n).length; return many > 1 ? `${n} ×${many}` : n; }).join(', ');
}
export function bookingLabel(event: Times, booking: Booking, lang: Lang = 'en'): string {
  const times = booking.stays.map((s) => (booking.kind === 'food' ? '' : slotsLabel(event, booking.kind, s.slots, lang)));
  return new Set(times).size > 1 ? booking.stays.map((s, i) => `${fullName(s)}: ${times[i]}`).join('; ') : `${placesOf(booking.stays)}, ${times[0] ?? ''}`;
}

export function choices(event: Times, kind: StayKind, now: number, lang: Lang = 'en'): Choice[] {
  const all: Slots[] = [];
  if (kind === 'room') {
    for (let d = 0; d < event.nights; d++) all.push([2 * d, 2 * d + 2]);
    if (event.nights > 1) all.push([0, 2 * event.nights]);
  } else {
    for (let d = 0; d < event.days; d++) all.push([2 * d, 2 * d + 2], [2 * d, 2 * d + 1], [2 * d + 1, 2 * d + 2]);
    if (event.days > 1) all.push([0, 2 * event.days]);
  }
  const started = (s: Slots) => kind !== 'room' && s[1] - s[0] >= 2 && now >= dayAt(event, s[0] / 2, event.midday);
  const firstNightOver = (s: Slots) => kind === 'room' && now >= dayAt(event, s[0] / 2 + 1, event.dayStarts);
  return all
    .filter((s) => slotsEnd(event, kind, s) > now && !started(s) && !firstNightOver(s))
    .map((slots) => ({ slots, day: slots[1] - slots[0] > 2 ? null : Math.floor(slots[0] / 2), full: slots[1] - slots[0] >= 2, label: slotsLabel(event, kind, slots, lang) }));
}

export const orderRef = (number: number) => `ORD-${String(number).padStart(4, '0')}`;

export const overlaps = (a: Slots, b: Slots) => a[0] < b[1] && b[0] < a[1];

export function stayPrice(unit: { kind: UnitKind; priceHalf: number | null; priceFull: number }, slots: Slots): number | null {
  const length = slots[1] - slots[0];
  if (length === 1) return unit.kind === 'room' ? null : unit.priceHalf;
  return unit.priceFull * (length / 2);
}
