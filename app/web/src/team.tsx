import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hotelOnly } from '../../shared/money.ts';
import { lineLabel, partsOf, SECTIONS, type SectionInfo } from '../../shared/menu.ts';
import { orderRef, shiftLabel, shiftNow, shiftStart } from '../../shared/time.ts';
import type { Line, Section, StaffOrder, StaffState } from '../../shared/types.ts';
import { Book } from './book.tsx';
import { CarePage } from './care.tsx';
import { booking, change, hush, toast } from './desk.ts';
import { titleOf } from './guest.tsx';
import { Guests } from './guests.tsx';
import { addWords, lang, t } from './i18n.ts';
import { teamDrawings } from './icons-team.ts';
import { addDrawings, Icon } from './icons.tsx';
import { Filters, SearchBox, Tag } from './list.tsx';
import { rwTeam } from './rw-team.ts';
import { pagesFor, PageHead, Shell, ShellSkeleton } from './shell.tsx';
import { now, refreshStaff, send, setStaffToken, useClock, useStore } from './store.ts';
import { Home, Manage, removeMessage, stillUp, Told } from './today.tsx';
import { Button, Empty, Field, LangSwitch, Phone, Sheet, shrink, Skeleton } from './ui.tsx';

addDrawings(teamDrawings);
addWords(rwTeam);

const loadAdmin = () => import('./admin.tsx');
const Admin = lazy(loadAdmin);
const Guide = lazy(() => import('./help.tsx').then((m) => ({ default: m.Guide })));
const ADMIN = new Set(['orders', 'rooms', 'menu', 'locations', 'people', 'reports', 'event', 'signs', 'clear']);

// The first visit loads these files before the service worker is in charge, so ask for them again once it is.
async function keepForOffline() {
  const worker = navigator.serviceWorker;
  if (!worker) return;
  await worker.ready;
  if (!worker.controller) await new Promise((ok) => worker.addEventListener('controllerchange', ok, { once: true }));
  const files = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/assets/'));
  await Promise.all(files.map((file) => fetch(file)));
}

export default function Team({ section, item, invite }: { section: string; item: string; invite: string }) {
  const { staff, staffToken, staffError, offline } = useStore();
  const office = staff?.me.roles.some((role) => role === 'admin' || role === 'money' || role === 'hotel');
  const signedIn = !!staff;
  useEffect(() => { if (signedIn) void (office ? loadAdmin() : Promise.resolve()).then(keepForOffline).catch(() => undefined); }, [signedIn, office]);

  if (section === 'join') return <Join invite={invite} />;
  if (!staffToken || staffError) return <main class="full blue"><span class="empty-icon"><Icon name="people" size={34} /></span><h1>{t('Team only')}</h1>{staffError && <p>{t(staffError)}</p>}<SignIn /><p>{t('Forgot your password? Ask an admin for a new one.')}</p><a class="btn text" href="#/">{t('Back to home')}</a></main>;
  if (!staff) return <ShellSkeleton>{offline ? <Empty icon="offline" title={t('No internet')} text={t('Connect to the internet once to open the team screens.')} /> : <Skeleton tiles={4} />}</ShellSkeleton>;

  const pages = pagesFor(staff);
  // Payments live inside Orders, so their old links land there.
  const asked = section === 'payments' ? 'orders' : section;
  const first = staff.me.roles.includes('admin') ? 'board' : staff.me.roles.includes('usher') ? pages.some((page) => page.key === 'deliver') ? 'deliver' : 'guests' : staff.me.roles.some((role) => role === 'care' || role === 'deacon') ? 'care' : hotelOnly(staff.me.roles) ? 'orders' : 'guests';
  const current = pages.find((page) => page.key === asked)?.key ?? first;
  const note = toast();
  const wanted = booking();
  return (
    <Shell staff={staff} current={current}>
      {stillUp(staff).map((m) => <Told key={m.id} message={m} {...(staff.me.roles.includes('admin') ? { onRemove: () => removeMessage(m) } : {})} />)}
      {ADMIN.has(current) ? <Suspense fallback={<Skeleton tiles={3} />}><Admin section={current} item={item} staff={staff} /></Suspense>
        : current === 'board' ? <Home staff={staff} /> : current === 'manage' ? <Manage /> : current === 'deliver' ? <GiveFood staff={staff} /> : current === 'care' ? <CarePage staff={staff} />
        : current === 'help' ? <><PageHead title={t('Help')} about={t('Answers for every part of the app. Tap a question to open it.')} /><Suspense fallback={<Skeleton />}><Guide roles={staff.me.roles} /></Suspense></> : <Guests staff={staff} open={item} />}
      {wanted && <Book staff={staff} want={wanted} />}
      {note && <div class="toast noprint" role={note.bad ? 'alert' : 'status'}><Icon name={note.bad ? 'alert' : 'done'} /><span>{note.text}</span>
        <Button kind="light" onClick={() => { hush(); note.undo?.(); }}>{t(note.undo ? 'Undo' : 'OK')}</Button></div>}
    </Shell>
  );
}

function SignIn() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    const reply = await send('POST', '/staff/sign-in', null, { phone, password });
    setBusy(false);
    if (!reply.ok) return setError(t(reply.message));
    setStaffToken((reply.data as { token: string }).token);
    await refreshStaff();
  };
  return (
    <form class="form wide" onSubmit={submit} noValidate>
      <Field label={t('Phone number or username')} name="username" autoComplete="username" autoCapitalize="none" spellcheck={false} value={phone} onValue={setPhone} />
      <Field label={t('Password')} name="password" type="password" autoComplete="current-password" value={password} onValue={setPassword} />
      {error && <p class="error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy || !phone.trim() || !password}>{t(busy ? 'One moment…' : 'Sign in')}</Button>
    </form>
  );
}

function Join({ invite }: { invite: string }) {
  const { staff, staffToken, staffError } = useStore();
  const me = staffToken && !staffError ? staff?.me : undefined;
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: Event) => {
    e.preventDefault();
    const reply = await send('POST', '/staff/join', null, { invite, pin });
    if (!reply.ok) return setError(t(reply.code === 'invalid' ? 'The PIN has 6 numbers.' : reply.message));
    setStaffToken((reply.data as { token: string }).token);
    await refreshStaff();
    location.replace('#/team');
  };
  const form = (
    <form class="form wide" onSubmit={submit} noValidate>
      <Field label="PIN" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pin} onValue={setPin} />
      {error && <p class="error" role="alert">{error}</p>}
      <Button kind={me ? 'light' : 'main'} type="submit">{t('Start')}</Button>
    </form>
  );
  return (
    <main class="full blue">
      <LangSwitch /><h1>{t('Welcome to the team')}</h1>
      {me ? <><div class="card stack wide"><p><b>{t('You’re already signed in as {name}.', { name: me.name })}</b></p><a class="btn main" href="#/team">{t('Open the team screens')}</a></div>
        <details class="wide"><summary>{t('This link is for someone else')}</summary>{form}</details></>
        : <><p>{t('Enter the PIN that came with your link. You only do this once on this phone.')}</p>{form}<a class="btn text" href="#/team">{t('Sign in with a password')}</a></>}
    </main>
  );
}

export const Where = ({ code, direction }: { code: string; direction: string }) => <a class="where" href="#/map"><b>{code}</b>{direction && <small>{direction}</small>}</a>;

type Part = { order: StaffOrder; section: SectionInfo; lines: Line[]; given: boolean };

function GiveFood({ staff }: { staff: StaffState }) {
  useClock(20_000);
  const [show, setShow] = useState<Section | 'given'>('snacks');
  const [find, setFind] = useState('');
  const parts: Part[] = staff.orders.filter((o) => o.kind === 'food' && o.status === 'paid').sort((a, b) => (a.paidAt ?? '').localeCompare(b.paidAt ?? ''))
    .flatMap((order) => partsOf(order.lines).map((p) => ({ ...p, order, given: p.lines.every((l) => l.given) })));
  const within = (key: Section | 'given') => parts.filter((p) => (key === 'given' ? p.given : !p.given && p.section.key === key));
  const needle = find.trim().toLowerCase();
  // A search looks everywhere, so an order that was already collected is seen as collected.
  const found = needle ? parts.filter(({ order: o }) => `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.phone.replace(/^\+250/, '0')} ${o.code}`.toLowerCase().includes(needle)) : within(show);
  const list = needle || show !== 'given' ? found : [...found].reverse();
  const shift = shiftNow(staff.event, now());
  const next = staff.me.shifts.find((n) => shiftStart(staff.event, n + 1) > now());
  const give = ({ order, section }: Part, given: boolean) => void change('POST', `/orders/${order.id}/give`, { section: section.key, given }, {
    label: `${orderRef(order.number)}: ${t(given ? 'Given out' : 'Undone')}`, done: `${orderRef(order.number)}: ${t(given ? 'Given out' : 'Undone')}`, also: section.key, ...(given ? { undo: () => give({ order, section, lines: [], given }, false) } : {}),
  });
  return (
    <>
      <PageHead title={t('Give out food')} about={staff.me.onDuty ? shift ? `${t('Shift')} ${shift}, ${shiftLabel(staff.event, shift, lang())}` : next ? `${t('Your next shift')}: ${shiftLabel(staff.event, next, lang())}` : t('The event hasn’t started yet.') : t('You’re off duty. Orders show during your shift.')} />
      <SearchBox label={t('Order number or name')} value={find} onValue={setFind} />
      {!needle && <Filters label={t('Give out food')} value={show} onPick={setShow} options={[...SECTIONS.map((s) => ({ value: s.key, label: t(s.title), count: within(s.key).length })), { value: 'given' as const, label: t('Given out'), count: within('given').length }]} />}
      {list.length ? <div class="grid">{list.slice(0, 60).map((p) => (
        <article key={p.order.id + p.section.key} class={`card stack ${p.given ? 'out' : ''}`}>
          <div class="row between"><span class="code">{orderRef(p.order.number)}</span><Tag tone={p.given ? 'off' : 'good'}>{t(p.given ? 'Given out' : 'Paid')}</Tag></div>
          <p><b>{p.lines.map((l) => lineLabel(l, t)).join(', ')}</b><br /><small>{t(p.section.collect)}</small></p>
          <p>{p.order.guest}{p.given && p.order.usher && <><br /><small>{p.order.usher}</small></>}</p>
          {p.given ? <Button kind="text" onClick={() => give(p, false)}>{t('Undo')}</Button> : <Button onClick={() => give(p, true)}>{t('Give it out')}</Button>}
        </article>))}</div>
        : <Empty icon="food" title={t(needle ? 'No paid order found' : show === 'given' ? 'Nothing given out yet' : 'Nobody is waiting here')} text={needle ? t('Don’t give food out until the order shows as paid.') : ''} />}
    </>
  );
}
