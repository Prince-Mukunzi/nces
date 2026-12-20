import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { comesTo, orderRef, overlaps, shiftLabel, shiftNow, shiftStart, slotsLabel } from '../../shared/time.ts';
import type { Dish, EventInfo, Report, Role, StaffOrder, StaffState, TeamMember, Unit, UnitKind } from '../../shared/types.ts';
import { act, change, say } from './desk.ts';
import { statusOf, titleOf } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { DataView, Filters, SearchBox, Tag } from './list.tsx';
import { OrderMoney } from './money.tsx';
import { PageHead } from './shell.tsx';
import { now, send, store, useClock, uuid } from './store.ts';
import { Button, Chips, dishIcon, Empty, Field, go, Phone, rwf, Select, Sheet, shrink, Skeleton, Switch, when } from './ui.tsx';

const digits = (v: string) => v.replace(/\D/g, '');
const KINDS: [UnitKind, string][] = [['tent', 'Tents'], ['igitaka', 'Imitaka'], ['room', 'Rooms'], ['hall', 'Halls'], ['desk', 'Desks']];
const ROLES: [Role, string, string][] = [['usher', 'Volunteer', 'Delivers food and checks people in'], ['money', 'Desk and cashier', 'Checks payments and helps walk-ins'], ['care', 'Pastor', 'Sees who asked for a pastor'], ['admin', 'Admin', 'Changes everything, but never sees pastoral requests']];
const REPORTS: [string, string][] = [['attendance', 'Registration and attendance'], ['bookings', 'Booking records'], ['allocation', 'Retreat allocation list'], ['rooms', 'Room enquiry log'], ['sales', 'Sales'], ['payments', 'Payments'], ['deliveries', 'Deliveries'], ['care', 'Pastoral care'], ['desk', 'Enquiries and lost and found']];

export default function Admin({ section, item, staff }: { section: string; item: string; staff: StaffState }) {
  if (section === 'orders') return <Orders staff={staff} item={item} />;
  if (section === 'menu') return <Menu staff={staff} />;
  if (section === 'locations') return <Locations staff={staff} />;
  if (section === 'signs') return <Signs staff={staff} />;
  if (section === 'people') return <People staff={staff} />;
  if (section === 'reports') return <Reports key={item} item={item} />;
  if (section === 'event') return <EventPage staff={staff} />;
  return <Board staff={staff} />;
}

function slotIndexNow(event: EventInfo): number {
  const local = new Date(now() + 2 * 3_600_000).toISOString();
  const day = Math.round((Date.parse(local.slice(0, 10)) - Date.parse(event.firstDay)) / 86_400_000);
  return day * 2 + (local.slice(11, 16) >= event.midday ? 1 : 0);
}

function Board({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const [notice, setNotice] = useState(staff.event.notice);
  const { event, orders } = staff;
  const shift = shiftNow(event, now());
  const slot = Math.max(0, slotIndexNow(event));
  const inside = new Set(orders.filter((o) => o.stage === 'in' && o.status === 'paid').map((o) => o.unitId));
  const status = (u: Unit) => (inside.has(u.id) ? 'in' : u.busy.some((b) => overlaps(b, [slot, slot + 1])) ? 'busy' : 'free');
  const food = orders.filter((o) => o.kind === 'food' && o.status === 'paid');
  const guests = staff.guests.filter((g) => g.registered);
  const people = (list: typeof guests) => list.reduce((n, g) => n + g.people, 0);
  const shifts = Array.from({ length: event.shifts }, (_, i) => ({ shift: i + 1, people: people(guests.filter((g) => comesTo(event, g, i + 1))) }));
  const focus = shift ?? 1;
  const unsure = people(guests.filter((g) => !g.days.length && !g.shifts.length));
  const most = Math.max(1, ...shifts.map((s) => s.people));
  const tasks: [string, number, string, IconName][] = [['Payments to check', staff.payments.filter((p) => p.status === 'checking').length, 'payments', 'payments'], ['Orders needing help', orders.filter((o) => o.status === 'stuck').length, 'orders', 'alert'], ['Orders nobody took', food.filter((o) => o.stage === 'new').length, 'deliver', 'deliver'], ['Pastoral requests waiting', staff.careWaiting, 'orders', 'care']];
  const numbers: [string, number, string, IconName][] = [
    [t('Expected in total'), people(guests), t('{n} registrations', { n: guests.length }), 'guests'],
    [t(shift ? 'Expected this shift' : 'Expected in the first shift'), shifts[focus - 1]?.people ?? 0, shiftLabel(event, focus, lang()), 'clock'],
    [t('Here now'), people(staff.guests.filter((g) => g.arrived)), t('Checked in at the desk'), 'done'],
  ];
  return (
    <>
      <PageHead title={t('Today')} about={shift ? `${t('Shift')} ${shift}, ${shiftLabel(event, shift, lang())}` : now() < shiftStart(event, 1) ? `${t('Starts')} ${shiftLabel(event, 1, lang())}` : t('The event has ended.')}>
        <a class="btn main" href="#/team/guests/add"><Icon name="addPerson" />{t('Add a person')}</a></PageHead>
      <div class="numbers">{numbers.map(([label, n, about, icon]) => <div class="number" key={label}><span class="row between"><span>{label}</span><Icon name={icon} /></span><b>{n.toLocaleString('en-US')}</b><small>{about}</small></div>)}</div>
      <section class="stack"><h2>{t('Needs you')}</h2>{tasks.some(([, n]) => n > 0)
        ? <div class="tasks">{tasks.filter(([, n]) => n > 0).map(([label, n, to, icon]) => <a key={label} class="task" href={`#/team/${to}`}><Icon name={icon} /><b>{n}</b><span class="grow">{t(label)}</span><Icon name="next" /></a>)}</div>
        : <p class="calm"><Icon name="done" />{t('Nothing is waiting for you.')}</p>}</section>
      <section class="stack"><h2>{t('People expected in each shift')}</h2>
        {guests.length ? <><ol class="bars">{shifts.map((s) => <li key={s.shift} class={s.shift === shift ? 'now' : ''}><span><b>{s.shift}</b> {shiftLabel(event, s.shift, lang())}{s.shift === shift && <Tag tone="warm">{t('Now')}</Tag>}</span><i>{s.people > 0 && <u style={`width:${(s.people / most) * 100}%`} />}</i><b>{s.people}</b></li>)}</ol>
          <p class="muted">{t('People who only chose a day count in every shift of that day.')}{unsure > 0 && ` ${t('{n} more don’t know when they’ll come.', { n: unsure })}`}</p></>
          : <Empty icon="guests" title={t('Nobody has registered yet')} text={t('The numbers fill in as people register.')} />}</section>
      <section class="stack"><h2>{t('Food orders')}</h2><div class="stats">{([['Waiting', 'new'], ['Being prepared', 'accepted'], ['On its way', 'onway'], ['Delivered', 'delivered']] as const).map(([label, stage]) => <span key={stage}><b>{food.filter((o) => o.stage === stage).length}</b>{t(label)}</span>)}</div></section>
      {KINDS.slice(0, 3).map(([kind, label]) => {
        const units = staff.units.filter((u) => u.kind === kind);
        const free = units.filter((u) => u.open && status(u) === 'free').length;
        return units.length > 0 && <section class="stack" key={kind}><h2>{t(label)} <small>{t('{n} of {m} free', { n: free, m: units.length })}</small></h2><div class="board">{units.map((u) => {
          const state = status(u);
          return <span key={u.id} class={`spot ${u.open ? state : 'shut'}`}><b>{u.name}</b><small>{t(state === 'in' ? 'Here' : state === 'busy' ? 'Booked' : u.open ? 'Free' : 'Closed')}</small></span>;
        })}</div></section>;
      })}
      <form class="row wrap end-line" onSubmit={(e) => { e.preventDefault(); void change('PUT', '/notice', { notice }, { label: t('Tell everyone'), done: t(notice ? 'Everyone can see it now.' : 'Message removed.') }); }}>
        <span class="grow" style="min-width:min(100%,240px)"><Field label={t('Tell everyone')} maxLength={200} value={notice} onValue={setNotice} hint={t('Shows at the top of every guest’s home screen. Empty it to remove it.')} /></span><Button type="submit"><Icon name="megaphone" />{t('Send')}</Button></form>
    </>
  );
}

const orderTag = (o: StaffOrder) => (o.status === 'stuck' ? <Tag tone="bad">{t('Needs help')}</Tag> : <Tag tone={o.status === 'paid' ? 'good' : o.status === 'checking' ? 'warm' : o.status === 'unpaid' ? '' : 'off'}>{statusOf(o)}</Tag>);
type Show = 'all' | 'stuck' | 'unpaid' | 'checking' | 'paid' | 'ended';
const SHOWS: [Show, string][] = [['all', 'All'], ['stuck', 'Needs help'], ['checking', 'To check'], ['unpaid', 'Waiting for payment'], ['paid', 'Paid'], ['ended', 'Cancelled or expired']];
const fits = (o: StaffOrder, show: Show) => (show === 'all' ? o.status !== 'cancelled' && o.status !== 'expired' : show === 'ended' ? o.status === 'cancelled' || o.status === 'expired' : o.status === show);

function Orders({ staff, item }: { staff: StaffState; item: string }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<Show>('all');
  const admin = staff.me.roles.includes('admin');
  const needle = find.trim().toLowerCase();
  const list = staff.orders.filter((o) => fits(o, show) && (!needle || `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.code} ${o.place}`.toLowerCase().includes(needle))).sort((a, b) => Number(b.status === 'stuck') - Number(a.status === 'stuck'));
  const order = staff.orders.find((o) => o.id === item);
  const pastors = staff.team.filter((m) => m.active && m.roles.includes('care'));
  return (
    <>
      <PageHead title={t('Orders')} about={t('Food, tents, imitaka and rooms')} />
      {admin && staff.careTickets.length > 0 && <section class="stack"><h2>{t('Pastoral requests')}</h2><p class="muted">{t('Names and notes stay with the pastors.')}</p>
        <div class="grid">{staff.careTickets.map((c, i) => <div class="card stack" key={c.id}><span>{t('Request')} {i + 1}<br /><small>{c.helper || t('Waiting')}</small></span>
          <Select label={t('Give to a pastor')} hint={t('Give to a pastor')} value={c.staffId} onPick={(staffId) => void change('POST', `/care/${c.id}/assign`, { staffId }, { label: t('Give to a pastor'), done: t('Saved') })} groups={[{ options: pastors.map((m) => ({ value: m.id, label: m.name })) }]} /></div>)}</div></section>}
      <div class="tools"><SearchBox label={t('Find by order number, name or place')} value={find} onValue={setFind} />
        <Filters label={t('Orders')} value={show} onPick={setShow} options={SHOWS.map(([value, label]) => ({ value, label: t(label), count: staff.orders.filter((o) => fits(o, value)).length })).filter((o) => o.value === 'all' || o.value === show || o.count > 0)} /></div>
      <DataView name="orders" rows={list} id={(o) => o.id} narrowed={!!needle || show !== 'all'} urgent={(o) => o.status === 'stuck'} onOpen={(o) => go(`#/team/orders/${o.id}`)}
        empty={{ icon: 'orders', title: t('No orders yet'), text: t('Food orders and bookings appear here as soon as guests make them.') }} columns={[
          { label: t('Order'), spot: 'main', cell: (o) => <span class="row"><Glyph name={o.kind} /><span><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}</small></span></span>, sort: (o) => o.number },
          { label: t('Guest'), spot: 'sub', cell: (o) => o.guest, sort: (o) => o.guest },
          { label: t('Place'), cell: (o) => (o.slots && o.kind !== 'food' ? slotsLabel(staff.event, o.kind, o.slots, lang()) : o.place), sort: (o) => o.place },
          { label: t('When'), cell: (o) => when(o.createdAt), sort: (o) => o.createdAt },
          { label: t('Amount'), num: true, cell: (o) => <b>{rwf(o.total)}</b>, sort: (o) => o.total },
          { label: t('Status'), spot: 'side', cell: orderTag, sort: (o) => o.status },
        ]} />
      {order && <OrderSheet key={order.id} order={order} staff={staff} admin={admin} onClose={() => go('#/team/orders')} />}
    </>
  );
}

function DeliveryPhoto({ id }: { id: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    void fetch(`/api/staff/photo/${id}`, { headers: { authorization: `Bearer ${store.staffToken}` } }).then(async (r) => { if (r.ok) setSrc(url = URL.createObjectURL(await r.blob())); }).catch(() => undefined);
    return () => URL.revokeObjectURL(url);
  }, [id]);
  return src ? <img class="proof" src={src} alt={t('Delivery photo')} /> : <i class="proof bone" />;
}

function OrderSheet({ order, staff, admin, onClose }: { order: StaffOrder; staff: StaffState; admin: boolean; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const run = (path: string, body: object, done: string) => change('POST', `/orders/${order.id}/${path}`, body, { label: `${orderRef(order.number)}: ${done}`, done });
  const slots = order.slots;
  const ended = order.status === 'cancelled' || order.status === 'expired';
  const spare = slots && !ended ? staff.units.filter((u) => u.kind === order.kind && u.open && u.id !== order.unitId && !u.busy.some((b) => overlaps(b, slots))) : [];
  return (
    <Sheet title={orderRef(order.number)} onClose={onClose}>
      <div class="row between wrap"><span class="amount">{rwf(order.total)}</span>{orderTag(order)}</div>
      <dl class="facts"><dt>{t(order.kind === 'food' ? 'Order' : 'Booked')}</dt><dd><b>{titleOf(order)}</b></dd><dt>{t(order.kind === 'food' ? 'Place' : 'When')}</dt><dd>{slots && order.kind !== 'food' ? slotsLabel(staff.event, order.kind, slots, lang()) : order.place}</dd>
        <dt>{t('Guest')}</dt><dd><a href={`#/team/guests/${order.guestId}`}>{order.guest}</a></dd>{order.usher && <><dt>{t('Volunteer')}</dt><dd>{order.usher}</dd></>}<dt>{t('Asked')}</dt><dd>{when(order.createdAt)}</dd></dl>
      <Phone number={order.phone} />
      {order.status === 'stuck' && <p class="card yellow">{t('They paid after the hold ended and someone else has this place. Move them, or cancel and give the money back.')}</p>}
      <OrderMoney order={order} staff={staff} />
      {order.hasPhoto && <DeliveryPhoto id={order.id} />}
      {admin && order.kind !== 'food' && !ended && <div class="field"><span>{t('Move to')}</span><Select label={t('Move to')} hint={t('Choose a free one')} value={null} onPick={(unitId) => void run('move', { unitId }, t('Moved'))} groups={[{ codes: true, options: spare.map((u) => ({ value: u.id, label: u.name })) }]} /></div>}
      {admin && order.kind === 'food' && order.status === 'paid' && order.stage !== 'delivered' && <div class="field"><span>{t('Volunteer')}</span><Select label={t('Volunteer')} hint={t('Nobody yet')} value={order.usherId} onPick={(staffId) => void run('assign', { staffId }, t('Saved'))} groups={[{ options: staff.team.filter((m) => m.active && m.roles.includes('usher')).map((m) => ({ value: m.id, label: m.name })) }]} /></div>}
      {!ended && (sure ? <><p>{order.confirmed ? t('Give back {amount} yourself. The app doesn’t move money.', { amount: rwf(order.confirmed) }) : t('This frees the place for others.')}</p><Button kind="light" onClick={async () => { if (await run('cancel', {}, t('Cancelled'))) onClose(); }}>{t('Yes, cancel it')}</Button></> : <Button kind="text" onClick={() => setSure(true)}>{t('Cancel this order')}</Button>)}
    </Sheet>
  );
}

function Menu({ staff }: { staff: StaffState }) {
  const blank: Dish = { id: '', name: '', detail: '', price: 0, stock: null, open: true, sort: 0 };
  const [dish, setDish] = useState<Dish | null>(null);
  const [find, setFind] = useState('');
  const put = ({ id, sort: _sort, stock, ...body }: Dish, withStock: boolean, done?: string) => change('PUT', `/dishes/${id}`, withStock ? { ...body, stock } : body, { label: `${t('Menu')}: ${body.name}`, ...(done ? { done } : {}) });
  const save = async (e: Event) => {
    e.preventDefault();
    if (!dish) return;
    const before = staff.dishes.find((d) => d.id === dish.id);
    if (await put({ ...dish, id: dish.id || uuid() }, !before || before.stock !== dish.stock, t('Saved'))) setDish(null);
  };
  const remove = async (d: Dish) => { if (await change('DELETE', `/dishes/${d.id}`, {}, { label: `${t('Remove')}: ${d.name}`, done: t('{name} removed', { name: d.name }), undo: () => void put(d, true) })) setDish(null); };
  const add = () => setDish(blank);
  const list = staff.dishes.filter((d) => `${d.name} ${d.detail}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <PageHead title={t('Menu')} about={t('What guests can order')}><Button onClick={add}><Icon name="add" />{t('Add an item')}</Button></PageHead>
      {staff.dishes.length > 8 && <SearchBox label={t('Find an item')} value={find} onValue={setFind} />}
      <DataView name="menu" rows={list} id={(d) => d.id} narrowed={!!find.trim()} onOpen={setDish} empty={{ icon: 'menu', title: t('The menu is empty'), text: t('Add what the hotel can serve.'), children: <Button onClick={add}><Icon name="add" />{t('Add an item')}</Button> }} columns={[
        { label: t('Item'), spot: 'main', cell: (d) => <span class="row">{dishIcon(d.name)}<b>{d.name}</b></span>, sort: (d) => d.name },
        { label: t('Description'), cell: (d) => d.detail },
        { label: t('Price'), spot: 'sub', num: true, cell: (d) => rwf(d.price), sort: (d) => d.price },
        { label: t('How many are left'), spot: 'sub', num: true, cell: (d) => (d.stock === null ? t('No limit') : t('{n} left', { n: d.stock })), sort: (d) => d.stock ?? 1e9 },
        { label: t('On the menu'), spot: 'side', cell: (d) => <Switch on={d.open && d.stock !== 0} label={`${t('On the menu')}: ${d.name}`} text={t(d.open && d.stock !== 0 ? 'On the menu' : 'Sold out')} onFlip={(open) => void change('POST', `/dishes/${d.id}/open`, { open }, { label: `${d.name}: ${t(open ? 'On the menu' : 'Sold out')}` })} />, sort: (d) => Number(!d.open) },
      ]} />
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
  const [find, setFind] = useState('');
  const units = staff.units.filter((u) => u.kind === kind);
  const bookable = kind === 'tent' || kind === 'igitaka' || kind === 'room';
  const body = ({ id: _id, many: _many, busy: _busy, ...rest }: Draft & { busy?: unknown }) => rest;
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
      if (!await change('POST', '/units', { units: list }, { also: list[0]?.id ?? '', label: `${t('Locations')}: ${list[0]?.name} – ${list[many - 1]?.name}`, done: t('Saved') })) return;
    } else if (!await put(unit.id || uuid(), body(unit), t('Saved'))) return;
    setUnit(null);
  };
  const put = (id: string, unitBody: ReturnType<typeof body>, done?: string) => change('PUT', `/units/${id}`, unitBody, { label: `${t('Locations')}: ${unitBody.name}`, ...(done ? { done } : {}) });
  const remove = async (u: Draft) => { if (await change('DELETE', `/units/${u.id}`, {}, { label: `${t('Remove')}: ${u.name}`, done: t('{name} removed', { name: u.name }), undo: () => void put(u.id, body(u)) })) setUnit(null); };
  const upload = async (file: File | undefined) => {
    const image = file && await shrink(file, 1600, 900_000);
    if (!image) return say(t('That picture could not be opened. Try another one.'), { bad: true });
    await change('PUT', '/map', { image }, { label: t('Change the map'), done: t('Map saved') });
  };
  const set = (change: Partial<Draft>) => unit && setUnit({ ...unit, ...change });
  return (
    <>
      <PageHead title={t('Locations')} about={t('Tents, imitaka, rooms and shared places')}><label class="btn light file"><Icon name="map" />{t(staff.event.mapVersion ? 'Change the map' : 'Add a map')}<input type="file" accept="image/*" onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label><Button onClick={add}><Icon name="add" />{t('Add')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find a code or place')} value={find} onValue={setFind} /><Filters label={t('Locations')} value={kind} options={KINDS.map(([value, label]) => ({ value, label: t(label), count: staff.units.filter((u) => u.kind === value).length }))} onPick={setKind} /></div>
      <DataView name="locations" rows={units.filter((u) => `${u.name} ${u.label} ${u.direction}`.toLowerCase().includes(find.trim().toLowerCase()))} id={(u) => u.id} narrowed={!!find.trim() && units.length > 0} onOpen={(u) => setUnit({ ...u, many: '1' })}
        empty={{ icon: kind, title: t(kind === 'room' ? 'No rooms yet' : 'Nothing here yet.'), text: t(kind === 'room' ? 'Add the room numbers the hotel gives you. Guests can’t book a room until then.' : 'Add the first one, or many at once.'), children: <Button onClick={add}><Icon name="add" />{t('Add')}</Button> }} columns={[
          { label: t('Code'), spot: 'main', cell: (u) => <span class="row"><Glyph name={u.kind} /><b>{u.name}</b></span>, sort: (u) => u.name },
          ...(units.some((u) => u.label) ? [{ label: t('Description'), cell: (u: Unit) => t(u.label), sort: (u: Unit) => u.label }] : []),
          { label: t('How to get there'), spot: 'sub', cell: (u) => u.direction || <span class="muted">{t('No direction yet')}</span>, sort: (u) => u.direction },
          ...(bookable ? [
            ...(kind === 'room' ? [] : [{ label: t('Half day'), num: true, cell: (u: Unit) => (u.priceHalf === null ? '—' : rwf(u.priceHalf)), sort: (u: Unit) => u.priceHalf ?? 0 }]),
            { label: t(kind === 'room' ? 'Per night' : 'Full day'), num: true, spot: 'sub' as const, cell: (u: Unit) => rwf(u.priceFull), sort: (u: Unit) => u.priceFull },
            { label: t('Bookings'), num: true, cell: (u: Unit) => u.busy.length, sort: (u: Unit) => u.busy.length },
          ] : []),
          { label: t('Open'), spot: 'side', cell: (u) => <Switch on={u.open} label={`${t('Open')}: ${u.name}`} text={t(u.open ? 'Open' : 'Closed')} onFlip={(open) => void put(u.id, { ...body({ ...u, many: '' }), open })} />, sort: (u) => Number(!u.open) },
        ]} />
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
      <div class="stack noprint"><PageHead title={t('Print QR signs')} about={t('One A5 page for each code. Scanning it opens the food menu with the place filled in.')}><Button disabled={!units.length} onClick={() => print()}><Icon name="print" />{t('Print')} ({units.length})</Button></PageHead>{/^(localhost|127\.)/.test(location.hostname) && <p class="card yellow">{t('These signs open {site}. Print them only from the final address.', { site: location.origin })}</p>}
        <Filters label={t('Locations')} value={kind} options={[{ value: 'all' as const, label: t('All') }, ...KINDS.map(([value, label]) => ({ value, label: t(label) }))]} onPick={setKind} />{!units.length && <Empty icon="signs" title={t('No open places of this kind')} text={t('Add them under Locations first.')} />}</div>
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
    if (person.id) { if (await change('PUT', `/team/${id}`, body(person), { label: `${t('Team')}: ${person.name}`, done: t('Saved') })) setPerson(null); return; }
    if (await act('PUT', `/team/${id}`, body(person))) await makeLink(id, person.name, person.phone);
  };
  const remove = async (p: Draft) => { if (await change('DELETE', `/team/${p.id}`, {}, { label: `${t('Remove')}: ${p.name}`, done: t('{name} removed', { name: p.name }) })) setPerson(null); };
  const add = () => setPerson({ id: '', name: '', phone: '', roles: ['usher'], shifts: [], active: true });
  const message = invite ? `${invite.link}\nPIN: ${invite.pin}` : '';
  return (
    <>
      <PageHead title={t('Team')} about={t('Who can open these screens')}><Button onClick={add}><Icon name="addPerson" />{t('Give someone access')}</Button></PageHead>
      <DataView name="team" rows={staff.team} id={(m) => m.id} onOpen={setPerson} empty={{ icon: 'people', title: t('Nobody here yet'), children: <Button onClick={add}>{t('Give someone access')}</Button> }} columns={[
        { label: t('Name'), spot: 'main', cell: (m) => <b>{m.name}</b>, sort: (m) => m.name },
        { label: t('What can they do?'), spot: 'sub', cell: (m) => m.roles.map((role) => t(ROLES.find(([r]) => r === role)?.[1] ?? '')).join(', '), sort: (m) => m.roles.join() },
        { label: t('Shifts'), cell: (m) => (m.shifts.length ? m.shifts.join(', ') : t('Always')), sort: (m) => m.shifts.join() },
        { label: t('Phone'), cell: (m) => <Phone number={m.phone} /> },
        { label: t('Link'), spot: 'sub', cell: (m) => (m.joined ? <Tag tone="good">{t('Joined')}</Tag> : <Tag>{t('Hasn’t opened the link')}</Tag>), sort: (m) => Number(m.joined) },
        { label: t('Access'), spot: 'side', cell: (m) => <Switch on={m.active} label={`${t('Access')}: ${m.name}`} text={t(m.active ? 'On' : 'Off')} onFlip={(active) => void change('PUT', `/team/${m.id}`, body({ ...m, active }), { label: `${t('Access')}: ${m.name}` })} />, sort: (m) => Number(!m.active) },
      ]} />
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

const isGrouped = (table: Report) => table.columns[0] === 'Group';
const shown = (cell: string | number | undefined) => (typeof cell === 'number' ? cell.toLocaleString('en-US') : cell ?? '');

function Totals({ table }: { table: Report }) {
  const groups = [...new Set(table.rows.map((row) => String(row[0])))];
  const last = table.columns.length - 1;
  const scale = table.title === 'Sales' ? last : Math.min(3, last);
  return <div class="totals">{groups.map((group) => {
    const rows = table.rows.filter((row) => row[0] === group);
    const most = Math.max(1, ...rows.map((row) => Number(row[scale]) || 0));
    return <table class="total" key={group}><thead><tr><th>{group}</th>{table.columns.slice(2).map((c) => <th class="figure" key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i} class={row.slice(2).every((cell) => !cell) ? 'none' : ''}><td>{shown(row[1])}{rows.length > 1 && <i class="meter"><u style={`width:${((Number(row[scale]) || 0) / most) * 100}%`} /></i>}</td>{row.slice(2).map((cell, n) => <td class="figure" key={n} data-label={table.columns[n + 2]}>{shown(cell)}</td>)}</tr>)}</tbody></table>;
  })}</div>;
}

type Row = { id: string; cells: (string | number)[] };
const ROOM = 7;
const SPARE = ['Emergency contact', 'Screenshot', 'Checked by', 'Reason', 'Stage', 'Age group', 'Gender', 'Phone', 'Sent', 'Asked', 'Method', 'Due', 'Type', 'Days', 'Direction', 'Shifts'];

function extras(table: Report): Set<string> {
  const used = (n: number) => table.rows.some((row) => row[n] !== '');
  const hidden = new Set(table.columns.filter((_, n) => table.rows.length > 0 && !used(n)));
  for (const column of SPARE) if (table.columns.length - hidden.size > ROOM && table.columns.includes(column)) hidden.add(column);
  return hidden;
}

function ReportTable({ table, name }: { table: Report; name: string }) {
  const [find, setFind] = useState('');
  const [chosen, setChosen] = useState<Row | null>(null);
  const hidden = extras(table);
  const needle = find.trim().toLowerCase();
  const rows: Row[] = table.rows.map((cells, i) => ({ id: String(i), cells })).filter((row) => !needle || row.cells.join(' ').toLowerCase().includes(needle));
  const main = Math.max(0, table.columns.findIndex((c) => ['Name', 'Order', 'Item', 'Volunteer', 'Status'].includes(c)));
  const brief = table.columns.map((_, n) => n).filter((n) => n !== main && !hidden.has(table.columns[n] ?? '')).slice(0, 2);
  const numeric = table.columns.map((_, n) => table.rows.some((row) => typeof row[n] === 'number') && table.rows.every((row) => typeof row[n] === 'number' || row[n] === ''));
  return <>
    {table.rows.length > 12 && <div class="noprint"><SearchBox label={t('Find in this list')} value={find} onValue={setFind} /></div>}
    <DataView name={`report-${name}`} rows={rows} id={(row) => row.id} narrowed={!!needle} empty={{ icon: 'nothing', title: t('Nothing to show yet'), text: t('It fills in as things happen.') }}
      columns={table.columns.map((label, n) => ({ label, cell: (row: Row) => (n === main ? <b>{shown(row.cells[n])}</b> : shown(row.cells[n])), sort: (row: Row) => row.cells[n] ?? '', ...(numeric[n] ? { num: true } : {}), spot: n === main ? 'main' as const : hidden.has(label) ? 'extra' as const : brief.includes(n) ? 'sub' as const : undefined })).map(({ spot, ...column }) => (spot ? { ...column, spot } : column))} onOpen={setChosen} />
    {chosen && <Sheet title={String(shown(chosen.cells[main]) || table.title)} onClose={() => setChosen(null)}><dl class="facts">{table.columns.map((label, n) => n !== main && chosen.cells[n] !== '' && <Fragment key={label}><dt>{label}</dt><dd>{shown(chosen.cells[n])}</dd></Fragment>)}</dl></Sheet>}</>;
}

const REPORT_ICONS: Record<string, IconName> = { attendance: 'guests', bookings: 'tent', allocation: 'locations', rooms: 'room', sales: 'reports', payments: 'payments', deliveries: 'deliver', care: 'care', desk: 'log' };

function Reports({ item }: { item: string }) {
  const [tables, setTables] = useState<Report[] | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const title = REPORTS.find(([name]) => name === item)?.[1];
  const load = async () => {
    setFailed('');
    const reply = await send('GET', `/staff/reports/${item}`, store.staffToken);
    if (reply.ok) setTables((reply.data as { tables: Report[] }).tables);
    else setFailed(reply.message);
  };
  useEffect(() => { setTables(null); if (title) void load(); }, [item]);
  const excel = async () => {
    if (!tables) return;
    setBusy(true);
    try {
      const { default: write } = await import('write-excel-file/browser');
      await write(tables.map((table) => ({ sheet: table.title.slice(0, 31), data: [table.columns.map((value) => ({ value, fontWeight: 'bold' as const })), ...table.rows.map((row) => row.map((value) => ({ value })))], columns: table.columns.map((_, i) => ({ width: Math.min(44, Math.max(12, ...table.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))) })) }))).toFile(`${item}.xlsx`);
    } catch { say(t('That did not go through. Try again.'), { bad: true }); }
    setBusy(false);
  };
  if (!title) return <><PageHead title={t('Reports')} about={t('Open one to read, print or download it')} />
    <div class="grid reports">{REPORTS.map(([name, label]) => <a class="room" key={name} href={`#/team/reports/${name}`}><Glyph name={REPORT_ICONS[name] ?? 'reports'} /><b class="grow">{t(label)}</b><Icon name="next" /></a>)}</div></>;
  return (
    <>
      <a class="backlink noprint" href="#/team/reports"><Icon name="back" size={20} />{t('All reports')}</a>
      <PageHead title={t(title)}><Button kind="light" disabled={!tables} onClick={() => print()}><Icon name="print" />{t('Print or save as PDF')}</Button><Button disabled={!tables || busy} onClick={excel}><Icon name="download" />{t('Download Excel')}</Button></PageHead>
      {failed ? <Empty icon="offline" title={t('This report didn’t open')} text={t(failed)}><Button onClick={load}><Icon name="refresh" />{t('Try now')}</Button></Empty>
        : !tables ? <Skeleton rows={6} /> : tables.map((table, n) => <section class="stack" key={table.title}>{tables.length > 1 && <h2>{table.title}</h2>}{isGrouped(table) ? <Totals table={table} /> : <ReportTable table={table} name={`${item}-${n}`} />}</section>)}
    </>
  );
}

function EventPage({ staff }: { staff: StaffState }) {
  const [e, setE] = useState<EventInfo>(staff.event);
  const set = (change: Partial<EventInfo>) => setE({ ...e, ...change });
  const number = (label: string, key: 'days' | 'nights' | 'holdMinutes' | 'shifts' | 'shiftHours') => <Field label={t(label)} inputMode="numeric" value={String(e[key])} onValue={(v) => set({ [key]: Number(digits(v)) })} />;
  const text = (label: string, key: 'name' | 'motto' | 'church' | 'payCode' | 'payName' | 'payDial' | 'helpPhone', hint = '') => <Field label={t(label)} value={e[key]} onValue={(v) => set({ [key]: v })} hint={t(hint)} />;
  const clock = (label: string, key: 'dayStarts' | 'midday' | 'dayEnds') => <Field label={t(label)} type="time" value={e[key]} onValue={(v) => set({ [key]: v })} />;
  const save = async (event: Event) => { event.preventDefault(); const { notice: _n, mapVersion: _m, ...body } = e; await change('PUT', '/event', body, { label: t('Event'), done: t('Saved') }); };
  return (
    <form class="form" onSubmit={save}>
      <PageHead title={t('Event')} about={t('Name, dates, MoMo code and what guests can use')} />
      <div class="grid">{text('Name', 'name')}{text('Theme', 'motto')}{text('Church and service', 'church', 'A comma starts a second line on the home screen.')}<Field label={t('First day')} type="date" value={e.firstDay} onValue={(firstDay) => set({ firstDay })} />{number('Days', 'days')}{number('Nights for rooms', 'nights')}</div>
      <h2>{t('Times')}</h2><div class="grid">{clock('Day starts', 'dayStarts')}{clock('Afternoon starts', 'midday')}{clock('Day ends', 'dayEnds')}{number('Prayer shifts', 'shifts')}{number('Hours in a shift', 'shiftHours')}{number('Minutes to pay', 'holdMinutes')}</div>
      <h2>MoMo</h2><div class="grid">{text('MoMo Pay code', 'payCode')}{text('Account name', 'payName')}{text('What phones dial', 'payDial', '{code} and {amount} are filled in for each order.')}</div>
      <h2>{t('What guests can use')}</h2><div class="row wrap" style="gap:20px">{([['Order food', 'showFood'], ['Book a tent', 'showTent'], ['Get a room', 'showRoom'], ['Talk to a pastor', 'showCare']] as const).map(([label, key]) => <Switch key={key} on={e[key]} label={t(label)} text={t(label)} onFlip={(on) => set({ [key]: on })} />)}</div>
      <div><Button type="submit">{t('Save')}</Button></div>
    </form>
  );
}
