import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { tx } from '../server/db.ts';
import { expireHolds } from '../server/orders.ts';
import { app, call, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

beforeEach(reset);
afterAll(async () => { await app.close(); await pool.end(); });

const tentOrder = async (token: string, slots = [0, 2], total = 10000, index = 0) => {
  const unit = (await state(token)).units.filter((u) => u.kind === 'tent')[index];
  return { id: uuid(), kind: 'tent', stays: [{ unitId: unit?.id, slots }], total };
};
const foodOrder = async (token: string, name: string, qty: number) => {
  const dish = (await state(token)).dishes.find((d) => d.name === name);
  return { id: uuid(), kind: 'food', total: (dish?.price ?? 0) * qty, lines: [{ dishId: dish?.id, qty }] };
};
const order = async (token: string) => (await state(token)).orders[0];
const expireAll = async () => {
  await pool.query(`update orders set expires_at = now() - interval '1 minute' where expires_at is not null`);
  await tx(pool, expireHolds);
};

test('40 people tapping the same tent at once: exactly one gets it', async () => {
  const people = await Promise.all(Array.from({ length: 40 }, () => guest()));
  const wanted = await tentOrder(people[0] ?? '');
  const results = await Promise.all(people.map((p) => call(p, 'POST', '/orders', { ...wanted, id: uuid() })));
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  expect(results.filter((r) => r.body['code'] === 'taken')).toHaveLength(39);
});

test('morning and afternoon can go to two people, a full day cannot overlap', async () => {
  const [a, b, c] = [await guest(), await guest(), await guest()];
  expect((await call(a, 'POST', '/orders', await tentOrder(a, [0, 1], 5000))).status).toBe(200);
  expect((await call(c, 'POST', '/orders', await tentOrder(c, [0, 2], 10000))).body['code']).toBe('taken');
  expect((await call(b, 'POST', '/orders', await tentOrder(b, [1, 2], 5000))).status).toBe(200);
});

test('a retry after a lost reply does not create a second order', async () => {
  const token = await guest();
  const body = await foodOrder(token, 'Hot drink', 2);
  await Promise.all([1, 2, 3].map(() => call(token, 'POST', '/orders', body)));
  expect((await call(token, 'POST', '/orders', body)).status).toBe(200);
  expect((await state(token)).orders).toHaveLength(1);
});

test('limited food never goes below zero and comes back when nobody pays', async () => {
  await pool.query(`update dishes set stock = 5 where name = 'Breakfast'`);
  const people = await Promise.all(Array.from({ length: 12 }, () => guest()));
  const body = await foodOrder(people[0] ?? '', 'Breakfast', 1);
  const results = await Promise.all(people.map((p) => call(p, 'POST', '/orders', { ...body, id: uuid() })));
  expect(results.filter((r) => r.status === 200)).toHaveLength(5);
  expect((await state(people[0] ?? '')).dishes.find((d) => d.name === 'Breakfast')?.stock).toBe(0);
  await expireAll();
  expect((await state(people[0] ?? '')).dishes.find((d) => d.name === 'Breakfast')?.stock).toBe(5);
});

test('the server sets the price, not the phone', async () => {
  const token = await guest();
  expect((await call(token, 'POST', '/orders', { ...(await foodOrder(token, 'Breakfast', 1)), total: 1 })).body['code']).toBe('price_changed');
  expect((await call(token, 'POST', '/orders', await tentOrder(token, [0, 2], 5000))).body['code']).toBe('price_changed');
});

test('a claim to have paid is not money, and is only for your own order', async () => {
  const [a, b] = [await guest(), await guest()];
  const first = await tentOrder(a);
  await call(a, 'POST', '/orders', first);
  expect((await call(b, 'POST', '/proofs', { id: uuid(), orderId: first.id })).status).toBe(404);
  // A phone on the old version may still send an SMS it had queued. It counts as a claim, never as proof.
  expect((await call(a, 'POST', '/proofs', { id: uuid(), orderId: first.id, message: 'You have received 10000 RWF. FT Id: 900000001' })).status).toBe(200);
  expect(await order(a)).toMatchObject({ status: 'checking', confirmed: 0 });
});

test('paying too little keeps the booking and asks for the rest', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  const [some, rest] = [uuid(), uuid()];
  await call(token, 'POST', '/proofs', { id: some, orderId: body.id });
  await call(money.token, 'POST', `/staff/payments/${some}/confirm`, { amount: 4000 });
  expect(await order(token)).toMatchObject({ status: 'unpaid', confirmed: 4000, expiresAt: null });
  await call(token, 'POST', '/proofs', { id: rest, orderId: body.id });
  await call(money.token, 'POST', `/staff/payments/${rest}/confirm`, { amount: 6000 });
  expect((await order(token))?.status).toBe('paid');
});

test('late payment gets the tent back if free, and is flagged for help if not', async () => {
  const admin = await member('admin');
  const [late, unlucky, other] = [await guest(), await guest(), await guest()];
  const first = await tentOrder(late);
  const second = await tentOrder(unlucky, [0, 2], 10000, 1);
  await call(late, 'POST', '/orders', first);
  await call(unlucky, 'POST', '/orders', second);
  await expireAll();
  await call(other, 'POST', '/orders', await tentOrder(other, [0, 2], 10000, 1));
  await call(late, 'POST', '/proofs', { id: uuid(), orderId: first.id });
  const claim = uuid();
  await call(unlucky, 'POST', '/proofs', { id: claim, orderId: second.id });
  expect((await order(late))?.status).toBe('checking');
  expect((await order(unlucky))?.status).toBe('stuck');

  await call(admin.token, 'POST', `/staff/payments/${claim}/confirm`, { amount: 10000 });
  expect((await order(unlucky))?.status).toBe('stuck');
  const spare = (await state(late)).units.filter((u) => u.kind === 'tent')[5];
  expect((await call(admin.token, 'POST', `/staff/orders/${second.id}/move`, { unitId: spare?.id })).status).toBe(200);
  expect(await order(unlucky)).toMatchObject({ status: 'paid', place: spare?.name });
});

test('a rejected payment tells the guest why and lets them try again', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  const proof = uuid();
  await call(token, 'POST', '/proofs', { id: proof, orderId: body.id });
  await call(money.token, 'POST', `/staff/payments/${proof}/reject`, { reason: 'We did not receive it' });
  expect(await order(token)).toMatchObject({ status: 'unpaid', rejected: 'We did not receive it' });
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id })).status).toBe(200);
});

test('staff only see and do what their role allows', async () => {
  const [usher, care, money, admin] = [await member('usher'), await member('care'), await member('money'), await member('admin')];
  const token = await guest('Private Person');
  await call(token, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, note: 'secret note', placeId: (await state(token)).units[0]?.id });
  expect((await staffState(care.token)).care[0]?.guest).toBe('Private Person');
  for (const other of [usher, money]) {
    const seen = await staffState(other.token);
    expect([seen.care, seen.careWaiting]).toEqual([[], 1]);
  }
  expect((await staffState(care.token)).guests).toEqual([]);
  expect((await staffState(usher.token)).payments).toEqual([]);
  expect((await call(usher.token, 'PUT', `/staff/messages/${uuid()}`, { text: 'x', placeId: null, until: null })).status).toBe(403);
  expect((await call(money.token, 'POST', `/staff/care/${uuid()}`, { status: 'assigned' })).status).toBe(403);
  expect((await call(token, 'GET', '/staff/state')).status).toBe(401);
  await call(admin.token, 'PUT', `/staff/team/${usher.id}`, { name: 'U', phone: '0781234567', roles: ['usher'], shifts: [], active: false });
  expect((await call(usher.token, 'GET', '/staff/state')).status).toBe(401);
});

test('the last admin cannot be removed, and invites die after use or five wrong PINs', async () => {
  const admin = await member('admin');
  expect((await call(admin.token, 'DELETE', `/staff/team/${admin.id}`)).body['code']).toBe('last_admin');
  const id = uuid();
  await call(admin.token, 'PUT', `/staff/team/${id}`, { name: 'New', phone: '0781234567', roles: ['usher'], shifts: [], active: true });
  const invite = (await call(admin.token, 'POST', `/staff/team/${id}/invite`)).body;
  const key = String(invite['link']).split('/').at(-1);
  const wrong = invite['pin'] === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) expect((await call('y'.repeat(30), 'POST', '/staff/join', { invite: key, pin: wrong })).status).toBe(401);
  expect((await call('y'.repeat(30), 'POST', '/staff/join', { invite: key, pin: invite['pin'] })).status).toBe(410);
});

test('food is only a menu until an admin turns selling on', async () => {
  const [admin, token] = [await member('admin'), await guest()];
  await pool.query('update event set sell_food = false');
  const body = await foodOrder(token, 'Breakfast', 1);
  expect((await call(token, 'POST', '/orders', body)).body['code']).toBe('closed');
  const { mapVersion: _m, rooms: _r, sellFood: _s, ...event } = (await state(token)).event;
  await call(admin.token, 'PUT', '/staff/event', event);
  expect((await state(token)).event.sellFood).toBe(false);
  expect((await call(admin.token, 'PUT', '/staff/event', { ...event, sellFood: true })).status).toBe(200);
  await call(admin.token, 'PUT', '/staff/event', event);
  expect((await call(token, 'POST', '/orders', body)).status).toBe(200);
});

test('a tent for both days blocks each day, and needs both to be free', async () => {
  const [a, b, c] = [await guest(), await guest(), await guest()];
  expect((await call(a, 'POST', '/orders', await tentOrder(a, [0, 4], 20000))).status).toBe(200);
  expect((await order(a))?.stays[0]).toMatchObject({ slots: [0, 4], price: 20000 });
  for (const slots of [[0, 2], [3, 4]]) expect((await call(b, 'POST', '/orders', await tentOrder(b, slots, slots[1] === 2 ? 10000 : 5000))).body['code']).toBe('taken');
  expect((await call(b, 'POST', '/orders', await tentOrder(b, [2, 3], 5000, 1))).status).toBe(200);
  expect((await call(c, 'POST', '/orders', await tentOrder(c, [0, 4], 20000, 1))).body['code']).toBe('taken');
  expect((await call(c, 'POST', '/orders', await tentOrder(c, [0, 4], 10000, 2))).body['code']).toBe('price_changed');
  expect((await call(c, 'POST', '/orders', await tentOrder(c, [0, 3], 15000, 2))).body['code']).toBe('too_late');
});

test('each part of a paid order is given out once, at its own station', async () => {
  const [a, b, money] = [await member('usher'), await member('usher'), await member('money')];
  const token = await guest();
  const dish = async (name: string) => (await state(token)).dishes.find((d) => d.name === name)?.id;
  const body = { id: uuid(), kind: 'food', total: 7000, lines: [{ dishId: await dish('Breakfast'), qty: 1 }, { dishId: await dish('Full set'), qty: 1 }] };
  const give = (who: string, section: string, given = true) => call(who, 'POST', `/staff/orders/${body.id}/give`, { section, given });
  await call(token, 'POST', '/orders', body);
  expect((await staffState(a.token)).orders).toHaveLength(0);
  expect((await give(a.token, 'snacks')).body['code']).toBe('missing');
  await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 7000 });
  expect((await staffState(a.token)).orders[0]).toMatchObject({ stage: 'new' });
  const both = await Promise.all([a, b].map((u) => give(u.token, 'snacks')));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = both[0]?.status === 200 ? a : b;
  expect((await give(winner.token, 'snacks')).status).toBe(200);
  expect(await order(token)).toMatchObject({ stage: 'accepted', lines: [{ name: 'Full set', given: true }, { name: 'Breakfast', given: false }] });
  expect((await give(b.token, 'breakfast')).status).toBe(200);
  expect((await order(token))?.stage).toBe('delivered');
  await give(b.token, 'breakfast', false);
  await give(b.token, 'snacks', false);
  expect(await order(token)).toMatchObject({ stage: 'new', usher: '' });
  expect((await give(token, 'snacks')).status).toBe(401);
});

test('lunch and breakfast are sold only in their hours, and the main dish needs a choice', async () => {
  const token = await guest();
  const dishes = (await state(token)).dishes;
  const buy = async (time: string, name: string, choices: string[] = ['']) => {
    vi.setSystemTime(Date.parse(`2026-12-30T${time}:00+02:00`));
    const dish = dishes.find((d) => d.name === name);
    const id = uuid();
    const reply = await call(token, 'POST', '/orders', { id, kind: 'food', total: (dish?.price ?? 0) * choices.length, lines: choices.map((choice) => ({ dishId: dish?.id, qty: 1, choice })) });
    if (reply.status === 200) await call(token, 'DELETE', `/orders/${id}`);
    return reply.body['code'] ?? reply.status;
  };
  expect([await buy('06:59', 'Breakfast'), await buy('07:00', 'Breakfast'), await buy('09:59', 'Breakfast'), await buy('10:00', 'Breakfast')]).toEqual(['menu_closed', 200, 200, 'menu_closed']);
  expect([await buy('12:59', 'Main dish', ['Fish']), await buy('13:00', 'Main dish', ['Fish']), await buy('15:00', 'Main dish', ['Fish'])]).toEqual(['menu_closed', 200, 'menu_closed']);
  expect([await buy('14:00', 'Main dish'), await buy('14:00', 'Main dish', ['Goat']), await buy('14:00', 'Hot drink', ['Fish'])]).toEqual(['menu_closed', 'menu_closed', 'menu_closed']);
  expect([await buy('23:30', 'Full set'), await buy('23:30', 'Hot drink')]).toEqual([200, 200]);
  await pool.query(`update dishes set stock = 2 where name = 'Main dish'`);
  expect([await buy('14:00', 'Main dish', ['Fish', 'Beef', 'Chicken']), await buy('14:00', 'Main dish', ['Fish', 'Beef'])]).toEqual(['sold_out', 200]);
  expect((await state(token)).dishes.find((d) => d.name === 'Main dish')?.stock).toBe(2);
});

test('volunteers see new orders only during their shift, and no phone list', async () => {
  const admin = await member('admin');
  const usher = await member('usher');
  const token = await guest();
  const body = await foodOrder(token, 'Breakfast', 2);
  await call(token, 'POST', '/orders', body);
  await call(admin.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  vi.useRealTimers();
  await pool.query(`update event set first_day = (now() at time zone 'Africa/Kigali')::date, day_starts = '00:00', shift_hours = 24, shifts = 2`);
  await pool.query(`update staff set shifts = '{2}' where id = $1`, [usher.id]);
  expect((await staffState(usher.token)).orders).toHaveLength(0);
  await pool.query(`update staff set shifts = '{1}' where id = $1`, [usher.id]);
  const seen = await staffState(usher.token);
  expect(seen.orders).toHaveLength(1);
  expect(seen.guests.every((g) => g.phone === '')).toBe(true);
});

test('pastors plan a meeting; admin can reassign, and reads no note the guest did not expect them to', async () => {
  const [anna, ben, admin] = [await member('care'), await member('care'), await member('admin')];
  const token = await guest('Private Person');
  const careId = uuid();
  await call(token, 'POST', '/care', { id: careId, topic: 'family', wanted: null, note: 'secret note', placeId: (await state(token)).units[0]?.id });
  await call(anna.token, 'POST', `/staff/care/${careId}`, { status: 'assigned', meetAt: '2026-12-30T12:30:00.000Z', meetPlace: 'T07' });
  expect((await state(token)).care[0]).toMatchObject({ status: 'assigned', helper: 'Staff care', meetPlace: 'T07' });
  expect((await staffState(ben.token)).care).toHaveLength(0);
  const seen = await staffState(admin.token);
  expect(seen.care).toMatchObject([{ guest: 'Private Person', topic: 'family', note: '', noteHidden: true }]);
  expect(JSON.stringify(seen)).not.toMatch(/secret note/);
  expect((await call(admin.token, 'POST', `/staff/care/${careId}/assign`, { staffId: ben.id })).status).toBe(200);
  expect((await staffState(ben.token)).care[0]?.note).toBe('secret note');
});

test('a guest only says they paid, and the desk approves it', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  const claim = uuid();
  expect((await call(token, 'POST', '/proofs', { id: claim, orderId: body.id })).status).toBe(200);
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id })).status).toBe(200);
  expect((await order(token))?.status).toBe('checking');
  const waiting = (await staffState(money.token)).payments.filter((p) => p.orderId === body.id);
  expect(waiting).toMatchObject([{ id: claim, status: 'checking', txid: null }]);
  await call(money.token, 'POST', `/staff/payments/${claim}/confirm`, { amount: 10000 });
  expect((await order(token))?.status).toBe('paid');
});

test('the desk records MoMo money without a transaction ID', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  expect((await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'momo', amount: 10000 })).status).toBe(200);
  expect((await order(token))?.status).toBe('paid');
});

test('every report runs', async () => {
  const [admin, care] = [await member('admin'), await member('care')];
  const token = await guest();
  const tent = await tentOrder(token);
  await call(token, 'POST', '/orders', tent);
  await call(admin.token, 'POST', `/staff/orders/${tent.id}/payment`, { id: uuid(), method: 'cash', amount: 12000 });
  await call(admin.token, 'PUT', `/staff/log/${uuid()}`, { kind: 'lost', item: 'Keys', detail: '', foundAt: 'T02', owner: '', returned: false });
  for (const name of ['summary', 'bookings', 'allocation', 'rooms', 'sales', 'payments', 'deliveries', 'care', 'desk']) {
    const reply = await call(admin.token, 'GET', `/staff/reports/${name}`);
    expect([name, reply.status]).toEqual([name, 200]);
  }
  await call(admin.token, 'POST', `/staff/orders/${tent.id}/refund`, { id: uuid(), method: 'cash', amount: 2000 });
  const leaders = (await call(admin.token, 'GET', '/staff/reports/summary')).body['tables'] as { rows: unknown[][] }[];
  for (const row of [['Guests', 'Booked and paid', 1, ''], ['Tents', 'Paid bookings', 1, 10000], ['Church money', 'Received in cash', 1, 12000], ['Church money', 'Given back', 1, 2000], ['Church money', 'Total kept', '', 10000]]) expect(leaders[0]?.rows).toContainEqual(row);
  // It is sent outside the team.
  const { me } = await state(token);
  for (const secret of [me?.name, me?.phone, me?.code]) expect(JSON.stringify(leaders)).not.toContain(secret ?? '-');
  const sales = (await call(admin.token, 'GET', '/staff/reports/sales')).body['tables'] as { rows: unknown[][] }[];
  expect(sales[0]?.rows[0]).toEqual(['All', 'Total', 1, 10000]);
  expect((await call(care.token, 'GET', '/staff/reports/payments')).status).toBe(403);
});

test('booked places cannot be removed and bookings follow a guest to a new phone', async () => {
  const admin = await member('admin');
  const token = await guest('Moving Phone');
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  expect((await call(admin.token, 'DELETE', `/staff/units/${body.stays[0]?.unitId}`)).body['code']).toBe('booked');
  const me = (await state(token)).me;
  const fresh = 'z'.repeat(32);
  expect((await call(fresh, 'POST', '/recover', { phone: me?.phone, code: 'AAAAA' })).status).toBe(404);
  expect((await call(fresh, 'POST', '/recover', { phone: me?.phone, code: me?.code })).status).toBe(200);
  expect((await state(fresh)).orders).toHaveLength(1);
  expect((await state(token)).me).toBeNull();
});

const person = { name: 'No Phone', phone: '' };

test('the team can add people without phones and order for them', async () => {
  const [usher, other, admin] = [await member('usher'), await member('usher'), await member('admin')];
  const ids = [uuid(), uuid(), uuid(), uuid(), uuid(), uuid(), uuid(), uuid()];
  for (const id of ids) expect((await call(usher.token, 'PUT', `/staff/guests/${id}`, person)).status).toBe(200);
  const first = ids[0] ?? '';
  expect((await call(usher.token, 'PUT', `/staff/guests/${first}`, person)).status).toBe(200);
  expect((await staffState(admin.token)).guests).toHaveLength(8);
  expect((await staffState(admin.token)).guests[0]).toMatchObject({ phone: '', addedBy: 'Staff usher' });
  expect((await call(other.token, 'PUT', `/staff/guests/${first}`, person)).status).toBe(403);
  expect((await call(usher.token, 'PUT', `/staff/guests/${uuid()}`, { ...person, phone: '07812' })).body['code']).toBe('phone');

  for (const [index, id] of ids.entries()) {
    const helper = `${usher.token}.${id}`;
    expect((await call(helper, 'PUT', '/me', { id, name: 'No Phone', phone: '' })).status).toBe(200);
    expect((await call(helper, 'POST', '/orders', await tentOrder(helper, [0, 2], 10000, index))).status).toBe(200);
  }
  expect((await staffState(admin.token)).orders).toHaveLength(8);
  expect((await staffState(usher.token)).orders).toHaveLength(8);
  expect((await staffState(other.token)).orders).toHaveLength(0);
  expect((await call(admin.token, 'DELETE', `/staff/guests/${first}`)).body['code']).toBe('in_use');
  expect((await call(`${'q'.repeat(32)}.${first}`, 'GET', '/state')).status).toBe(401);
  expect((await call(`${(await member('care')).token}.${first}`, 'GET', '/state')).status).toBe(401);
});

test('a volunteer helping someone does not see their phone number', async () => {
  const [usher, money] = [await member('usher'), await member('money')];
  const token = await guest('Private Person');
  await call(token, 'POST', '/orders', await tentOrder(token));
  const id = (await staffState(money.token)).guests[0]?.id ?? '';
  expect((await state(`${usher.token}.${id}`)).me?.phone).toBe('');
  expect((await state(`${money.token}.${id}`)).me?.phone).toMatch(/^\+250/);
  await call(`${usher.token}.${id}`, 'PUT', '/me', { id, name: 'Private Person', phone: '' });
  expect((await staffState(money.token)).guests[0]?.phone).toMatch(/^\+250/);
});

test('an approval can be undone, then rejected', async () => {
  const [money, admin] = [await member('money'), await member('admin')];
  const token = await guest();
  const [body, claim] = [await tentOrder(token), uuid()];
  await call(token, 'POST', '/orders', body);
  await call(token, 'POST', '/proofs', { id: claim, orderId: body.id });
  await call(money.token, 'POST', `/staff/payments/${claim}/confirm`, { amount: 10000 });
  expect((await staffState(money.token)).payments[0]).toMatchObject({ status: 'confirmed', amount: 10000, checkedBy: 'Staff money' });
  expect((await call(admin.token, 'POST', `/staff/payments/${claim}/undo`)).status).toBe(200);
  expect((await staffState(money.token)).payments[0]).toMatchObject({ status: 'checking', amount: null, checkedBy: 'Staff admin' });
  expect((await order(token))?.status).toBe('checking');
  await call(money.token, 'POST', `/staff/payments/${claim}/reject`, { reason: 'This is for a different order' });
  expect((await order(token))?.status).toBe('unpaid');
  expect((await staffState(money.token)).payments[0]).toMatchObject({ status: 'rejected', checkedBy: 'Staff money' });
});

test('an approval stays once the guest has checked in', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'momo', amount: 10000 });
  expect((await staffState(money.token)).payments.map((p) => p.status)).toEqual(['confirmed']);
  await pool.query(`update orders set stage = 'in'`);
  const id = (await staffState(money.token)).payments[0]?.id;
  expect((await call(money.token, 'POST', `/staff/payments/${id}/undo`)).body['code']).toBe('late');
});

test('putting a dish back on the menu does not undo stock sold meanwhile', async () => {
  const admin = await member('admin');
  const token = await guest();
  const dish = (await state(token)).dishes.find((d) => d.name === 'Breakfast');
  await call(admin.token, 'PUT', `/staff/dishes/${dish?.id}`, { name: 'Breakfast', detail: '', price: 5000, stock: 5, open: true });
  await call(token, 'POST', '/orders', await foodOrder(token, 'Breakfast', 2));
  const breakfast = async () => (await state(token)).dishes.find((d) => d.name === 'Breakfast');
  await call(admin.token, 'PUT', `/staff/dishes/${dish?.id}`, { name: 'Breakfast', detail: 'Spicy', price: 5000, open: true });
  expect(await breakfast()).toMatchObject({ stock: 3, detail: 'Spicy' });
  await call(admin.token, 'POST', `/staff/dishes/${dish?.id}/open`, { open: false });
  expect(await breakfast()).toMatchObject({ stock: 3, open: false });
});

test('the team sees only people who booked, and checks their booking in', async () => {
  const [usher, admin] = [await member('usher'), await member('admin')];
  await guest('Only Looking');
  const token = await guest('Booked Guest');
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  await call(admin.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  const seen = async () => (await staffState(usher.token)).guests;
  expect((await seen()).map((g) => g.name)).toEqual(['Booked Guest']);
  expect((await call(usher.token, 'POST', `/staff/stays/${body.id}`, { stage: 'in' })).status).toBe(200);
  expect((await seen())[0]?.stays[0]).toMatchObject({ stage: 'in' });
});

test('a phone still on the old version can send its queued registration and arrival', async () => {
  const usher = await member('usher');
  const token = await guest('Old Phone');
  expect((await call(token, 'PUT', '/registration', { church: 'Ntora', people: 4 })).status).toBe(200);
  expect((await call(usher.token, 'POST', `/staff/guests/${uuid()}/arrived`, { arrived: true })).status).toBe(200);
  expect((await state(token)).me).toEqual({ name: 'Old Phone', phone: expect.any(String), code: expect.any(String) });
});

test('fake proofs cannot hold every tent', async () => {
  const token = await guest();
  for (let i = 0; i < 10; i++) {
    const wanted = await tentOrder(token, [0, 2], 10000, i);
    if (i < 6) {
      expect((await call(token, 'POST', '/orders', wanted)).status).toBe(200);
      await call(token, 'POST', '/proofs', { id: uuid(), orderId: wanted.id });
    } else expect((await call(token, 'POST', '/orders', wanted)).body['code']).toBe('too_many');
  }
  const big = await guest();
  const units = (await state(big)).units.filter((u) => u.kind === 'tent').slice(6, 17);
  const stays = units.map((u) => ({ unitId: u.id, slots: [0, 2] }));
  expect((await call(big, 'POST', '/orders', { id: uuid(), kind: 'tent', stays: stays.slice(0, 8), total: 80000 })).status).toBe(200);
  expect((await call(big, 'POST', '/orders', { id: uuid(), kind: 'tent', stays: stays.slice(8), total: 30000 })).body['code']).toBe('too_many');
});

test('extra and cancelled money can be given back by an admin, once, and never more than is held', async () => {
  const [buyer, desk, admin] = [await guest(), await member('money'), await member('admin')];
  const wanted = await tentOrder(buyer);
  await call(buyer, 'POST', '/orders', wanted);
  await call(desk.token, 'POST', `/staff/orders/${wanted.id}/payment`, { id: uuid(), method: 'cash', amount: 60000 });
  const give = (amount: number, id = uuid(), over: object = {}, token = admin.token) => call(token, 'POST', `/staff/orders/${wanted.id}/refund`, { id, method: 'cash', amount, ...over });
  const held = async () => (await staffState(desk.token)).orders[0]?.confirmed;

  expect((await give(50000, uuid(), {}, desk.token)).status).toBe(403);
  expect((await call(desk.token, 'POST', `/staff/orders/${wanted.id}/cancel`, {})).status).toBe(403);
  expect((await give(60000)).body['code']).toBe('too_much');
  const id = uuid();
  expect((await give(50000, id)).status).toBe(200);
  expect((await give(50000, id)).status).toBe(200);
  expect(await held()).toBe(10000);
  expect((await order(buyer))?.status).toBe('paid');

  expect((await give(10001, uuid(), { cancel: true })).body['code']).toBe('too_much');
  expect((await order(buyer))?.status).toBe('paid');
  const other = await guest();
  const again = { ...wanted, id: uuid() };
  expect((await call(other, 'POST', '/orders', again)).status).not.toBe(200);
  expect((await give(10000, uuid(), { cancel: true })).status).toBe(200);
  expect(await order(buyer)).toMatchObject({ status: 'cancelled', confirmed: 0, refunded: 60000 });
  expect((await call(other, 'POST', '/orders', again)).status).toBe(200);
  const report = await call(desk.token, 'GET', '/staff/reports/payments');
  expect(JSON.stringify(report.body)).toContain('["Approved less given back","",0]');

  expect((await call(desk.token, 'DELETE', `/staff/refunds/${id}`)).status).toBe(403);
  expect((await call(admin.token, 'DELETE', `/staff/refunds/${id}`)).status).toBe(200);
  expect((await order(buyer))?.confirmed).toBe(50000);
});

test('a phone whose bookings moved away is told so', async () => {
  const [oldPhone, newPhone, id] = ['a'.repeat(30), 'b'.repeat(30), uuid()];
  const me = { id, name: 'Grace Uwase', phone: '0781111111' };
  await call(oldPhone, 'PUT', '/me', me);
  const code = (await state(oldPhone)).me?.code;
  expect((await call(newPhone, 'POST', '/recover', { phone: me.phone, code })).status).toBe(200);
  expect((await state(oldPhone)).me).toBeNull();
  expect((await call(oldPhone, 'PUT', '/me', me)).body['code']).toBe('moved');
});
