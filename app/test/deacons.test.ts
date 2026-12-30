import { afterAll, beforeEach, expect, test } from 'vitest';
import { app, call, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

beforeEach(reset);
afterAll(async () => { await app.close(); await pool.end(); });

const NONE = 'x'.repeat(30);
const save = (admin: string, id: string, over: object = {}) =>
  call(admin, 'PUT', `/staff/team/${id}`, { name: 'Deacons', phone: '', roles: ['deacon'], shifts: [], active: true, username: 'Deacons', ...over });
const signIn = (password: string, phone = 'deacons') => call(NONE, 'POST', '/staff/sign-in', { phone, password });
async function shared() {
  const admin = await member('admin');
  const id = uuid();
  expect((await save(admin.token, id, { password: 'kamo4827' })).status).toBe(200);
  return { admin, id, enter: async () => String((await signIn('kamo4827', ' DEACONS ')).body['token']) };
}
async function ask(token: string, extra: object = { told: true }) {
  const id = uuid();
  expect((await call(token, 'POST', '/care', { id, topic: 'family', wanted: null, note: 'secret note', placeId: (await state(token)).units[0]?.id, ...extra })).status).toBe(200);
  return id;
}
const works = async (token: string) => (await call(token, 'GET', '/staff/state')).status;

test('a whole group signs in with one password, and a new password signs every phone out', async () => {
  const { admin, id, enter } = await shared();
  const phones: string[] = [];
  for (let i = 0; i < 70; i++) phones.push(await enter());
  expect(await works(phones[0] ?? '')).toBe(200);
  expect(await works(phones[69] ?? '')).toBe(200);
  expect((await staffState(admin.token)).team.find((m) => m.id === id)).toMatchObject({ username: 'deacons', joined: true });
  expect((await call(phones[0] ?? '', 'PUT', '/staff/password', { password: 'taken over 1', current: 'kamo4827' })).body['code']).toBe('shared');

  await save(admin.token, id, { active: false });
  expect(await works(phones[0] ?? '')).toBe(401);
  expect((await signIn('kamo4827')).status).toBe(401);
  await save(admin.token, id);
  expect((await save(admin.token, id, { password: 'nuze7394' })).status).toBe(200);
  expect([await works(phones[0] ?? ''), await works(phones[69] ?? '')]).toEqual([401, 401]);
  expect((await signIn('kamo4827')).status).toBe(401);
  const again = String((await signIn('nuze7394')).body['token']);
  await call(admin.token, 'DELETE', `/staff/team/${id}`);
  expect(await works(again)).toBe(401);
  expect((await save(admin.token, uuid(), { password: 'kamo4827' })).status).toBe(200);
}, 60_000);

test('guessing the shared password stops', async () => {
  await shared();
  for (let i = 0; i < 30; i++) expect((await signIn('wrong one')).status).toBe(401);
  expect((await signIn('kamo4827')).status).toBe(429);
});

test('only the deacon role can be shared, and a username belongs to one login', async () => {
  const { admin, id } = await shared();
  expect((await save(admin.token, uuid(), { roles: ['admin'], username: 'boss', password: 'kamo4827' })).status).toBe(400);
  expect((await save(admin.token, uuid(), { roles: ['deacon', 'money'], username: 'boss', password: 'kamo4827' })).status).toBe(400);
  expect((await save(admin.token, uuid(), { username: null, phone: '0781234567' })).status).toBe(400);
  expect((await save(admin.token, uuid(), { password: 'kamo4827' })).body['code']).toBe('username');
  expect((await call(admin.token, 'POST', `/staff/team/${id}/invite`)).status).toBe(404);
});

test('deacons see every request with its topic and note, and nothing else', async () => {
  const { enter } = await shared();
  const [anna, token] = [await member('care'), await guest('Private Person')];
  await ask(token, { told: true, pastorId: anna.id });
  const deacon = await enter();
  const seen = await staffState(deacon);
  expect(seen.care).toMatchObject([{ guest: 'Private Person', topic: 'family', note: 'secret note', wants: 'Staff care' }]);
  expect(seen.pastors.map((p) => p.id)).toEqual([anna.id]);
  expect([seen.guests, seen.orders, seen.payments, seen.refunds, seen.team, seen.crew, seen.log, seen.careTickets, seen.careStats, seen.inviteText]).toEqual([[], [], [], [], [], [], [], [], null, '']);
  const id = uuid();
  const refused: ['GET' | 'POST' | 'PUT' | 'DELETE', string, object?][] = [
    ['GET', '/staff/reports/payments'], ['GET', '/staff/activity'], ['GET', '/staff/withdrawals'], ['GET', `/staff/proof/${id}`], ['PUT', `/staff/guests/${id}`, {}], ['DELETE', `/staff/guests/${id}`],
    ['PUT', `/staff/team/${id}`, {}], ['PUT', '/staff/event', {}], ['PUT', `/staff/messages/${id}`, {}], ['PUT', `/staff/log/${id}`, {}], ['POST', `/staff/payments/${id}/confirm`, {}], ['POST', `/staff/orders/${id}/refund`, {}], ['POST', `/staff/care/${id}/assign`, {}],
  ];
  for (const [method, path, body] of refused) expect([path, (await call(deacon, method, path, body)).status]).toEqual([path, 403]);
});

test('someone who was not told still gets help, and only a pastor reads their note', async () => {
  const { admin, enter } = await shared();
  const [pastor, token] = [await member('care'), await guest('Private Person')];
  const id = await ask(token, {});
  const deacon = await enter();
  for (const who of [deacon, admin.token]) expect((await staffState(who)).care).toMatchObject([{ guest: 'Private Person', note: '', noteHidden: true }]);
  expect((await staffState(pastor.token)).care).toMatchObject([{ note: 'secret note', noteHidden: false }]);
  expect((await call(admin.token, 'POST', `/staff/care/${id}`, { status: 'assigned', was: 'new', going: 'John', meetPlace: 'T01' })).status).toBe(200);
  expect((await state(token)).care[0]).toMatchObject({ helper: 'John' });
});

test('an admin reads a note only when the guest was told that admins do', async () => {
  const { admin, enter } = await shared();
  await ask(await guest());
  const deacon = await enter();
  expect((await staffState(deacon)).care[0]).toMatchObject({ note: 'secret note', noteHidden: false });
  expect((await staffState(admin.token)).care[0]).toMatchObject({ note: '', noteHidden: true });
  await ask(await guest(), { told: true, toldAdmins: true });
  expect((await staffState(admin.token)).care.map((c) => c.note).sort()).toEqual(['', 'secret note']);
});

test('an admin who is also a pastor sees every request, and an older screen still works for their own', async () => {
  const [both, anna, token] = [await member('admin', 'care'), await member('care'), await guest()];
  await ask(token, { told: true, pastorId: anna.id });
  const mine = await ask(token);
  expect((await staffState(both.token)).care).toHaveLength(2);
  for (const status of ['assigned', 'met', 'closed']) expect((await call(both.token, 'POST', `/staff/care/${mine}`, { status })).status).toBe(200);
  expect((await staffState(both.token)).care).toHaveLength(1);
});

test('deacons say who goes, change it, and never send two people', async () => {
  const { admin, enter } = await shared();
  const [anna, token] = [await member('care'), await guest()];
  const id = await ask(token);
  const [one, two] = [await enter(), await enter()];
  const set = (phone: string, body: object) => call(phone, 'POST', `/staff/care/${id}`, body);
  const john = { status: 'assigned', was: 'new', going: 'Deacon John', meetAt: '2026-12-30T12:30:00.000Z', meetPlace: 'T07' };
  expect((await set(one, { status: 'assigned', was: 'new' })).body['code']).toBe('who');
  expect((await set(one, { status: 'assigned', was: 'new', staffId: admin.id })).body['code']).toBe('no_pastor');
  expect((await set(one, john)).status).toBe(200);
  expect((await set(one, john)).status).toBe(200);
  expect((await set(two, { ...john, going: 'Deacon Paul' })).body['code']).toBe('taken');
  expect((await state(token)).care[0]).toMatchObject({ status: 'assigned', helper: 'Deacon John', meetPlace: 'T07' });
  expect((await staffState(anna.token)).care).toEqual([]);

  expect((await set(two, { ...john, was: 'assigned', going: '', staffId: anna.id })).status).toBe(200);
  expect((await staffState(anna.token)).care).toMatchObject([{ note: 'secret note', helper: 'Staff care' }]);
  expect((await staffState(one)).care).toMatchObject([{ status: 'assigned', staffId: anna.id }]);

  await set(one, { status: 'met', was: 'assigned' });
  expect((await staffState(two)).care[0]).toMatchObject({ status: 'met', helper: 'Staff care' });
  await set(one, { status: 'closed', was: 'met' });
  expect((await staffState(two)).care).toEqual([]);
});

test('when nobody can go, any pastor can take it under their own name', async () => {
  const { enter } = await shared();
  const [anna, ben, token] = [await member('care'), await member('care'), await guest()];
  const id = await ask(token, { told: true, pastorId: anna.id });
  const deacon = await enter();
  await call(deacon, 'POST', `/staff/care/${id}`, { status: 'assigned', was: 'new', going: 'John', meetPlace: 'T01' });
  expect((await call(deacon, 'POST', `/staff/care/${id}`, { status: 'new', was: 'assigned' })).status).toBe(200);
  expect((await staffState(ben.token)).care).toHaveLength(1);
  expect((await call(ben.token, 'POST', `/staff/care/${id}`, { status: 'assigned' })).status).toBe(200);
  expect((await state(token)).care[0]).toMatchObject({ helper: 'Staff care' });
});
