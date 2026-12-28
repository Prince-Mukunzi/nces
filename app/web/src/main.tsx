import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import './style.css';
import { Care, Food, Home, Pass, Recover, SignedOut, SiteMap } from './guest.tsx';
import { Stay } from './stay.tsx';
import { t } from './i18n.ts';
import { OrderPage } from './pay.tsx';
import { setHere, start, store, useStore } from './store.ts';
import { Offline, Skeleton } from './ui.tsx';

const HelpPage = lazy(() => import('./help.tsx').then((m) => ({ default: m.HelpPage })));
const Team = lazy(() => import('./team.tsx').catch(() => {
  if (!sessionStorage.getItem('reloaded')) {
    sessionStorage.setItem('reloaded', '1');
    location.reload();
  }
  return { default: () => <p class="body">{t('Connect to the internet once to open the team screens.')}</p> };
}));

function Guest({ page, arg }: { page: string; arg: string }) {
  const { signedOut } = useStore();
  return (
    <div class="page">
      <Offline />
      {signedOut && !['recover', 'help', 'map'].includes(page) ? <SignedOut /> : page === 'food' ? <Food /> : page === 'tent' || page === 'room' ? <Stay key={page} kind={page} />
        : page === 'map' ? <SiteMap />
        : page === 'care' ? <Care /> : page === 'pass' ? <Pass /> : page === 'recover' ? <Recover /> : page === 'help' ? <Suspense fallback={<Skeleton />}><HelpPage /></Suspense> : page === 'order' ? <OrderPage key={arg} id={arg} /> : <Home />}
    </div>
  );
}

function Screens() {
  const [, page = '', arg = '', item = ''] = location.hash.split('/');
  if (page === 'team' || page === 'join') return <Suspense fallback={<div class="page body"><Skeleton /></div>}><Team section={page === 'join' ? 'join' : arg} item={item} invite={page === 'join' ? arg : ''} /></Suspense>;
  return <Guest page={page} arg={arg} />;
}

function App() {
  useStore();
  return <>{import.meta.env.VITE_TEST_SITE && <p class="test-site"><b>{t('Test site')}</b> {store.guest?.event.payInApp ? t('Only for trying things out. The payment is real money.') : t('Nothing here is real. Don’t send money.')}</p>}<Screens /></>;
}

function arrive() {
  if (/^\/admin\/?$/.test(location.pathname)) history.replaceState(null, '', '/#/team');
  const code = /^#\/at\/([^/]+)/.exec(location.hash)?.[1];
  if (!code) return;
  setHere(decodeURIComponent(code).toUpperCase());
  history.replaceState(null, '', '#/food');
}

arrive();
addEventListener('hashchange', arrive);
const root = document.getElementById('app');
if (root) render(<App />, root);
start();
sessionStorage.removeItem('retried');

// A saved copy opens first, so swap in a new version once it is ready. Only on the home page, so nobody loses a form.
function keepFresh(worker: ServiceWorkerContainer) {
  let updating = !!worker.controller;
  let ready = false;
  const swap = () => { if (ready && !location.hash.split('/')[1]) location.reload(); };
  worker.addEventListener('controllerchange', () => { ready = updating; updating = true; swap(); });
  addEventListener('hashchange', swap);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void worker.getRegistration().then((found) => found?.update()).catch(() => undefined);
  });
  void worker.register('/sw.js').catch(() => undefined);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) keepFresh(navigator.serviceWorker);
