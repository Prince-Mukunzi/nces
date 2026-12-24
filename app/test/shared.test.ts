import { expect, test } from 'vitest';
import { cleanPhone, readAmount, readReceipts, readTxid } from '../shared/momo.ts';
import { choices, comesTo, shiftLabel, shiftNow, stayPrice, phaseOf } from '../shared/time.ts';
import { paid, sms } from './helpers.ts';

const event = { firstDay: '2026-12-30', days: 2, nights: 2, dayStarts: '05:00', midday: '12:00', dayEnds: '19:00' };
const at = (clock: string) => new Date(`2026-12-${clock}:00+02:00`).getTime();

test('reads the transaction ID from a message or a bare number', () => {
  expect(readTxid(paid('14782390112', 5000))).toBe('14782390112');
  expect(readTxid(' 1478 2390112 ')).toBe('14782390112');
  expect(readTxid("Wishyuye 5,000 RWF kuri ADEPR. Ikiguzi: 0 RWF. Nimero y'igikorwa: 11223344556.")).toBe('11223344556');
  expect(readTxid('I paid already')).toBeNull();
  expect(readAmount(paid('14782390112', 10000))).toBe(10000);
});

test('reads many receipts from one paste and ignores everything else', () => {
  const found = readReceipts(`${sms('111111111', 5000)}\n${sms('222222222', 10000, 'Brenda TESTER')}\n\nYour payment of 900 RWF to SHOP has been completed. TxId: 333333333`);
  expect(found.map((r) => [r.txid, r.amount, r.sender])).toEqual([['111111111', 5000, 'Alice TESTER'], ['222222222', 10000, 'Brenda TESTER']]);
  expect(readReceipts('Wakiriye 8,000 RWF avuye kuri ALICE (*123). TxId: 55667788990.')[0]).toMatchObject({ amount: 8000, txid: '55667788990', sender: 'ALICE' });
});

test('accepts the ways people type Rwandan numbers', () => {
  for (const typed of ['0781234567', '+250 781 234 567', '250781234567', '781234567', '00250781234567']) expect(cleanPhone(typed)).toBe('+250781234567');
  expect(cleanPhone('+32 470 12 34 56')).toBe('+32470123456');
  expect(cleanPhone('07812')).toBeNull();
});

test('tents are daytime only and past times disappear', () => {
  const labels = (clock: string, kind: 'tent' | 'room') => choices(event, kind, at(clock)).map((c) => c.label);
  expect(labels('20T10:00', 'tent')).toHaveLength(6);
  expect(labels('30T13:30', 'tent')).toEqual(['Wed 30 Dec, afternoon', 'Thu 31 Dec, full day', 'Thu 31 Dec, morning', 'Thu 31 Dec, afternoon']);
  expect(labels('30T21:00', 'tent')).toHaveLength(3);
  expect(labels('20T10:00', 'room')).toEqual(['Night of Wed 30 Dec', 'Night of Thu 31 Dec', '2 nights from Wed 30 Dec']);
  expect(labels('31T10:00', 'room')).toEqual(['Night of Thu 31 Dec']);
});

test('prices', () => {
  const tent = { kind: 'tent' as const, priceHalf: 5000, priceFull: 10000 };
  const room = { kind: 'room' as const, priceHalf: null, priceFull: 30000 };
  expect([stayPrice(tent, [0, 1]), stayPrice(tent, [2, 4]), stayPrice(room, [0, 2]), stayPrice(room, [0, 4])]).toEqual([5000, 10000, 30000, 60000]);
  expect(stayPrice(room, [0, 1])).toBeNull();
});

test('a transfer to a phone number has no ID, so it is not accepted as one', () => {
  const transfer = '*165*S*4000 RWF transferred to Alice TESTER (250780000000) at 2026-12-19 21:16:46 .Fee: 100RWF.Balance: 125979RWF.Dial *182*1*3# and send money abroad *RW#';
  expect(readTxid(transfer)).toBeNull();
  expect(readAmount(transfer)).toBe(4000);
  expect(readReceipts(transfer)).toEqual([]);
});

test('eight prayer shifts of six hours from 5 AM', () => {
  const shifts = { ...event, shiftHours: 6, shifts: 8 };
  expect(shiftNow(shifts, at('30T04:59'))).toBeNull();
  expect(shiftNow(shifts, at('30T05:00'))).toBe(1);
  expect(shiftNow(shifts, at('31T23:30'))).toBe(8);
  expect(shiftLabel(shifts, 8)).toBe('Thu 31 Dec, 23:00–05:00');
  expect(shiftLabel(shifts, 1, 'rw')).toBe('Kuwa gatatu 30 Ukuboza, 05:00–11:00');
});

test('people are expected in their shifts, or all day when they only chose a day', () => {
  const full = { ...event, shiftHours: 6, shifts: 8 };
  const shiftsOf = (days: number[], shifts: number[]) => [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => comesTo(full, { days, shifts }, n));
  expect(shiftsOf([0], [])).toEqual([1, 2, 3, 4]);
  expect(shiftsOf([1], [])).toEqual([5, 6, 7, 8]);
  expect(shiftsOf([0, 1], [6])).toEqual([6]);
  expect(shiftsOf([], [])).toEqual([]);
});

test('the test site is open before the date, and still ends', () => {
  const event = { firstDay: '2026-12-30', dayStarts: '05:00', shiftHours: 6, shifts: 8 };
  const early = Date.parse('2026-12-24T10:00:00+02:00');
  expect(phaseOf(event, early)).toBe('before');
  expect(phaseOf({ ...event, openEarly: true }, early)).toBe('open');
  expect(phaseOf({ ...event, openEarly: true }, Date.parse('2027-01-02T00:00:00+02:00'))).toBe('after');
});
