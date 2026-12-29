import { randomUUID } from 'node:crypto';
import type { Section, UnitKind } from '../shared/types.ts';
import { one, type Db } from './db.ts';

const DISHES: [string, string, number, Section, string[]?][] = [
  ['Single package', '1 snack + 1 cup of drink', 1000, 'snacks'],
  ['Full set', '3 different snacks + 1 cup of drink', 2000, 'snacks'],
  ['Bottle of water', '', 1000, 'snacks'],
  ['Bottle of juice', '', 1000, 'snacks'],
  ['Main dish', 'Fish, beef or chicken + accompaniments', 10000, 'lunch', ['Fish', 'Beef', 'Chicken']],
  ['Breakfast', '', 5000, 'breakfast'],
  ['Hot drink', '1 cup', 1500, 'hot'],
];

export async function seed(db: Db): Promise<boolean> {
  if (await one(db, 'select 1 from event')) return false;
  await db.query(`insert into event (name, motto, church, first_day, days, nights, day_starts, midday, day_ends, pay_code, pay_name)
    values ('48 Hours End of the Year Thanksgiving Prayers', 'Rooted in Christ, deeper in Prayer', 'ADEPR Ntora Church, English Service', '2026-12-30', 2, 2, '05:00', '12:00', '19:00', '828766', 'ADEPR PAROISSE NTORA')`);
  for (const [sort, [name, detail, price, section, choices = []]] of DISHES.entries()) {
    await db.query('insert into dishes (id, name, detail, price, sort, section, choices) values ($1, $2, $3, $4, $5, $6, $7)', [randomUUID(), name, detail, price, sort, section, choices]);
  }
  const unit = (kind: UnitKind, name: string, label: string, half: number | null, full: number) =>
    db.query('insert into units (id, kind, name, label, sleeps, price_half, price_full) values ($1, $2, $3, $4, 2, $5, $6)', [randomUUID(), kind, name, label, half, full]);
  const code = (letter: string, n: number) => `${letter}${String(n).padStart(2, '0')}`;
  for (let i = 1; i <= 20; i++) await unit('tent', code('T', i), '', 5000, 10000);
  for (const zone of ['A', 'B', 'C']) await unit('hall', `H-${zone}`, `Main hall, zone ${zone}`, null, 0);
  await unit('hall', 'BIG', 'Big tent', null, 0);
  await unit('desk', 'DESK', 'Information desk', null, 0);
  return true;
}
