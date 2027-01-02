import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tx } from '../server/db.ts';
import { payByRequest } from '../server/orders.ts';
import type { Report } from '../shared/types.ts';
import { app, call, guest, member, pool, reset, state, uuid } from './helpers.ts';

const json = (body: object) => new Response(JSON.stringify(body));
let fees: Record<string, number>;
let admin: string;

beforeEach(async () => {
  await reset();
  fees = { 'in-1': 460.4, 'out-1': 23 };
  vi.stubEnv('CLIENT_ID', 'test-id');
  vi.stubEnv('CLIENT_SECRET', 'test-secret');
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input.endsWith('/authorize')) return json({ access: 'token' });
    if (input.endsWith('/merchants/me')) return json({ balance: 18517 });
    const ref = new URL(input).searchParams.get('ref') ?? '';
    return json({ transactions: ref in fees ? [{ event_kind: 'transaction:processed', data: { ref, amount: 1, fee: fees[ref], status: 'successful' } }] : [] });
  }));
  admin = (await member('admin')).token;
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => { await app.close(); await pool.end(); });

const tent = async (n: number, slots: [number, number], total: number) => {
  const token = await guest(`Guest Number${'abcdef'[n]}`);
  const id = uuid();
  const unitId = (await state(token)).units.filter((u) => u.kind === 'tent')[n]?.id;
  expect((await call(token, 'POST', '/orders', { id, kind: 'tent', stays: [{ unitId, slots }], total })).status).toBe(200);
  return id;
};
const read = async () => (await call(admin, 'GET', '/staff/reports/summary')).body['tables'] as unknown as Report[];
const rowsOf = (tables: Report[], title: string) => tables.find((x) => x.title === title)?.rows;

test('the leaders’ report splits the money by how it came, with Paypack’s own charges', async () => {
  const [byCode, inApp, inCash] = [await tent(0, [0, 2], 10000), await tent(1, [0, 4], 20000), await tent(2, [2, 3], 5000)];
  await call(admin, 'POST', `/staff/orders/${byCode}/payment`, { id: uuid(), method: 'momo', amount: 10000 });
  await call(admin, 'POST', `/staff/orders/${inCash}/payment`, { id: uuid(), method: 'cash', amount: 6000 });
  await call(admin, 'POST', `/staff/orders/${inCash}/refund`, { id: uuid(), method: 'cash', amount: 1000 });
  const asked = { id: uuid(), orderId: inApp, ref: 'in-1', amount: 20000 };
  await pool.query(`insert into pay_requests (id, order_id, phone, amount, ref) values ($1, $2, '+250781234567', 20000, 'in-1')`, [asked.id, inApp]);
  await tx(pool, (db) => payByRequest(db, asked));
  await pool.query(`insert into withdrawals (id, staff_id, phone, amount, ref, status) select $1, id, '+250781234567', 1000, 'out-1', 'sent' from staff limit 1`, [uuid()]);

  const tables = await read();
  expect(rowsOf(tables, 'Church money')).toEqual([
    [expect.stringContaining('MoMo'), 1, 10000, '—', 0, 10000],
    ['In the app (Paypack)', 1, 20000, 483, 0, 19517],
    ['Cash', 1, 6000, '—', 1000, 5000],
    ['Total', 3, 36000, 483, 1000, 34517],
  ]);
  expect(rowsOf(tables, 'Paypack account')).toEqual([['Received from guests', 1, 20000], ['Charges on those payments', '', -460], ['Sent to the church', 1, -1000], ['Charges on sending', '', -23], ['Left in Paypack', '', 18517]]);
  expect(rowsOf(tables, 'Tents')).toEqual([['Half day', 1, 5000], ['Full day', 1, 10000], ['Both days', 1, 20000], ['Total', 3, 35000]]);
  expect(JSON.stringify(rowsOf(tables, 'Check before you send it'))).toContain('Agrees with this report: 18,517 RWF');
  expect(JSON.stringify(tables)).not.toMatch(/Number[abc]|\+?250\d{6}|ORD-/);

  fees = { 'out-1': 23 };
  const unsure = await read();
  expect(rowsOf(unsure, 'Church money')?.at(-1)).toEqual(['Total', 3, 36000, 'Not known', 1000, 'Not known']);
  expect(JSON.stringify(rowsOf(unsure, 'Check before you send it'))).toContain('did not give the charge for 1');
});

test('room money stays apart, and only an admin opens the report', async () => {
  const token = await guest();
  await pool.query('update event set show_room = true');
  const id = uuid();
  await call(token, 'POST', '/orders', { id, kind: 'room', stays: [{ roomType: 'Single room', slots: [0, 4] }], total: 60000 });
  await call(admin, 'POST', `/staff/orders/${id}/payment`, { id: uuid(), method: 'cash', amount: 60000 });
  const tables = await read();
  expect(rowsOf(tables, 'Church money')?.at(-1)).toEqual(['Total', 0, 0, 0, 0, 0]);
  expect(rowsOf(tables, 'DOVE Hotel room money')?.at(-1)).toEqual(['Total', 1, 60000, 0, 60000]);
  expect(rowsOf(tables, 'Rooms')).toEqual([['Single room', 2, 60000], ['Total', 2, 60000]]);
  expect(rowsOf(tables, 'Paypack account')).toBeUndefined();
  expect((await call((await member('money')).token, 'GET', '/staff/reports/summary')).status).toBe(403);
});
