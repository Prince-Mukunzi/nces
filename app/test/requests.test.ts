import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import type { Activity } from '../shared/types.ts';
import { app, call, DURING, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

beforeEach(reset);
afterAll(async () => { await app.close(); await pool.end(); });

const units = async (token: string, kind = 'tent') => (await state(token)).units.filter((u) => u.kind === kind);
const tents = async (token: string, count: number, slots = [0, 2], from = 0) => {
  const list = (await units(token)).slice(from, from + count);
  return { id: uuid(), kind: 'tent', total: count * (slots[1] === 2 && slots[0] === 0 ? 10000 : 5000), stays: list.map((u) => ({ unitId: u.id, slots })) };
};
const food = async (token: string) => {
  const [dish, place] = [(await state(token)).dishes.find((d) => d.name === 'Fish'), (await units(token))[6]];
  return { id: uuid(), kind: 'food', placeId: place?.id, total: 10000, lines: [{ dishId: dish?.id, qty: 1 }] };
};
const ask = async (token: string, pastorId: string | null = null) => {
  const body = { id: uuid(), topic: 'family', wanted: null, note: 'secret note', placeId: (await units(token))[0]?.id, pastorId };
  return { ...body, reply: await call(token, 'POST', '/care', body) };
};
const activity = async (token: string) => (await call(token, 'GET', '/staff/activity')).body['list'] as Activity[];

test('several tents are one booking with one price, all of them or none', async () => {
  const [a, b, money] = [await guest(), await guest(), await member('money')];
  const body = await tents(a, 3);
  expect((await call(a, 'POST', '/orders', body)).status).toBe(200);
  const mine = (await state(a)).orders[0];
  expect([mine?.total, mine?.place, mine?.stays.length]).toEqual([30000, 'T01, T02, T03', 3]);

  expect((await call(b, 'POST', '/orders', await tents(b, 3, [0, 2], 2))).body['code']).toBe('taken');
  expect((await units(b)).filter((u) => u.busy.length).map((u) => u.name)).toEqual(['T01', 'T02', 'T03']);

  await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 30000 });
  expect((await staffState(money.token)).guests.find((g) => g.stays.length)?.stays).toMatchObject([{ label: 'T01, T02, T03, Wed 30 Dec, full day' }]);
  const sales = (await call(money.token, 'GET', '/staff/reports/sales')).body['tables'] as { rows: unknown[][] }[];
  expect(sales[0]?.rows).toContainEqual(['Item', 'Tent', 3, 30000]);
  expect(sales[0]?.rows).toContainEqual(['Location', 'T02', 1, 10000]);
});

test('people booking the same tents in a different order never block each other', async () => {
  const people = await Promise.all(Array.from({ length: 12 }, () => guest()));
  const body = await tents(people[0] ?? '', 5);
  const replies = await Promise.all(people.map((p, i) => call(p, 'POST', '/orders', { ...body, id: uuid(), stays: i % 2 ? body.stays : [...body.stays].reverse() })));
  expect(replies.map((r) => r.status).sort()).toEqual([200, ...Array.from({ length: 11 }, () => 409)]);
});

test('when only some tents of a late payment are gone, moving those is enough', async () => {
  const [admin, late, quick] = [await member('admin'), await guest(), await guest()];
  const body = await tents(late, 2);
  await call(late, 'POST', '/orders', body);
  await pool.query(`update orders set expires_at = now() - interval '1 minute'`);
  await call(quick, 'POST', '/orders', await tents(quick, 1));
  await call(late, 'POST', '/proofs', { id: uuid(), orderId: body.id });
  const stuck = (await state(late)).orders[0];
  expect(stuck?.status).toBe('stuck');
  const gone = stuck?.stays.find((s) => s.unit === 'T01');
  const spare = (await units(late))[9];
  expect((await call(admin.token, 'POST', `/staff/orders/${body.id}/move`, { stayId: gone?.id, unitId: spare?.id })).status).toBe(200);
  expect((await state(late)).orders[0]).toMatchObject({ status: 'checking', place: 'T02, T10' });
});

test('a chosen pastor gets the request alone, until the guest opens it or they pass it on', async () => {
  const [anna, ben, admin] = [await member('care'), await member('care'), await member('admin')];
  const token = await guest('Private Person');
  expect((await state(token)).pastors.map((p) => p.id).sort()).toEqual([anna.id, ben.id].sort());
  const first = await ask(token, anna.id);
  expect((await staffState(anna.token)).care).toHaveLength(1);
  expect((await staffState(ben.token)).care).toHaveLength(0);
  expect((await call(ben.token, 'POST', `/staff/care/${first.id}`, { status: 'assigned' })).status).toBe(409);
  expect((await staffState(admin.token)).careTickets[0]).toMatchObject({ wants: 'Staff care', status: 'new' });

  await call(token, 'POST', `/care/${first.id}/anyone`);
  expect((await staffState(ben.token)).care).toHaveLength(1);

  const second = await ask(token, anna.id);
  await call(anna.token, 'POST', `/staff/care/${second.id}`, { status: 'assigned' });
  await call(anna.token, 'POST', `/staff/care/${second.id}`, { status: 'new' });
  expect((await staffState(ben.token)).care).toHaveLength(2);

  await ask(token, anna.id);
  await call(admin.token, 'DELETE', `/staff/team/${anna.id}`);
  expect((await staffState(ben.token)).care).toHaveLength(3);
  expect((await ask(await guest(), anna.id)).reply.body['code']).toBe('no_pastor');
});

test('insights count requests, and hide topics from admins while there are few', async () => {
  const [pastor, admin] = [await member('care'), await member('admin')];
  const { id } = await ask(await guest());
  await call(pastor.token, 'POST', `/staff/care/${id}`, { status: 'assigned' });
  expect((await staffState(pastor.token)).careStats).toMatchObject({ asked: 1, assigned: 1, minutes: 0, topics: [{ topic: 'family', n: 1 }], pastors: [{ open: 1, met: 0 }] });
  expect((await staffState(admin.token)).careStats).toMatchObject({ asked: 1, topics: [] });
  for (let i = 0; i < 4; i++) await ask(await guest());
  expect((await staffState(admin.token)).careStats?.topics).toEqual([{ topic: 'family', n: 5 }]);
  expect((await staffState((await member('usher')).token)).careStats).toBeNull();
});

test('a message to one place reaches the people there, and stops when its time is up', async () => {
  const [admin, there, elsewhere] = [await member('admin'), await guest(), await guest()];
  const body = await tents(there, 1);
  await call(there, 'POST', '/orders', body);
  const hall = (await units(there, 'hall'))[0];
  const tell = (text: string, placeId: string | null | undefined, until: string | null = null) => call(admin.token, 'PUT', `/staff/messages/${uuid()}`, { text, placeId, until });
  await tell('Your key is ready', body.stays[0]?.unitId);
  await tell('Please move forward', hall?.id);
  await tell('Lunch is over', null, '2026-01-01T12:00:00.000Z');
  await tell('Welcome', null, new Date(Date.now() + 60_000).toISOString());
  const texts = async (token: string) => (await state(token)).messages.map((m) => m.text).sort();
  expect(await texts(there)).toEqual(['Please move forward', 'Welcome', 'Your key is ready']);
  expect(await texts(elsewhere)).toEqual(['Please move forward', 'Welcome']);
  const welcome = (await staffState(admin.token)).messages.find((m) => m.text === 'Welcome');
  await call(admin.token, 'DELETE', `/staff/messages/${welcome?.id}`);
  expect(await texts(elsewhere)).toEqual(['Please move forward']);
});

test('the whole team shares the desk log, guests do not', async () => {
  const [usher, pastor, admin, token] = [await member('usher'), await member('care'), await member('admin'), await guest()];
  const id = uuid();
  const entry = { kind: 'lost', item: 'Keys', detail: '', foundAt: 'T02', owner: '', returned: false };
  expect((await call(pastor.token, 'PUT', `/staff/log/${id}`, entry)).status).toBe(200);
  expect((await staffState(usher.token)).log).toMatchObject([{ item: 'Keys', by: 'Staff care', mine: false }]);
  expect(JSON.stringify(await state(token))).not.toContain('Keys');
  expect((await call(token, 'PUT', `/staff/log/${id}`, entry)).status).toBe(401);
  await call(usher.token, 'DELETE', `/staff/log/${id}`);
  expect((await staffState(admin.token)).log).toHaveLength(1);
  await call(admin.token, 'DELETE', `/staff/log/${id}`);
  expect((await staffState(admin.token)).log).toHaveLength(0);
});

test('the activity log says who did what, and never who saw a pastor', async () => {
  const [admin, pastor, usher] = [await member('admin'), await member('care'), await member('usher')];
  const token = await guest('Grace Uwase');
  const body = await food(token);
  await call(token, 'POST', '/orders', body);
  await call(admin.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  await call(usher.token, 'POST', `/staff/orders/${body.id}/stage`, { stage: 'accepted' });
  const { id } = await ask(token);
  await call(pastor.token, 'POST', `/staff/care/${id}`, { status: 'assigned' });
  await call(admin.token, 'POST', `/staff/care/${id}/assign`, { staffId: pastor.id });
  const list = await activity(admin.token);
  expect(list[1]).toMatchObject({ who: 'Staff usher', action: 'stage_accepted', about: 'ORD-0001, Grace Uwase' });
  expect(list[2]).toMatchObject({ who: 'Staff admin', action: 'payment_recorded', about: 'ORD-0001, Grace Uwase, 10,000 RWF' });
  expect(list[0]).toMatchObject({ action: 'care_assigned', about: 'Staff care' });
  expect(list.filter((a) => a.who === 'Staff care').map((a) => a.action)).toEqual(['joined']);
  expect((await call(usher.token, 'GET', '/staff/activity')).status).toBe(403);
});

test('deleting an order or a person gives back what they held', async () => {
  const admin = await member('admin');
  const token = await guest('Test Person');
  await pool.query(`update dishes set stock = 5 where name = 'Fish'`);
  const [meal, stay] = [await food(token), await tents(token, 2)];
  await call(token, 'POST', '/orders', meal);
  await call(token, 'POST', '/orders', stay);
  await call(admin.token, 'DELETE', `/staff/orders/${meal.id}`);
  expect((await state(token)).dishes.find((d) => d.name === 'Fish')?.stock).toBe(5);
  await ask(token);
  const person = (await staffState(admin.token)).guests[0];
  expect((await call(admin.token, 'DELETE', `/staff/guests/${person?.id}`, {})).body['code']).toBe('in_use');
  expect((await call(admin.token, 'DELETE', `/staff/guests/${person?.id}`, { all: true })).status).toBe(200);
  expect((await units(token)).every((u) => !u.busy.length)).toBe(true);
  expect((await state(token)).me).toBeNull();
  expect((await activity(admin.token))[0]).toMatchObject({ action: 'guest_removed', about: 'Test Person' });
});

test('clearing test data keeps the team, places and menu, and closes when the event starts', async () => {
  const [admin, usher] = [await member('admin'), await member('usher')];
  const token = await guest();
  await pool.query(`update dishes set stock = 5 where name = 'Fish'`);
  await call(token, 'POST', '/orders', await food(token));
  await call(token, 'POST', '/orders', await tents(token, 2));
  await ask(token);
  vi.setSystemTime(DURING - 86_400_000);
  expect((await call(usher.token, 'POST', '/staff/clear', { what: ['guests'] })).status).toBe(403);
  expect((await call(admin.token, 'POST', '/staff/clear', { what: ['guests', 'activity'] })).status).toBe(200);
  const after = await staffState(admin.token);
  expect([after.guests.length, after.orders.length, after.careWaiting, after.team.length]).toEqual([0, 0, 0, 2]);
  expect(after.dishes.find((d) => d.name === 'Fish')?.stock).toBe(5);
  expect((await activity(admin.token)).map((a) => a.action)).toEqual(['cleared']);
  const next = await guest();
  await call(next, 'POST', '/orders', await tents(next, 1));
  expect((await state(next)).orders[0]?.number).toBe(1);

  vi.setSystemTime(DURING);
  expect((await call(admin.token, 'POST', '/staff/clear', { what: ['orders'] })).body['code']).toBe('started');
});

test('the invite wording must keep the link and PIN', async () => {
  const admin = await member('admin');
  expect((await call(admin.token, 'PUT', '/staff/invite-text', { text: 'Hello {name}' })).status).toBe(400);
  await call(admin.token, 'PUT', '/staff/invite-text', { text: 'Hello {name} {link} {pin}' });
  expect((await staffState(admin.token)).inviteText).toBe('Hello {name} {link} {pin}');
  expect((await staffState((await member('usher')).token)).inviteText).toBe('');
});

test('food and pastors are there only during the event, tents can be booked before it', async () => {
  const token = await guest();
  const refused = async (code: string) => {
    expect((await call(token, 'POST', '/orders', await food(token))).body['code']).toBe(code);
    expect((await ask(token)).reply.body['code']).toBe(code);
  };
  vi.setSystemTime(Date.parse('2026-12-30T04:59:59+02:00'));
  await refused('not_yet');
  expect((await call(token, 'POST', '/orders', await tents(token, 1))).status).toBe(200);
  vi.setSystemTime(DURING);
  expect((await call(token, 'POST', '/orders', await food(token))).status).toBe(200);
  expect((await ask(token)).reply.status).toBe(200);
  vi.setSystemTime(Date.parse('2027-01-01T05:00:00+02:00'));
  await refused('ended');
});

test('rooms can be booked long before the event', async () => {
  const [admin, token] = [await member('admin'), await guest()];
  vi.setSystemTime(Date.parse('2026-12-21T09:00:00+02:00'));
  const room = { kind: 'room', name: 'R101', label: 'Single room', direction: '', sleeps: 1, priceHalf: null, priceFull: 30000, open: true };
  const id = uuid();
  expect((await call(admin.token, 'PUT', `/staff/units/${id}`, room)).status).toBe(200);
  expect((await call(token, 'POST', '/orders', { id: uuid(), kind: 'room', stays: [{ unitId: id, slots: [0, 4] }], total: 60000 })).status).toBe(200);
  expect((await state(token)).orders[0]).toMatchObject({ kind: 'room', status: 'unpaid', place: 'R101' });
});

test('rooms are booked by type, capped, and numbered later', async () => {
  const [admin, one, two] = [await member('admin'), await guest(), await guest()];
  vi.setSystemTime(Date.parse('2026-12-23T09:00:00+02:00'));
  const book = (token: string, roomType: string, slots: number[], price: number, id = uuid()) => call(token, 'POST', '/orders', { id, kind: 'room', stays: [{ roomType, slots }], total: price });
  const types = (single: number | null) => [{ name: 'Single room', price: 30000, rooms: single }, { name: 'Twin room', price: 35000, rooms: null }];
  expect((await state(one)).roomTypes.map((r) => [r.name, r.price])).toEqual([['Single room', 30000], ['Twin room', 35000], ['Double room', 0], ['Triple room', 40000]]);
  expect((await call(admin.token, 'PUT', '/staff/rooms', { total: 2, types: types(1) })).status).toBe(200);

  const id = uuid();
  const both = await Promise.all([book(one, 'Single room', [0, 4], 60000, id), book(two, 'Single room', [2, 4], 30000)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  await pool.query('delete from orders');
  expect((await book(one, 'Single room', [0, 4], 60000, id)).status).toBe(200);
  expect((await book(two, 'Twin room', [0, 2], 35000)).status).toBe(200);
  expect((await book(two, 'Triple room', [0, 2], 40000)).body['code']).toBe('taken');
  expect((await book(two, 'Triple room', [2, 4], 40000)).status).toBe(200);
  expect((await book(two, 'Castle', [2, 4], 1)).body['code']).toBe('closed');
  expect((await state(one)).orders[0]).toMatchObject({ place: 'Single room', stays: [{ unitId: null, unit: 'Single room' }] });

  const unitId = uuid();
  await call(admin.token, 'PUT', `/staff/units/${unitId}`, { kind: 'room', name: 'R101', label: 'Single room', direction: '', sleeps: 1, priceHalf: null, priceFull: 30000, open: true });
  expect((await call(admin.token, 'POST', `/staff/orders/${id}/move`, { unitId })).status).toBe(200);
  expect((await state(one)).orders[0]).toMatchObject({ place: 'R101', stays: [{ unitId }] });
  expect((await call(admin.token, 'GET', '/staff/reports/allocation')).status).toBe(200);
});

test('guests choose their own room, once each, at the price of its type', async () => {
  const [admin, one, two] = [await member('admin'), await guest(), await guest()];
  vi.setSystemTime(Date.parse('2026-12-28T09:00:00+02:00'));
  const { units, event, roomTypes } = await state(one);
  const rooms = units.filter((u) => u.kind === 'room');
  expect([rooms.length, event.rooms]).toEqual([59, 59]);
  expect(['Single room', 'Twin room', 'Double room', 'Triple room'].map((n) => rooms.filter((u) => u.label === n).length)).toEqual([14, 25, 11, 9]);
  const idOf = (n: number) => rooms.find((u) => u.name === `ROOM ${n}`)?.id ?? '';
  const pick = (token: string, n: number, slots: number[], total: number) => call(token, 'POST', '/orders', { id: uuid(), kind: 'room', stays: [{ unitId: idOf(n), slots }], total });

  const race = await Promise.all([pick(one, 501, [0, 4], 60000), pick(two, 501, [2, 4], 30000)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  await pool.query('delete from orders');

  // Doubles have no price yet, so nobody gets one for free.
  expect((await pick(one, 401, [0, 2], 0)).body['code']).toBe('closed');
  expect((await call(one, 'POST', '/orders', { id: uuid(), kind: 'room', stays: [{ roomType: 'Double room', slots: [0, 2] }], total: 0 })).body['code']).toBe('closed');
  const types = roomTypes.map(({ name, price, rooms: count }) => ({ name, price, rooms: count }));
  expect((await call(admin.token, 'PUT', '/staff/rooms', { total: 59, types: types.map((r) => (r.name === 'Double room' ? { ...r, price: 38000, rooms: 11 } : r.name === 'Single room' ? { ...r, rooms: 1 } : r)) })).status).toBe(200);
  expect((await pick(one, 401, [0, 4], 76000)).status).toBe(200);
  expect((await state(two)).units.find((u) => u.id === idOf(401))).toMatchObject({ priceFull: 38000, busy: [[0, 4]] });

  // Someone who booked a type without a number still has a room kept for them.
  expect((await call(two, 'POST', '/orders', { id: uuid(), kind: 'room', stays: [{ roomType: 'Single room', slots: [0, 2] }], total: 30000 })).status).toBe(200);
  expect((await pick(one, 503, [0, 2], 30000)).body['code']).toBe('taken');
  expect((await pick(one, 503, [2, 4], 30000)).status).toBe(200);
});

test('a late payment for a full room type waits for help', async () => {
  const [admin, late, quick] = [await member('admin'), await guest(), await guest()];
  await call(admin.token, 'PUT', '/staff/rooms', { total: 60, types: [{ name: 'Single room', price: 30000, rooms: 1 }] });
  const id = uuid();
  const body = { kind: 'room', stays: [{ roomType: 'Single room', slots: [0, 2] }], total: 30000 };
  await call(late, 'POST', '/orders', { id, ...body });
  await pool.query(`update orders set expires_at = now() - interval '1 minute'`);
  expect((await call(quick, 'POST', '/orders', { id: uuid(), ...body })).status).toBe(200);
  await call(late, 'POST', '/proofs', { id: uuid(), orderId: id });
  expect((await state(late)).orders[0]?.status).toBe('stuck');
});

test('a pastor can be asked for while registering, before the event', async () => {
  const [pastor, token] = [await member('care'), await guest()];
  vi.setSystemTime(Date.parse('2026-12-27T10:00:00+02:00'));
  const ask = (placeId: string | null) => call(token, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, note: '', placeId });
  expect((await ask((await state(token)).units[0]?.id ?? null)).body['code']).toBe('not_yet');
  expect((await ask(null)).status).toBe(200);
  expect((await staffState(pastor.token)).care).toMatchObject([{ place: '', status: 'new' }]);
  vi.setSystemTime(Date.parse('2027-01-01T06:00:00+02:00'));
  expect((await ask(null)).body['code']).toBe('ended');
});

test('a pastor sees who is coming, an admin does not, and older phones can leave it out', async () => {
  const [token, pastor, admin] = [await guest(), await member('care'), await member('admin')];
  const placeId = (await state(token)).units[0]?.id;
  const ask = (extra: object) => call(token, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, note: '', placeId, ...extra });
  expect((await ask({ party: 'couple' })).status).toBe(200);
  expect((await ask({})).status).toBe(200);
  expect((await ask({ party: 'crowd' })).status).toBe(400);
  expect((await staffState(pastor.token)).care.map((c) => c.party).sort()).toEqual(['couple', null]);
  expect(JSON.stringify(await staffState(admin.token))).not.toMatch(/couple|"party"/);
});

test('a hotel room that is not in the list can be typed, for food and for a pastor', async () => {
  const [token, pastor, admin] = [await guest(), await member('care'), await member('admin')];
  const { placeId: _, ...order } = await food(token);
  const buy = (extra: object) => call(token, 'POST', '/orders', { ...order, id: uuid(), ...extra });
  expect((await buy({ placeId: null })).body['code']).toBe('place');
  expect((await buy({ placeId: null, room: '<b>' })).status).toBe(400);
  expect((await buy({ placeId: null, room: ' 214 ' })).status).toBe(200);
  expect((await state(token)).orders[0]?.place).toBe('Room 214');
  expect((await staffState(admin.token)).orders[0]?.place).toBe('Room 214');
  expect((await call(token, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, note: '', placeId: null, room: '12B' })).status).toBe(200);
  expect((await staffState(pastor.token)).care[0]?.place).toBe('Room 12B');

  const id = uuid();
  await pool.query(`insert into units (id, kind, name, label, sleeps, price_full) values ($1, 'room', 'R305', 'Single room', 1, 30000)`, [id]);
  expect((await buy({ placeId: null, room: 'r305' })).status).toBe(200);
  expect((await pool.query('select room from orders where place_id = $1', [id])).rows).toEqual([{ room: '' }]);
});

test('rooms can be paid to the hotel, and a phone on the older version does not wipe its code', async () => {
  const [token, admin] = [await guest(), await member('admin')];
  const { mapVersion: _m, rooms: _r, openEarly: _o, ...event } = (await state(token)).event;
  const save = (body: object) => call(admin.token, 'PUT', '/staff/event', body);
  expect((await save({ ...event, roomPayCode: '005701', roomPayName: 'Hotel' })).status).toBe(200);
  const { roomPayCode: _c, roomPayName: _n, ...older } = event;
  expect((await save(older)).status).toBe(200);
  expect((await state(token)).event).toMatchObject({ payCode: event.payCode, roomPayCode: '005701', roomPayName: 'Hotel' });
  expect((await save({ ...event, roomPayCode: '57A' })).status).toBe(400);
  expect((await save({ ...event, roomPayCode: '' })).status).toBe(200);
  expect((await state(token)).event.roomPayCode).toBe('');
});
