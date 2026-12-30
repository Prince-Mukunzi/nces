import { beforeEach, expect, test } from 'vitest';
import type { StaffState } from '../shared/types.ts';
import { call, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

let hotel: string;
let admin: string;
let room: string;
let tent: string;
let buyer: string;
let price: number;

beforeEach(async () => {
  await reset();
  await pool.query('update event set show_room = true');
  [hotel, admin, buyer] = [(await member('hotel')).token, (await member('admin')).token, await guest()];
  const { units, roomTypes } = await state(buyer);
  price = roomTypes[0]?.price ?? 0;
  [room, tent] = [uuid(), uuid()];
  expect((await call(buyer, 'POST', '/orders', { id: room, kind: 'room', stays: [{ roomType: roomTypes[0]?.name, slots: [0, 2] }], total: price })).status).toBe(200);
  expect((await call(buyer, 'POST', '/orders', { id: tent, kind: 'tent', stays: [{ unitId: units.find((u) => u.kind === 'tent')?.id, slots: [0, 2] }], total: 10000 })).status).toBe(200);
});

const claim = async (orderId: string) => {
  const id = uuid();
  await call(buyer, 'POST', '/proofs', { id, orderId });
  return id;
};
const unit = (id: string, kind = 'room') => ({ id, kind, name: `R${id.slice(0, 4)}`, label: kind === 'room' ? 'Single room' : '', direction: '', sleeps: 1, priceHalf: null, priceFull: 1000, open: true });

test('hotel staff see room bookings and room money, and nothing of the church', async () => {
  await claim(room);
  await claim(tent);
  await call(admin, 'POST', `/staff/orders/${tent}/payment`, { id: uuid(), method: 'cash', amount: 60000 });
  await call(admin, 'POST', `/staff/orders/${tent}/refund`, { id: uuid(), method: 'cash', amount: 50000 });
  await call(buyer, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, placeId: null, room: '', note: 'secret note' });

  const seen: StaffState = await staffState(hotel);
  expect(seen.orders.map((o) => o.id)).toEqual([room]);
  expect(seen.orders[0]).toMatchObject({ status: 'checking', code: '' });
  expect(seen.orders[0]?.phone).not.toBe('');
  expect(seen.payments.map((p) => p.orderId)).toEqual([room]);
  expect(seen).toMatchObject({ refunds: [], guests: [], care: [], careTickets: [], careWaiting: 0, careStats: null, team: [], crew: [], log: [], inviteText: '' });
  expect((await staffState(admin)).orders).toHaveLength(2);
});

test('hotel staff check room payments, give the room and check the guest in', async () => {
  const paid = await claim(room);
  expect((await call(hotel, 'POST', `/staff/payments/${paid}/confirm`, { amount: price })).status).toBe(200);
  expect((await call(hotel, 'POST', `/staff/payments/${paid}/undo`)).status).toBe(200);
  expect((await call(hotel, 'POST', `/staff/payments/${paid}/reject`, { reason: 'We can’t find this payment' })).status).toBe(200);
  expect((await call(hotel, 'POST', `/staff/orders/${room}/payment`, { id: uuid(), method: 'cash', amount: price })).status).toBe(200);

  const [one, two] = [uuid(), uuid()];
  expect((await call(hotel, 'POST', '/staff/units', { units: [unit(one), unit(two)] })).status).toBe(200);
  expect((await call(hotel, 'PUT', `/staff/units/${one}`, { ...unit(one), name: 'R101' })).status).toBe(200);
  expect((await call(hotel, 'DELETE', `/staff/units/${two}`)).status).toBe(200);
  expect((await call(hotel, 'POST', `/staff/orders/${room}/move`, { unitId: one })).status).toBe(200);
  expect((await call(hotel, 'POST', `/staff/stays/${room}`, { stage: 'in' })).status).toBe(200);
  expect((await state(buyer)).orders.find((o) => o.id === room)).toMatchObject({ status: 'paid', stage: 'in', place: 'R101' });
  // A room number alone does not tell the hotel what was booked.
  expect((await staffState(hotel)).orders.find((o) => o.id === room)?.stays).toMatchObject([{ unit: 'R101', type: 'Single room' }]);
});

test('hotel staff cannot touch tents, church money, refunds or people', async () => {
  const claimed = await claim(tent);
  const tentUnit = (await state(buyer)).units.find((u) => u.kind === 'tent')?.id ?? '';
  const refused: [Parameters<typeof call>[1], string, object?][] = [
    ['POST', `/staff/payments/${claimed}/confirm`, { amount: 10000 }], ['POST', `/staff/payments/${claimed}/reject`, { reason: 'No' }], ['POST', `/staff/payments/${claimed}/undo`],
    ['POST', `/staff/orders/${tent}/payment`, { id: uuid(), method: 'cash', amount: 10000 }], ['POST', `/staff/orders/${tent}/move`, { unitId: tentUnit }], ['POST', `/staff/stays/${tent}`, { stage: 'in' }],
    ['POST', `/staff/orders/${room}/refund`, { id: uuid(), method: 'cash', amount: 1 }], ['POST', `/staff/orders/${room}/cancel`, {}], ['DELETE', `/staff/orders/${room}`],
    ['PUT', `/staff/units/${tentUnit}`, unit(tentUnit)], ['PUT', `/staff/units/${uuid()}`, unit(uuid(), 'tent')], ['POST', '/staff/units', { units: [unit(uuid(), 'tent')] }], ['DELETE', `/staff/units/${tentUnit}`],
    ['GET', '/staff/withdrawals'], ['GET', '/staff/reports/payments'], ['GET', '/staff/activity'], ['PUT', `/staff/guests/${uuid()}`, { name: 'New Guest', phone: '' }],
    ['PUT', `/staff/log/${uuid()}`, { kind: 'lost', item: 'Bag', detail: '', foundAt: '', owner: '', returned: false }], ['PUT', `/staff/team/${uuid()}`, { name: 'Me', phone: '0780000009', roles: ['admin'], shifts: [], active: true }],
  ];
  for (const [method, path, body] of refused) expect([path, (await call(hotel, method, path, body)).status]).toEqual([path, 403]);
  expect((await state(buyer)).orders.find((o) => o.id === tent)).toMatchObject({ status: 'checking', confirmed: 0 });
});

test('hotel staff change a room’s type, prices and counts, and the counts follow the type', async () => {
  await pool.query(`update room_types set price = 35000 where name = 'Double room'`);
  const counts = async () => Object.fromEntries((await state(buyer)).roomTypes.map((r) => [r.name, r.rooms]));
  expect(await counts()).toMatchObject({ 'Single room': 13, 'Double room': 1 });
  const found = (await state(buyer)).units.find((u) => u.name === 'ROOM 605');
  const { id = '', busy: _busy, ...single } = found ?? { busy: [] };
  for (let i = 0; i < 2; i++) expect((await call(hotel, 'PUT', `/staff/units/${id}`, { ...single, label: 'Double room', sleeps: 2, priceFull: 35000 })).status).toBe(200);
  expect(await counts()).toMatchObject({ 'Single room': 12, 'Double room': 2 });
  expect((await call(buyer, 'POST', '/orders', { id: uuid(), kind: 'room', stays: [{ unitId: id, slots: [0, 2] }], total: 35000 })).status).toBe(200);
  expect((await call(hotel, 'PUT', '/staff/rooms', { total: 58, types: [{ name: 'Double room', price: 36000, rooms: 12 }] })).status).toBe(200);
  expect((await state(buyer)).roomTypes.find((r) => r.name === 'Double room')).toMatchObject({ price: 36000, rooms: 12 });
});

test('a second role adds to the hotel one', async () => {
  const both = (await member('hotel', 'usher')).token;
  await call(admin, 'POST', `/staff/orders/${tent}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  const seen = await staffState(both);
  expect(seen.orders.map((o) => o.id).sort()).toEqual([room, tent].sort());
  expect(seen.payments).toEqual([]);
  expect((await call(both, 'POST', `/staff/stays/${tent}`, { stage: 'in' })).status).toBe(200);
  expect((await call(both, 'POST', `/staff/orders/${tent}/payment`, { id: uuid(), method: 'cash', amount: 1 })).status).toBe(403);
});
