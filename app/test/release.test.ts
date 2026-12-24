import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildApp } from '../server/app.ts';
import { app, call, guest, JPEG, member, paid, pool, reset, staffState, state, uuid } from './helpers.ts';

beforeEach(reset);
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await app.close(); await pool.end(); });

const look = (token: string, tag?: string, path = '/api/state', on = app) =>
  on.inject({ url: path, headers: { authorization: `Bearer ${token}`, ...(tag ? { 'if-none-match': tag } : {}) } });
const tagOf = (reply: Awaited<ReturnType<typeof look>>) => String(reply.headers['etag']);
const place = async (token: string) => (await state(token)).units.find((u) => u.name === 'T07')?.id;
const tent = async (token: string) => ({ id: uuid(), kind: 'tent', stays: [{ unitId: (await state(token)).units.find((u) => u.kind === 'tent')?.id, slots: [0, 2] }], total: 10000 });
const book = async (token: string) => call(token, 'POST', '/orders', await tent(token));

test('a phone that is up to date gets an empty answer, and a full one after any change', async () => {
  const [admin, token] = [await member('admin'), await guest()];
  const [mine, theirs] = [await look(token), await look(admin.token, undefined, '/api/staff/state')];
  const again = await look(token, tagOf(mine));
  expect([again.statusCode, again.body]).toEqual([304, '']);
  expect((await look(admin.token, tagOf(theirs), '/api/staff/state')).statusCode).toBe(304);

  await call(admin.token, 'PUT', `/staff/messages/${uuid()}`, { text: 'Lunch is ready', placeId: null, until: null });
  const fresh = await look(token, tagOf(mine));
  expect(fresh.json()).toMatchObject({ messages: [{ text: 'Lunch is ready' }] });
  expect((await look(admin.token, tagOf(theirs), '/api/staff/state')).statusCode).toBe(200);
});

test('news about other people does not resend a guest their own page', async () => {
  const token = await guest();
  const before = await look(token);
  await guest('Someone Else');
  expect((await look(token, tagOf(before))).statusCode).toBe(304);
});

test('an update tag from one person never unlocks another person’s page', async () => {
  const [a, b] = [await guest('First Person'), await guest('Second Person')];
  const reply = await look(b, tagOf(await look(a)));
  expect(reply.json()).toMatchObject({ me: { name: 'Second Person' } });
});

test('two copies of the app see each other’s changes', async () => {
  const other = await buildApp(pool, { publicUrl: 'http://test.localhost' });
  const [admin, token] = [await member('admin'), await guest()];
  await look(token, undefined, '/api/state', other);
  await call(admin.token, 'PUT', `/staff/messages/${uuid()}`, { text: 'From the first copy', placeId: null, until: null });
  expect((await look(token, undefined, '/api/state', other)).json()).toMatchObject({ messages: [{ text: 'From the first copy' }] });
  await other.close();
});

test('an unpaid booking is let go when anyone looks, without a background timer', async () => {
  const [a, b] = [await guest(), await guest()];
  const body = await tent(a);
  await call(a, 'POST', '/orders', body);
  await pool.query(`update orders set expires_at = now() - interval '1 minute'`);
  expect((await state(b)).units.find((u) => u.id === body.stays[0]?.unitId)?.busy).toEqual([]);
  expect((await state(a)).orders[0]?.status).toBe('expired');
});

test('only pastors get what a guest wrote to them', async () => {
  const token = await guest('Private Person');
  await call(token, 'POST', '/care', { id: uuid(), topic: 'family', wanted: null, note: 'secret note', placeId: await place(token) });
  await book(token);
  const [money, pastor] = [await member('money'), await member('care')];
  const id = (await staffState(money.token)).guests[0]?.id ?? '';
  for (const role of ['usher', 'money', 'admin'] as const) {
    const helper = await member(role);
    const seen = await state(`${helper.token}.${id}`);
    expect(seen.care).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toMatch(/secret note|family/);
  }
  expect((await staffState(pastor.token)).care[0]).toMatchObject({ note: 'secret note', topic: 'family' });
});

test('a volunteer cannot change the phone number of someone who booked alone', async () => {
  const [usher, money] = [await member('usher'), await member('money')];
  await book(await guest('Private Person'));
  const before = (await staffState(money.token)).guests[0];
  const helping = (who: string) => `${who}.${before?.id}`;
  const body = { id: uuid(), name: 'Private Person', phone: '0789999999' };
  expect((await call(helping(usher.token), 'PUT', '/me', body)).status).toBe(403);
  expect((await staffState(money.token)).guests[0]?.phone).toBe(before?.phone);
  expect((await call(helping(money.token), 'PUT', '/me', body)).status).toBe(200);
});

test('a phone hidden from a volunteer survives when they save', async () => {
  const [usher, money] = [await member('usher'), await member('money')];
  const id = uuid();
  await call(usher.token, 'PUT', `/staff/guests/${id}`, { name: 'No Phone', phone: '0781111111' });
  await call(usher.token, 'PUT', `/staff/guests/${id}`, { name: 'New Name', phone: '' });
  expect((await staffState(money.token)).guests[0]).toMatchObject({ name: 'New Name', phone: '+250781111111' });
});

test('guessing a guest’s code is stopped, even across copies of the app', async () => {
  const other = await buildApp(pool, { publicUrl: 'http://test.localhost' });
  const guess = (on: typeof app) => on.inject({ method: 'POST', url: '/api/recover', headers: { authorization: `Bearer ${'z'.repeat(30)}` }, payload: { phone: '0781234567', code: 'AAAAA' } });
  for (let i = 0; i < 6; i++) expect((await guess(i % 2 ? app : other)).statusCode).toBe(404);
  expect((await guess(app)).statusCode).toBe(429);
  expect((await guess(other)).statusCode).toBe(429);
  await other.close();
});

test('a made-up forwarding header does not get around the limits', async () => {
  await pool.query(`update attempts set count = 0`);
  const join = (i: number) => app.inject({ method: 'POST', url: '/api/staff/join', headers: { 'x-forwarded-for': `10.0.0.${i}, 41.186.0.1` }, payload: { invite: 'q'.repeat(30), pin: '123456' } });
  const replies = [];
  for (let i = 0; i < 61; i++) replies.push((await join(i)).statusCode);
  expect(replies.slice(0, 60).every((s) => s === 410)).toBe(true);
  expect(replies[60]).toBe(429);
});

test('a guest approves on their phone and the order turns paid by itself', async () => {
  vi.stubEnv('VITE_TEST_SITE', '1');
  const token = await guest();
  const body = await tent(token);
  await call(token, 'POST', '/orders', body);
  const again = () => pool.query(`update pay_requests set looked_at = now() - interval '1 minute'`);
  const ask = (phone: string, id = uuid()) => call(token, 'POST', `/orders/${body.id}/ask`, { id, phone });
  expect((await call(await guest('Someone Else'), 'POST', `/orders/${body.id}/ask`, { id: uuid(), phone: '0781234567' })).status).toBe(404);

  expect((await ask('0781234000')).status).toBe(200);
  expect((await ask('0781234567')).body['code']).toBe('asked');
  await again();
  expect((await call(token, 'GET', `/orders/${body.id}/ask`)).body).toMatchObject({ status: 'unpaid', asked: { status: 'failed', digits: '000' } });

  const id = uuid();
  expect((await ask('0781234567', id)).status).toBe(200);
  expect((await ask('0781234567', id)).status).toBe(200);
  await again();
  const looks = await Promise.all([1, 2, 3].map(() => call(token, 'GET', `/orders/${body.id}/ask`)));
  expect(looks.every((r) => r.status === 200)).toBe(true);
  expect((await state(token)).orders[0]).toMatchObject({ status: 'paid', confirmed: 10000 });
  expect((await ask('0781234567')).body['code']).toBe('paid');
});

test('money approved after the hold ended is never lost', async () => {
  vi.stubEnv('VITE_TEST_SITE', '1');
  const [late, other] = [await guest(), await guest('Someone Else')];
  const body = await tent(late);
  await call(late, 'POST', '/orders', body);
  await call(late, 'POST', `/orders/${body.id}/ask`, { id: uuid(), phone: '0781234567' });
  await pool.query(`update orders set expires_at = now() - interval '1 minute'; update pay_requests set looked_at = now() - interval '1 minute'`);
  await state(late);
  expect((await book(other)).status).toBe(200);
  expect((await call(late, 'GET', `/orders/${body.id}/ask`)).body['status']).toBe('stuck');
  expect((await state(late)).orders[0]?.confirmed).toBe(10000);
});

test('without a payment provider nothing can be asked', async () => {
  const token = await guest();
  const body = await tent(token);
  await call(token, 'POST', '/orders', body);
  expect((await state(token)).event.payInApp).toBe(false);
  expect((await call(token, 'POST', `/orders/${body.id}/ask`, { id: uuid(), phone: '0781234567' })).body['code']).toBe('no_provider');
});

test('an invite stops working after a week', async () => {
  const admin = await member('admin');
  const id = uuid();
  await call(admin.token, 'PUT', `/staff/team/${id}`, { name: 'Late', phone: '0781234567', roles: ['usher'], shifts: [], active: true });
  const { body } = await call(admin.token, 'POST', `/staff/team/${id}/invite`);
  await pool.query(`update staff set invite_until = now() - interval '1 minute' where id = $1`, [id]);
  expect((await call('x'.repeat(30), 'POST', '/staff/join', { invite: String(body['link']).split('/').at(-1), pin: body['pin'] })).status).toBe(410);
});

test('one order cannot be filled with endless screenshots', async () => {
  const token = await guest();
  const body = await tent(token);
  await call(token, 'POST', '/orders', body);
  const sent = [];
  for (let i = 0; i < 13; i++) sent.push((await call(token, 'POST', '/proofs', { id: uuid(), orderId: body.id, message: paid(String(910000000 + i), 10000), image: JPEG })).status);
  expect(sent.slice(0, 12).every((s) => s === 200)).toBe(true);
  expect(sent[12]).toBe(429);
});
