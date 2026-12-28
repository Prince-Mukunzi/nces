import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Withdrawals } from '../shared/types.ts';
import { app, call, member, pool, reset, uuid } from './helpers.ts';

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
