import { execFileSync } from 'node:child_process';
import { createVerify } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../server/app.ts';
import { makeTicket, readTicket } from '../server/wallet.ts';
import { app, call, guest, pool, reset, state } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'wallet-'));
const at = (name: string) => join(dir, name);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Test pass', '-keyout', at('key.pem'), '-out', at('cert.pem')], { stdio: 'ignore' });
const cert = readFileSync(at('cert.pem'));
const key = readFileSync(at('key.pem'));
const ready = await buildApp(pool, { publicUrl: 'http://test.localhost', wallets: {
  apple: { team: 'TEAM123456', passType: 'pass.test.prayer', cert, key, wwdr: cert, password: undefined },
  google: { issuer: '3388000000000000000', email: 'wallet@example.com', key: key.toString() },
} });

beforeAll(reset);
afterAll(async () => { await ready.close(); await app.close(); await pool.end(); });

const ask = (token: string, kind: string) => ready.inject({ method: 'POST', url: `/api/wallet/${kind}`, headers: { authorization: `Bearer ${token}` }, payload: { lang: 'en' } });

test('wallets stay hidden until the church adds its accounts', async () => {
  const token = await guest();
  expect((await state(token)).wallets).toEqual([]);
  expect((await call(token, 'POST', '/wallet/apple', { lang: 'en' })).status).toBe(404);
  const shown = await ready.inject({ url: '/api/state', headers: { authorization: `Bearer ${token}` } });
  expect(shown.json()).toMatchObject({ wallets: ['apple', 'google'] });
});

test('an Apple pass is signed and carries the same code as the app', async () => {
  const token = await guest('Grace Uwase');
  const code = (await state(token)).me?.code;
  const reply = await ready.inject({ url: (await ask(token, 'apple')).json<{ url: string }>().url });
  expect(reply.headers['content-type']).toBe('application/vnd.apple.pkpass');
  writeFileSync(at('pass.zip'), reply.rawPayload);
  const read = (name: string) => execFileSync('unzip', ['-p', at('pass.zip'), name]);
  expect(JSON.parse(read('pass.json').toString())).toMatchObject({ serialNumber: code, barcodes: [{ message: `NTORA:${code}`, format: 'PKBarcodeFormatQR' }] });
  writeFileSync(at('manifest'), read('manifest.json'));
  writeFileSync(at('signature'), read('signature'));
  execFileSync('openssl', ['smime', '-verify', '-noverify', '-inform', 'DER', '-in', at('signature'), '-content', at('manifest'), '-out', '/dev/null'], { stdio: 'pipe' });
});

test('a Google link is signed, short enough to open, and carries the same code', async () => {
  const token = await guest('Jean Damascene Habimana');
  const code = (await state(token)).me?.code;
  const { url } = (await ask(token, 'google')).json<{ url: string }>();
  const [head = '', body = '', signature = ''] = url.replace('https://pay.google.com/gp/v/save/', '').split('.');
  expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(cert, signature, 'base64url')).toBe(true);
  expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toMatchObject({ payload: { eventTicketObjects: [{ ticketNumber: code, barcode: { value: `NTORA:${code}` } }] } });
  expect(url.length).toBeLessThan(2000);
});

test('pass links expire and cannot be changed', () => {
  expect(readTicket(key, makeTicket(key, 'someone', 'rw'))).toEqual({ guestId: 'someone', lang: 'rw' });
  expect(readTicket(key, makeTicket(key, 'someone', 'en', -1))).toBeNull();
  expect(readTicket(key, makeTicket(key, 'someone', 'en').replace('someone', 'another'))).toBeNull();
  expect(readTicket(Buffer.from('another key'), makeTicket(key, 'someone', 'en'))).toBeNull();
});
