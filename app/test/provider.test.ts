import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { app, call, guest, member, pool, reset, staffState, state, uuid } from './helpers.ts';

type Sent = { amount: number; number: string };
let answers: Record<string, string>;
let prompts: Sent[];
let cashin: (sent: Sent) => Response;
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(async () => {
  await reset();
  [answers, prompts] = [{}, []];
  cashin = () => json({ ref: `ref-${prompts.length}`, status: 'pending' });
  vi.stubEnv('CLIENT_ID', 'test-id');
  vi.stubEnv('CLIENT_SECRET', 'test-secret');
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/authorize')) return JSON.parse(String(init.body)).client_id === 'test-id' ? json({ access: 'token', refresh: 'again' }) : json({ message: 'agent not found' }, 404);
    expect(init.headers).toMatchObject({ authorization: 'Bearer token' });
    if (url.pathname.endsWith('/cashin')) {
      const sent = JSON.parse(String(init.body)) as Sent;
      prompts.push(sent);
      return cashin(sent);
    }
    const ref = url.searchParams.get('ref') ?? '';
    const amount = prompts[Number(ref.split('-')[1]) - 1]?.amount;
    const created = { event_kind: 'transaction:created', data: { ref, amount, status: 'pending' } };
    return json({ transactions: answers[ref] ? [{ event_kind: 'transaction:processed', data: { ref, amount, status: answers[ref] } }, created] : [created] });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await app.close(); await pool.end(); });

const later = () => pool.query(`update pay_requests set looked_at = now() - interval '1 minute'`);
async function tent(token: string) {
  const unit = (await state(token)).units.find((u) => u.kind === 'tent');
  const id = uuid();
  expect((await call(token, 'POST', '/orders', { id, kind: 'tent', stays: [{ unitId: unit?.id, slots: [0, 2] }], total: 10000 })).status).toBe(200);
  return id;
}
const ask = (token: string, order: string, phone = '0781234567', id = uuid()) => call(token, 'POST', `/orders/${order}/ask`, { id, phone });
const check = async (token: string, order: string) => { await later(); return (await call(token, 'GET', `/orders/${order}/ask`)).body; };

test('a guest approves on their phone and the order turns paid by itself, once', async () => {
  const token = await guest();
  const order = await tent(token);
  expect((await state(token)).event.payInApp).toBe(true);
  const other = await guest('Someone Else');
  expect((await ask(other, order)).status).toBe(404);
  expect((await call(other, 'GET', `/orders/${order}/ask`)).status).toBe(404);
  expect((await ask(token, order, '+447911123456')).body['code']).toBe('phone');

  const id = uuid();
  expect((await ask(token, order, '0781234567', id)).status).toBe(200);
  expect((await ask(token, order, '0781234567', id)).status).toBe(200);
  expect((await ask(token, order)).body['code']).toBe('asked');
  expect(prompts).toEqual([{ amount: 10000, number: '0781234567' }]);
  expect(await check(token, order)).toMatchObject({ status: 'unpaid', asked: { status: 'waiting', digits: '567' } });

  answers['ref-1'] = 'successful';
  await later();
  await Promise.all([1, 2, 3].map(() => call(token, 'GET', `/orders/${order}/ask`)));
  expect((await state(token)).orders[0]).toMatchObject({ status: 'paid', confirmed: 10000, asked: { status: 'paid' } });
  expect((await ask(token, order)).body['code']).toBe('paid');
  expect((await staffState((await member('money')).token)).payments).toMatchObject([{ txid: 'ref-1', status: 'confirmed', amount: 10000 }]);
});

test('a refused prompt lets the guest try again', async () => {
  const token = await guest();
  const order = await tent(token);
  await ask(token, order);
  answers['ref-1'] = 'failed';
  expect(await check(token, order)).toMatchObject({ status: 'unpaid', asked: { status: 'failed' } });
  expect((await ask(token, order)).status).toBe(200);
});

test('a guest who closes the app after approving still gets the place', async () => {
  const token = await guest();
  const order = await tent(token);
  await ask(token, order);
  answers['ref-1'] = 'successful';
  await later();
  await pool.query(`update orders set expires_at = now() - interval '1 minute' where id = $1`, [order]);
  const desk = await member('money');
  expect((await staffState(desk.token)).orders[0]).toMatchObject({ status: 'paid', confirmed: 10000 });
});

test('Paypack’s own message settles the order at once, and a forged one does nothing', async () => {
  const token = await guest();
  const order = await tent(token);
  await ask(token, order);
  const tell = (payload: object) => app.inject({ method: 'POST', url: '/api/paypack', payload });
  const message = { event_kind: 'transaction:processed', data: { ref: 'ref-1', amount: 10000, status: 'successful' } };
  expect((await app.inject({ method: 'HEAD', url: '/api/paypack' })).statusCode).toBe(200);
  for (const forged of [message, { data: { ref: 'ref-99', status: 'successful' } }, { hello: 1 }]) expect((await tell(forged)).statusCode).toBe(200);
  expect((await state(token)).orders[0]).toMatchObject({ status: 'unpaid', confirmed: 0 });

  answers['ref-1'] = 'successful';
  await Promise.all([tell(message), tell(message)]);
  expect((await state(token)).orders[0]).toMatchObject({ status: 'paid', confirmed: 10000 });
});

test('money approved after someone else took the place is never lost', async () => {
  const [late, other] = [await guest(), await guest('Someone Else')];
  const order = await tent(late);
  await ask(late, order);
  await pool.query(`update orders set expires_at = now() - interval '1 minute' where id = $1`, [order]);
  await state(late);
  await tent(other);
  answers['ref-1'] = 'successful';
  expect((await check(late, order))['status']).toBe('stuck');
  expect((await state(late)).orders[0]?.confirmed).toBe(10000);
});

test('a clear refusal ends the request, a lost answer does not', async () => {
  const token = await guest();
  const order = await tent(token);
  cashin = () => json({ message: 'no' }, 400);
  expect(await ask(token, order)).toMatchObject({ status: 502, body: { code: 'provider_400', reason: 'Paypack refused transactions/cashin: 400 no' } });
  expect((await state(token)).orders[0]?.asked?.status).toBe('failed');
  cashin = () => { throw new TypeError('lost'); };
  expect((await ask(token, order)).status).toBe(200);
  expect((await state(token)).orders[0]?.asked?.status).toBe('waiting');
  expect((await ask(token, order)).body['code']).toBe('asked');
  await pool.query(`update pay_requests set created_at = now() - interval '3 minutes'`);
  expect(await check(token, order)).toMatchObject({ asked: { status: 'failed' } });
});

test('room money for the hotel is never taken through the church account', async () => {
  const token = await guest();
  const id = uuid();
  const type = (await state(token)).roomTypes[0];
  await pool.query(`update event set room_pay_code = '005701', show_room = true`);
  expect((await call(token, 'POST', '/orders', { id, kind: 'room', stays: [{ roomType: type?.name, slots: [0, 2] }], total: type?.price })).body).toEqual({ ok: true });
  expect((await ask(token, id)).body['code']).toBe('no_provider');
  expect(prompts).toEqual([]);
});

test('the key check says what Paypack thinks of the keys and never shows them', async () => {
  const keys = async () => (await call('', 'GET', '/paypack')).body['keys'];
  expect(await keys()).toBe('accepted');
  vi.stubEnv('CLIENT_ID', 'wrong-id');
  expect(await keys()).toBe('Paypack refused auth/agents/authorize: 404 agent not found');
  vi.stubEnv('CLIENT_ID', `"${uuid()}"`);
  vi.stubEnv('CLIENT_SECRET', 'abcdef0123');
  expect((await call('', 'GET', '/paypack')).body['shape']).toEqual({ CLIENT_ID: '38 characters, unusual, has quotes', CLIENT_SECRET: '10 characters, like a secret' });
  vi.stubEnv('CLIENT_ID', '');
  expect(await keys()).toBe('missing');
  expect(prompts).toEqual([]);
});

test('without keys nothing can be asked', async () => {
  const token = await guest();
  const order = await tent(token);
  vi.stubEnv('CLIENT_SECRET', '');
  await pool.query('update revision set shared = shared + 1');
  expect((await state(token)).event.payInApp).toBe(false);
  expect((await ask(token, order)).body['code']).toBe('no_provider');
});
