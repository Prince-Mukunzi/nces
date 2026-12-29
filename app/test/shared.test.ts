import { expect, test } from 'vitest';
import { cleanPhone } from '../shared/momo.ts';
import { choices, shiftLabel, shiftNow, stayPrice, phaseOf } from '../shared/time.ts';

const event = { firstDay: '2026-12-30', days: 2, nights: 2, dayStarts: '05:00', midday: '12:00', dayEnds: '19:00' };
const at = (clock: string) => new Date(`2026-12-${clock}:00+02:00`).getTime();

test('accepts the ways people type Rwandan numbers', () => {
  for (const typed of ['0781234567', '+250 781 234 567', '250781234567', '781234567', '00250781234567']) expect(cleanPhone(typed)).toBe('+250781234567');
  expect(cleanPhone('+32 470 12 34 56')).toBe('+32470123456');
  expect(cleanPhone('07812')).toBeNull();
});

test('tents are daytime only and past times disappear', () => {
  const labels = (clock: string, kind: 'tent' | 'room') => choices(event, kind, at(clock)).map((c) => c.label);
  expect(labels('20T10:00', 'tent')).toHaveLength(7);
  expect(labels('30T11:00', 'tent').at(-1)).toBe('2 full days from Wed 30 Dec');
  expect(labels('30T13:30', 'tent')).toEqual(['Wed 30 Dec, afternoon', 'Thu 31 Dec, full day', 'Thu 31 Dec, morning', 'Thu 31 Dec, afternoon']);
  expect(labels('30T21:00', 'tent')).toHaveLength(3);
  expect(labels('20T10:00', 'room')).toEqual(['Night of Wed 30 Dec', 'Night of Thu 31 Dec', '2 nights from Wed 30 Dec']);
  expect(labels('31T10:00', 'room')).toEqual(['Night of Thu 31 Dec']);
});

test('prices', () => {
  const tent = { kind: 'tent' as const, priceHalf: 5000, priceFull: 10000 };
  const room = { kind: 'room' as const, priceHalf: null, priceFull: 30000 };
  expect([stayPrice(tent, [0, 1]), stayPrice(tent, [2, 4]), stayPrice(tent, [0, 4]), stayPrice(room, [0, 2]), stayPrice(room, [0, 4])]).toEqual([5000, 10000, 20000, 30000, 60000]);
  expect(stayPrice(room, [0, 1])).toBeNull();
});

test('eight prayer shifts of six hours from 5 AM', () => {
  const shifts = { ...event, shiftHours: 6, shifts: 8 };
  expect(shiftNow(shifts, at('30T04:59'))).toBeNull();
  expect(shiftNow(shifts, at('30T05:00'))).toBe(1);
  expect(shiftNow(shifts, at('31T23:30'))).toBe(8);
  expect(shiftLabel(shifts, 8)).toBe('Thu 31 Dec, 23:00–05:00');
  expect(shiftLabel(shifts, 1, 'rw')).toBe('Kuwa gatatu 30 Ukuboza, 05:00–11:00');
});

test('the test site is open before the date, and still ends', () => {
  const event = { firstDay: '2026-12-30', dayStarts: '05:00', shiftHours: 6, shifts: 8 };
  const early = Date.parse('2026-12-24T10:00:00+02:00');
  expect(phaseOf(event, early)).toBe('before');
  expect(phaseOf({ ...event, openEarly: true }, early)).toBe('open');
  expect(phaseOf({ ...event, openEarly: true }, Date.parse('2027-01-02T00:00:00+02:00'))).toBe('after');
});
