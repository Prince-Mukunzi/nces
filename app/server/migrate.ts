import { readdir, readFile } from 'node:fs/promises';
import type pg from 'pg';

const DIR = new URL('./migrations/', import.meta.url);

export async function migrate(pool: pg.Pool): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(480048)');
    await client.query('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
    const done = new Set((await client.query<{ name: string }>('select name from migrations')).rows.map((r) => r.name));
    for (const name of (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      await client.query(await readFile(new URL(name, DIR), 'utf8'));
      // Postgres refuses to alter a table with waiting deferred triggers, so run them before the next file.
      await client.query('set constraints all immediate; set constraints all deferred');
      await client.query('insert into migrations (name) values ($1)', [name]);
      applied.push(name);
    }
    await client.query('commit');
    return applied;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
