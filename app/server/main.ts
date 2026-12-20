import { buildApp } from './app.ts';
import { config, walletKeys } from './config.ts';
import { openPool } from './db.ts';
import { migrate } from './migrate.ts';

const pool = openPool(config.DATABASE_URL);
const app = await buildApp(pool, { logger: true, publicUrl: config.PUBLIC_URL, wallets: walletKeys });

const applied = await migrate(pool);
if (applied.length) app.log.info({ applied }, 'database updated');

const stop = async () => {
  await app.close();
  await pool.end();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

await app.listen({ port: config.PORT, host: config.HOST });
