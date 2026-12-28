import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hotelOnly } from '../../shared/money.ts';
import { orderRef, shiftLabel, shiftNow, shiftStart } from '../../shared/time.ts';
import type { Stage, StaffOrder, StaffState } from '../../shared/types.ts';
import { Book } from './book.tsx';
import { CarePage } from './care.tsx';
import { booking, change, hush, toast } from './desk.ts';
import { titleOf } from './guest.tsx';
import { Guests } from './guests.tsx';
import { addWords, lang, t } from './i18n.ts';
import { teamDrawings } from './icons-team.ts';
import { addDrawings, Icon } from './icons.tsx';
import { DataView, Filters } from './list.tsx';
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
  useRing(staff);
  useEffect(() => { if (signedIn) void (office ? loadAdmin() : Promise.resolve()).then(keepForOffline).catch(() => undefined); }, [signedIn, office]);

  if (section === 'join') return <Join invite={invite} />;
  if (!staffToken || staffError) return <main class="full blue"><span class="empty-icon"><Icon name="people" size={34} /></span><h1>{t('Team only')}</h1>{staffError && <p>{t(staffError)}</p>}<SignIn /><p>{t('Forgot your password? Ask an admin for a new one.')}</p><a class="btn text" href="#/">{t('Back to home')}</a></main>;
  if (!staff) return <ShellSkeleton>{offline ? <Empty icon="offline" title={t('No internet')} text={t('Connect to the internet once to open the team screens.')} /> : <Skeleton tiles={4} />}</ShellSkeleton>;

  const pages = pagesFor(staff);
  // Payments live inside Orders, so their old links land there.
  const asked = section === 'payments' ? 'orders' : section;
  const first = staff.me.roles.includes('admin') ? 'board' : staff.me.roles.includes('usher') ? 'deliver' : staff.me.roles.includes('care') ? 'care' : hotelOnly(staff.me.roles) ? 'orders' : 'guests';
  const current = pages.find((page) => page.key === asked)?.key ?? first;
  const note = toast();
  const wanted = booking();
  return (
    <Shell staff={staff} current={current}>
      {stillUp(staff).map((m) => <Told key={m.id} message={m} {...(staff.me.roles.includes('admin') ? { onRemove: () => removeMessage(m) } : {})} />)}
      {ADMIN.has(current) ? <Suspense fallback={<Skeleton tiles={3} />}><Admin section={current} item={item} staff={staff} /></Suspense>
        : current === 'board' ? <Home staff={staff} /> : current === 'manage' ? <Manage /> : current === 'deliver' ? <Deliver staff={staff} /> : current === 'care' ? <CarePage staff={staff} />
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
      <Field label={t('Phone')} name="username" type="tel" inputMode="tel" autoComplete="username" placeholder="078 123 4567" value={phone} onValue={setPhone} />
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

let audio: AudioContext | null = null;
function ring() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const start = audio.currentTime;
    for (const [i, pitch] of [660, 880].entries()) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.25, start + i * 0.18);
      volume.gain.exponentialRampToValueAtTime(0.001, start + i * 0.18 + 0.3);
      tone.connect(volume).connect(audio.destination);
      tone.start(start + i * 0.18);
      tone.stop(start + i * 0.18 + 0.32);
    }
    navigator.vibrate?.([120, 80, 120]);
  } catch { /* some phones have no sound until the first tap */ }
}

function useRing(staff: StaffState | null) {
  const listens = staff?.me.roles.includes('usher') ?? false;
  const fresh = listens ? staff?.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage === 'new').map((o) => o.id) ?? [] : [];
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!staff) return;
    if (known.current && fresh.some((id) => !known.current?.has(id))) ring();
    known.current = new Set(fresh);
  }, [!staff, fresh.join()]);
}

const minutesSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((now() - new Date(iso).getTime()) / 60_000)) : 0);
export const Where = ({ code, direction }: { code: string; direction: string }) => <a class="where" href="#/map"><b>{code}</b>{direction && <small>{direction}</small>}</a>;

function Deliver({ staff }: { staff: StaffState }) {
  useClock(20_000);
  const [closing, setClosing] = useState<StaffOrder | null>(null);
  const [sound, setSound] = useState(false);
  const [show, setShow] = useState<'todo' | 'done'>('todo');
  const move = (o: StaffOrder, stage: Stage, more: { photo?: string } = {}) => void change('POST', `/orders/${o.id}/stage`, { stage, ...more }, { label: `${orderRef(o.number)}: ${t({ new: 'Put back', accepted: 'Taken', onway: 'On its way', delivered: 'Delivered', in: '', out: '' }[stage])}`, ...(stage === 'delivered' ? { done: t('Delivered. Thank you!') } : {}) });
  const food = staff.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage !== 'delivered').sort((a, b) => (a.paidAt ?? '').localeCompare(b.paidAt ?? ''));
  const mine = food.filter((o) => o.stage !== 'new' && o.usherId === staff.me.id);
  const others = food.filter((o) => o.stage !== 'new' && o.usherId !== staff.me.id);
  const done = staff.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage === 'delivered');
  const fresh = food.filter((o) => o.stage === 'new');
  const shift = shiftNow(staff.event, now());
  const next = staff.me.shifts.find((n) => shiftStart(staff.event, n + 1) > now());

  const card = (o: StaffOrder) => {
    const stage = o.stage;
    const wait = minutesSince(o.paidAt);
    return (
      <article key={o.id} class={`card stack ${wait >= 15 ? 'late' : stage === 'new' ? '' : 'out'}`}>
        <div class="row between"><Where code={o.place} direction={o.direction} /><span>{wait >= 15 && <b>{t('Late')}, </b>}{wait} min</span></div>
        <p><b>{o.lines.map((l) => `${l.qty} ${t(l.name)}`).join(', ')}</b></p>
        <p>{orderRef(o.number)}, {o.guest}{o.usher && o.usherId !== staff.me.id && <><br /><small>{o.usher}</small></>}</p><Phone number={o.phone} />
        {stage === 'new' && <Button onClick={() => move(o, 'accepted')}>{t('I’ll take it')}</Button>}
        {stage === 'accepted' && <Button onClick={() => move(o, 'onway')}>{t('I have the food, going now')}</Button>}
        {stage === 'onway' && <Button onClick={() => setClosing(o)}>{t('Delivered')}</Button>}
        {stage === 'accepted' && <Button kind="text" onClick={() => move(o, 'new')}>{t('I can’t take it')}</Button>}
      </article>
    );
  };
  const deliver = (photo?: string) => {
    if (closing) move(closing, 'delivered', photo ? { photo } : {});
    setClosing(null);
  };
  return (
    <>
      <PageHead title={t('Deliver food')} about={staff.me.onDuty ? shift ? `${t('Shift')} ${shift}, ${shiftLabel(staff.event, shift, lang())}` : next ? `${t('Your next shift')}: ${shiftLabel(staff.event, next, lang())}` : t('The event hasn’t started yet.') : t('You’re off duty. New orders show during your shift.')}>
        {!sound && <Button kind="light" class="small" onClick={() => { setSound(true); ring(); }}><Icon name="sound" />{t('Turn on sound')}</Button>}</PageHead>
      <Filters label={t('Deliver food')} value={show} onPick={setShow} options={[{ value: 'todo', label: t('To do'), count: food.length }, { value: 'done', label: t('Delivered'), count: done.length }]} />
      {show === 'done' ? <DataView name="delivered" rows={done} id={(o) => o.id} empty={{ icon: 'deliver', title: t('Nothing delivered yet') }} columns={[
          { label: t('Place'), spot: 'main', cell: (o) => <b>{o.place}</b>, sort: (o) => o.place }, { label: t('Order'), spot: 'sub', cell: (o) => `${orderRef(o.number)}, ${titleOf(o)}`, sort: (o) => o.number },
          { label: t('Guest'), spot: 'sub', cell: (o) => o.guest, sort: (o) => o.guest }, { label: t('Volunteer'), spot: 'side', cell: (o) => o.usher, sort: (o) => o.usher },
        ]} /> : <>
        {mine.length > 0 && <section class="stack"><h2>{t('Yours')}</h2><div class="grid">{mine.map(card)}</div></section>}
        {others.length > 0 && <section class="stack"><h2>{t('With other volunteers')}</h2><div class="grid">{others.map(card)}</div></section>}
        <section class="stack">{(mine.length > 0 || others.length > 0) && <h2>{t('Waiting')}</h2>}{fresh.length ? <div class="grid">{fresh.map(card)}</div> : <Empty icon="deliver" title={t('Nothing waiting. New orders ring here.')} />}</section></>}
      {closing && <Sheet title={`${t('Delivered to')} ${closing.place}?`} onClose={() => setClosing(null)}>
        <Button onClick={() => deliver()}>{t('Yes, delivered')}</Button>
        <label class="btn light file">{t('Add a photo first')}<input type="file" accept="image/*" capture="environment" onChange={async (e) => { const file = e.currentTarget.files?.[0]; const small = file && await shrink(file, 900, 220_000); if (small) deliver(small); }} /></label>
      </Sheet>}
    </>
  );
}
