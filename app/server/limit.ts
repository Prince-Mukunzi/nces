import { Fail, hash } from './auth.ts';
import { one, type Db } from './db.ts';

// Counted in the database because the app runs as several copies that share no memory.
export async function limit(db: Db, what: string, who: string, max: number, minutes: number) {
  const tried = await one<{ count: number }>(db, `insert into attempts (key, count, until) values ($1, 1, now() + make_interval(mins => $2))
    on conflict (key) do update set count = case when attempts.until < now() then 1 else attempts.count + 1 end,
      until = case when attempts.until < now() then excluded.until else attempts.until end
    returning count`, [hash(`${what}:${who}`), minutes]);
  if (tried?.count === 1) {
    await db.query('delete from attempts where key in (select key from attempts where until < now() limit 20 for update skip locked)');
  }
  if ((tried?.count ?? 0) > max) throw new Fail(429, 'slow_down', 'Too many tries. Wait a few minutes and try again.');
}

export const forgive = (db: Db, what: string, who: string) => db.query('delete from attempts where key = $1', [hash(`${what}:${who}`)]);
