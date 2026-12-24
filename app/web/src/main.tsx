import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import './style.css';
import { Care, Food, Home, Pass, Recover, SignedOut, SiteMap } from './guest.tsx';
import { Stay } from './stay.tsx';
import { t } from './i18n.ts';
import { OrderPage } from './pay.tsx';
import { Register } from './register.tsx';
import { isNew, setHere, start, stopHelping, useStore } from './store.ts';
import { Button, go, Offline, Skeleton } from './ui.tsx';
import { Welcome } from './welcome.tsx';

const HelpPage = lazy(() => import('./help.tsx').then((m) => ({ default: m.HelpPage })));
const Team = lazy(() => import('./team.tsx').catch(() => {
  if (!sessionStorage.getItem('reloaded')) {
    sessionStorage.setItem('reloaded', '1');
    location.reload();
  }
  return { default: () => <p class="body">{t('Connect to the internet once to open the team screens.')}</p> };
}));

function Guest({ page, arg }: { page: string; arg: string }) {
  const { own, profile, signedOut } = useStore();
  return (
    <div class="page">
      <Offline />
      {own && (
        <div class="row between card yellow" style="border-radius:0">
          <b>{t('Helping {name}', { name: profile.name || t('someone else') })}</b>
          <Button kind="light" class="small" onClick={() => { stopHelping(); go('#/team/guests'); }}>{t('Done')}</Button>
        </div>
      )}
      {signedOut && !own && !['recover', 'help', 'map'].includes(page) ? <SignedOut /> : page === 'food' ? <Food /> : page === 'tent' || page === 'igitaka' || page === 'room' ? <Stay key={page === 'room' ? 'room' : 'tent'} first={page} />
        : page === 'welcome' ? <Welcome /> : page === 'register' ? <Register /> : page === 'map' ? <SiteMap />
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
  return <>{import.meta.env.VITE_TEST_SITE && <p class="test-site"><b>{t('Test site')}</b> {t('Nothing here is real. Don’t send money.')}</p>}<Screens /></>;
}

function arrive() {
  if (/^(#\/?)?$/.test(location.hash) && isNew()) history.replaceState(null, '', '#/welcome');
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

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
