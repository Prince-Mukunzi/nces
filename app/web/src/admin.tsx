import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { forHotel, HOTEL, hotelOnly } from '../../shared/money.ts';
import { partsOf, SECTIONS } from '../../shared/menu.ts';
import { clockLabel, dateLabel, localTime, orderRef, overlaps, shiftStart, slotsLabel, staysLabel } from '../../shared/time.ts';
import type { Dish, EventInfo, Report, Slots, StaffOrder, StaffState, StayKind, Unit, UnitKind } from '../../shared/types.ts';
import { ClearPage } from './clear.tsx';
import { change, say } from './desk.ts';
import { noNumber, titleOf } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { StayRow } from './guests.tsx';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { DataView, Filters, SearchBox, Tag } from './list.tsx';
import { backOf, moneyNote, OrderMoney, partPaid, PaymentCard, PaymentSheet, RecordSheet, teamStatus, WithdrawSheet } from './money.tsx';
import { received, usesHotel } from './today.tsx';
import { People } from './people.tsx';
import { bookedIn } from './places.tsx';
import { RoomDesk, roomChoices } from './rooms.tsx';
import { PageHead } from './shell.tsx';
import { send, store, uuid } from './store.ts';
import { Button, Chips, dishIcon, Empty, Field, go, KindGlyph, kindTone, Phone, rwf, Select, Sheet, shrink, Skeleton, Switch, TimePick, when } from './ui.tsx';

const digits = (v: string) => v.replace(/\D/g, '');
const KINDS: [UnitKind, string][] = [['tent', 'Tents'], ['room', 'Rooms'], ['hall', 'Halls'], ['desk', 'Desks']];
const REPORTS: [string, string][] = [['summary', 'Report for church leaders'], ['bookings', 'Booking records'], ['allocation', 'Retreat allocation list'], ['rooms', 'Room enquiry log'], ['sales', 'Sales'], ['payments', 'Payments'], ['deliveries', 'Food orders'], ['care', 'Pastoral care']];

export default function Admin({ section, item, staff }: { section: string; item: string; staff: StaffState }) {
  if (section === 'orders') return <Orders staff={staff} item={item} />;
  if (section === 'menu') return <Menu staff={staff} />;
  if (section === 'rooms') return <Locations staff={staff} first="room" only />;
  if (section === 'locations') return <Locations key={item} staff={staff} first={item} />;
  if (section === 'clear') return <ClearPage staff={staff} />;
  if (section === 'signs') return <Signs staff={staff} />;
  if (section === 'people') return <People staff={staff} />;
  if (section === 'reports') return <Reports key={item} item={item} staff={staff} />;
  return <EventPage staff={staff} />;
}

const orderTag = (o: StaffOrder) => <Tag tone={o.status === 'stuck' ? 'bad' : o.status === 'paid' ? 'good' : o.status === 'checking' ? 'warm' : o.status === 'unpaid' ? '' : 'off'}>{teamStatus(o)}</Tag>;
type Show = 'check' | 'stuck' | 'all' | 'unpaid' | 'back' | 'paid' | 'refunded' | 'ended';
const SHOWS: [Show, string][] = [['check', 'To check'], ['stuck', 'Needs help'], ['all', 'All'], ['unpaid', 'Waiting for payment'], ['back', 'To give back'], ['paid', 'Paid'], ['refunded', 'Refunded'], ['ended', 'Cancelled or expired']];
const fits = (o: StaffOrder, show: Show) => (show === 'all' ? o.status !== 'cancelled' && o.status !== 'expired' : show === 'ended' ? o.status === 'cancelled' || o.status === 'expired' : show === 'back' ? backOf(o) > 0 : show === 'refunded' ? o.refunded > 0 : o.status === show);
const amountOf = (o: StaffOrder) => (backOf(o) > 0 ? t('{amount} to give back', { amount: rwf(backOf(o)) }) : partPaid(o) ? t('Paid {paid} of {total}', { paid: rwf(o.confirmed), total: rwf(o.total) }) : rwf(o.total));

function Orders({ staff, item }: { staff: StaffState; item: string }) {
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<Show | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [recording, setRecording] = useState(false);
  const admin = staff.me.roles.includes('admin');
  const needle = find.trim().toLowerCase();
  const ofHotel = (id: string) => staff.orders.some((o) => o.id === id && forHotel(o.kind));
  const opened = staff.payments.find((p) => p.id === item)?.orderId ?? item;
  const limited = hotelOnly(staff.me.roles);
  const hotel = limited || item === 'hotel' || ofHotel(opened);
  const checking = staff.payments.filter((p) => p.status === 'checking');
  const waiting = checking.filter((p) => ofHotel(p.orderId) === hotel).reverse();
  const orders = staff.orders.filter((o) => forHotel(o.kind) === hotel);
  const count = (show: Show) => (show === 'check' ? waiting.length : orders.filter((o) => fits(o, show)).length);
  const show = picked ?? (waiting.length ? 'check' : 'all');
  const list = orders.filter((o) => fits(o, show) && (!needle || `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.code} ${o.place} ${titleOf(o)}`.toLowerCase().includes(needle))).sort((a, b) => Number(b.status === 'stuck') - Number(a.status === 'stuck'));
  const order = staff.orders.find((o) => o.id === item);
  const payment = staff.payments.find((p) => p.id === item);
  const close = () => go(hotel ? '#/team/orders/hotel' : '#/team/orders');
  return (
    <>
      <PageHead title={t('Payments')}><Button onClick={() => setRecording(true)}><Icon name="payments" />{t('Record a payment')}</Button>{admin && staff.event.payInApp && !hotel && <Button kind="light" onClick={() => setWithdrawing(true)}><Icon name="cash" />{t('Withdraw')}</Button>}</PageHead>
      <div class="stat-grid sides">{(limited ? [true] : usesHotel(staff) ? [false, true] : [false]).map((side) => {
        const n = checking.filter((p) => ofHotel(p.orderId) === side).length;
        return <button type="button" class={`stat ${side === hotel ? 'on' : ''}`} key={String(side)} aria-pressed={side === hotel} onClick={() => { setPicked(null); go(side ? '#/team/orders/hotel' : '#/team/orders'); }}>
          <span class="row between"><b>{side ? HOTEL : t('Church')}</b><Icon name={side ? 'room' : 'payments'} /></span><span class="big">{rwf(received(staff, side))}</span><small>{n ? t('{n} to check', { n }) : t(side ? 'Rooms only' : staff.event.sellFood ? 'Tents and food' : 'Tents')}</small></button>;
      })}</div>
      {recording && <RecordSheet staff={staff} hotel={hotel} onClose={() => setRecording(false)} />}
      {withdrawing && <WithdrawSheet staff={staff} onClose={() => setWithdrawing(false)} />}
      <Filters label={t('Status')} value={show} onPick={setPicked} options={SHOWS.map(([value, label]) => ({ value, label: t(label), count: count(value) })).filter((o) => o.value === 'all' || o.value === show || o.count > 0)} />
      {show === 'check' ? waiting.length ? <div class="stack">{waiting.map((p) => <PaymentCard key={p.id} payment={p} staff={staff} />)}</div>
          : <Empty icon="done" title={t('All payments are checked.')} text={t('New ones appear here by themselves.')} />
        : <>
          <SearchBox label={t('Find by order number, name or place')} value={find} onValue={setFind} />
          <DataView name="orders" rows={list} id={(o) => o.id} narrowed={!!needle || show !== 'all'} urgent={(o) => o.status === 'stuck'} onOpen={(o) => go(`#/team/orders/${o.id}`)}
            empty={{ icon: 'orders', title: t('No orders yet'), text: t('Food orders and bookings appear here as soon as guests make them.') }} columns={[
              { label: t('Order'), spot: 'main', cell: (o) => <span class="row"><KindGlyph kind={o.kind} /><span><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}</small></span></span>, sort: (o) => o.number },
              { label: t('Guest'), spot: 'sub', cell: (o) => o.guest, sort: (o) => o.guest },
              { label: t('Where or when'), spot: 'sub', cell: (o) => (o.kind === 'food' ? o.place : staysLabel(staff.event, o, lang())), sort: (o) => o.place },
              { label: t('Amount'), num: true, cell: (o) => <b>{amountOf(o)}</b>, sort: (o) => o.total },
              { label: t('Checked by'), spot: 'sub', cell: (o) => moneyNote(o, staff), sort: (o) => moneyNote(o, staff) },
              { label: t('Status'), spot: 'side', cell: orderTag, sort: (o) => o.status },
            ]} /></>}
      {order && <OrderSheet key={order.id} order={order} staff={staff} admin={admin} onClose={close} />}
      {payment && (payment.status === 'checking' ? <Sheet title={rwf(payment.total)} onClose={close}><PaymentCard payment={payment} staff={staff} /></Sheet> : <PaymentSheet key={payment.id} staff={staff} payment={payment} onClose={close} />)}
    </>
  );
}

function OrderSheet({ order, staff, admin, onClose }: { order: StaffOrder; staff: StaffState; admin: boolean; onClose: () => void }) {
  const [sure, setSure] = useState<'' | 'cancel' | 'delete'>('');
  const [moving, setMoving] = useState<number | null>(null);
  const run = (path: string, body: object, done: string) => change('POST', `/orders/${order.id}/${path}`, body, { label: `${orderRef(order.number)}: ${done}`, done });
  const food = order.kind === 'food';
  const limited = hotelOnly(staff.me.roles);
  const ended = order.status === 'cancelled' || order.status === 'expired';
  const free = (u: Unit, slots: Slots) => u.kind === order.kind && u.open && !u.busy.some((b) => overlaps(b, slots)) && !order.stays.some((s) => s.unitId === u.id && overlaps(s.slots, slots));
  const remove = async () => { if (await change('DELETE', `/orders/${order.id}`, {}, { label: `${t('Delete')}: ${orderRef(order.number)}`, done: t('{name} removed', { name: orderRef(order.number) }) })) onClose(); };
  return (
    <Sheet title={orderRef(order.number)} onClose={onClose}>
      <div class={`kind-line ${kindTone(order.kind)}`}><Icon name={order.kind} />{t(food ? 'Food order' : 'Place booking')}</div>
      <div class="row between wrap"><span class="amount">{rwf(order.total)}</span>{orderTag(order)}</div>
      <dl class="facts"><dt>{t(food ? 'Order' : 'Booked')}</dt><dd><b>{titleOf(order)}</b></dd><dt>{t(food ? 'Collect at' : 'For when')}</dt><dd>{food ? partsOf(order.lines).map(({ section, lines }) => <div key={section.key}>{t(section.title)}: {t(section.collect)}{lines.every((l) => l.given) && `, ${t('Given out')}`}</div>) : staysLabel(staff.event, order, lang())}</dd>
        <dt>{t('Guest')}</dt><dd>{limited ? order.guest : <a href={`#/team/guests/${order.guestId}`}>{order.guest}</a>}</dd>{order.usher && <><dt>{t('Volunteer')}</dt><dd>{order.usher}</dd></>}<dt>{t('Asked')}</dt><dd>{when(order.createdAt)}</dd></dl>
      <Phone number={order.phone} />
      {order.status === 'stuck' && <p class="card yellow">{t(order.stays.length > 1 ? 'They paid after the hold ended and someone else has at least one of these places. Move those, or cancel and give the money back.' : 'They paid after the hold ended and someone else has this place. Move them, or cancel and give the money back.')}</p>}
      <OrderMoney order={order} staff={staff} />
      {limited && order.status === 'paid' && <StayRow stay={{ orderId: order.id, label: t(order.stage === 'new' ? 'Not here yet' : order.stage === 'out' ? 'Left' : 'Checked in'), stage: order.stage }} name={order.guest} />}
      {(admin || limited) && !food && !ended && <section class="stack"><h3>{t(noNumber(order) ? 'Give a room number' : 'Move to another place')}</h3>
        {order.stays.map((s) => {
          const lost = order.status === 'stuck' && !s.held && !!staff.units.find((u) => u.id === s.unitId)?.busy.some((b) => overlaps(b, s.slots));
          const open = moving === s.id || order.stays.length === 1;
          return <div class="stack" key={s.id}>
            {order.stays.length > 1 && <div class="row between"><span><b>{s.unitId ? s.unit : t(s.unit)}</b><br /><small>{s.unitId && s.type && `${t(s.type)}, `}{slotsLabel(staff.event, order.kind as StayKind, s.slots, lang())}</small></span>{lost && <Tag tone="bad">{t('Taken')}</Tag>}{!open && <Button kind="light" class="small" onClick={() => setMoving(s.id)}>{t('Move')}</Button>}</div>}
            {open && <Select label={`${t('Move to another place')}: ${s.unit}`} hint={t('Choose a free one')} value={null} onPick={(unitId) => { setMoving(null); void run('move', { unitId, stayId: s.id }, t('Moved')); }} groups={order.kind !== 'room' ? [{ codes: true, options: staff.units.filter((u) => free(u, s.slots)).map((u) => ({ value: u.id, label: u.name })) }] : roomChoices(s, staff.units.filter((u) => free(u, s.slots)))} />}
          </div>;
        })}</section>}
      {sure === 'cancel' ? <><p>{t('This frees the place for others.')}</p><Button kind="light" onClick={async () => { if (await run('cancel', {}, t('Cancelled'))) onClose(); }}>{t('Yes, cancel it')}</Button></>
        : sure === 'delete' ? <><p>{t('This deletes the order and its payments from every list and report. It can’t be undone.')}</p><Button kind="light" onClick={remove}>{t('Yes, delete it')}</Button></>
        : <div class="row wrap">{!limited && !ended && !order.confirmed && <Button kind="text" onClick={() => setSure('cancel')}>{t('Cancel this order')}</Button>}{admin && <Button kind="text" onClick={() => setSure('delete')}>{t('Delete')}</Button>}</div>}
    </Sheet>
  );
}

function Menu({ staff }: { staff: StaffState }) {
  const blank: Dish = { id: '', name: '', detail: '', price: 0, stock: null, open: true, sort: 0, section: 'snacks', choices: [] };
  const [dish, setDish] = useState<Dish | null>(null);
  const [find, setFind] = useState('');
  const put = ({ id, sort: _sort, stock, ...body }: Dish, withStock: boolean, done?: string) => change('PUT', `/dishes/${id}`, withStock ? { ...body, stock } : body, { label: `${t('Menu')}: ${body.name}`, ...(done ? { done } : {}) });
  const save = async (e: Event) => {
    e.preventDefault();
    if (!dish) return;
    const before = staff.dishes.find((d) => d.id === dish.id);
    if (await put({ ...dish, id: dish.id || uuid(), choices: dish.choices.map((c) => c.trim()).filter(Boolean) }, !before || before.stock !== dish.stock, t('Saved'))) setDish(null);
  };
  const remove = async (d: Dish) => { if (await change('DELETE', `/dishes/${d.id}`, {}, { label: `${t('Remove')}: ${d.name}`, done: t('{name} removed', { name: d.name }), undo: () => void put(d, true) })) setDish(null); };
  const add = () => setDish(blank);
  const list = staff.dishes.filter((d) => `${d.name} ${d.detail}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <PageHead title={t('Menu')} about={t('What guests see')}><Button onClick={add}><Icon name="add" />{t('Add an item')}</Button></PageHead>
      {staff.dishes.length > 8 && <SearchBox label={t('Find an item')} value={find} onValue={setFind} />}
      <DataView name="menu" rows={list} id={(d) => d.id} narrowed={!!find.trim()} onOpen={setDish} empty={{ icon: 'menu', title: t('The menu is empty'), text: t('Add what the hotel can serve.'), children: <Button onClick={add}><Icon name="add" />{t('Add an item')}</Button> }} columns={[
        { label: t('Item'), spot: 'main', cell: (d) => <span class="row">{dishIcon(d.name)}<b>{d.name}</b></span>, sort: (d) => d.name },
        { label: t('Section'), spot: 'sub', cell: (d) => t(SECTIONS.find((s) => s.key === d.section)?.title ?? ''), sort: (d) => SECTIONS.findIndex((s) => s.key === d.section) },
        { label: t('Description'), cell: (d) => d.detail },
        { label: t('Price'), spot: 'sub', num: true, cell: (d) => rwf(d.price), sort: (d) => d.price },
        { label: t('How many are left'), spot: 'sub', num: true, cell: (d) => (d.stock === null ? t('No limit') : t('{n} left', { n: d.stock })), sort: (d) => d.stock ?? 1e9 },
        { label: t('On the menu'), spot: 'side', cell: (d) => <Switch on={d.open && d.stock !== 0} label={`${t('On the menu')}: ${d.name}`} text={t(d.open && d.stock !== 0 ? 'On the menu' : 'Sold out')} onFlip={(open) => void change('POST', `/dishes/${d.id}/open`, { open }, { label: `${d.name}: ${t(open ? 'On the menu' : 'Sold out')}` })} />, sort: (d) => Number(!d.open) },
      ]} />
      {dish && <Sheet title={t(dish.id ? 'Change item' : 'Add an item')} onClose={() => setDish(null)}><form class="form" onSubmit={save}>
        <Chips label={t('Section')} value={dish.section} options={SECTIONS.map((s) => ({ value: s.key, label: t(s.title) }))} onPick={(section) => setDish({ ...dish, section })} />
        <Field label={t('Name')} value={dish.name} onValue={(name) => setDish({ ...dish, name })} /><Field label={t('What’s in it (optional)')} value={dish.detail} onValue={(detail) => setDish({ ...dish, detail })} />
        <Field label={t('Choices, with commas between them (optional)')} value={dish.choices.join(',')} onValue={(v) => setDish({ ...dish, choices: v ? v.split(',') : [] })} />
        <div class="two"><Field label={t('Price in RWF')} inputMode="numeric" value={String(dish.price)} onValue={(v) => setDish({ ...dish, price: Number(digits(v)) })} /><Field label={t('How many are left')} inputMode="numeric" placeholder={t('No limit')} value={dish.stock === null ? '' : String(dish.stock)} onValue={(v) => setDish({ ...dish, stock: digits(v) ? Number(digits(v)) : null })} /></div>
        <Button type="submit" disabled={!dish.name.trim()}>{t('Save')}</Button>{dish.id && <Button kind="text" onClick={() => remove(dish)}>{t('Remove')}</Button>}</form></Sheet>}
    </>
  );
}

type Draft = Omit<Unit, 'busy'> & { many: string };

/** `only` keeps hotel staff to rooms, without prices or how many there are. */
function Locations({ staff, first, only = false }: { staff: StaffState; first: string; only?: boolean }) {
  const [kind, setKind] = useState<UnitKind>(first === 'room' ? 'room' : 'tent');
  const [unit, setUnit] = useState<Draft | null>(null);
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | 'booked' | 'free' | 'closed'>('all');
  const units = staff.units.filter((u) => u.kind === kind);
  const guestsOf = new Map(units.map((u) => [u.id, kind === 'room' ? bookedIn(staff, (s) => s.unitId === u.id) : []]));
  const has = (u: Unit) => guestsOf.get(u.id) ?? [];
  const stateOf = (u: Unit) => (has(u).length ? 'booked' : u.open ? 'free' : 'closed');
  const roomStates = ([['all', 'All'], ['booked', 'Booked'], ['free', 'Free'], ['closed', 'Closed']] as const)
    .map(([value, label]) => ({ value, label: t(label), count: value === 'all' ? units.length : units.filter((u) => stateOf(u) === value).length }));
  const needle = find.trim().toLowerCase();
  const list = units.filter((u) => (kind !== 'room' || show === 'all' || stateOf(u) === show)
    && `${u.name} ${u.label} ${t(u.label)} ${u.direction} ${has(u).map((b) => `${b.order.guest} ${b.order.phone}`).join(' ')}`.toLowerCase().includes(needle));
  const bookable = kind === 'tent' || kind === 'igitaka' || kind === 'room';
  const body = ({ id: _id, many: _many, busy: _busy, ...rest }: Draft & { busy?: unknown }) => rest;
  const add = () => {
    const last = units[units.length - 1];
    const prefix = { tent: 'T', igitaka: 'U', room: 'R', hall: 'H-', desk: 'DESK' }[kind];
    const next = kind === 'tent' || kind === 'igitaka' ? String(units.length + 1).padStart(2, '0') : kind === 'hall' ? String.fromCharCode(65 + units.filter((u) => u.name.startsWith('H-')).length) : '';
    setUnit({ id: '', kind, name: prefix + next, label: kind === 'room' ? staff.roomTypes[0]?.name ?? '' : '', direction: '', sleeps: kind === 'room' ? 1 : last?.sleeps ?? 2, priceHalf: kind === 'room' || !bookable ? null : last?.priceHalf ?? 0, priceFull: kind === 'room' ? staff.roomTypes[0]?.price ?? 0 : last?.priceFull ?? 0, open: true, many: '1' });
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
      if (!await change('POST', '/units', { units: list }, { also: list[0]?.id ?? '', label: `${t('Places')}: ${list[0]?.name} – ${list[many - 1]?.name}`, done: t('Saved') })) return;
    } else if (!await put(unit.id || uuid(), body(unit), t('Saved'))) return;
    setUnit(null);
  };
  const put = (id: string, unitBody: ReturnType<typeof body>, done?: string) => change('PUT', `/units/${id}`, unitBody, { label: `${t('Places')}: ${unitBody.name}`, ...(done ? { done } : {}) });
  const remove = async (u: Draft) => { if (await change('DELETE', `/units/${u.id}`, {}, { label: `${t('Remove')}: ${u.name}`, done: t('{name} removed', { name: u.name }), undo: () => void put(u.id, body(u)) })) setUnit(null); };
  const upload = async (file: File | undefined) => {
    const image = file && await shrink(file, 1600, 900_000);
    if (!image) return say(t('That picture could not be opened. Try another one.'), { bad: true });
    await change('PUT', '/map', { image }, { label: t('Change the map'), done: t('Map saved') });
  };
  const set = (change: Partial<Draft>) => unit && setUnit({ ...unit, ...change });
  return (
    <>
      <PageHead title={t(only ? 'Rooms' : 'Places')} about={t(only ? 'Room numbers and who gets them' : 'Tents, rooms and shared places')}>{!only && <label class="btn light file"><Icon name="map" />{t(staff.event.mapVersion ? 'Change the map' : 'Add a map')}<input type="file" accept="image/*" onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label>}<Button onClick={add}><Icon name="add" />{t('Add')}</Button></PageHead>
      <div class="tools"><SearchBox label={t('Find a code or place')} value={find} onValue={setFind} />{!only && <Filters label={t('Places')} value={kind} options={KINDS.map(([value, label]) => ({ value, label: t(label), count: staff.units.filter((u) => u.kind === value).length }))} onPick={setKind} />}</div>
      {kind === 'room' && <RoomDesk staff={staff} freeFor={(s) => units.filter((u) => u.open && !u.busy.some((b) => overlaps(b, s.slots)))} />}
      {kind === 'room' && units.length > 0 && <Filters label={t('Rooms')} value={show} options={roomStates} onPick={setShow} />}
      <DataView name="locations" rows={list} id={(u) => u.id} narrowed={list.length < units.length} onOpen={(u) => setUnit({ ...u, many: '1' })}
        empty={{ icon: kind, title: t(kind === 'room' ? 'No rooms yet' : 'Nothing here yet.'), text: t(kind === 'room' ? 'Guests already book by room type. Add the room numbers when the hotel gives them, then give each booking its room.' : 'Add the first one, or many at once.'), children: <Button onClick={add}><Icon name="add" />{t('Add')}</Button> }} columns={[
          { label: t('Code'), spot: 'main', cell: (u) => <span class="row"><Glyph name={u.kind} /><b>{u.name}</b></span>, sort: (u) => u.name },
          ...(units.some((u) => u.label) ? [{ label: t(kind === 'room' ? 'Room type' : 'Description'), ...(kind === 'room' ? { spot: 'sub' as const } : {}), cell: (u: Unit) => t(u.label), sort: (u: Unit) => u.label }] : []),
          ...(kind === 'room' ? [{ label: t('Guest'), spot: 'sub' as const, cell: (u: Unit) => (has(u).length
            ? has(u).map(({ order, stay }) => <a class="booked-by" key={stay.id} href={`#/team/orders/${order.id}`}><b>{order.guest}</b>, {teamStatus(order)}<br />{slotsLabel(staff.event, 'room', stay.slots, lang())}</a>) : null), sort: (u: Unit) => has(u)[0]?.order.guest ?? '~' }] : []),
          ...(kind !== 'room' || units.some((u) => u.direction) ? [{ label: t('How to get there'), spot: 'sub' as const, cell: (u: Unit) => u.direction || (kind === 'room' ? null : <span class="muted">{t('No direction yet')}</span>), sort: (u: Unit) => u.direction }] : []),
          ...(bookable ? [
            ...(kind === 'room' ? [] : [{ label: t('Half day'), num: true, cell: (u: Unit) => (u.priceHalf === null ? '—' : rwf(u.priceHalf)), sort: (u: Unit) => u.priceHalf ?? 0 }]),
            { label: t(kind === 'room' ? 'Per night' : 'Full day'), num: true, spot: 'sub' as const, cell: (u: Unit) => rwf(u.priceFull), sort: (u: Unit) => u.priceFull },
            ...(kind === 'room' ? [] : [{ label: t('Bookings'), num: true, cell: (u: Unit) => u.busy.length, sort: (u: Unit) => u.busy.length }]),
          ] : []),
          { label: t('Open'), spot: 'side', cell: (u) => <Switch on={u.open} label={`${t('Open')}: ${u.name}`} text={t(!u.open ? 'Closed' : kind !== 'room' ? 'Open' : has(u).length ? 'Booked' : 'Free')} onFlip={(open) => void put(u.id, { ...body({ ...u, many: '' }), open })} />, sort: (u) => Number(!u.open) },
        ]} />
      {unit && <Sheet title={unit.id ? `${t('Change')} ${unit.name}` : t('Add')} onClose={() => setUnit(null)}><form class="form" onSubmit={save}>
        {kind === 'room' && <Chips label={t('Room type')} value={unit.label} options={staff.roomTypes.map((r) => ({ value: r.name, label: t(r.name) }))} onPick={(label) => { const room = staff.roomTypes.find((r) => r.name === label); if (room) set({ label, sleeps: room.sleeps, priceFull: room.price }); }} />}
        <div class="two"><Field label={t(unit.id ? 'Code on the sign' : 'First code')} maxLength={12} value={unit.name} onValue={(name) => set({ name: name.toUpperCase() })} />
          {!unit.id ? <Field label={t('How many')} inputMode="numeric" value={unit.many} onValue={(v) => set({ many: digits(v) })} /> : <Field label={t('Sleeps')} inputMode="numeric" value={String(unit.sleeps)} onValue={(v) => set({ sleeps: Math.max(1, Number(digits(v))) })} />}</div>
        {kind !== 'room' && <Field label={t('Description (optional)')} value={unit.label} onValue={(label) => set({ label })} />}
        <Field label={t('How to get there')} placeholder={t('Garden, second row, left of the fountain')} value={unit.direction} onValue={(direction) => set({ direction })} />
        {bookable && kind !== 'room' && <div class="two"><Field label={t('Half day')} inputMode="numeric" value={String(unit.priceHalf ?? 0)} onValue={(v) => set({ priceHalf: Number(digits(v)) })} /><Field label={t('Full day')} inputMode="numeric" value={String(unit.priceFull)} onValue={(v) => set({ priceFull: Number(digits(v)) })} /></div>}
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
        <Filters label={t('Places')} value={kind} options={[{ value: 'all' as const, label: t('All') }, ...KINDS.map(([value, label]) => ({ value, label: t(label) }))]} onPick={setKind} />{!units.length && <Empty icon="signs" title={t('No open places of this kind')} text={t('Add them under Places first.')} />}</div>
      <div class="signs">{units.map((u) => <section class="sign" key={u.id}><img src="/logo.png" alt="" width="90" /><b class="huge">{u.name}</b>{codes[u.id] && <img class="qr" src={codes[u.id]} alt={`QR ${u.name}`} />}<p><b>Saba amafunguro hano</b><br />Scan to order food here</p><small>{u.label}</small></section>)}</div>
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
    const bars = table.title === 'Sales' && rows.length > 1;
    const used = table.columns.map((_, n) => n).filter((n) => n > 1 && rows.some((row) => row[n] !== ''));
    return <table class="total" key={group}><thead><tr><th>{group}</th>{used.map((n) => <th class="figure" key={n}>{table.columns[n]}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i} class={row.slice(2).every((cell) => !cell) && row.includes(0) ? 'none' : ''}><td>{shown(row[1])}{bars && <i class="meter"><u style={`width:${((Number(row[scale]) || 0) / most) * 100}%`} /></i>}</td>{used.map((n) => <td class="figure" key={n} data-label={row[n] === '' ? undefined : table.columns[n]}>{shown(row[n])}</td>)}</tr>)}</tbody></table>;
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

const REPORT_ICONS: Record<string, IconName> = { summary: 'reports', bookings: 'tent', allocation: 'locations', rooms: 'room', sales: 'reports', payments: 'payments', deliveries: 'food', care: 'care' };

/** A page to send outside the team, laid out like a letter. */
function Leaders({ staff, tables }: { staff: StaffState; tables: Report[] }) {
  const { event } = staff;
  const [glance, ...rest] = tables.filter((x) => !x.screen);
  const checks = tables.find((x) => x.screen);
  const year = (ms: number) => `${dateLabel(ms)} ${localTime(ms).slice(0, 4)}`;
  const end = shiftStart(event, event.shifts + 1);
  return <>
    {checks && <section class="card yellow stack noprint"><h2>{t(checks.title)}</h2>{checks.rows.map(([what, text]) => <p key={what}><b>{what}.</b> {text}</p>)}</section>}
    <article class="letter">
      <header><img src="/logo.png" alt="" width="84" /><div><p>{event.church}</p><h2>{event.name}</h2><p>{HOTEL}, {year(shiftStart(event, 1))} to {year(end)}</p></div><b>Event report</b></header>
      {glance && <dl>{glance.rows.map(([name, value]) => <div key={name}><dd>{shown(value)}</dd><dt>{name}</dt></div>)}</dl>}
      {rest.map((table) => <section key={table.title} class={table.columns.length < 4 ? 'half' : ''}><h3>{table.title}</h3>
        <table><thead><tr>{table.columns.map((c, n) => <th key={n} class={n ? 'figure' : ''}>{c}</th>)}</tr></thead>
          <tbody>{table.rows.map((row) => <tr key={row[0]} class={/^(Total|Left)/.test(String(row[0])) ? 'sum' : ''}>{row.map((cell, n) => <td key={n} class={n ? 'figure' : ''} data-label={cell === '' ? undefined : table.columns[n]}>{shown(cell)}</td>)}</tr>)}</tbody></table>
        {table.note && <small>{table.note}</small>}</section>)}
      <footer>From the booking app, {year(Date.now())}, {clockLabel(Date.now())}</footer>
    </article>
  </>;
}

function Reports({ item, staff }: { item: string; staff: StaffState }) {
  const [tables, setTables] = useState<Report[] | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const open = REPORTS.filter(([name]) => name !== 'summary' || staff.me.roles.includes('admin'));
  const title = open.find(([name]) => name === item)?.[1];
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
      await write(tables.filter((table) => !table.screen).map((table) => ({ sheet: table.title.slice(0, 31), data: [table.columns.map((value) => ({ value, fontWeight: 'bold' as const })), ...table.rows.map((row) => row.map((value) => ({ value })))], columns: table.columns.map((_, i) => ({ width: Math.min(44, Math.max(12, ...table.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))) })) }))).toFile(`${item}.xlsx`);
    } catch { say(t('That did not go through. Try again.'), { bad: true }); }
    setBusy(false);
  };
  if (!title) return <><PageHead title={t('Reports')} about={t('Open one to read, print or download it')} />
    <div class="grid reports">{open.map(([name, label]) => <a class="room" key={name} href={`#/team/reports/${name}`}><Glyph name={REPORT_ICONS[name] ?? 'reports'} /><b class="grow">{t(label)}</b><Icon name="next" /></a>)}</div></>;
  return (
    <>
      {item === 'summary' && <style>{'@media print { @page { size: A4 portrait; margin: 12mm; } .page-head { display: none; } }'}</style>}
      <a class="backlink noprint" href="#/team/reports"><Icon name="back" size={20} />{t('All reports')}</a>
      <PageHead title={t(title)}><Button kind="light" disabled={!tables} onClick={() => print()}><Icon name="print" />{t('Print or save as PDF')}</Button><Button disabled={!tables || busy} onClick={excel}><Icon name="download" />{t('Download Excel')}</Button></PageHead>
      {failed ? <Empty icon="offline" title={t('This report didn’t open')} text={t(failed)}><Button onClick={load}><Icon name="refresh" />{t('Try now')}</Button></Empty>
        : !tables ? <Skeleton rows={6} /> : item === 'summary' ? <Leaders staff={staff} tables={tables} /> : tables.map((table, n) => <section class="stack" key={table.title}>{tables.length > 1 && <h2>{table.title}</h2>}{isGrouped(table) ? <Totals table={table} /> : <ReportTable table={table} name={`${item}-${n}`} />}</section>)}
    </>
  );
}

const moment = (ms: number) => `${dateLabel(ms, lang())}, ${clockLabel(ms)}`;

function EventPage({ staff }: { staff: StaffState }) {
  const [e, setE] = useState<EventInfo>(staff.event);
  const set = (change: Partial<EventInfo>) => setE({ ...e, ...change });
  const number = (label: string, key: 'days' | 'nights' | 'holdMinutes' | 'shifts' | 'shiftHours') => <Field label={t(label)} inputMode="numeric" value={String(e[key])} onValue={(v) => set({ [key]: Number(digits(v)) })} />;
  const text = (label: string, key: 'name' | 'motto' | 'church' | 'payCode' | 'payName' | 'payDial' | 'roomPayCode' | 'roomPayName' | 'helpPhone', hint = '') => <Field label={t(label)} value={e[key]} onValue={(v) => set({ [key]: v })} hint={t(hint)} />;
  const clock = (label: string, key: 'dayStarts' | 'midday' | 'dayEnds') => <TimePick label={t(label)} value={e[key]} onValue={(v) => set({ [key]: v })} />;
  const save = async (event: Event) => { event.preventDefault(); const { mapVersion: _m, ...body } = e; await change('PUT', '/event', body, { label: t('Event'), done: t('Saved') }); };
  return (
    <form class="form" onSubmit={save}>
      <PageHead title={t('Settings')} about={t('Name, dates, MoMo code and what guests can use')} />
      <div class="row wrap"><a class="btn light" href="#/team/signs"><Icon name="signs" />{t('Print QR signs')}</a><a class="btn light" href="#/team/clear"><Icon name="remove" />{t('Clear test data')}</a></div>
      <div class="grid">{text('Name', 'name')}{text('Theme', 'motto')}{text('Church and service', 'church', 'A comma starts a second line on the home screen.')}<Field label={t('First day')} type="date" value={e.firstDay} onValue={(firstDay) => set({ firstDay })} />{number('Days', 'days')}{number('Nights for rooms', 'nights')}</div>
      <h2>{t('Times')}</h2><div class="grid">{clock('Day starts', 'dayStarts')}{clock('Afternoon starts', 'midday')}{clock('Day ends', 'dayEnds')}{number('Minutes to pay', 'holdMinutes')}</div>
      <h2>{t('Shifts')}</h2><p class="muted">{t('Shifts are for everyone on the team.')}</p><div class="grid">{number('Hours in a shift', 'shiftHours')}{number('Number of shifts', 'shifts')}</div>
      {e.shifts > 0 && e.shiftHours > 0 && <p class="card"><b>{t('From {from} to {to}', { from: moment(shiftStart(e, 1)), to: moment(shiftStart(e, e.shifts + 1)) })}</b></p>}
      {(e.shiftHours !== staff.event.shiftHours || e.shifts !== staff.event.shifts) && staff.team.some((m) => m.shifts.length) && <p class="card yellow">{t('People already chose shifts by number. After this change, check that their times are still right.')}</p>}
      <h2>MoMo</h2><div class="grid">{text('MoMo Pay code', 'payCode')}{text('Account name', 'payName')}{text('What phones dial', 'payDial', '{code} and {amount} are filled in for each order.')}</div>
      <h2>{HOTEL}</h2><div class="grid">{text('MoMo Pay code for rooms', 'roomPayCode', 'Room money goes only here, never to the church. If empty, guests pay at the hotel reception.')}{text('Account name for rooms', 'roomPayName')}</div>
      <h2>{t('What guests can use')}</h2><div class="row wrap" style="gap:20px">{([['Food menu', 'showFood'], ['Sell food in the app', 'sellFood'], ['Book a tent', 'showTent'], ['Get a room', 'showRoom'], ['Talk to a pastor', 'showCare']] as const).map(([label, key]) => <Switch key={key} on={e[key]} label={t(label)} text={t(label)} onFlip={(on) => set({ [key]: on })} />)}</div>
      <div><Button type="submit">{t('Save')}</Button></div>
    </form>
  );
}
