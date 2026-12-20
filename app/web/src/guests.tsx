import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { dayName, orderRef, shiftLabel, shiftNow } from '../../shared/time.ts';
import type { Registration, StaffGuest, StaffState } from '../../shared/types.ts';
import { change, say } from './desk.ts';
import { statusOf, titleOf } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DataView, Filters, SearchBox } from './list.tsx';
import { Qr, qrText } from './pass.tsx';
import { PageHead } from './shell.tsx';
import { helpGuest, now, uuid } from './store.ts';
import { Button, buzz, Chips, Count, Field, go, Phone, Sheet, Switch } from './ui.tsx';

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

type Form = Registration & { id: string; name: string; phone: string; arrived: boolean };
const blank = (staff: StaffState): Form => {
  const shift = shiftNow(staff.event, now());
  const day = shift === null ? null : Math.floor(((shift - 1) * staff.event.shiftHours) / 24);
  return { id: uuid(), name: '', phone: '', church: '', gender: '', ageGroup: '', party: 'individual', people: 1, children: 0, emergency: '', shifts: [], days: day === null ? [] : [day], arrived: shift !== null };
};
const flip = (list: number[], n: number) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n].sort((a, b) => a - b));

function PersonForm({ staff, guest, onClose }: { staff: StaffState; guest: StaffGuest | null; onClose: () => void }) {
  const [form, setForm] = useState<Form>(() => (guest ? { ...guest } : blank(staff)));
  const [people, setPeople] = useState(String(form.people));
  const [more, setMore] = useState(!!guest);
  const [error, setError] = useState('');
  const set = (part: Partial<Form>) => { setForm({ ...form, ...part }); setError(''); };
  const phone = cleanPhone(form.phone);
  const known = phone ? staff.guests.find((g) => g.phone === phone && g.id !== form.id) : undefined;
  const event = staff.event;
  const save = async (e: Event) => {
    e.preventDefault();
    const count = Number(people);
    if (form.name.trim().length < 2) return setError(t('Write their name.'));
    if (form.phone.trim() && !phone) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    if (!(count >= 1 && count <= 200)) return setError(t('Write how many people, from 1 to 200.'));
    const body = { name: form.name.trim(), phone: phone ?? '', church: form.church.trim(), gender: form.gender, ageGroup: form.ageGroup, people: count, children: count === 1 ? 0 : Math.min(form.children, count), party: count === 1 ? 'individual' : form.party === 'individual' ? 'family' : form.party, emergency: form.emergency.trim(), shifts: form.shifts, days: form.days, arrived: form.arrived, at: new Date(now()).toISOString() };
    if (await change('PUT', `/guests/${form.id}`, body, { label: `${t('Guest')}: ${body.name}`, done: guest ? t('Saved') : t('{name} is on the list', { name: body.name }) })) {
      onClose();
      go(`#/team/guests/${form.id}`);
    }
  };
  return (
    <Sheet title={guest ? t('Change details') : t('Add a person')} onClose={onClose}>
      <form class="form" onSubmit={save} noValidate>
        {!guest && <p class="muted">{t('For people without a smartphone, or anyone who needs help.')}</p>}
        <Field label={t('Full name')} value={form.name} onValue={(name) => set({ name })} />
        <Field label={t('Phone (leave empty if they have none)')} type="tel" inputMode="tel" placeholder="078 123 4567" value={form.phone} onValue={(v) => set({ phone: v })} />
        {known && <p class="card yellow">{t('{name} already uses this number.', { name: known.name })} <a href={`#/team/guests/${known.id}`} onClick={onClose}>{t('Open')}</a></p>}
        <Field label={t('How many people, counting them?')} inputMode="numeric" maxLength={3} value={people} onValue={(v) => { setPeople(v.replace(/\D/g, '')); setError(''); }} />
        {Number(people) > 1 && <><Chips label={t('Who are they?')} value={form.party === 'individual' ? 'family' : form.party} options={[{ value: 'family' as const, label: t('Family') }, { value: 'group' as const, label: t('Small group') }]} onPick={(party) => set({ party })} />
          <Count label={t('How many are children?')} value={Math.min(form.children, Number(people))} max={Math.min(200, Number(people))} onValue={(children) => set({ children })} /></>}
        {event.days > 1 && <div class="stack"><h3>{t('Which days?')}</h3><Chips label={t('Which days?')} value={form.days} options={Array.from({ length: event.days }, (_, i) => ({ value: i, label: dayName(event, i, lang()) }))} onPick={(d) => set({ days: flip(form.days, d) })} /></div>}
        <Switch on={form.arrived} label={t('They are here now')} text={t('They are here now')} onFlip={(arrived) => set({ arrived })} />
        {!more ? <Button kind="text" onClick={() => setMore(true)}>{t('Add church, gender, age and shifts')}</Button> : <>
          <Field label={t('Church or parish')} value={form.church} onValue={(church) => set({ church })} />
          <div class="stack"><h3>{t('Gender')}</h3><Chips label={t('Gender')} value={form.gender} options={[{ value: 'female' as const, label: t('Female') }, { value: 'male' as const, label: t('Male') }]} onPick={(gender) => set({ gender })} /></div>
          <div class="stack"><h3>{t('Age group')}</h3><Chips label={t('Age group')} value={form.ageGroup} options={[{ value: 'child' as const, label: t('Child') }, { value: 'youth' as const, label: t('Youth') }, { value: 'adult' as const, label: t('Adult') }]} onPick={(ageGroup) => set({ ageGroup })} /></div>
          <div class="stack"><h3>{t('Prayer shifts (optional)')}</h3><Chips label={t('Prayer shifts (optional)')} value={form.shifts} options={Array.from({ length: event.shifts }, (_, i) => ({ value: i + 1, label: `${i + 1}. ${shiftLabel(event, i + 1, lang())}` }))} onPick={(n) => set({ shifts: flip(form.shifts, n) })} /></div>
          <Field label={t('Emergency contact (optional)')} value={form.emergency} onValue={(emergency) => set({ emergency })} />
        </>}
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit"><Icon name="tick" />{t(guest ? 'Save' : 'Add them')}</Button>
      </form>
    </Sheet>
  );
}

function Badge({ guest, staff, onDone }: { guest: StaffGuest; staff: StaffState; onDone: () => void }) {
  useEffect(() => {
    document.body.dataset['print'] = 'badge';
    addEventListener('afterprint', onDone);
    return () => { delete document.body.dataset['print']; removeEventListener('afterprint', onDone); };
  }, []);
  return createPortal(
    <section class="badge-page"><style>{'@media print { @page { size: A6 portrait; margin: 8mm; } }'}</style>
      <img src="/logo.png" alt="" width="60" /><h1>{guest.name}</h1><Qr text={qrText(guest)} label={t('Your code')} onReady={() => requestAnimationFrame(() => print())} />
      <p class="code">{guest.code}</p><p>{guest.days.map((d) => dayName(staff.event, d, lang())).join(', ')}{guest.people > 1 && ` · ${t('{n} people', { n: guest.people })}`}</p></section>, document.body);
}

function GuestSheet({ guest, staff, onClose }: { guest: StaffGuest; staff: StaffState; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [sure, setSure] = useState(false);
  const { event, me } = staff;
  const office = me.roles.includes('admin') || me.roles.includes('money');
  const orders = staff.orders.filter((o) => o.guestId === guest.id);
  const facts: [string, string][] = [
    [t('People'), guest.children && guest.people > 1 ? `${guest.people} (${t('{n} children', { n: guest.children })})` : String(guest.people)], [t('Days'), guest.days.map((d) => dayName(event, d, lang())).join(', ') || t('Not sure yet')],
    ...(guest.shifts.length ? [[t('Prayer shifts'), guest.shifts.join(', ')] satisfies [string, string]] : []),
    ...(guest.church ? [[t('Church'), guest.church] satisfies [string, string]] : []),
    ...(guest.emergency ? [[t('Emergency contact'), guest.emergency] satisfies [string, string]] : []),
    ...(guest.addedBy ? [[t('Added by'), guest.addedBy] satisfies [string, string]] : []),
  ];
  const remove = async () => { if (await change('DELETE', `/guests/${guest.id}`, {}, { label: `${t('Remove')}: ${guest.name}`, done: t('{name} removed', { name: guest.name }) })) onClose(); };
  if (editing) return <PersonForm staff={staff} guest={guest} onClose={() => setEditing(false)} />;
  return (
    <Sheet title={guest.name} onClose={onClose}>
      <div class="row between wrap">{guest.code ? <span class="code">{guest.code}</span> : <small>{t('The code appears once this is sent.')}</small>}<Here guest={guest} /></div>
      {office && <Phone number={guest.phone} />}
      <dl class="facts">{facts.map(([label, value]) => <><dt>{label}</dt><dd>{value}</dd></>)}</dl>
      {guest.stays.map((s) => <StayRow key={s.orderId} stay={s} guest={guest} />)}
      {orders.length > 0 && <section class="stack"><h3>{t('Orders')}</h3>{orders.slice(0, 6).map((o) => office
        ? <a class="room" key={o.id} href={`#/team/orders/${o.id}`}><span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}</small></span><small>{statusOf(o)}</small></a>
        : <p key={o.id}>{titleOf(o)}, <small>{statusOf(o)}</small></p>)}</section>}
      <Button onClick={() => { helpGuest(guest); go('#/'); }}><Icon name="orders" />{t('Order or book for them')}</Button>
      <div class="two"><Button kind="light" disabled={!guest.code} onClick={() => setPrinting(true)}><Icon name="print" />{t('Print their pass')}</Button>
        {(office || guest.addedBy === me.name) && <Button kind="light" onClick={() => setEditing(true)}><Icon name="edit" />{t('Change')}</Button>}</div>
      {me.roles.includes('admin') && !orders.length && (sure ? <Button kind="light" onClick={remove}>{t('Yes, remove {name}', { name: guest.name })}</Button> : <Button kind="text" onClick={() => setSure(true)}>{t('Remove from the list')}</Button>)}
      {printing && <Badge guest={guest} staff={staff} onDone={() => setPrinting(false)} />}
    </Sheet>
  );
}

const Here = ({ guest }: { guest: StaffGuest }) => (
  <Switch on={guest.arrived} label={`${t('Here')}: ${guest.name}`} text={t(guest.arrived ? 'Here' : guest.visits.length ? 'Left' : 'Not yet')} onFlip={(arrived) => { const at = new Date(now()).toISOString(); void change('POST', `/guests/${guest.id}/arrived`, { arrived, at }, { also: at, label: `${guest.name}: ${t(arrived ? 'Here' : 'Left')}` }); }} />
);

function StayRow({ stay, guest }: { stay: StaffGuest['stays'][number]; guest: StaffGuest }) {
  const move = (stage: typeof stay.stage, done: string, undo?: () => void) => void change('POST', `/stays/${stay.orderId}`, { stage }, { label: `${guest.name}: ${done}`, done, ...(undo ? { undo } : {}) });
  const next = stay.stage === 'new' ? 'in' : 'out';
  return <span class="row between stay"><small>{stay.label}</small>{stay.stage === 'out' ? <small>{t('Finished')}</small>
    : <Button kind={stay.stage === 'new' ? 'main' : 'light'} class="small" onClick={() => move(next, t(next === 'in' ? 'Checked in' : 'Finished'), () => move(stay.stage, t('Undone')))}>{t(stay.stage === 'new' ? 'Check in' : 'Leaving')}</Button>}</span>;
}

type Show = 'all' | 'here' | 'coming';

export function Guests({ staff, open }: { staff: StaffState; open: string }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [scan, setScan] = useState(open === 'scan' && 'BarcodeDetector' in window);
  const adding = open === 'add';
  const office = staff.me.roles.includes('admin') || staff.me.roles.includes('money');
  const needle = find.trim().toLowerCase();
  const number = needle.replace(/\D/g, '').replace(/^0/, '');
  const list = staff.guests.filter((g) => (show === 'all' || (show === 'here') === g.arrived)
    && (!needle || g.name.toLowerCase().includes(needle) || g.code.toLowerCase() === needle || g.church.toLowerCase().includes(needle) || (number.length > 3 && g.phone.includes(number)) || g.stays.some((s) => s.label.toLowerCase().startsWith(needle))));
  const here = staff.guests.filter((g) => g.arrived);
  const chosen = staff.guests.find((g) => g.id === open);
  const close = () => go('#/team/guests');
  const scanned = (code: string) => {
    setScan(false);
    buzz();
    const found = staff.guests.find((g) => g.code === code);
    if (found) go(`#/team/guests/${found.id}`);
    else say(t('That pass isn’t on this phone’s list yet. Check your internet and scan again.'), { bad: true });
  };
  return (
    <>
      <PageHead title={t('Guests')} about={t('{n} registered, {m} people checked in', { n: staff.guests.filter((g) => g.registered).length, m: here.reduce((n, g) => n + g.people, 0) })}>
        {'BarcodeDetector' in window && <Button kind="light" onClick={() => setScan(true)}><Icon name="signs" />{t('Scan a pass')}</Button>}
        <Button onClick={() => go('#/team/guests/add')}><Icon name="addPerson" />{t('Add a person')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find by name, phone, code or tent')} value={find} onValue={setFind} />
        <Filters label={t('Guests')} value={show} onPick={setShow} options={[{ value: 'all', label: t('Everyone'), count: staff.guests.length }, { value: 'here', label: t('Here'), count: here.length }, { value: 'coming', label: t('Not here yet'), count: staff.guests.length - here.length }]} /></div>
      <DataView name="guests" rows={list} id={(g) => g.id} narrowed={!!needle || show !== 'all'} onOpen={(g) => go(`#/team/guests/${g.id}`)}
        empty={{ icon: 'guests', title: t('Nobody has registered yet'), text: t('Guests appear here when they register. You can also add people yourself.'), children: <Button onClick={() => go('#/team/guests/add')}><Icon name="addPerson" />{t('Add a person')}</Button> }} columns={[
          { label: t('Name'), spot: 'main', cell: (g) => <><b>{g.name}</b>{g.people > 1 && ` +${g.people - 1}`}</>, sort: (g) => g.name },
          { label: t('Code'), spot: 'sub', cell: (g) => [g.code, g.church].filter(Boolean).join(', '), sort: (g) => g.code },
          ...(office ? [{ label: t('Phone'), cell: (g: StaffGuest) => <Phone number={g.phone} /> }] : []),
          { label: t('Days'), cell: (g) => g.days.map((d) => dayName(staff.event, d, lang())).join(', ') || t('Not sure yet'), sort: (g) => g.days.join() },
          { label: t('Booked'), spot: 'sub', cell: (g) => g.stays.length > 0 && <span class="stack">{g.stays.map((s) => <StayRow key={s.orderId} stay={s} guest={g} />)}</span>, sort: (g) => g.stays[0]?.label ?? '~' },
          { label: t('Here'), spot: 'side', cell: (g) => <Here guest={g} />, sort: (g) => Number(!g.arrived) },
        ]} />
      {scan && <Scanner onClose={() => { setScan(false); if (open === 'scan') close(); }} onCode={scanned} />}
      {adding && <PersonForm key="add" staff={staff} guest={null} onClose={close} />}
      {chosen && <GuestSheet key={chosen.id} guest={chosen} staff={staff} onClose={close} />}
    </>
  );
}
