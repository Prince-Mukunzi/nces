import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { crowdOf } from '../shared/crowd.ts';
import { shiftStart } from '../shared/time.ts';
import type { EventInfo, Visit } from '../shared/types.ts';
import { tx } from '../server/db.ts';
import { expireHolds } from '../server/orders.ts';
import { JPEG, app, call, guest, member, paid, pool, reset, sms, staffState, state, uuid } from './helpers.ts';

beforeEach(reset);
afterAll(async () => { await app.close(); await pool.end(); });

const tentOrder = async (token: string, slots = [0, 2], total = 10000, index = 0) => {
  const unit = (await state(token)).units.filter((u) => u.kind === 'tent')[index];
  return { id: uuid(), kind: 'tent', stays: [{ unitId: unit?.id, slots }], total };
};
const foodOrder = async (token: string, name: string, qty: number) => {
  const dish = (await state(token)).dishes.find((d) => d.name === name);
  return { id: uuid(), kind: 'food', placeId: (await state(token)).units.find((u) => u.name === 'T07')?.id, total: (dish?.price ?? 0) * qty, lines: [{ dishId: dish?.id, qty }] };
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
  await pool.query(`update dishes set stock = 5 where name = 'Fish'`);
  const people = await Promise.all(Array.from({ length: 12 }, () => guest()));
  const body = await foodOrder(people[0] ?? '', 'Fish', 1);
  const results = await Promise.all(people.map((p) => call(p, 'POST', '/orders', { ...body, id: uuid() })));
  expect(results.filter((r) => r.status === 200)).toHaveLength(5);
  expect((await state(people[0] ?? '')).dishes.find((d) => d.name === 'Fish')?.stock).toBe(0);
  await expireAll();
  expect((await state(people[0] ?? '')).dishes.find((d) => d.name === 'Fish')?.stock).toBe(5);
});

test('the server sets the price, not the phone', async () => {
  const token = await guest();
  expect((await call(token, 'POST', '/orders', { ...(await foodOrder(token, 'Fish', 1)), total: 1 })).body['code']).toBe('price_changed');
  expect((await call(token, 'POST', '/orders', await tentOrder(token, [0, 2], 5000))).body['code']).toBe('price_changed');
});

test('payment is confirmed when the same ID arrives on the church phone, in either order', async () => {
  const money = await member('money');
  const [a, b] = [await guest(), await guest()];
  const first = await tentOrder(a);
  await call(a, 'POST', '/orders', first);
  await call(a, 'POST', '/proofs', { id: uuid(), orderId: first.id, message: paid('900000001', 10000), image: JPEG });
  expect((await order(a))?.status).toBe('checking');
  const pasted = await call(money.token, 'POST', '/staff/receipts', { text: `${sms('900000001', 10000)}\n${sms('900000002', 10000)}` });
  expect(pasted.body).toEqual({ found: 2, added: 2, matched: 1 });
  expect((await order(a))?.status).toBe('paid');

  const second = await tentOrder(b, [0, 2], 10000, 1);
  await call(b, 'POST', '/orders', second);
  await call(b, 'POST', '/proofs', { id: uuid(), orderId: second.id, message: '900000002', image: JPEG });
  expect((await order(b))?.status).toBe('paid');
  expect((await call(money.token, 'POST', '/staff/receipts', { text: sms('900000001', 10000) })).body).toEqual({ found: 1, added: 0, matched: 0 });
});

test('one transaction ID cannot pay twice, and junk is refused', async () => {
  const [a, b] = [await guest(), await guest()];
  const [first, second] = [await tentOrder(a), await tentOrder(b, [0, 2], 10000, 1)];
  await call(a, 'POST', '/orders', first);
  await call(b, 'POST', '/orders', second);
  const tries = await Promise.all([
    call(a, 'POST', '/proofs', { id: uuid(), orderId: first.id, message: '900000003', image: JPEG }),
    call(b, 'POST', '/proofs', { id: uuid(), orderId: second.id, message: '900000003', image: JPEG }),
  ]);
  expect(tries.map((t) => t.status).sort()).toEqual([200, 409]);
  expect((await call(b, 'POST', '/proofs', { id: uuid(), orderId: second.id, message: 'I paid', image: JPEG })).body['code']).toBe('no_txid');
  expect((await call(b, 'POST', '/proofs', { id: uuid(), orderId: first.id, message: '900000009', image: JPEG })).status).toBe(404);
});

test('paying too little keeps the booking and asks for the rest', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: '900000004', image: JPEG });
  await call(money.token, 'POST', '/staff/receipts', { text: sms('900000004', 4000) });
  expect(await order(token)).toMatchObject({ status: 'unpaid', confirmed: 4000, expiresAt: null });
  await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: '900000005', image: JPEG });
  await call(money.token, 'POST', '/staff/receipts', { text: sms('900000005', 6000) });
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
  await call(late, 'POST', '/proofs', { id: uuid(), orderId: first.id, message: '900000006', image: JPEG });
  await call(unlucky, 'POST', '/proofs', { id: uuid(), orderId: second.id, message: '900000007', image: JPEG });
  expect((await order(late))?.status).toBe('checking');
  expect((await order(unlucky))?.status).toBe('stuck');

  await call(admin.token, 'POST', '/staff/receipts', { text: sms('900000007', 10000) });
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
  await call(token, 'POST', '/proofs', { id: proof, orderId: body.id, message: '900000008', image: JPEG });
  await call(money.token, 'POST', `/staff/payments/${proof}/reject`, { reason: 'We did not receive it' });
  expect(await order(token)).toMatchObject({ status: 'unpaid', rejected: 'We did not receive it' });
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: '900000008', image: JPEG })).status).toBe(200);
});

test('staff only see and do what their role allows', async () => {
  const [usher, care, money, admin] = [await member('usher'), await member('care'), await member('money'), await member('admin')];
  const token = await guest('Private Person');
  await call(token, 'POST', '/care', { id: uuid(), topic: 'private', wanted: null, note: 'secret note', placeId: (await state(token)).units[0]?.id });
  expect((await staffState(care.token)).care[0]?.guest).toBe('Private Person');
  for (const other of [usher, money, admin]) {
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

test('paid food goes to one volunteer, then delivered, and the guest can tap received', async () => {
  const [a, b, money] = [await member('usher'), await member('usher'), await member('money')];
  const token = await guest();
  const body = await foodOrder(token, 'Chicken', 1);
  await call(token, 'POST', '/orders', body);
  expect((await staffState(a.token)).orders).toHaveLength(0);
  await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  expect((await staffState(a.token)).orders[0]).toMatchObject({ place: 'T07', stage: 'new' });
  const both = await Promise.all([a, b].map((u) => call(u.token, 'POST', `/staff/orders/${body.id}/stage`, { stage: 'accepted' })));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = both[0]?.status === 200 ? a : b;
  await call(winner.token, 'POST', `/staff/orders/${body.id}/stage`, { stage: 'onway' });
  expect((await order(token))?.usher).toBe('Staff usher');
  await call(token, 'POST', `/orders/${body.id}/received`);
  expect((await order(token))?.stage).toBe('delivered');
});

test('volunteers see new orders only during their shift, and no phone list', async () => {
  const admin = await member('admin');
  const usher = await member('usher');
  const token = await guest();
  const body = await foodOrder(token, 'Chicken', 1);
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

test('pastors plan a meeting; admin can reassign without seeing who asked', async () => {
  const [anna, ben, admin] = [await member('care'), await member('care'), await member('admin')];
  const token = await guest('Private Person');
  const careId = uuid();
  await call(token, 'POST', '/care', { id: careId, topic: 'family', wanted: null, note: 'secret note', placeId: (await state(token)).units[0]?.id });
  await call(anna.token, 'POST', `/staff/care/${careId}`, { status: 'assigned', meetAt: '2026-12-30T12:30:00.000Z', meetPlace: 'T07' });
  expect((await state(token)).care[0]).toMatchObject({ status: 'assigned', helper: 'Staff care', meetPlace: 'T07' });
  expect((await staffState(ben.token)).care).toHaveLength(0);
  expect(JSON.stringify(await staffState(admin.token))).not.toMatch(/secret note|family/);
  expect((await call(admin.token, 'POST', `/staff/care/${careId}/assign`, { staffId: ben.id })).status).toBe(200);
  expect((await staffState(ben.token)).care[0]?.note).toBe('secret note');
});

test('the whole MoMo message is enough proof, a bare number needs the screenshot', async () => {
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: '900000010' })).body['code']).toBe('no_image');
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: '', image: JPEG })).body['code']).toBe('no_txid');
  expect((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: paid('900000010', 10000) })).status).toBe(200);
  expect((await order(token))?.status).toBe('checking');
});

test('registration is saved and every report runs', async () => {
  const [admin, care] = [await member('admin'), await member('care')];
  const token = await guest();
  expect((await call(token, 'PUT', '/registration', { church: 'Ntora', gender: 'female', ageGroup: 'youth', party: 'family', people: 4, emergency: '', shifts: [3, 1, 3], days: [1, 0, 1] })).status).toBe(200);
  expect((await state(token)).me).toMatchObject({ registered: true, people: 4, shifts: [1, 3] });
  const tent = await tentOrder(token);
  await call(token, 'POST', '/orders', tent);
  await call(admin.token, 'POST', `/staff/orders/${tent.id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  await call(admin.token, 'PUT', `/staff/log/${uuid()}`, { kind: 'lost', item: 'Keys', detail: '', foundAt: 'T02', owner: '', returned: false });
  for (const name of ['attendance', 'bookings', 'allocation', 'rooms', 'sales', 'payments', 'deliveries', 'care', 'desk']) {
    const reply = await call(admin.token, 'GET', `/staff/reports/${name}`);
    expect([name, reply.status]).toEqual([name, 200]);
  }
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

const person = { name: 'No Phone', phone: '', church: 'Ntora', gender: 'male', ageGroup: 'adult', party: 'individual', people: 1, emergency: '', shifts: [], days: [0], arrived: true };

test('the team can add people without phones and order for them', async () => {
  const [usher, other, admin] = [await member('usher'), await member('usher'), await member('admin')];
  const ids = [uuid(), uuid(), uuid(), uuid(), uuid(), uuid(), uuid(), uuid()];
  for (const id of ids) expect((await call(usher.token, 'PUT', `/staff/guests/${id}`, person)).status).toBe(200);
  const first = ids[0] ?? '';
  expect((await call(usher.token, 'PUT', `/staff/guests/${first}`, person)).status).toBe(200);
  expect((await staffState(admin.token)).guests).toHaveLength(8);
  expect((await staffState(admin.token)).guests[0]).toMatchObject({ phone: '', arrived: true, registered: true, addedBy: 'Staff usher' });
  expect((await call(other.token, 'PUT', `/staff/guests/${first}`, person)).status).toBe(403);
  expect((await call(usher.token, 'PUT', `/staff/guests/${uuid()}`, { ...person, phone: '07812' })).body['code']).toBe('phone');

  for (const [index, id] of ids.entries()) {
    const helper = `${usher.token}.${id}`;
    expect((await call(helper, 'PUT', '/me', { id, name: 'No Phone', phone: '' })).status).toBe(200);
    expect((await call(helper, 'POST', '/orders', await tentOrder(helper, [0, 2], 10000, index))).status).toBe(200);
  }
  expect((await staffState(admin.token)).orders).toHaveLength(8);
  expect((await call(admin.token, 'DELETE', `/staff/guests/${first}`)).body['code']).toBe('in_use');
  expect((await call(`${'q'.repeat(32)}.${first}`, 'GET', '/state')).status).toBe(401);
  expect((await call(`${(await member('care')).token}.${first}`, 'GET', '/state')).status).toBe(401);
});

test('a volunteer helping someone does not see their phone number', async () => {
  const [usher, money] = [await member('usher'), await member('money')];
  await guest('Private Person');
  const id = (await staffState(money.token)).guests[0]?.id ?? '';
  expect((await state(`${usher.token}.${id}`)).me?.phone).toBe('');
  expect((await state(`${money.token}.${id}`)).me?.phone).toMatch(/^\+250/);
  await call(`${usher.token}.${id}`, 'PUT', '/me', { id, name: 'Private Person', phone: '' });
  expect((await staffState(money.token)).guests[0]?.phone).toMatch(/^\+250/);
});

test('loose money can be attached to an order, once, and an approval can be undone', async () => {
  const money = await member('money');
  const [a, b] = [await guest('One'), await guest('Two')];
  const [first, second] = [await tentOrder(a), await tentOrder(b, [0, 2], 10000, 1)];
  await call(a, 'POST', '/orders', first);
  await call(b, 'POST', '/orders', second);
  await call(money.token, 'POST', '/staff/receipts', { text: sms('700000001', 10000) });
  const attach = { id: uuid(), method: 'momo', amount: 10000, txid: '700000001' };
  expect((await call(money.token, 'POST', `/staff/orders/${first.id}/payment`, attach)).status).toBe(200);
  expect((await call(money.token, 'POST', `/staff/orders/${first.id}/payment`, attach)).status).toBe(200);
  expect((await order(a))?.status).toBe('paid');
  expect((await staffState(money.token)).receipts).toEqual([]);
  expect((await call(money.token, 'POST', `/staff/orders/${second.id}/payment`, { ...attach, id: uuid() })).body['code']).toBe('txid_used');

  const payment = (await staffState(money.token)).payments[0];
  expect(payment).toMatchObject({ status: 'confirmed', amount: 10000, checkedBy: 'Staff money' });
  expect((await call(money.token, 'POST', `/staff/payments/${payment?.id}/undo`)).status).toBe(200);
  expect((await order(a))?.status).toBe('checking');
  expect((await staffState(money.token)).receipts).toHaveLength(1);
  await call(money.token, 'POST', `/staff/payments/${payment?.id}/reject`, { reason: 'This is for a different order' });
  expect((await call(money.token, 'POST', `/staff/orders/${second.id}/payment`, { ...attach, id: uuid() })).status).toBe(200);
  expect([(await order(a))?.status, (await order(b))?.status]).toEqual(['unpaid', 'paid']);
});

test('recording money the guest already sent proof for approves that proof', async () => {
  const money = await member('money');
  const token = await guest();
  const body = await tentOrder(token);
  await call(token, 'POST', '/orders', body);
  await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: paid('700000002', 10000) });
  await call(money.token, 'POST', `/staff/orders/${body.id}/payment`, { id: uuid(), method: 'momo', amount: 10000, txid: '700000002' });
  expect((await staffState(money.token)).payments.map((p) => p.status)).toEqual(['confirmed']);
  await pool.query(`update orders set stage = 'in'`);
  const id = (await staffState(money.token)).payments[0]?.id;
  expect((await call(money.token, 'POST', `/staff/payments/${id}/undo`)).body['code']).toBe('late');
});

test('putting a dish back on the menu does not undo stock sold meanwhile', async () => {
  const admin = await member('admin');
  const token = await guest();
  const dish = (await state(token)).dishes.find((d) => d.name === 'Beef');
  await call(admin.token, 'PUT', `/staff/dishes/${dish?.id}`, { name: 'Beef', detail: '', price: 10000, stock: 5, open: true });
  await call(token, 'POST', '/orders', await foodOrder(token, 'Beef', 2));
  const beef = async () => (await state(token)).dishes.find((d) => d.name === 'Beef');
  await call(admin.token, 'PUT', `/staff/dishes/${dish?.id}`, { name: 'Beef', detail: 'Spicy', price: 10000, open: true });
  expect(await beef()).toMatchObject({ stock: 3, detail: 'Spicy' });
  await call(admin.token, 'POST', `/staff/dishes/${dish?.id}/open`, { open: false });
  expect(await beef()).toMatchObject({ stock: 3, open: false });
});

test('visits count once, remember who left, and undo a wrong tap', async () => {
  const [usher, pastor] = [await member('usher'), await member('care')];
  const token = await guest('Coming Going');
  await call(token, 'PUT', '/registration', { church: 'Ntora', gender: 'female', ageGroup: 'adult', party: 'family', people: 5, children: 3, emergency: '', shifts: [], days: [0] });
  const id = (await staffState(usher.token)).guests[0]?.id;
  const tap = (arrived: boolean, minutesAgo: number) => call(usher.token, 'POST', `/staff/guests/${id}/arrived`, { arrived, at: new Date(Date.now() - minutesAgo * 60_000).toISOString() });
  await tap(true, 120);
  await tap(true, 100);
  expect((await staffState(usher.token)).guests[0]).toMatchObject({ arrived: true, children: 3 });
  expect((await staffState(usher.token)).guests[0]?.visits).toHaveLength(1);
  await tap(false, 30);
  expect((await staffState(usher.token)).guests[0]).toMatchObject({ arrived: false });
  expect((await staffState(usher.token)).guests[0]?.visits[0]?.[1]).not.toBeNull();
  await tap(true, 2);
  await tap(false, 1);
  expect((await staffState(usher.token)).guests[0]?.visits).toHaveLength(1);

  const seen = await staffState(pastor.token);
  expect(seen.guests).toEqual([]);
  expect(seen.crowd).toMatchObject({ total: 5, here: 0 });
  expect(seen.crowd.shifts[0]?.expected).toBe(5);
  expect(seen.crew.map((c) => c.name).sort()).toEqual(['Staff care', 'Staff usher']);
});

test('the story counts registrations first, then the people who came', async () => {
  const [admin, usher] = [await member('admin'), await member('usher')];
  const join = async (name: string, party: string, people: number, children: number, church: string) => {
    const token = await guest(name);
    await call(token, 'PUT', '/registration', { church, gender: 'female', ageGroup: 'adult', party, people, children, emergency: '', shifts: [], days: [] });
    return (await state(token)).me?.code;
  };
  const codes = [await join('Family One', 'family', 6, 4, 'ADEPR Ntora Church'), await join('Family Two', 'family', 3, 9, 'adepr  ntora church'), await join('Alone', 'individual', 1, 0, 'Visitor')];
  expect((await call(usher.token, 'GET', '/staff/story')).status).toBe(403);
  const before = (await call(admin.token, 'GET', '/staff/story')).body;
  expect(before).toMatchObject({ basis: 'registered', people: 10, parties: 3, alone: 1, families: { count: 2, people: 9 }, children: 7, visitors: 1, hours: 0, churches: [{ name: 'ADEPR Ntora Church', people: 9 }] });

  await pool.query(`update event set first_day = (now() at time zone 'Africa/Kigali')::date - 1`);
  await pool.query(`insert into visits (guest_id, came_at) select id, now() from guests where code = $1`, [codes[0]]);
  const after = (await call(admin.token, 'GET', '/staff/story')).body;
  expect(after).toMatchObject({ basis: 'came', people: 6, families: { count: 1, people: 6 }, children: 4, visitors: 0, hours: 36 });
});

test('people who never checked out stop counting once their own shifts end', () => {
  const event = { firstDay: '2026-12-30', dayStarts: '05:00', days: 2, shifts: 8, shiftHours: 6 } as EventInfo;
  const at = (hours: number) => new Date(shiftStart(event, 1) + hours * 3_600_000);
  const one = (people: number, shifts: number[], visits: Visit[]) => ({ people, shifts, days: [], visits, registered: true });
  const guests = [one(5, [1], [[at(1).toISOString(), null]]), one(3, [1, 2], [[at(1).toISOString(), null]]), one(2, [1, 2], [[at(1).toISOString(), at(5).toISOString()]]), one(7, [4], [[at(7).toISOString(), null]])];
  const crowd = crowdOf(event, guests, at(8).getTime());
  expect(crowd.here).toBe(10);
  expect(crowd.shifts.slice(0, 3)).toEqual([{ expected: 10, came: 10 }, { expected: 5, came: 10 }, { expected: 0, came: 0 }]);
});

test('fake proofs cannot hold every tent', async () => {
  const token = await guest();
  for (let i = 0; i < 10; i++) {
    const wanted = await tentOrder(token, [0, 2], 10000, i);
    if (i < 6) {
      expect((await call(token, 'POST', '/orders', wanted)).status).toBe(200);
      await call(token, 'POST', '/proofs', { id: uuid(), orderId: wanted.id, message: paid(`9000000${i}`, 10000) });
    } else expect((await call(token, 'POST', '/orders', wanted)).body['code']).toBe('too_many');
  }
  const big = await guest();
  const units = (await state(big)).units.filter((u) => u.kind === 'tent').slice(6, 17);
  const stays = units.map((u) => ({ unitId: u.id, slots: [0, 2] }));
  expect((await call(big, 'POST', '/orders', { id: uuid(), kind: 'tent', stays: stays.slice(0, 8), total: 80000 })).status).toBe(200);
  expect((await call(big, 'POST', '/orders', { id: uuid(), kind: 'tent', stays: stays.slice(8), total: 30000 })).body['code']).toBe('too_many');
});

test('extra and cancelled money can be given back, once, and never more than is held', async () => {
  const [buyer, desk] = [await guest(), await member('money')];
  const wanted = await tentOrder(buyer);
  await call(buyer, 'POST', '/orders', wanted);
  await call(desk.token, 'POST', `/staff/orders/${wanted.id}/payment`, { id: uuid(), method: 'cash', amount: 60000 });
  const give = (amount: number, id = uuid()) => call(desk.token, 'POST', `/staff/orders/${wanted.id}/refund`, { id, method: 'cash', amount });
  const held = async () => (await staffState(desk.token)).orders[0]?.confirmed;

  expect((await give(60000)).body['code']).toBe('too_much');
  const id = uuid();
  expect((await give(50000, id)).status).toBe(200);
  expect((await give(50000, id)).status).toBe(200);
  expect(await held()).toBe(10000);

  await call(desk.token, 'POST', `/staff/orders/${wanted.id}/cancel`, {});
  expect((await give(10000)).status).toBe(200);
  expect(await held()).toBe(0);
  const report = await call(desk.token, 'GET', '/staff/reports/payments');
  expect(JSON.stringify(report.body)).toContain('["Approved less given back","",0]');

  expect((await call(desk.token, 'DELETE', `/staff/refunds/${id}`)).status).toBe(200);
  expect(await held()).toBe(50000);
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
