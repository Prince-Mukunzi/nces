import { useEffect, useState } from 'preact/hooks';
import { orderRef, overlaps, shiftLabel, shiftNow, slotsLabel } from '../../shared/time.ts';
import type { Dish, EventInfo, Report, Role, StaffOrder, StaffState, TeamMember, Unit, UnitKind } from '../../shared/types.ts';
import { statusOf, titleOf } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { now, uuid } from './store.ts';
import { act, say } from './team.tsx';
import { Button, Chips, Field, icons, rwf, Sheet, shrink, Switch } from './ui.tsx';

const digits = (v: string) => v.replace(/\D/g, '');
const KINDS: [UnitKind, string][] = [['tent', 'Tents'], ['igitaka', 'Imitaka'], ['room', 'Rooms'], ['hall', 'Halls'], ['desk', 'Desks']];
const ROLES: [Role, string, string][] = [['usher', 'Volunteer', 'Delivers food and checks people in'], ['money', 'Desk and cashier', 'Checks payments and helps walk-ins'], ['care', 'Pastor', 'Sees who asked for a pastor'], ['admin', 'Admin', 'Changes everything, but never sees pastoral requests']];
const REPORTS: [string, string][] = [['attendance', 'Registration and attendance'], ['bookings', 'Booking records'], ['allocation', 'Retreat allocation list'], ['rooms', 'Room enquiry log'], ['sales', 'Sales'], ['payments', 'Payments'], ['deliveries', 'Deliveries'], ['care', 'Pastoral care'], ['desk', 'Enquiries and lost and found']];

export default function Admin({ section, staff }: { section: string; staff: StaffState }) {
  if (section === 'orders') return <Orders staff={staff} />;
  if (section === 'menu') return <Menu staff={staff} />;
  if (section === 'locations') return <Locations staff={staff} />;
  if (section === 'signs') return <Signs staff={staff} />;
  if (section === 'people') return <People staff={staff} />;
  if (section === 'reports') return <Reports />;
  if (section === 'event') return <EventPage staff={staff} />;
  return <Board staff={staff} />;
}

function slotIndexNow(event: EventInfo): number {
  const local = new Date(now() + 2 * 3_600_000).toISOString();
  const day = Math.round((Date.parse(local.slice(0, 10)) - Date.parse(event.firstDay)) / 86_400_000);
  return day * 2 + (local.slice(11, 16) >= event.midday ? 1 : 0);
}

function Board({ staff }: { staff: StaffState }) {
  const [notice, setNotice] = useState(staff.event.notice);
  const { event, orders } = staff;
  const shift = shiftNow(event, now());
  const slot = Math.max(0, slotIndexNow(event));
  const inside = new Set(orders.filter((o) => o.stage === 'in').map((o) => o.unitId));
  const status = (u: Unit) => (inside.has(u.id) ? 'in' : u.busy.some((b) => overlaps(b, [slot, slot + 1])) ? 'busy' : 'free');
  const food = orders.filter((o) => o.kind === 'food' && o.status === 'paid');
  const cards: [string, number, string][] = [['Payments to check', staff.payments.length, 'payments'], ['Orders needing help', orders.filter((o) => o.status === 'stuck').length, 'orders'], ['Orders nobody took', food.filter((o) => o.stage === 'new').length, 'deliver'], ['Pastoral requests waiting', staff.careWaiting, 'orders']];
  return (
    <>
      <div><h1>{event.name}</h1><p class="muted">{shift ? `${t('Shift')} ${shift}, ${shiftLabel(event, shift, lang())}` : `${t('Starts')} ${shiftLabel(event, 1, lang())}`}</p></div>
      <div class="grid four">{cards.map(([label, n, to]) => <a key={label} class={`card stat ${n ? 'yellow' : ''}`} href={`#/team/${to}`}><b>{n}</b>{t(label)}</a>)}</div>
      <section class="stack"><h2>{t('Food orders')}</h2><div class="stats">{([['Waiting', 'new'], ['Being prepared', 'accepted'], ['On its way', 'onway'], ['Delivered', 'delivered']] as const).map(([label, stage]) => <span key={stage}><b>{food.filter((o) => o.stage === stage).length}</b>{t(label)}</span>)}</div></section>
      {KINDS.slice(0, 3).map(([kind, label]) => {
        const units = staff.units.filter((u) => u.kind === kind);
        return units.length > 0 && <section class="stack" key={kind}><h2>{t(label)}</h2><div class="board">{units.map((u) => {
          const s = status(u);
          return <span key={u.id} class={`spot ${s}`}><b>{u.name}</b><small>{t(s === 'in' ? 'Here' : s === 'busy' ? 'Booked' : 'Free')}</small></span>;
        })}</div></section>;
      })}
      <form class="row wrap" onSubmit={async (e) => { e.preventDefault(); if (await act('PUT', '/notice', { notice })) say(t(notice ? 'Everyone can see it now.' : 'Message removed.')); }}>
        <span class="grow" style="min-width:240px"><Field label={t('Tell everyone')} maxLength={200} value={notice} onValue={setNotice} hint={t('Shows at the top of every guest’s home screen. Empty it to remove it.')} /></span><Button type="submit">{t('Send')}</Button></form>
    </>
  );
}

function Orders({ staff }: { staff: StaffState }) {
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const admin = staff.me.roles.includes('admin');
  const needle = find.trim().toLowerCase();
  const list = staff.orders.filter((o) => !needle || `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.code} ${o.place}`.toLowerCase().includes(needle)).sort((a, b) => Number(b.status === 'stuck') - Number(a.status === 'stuck'));
  const order = staff.orders.find((o) => o.id === open);
  const pastors = staff.team.filter((m) => m.active && m.roles.includes('care'));
  return (
    <>
      <h1>{t('Orders')}</h1>
      {admin && staff.careTickets.length > 0 && <section class="stack"><h2>{t('Pastoral requests')}</h2><p class="muted">{t('Names and notes stay with the pastors.')}</p>
        {staff.careTickets.map((c, i) => <label class="row between card" key={c.id}><span>{t('Request')} {i + 1}<br /><small>{c.helper || t('Waiting')}</small></span>
          <select aria-label={t('Give to a pastor')} value={c.staffId ?? ''} onChange={(e) => e.currentTarget.value && act('POST', `/care/${c.id}/assign`, { staffId: e.currentTarget.value })}><option value="">{t('Give to a pastor')}</option>{pastors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>)}</section>}
      <Field label={t('Find by order number, name or place')} type="search" value={find} onValue={setFind} />
      <div class="list">{list.slice(0, 80).map((o) => <button type="button" class="item plain" key={o.id} onClick={() => setOpen(o.id)}>{icons[o.kind]}<span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}, {o.guest}, {o.place}</small></span><span class={o.status === 'stuck' ? 'flag' : ''}>{o.status === 'stuck' ? t('Needs help') : statusOf(o)}</span></button>)}</div>
      {!list.length && <p>{t('Nothing here yet.')}</p>}
      {order && <OrderSheet key={order.id} order={order} staff={staff} admin={admin} onClose={() => setOpen(null)} />}
    </>
  );
}

function OrderSheet({ order, staff, admin, onClose }: { order: StaffOrder; staff: StaffState; admin: boolean; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const due = order.total - order.confirmed;
  const run = async (path: string, body: object, done: string) => { if (await act('POST', `/orders/${order.id}/${path}`, body)) { say(t(done)); onClose(); } };
  const slots = order.slots;
  const spare = slots ? staff.units.filter((u) => u.kind === order.kind && u.open && !u.busy.some((b) => overlaps(b, slots))) : [];
  return (
    <Sheet title={orderRef(order.number)} onClose={onClose}>
      <p><b>{titleOf(order)}</b>{slots && order.kind !== 'food' ? `, ${slotsLabel(staff.event, order.kind, slots, lang())}` : `, ${order.place}`}<br />{order.guest}, <a class="tel" href={`tel:${order.phone}`}>{order.phone}</a><br />{rwf(order.total)}, {statusOf(order)}</p>
      {order.status === 'stuck' && <p class="card yellow">{t('They paid after the hold ended and someone else has this place. Move them, or cancel and give the money back.')}</p>}
      {order.status === 'unpaid' && <Button onClick={() => run('cash', { id: uuid(), amount: due }, 'Recorded')}>{t('Received {amount} in cash', { amount: rwf(due) })}</Button>}
      {admin && order.kind !== 'food' && <label class="field"><span>{t('Move to')}</span><select value="" onChange={(e) => e.currentTarget.value && run('move', { unitId: e.currentTarget.value }, 'Moved')}><option value="">{t('Choose a free one')}</option>{spare.map((u) => <option key={u.id} value={u.id}>{u.name} {u.label}</option>)}</select></label>}
      {admin && order.kind === 'food' && order.status === 'paid' && order.stage !== 'delivered' && <label class="field"><span>{t('Volunteer')}</span><select value={order.usherId ?? ''} onChange={(e) => e.currentTarget.value && run('assign', { staffId: e.currentTarget.value }, 'Saved')}><option value="">{t('Nobody yet')}</option>{staff.team.filter((m) => m.active && m.roles.includes('usher')).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {sure ? <><p>{order.confirmed ? t('Give back {amount} yourself. The app doesn’t move money.', { amount: rwf(order.confirmed) }) : t('This frees the place for others.')}</p><Button kind="light" onClick={() => run('cancel', {}, 'Cancelled')}>{t('Yes, cancel it')}</Button></> : <Button kind="text" onClick={() => setSure(true)}>{t('Cancel this order')}</Button>}
    </Sheet>
  );
}

function Menu({ staff }: { staff: StaffState }) {
  const blank: Dish = { id: '', name: '', detail: '', price: 0, stock: null, open: true, sort: 0 };
  const [dish, setDish] = useState<Dish | null>(null);
  const put = ({ id, sort: _sort, ...body }: Dish) => act('PUT', `/dishes/${id}`, body);
  const save = async (e: Event) => { e.preventDefault(); if (dish && await put({ ...dish, id: dish.id || uuid() })) { setDish(null); say(t('Saved')); } };
  const remove = async (d: Dish) => { if (await act('DELETE', `/dishes/${d.id}`)) { setDish(null); say(t('{name} removed', { name: d.name }), { undo: () => void put(d) }); } };
  return (
    <>
      <div class="row between wrap"><h1>{t('Menu')}</h1><Button onClick={() => setDish(blank)}>{t('Add an item')}</Button></div>
      <div class="list">{staff.dishes.map((d) => <div class="item" key={d.id}><button type="button" class="plain grow" onClick={() => setDish(d)}><b>{d.name}</b><br /><small>{rwf(d.price)}{d.stock !== null && `, ${t('{n} left', { n: d.stock })}`}</small></button>
        <Switch on={d.open && d.stock !== 0} label={`${t('On the menu')}: ${d.name}`} text={t(d.open && d.stock !== 0 ? 'On the menu' : 'Sold out')} onFlip={(open) => put({ ...d, open, stock: open && d.stock === 0 ? null : d.stock })} /></div>)}</div>
      {dish && <Sheet title={t(dish.id ? 'Change item' : 'Add an item')} onClose={() => setDish(null)}><form class="form" onSubmit={save}>
        <Field label={t('Name')} value={dish.name} onValue={(name) => setDish({ ...dish, name })} /><Field label={t('What’s in it (optional)')} value={dish.detail} onValue={(detail) => setDish({ ...dish, detail })} />
        <div class="two"><Field label={t('Price in RWF')} inputMode="numeric" value={String(dish.price)} onValue={(v) => setDish({ ...dish, price: Number(digits(v)) })} /><Field label={t('How many are left')} inputMode="numeric" placeholder={t('No limit')} value={dish.stock === null ? '' : String(dish.stock)} onValue={(v) => setDish({ ...dish, stock: digits(v) ? Number(digits(v)) : null })} /></div>
        <Button type="submit" disabled={!dish.name.trim()}>{t('Save')}</Button>{dish.id && <Button kind="text" onClick={() => remove(dish)}>{t('Remove')}</Button>}</form></Sheet>}
    </>
  );
}

const ROOMS: [string, number, number][] = [['Single room', 1, 30000], ['Twin room', 2, 35000], ['Triple room', 3, 40000]];
type Draft = Omit<Unit, 'busy'> & { many: string };

function Locations({ staff }: { staff: StaffState }) {
  const [kind, setKind] = useState<UnitKind>('tent');
  const [unit, setUnit] = useState<Draft | null>(null);
  const units = staff.units.filter((u) => u.kind === kind);
  const bookable = kind === 'tent' || kind === 'igitaka' || kind === 'room';
  const body = ({ id: _id, many: _many, ...rest }: Draft) => rest;
  const add = () => {
    const last = units[units.length - 1];
    const prefix = { tent: 'T', igitaka: 'I', room: 'R', hall: 'H-', desk: 'DESK' }[kind];
    const next = kind === 'tent' || kind === 'igitaka' ? String(units.length + 1).padStart(2, '0') : kind === 'hall' ? String.fromCharCode(65 + units.filter((u) => u.name.startsWith('H-')).length) : '';
    setUnit({ id: '', kind, name: prefix + next, label: kind === 'room' ? ROOMS[0]?.[0] ?? '' : '', direction: '', sleeps: kind === 'room' ? 1 : last?.sleeps ?? 2, priceHalf: kind === 'room' || !bookable ? null : last?.priceHalf ?? 0, priceFull: kind === 'room' ? 30000 : last?.priceFull ?? 0, open: true, many: '1' });
  };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!unit) return;
    const many = Math.min(100, Number(unit.many) || 1);
    const match = /^(.*?)(\d+)$/.exec(unit.name.trim());
    if (!unit.id && many > 1) {
      if (!match) return say(t('End the first code with a number, like T21.'), { bad: true });
      const [, prefix = '', first = '1'] = match;
      const list = Array.from({ length: many }, (_, i) => ({ ...body(unit), id: uuid(), name: prefix + String(Number(first) + i).padStart(first.length, '0') }));
      if (!await act('POST', '/units', { units: list })) return;
    } else if (!await act('PUT', `/units/${unit.id || uuid()}`, body(unit))) return;
    setUnit(null);
    say(t('Saved'));
  };
  const remove = async (u: Draft) => { if (await act('DELETE', `/units/${u.id}`)) { setUnit(null); say(t('{name} removed', { name: u.name }), { undo: () => void act('PUT', `/units/${u.id}`, body(u)) }); } };
  const upload = async (file: File | undefined) => {
    const image = file && await shrink(file, 1600, 900_000);
    if (!image) return say(t('That picture could not be opened. Try another one.'), { bad: true });
    if (await act('PUT', '/map', { image })) say(t('Map saved'));
  };
  const set = (change: Partial<Draft>) => unit && setUnit({ ...unit, ...change });
  return (
    <>
      <div class="row between wrap"><h1>{t('Locations')}</h1><div class="row wrap"><a class="btn light" href="#/team/signs">{t('Print QR signs')}</a><label class="btn light file">{t(staff.event.mapVersion ? 'Change the map' : 'Add a map')}<input type="file" accept="image/*" onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label></div></div>
      <div class="row between wrap"><Chips label={t('Locations')} value={kind} options={KINDS.map(([value, label]) => ({ value, label: t(label) }))} onPick={setKind} /><Button onClick={add}>{t('Add')}</Button></div>
      {kind === 'room' && !units.length && <p class="card yellow">{t('Add the room numbers the hotel gives you. Guests can’t book a room until then.')}</p>}
      <div class="list">{units.map((u) => <div class="item" key={u.id}><button type="button" class="plain grow" onClick={() => setUnit({ ...u, many: '1' })}><b>{u.name}</b>{u.label && `, ${t(u.label)}`}<br /><small>{bookable && `${u.priceHalf === null ? '' : `${rwf(u.priceHalf)} / `}${rwf(u.priceFull)}. `}{u.direction || t('No direction yet')}</small></button>
        <Switch on={u.open} label={`${t('Open')}: ${u.name}`} text={t(u.open ? 'Open' : 'Closed')} onFlip={(open) => act('PUT', `/units/${u.id}`, { ...body({ ...u, many: '' }), open })} /></div>)}</div>
      {unit && <Sheet title={unit.id ? `${t('Change')} ${unit.name}` : t('Add')} onClose={() => setUnit(null)}><form class="form" onSubmit={save}>
        {kind === 'room' && <Chips label={t('Room type')} value={unit.label} options={ROOMS.map(([label]) => ({ value: label, label: t(label) }))} onPick={(label) => { const room = ROOMS.find((r) => r[0] === label); if (room) set({ label, sleeps: room[1], priceFull: room[2] }); }} />}
        <div class="two"><Field label={t(unit.id ? 'Code on the sign' : 'First code')} maxLength={12} value={unit.name} onValue={(name) => set({ name: name.toUpperCase() })} />
          {!unit.id ? <Field label={t('How many')} inputMode="numeric" value={unit.many} onValue={(v) => set({ many: digits(v) })} /> : <Field label={t('Sleeps')} inputMode="numeric" value={String(unit.sleeps)} onValue={(v) => set({ sleeps: Math.max(1, Number(digits(v))) })} />}</div>
        {kind !== 'room' && <Field label={t('Description (optional)')} value={unit.label} onValue={(label) => set({ label })} />}
        <Field label={t('How to get there')} placeholder={t('Garden, second row, left of the fountain')} value={unit.direction} onValue={(direction) => set({ direction })} />
        {bookable && <div class="two">{kind !== 'room' && <Field label={t('Half day')} inputMode="numeric" value={String(unit.priceHalf ?? 0)} onValue={(v) => set({ priceHalf: Number(digits(v)) })} />}<Field label={t(kind === 'room' ? 'Per night' : 'Full day')} inputMode="numeric" value={String(unit.priceFull)} onValue={(v) => set({ priceFull: Number(digits(v)) })} /></div>}
        <Button type="submit" disabled={!unit.name.trim()}>{t('Save')}</Button>{unit.id && <Button kind="text" onClick={() => remove(unit)}>{t('Remove')}</Button>}</form></Sheet>}
    </>
  );
}

function Signs({ staff }: { staff: StaffState }) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<UnitKind | 'all'>('all');
  const units = staff.units.filter((u) => u.open && (kind === 'all' || u.kind === kind));
  useEffect(() => {
    void import('qrcode-generator').then(({ default: make }) => setCodes(Object.fromEntries(staff.units.map((u) => {
      const code = make(0, 'Q');
      code.addData(`${location.origin}/#/at/${encodeURIComponent(u.name)}`);
      code.make();
      return [u.id, code.createDataURL(8, 0)];
    }))));
  }, [staff.units.map((u) => u.name).join()]);
  return (
    <>
      <style>{'@media print { @page { size: A5 portrait; margin: 8mm; } }'}</style>
      <div class="stack noprint"><h1>{t('Print QR signs')}</h1><p>{t('One A5 page for each code. Scanning it opens the food menu with the place filled in.')}</p><p class="card yellow">{t('These signs open {site}. Print them only from the final address.', { site: location.origin })}</p>
        <div class="row between wrap"><Chips label={t('Locations')} value={kind} options={[{ value: 'all' as const, label: t('All') }, ...KINDS.map(([value, label]) => ({ value, label: t(label) }))]} onPick={setKind} /><Button onClick={() => print()}>{t('Print')} ({units.length})</Button></div></div>
      <div class="signs">{units.map((u) => <section class="sign" key={u.id}><img src="/logo.png" alt="" width="90" /><b class="huge">{u.name}</b>{codes[u.id] && <img class="qr" src={codes[u.id]} alt={`QR ${u.name}`} />}<p><b>Saba amafunguro hano</b><br />Scan to order food here</p><small>{u.label}</small></section>)}</div>
    </>
  );
}

function People({ staff }: { staff: StaffState }) {
  type Draft = Pick<TeamMember, 'id' | 'name' | 'phone' | 'roles' | 'shifts' | 'active'>;
  const [person, setPerson] = useState<Draft | null>(null);
  const [invite, setInvite] = useState<{ name: string; phone: string; link: string; pin: string } | null>(null);
  const body = ({ name, phone, roles, shifts, active }: Draft) => ({ name, phone, roles, shifts, active });
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  const makeLink = async (id: string, name: string, phone: string) => {
    const made = await act('POST', `/team/${id}/invite`) as { link: string; pin: string } | null;
    if (made) { setPerson(null); setInvite({ name, phone, ...made }); }
  };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!person) return;
    if (!person.roles.length) return say(t('Choose what they can do.'), { bad: true });
    const id = person.id || uuid();
    if (!await act('PUT', `/team/${id}`, body(person))) return;
    if (person.id) { setPerson(null); say(t('Saved')); } else await makeLink(id, person.name, person.phone);
  };
  const remove = async (p: Draft) => { if (await act('DELETE', `/team/${p.id}`)) { setPerson(null); say(t('{name} removed', { name: p.name })); } };
  const message = invite ? `${invite.link}\nPIN: ${invite.pin}` : '';
  return (
    <>
      <div class="row between wrap"><h1>{t('Team')}</h1><Button onClick={() => setPerson({ id: '', name: '', phone: '', roles: ['usher'], shifts: [], active: true })}>{t('Give someone access')}</Button></div>
      <div class="list">{staff.team.map((m) => <div class="item" key={m.id}><button type="button" class="plain grow" onClick={() => setPerson(m)}><b>{m.name}</b><br /><small>{m.roles.map((r) => t(ROLES.find(([role]) => role === r)?.[1] ?? '')).join(', ')}{m.shifts.length > 0 && `, ${t('shift')} ${m.shifts.join(', ')}`}{!m.joined && `, ${t('hasn’t opened the link')}`}</small></button>
        <Switch on={m.active} label={`${t('Access')}: ${m.name}`} text={t(m.active ? 'On' : 'Off')} onFlip={(active) => act('PUT', `/team/${m.id}`, body({ ...m, active }))} /></div>)}</div>
      {person && <Sheet title={person.id ? person.name : t('Give someone access')} onClose={() => setPerson(null)}><form class="form" onSubmit={save}>
        <Field label={t('Name')} value={person.name} onValue={(name) => setPerson({ ...person, name })} /><Field label={t('Phone')} type="tel" inputMode="tel" value={person.phone} onValue={(phone) => setPerson({ ...person, phone })} />
        <h3>{t('What can they do?')}</h3><div class="stack">{ROLES.map(([role, label, about]) => <label class="check" key={role}><input type="checkbox" checked={person.roles.includes(role)} onChange={() => setPerson({ ...person, roles: toggle(person.roles, role) })} /><span>{t(label)}<br /><small>{t(about)}</small></span></label>)}</div>
        {person.roles.includes('usher') && <><h3>{t('Which shifts? None means always.')}</h3><Chips label={t('Shift')} value={person.shifts} options={Array.from({ length: staff.event.shifts }, (_, i) => ({ value: i + 1, label: `${i + 1}. ${shiftLabel(staff.event, i + 1, lang())}` }))} onPick={(n) => setPerson({ ...person, shifts: toggle(person.shifts, n).sort((a, b) => a - b) })} /></>}
        <Button type="submit" disabled={!person.name.trim()}>{t(person.id ? 'Save' : 'Give access')}</Button>
        {person.id && <Button kind="light" onClick={() => makeLink(person.id, person.name, person.phone)}>{t('Make a new link and PIN')}</Button>}{person.id && <Button kind="text" onClick={() => remove(person)}>{t('Remove')}</Button>}</form></Sheet>}
      {invite && <Sheet title={t('Send this to {name}', { name: invite.name })} onClose={() => setInvite(null)}><p>{t('It works once, on one phone. You won’t see the PIN again.')}</p><pre class="card">{message}</pre>
        <Button onClick={async () => { try { await navigator.clipboard.writeText(message); say(t('Copied')); } catch { say(t('Press and hold the text to copy it.'), { bad: true }); } }}>{t('Copy')}</Button><a class="btn light" href={`https://wa.me/${digits(invite.phone).replace(/^0/, '250')}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">{t('Send on WhatsApp')}</a></Sheet>}
    </>
  );
}

function Reports() {
  const [open, setOpen] = useState<{ name: string; title: string; tables: Report[] } | null>(null);
  const load = async (name: string, title: string) => { const data = await act('GET', `/reports/${name}`) as { tables: Report[] } | null; if (data) setOpen({ name, title, tables: data.tables }); };
  const excel = async () => {
    if (!open) return;
    const { default: write } = await import('write-excel-file/browser');
    await write(open.tables.map((table) => ({ sheet: table.title.slice(0, 31), data: [table.columns.map((value) => ({ value, fontWeight: 'bold' as const })), ...table.rows.map((row) => row.map((value) => ({ value })))], columns: table.columns.map((_, i) => ({ width: Math.min(44, Math.max(12, ...table.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))) })) }))).toFile(`${open.name}.xlsx`);
  };
  return (
    <>
      <h1 class={open ? 'noprint' : ''}>{t('Reports')}</h1>
      <div class="chips noprint">{REPORTS.map(([name, title]) => <button type="button" key={name} aria-pressed={open?.name === name} onClick={() => load(name, title)}>{t(title)}</button>)}</div>
      {open && <div class="row wrap noprint"><Button onClick={() => excel().catch(() => say(t('That did not go through. Try again.'), { bad: true }))}>{t('Download Excel')}</Button><Button kind="light" onClick={() => print()}>{t('Print or save as PDF')}</Button></div>}
      {open?.tables.map((table) => <section class="stack" key={table.title}><h2>{table.title}</h2><div class="scroll"><table><thead><tr>{table.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} class={typeof cell === 'number' ? 'n' : ''}>{typeof cell === 'number' ? cell.toLocaleString('en-US') : cell}</td>)}</tr>)}</tbody></table></div>{!table.rows.length && <p>{t('Nothing here yet.')}</p>}</section>)}
    </>
  );
}

function EventPage({ staff }: { staff: StaffState }) {
  const [e, setE] = useState<EventInfo>(staff.event);
  const set = (change: Partial<EventInfo>) => setE({ ...e, ...change });
  const number = (label: string, key: 'days' | 'nights' | 'holdMinutes' | 'shifts' | 'shiftHours') => <Field label={t(label)} inputMode="numeric" value={String(e[key])} onValue={(v) => set({ [key]: Number(digits(v)) })} />;
  const text = (label: string, key: 'name' | 'motto' | 'church' | 'payCode' | 'payName' | 'payDial' | 'helpPhone', hint = '') => <Field label={t(label)} value={e[key]} onValue={(v) => set({ [key]: v })} hint={t(hint)} />;
  const clock = (label: string, key: 'dayStarts' | 'midday' | 'dayEnds') => <Field label={t(label)} type="time" value={e[key]} onValue={(v) => set({ [key]: v })} />;
  const save = async (event: Event) => { event.preventDefault(); const { notice: _n, mapVersion: _m, ...body } = e; if (await act('PUT', '/event', body)) say(t('Saved')); };
  return (
    <form class="form" onSubmit={save}>
      <h1>{t('Event')}</h1>
      <div class="grid">{text('Name', 'name')}{text('Theme', 'motto')}{text('Church and service', 'church', 'A comma starts a second line on the home screen.')}<Field label={t('First day')} type="date" value={e.firstDay} onValue={(firstDay) => set({ firstDay })} />{number('Days', 'days')}{number('Nights for rooms', 'nights')}</div>
      <h2>{t('Times')}</h2><div class="grid">{clock('Day starts', 'dayStarts')}{clock('Afternoon starts', 'midday')}{clock('Day ends', 'dayEnds')}{number('Prayer shifts', 'shifts')}{number('Hours in a shift', 'shiftHours')}{number('Minutes to pay', 'holdMinutes')}</div>
      <h2>MoMo</h2><div class="grid">{text('MoMo Pay code', 'payCode')}{text('Account name', 'payName')}{text('What phones dial', 'payDial', '{code} and {amount} are filled in for each order.')}</div>
      <h2>{t('What guests can use')}</h2><div class="row wrap" style="gap:20px">{([['Order food', 'showFood'], ['Book a tent', 'showTent'], ['Get a room', 'showRoom'], ['Talk to a pastor', 'showCare']] as const).map(([label, key]) => <Switch key={key} on={e[key]} label={t(label)} text={t(label)} onFlip={(on) => set({ [key]: on })} />)}</div>
      <div><Button type="submit">{t('Save')}</Button></div>
    </form>
  );
}
