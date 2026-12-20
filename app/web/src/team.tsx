import { lazy, Suspense } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { readAmount } from '../../shared/momo.ts';
import { clockLabel, orderRef, shiftLabel, shiftNow } from '../../shared/time.ts';
import type { DeskEntry, Role, Stage, StaffCare, StaffOrder, StaffPayment, StaffState } from '../../shared/types.ts';

import { lang, t } from './i18n.ts';
import { clearProblem, enqueue, helpSomeone, now, queued, refreshStaff, send, setStaffToken, store, useClock, useStore, uuid } from './store.ts';
import { Button, buzz, Chips, Field, go, LangSwitch, Offline, rwf, Sheet, shrink, Switch, when } from './ui.tsx';

const Admin = lazy(() => import('./admin.tsx'));

const toast = { text: '', bad: false, undo: null as (() => void) | null, timer: undefined as ReturnType<typeof setTimeout> | undefined };
let redraw = () => {};
export function say(text: string, options: { bad?: boolean; undo?: () => void } = {}) {
  clearTimeout(toast.timer);
  Object.assign(toast, { text, bad: options.bad ?? false, undo: options.undo ?? null, timer: setTimeout(() => { toast.text = ''; redraw(); }, options.bad ? 8000 : 5000) });
  redraw();
}

export async function act(method: string, path: string, body?: unknown): Promise<unknown | null> {
  const reply = await send(method, `/staff${path}`, store.staffToken, body);
  if (!reply.ok) {
    say(t(reply.message), { bad: true });
    return null;
  }
  await refreshStaff();
  return reply.data;
}

function later(key: string, path: string, body: Record<string, unknown>) {
  if (store.staffToken) enqueue({ key: `staff:${key}`, method: 'POST', path: `/staff${path}`, token: store.staffToken, body, staff: true });
  buzz();
}

type Tab = { key: string; label: string; need: Role[]; count?: (s: StaffState) => number };
const TABS: Tab[] = [
  { key: 'board', label: 'Today', need: ['admin'] },
  { key: 'deliver', label: 'Deliver', need: ['usher', 'admin'], count: (s) => s.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage === 'new').length },
  { key: 'payments', label: 'Payments', need: ['money', 'admin'], count: (s) => s.payments.length },
  { key: 'care', label: 'Pastoral care', need: ['care'], count: (s) => s.care.filter((c) => c.status === 'new').length },
  { key: 'guests', label: 'Guests', need: ['usher', 'money', 'admin'] },
  { key: 'orders', label: 'Orders', need: ['admin', 'money'], count: (s) => s.orders.filter((o) => o.status === 'stuck').length },
  { key: 'menu', label: 'Menu', need: ['admin'] },
  { key: 'locations', label: 'Locations', need: ['admin'] },
  { key: 'people', label: 'Team', need: ['admin'] },
  { key: 'log', label: 'Desk log', need: ['money', 'admin'] },
  { key: 'reports', label: 'Reports', need: ['money', 'admin'] },
  { key: 'event', label: 'Event', need: ['admin'] },
];
const ADMIN = new Set(['board', 'orders', 'menu', 'locations', 'people', 'reports', 'event', 'signs']);

export default function Team({ section, invite }: { section: string; invite: string }) {
  const { staff, staffToken, staffError, problems } = useStore();
  const [, tick] = useState(0);
  redraw = () => tick((n) => n + 1);

  useEffect(() => {
    const failed = problems.find((p) => p.key.startsWith('staff:'));
    if (!failed) return;
    clearProblem(failed.key);
    say(t(failed.message), { bad: true });
  }, [problems.length]);

  if (section === 'join') return <Join invite={invite} />;
  if (!staffToken || staffError) return <main class="full blue"><h1>{t('Team only')}</h1><p>{staffError ? t(staffError) : t('Open the link an admin sent you.')}</p><a class="btn light" href="#/">{t('Back to home')}</a></main>;
  if (!staff) return <p class="body">{t('One moment…')}</p>;

  const tabs = TABS.filter((tab) => tab.need.some((role) => staff.me.roles.includes(role)));
  const current = section === 'signs' && staff.me.roles.includes('admin') ? 'signs' : tabs.find((tab) => tab.key === section)?.key ?? tabs[0]?.key ?? '';
  return (
    <div class="team">
      <Offline />
      <nav class="nav noprint" aria-label={t('Team')}>
        {tabs.map((tab) => {
          const count = tab.count?.(staff) ?? 0;
          return <a key={tab.key} href={`#/team/${tab.key}`} aria-current={tab.key === (current === 'signs' ? 'locations' : current) ? 'page' : undefined}>{t(tab.label)}{count > 0 && <span class="badge">{count}</span>}</a>;
        })}
        <LangSwitch />
      </nav>
      <main>
        {ADMIN.has(current) ? <Suspense fallback={<p>{t('One moment…')}</p>}><Admin section={current} staff={staff} /></Suspense>
          : current === 'deliver' ? <Deliver staff={staff} /> : current === 'payments' ? <Payments staff={staff} /> : current === 'care' ? <CareQueue staff={staff} />
          : current === 'log' ? <Log staff={staff} /> : <Guests staff={staff} />}
      </main>
      {toast.text && <div class="toast noprint" role={toast.bad ? 'alert' : 'status'}><span>{toast.text}</span>
        {toast.undo ? <Button kind="light" onClick={() => { const undo = toast.undo; toast.text = ''; undo?.(); redraw(); }}>{t('Undo')}</Button> : <Button kind="light" onClick={() => { toast.text = ''; redraw(); }}>{t('OK')}</Button>}</div>}
    </div>
  );
}

function Join({ invite }: { invite: string }) {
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
      <form class="form wide" onSubmit={submit} noValidate>
        <Field label="PIN" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pin} onValue={setPin} />
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit">{t('Start')}</Button>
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

const minutesSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((now() - new Date(iso).getTime()) / 60_000)) : 0);
export const Where = ({ code, direction }: { code: string; direction: string }) => <a class="where" href="#/map"><b>{code}</b>{direction && <small>{direction}</small>}</a>;

function Deliver({ staff }: { staff: StaffState }) {
  useClock(20_000);
  const [closing, setClosing] = useState<StaffOrder | null>(null);
  const [sound, setSound] = useState(false);
  const stageOf = (o: StaffOrder) => (queued(`staff:stage:${o.id}`)?.body?.['stage'] as Stage | undefined) ?? o.stage;
  const food = staff.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && stageOf(o) !== 'delivered').sort((a, b) => (a.paidAt ?? '').localeCompare(b.paidAt ?? ''));
  const mine = food.filter((o) => stageOf(o) !== 'new' && (o.usherId === staff.me.id || o.stage === 'new'));
  const fresh = food.filter((o) => stageOf(o) === 'new');
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (known.current && fresh.some((o) => !known.current?.has(o.id))) ring();
    known.current = new Set(fresh.map((o) => o.id));
  }, [fresh.map((o) => o.id).join()]);
  const shift = shiftNow(staff.event, now());

  const card = (o: StaffOrder) => {
    const stage = stageOf(o);
    const wait = minutesSince(o.paidAt);
    return (
      <article key={o.id} class={`card stack ${wait >= 15 ? 'late' : stage === 'new' ? '' : 'out'}`}>
        <div class="row between"><Where code={o.place} direction={o.direction} /><span>{wait >= 15 && <b>{t('Late')}, </b>}{wait} min</span></div>
        <p><b>{o.lines.map((l) => `${l.qty} ${t(l.name)}`).join(', ')}</b></p>
        <p>{orderRef(o.number)}, {o.guest}<br /><a class="tel" href={`tel:${o.phone}`}>{o.phone}</a></p>
        {stage === 'new' && <Button onClick={() => later(`stage:${o.id}`, `/orders/${o.id}/stage`, { stage: 'accepted' })}>{t('I’ll take it')}</Button>}
        {stage === 'accepted' && <Button onClick={() => later(`stage:${o.id}`, `/orders/${o.id}/stage`, { stage: 'onway' })}>{t('I have the food, going now')}</Button>}
        {stage === 'onway' && <Button onClick={() => setClosing(o)}>{t('Delivered')}</Button>}
        {stage === 'accepted' && <Button kind="text" onClick={() => later(`stage:${o.id}`, `/orders/${o.id}/stage`, { stage: 'new' })}>{t('I can’t take it')}</Button>}
      </article>
    );
  };
  const deliver = (photo?: string) => {
    if (closing) later(`stage:${closing.id}`, `/orders/${closing.id}/stage`, { stage: 'delivered', ...(photo ? { photo } : {}) });
    setClosing(null);
    say(t('Delivered. Thank you!'));
  };
  return (
    <>
      <div class="row between wrap"><div><h1>{t('Deliver')}</h1><p class="muted">{staff.me.onDuty ? shift ? `${t('Shift')} ${shift}, ${shiftLabel(staff.event, shift, lang())}` : t('The event hasn’t started yet.') : t('You’re off duty. New orders show during your shift.')}</p></div>
        {!sound && <Button kind="light" class="small" onClick={() => { setSound(true); ring(); }}>{t('Turn on sound')}</Button>}</div>
      {mine.length > 0 && <section class="stack"><h2>{t('Yours')}</h2><div class="grid">{mine.map(card)}</div></section>}
      <section class="stack"><h2>{t('Waiting')}</h2>{fresh.length ? <div class="grid">{fresh.map(card)}</div> : <p>{t('Nothing waiting. New orders ring here.')}</p>}</section>
      {closing && <Sheet title={`${t('Delivered to')} ${closing.place}?`} onClose={() => setClosing(null)}>
        <Button onClick={() => deliver()}>{t('Yes, delivered')}</Button>
        <label class="btn light file">{t('Add a photo first')}<input type="file" accept="image/*" capture="environment" onChange={async (e) => { const file = e.currentTarget.files?.[0]; const small = file && await shrink(file, 900, 220_000); if (small) deliver(small); }} /></label>
      </Sheet>}
    </>
  );
}

function Proof({ id }: { id: string }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = '';
    void fetch(`/api/staff/proof/${id}`, { headers: { authorization: `Bearer ${store.staffToken}` } }).then(async (r) => {
      if (!r.ok) return setFailed(true);
      url = URL.createObjectURL(await r.blob());
      setSrc(url);
    }).catch(() => setFailed(true));
    return () => URL.revokeObjectURL(url);
  }, [id]);
  return src ? <a href={src} target="_blank" rel="noreferrer"><img class="proof" src={src} alt={t('Payment screenshot')} /></a> : <p class="muted">{t(failed ? 'The picture didn’t load.' : 'Loading the picture…')}</p>;
}

function PaymentCard({ payment, staff }: { payment: StaffPayment; staff: StaffState }) {
  const due = payment.total - payment.confirmed;
  const claimed = readAmount(payment.message);
  const [amount, setAmount] = useState(String(due));
  const [mode, setMode] = useState<'' | 'reject' | 'other'>('');
  const [busy, setBusy] = useState(false);
  const run = async (path: string, body: object, done: string) => {
    setBusy(true);
    const ok = await act('POST', `/payments/${payment.id}/${path}`, body);
    setBusy(false);
    if (ok) say(done);
  };
  const same = staff.receipts.filter((r) => r.amount === due && r.txid !== payment.txid);
  return (
    <article class="card out pay">
      {payment.hasImage && <Proof id={payment.id} />}
      <div class="stack grow">
        <div class="row between wrap"><span class="amount">{rwf(due)}</span><b>{orderRef(payment.number)}</b></div>
        <p><b>{payment.guest}</b>, <a class="tel" href={`tel:${payment.phone}`}>{payment.phone}</a><br />{payment.what}<br /><small>{when(payment.createdAt)}</small></p>
        <p>{t('Transaction ID')}<br /><b class="dial">{payment.txid ?? '—'}</b></p>
        {claimed !== null && claimed !== due && <p class="error">{t('The message says {amount}.', { amount: rwf(claimed) })}</p>}
        {same.length > 0 && <div class="stack"><small>{t('Same amount received, different ID:')}</small>{same.slice(0, 3).map((r) => <Button kind="light" class="small" key={r.txid} disabled={busy} onClick={() => run('match', { txid: r.txid }, t('Approved'))}>{r.sender || r.txid}, {r.txid}</Button>)}</div>}
        {mode === 'reject' ? <div class="stack"><b>{t('Why?')}</b>
          {['We can’t find this payment', 'The amount is too low', 'The screenshot isn’t clear', 'This is for a different order'].map((reason) => <Button kind="light" class="small" key={reason} disabled={busy} onClick={() => run('reject', { reason }, t('Rejected. The guest can send it again.'))}>{t(reason)}</Button>)}
          <Button kind="text" onClick={() => setMode('')}>{t('Back')}</Button></div>
        : mode === 'other' ? <form class="form" onSubmit={(e) => { e.preventDefault(); if (Number(amount) > 0) void run('confirm', { amount: Number(amount) }, t('Approved')); }}>
          <Field label={t('How much did we receive?')} inputMode="numeric" value={amount} onValue={(v) => setAmount(v.replace(/\D/g, ''))} /><Button type="submit" disabled={busy}>{t('Save')}</Button><Button kind="text" onClick={() => setMode('')}>{t('Back')}</Button></form>
        : <><div class="two"><Button disabled={busy} onClick={() => run('confirm', { amount: due }, t('Approved'))}>{t('Approve')}</Button><Button kind="light" onClick={() => setMode('reject')}>{t('Reject')}</Button></div>
          <Button kind="text" class="small" onClick={() => setMode('other')}>{t('A different amount came')}</Button></>}
      </div>
    </article>
  );
}

function Payments({ staff }: { staff: StaffState }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const paste = async () => {
    const reply = await act('POST', '/receipts', { text }) as { found: number; added: number; matched: number } | null;
    if (!reply) return;
    if (!reply.found) return say(t('No received payments found in that text.'), { bad: true });
    setText('');
    setOpen(false);
    say(t('{n} read, {m} orders approved.', { n: reply.found, m: reply.matched }));
  };
  return (
    <>
      <div class="row between wrap"><h1>{t('Payments')}</h1><Button kind="light" onClick={() => setOpen(true)}>{t('Paste MoMo messages')}</Button></div>
      {staff.payments.length ? <div class="stack">{staff.payments.map((p) => <PaymentCard key={p.id} payment={p} staff={staff} />)}</div> : <p>{t('All payments are checked.')}</p>}
      {staff.receipts.length > 0 && <section><h2>{t('Money without an order')}</h2><p class="muted">{t('These may be contributions.')}</p>
        <div class="list">{staff.receipts.map((r) => <div class="item" key={r.txid}><span class="grow"><b>{rwf(r.amount)}</b>, {r.sender}<br /><small>{r.txid}</small></span></div>)}</div></section>}
      {open && <Sheet title={t('Paste MoMo messages')} onClose={() => setOpen(false)}>
        <p>{t('Copy the “You have received” messages from the church phone and paste them here, as many as you like. Orders with the same transaction ID are approved at once.')}</p>
        <label class="field"><span class="sr">{t('Messages')}</span><textarea rows={8} value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        <Button disabled={!text.trim()} onClick={paste}>{t('Check them')}</Button>
      </Sheet>}
    </>
  );
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global { interface Window { BarcodeDetector?: new (options: { formats: string[] }) => Detector } }

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    const run = async () => {
      if (!window.BarcodeDetector) return;
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!live || !video.current) return stream.getTracks().forEach((track) => track.stop());
      video.current.srcObject = stream;
      await video.current.play();
      while (live && video.current) {
        const found = (await detector.detect(video.current).catch(() => []))[0]?.rawValue.match(/^NTORA:(\w{5})$/)?.[1];
        if (found) return onCode(found);
        await new Promise((ok) => setTimeout(ok, 300));
      }
    };
    run().catch(() => setError(t('The camera didn’t open. Type the code instead.')));
    return () => { live = false; stream?.getTracks().forEach((track) => track.stop()); };
  }, []);
  return <Sheet title={t('Scan a pass')} onClose={onClose}>{error ? <p class="error">{error}</p> : <video ref={video} muted playsInline />}</Sheet>;
}

function Guests({ staff }: { staff: StaffState }) {
  const [find, setFind] = useState('');
  const [scan, setScan] = useState(false);
  const needle = find.trim().toLowerCase();
  const digits = needle.replace(/\D/g, '').replace(/^0/, '');
  const list = staff.guests.filter((g) => !needle || g.name.toLowerCase().includes(needle) || g.code.toLowerCase() === needle || (digits.length > 3 && g.phone.includes(digits)) || g.stays.some((s) => s.label.toLowerCase().startsWith(needle)));
  const arrived = (g: StaffState['guests'][number]) => (queued(`staff:arrived:${g.id}`)?.body?.['arrived'] as boolean | undefined) ?? g.arrived;
  const here = staff.guests.filter(arrived).reduce((n, g) => n + g.people, 0);
  return (
    <>
      <div class="row between wrap"><div><h1>{t('Guests')}</h1><p class="muted">{t('{n} registered, {m} people here', { n: staff.guests.filter((g) => g.registered).length, m: here })}</p></div>
        <div class="row wrap">{'BarcodeDetector' in window && <Button kind="light" onClick={() => setScan(true)}>{t('Scan a pass')}</Button>}
          <Button onClick={() => { helpSomeone(); go('#/register'); }}>{t('Help someone')}</Button></div></div>
      <Field label={t('Find by name, phone, code or tent')} type="search" value={find} onValue={setFind} />
      <div class="list">{list.slice(0, 60).map((g) => (
        <div class="item wrap" key={g.id}>
          <span class="grow" style="min-width:180px"><b>{g.name}</b>{g.people > 1 && ` +${g.people - 1}`}<br /><small>{g.code}{g.church && `, ${g.church}`}</small>{g.phone && <><br /><a class="tel" href={`tel:${g.phone}`}>{g.phone}</a></>}</span>
          <span class="stack">{g.stays.map((s) => {
            const stage = (queued(`staff:stay:${s.orderId}`)?.body?.['stage'] as Stage | undefined) ?? s.stage;
            const next = stage === 'new' ? 'in' : 'out';
            return <span class="row between" key={s.orderId}><small>{s.label}</small>{stage === 'out' ? <small>{t('Finished')}</small>
              : <Button kind={stage === 'new' ? 'main' : 'light'} class="small" onClick={() => { later(`stay:${s.orderId}`, `/stays/${s.orderId}`, { stage: next }); say(t(next === 'in' ? 'Checked in' : 'Finished'), { undo: () => later(`stay:${s.orderId}`, `/stays/${s.orderId}`, { stage }) }); }}>{t(stage === 'new' ? 'Check in' : 'Leaving')}</Button>}</span>;
          })}</span>
          <Switch on={arrived(g)} label={`${t('Here')}: ${g.name}`} text={t(arrived(g) ? 'Here' : 'Not yet')} onFlip={(on) => later(`arrived:${g.id}`, `/guests/${g.id}/arrived`, { arrived: on })} />
        </div>
      ))}</div>
      {!list.length && <p>{t('Nobody matches.')}</p>}
      {list.length > 60 && <p class="muted">{t('Showing 60 of {n}. Search to find someone.', { n: list.length })}</p>}
      {scan && <Scanner onClose={() => setScan(false)} onCode={(code) => { setFind(code); setScan(false); buzz(); }} />}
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
    const ok = await act('POST', `/care/${taking.id}`, { status: 'assigned', meetAt: new Date(`${time}:00+02:00`).toISOString(), meetPlace: place });
    if (ok) { setTaking(null); say(t('They can see you’re coming.')); }
  };
  const mine = staff.care.filter((c) => c.status !== 'new');
  const waiting = staff.care.filter((c) => c.status === 'new');
  const card = (c: StaffCare) => (
    <article class={`card stack ${c.status === 'new' ? '' : 'out'}`} key={c.id}>
      <div class="row between"><Where code={c.place} direction={c.direction} /><b>{c.status === 'new' ? c.wanted ? when(c.wanted) : t('Now') : c.meetAt ? clockLabel(new Date(c.meetAt).getTime()) : ''}</b></div>
      <p><b>{c.guest}</b>, {topic(c)}<br /><a class="tel" href={`tel:${c.phone}`}>{c.phone}</a></p>
      {c.note && <p>{c.note}</p>}
      {c.status === 'new' && <Button onClick={() => open(c)}>{t('I’ll go')}</Button>}
      {c.status === 'assigned' && <div class="two"><Button onClick={() => act('POST', `/care/${c.id}`, { status: 'met' })}>{t('We’ve met')}</Button><Button kind="light" onClick={() => open(c)}>{t('Change time')}</Button></div>}
      {c.status === 'assigned' && <Button kind="text" onClick={() => act('POST', `/care/${c.id}`, { status: 'new' })}>{t('I can’t go')}</Button>}
      {c.status === 'met' && <Button kind="light" onClick={() => act('POST', `/care/${c.id}`, { status: 'closed' })}>{t('Close')}</Button>}
    </article>
  );
  return (
    <>
      <div><h1>{t('Pastoral care')}</h1><p class="muted">{t('Only pastors can open this page.')}</p></div>
      {mine.length > 0 && <section class="stack"><h2>{t('Yours')}</h2><div class="grid">{mine.map(card)}</div></section>}
      <section class="stack"><h2>{t('Waiting')}</h2>{waiting.length ? <div class="grid">{waiting.map(card)}</div> : <p>{t('Nobody is waiting.')}</p>}</section>
      {taking && <Sheet title={t('Meet {name}', { name: taking.guest })} onClose={() => setTaking(null)}>
        <form class="form" onSubmit={accept}><Field label={t('Time')} type="datetime-local" value={time} onValue={setTime} /><Field label={t('Where')} value={place} onValue={setPlace} /><Button type="submit">{t('Tell them I’m coming')}</Button></form></Sheet>}
    </>
  );
}

const EMPTY = { kind: 'lost' as DeskEntry['kind'], item: '', detail: '', foundAt: '', owner: '', returned: false };
function Log({ staff }: { staff: StaffState }) {
  const [form, setForm] = useState<{ id: string; entry: typeof EMPTY } | null>(null);
  const set = (change: Partial<typeof EMPTY>) => form && setForm({ ...form, entry: { ...form.entry, ...change } });
  const save = async (e: Event) => {
    e.preventDefault();
    if (!form?.entry.item.trim()) return say(t('Write what it is.'), { bad: true });
    if (await act('PUT', `/log/${form.id}`, form.entry)) { setForm(null); say(t('Saved')); }
  };
  return (
    <>
      <div class="row between wrap"><h1>{t('Desk log')}</h1><Button onClick={() => setForm({ id: uuid(), entry: EMPTY })}>{t('Add')}</Button></div>
      <div class="list">{staff.log.map(({ id, createdAt, ...entry }) => (
        <div class="item wrap" key={id}><button type="button" class="plain grow" onClick={() => setForm({ id, entry })}><b>{entry.item}</b><br /><small>{t(entry.kind === 'lost' ? 'Lost and found' : 'Enquiry')}, {when(createdAt)}{entry.foundAt && `, ${entry.foundAt}`}</small></button>
          {entry.kind === 'lost' && <Switch on={entry.returned} label={`${t('Returned')}: ${entry.item}`} text={t(entry.returned ? 'Returned' : 'Not returned')} onFlip={(returned) => act('PUT', `/log/${id}`, { ...entry, returned })} />}</div>
      ))}</div>
      {!staff.log.length && <p>{t('Nothing here yet.')}</p>}
      {form && <Sheet title={t('Desk log')} onClose={() => setForm(null)}><form class="form" onSubmit={save}>
        <Chips label={t('Desk log')} value={form.entry.kind} options={[{ value: 'lost', label: t('Lost and found') }, { value: 'enquiry', label: t('Enquiry') }]} onPick={(kind) => set({ kind: kind as DeskEntry['kind'] })} />
        <Field label={t(form.entry.kind === 'lost' ? 'Item' : 'Question')} value={form.entry.item} onValue={(item) => set({ item })} />
        <Field label={t('Description')} value={form.entry.detail} onValue={(detail) => set({ detail })} />
        {form.entry.kind === 'lost' && <><Field label={t('Where found')} value={form.entry.foundAt} onValue={(foundAt) => set({ foundAt })} /><Field label={t('Owner')} value={form.entry.owner} onValue={(owner) => set({ owner })} /></>}
        <Button type="submit">{t('Save')}</Button></form></Sheet>}
    </>
  );
}

