import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool } from '@vercel/functions';
import { buildApp } from './app.ts';
import { config, walletKeys } from './config.ts';
import { openPool } from './db.ts';

const pool = openPool(config.DATABASE_URL);
attachDatabasePool(pool);
const app = await buildApp(pool, { logger: true, publicUrl: config.PUBLIC_URL, wallets: walletKeys, behindCdn: true });
await app.ready();

export default function handle(request: IncomingMessage, response: ServerResponse) {
  app.server.emit('request', request, response);
}
