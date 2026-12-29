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

test('the hotel list keeps rooms already added, bookings and counts an admin set', async () => {
  const [kept, short, who, order] = [uuid(), uuid(), uuid(), uuid()];
  await pool.query(`delete from migrations where name like '016%'`);
  await pool.query(`delete from units where kind = 'room'`);
  await pool.query(`delete from room_types where name = 'Double room'`);
  await pool.query(`update room_types set rooms = case name when 'Triple room' then 7 end`);
  await pool.query(`insert into units (id, kind, name, label, price_full, open) values ($1, 'room', 'ROOM 110', 'Twin room', 35000, false), ($2, 'room', 'R501', 'Single room', 30000, true)`, [kept, short]);
  await pool.query(`insert into guests (id, token_hash, name, phone, code) values ($1, 'z', 'Early Booking', '+250780000010', 'ACDEG')`, [who]);
  await pool.query(`insert into orders (id, guest_id, kind, total, status) values ($1, $2, 'room', 35000, 'paid')`, [order, who]);
  await pool.query(`insert into stays (order_id, slots, price, room_type) values ($1, int4range(0, 2), 35000, 'Twin room')`, [order]);
  expect(await migrate(pool)).toEqual(['016_hotel_rooms.sql']);
  const { rows } = await pool.query<{ id: string; name: string; open: boolean }>(`select id, name, open from units where kind = 'room' and not gone`);
  expect(rows).toHaveLength(59);
  expect(rows.filter((r) => /110|501/.test(r.name)).sort((a, b) => a.name.localeCompare(b.name))).toEqual([{ id: short, name: 'R501', open: true }, { id: kept, name: 'ROOM 110', open: false }]);
  expect((await pool.query('select name, rooms from room_types order by sort')).rows).toEqual([{ name: 'Single room', rooms: 14 }, { name: 'Twin room', rooms: 25 }, { name: 'Double room', rooms: 0 }, { name: 'Triple room', rooms: 7 }]);
  expect((await pool.query('select live, room_type from stays where order_id = $1', [order])).rows).toEqual([{ live: true, room_type: 'Twin room' }]);
});

test('the first menu becomes sections, and orders already made keep their food', async () => {
  const [who, order] = [uuid(), uuid()];
  await pool.query(`delete from migrations where name like '017%'`);
  await pool.query('delete from dishes; alter table dishes drop column section, drop column choices; alter table order_lines drop constraint order_lines_pkey, drop column choice, drop column given_at, add primary key (order_id, dish_id)');
  const menu: [string, string, number][] = [['Breakfast', '', 5000], ['Chicken', 'Main dish with accompaniments', 10000], ['Beef', 'Main dish with accompaniments', 10000], ['Fish', 'Main dish with accompaniments', 10000],
    ['Single package', '1 snack and 1 cup of drink', 1000], ['Full set', '3 different snacks and 1 cup of drink', 2000], ['Hot drink', '1 cup', 1500], ['Bottle of water', '', 1000], ['Bottle of juice', '', 1000]];
  for (const [sort, [name, detail, price]] of menu.entries()) await pool.query('insert into dishes (id, name, detail, price, sort) values ($1, $2, $3, $4, $5)', [uuid(), name, detail, price, sort]);
  await pool.query(`insert into guests (id, token_hash, name, phone, code) values ($1, 'm', 'Hungry Guest', '+250780000011', 'ACDEH')`, [who]);
  await pool.query(`insert into orders (id, guest_id, kind, total, status, stage, delivered_at) values ($1, $2, 'food', 20000, 'paid', 'delivered', now())`, [order, who]);
  await pool.query(`insert into order_lines (order_id, dish_id, name, price, qty) select $1, id, name, price, 1 from dishes where name in ('Fish', 'Chicken')`, [order]);
  expect(await migrate(pool)).toEqual(['017_menu_sections.sql']);
  expect((await pool.query('select name, detail, price, section, choices from dishes where not gone order by section, sort')).rows).toEqual([
    { name: 'Breakfast', detail: '', price: 5000, section: 'breakfast', choices: [] },
    { name: 'Hot drink', detail: '1 cup', price: 1500, section: 'hot', choices: [] },
    { name: 'Main dish', detail: 'Fish, beef or chicken + accompaniments', price: 10000, section: 'lunch', choices: ['Fish', 'Beef', 'Chicken'] },
    { name: 'Single package', detail: '1 snack + 1 cup of drink', price: 1000, section: 'snacks', choices: [] },
    { name: 'Full set', detail: '3 different snacks + 1 cup of drink', price: 2000, section: 'snacks', choices: [] },
    { name: 'Bottle of water', detail: '', price: 1000, section: 'snacks', choices: [] },
    { name: 'Bottle of juice', detail: '', price: 1000, section: 'snacks', choices: [] },
  ]);
  expect((await pool.query('select l.name, d.section, l.given_at is not null as given from order_lines l join dishes d on d.id = l.dish_id where l.order_id = $1 order by l.name', [order])).rows)
    .toEqual([{ name: 'Chicken', section: 'lunch', given: true }, { name: 'Fish', section: 'lunch', given: true }]);
});
