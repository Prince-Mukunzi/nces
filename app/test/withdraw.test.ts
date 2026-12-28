import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Withdrawals } from '../shared/types.ts';
import { app, call, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

const GOOD = 'umusozi mwiza';
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
let sent: object[];
let ended: string;
let cashout: () => Response;
let admin: string;

beforeEach(async () => {
  await reset();
  [sent, ended] = [[], ''];
  cashout = () => json({ ref: 'out-1', status: 'pending' });
  vi.stubEnv('CLIENT_ID', 'test-id');
  vi.stubEnv('CLIENT_SECRET', 'test-secret');
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    if (input.endsWith('/authorize')) return json({ access: 'token' });
    if (input.endsWith('/merchants/me')) return json({ balance: 5000 });
    if (input.endsWith('/cashout')) { sent.push(JSON.parse(String(init.body)) as object); return cashout(); }
    expect(input).toContain('kind=CASHOUT');
    return json({ transactions: ended ? [{ event_kind: 'transaction:processed', data: { ref: 'out-1', amount: 1000, status: ended } }] : [] });
  }));
  admin = (await member('admin')).token;
  await call(admin, 'PUT', '/staff/password', { password: GOOD });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await app.close(); await pool.end(); });

const take = (over: object = {}, token = admin) => call(token, 'POST', '/staff/withdrawals', { id: uuid(), phone: '0781234567', amount: 1000, password: GOOD, ...over });
const look = async () => (await call(admin, 'GET', '/staff/withdrawals')).body as unknown as Withdrawals;

test('an admin sends money out once, and sees when it arrived', async () => {
  const id = uuid();
  expect((await take({ id })).status).toBe(200);
  expect((await take({ id })).status).toBe(200);
  expect(sent).toEqual([{ amount: 1000, number: '0781234567' }]);
  expect(await look()).toMatchObject({ balance: 5000, list: [{ status: 'waiting', amount: 1000, by: 'Staff admin' }] });
  expect((await take()).body['code']).toBe('busy');
  ended = 'successful';
  expect((await look()).list[0]?.status).toBe('sent');
  expect((await take()).status).toBe(200);
});

test('two at the same moment send only one', async () => {
  const replies = await Promise.all([take(), take(), take()]);
  expect(replies.filter((r) => r.status === 200)).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

test('nobody but an admin with their password can send or see it', async () => {
  for (const role of ['money', 'care', 'usher'] as const) {
    const { token } = await member(role);
    await call(token, 'PUT', '/staff/password', { password: GOOD });
    expect((await take({}, token)).status).toBe(403);
    expect((await call(token, 'GET', '/staff/withdrawals')).status).toBe(403);
  }
  expect((await take({}, 'x'.repeat(30))).status).toBe(401);
  expect((await take({}, (await member('admin')).token)).body['code']).toBe('no_password');
  expect((await take({ password: 'wrong one' })).body['code']).toBe('password');
  expect((await take({ phone: '+447911123456' })).body['code']).toBe('phone');
  expect((await take({ amount: 99 })).status).toBe(400);
  for (let i = 0; i < 8; i++) await take({ password: 'wrong one' });
  expect((await take()).status).toBe(429);
  expect(sent).toEqual([]);
});

test('an unlocked phone is not enough to change the password', async () => {
  expect((await call(admin, 'PUT', '/staff/password', { password: 'another good one' })).body['code']).toBe('password');
  expect((await call(admin, 'PUT', '/staff/password', { password: 'another good one', current: GOOD })).status).toBe(200);
});

test('a refusal sends nothing, but a lost answer is never called a failure', async () => {
  cashout = () => json({ message: 'insufficient balance' }, 400);
  expect((await take()).body['code']).toBe('refused');
  expect((await look()).list[0]).toMatchObject({ status: 'failed', reason: expect.stringContaining('insufficient balance') as string });
  for (const lost of [() => json({}, 502), () => { throw new Error('timeout'); }]) {
    cashout = lost;
    expect((await take()).status).toBe(200);
    expect((await look()).list[0]?.status).toBe('waiting');
    await pool.query(`update withdrawals set created_at = created_at - interval '3 minutes'`);
    expect((await look()).list[0]?.status).toBe('unsure');
  }
  expect(sent).toHaveLength(3);
});

async function paidTent() {
  const token = await guest();
  const unit = (await state(token)).units.find((u) => u.kind === 'tent');
  const [id, body] = [uuid(), { kind: 'tent', stays: [{ unitId: unit?.id, slots: [0, 2] }], total: 10000 }];
  expect((await call(token, 'POST', '/orders', { id, ...body })).status).toBe(200);
  await call(admin, 'POST', `/staff/orders/${id}/payment`, { id: uuid(), method: 'cash', amount: 10000 });
  const rebook = async () => (await call(await guest(), 'POST', '/orders', { id: uuid(), ...body })).status;
  const mine = async () => (await state(token)).orders[0];
  const refund = (over: object = {}, who = admin) => call(who, 'POST', `/staff/orders/${id}/refund`, { id: uuid(), method: 'paypack', amount: 10000, cancel: true, phone: '0781234567', password: GOOD, ...over });
  return { rebook, mine, refund };
}

test('a refund sends the money once, cancels the booking and opens the place', async () => {
  const { rebook, mine, refund } = await paidTent();
  expect((await refund({}, (await member('money')).token)).status).toBe(403);
  expect((await refund({ password: 'wrong one' })).body['code']).toBe('password');
  expect((await refund({ amount: 10001 })).body['code']).toBe('too_much');
  expect(await mine()).toMatchObject({ status: 'paid', confirmed: 10000 });
  expect(sent).toEqual([]);
  expect(await rebook()).not.toBe(200);

  const id = uuid();
  expect((await refund({ id })).status).toBe(200);
  expect((await refund({ id })).status).toBe(200);
  expect((await refund()).body['code']).toBe('too_much');
  expect(sent).toEqual([{ amount: 10000, number: '0781234567' }]);
  expect(await mine()).toMatchObject({ status: 'cancelled', confirmed: 0, refunded: 10000 });
  expect(await rebook()).toBe(200);
  expect((await staffState(admin)).refunds).toMatchObject([{ id, sending: 'waiting' }]);
  expect((await call(admin, 'DELETE', `/staff/refunds/${id}`)).body['code']).toBe('sent');

  ended = 'successful';
  await call('x'.repeat(30), 'POST', '/paypack', { data: { ref: 'out-1' } });
  expect((await staffState(admin)).refunds).toMatchObject([{ id, sending: 'sent' }]);
});

test('when Paypack refuses or fails, the money goes back to being owed', async () => {
  const { mine, refund } = await paidTent();
  cashout = () => json({ message: 'insufficient balance' }, 400);
  expect((await refund()).body['code']).toBe('refused');
  expect(await mine()).toMatchObject({ status: 'cancelled', confirmed: 10000, refunded: 0 });

  cashout = () => json({ ref: 'out-1' });
  expect((await refund()).status).toBe(200);
  ended = 'failed';
  await pool.query(`update withdrawals set looked_at = now() - interval '1 minute'`);
  await staffState(admin);
  expect(await mine()).toMatchObject({ confirmed: 10000, refunded: 0 });
  expect((await refund({ method: 'cash' })).status).toBe(200);
  expect(await mine()).toMatchObject({ confirmed: 0, refunded: 10000 });
});

test('a refund with a lost answer is settled by an admin who looked', async () => {
  const { mine, refund } = await paidTent();
  cashout = () => { throw new Error('timeout'); };
  const id = uuid();
  expect((await refund({ id })).status).toBe(200);
  expect((await call(admin, 'DELETE', `/staff/refunds/${id}`)).body['code']).toBe('sent');
  await pool.query(`update withdrawals set created_at = created_at - interval '3 minutes'`);
  expect((await call(admin, 'DELETE', `/staff/refunds/${id}`)).status).toBe(200);
  expect(await mine()).toMatchObject({ confirmed: 10000, refunded: 0 });
  expect((await look()).list[0]?.status).toBe('failed');
});

test('room money stays with the hotel: no Paypack refund, and its own totals', async () => {
  const token = await guest();
  await pool.query('update event set show_room = true');
  const type = (await state(token)).roomTypes[0];
  const id = uuid();
  expect((await call(token, 'POST', '/orders', { id, kind: 'room', stays: [{ roomType: type?.name, slots: [0, 2] }], total: type?.price })).status).toBe(200);
  await call(admin, 'POST', `/staff/orders/${id}/payment`, { id: uuid(), method: 'momo', amount: type?.price });
  await paidTent();

  const refund = (method: string) => call(admin, 'POST', `/staff/orders/${id}/refund`, { id: uuid(), method, amount: type?.price, cancel: true, phone: '0781234567', password: GOOD });
  expect((await refund('paypack')).body['code']).toBe('hotel');
  expect(sent).toEqual([]);
  expect((await state(token)).orders[0]?.status).toBe('paid');

  const tables = (await call(admin, 'GET', '/staff/reports/payments')).body as unknown as { title: string; rows: unknown[][] }[];
  const approved = (title: string) => (JSON.stringify(tables).includes(title) ? Object.values(tables).flat().find((t) => t?.title === title)?.rows[0] : null);
  expect(approved('Church money')).toEqual(['Approved', 1, 10000]);
  expect(approved('DOVE Hotel rooms')).toEqual(['Approved', 1, type?.price]);
  expect((await refund('cash')).status).toBe(200);
});
