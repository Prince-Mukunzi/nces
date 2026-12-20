import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { openPool } from '../server/db.ts';
import { PAGE_HEADERS } from '../server/headers.ts';
import { migrate } from '../server/migrate.ts';

const OUT = '.vercel/output';
const API = `${OUT}/functions/api.func`;
const REGION = process.env.APP_REGION || 'fra1';
const json = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));

await rm(OUT, { recursive: true, force: true });
await mkdir(API, { recursive: true });

await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'server/vercel.ts', outDir: API, emptyOutDir: false, target: 'node24', minify: false, rollupOptions: { output: { format: 'es', entryFileNames: 'index.mjs', chunkFileNames: '[name]-[hash].mjs' } } },
});
await cp('server/wallet', `${API}/wallet`, { recursive: true });
await json(`${API}/.vc-config.json`, {
  runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30, regions: [REGION],
});

await cp('dist', `${OUT}/static`, { recursive: true });
const always = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000' };
await json(`${OUT}/config.json`, {
  version: 3,
  routes: [
    { src: '/(.*)', headers: always, continue: true },
    { src: '/(?!api/)(.*)', headers: { ...PAGE_HEADERS, 'cache-control': 'public, max-age=0, must-revalidate' }, continue: true },
    { src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/api(?:/.*)?', dest: '/api' },
    { handle: 'filesystem' },
    { src: '/[^.]*', dest: '/index.html' },
  ],
});

if (process.env.VERCEL_ENV === 'production') {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL in the Vercel project.');
  const pool = openPool(url);
  const applied = await migrate(pool);
  await pool.end();
  process.stdout.write(`Database: ${applied.join(', ') || 'already up to date'}\n`);
}
