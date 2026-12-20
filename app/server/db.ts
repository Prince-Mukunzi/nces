import pg from 'pg';

pg.types.setTypeParser(1082, (v) => v);

export type Db = { query: <T extends pg.QueryResultRow>(sql: string, args?: unknown[]) => Promise<pg.QueryResult<T>> };

export function openPool(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 12, connectionTimeoutMillis: 8000, idleTimeoutMillis: 20_000, query_timeout: 12_000, keepAlive: true });
  pool.on('error', (error) => process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'idle database connection lost', error: error.message })}\n`));
  return pool;
}

// Set per transaction because shared connection poolers (Neon, PgBouncer) reject or leak these as connection settings.
const BEGIN = `begin; set local statement_timeout = '8s'; set local idle_in_transaction_session_timeout = '10s'`;

export async function tx<T>(pool: pg.Pool, work: (db: Db) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query(BEGIN);
      const result = await work(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => { broken = true; });
      if (attempt < 4 && (codeOf(error) === '40P01' || codeOf(error) === '40001')) continue;
      throw error;
    } finally {
      client.release(broken);
    }
  }
}

export async function rows<T extends pg.QueryResultRow>(db: Db, sql: string, args: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, args)).rows;
}

export async function one<T extends pg.QueryResultRow>(db: Db, sql: string, args: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, args)).rows[0];
}

export function codeOf(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}
