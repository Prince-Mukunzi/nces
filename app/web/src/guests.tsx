import { createPortal } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { orderRef } from '../../shared/time.ts';
import type { StaffGuest, StaffState } from '../../shared/types.ts';
import { book, change, say } from './desk.ts';
import { titleOf } from './guest.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DataView, Filters, SearchBox, Tag } from './list.tsx';
import { OrderMoney, owes, teamStatus, VolunteerPay } from './money.tsx';
import { Qr, qrText } from './pass.tsx';
import { canScan, Scanner, type Scanned } from './scan.tsx';
import { PageHead } from './shell.tsx';
import { Button, buzz, Field, go, KindGlyph, Phone, rwf, Sheet } from './ui.tsx';

function PersonForm({ guest, onClose }: { guest: StaffGuest; onClose: () => void }) {
  const [name, setName] = useState(guest.name);
  const [typed, setTyped] = useState(guest.phone);
  const [error, setError] = useState('');
  const save = async (e: Event) => {
    e.preventDefault();
    const phone = cleanPhone(typed);
    if (name.trim().length < 2) return setError(t('Write their name.'));
    if (typed.trim() && !phone) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    const body = { name: name.trim(), phone: phone ?? '' };
    if (await change('PUT', `/guests/${guest.id}`, body, { label: `${t('Guest')}: ${body.name}`, done: t('Saved') })) onClose();
  };
  return (
    <Sheet title={t('Change details')} onClose={onClose}>
      <form class="form" onSubmit={save} noValidate>
        <Field label={t('Full name')} value={name} onValue={(v) => { setName(v); setError(''); }} />
        <Field label={t('Phone (leave empty if they have none)')} type="tel" inputMode="tel" placeholder="078 123 4567" value={typed} onValue={(v) => { setTyped(v); setError(''); }} />
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit"><Icon name="tick" />{t('Save')}</Button>
      </form>
    </Sheet>
  );
}

export function Badge({ guest, onDone }: { guest: StaffGuest; onDone: () => void }) {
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
  const unpaid = orders.filter((o) => owes(o) && (o.status === 'unpaid' || o.status === 'checking'));
  const rest = orders.filter((o) => !unpaid.includes(o));
  const remove = async () => { if (await change('DELETE', `/guests/${guest.id}`, { all: true }, { label: `${t('Remove')}: ${guest.name}`, done: t('{name} removed', { name: guest.name }) })) onClose(); };
  if (editing) return <PersonForm guest={guest} onClose={() => setEditing(false)} />;
  return (
    <Sheet title={guest.name} onClose={onClose}>
      <div class="row wrap about">{guest.code ? <Tag>{guest.code}</Tag> : <small>{t('The code appears once this is sent.')}</small>}{office && <Phone number={guest.phone} />}{guest.addedBy && <small>{t('Added by')} {guest.addedBy}</small>}</div>
      {guest.stays.map((s) => <StayRow key={s.orderId} stay={s} name={guest.name} />)}
      {unpaid.map((o) => <details class="card" key={o.id} open={unpaid.length === 1}><summary><b>{t('{amount} to pay', { amount: rwf(o.total - o.confirmed) })}</b><br /><small>{titleOf(o)}</small></summary>
        {office ? <OrderMoney order={o} staff={staff} /> : <VolunteerPay order={o} guestId={guest.id} staff={staff} />}</details>)}
      {rest.length > 0 && <section class="stack"><h3>{t('Food and bookings')}</h3>{rest.slice(0, 6).map((o) => office
        ? <a class="room" key={o.id} href={`#/team/orders/${o.id}`}><KindGlyph kind={o.kind} /><span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}</small></span><small>{teamStatus(o)}</small></a>
        : <p key={o.id}>{titleOf(o)}, <small>{teamStatus(o)}</small></p>)}</section>}
      <Button kind={guest.stays.length || unpaid.length ? 'light' : 'main'} onClick={() => { onClose(); book({ who: guest.id }); }}><Icon name="add" />{t('Book something for them')}</Button>
      <div class="two"><Button kind="light" disabled={!guest.code} onClick={() => setPrinting(true)}><Icon name="print" />{t('Print their pass')}</Button>
        {(office || guest.addedBy === me.name) && <Button kind="light" onClick={() => setEditing(true)}><Icon name="edit" />{t('Change')}</Button>}</div>
      {me.roles.includes('admin') && (sure ? <><p>{t(orders.length ? 'This deletes them with their orders, bookings, payments and requests. It can’t be undone.' : 'This can’t be undone.')}</p><Button kind="light" onClick={remove}>{t('Yes, remove {name}', { name: guest.name })}</Button></> : <Button kind="text" onClick={() => setSure(true)}>{t('Remove from the list')}</Button>)}
      {printing && <Badge guest={guest} onDone={() => setPrinting(false)} />}
    </Sheet>
  );
}

export function StayRow({ stay, name }: { stay: Pick<StaffGuest['stays'][number], 'orderId' | 'label'> & { stage: string }; name: string }) {
  const move = (stage: string, done: string, undo?: () => void) => void change('POST', `/stays/${stay.orderId}`, { stage }, { label: `${name}: ${done}`, done, ...(undo ? { undo } : {}) });
  const next = stay.stage === 'new' ? 'in' : 'out';
  return <span class="row between stay"><small>{stay.label}</small>{stay.stage === 'out' ? <small>{t('Finished')}</small>
    : <Button kind={stay.stage === 'new' ? 'main' : 'light'} class="small" onClick={() => move(next, t(next === 'in' ? 'Checked in' : 'Finished'), () => move(stay.stage, t('Undone')))}>{t(stay.stage === 'new' ? 'Check in' : 'Leaving')}</Button>}</span>;
}

type Show = 'all' | 'pay' | 'due' | 'in';
const isDue = (g: StaffGuest) => g.stays.some((s) => s.stage === 'new');
const isIn = (g: StaffGuest) => g.stays.some((s) => s.stage === 'in');

export function Guests({ staff, open }: { staff: StaffState; open: string }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<Show>('all');
  const office = staff.me.roles.includes('admin') || staff.me.roles.includes('money');
  const needle = find.trim().toLowerCase();
  const number = needle.replace(/\D/g, '').replace(/^0/, '');
  const due = staff.guests.filter(isDue);
  const inside = staff.guests.filter(isIn);
  const toPay = new Map<string, number>();
  for (const o of staff.orders) if (o.status === 'unpaid') toPay.set(o.guestId, (toPay.get(o.guestId) ?? 0) + o.total - o.confirmed);
  const paying = staff.guests.filter((g) => toPay.has(g.id));
  const list = (show === 'pay' ? paying : show === 'due' ? due : show === 'in' ? inside : staff.guests)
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
      <PageHead title={t('Guests')} about={t('Everyone who booked or ordered. Find someone, check them in or book for them.')}>
        {canScan() && <Button kind="light" onClick={() => go('#/team/guests/scan')}><Icon name="signs" />{t('Scan a pass')}</Button>}
        <Button onClick={() => book({})}><Icon name="addPerson" />{t('Book for someone')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find by name, phone, code or tent')} value={find} onValue={setFind} />
        <Filters label={t('Guests')} value={show} onPick={setShow} options={[{ value: 'all', label: t('Everyone'), count: staff.guests.length }, ...(paying.length || show === 'pay' ? [{ value: 'pay' as Show, label: t('To pay'), count: paying.length }] : []), { value: 'due', label: t('To check in'), count: due.length }, { value: 'in', label: t('Checked in'), count: inside.length }]} /></div>
      <DataView name="guests" rows={list} id={(g) => g.id} narrowed={!!needle || show !== 'all'} onOpen={(g) => go(`#/team/guests/${g.id}`)}
        empty={{ icon: 'guests', title: t('Nobody has booked yet'), text: t('People appear here when they book or order. You can also book for someone.'), children: <Button onClick={() => book({})}><Icon name="addPerson" />{t('Book for someone')}</Button> }} columns={[
          { label: t('Name'), spot: 'main', cell: (g) => <b>{g.name}</b>, sort: (g) => g.name },
          { label: t('Code'), spot: 'sub', cell: (g) => g.code, sort: (g) => g.code },
          ...(office ? [{ label: t('Phone'), cell: (g: StaffGuest) => <Phone number={g.phone} /> }] : []),
          { label: t('To pay'), spot: 'side', cell: (g) => { const due = toPay.get(g.id); return due ? <Tag tone="warm">{t('{amount} to pay', { amount: rwf(due) })}</Tag> : null; }, sort: (g) => toPay.get(g.id) ?? 0 },
          { label: t('Booked'), spot: 'sub', cell: (g) => g.stays.length > 0 && <span class="stack">{g.stays.map((s) => <StayRow key={s.orderId} stay={s} name={g.name} />)}</span>, sort: (g) => g.stays[0]?.label ?? '~' },
        ]} />
      {open === 'scan' && canScan() && <Scanner onClose={close} onCode={scanned} />}
      {chosen && <GuestSheet key={chosen.id} guest={chosen} staff={staff} onClose={close} />}
    </>
  );
}
