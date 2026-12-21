import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { buildApp } from '../server/app.ts';
import { newSecret } from '../server/auth.ts';
import { openPool, tx } from '../server/db.ts';
import { migrate } from '../server/migrate.ts';
import { seed } from '../server/seed.ts';
import { makeInvite } from '../server/staff.ts';
import type { GuestState, Role, StaffState } from '../shared/types.ts';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/.test(url)) throw new Error('Set TEST_DATABASE_URL to a throwaway database with "test" in its name.');

export const pool = openPool(url);
export const app = await buildApp(pool, { publicUrl: 'http://test.localhost' });

/** A time during the seeded event, because food and pastors are only there then. */
export const DURING = Date.parse('2026-12-30T08:00:00+02:00');

export async function reset() {
  vi.useFakeTimers({ toFake: ['Date'], now: DURING });
  await pool.query('drop schema public cascade; create schema public');
  await migrate(pool);
  await tx(pool, seed);
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export async function call(token: string, method: Method, path: string, body?: object) {
  const reply = await app.inject({ method, url: `/api${path}`, headers: { authorization: `Bearer ${token}` }, ...(body ? { payload: body } : {}) });
  return { status: reply.statusCode, body: reply.json<Record<string, unknown>>() };
}

export async function state(token: string): Promise<GuestState> {
  return (await app.inject({ url: '/api/state', headers: { authorization: `Bearer ${token}` } })).json<GuestState>();
}
export async function staffState(token: string): Promise<StaffState> {
  return (await app.inject({ url: '/api/staff/state', headers: { authorization: `Bearer ${token}` } })).json<StaffState>();
}

let phones = 0;
export async function guest(name = 'Grace Uwase') {
  const token = newSecret();
  await call(token, 'PUT', '/me', { id: randomUUID(), name, phone: `078${String(++phones).padStart(7, '0')}` });
  return token;
}

export async function member(...roles: Role[]) {
  const id = randomUUID();
  await pool.query('insert into staff (id, name, phone, roles) values ($1, $2, $3, $4)', [id, `Staff ${roles.join()}`, '+250780000000', roles]);
  const { link, pin } = await makeInvite(pool, id, 'http://test.localhost');
  const joined = await call('x'.repeat(30), 'POST', '/staff/join', { invite: link.split('/').at(-1) ?? '', pin });
  return { id, token: String(joined.body['token']) };
}

export const uuid = randomUUID;
export const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
export const sms = (txid: string, amount: number, from = 'Alice TESTER') =>
  `You have received ${amount} RWF from ${from} (*********123) at 2026-12-30 08:30:37 . Balance:145979 RWF. FT Id: ${txid}`;
export const paid = (txid: string, amount: number) =>
  `TxId:${txid}*S*Your payment of ${amount.toLocaleString('en-US')} RWF to ADEPR PAROISSE NTORA 828766 was completed at 2026-12-30 08:30:37.  Balance: 125,979 RWF. Fee 0 RWF.*EN#`;
