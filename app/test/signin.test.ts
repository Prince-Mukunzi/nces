import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { makeInvite } from '../server/staff.ts';
import { app, call, member, pool, reset, staffState } from './helpers.ts';

beforeEach(reset);
afterAll(async () => { await app.close(); await pool.end(); });

const NONE = 'x'.repeat(30);
const GOOD = 'umusozi mwiza';
const signIn = (password: string, phone = '078 000 0000') => call(NONE, 'POST', '/staff/sign-in', { phone, password });

test('an admin signs in on another phone, and the first one is signed out', async () => {
  const admin = await member('admin');
  expect((await signIn(GOOD)).status).toBe(401);
  expect((await call(admin.token, 'PUT', '/staff/password', { password: '12345678' })).body['code']).toBe('weak');
  expect((await call(admin.token, 'PUT', '/staff/password', { password: 'short' })).body['code']).toBe('weak');
  expect((await call(admin.token, 'PUT', '/staff/password', { password: GOOD })).status).toBe(200);
  expect((await staffState(admin.token)).me.hasPassword).toBe(true);
  const { status, body } = await signIn(GOOD);
  expect(status).toBe(200);
  expect((await staffState(String(body['token']))).me.id).toBe(admin.id);
  expect((await call(admin.token, 'GET', '/staff/state')).status).toBe(401);
});

test('a wrong password and an unknown number get the same answer, and guessing stops', async () => {
  const admin = await member('admin');
  await call(admin.token, 'PUT', '/staff/password', { password: GOOD });
  expect(await signIn('wrong one')).toEqual(await signIn('wrong one', '0781111111'));
  for (let i = 0; i < 7; i++) expect((await signIn('wrong one')).status).toBe(401);
  expect((await signIn(GOOD)).status).toBe(429);
  expect((await call(admin.token, 'GET', '/staff/state')).status).toBe(200);
});

test('a password stops working when access is off, a new link is made or the person is removed', async () => {
  const admin = await member('admin');
  const other = await member('money');
  await pool.query(`update staff set phone = '+250781234567' where id = $1`, [other.id]);
  const set = () => call(other.token, 'PUT', '/staff/password', { password: GOOD });
  const tryIt = async () => (await signIn(GOOD, '0781234567')).status;
  await set();
  await pool.query('update staff set active = false where id = $1', [other.id]);
  expect(await tryIt()).toBe(401);
  await pool.query('update staff set active = true where id = $1', [other.id]);
  await makeInvite(pool, other.id, 'http://test.localhost');
  expect(await tryIt()).toBe(401);
  await set();
  await call(admin.token, 'DELETE', `/staff/team/${other.id}`);
  expect(await tryIt()).toBe(401);
});

test('nobody sets a password without being signed in, and signing in gives only their own role', async () => {
  expect((await call(NONE, 'PUT', '/staff/password', { password: GOOD })).status).toBe(401);
  const usher = await member('usher');
  await call(usher.token, 'PUT', '/staff/password', { password: GOOD });
  const token = String((await signIn(GOOD)).body['token']);
  expect((await call(token, 'POST', `/staff/team/${usher.id}/invite`)).status).toBe(403);
});

test('an admin gives a password, and the person signs in with it and their phone number', async () => {
  const admin = await member('admin');
  const id = uuid();
  const save = (over: object = {}, token = admin.token) => call(token, 'PUT', `/staff/team/${id}`, { name: 'Dove Reception', phone: '0788000111', roles: ['hotel'], shifts: [], active: true, ...over });
  const enter = (password: string) => call('x'.repeat(30), 'POST', '/staff/sign-in', { phone: '0788 000 111', password });
  const works = async (token: unknown) => (await call(String(token), 'GET', '/staff/state')).status;

  expect((await save({ password: 'short' })).body['code']).toBe('weak');
  expect((await enter('kamo4827')).status).toBe(401);
  expect((await save({ password: 'kamo4827' })).status).toBe(200);
  const first = (await enter('kamo4827')).body['token'];
  expect(await works(first)).toBe(200);
  expect((await save({ password: 'mine12345' }, String(first))).status).toBe(403);

  // Changing only the details keeps both the password and the phone signed in.
  expect((await save({ name: 'Dove Desk' })).status).toBe(200);
  expect(await works(first)).toBe(200);

  expect((await save({ password: 'nuze7394' })).status).toBe(200);
  expect(await works(first)).toBe(401);
  expect((await enter('kamo4827')).status).toBe(401);
  expect((await enter('nuze7394')).status).toBe(200);

  expect((await call(admin.token, 'PUT', `/staff/team/${admin.id}`, { name: 'Admin', phone: '0780000000', roles: ['admin'], shifts: [], active: true, password: 'fresh4321' })).status).toBe(200);
  expect(await works(admin.token)).toBe(200);
  expect(JSON.stringify((await pool.query('select detail from audit')).rows)).not.toMatch(/kamo4827|nuze7394|fresh4321/);
});
