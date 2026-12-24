import { createPortal } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { orderRef } from '../../shared/time.ts';
import type { StaffGuest, StaffState } from '../../shared/types.ts';
import { change, say } from './desk.ts';
import { statusOf, titleOf } from './guest.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DataView, Filters, SearchBox, Tag } from './list.tsx';
import { Qr, qrText } from './pass.tsx';
import { canScan, Scanner, type Scanned } from './scan.tsx';
import { PageHead } from './shell.tsx';
import { helpGuest, uuid } from './store.ts';
import { Button, buzz, Field, go, KindGlyph, Phone, Sheet } from './ui.tsx';

function PersonForm({ staff, guest, onClose }: { staff: StaffState; guest: StaffGuest | null; onClose: () => void }) {
  const [id] = useState(() => guest?.id ?? uuid());
  const [name, setName] = useState(guest?.name ?? '');
  const [typed, setTyped] = useState(guest?.phone ?? '');
  const [error, setError] = useState('');
  const phone = cleanPhone(typed);
  const known = phone ? staff.guests.find((g) => g.phone === phone && g.id !== id) : undefined;
  const save = async (e: Event) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t('Write their name.'));
    if (typed.trim() && !phone) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    const body = { name: name.trim(), phone: phone ?? '' };
    if (!await change('PUT', `/guests/${id}`, body, { label: `${t('Guest')}: ${body.name}`, ...(guest ? { done: t('Saved') } : {}) })) return;
    onClose();
    if (guest) return go(`#/team/guests/${id}`);
    helpGuest({ id, ...body });
    go('#/');
  };
  return (
    <Sheet title={t(guest ? 'Change details' : 'Book for someone')} onClose={onClose}>
      <form class="form" onSubmit={save} noValidate>
        {!guest && <p class="muted">{t('For people without a smartphone, or anyone who needs help.')}</p>}
        <Field label={t('Full name')} value={name} onValue={(v) => { setName(v); setError(''); }} />
        <Field label={t('Phone (leave empty if they have none)')} type="tel" inputMode="tel" placeholder="078 123 4567" value={typed} onValue={(v) => { setTyped(v); setError(''); }} />
        {known && <p class="card yellow">{t('{name} already uses this number.', { name: known.name })} <a href={`#/team/guests/${known.id}`} onClick={onClose}>{t('Open')}</a></p>}
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit"><Icon name="tick" />{t(guest ? 'Save' : 'Continue')}</Button>
      </form>
    </Sheet>
  );
}

function Badge({ guest, onDone }: { guest: StaffGuest; onDone: () => void }) {
  useEffect(() => {
    document.body.dataset['print'] = 'badge';
    addEventListener('afterprint', onDone);
    return () => { delete document.body.dataset['print']; removeEventListener('afterprint', onDone); };
  }, []);
  return createPortal(
    <section class="badge-page"><style>{'@media print { @page { size: A6 portrait; margin: 8mm; } }'}</style>
      <img src="/logo.png" alt="" width="60" /><h1>{guest.name}</h1><Qr text={qrText(guest)} label={t('Your code')} onReady={() => requestAnimationFrame(() => print())} />
      <p class="code">{guest.code}</p>{guest.stays.map((s) => <p key={s.orderId}>{s.label}</p>)}</section>, document.body);
}

function GuestSheet({ guest, staff, onClose }: { guest: StaffGuest; staff: StaffState; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [sure, setSure] = useState(false);
  const { me } = staff;
  const office = me.roles.includes('admin') || me.roles.includes('money');
  const orders = staff.orders.filter((o) => o.guestId === guest.id);
  const remove = async () => { if (await change('DELETE', `/guests/${guest.id}`, { all: true }, { label: `${t('Remove')}: ${guest.name}`, done: t('{name} removed', { name: guest.name }) })) onClose(); };
  if (editing) return <PersonForm staff={staff} guest={guest} onClose={() => setEditing(false)} />;
  return (
    <Sheet title={guest.name} onClose={onClose}>
      <div>{guest.code ? <span class="code">{guest.code}</span> : <small>{t('The code appears once this is sent.')}</small>}</div>
      {office && <Phone number={guest.phone} />}
      {guest.addedBy && <dl class="facts"><dt>{t('Added by')}</dt><dd>{guest.addedBy}</dd></dl>}
      {guest.stays.map((s) => <StayRow key={s.orderId} stay={s} guest={guest} />)}
      {orders.length > 0 && <section class="stack"><h3>{t('Orders')}</h3>{orders.slice(0, 6).map((o) => office
        ? <a class="room" key={o.id} href={`#/team/orders/${o.id}`}><KindGlyph kind={o.kind} /><span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}</small></span><small>{statusOf(o)}</small></a>
        : <p key={o.id}>{titleOf(o)}, <small>{statusOf(o)}</small></p>)}</section>}
      <Button kind={guest.stays.length ? 'light' : 'main'} onClick={() => { helpGuest(guest); go('#/'); }}><Icon name="orders" />{t('Order or book for them')}</Button>
      <div class="two"><Button kind="light" disabled={!guest.code} onClick={() => setPrinting(true)}><Icon name="print" />{t('Print their pass')}</Button>
        {(office || guest.addedBy === me.name) && <Button kind="light" onClick={() => setEditing(true)}><Icon name="edit" />{t('Change')}</Button>}</div>
      {me.roles.includes('admin') && (sure ? <><p>{t(orders.length ? 'This deletes them with their orders, bookings, payments and requests. It can’t be undone.' : 'This can’t be undone.')}</p><Button kind="light" onClick={remove}>{t('Yes, remove {name}', { name: guest.name })}</Button></> : <Button kind="text" onClick={() => setSure(true)}>{t('Remove from the list')}</Button>)}
      {printing && <Badge guest={guest} onDone={() => setPrinting(false)} />}
    </Sheet>
  );
}

function StayRow({ stay, guest }: { stay: StaffGuest['stays'][number]; guest: StaffGuest }) {
  const move = (stage: typeof stay.stage, done: string, undo?: () => void) => void change('POST', `/stays/${stay.orderId}`, { stage }, { label: `${guest.name}: ${done}`, done, ...(undo ? { undo } : {}) });
  const next = stay.stage === 'new' ? 'in' : 'out';
  return <span class="row between stay"><small>{stay.label}</small>{stay.stage === 'out' ? <small>{t('Finished')}</small>
    : <Button kind={stay.stage === 'new' ? 'main' : 'light'} class="small" onClick={() => move(next, t(next === 'in' ? 'Checked in' : 'Finished'), () => move(stay.stage, t('Undone')))}>{t(stay.stage === 'new' ? 'Check in' : 'Leaving')}</Button>}</span>;
}

type Show = 'all' | 'due' | 'in';
const isDue = (g: StaffGuest) => g.stays.some((s) => s.stage === 'new');
const isIn = (g: StaffGuest) => g.stays.some((s) => s.stage === 'in');

export function Guests({ staff, open }: { staff: StaffState; open: string }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<Show>('all');
  const adding = open === 'add';
  const office = staff.me.roles.includes('admin') || staff.me.roles.includes('money');
  const needle = find.trim().toLowerCase();
  const number = needle.replace(/\D/g, '').replace(/^0/, '');
  const due = staff.guests.filter(isDue);
  const inside = staff.guests.filter(isIn);
  const list = (show === 'due' ? due : show === 'in' ? inside : staff.guests)
    .filter((g) => !needle || g.name.toLowerCase().includes(needle) || g.code.toLowerCase() === needle || (number.length > 3 && g.phone.includes(number)) || g.stays.some((s) => s.label.toLowerCase().startsWith(needle)));
  const chosen = staff.guests.find((g) => g.id === open);
  const close = () => go('#/team/guests');
  const scanned = ({ kind, code }: Scanned) => {
    buzz();
    if (kind === 'place') { setFind(code); return close(); }
    const found = staff.guests.find((g) => g.code === code);
    if (found) go(`#/team/guests/${found.id}`);
    else { close(); say(t('That pass isn’t on this phone’s list yet. Check your internet and scan again.'), { bad: true }); }
  };
  return (
    <>
      <PageHead title={t('Bookings')} about={t('People who booked or ordered')}>
        {canScan() && <Button kind="light" onClick={() => go('#/team/guests/scan')}><Icon name="signs" />{t('Scan a pass')}</Button>}
        <Button onClick={() => go('#/team/guests/add')}><Icon name="addPerson" />{t('Book for someone')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find by name, phone, code or tent')} value={find} onValue={setFind} />
        <Filters label={t('Bookings')} value={show} onPick={setShow} options={[{ value: 'all', label: t('Everyone'), count: staff.guests.length }, { value: 'due', label: t('To check in'), count: due.length }, { value: 'in', label: t('Checked in'), count: inside.length }]} /></div>
      <DataView name="guests" rows={list} id={(g) => g.id} narrowed={!!needle || show !== 'all'} onOpen={(g) => go(`#/team/guests/${g.id}`)}
        empty={{ icon: 'guests', title: t('Nobody has booked yet'), text: t('People appear here when they book or order. You can also book for someone.'), children: <Button onClick={() => go('#/team/guests/add')}><Icon name="addPerson" />{t('Book for someone')}</Button> }} columns={[
          { label: t('Name'), spot: 'main', cell: (g) => <b>{g.name}</b>, sort: (g) => g.name },
          { label: t('Code'), spot: 'sub', cell: (g) => g.code, sort: (g) => g.code },
          ...(office ? [{ label: t('Phone'), cell: (g: StaffGuest) => <Phone number={g.phone} /> }] : []),
          { label: t('Booked'), spot: 'sub', cell: (g) => g.stays.length > 0 && <span class="stack">{g.stays.map((s) => <StayRow key={s.orderId} stay={s} guest={g} />)}</span>, sort: (g) => g.stays[0]?.label ?? '~' },
        ]} />
      {open === 'scan' && canScan() && <Scanner onClose={close} onCode={scanned} />}
      {adding && <PersonForm key="add" staff={staff} guest={null} onClose={close} />}
      {chosen && <GuestSheet key={chosen.id} guest={chosen} staff={staff} onClose={close} />}
    </>
  );
}
