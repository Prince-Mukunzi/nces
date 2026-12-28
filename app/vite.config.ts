import { createHash } from 'node:crypto';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

const SHELL = ['/', '/boot.js', '/logo.png', '/manifest.webmanifest', '/icon-192.png'];

const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) && !/assets\/(team|admin|browser|decode)/.test(f) || /latin-wght.*woff2$/.test(f) && !/latin-ext/.test(f)).map((f) => `/${f}`).sort();
    const list = [...SHELL, ...files];
    const team = Object.keys(bundle).filter((f) => /assets\/(team|admin|browser|decode).*\.js$/.test(f)).map((f) => `/${f}`);
    const version = createHash('sha256').update(JSON.stringify(Object.values(bundle).map((f) => f.type === 'chunk' ? f.code : String(f.source)))).digest('hex').slice(0, 10);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const CACHE = 'app-${version}';
const FILES = ${JSON.stringify(list)};
const TEAM = ${JSON.stringify(team)};
const fresh = (files) => files.map((f) => new Request(f, { cache: 'reload' }));
const usedByTeam = async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some((r) => /assets\\/team/.test(r.url))) return true; return false; };
self.addEventListener('install', (e) => e.waitUntil(usedByTeam().then((staff) => caches.open(CACHE).then((c) => c.addAll(fresh(staff ? FILES.concat(TEAM) : FILES)))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(caches.match(key).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok && url.pathname.startsWith('/assets/')) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  })));
});
` });
  },
});

// WhatsApp and others only load a preview picture from a full address.
const { PUBLIC_URL, VERCEL_PROJECT_PRODUCTION_URL: host } = process.env;
const site = (PUBLIC_URL || (host ? `https://${host}` : '')).replace(/\/$/, '');
const sharePreview = (): Plugin => ({ name: 'share-preview', transformIndexHtml: (html) => html.replaceAll('%SITE%', site) });

export default defineConfig({
  root: 'web',
  plugins: [preact(), serviceWorker(), sharePreview()],
  build: { outDir: '../dist', emptyOutDir: true, target: ['chrome80', 'safari14'], assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
});
