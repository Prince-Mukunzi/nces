import { readdir, readFile } from 'node:fs/promises';
import { afterAll, expect, test } from 'vitest';
import { migrate } from '../server/migrate.ts';
import { app, pool, uuid } from './helpers.ts';

afterAll(async () => { await app.close(); await pool.end(); });

test('a database with bookings from the first release updates cleanly', async () => {
  await pool.query('drop schema public cascade; create schema public; create table migrations (name text primary key, at timestamptz not null default now())');
  const old = (await readdir('server/migrations')).filter((f) => f < '005').sort();
  for (const name of old) {
    await pool.query(await readFile(`server/migrations/${name}`, 'utf8'));
    await pool.query('insert into migrations (name) values ($1)', [name]);
  }
  const [guest, unit, order] = [uuid(), uuid(), uuid()];
  await pool.query(`insert into guests (id, token_hash, name, phone, code) values ($1, 'x', 'Grace', '0780000001', 'AAAAA')`, [guest]);
  await pool.query(`insert into units (id, kind, name, price_full) values ($1, 'tent', 'T01', 10000)`, [unit]);
  await pool.query(`insert into units (id, kind, name, price_full) values ($1, 'igitaka', 'I01', 6000)`, [uuid()]);
  await pool.query(`insert into orders (id, guest_id, kind, total, status) values ($1, $2, 'tent', 10000, 'paid')`, [order, guest]);
  await pool.query(`insert into stays (order_id, unit_id, slots) values ($1, $2, '[0,2)')`, [order, unit]);
  expect((await migrate(pool))[0]).toBe('005_places_and_pastors.sql');
  expect((await pool.query(`select name from units where kind = 'igitaka'`)).rows).toEqual([{ name: 'U01' }]);
  expect((await pool.query('select price from stays')).rows).toEqual([{ price: 10000 }]);
});

test('umbrellas are retired, except one that is still booked', async () => {
  const [free, booked, tent, who, order] = [uuid(), uuid(), uuid(), uuid(), uuid()];
  await pool.query(`delete from migrations where name like '010%'`);
  await pool.query('alter table care drop column party');
  await pool.query(`insert into units (id, kind, name, price_full) values ($1, 'igitaka', 'U08', 6000), ($2, 'igitaka', 'U09', 6000), ($3, 'tent', 'T98', 10000)`, [free, booked, tent]);
  await pool.query(`insert into guests (id, token_hash, name, phone, code) values ($1, 'y', 'Old Booking', '+250780000009', 'ACDEF')`, [who]);
  await pool.query(`insert into orders (id, guest_id, kind, total, status) values ($1, $2, 'igitaka', 6000, 'paid')`, [order, who]);
  await pool.query('insert into stays (order_id, unit_id, slots, price) values ($1, $2, int4range(0, 2), 6000)', [order, booked]);
  await migrate(pool);
  expect((await pool.query('select name, gone from units where id = any($1) order by name', [[free, booked, tent]])).rows)
    .toEqual([{ name: 'T98', gone: false }, { name: 'U08', gone: true }, { name: 'U09', gone: false }]);
});
