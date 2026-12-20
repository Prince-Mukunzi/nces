import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { clockLabel, orderRef, shiftLabel, shiftNow } from '../../shared/time.ts';
import type { DeskEntry, Stage, StaffCare, StaffOrder, StaffState } from '../../shared/types.ts';
import { change, hush, say, toast } from './desk.ts';
import { titleOf } from './guest.tsx';
import { Guests } from './guests.tsx';
import { addWords, lang, t } from './i18n.ts';
import { teamDrawings } from './icons-team.ts';
import { addDrawings, Icon } from './icons.tsx';
import { DataView, Filters, SearchBox } from './list.tsx';
import { Payments } from './money.tsx';
import { rwTeam } from './rw-team.ts';
import { PageHead, Shell, ShellSkeleton, tabsFor } from './shell.tsx';
import { now, refreshStaff, send, setStaffToken, useClock, useStore, uuid } from './store.ts';
import { Today } from './today.tsx';
import { Button, Chips, Empty, Field, LangSwitch, Phone, Sheet, shrink, Skeleton, Switch, when } from './ui.tsx';

addDrawings(teamDrawings);
addWords(rwTeam);

const loadAdmin = () => import('./admin.tsx');
const Admin = lazy(loadAdmin);
const ADMIN = new Set(['story', 'orders', 'menu', 'locations', 'people', 'reports', 'event', 'signs']);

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
  const office = staff?.me.roles.some((role) => role === 'admin' || role === 'money');
  const signedIn = !!staff;
  useRing(staff);
  useEffect(() => { if (signedIn) void (office ? loadAdmin() : Promise.resolve()).then(keepForOffline).catch(() => undefined); }, [signedIn, office]);

  if (section === 'join') return <Join invite={invite} />;
  if (!staffToken || staffError) return <main class="full blue"><span class="empty-icon"><Icon name="people" size={34} /></span><h1>{t('Team only')}</h1><p>{staffError ? t(staffError) : t('Open the link an admin sent you.')}</p><a class="btn light" href="#/">{t('Back to home')}</a></main>;
  if (!staff) return <ShellSkeleton>{offline ? <Empty icon="offline" title={t('No internet')} text={t('Connect to the internet once to open the team screens.')} /> : <Skeleton tiles={4} />}</ShellSkeleton>;

  const tabs = tabsFor(staff);
  const current = tabs.find((tab) => tab.key === section)?.key ?? tabs[0]?.key ?? '';
  const note = toast();
  return (
    <Shell staff={staff} current={current}>
      {ADMIN.has(current) ? <Suspense fallback={<Skeleton tiles={3} />}><Admin section={current} item={item} staff={staff} /></Suspense>
        : current === 'board' ? <Today staff={staff} /> : current === 'deliver' ? <Deliver staff={staff} /> : current === 'payments' ? <Payments staff={staff} open={item} /> : current === 'care' ? <CareQueue staff={staff} />
        : current === 'log' ? <Log staff={staff} /> : <Guests staff={staff} open={item} />}
      {note && <div class="toast noprint" role={note.bad ? 'alert' : 'status'}><Icon name={note.bad ? 'alert' : 'done'} /><span>{note.text}</span>
        <Button kind="light" onClick={() => { hush(); note.undo?.(); }}>{t(note.undo ? 'Undo' : 'OK')}</Button></div>}
    </Shell>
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
  return (
    <main class="full blue">
      <LangSwitch /><h1>{t('Welcome to the team')}</h1><p>{t('Enter the PIN that came with your link. You only do this once on this phone.')}</p>
      {me && <div class="card stack wide"><p><b>{t('You’re already signed in as {name}.', { name: me.name })}</b></p><a class="btn main" href="#/team">{t('Open the team screens')}</a></div>}
      <form class="form wide" onSubmit={submit} noValidate>
        <Field label="PIN" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pin} onValue={setPin} />
        {error && <p class="error" role="alert">{error}</p>}
        <Button kind={me ? 'light' : 'main'} type="submit">{t('Start')}</Button>
      </form>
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
      <PageHead title={t('Deliver')} about={staff.me.onDuty ? shift ? `${t('Shift')} ${shift}, ${shiftLabel(staff.event, shift, lang())}` : t('The event hasn’t started yet.') : t('You’re off duty. New orders show during your shift.')}>
        {!sound && <Button kind="light" class="small" onClick={() => { setSound(true); ring(); }}><Icon name="sound" />{t('Turn on sound')}</Button>}</PageHead>
      <Filters label={t('Deliver')} value={show} onPick={setShow} options={[{ value: 'todo', label: t('To do'), count: food.length }, { value: 'done', label: t('Delivered'), count: done.length }]} />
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

function CareQueue({ staff }: { staff: StaffState }) {
  const [taking, setTaking] = useState<StaffCare | null>(null);
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const topic = (c: StaffCare) => t({ prayer: 'Prayer', counselling: 'Counselling', family: 'Family', other: 'Something else', private: 'I’d rather not say' }[c.topic]);
  const open = (c: StaffCare) => {
    const soon = c.wanted ? new Date(c.wanted).getTime() : now() + 10 * 60_000;
    setTime(new Date(soon + 2 * 3_600_000).toISOString().slice(0, 16));
    setPlace(c.meetPlace || c.place);
    setTaking(c);
  };
  const accept = async (e: Event) => {
    e.preventDefault();
    if (!taking || !time) return;
    if (await change('POST', `/care/${taking.id}`, { status: 'assigned', meetAt: new Date(`${time}:00+02:00`).toISOString(), meetPlace: place }, { label: `${t('Pastoral care')}: ${taking.guest}`, done: t('They can see you’re coming.') })) setTaking(null);
  };
  const set = (c: StaffCare, status: StaffCare['status']) => void change('POST', `/care/${c.id}`, { status }, { label: `${t('Pastoral care')}: ${c.guest}` });
  const mine = staff.care.filter((c) => c.status !== 'new');
  const waiting = staff.care.filter((c) => c.status === 'new');
  const card = (c: StaffCare) => (
    <article class={`card stack ${c.status === 'new' ? '' : 'out'}`} key={c.id}>
      <div class="row between"><Where code={c.place} direction={c.direction} /><b>{c.status === 'new' ? c.wanted ? when(c.wanted) : t('Now') : c.meetAt ? clockLabel(new Date(c.meetAt).getTime()) : ''}</b></div>
      <p><b>{c.guest}</b>, {topic(c)}</p><Phone number={c.phone} />
      {c.note && <p>{c.note}</p>}
      {c.status === 'new' && <Button onClick={() => open(c)}>{t('I’ll go')}</Button>}
      {c.status === 'assigned' && <div class="two"><Button onClick={() => set(c, 'met')}>{t('We’ve met')}</Button><Button kind="light" onClick={() => open(c)}>{t('Change time')}</Button></div>}
      {c.status === 'assigned' && <Button kind="text" onClick={() => set(c, 'new')}>{t('I can’t go')}</Button>}
      {c.status === 'met' && <Button kind="light" onClick={() => set(c, 'closed')}>{t('Close')}</Button>}
    </article>
  );
  return (
    <>
      <PageHead title={t('Pastoral care')} about={t('Only pastors can open this page.')} />
      {mine.length > 0 && <section class="stack"><h2>{t('Yours')}</h2><div class="grid">{mine.map(card)}</div></section>}
      <section class="stack">{waiting.length > 0 && <h2>{t('Waiting')}</h2>}{waiting.length ? <div class="grid">{waiting.map(card)}</div> : <Empty icon="care" title={t('Nobody is waiting.')} text={t('New requests appear here by themselves.')} />}</section>
      {taking && <Sheet title={t('Meet {name}', { name: taking.guest })} onClose={() => setTaking(null)}>
        <form class="form" onSubmit={accept}><Field label={t('Time')} type="datetime-local" value={time} onValue={setTime} /><Field label={t('Where')} value={place} onValue={setPlace} /><Button type="submit">{t('Tell them I’m coming')}</Button></form></Sheet>}
    </>
  );
}

const EMPTY = { kind: 'lost' as DeskEntry['kind'], item: '', detail: '', foundAt: '', owner: '', returned: false };
function Log({ staff }: { staff: StaffState }) {
  const [form, setForm] = useState<{ id: string; entry: typeof EMPTY } | null>(null);
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | DeskEntry['kind']>('all');
  const set = (part: Partial<typeof EMPTY>) => form && setForm({ ...form, entry: { ...form.entry, ...part } });
  const put = (id: string, entry: typeof EMPTY, done?: string) => change('PUT', `/log/${id}`, entry, { label: `${t('Desk log')}: ${entry.item}`, ...(done ? { done } : {}) });
  const save = async (e: Event) => {
    e.preventDefault();
    if (!form?.entry.item.trim()) return say(t('Write what it is.'), { bad: true });
    if (await put(form.id, form.entry, t('Saved'))) setForm(null);
  };
  const part = ({ id: _id, createdAt: _at, ...entry }: DeskEntry) => entry;
  const list = staff.log.filter((l) => (show === 'all' || l.kind === show) && `${l.item} ${l.detail} ${l.foundAt} ${l.owner}`.toLowerCase().includes(find.trim().toLowerCase()));
  const add = () => setForm({ id: uuid(), entry: EMPTY });
  return (
    <>
      <PageHead title={t('Desk log')} about={t('Lost things and questions people asked')}><Button onClick={add}><Icon name="add" />{t('Add')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find an item, place or owner')} value={find} onValue={setFind} />
        <Filters label={t('Desk log')} value={show} onPick={setShow} options={[{ value: 'all', label: t('All') }, { value: 'lost', label: t('Lost and found') }, { value: 'enquiry', label: t('Enquiry') }]} /></div>
      <DataView name="log" rows={list} id={(l) => l.id} narrowed={!!find.trim() || show !== 'all'} onOpen={(l) => setForm({ id: l.id, entry: part(l) })}
        empty={{ icon: 'log', title: t('Nothing written down yet'), text: t('Write down what people lose, find or ask.'), children: <Button onClick={add}><Icon name="add" />{t('Add')}</Button> }} columns={[
          { label: t('Item'), spot: 'main', cell: (l) => <b>{l.item}</b>, sort: (l) => l.item }, { label: t('Description'), spot: 'sub', cell: (l) => l.detail },
          { label: t('Type'), cell: (l) => t(l.kind === 'lost' ? 'Lost and found' : 'Enquiry'), sort: (l) => l.kind }, { label: t('Where found'), cell: (l) => l.foundAt, sort: (l) => l.foundAt },
          { label: t('When'), spot: 'sub', cell: (l) => when(l.createdAt), sort: (l) => l.createdAt },
          { label: t('Returned'), spot: 'side', cell: (l) => l.kind === 'lost' && <Switch on={l.returned} label={`${t('Returned')}: ${l.item}`} text={t(l.returned ? 'Returned' : 'Not returned')} onFlip={(returned) => void put(l.id, { ...part(l), returned })} />, sort: (l) => Number(l.returned) },
        ]} />
      {form && <Sheet title={t('Desk log')} onClose={() => setForm(null)}><form class="form" onSubmit={save}>
        <Chips label={t('Desk log')} value={form.entry.kind} options={[{ value: 'lost', label: t('Lost and found') }, { value: 'enquiry', label: t('Enquiry') }]} onPick={(kind) => set({ kind: kind as DeskEntry['kind'] })} />
        <Field label={t(form.entry.kind === 'lost' ? 'Item' : 'Question')} value={form.entry.item} onValue={(item) => set({ item })} />
        <Field label={t('Description')} value={form.entry.detail} onValue={(detail) => set({ detail })} />
        {form.entry.kind === 'lost' && <><Field label={t('Where found')} value={form.entry.foundAt} onValue={(foundAt) => set({ foundAt })} /><Field label={t('Owner')} value={form.entry.owner} onValue={(owner) => set({ owner })} /></>}
        <Button type="submit">{t('Save')}</Button></form></Sheet>}
    </>
  );
}

