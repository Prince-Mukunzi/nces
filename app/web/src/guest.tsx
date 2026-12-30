import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { hoursOf, lineLabel, sectionOpen, SECTIONS } from '../../shared/menu.ts';
import { clockLabel, dateLabel, daysLeft, momentOf, orderRef, phaseOf, shiftNow, shiftStart, staysLabel } from '../../shared/time.ts';
import type { Care as CareRequest, Dish, GuestState, Message, Order, Party, Pastor, StayKind, Topic, Unit } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { SavePass, Ticket } from './pass.tsx';
import { enqueue, now, problem, profileJob, queued, refresh, saveProfile, send, setCart, setHere, setSignedOut, startAgain, store, useClock, useStore, uuid, type NewJob } from './store.ts';
import { Button, buzz, Chevron, Chips, dishIcon, Empty, Field, go, Head, icons, KindGlyph, LangSwitch, Logo, MomentPick, roomNumber, rwf, Select, Sheet, Skeleton, when } from './ui.tsx';

const TOPICS: [Topic, string][] = [['prayer', 'Prayer'], ['counselling', 'Counselling'], ['family', 'Family'], ['other', 'Something else'], ['private', 'I’d rather not say']];
const PARTIES: [Party, string][] = [['alone', 'Just me'], ['couple', 'A couple'], ['family', 'A family']];

export const kindName = (kind: StayKind) => t({ tent: 'Tent', igitaka: 'Umbrella', room: 'Room' }[kind]);
export const kindsName = (kind: StayKind) => t({ tent: 'Tents', igitaka: 'Umbrellas', room: 'Rooms' }[kind]);
export const TOPIC_NAMES = Object.fromEntries(TOPICS) as Record<Topic, string>;
export const PARTY_NAMES = Object.fromEntries(PARTIES) as Record<Party, string>;
export const noNumber = (o: Order) => o.stays.some((s) => !s.unitId);
/** "Rooms 203, 305 (Twin room)". Types are kept apart, because the hotel needs to know what was booked. */
function roomsTitle(o: Order): string {
  const typeOf = (s: Order['stays'][number]) => s.type || (s.unitId ? '' : s.unit);
  return [...new Set(o.stays.map(typeOf))].map((type) => {
    const all = o.stays.filter((s) => typeOf(s) === type);
    const numbers = [...new Set(all.flatMap((s) => (s.unitId ? [roomNumber(s.unit)] : [])))];
    const waiting = all.filter((s) => !s.unitId).length;
    return [
      ...(numbers.length ? [`${numbers.length > 1 ? kindsName('room') : kindName('room')} ${numbers.join(', ')}${type ? ` (${t(type)})` : ''}`] : []),
      ...(waiting ? [`${t(type)}${waiting > 1 ? ` ×${waiting}` : ''}`] : []),
    ].join(', ');
  }).join(', ');
}
export const titleOf = (o: Order) => (o.kind === 'food' ? o.lines.map((l) => lineLabel(l, t)).join(', ') : o.kind === 'room' ? roomsTitle(o) : `${o.stays.length > 1 ? kindsName(o.kind) : kindName(o.kind)} ${o.place}`);

export function statusOf(o: Order): string {
  if (o.status === 'unpaid') return t('Waiting for payment');
  if (o.status === 'checking') return t('Checking your payment');
  if (o.status === 'stuck') return t('Come to the information desk');
  if (o.status === 'expired') return t('Not paid in time');
  if (o.status === 'cancelled') return t(o.refunded && !o.confirmed ? 'Refunded' : 'Cancelled');
  return t({ new: o.kind === 'food' ? 'Paid, ready to collect' : 'Confirmed', accepted: 'Partly collected', onway: 'Partly collected', delivered: 'Collected', in: 'Checked in', out: 'Finished' }[o.stage]);
}
export const active = (o: Order) => o.status === 'unpaid' || o.status === 'checking' || o.status === 'stuck' || (o.status === 'paid' && o.stage !== 'delivered' && o.stage !== 'out');

const cleared = (guest: GuestState, here: string | null) => (m: Message) => (!m.until || Date.parse(m.until) > now())
  && (!m.place || m.place === here || guest.orders.some((o) => active(o) && o.stays.some((s) => s.unit === m.place)));

type HasEvent = Pick<GuestState, 'event'>;
export const phase = (guest: HasEvent) => phaseOf(guest.event, now());
export const opensAt = (guest: HasEvent) => {
  const at = shiftStart(guest.event, 1);
  return phase(guest) === 'after' ? t('The event has ended.') : t('Opens {day}, {time}', { day: dateLabel(at, lang()), time: clockLabel(at) });
};

function useGuest(): GuestState | null {
  return useStore().guest;
}

export function HelpCall() {
  const number = useGuest()?.event.helpPhone;
  return number ? <a class="btn text" href={`tel:${number.replace(/\s/g, '')}`}><Icon name="call" size={18} />{t('Call for help: {number}', { number })}</a> : null;
}

export function SignedOut() {
  return (
    <>
      <Head title={t('You’re signed out on this phone')} color="blue" />
      <main class="body">
        <p>{t('Your bookings are no longer on this phone. If you moved to another phone, carry on there.')}</p>
        <a class="btn main wide" href="#/recover">{t('Find my bookings')}</a>
        <Button kind="light" class="wide" onClick={() => { startAgain(); go('#/'); }}>{t('Start as someone new')}</Button>
        <HelpCall />
      </main>
    </>
  );
}

export function Brand() {
  const [church = '', ...service] = (useGuest()?.event.church ?? '').split(',');
  return <div class="brand"><Logo size={50} /><span class="grow"><b>{church}</b>{service.length > 0 && <><br /><span>{service.join(',').trim()}</span></>}</span><LangSwitch /></div>;
}

const PULL = 60;

function PullPass({ children }: { children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const pass = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ from: number; by: number } | null>(null);
  const measure = () => { sheet.current?.style.setProperty('--pass', `${pass.current?.offsetHeight ?? 0}px`); };
  const toggle = (to: boolean) => { measure(); if (to !== open) buzz(); setOpen(to); };
  const begin = (e: TouchEvent) => { measure(); drag.current = scrollY <= 0 && e.touches.length === 1 ? { from: e.touches[0]?.clientY ?? 0, by: 0 } : null; };
  const move = (e: TouchEvent) => {
    if (!drag.current || !sheet.current) return;
    drag.current.by = (e.touches[0]?.clientY ?? 0) - drag.current.from;
    const by = open ? Math.min(0, drag.current.by) : Math.max(0, drag.current.by);
    sheet.current.style.transition = 'none';
    sheet.current.style.transform = `translateY(clamp(0px, calc(${open ? 'var(--reveal)' : '0px'} + ${by}px), var(--reveal)))`;
  };
  const end = () => {
    if (!drag.current || !sheet.current) return;
    sheet.current.style.transition = '';
    sheet.current.style.transform = '';
    if (Math.abs(drag.current.by) > PULL) toggle(drag.current.by > 0);
    drag.current = null;
  };
  return (
    <div class="pull" data-open={open} onTouchStart={begin} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
      <button type="button" class="pass" ref={pass} aria-expanded={open} aria-label={t(open ? 'Hide my pass' : 'Show my pass')} onClick={() => toggle(!open)}><Ticket /></button>
      <main class="home body" ref={sheet}><i class="grab" aria-hidden="true" />{children}</main>
    </div>
  );
}

type Tile = 'food' | 'tent' | 'room' | 'care';
const TILES: [Tile, string, 'showFood' | 'showTent' | 'showRoom' | 'showCare'][] = [['tent', 'Book a tent', 'showTent'], ['room', 'Get a room', 'showRoom'], ['food', 'Food menu', 'showFood'], ['care', 'Talk to a pastor', 'showCare']];

export function Home() {
  const guest = useGuest();
  const { offline, staffToken, here } = useStore();
  useClock(30_000);
  const messages = guest?.messages.filter(cleared(guest, here)) ?? [];
  const live = guest?.orders.filter(active) ?? [];
  const urgent = live.find((o) => o.status === 'stuck') ?? live.find((o) => o.status === 'unpaid') ?? live.find((o) => o.kind === 'food' && o.status === 'paid') ?? live[0];
  const e = guest?.event;
  const tiles = e ? TILES.filter(([, , show]) => e[show]) : [];
  const known = !!guest?.me || !!queued(profileJob().key);
  const heading = t('What do you need?');
  const content = (
    <>
      {!guest && (offline ? <Empty icon="offline" title={t('No internet')} text={t('Connect to the internet once to see what is available.')} /> : <Skeleton rows={2} tiles={4} />)}
      {messages.map((m) => <p class="card yellow" key={m.id}>{m.place && <span class="eyebrow">{t('For {place}', { place: m.place })}</span>}{m.place && <br />}<b>{m.text}</b></p>)}
      {urgent && (
        <a class="card out" href={`#/order/${urgent.id}`}>
          <span class="row between"><KindGlyph kind={urgent.kind} /><span class="grow"><b>{statusOf(urgent)}</b><br /><small>{titleOf(urgent)}</small></span><Chevron /></span>
        </a>
      )}
      {guest?.care.map((c) => <CareCard key={c.id} care={c} />)}
      {tiles.length > 0 && <h2>{heading}</h2>}
      {tiles.length > 0 && <nav class="tiles" aria-label={heading}>
        {tiles.map(([tile, label]) => <a key={tile} class="tile" href={`#/${tile}`}>{icons[tile]}<span>{tile === 'food' && e?.sellFood ? t('Order food') : t(label)}{guest && tile === 'food' && e?.sellFood && phase(guest) !== 'open' && <><br /><small>{opensAt(guest)}</small></>}</span></a>)}
      </nav>}
      {guest && <a class="card row" href="#/map">{icons.map}<b class="grow">{t('Find your way')}</b><Chevron /></a>}
      {staffToken && <a class="btn light wide" href="#/team">{t('Open the team screens')}</a>}
      {guest?.orders.length ? <a class="btn light wide" href="#/pass">{t('My bookings')}</a>
        : guest && !guest.me && <a class="btn text" href="#/recover">{t('I booked on another phone')}</a>}
      <a class="btn text" href="#/help">{t('How to use this app')}</a>
      <HelpCall />
    </>
  );
  return known ? <div class="roof"><Brand /><PullPass>{content}</PullPass></div> : <><Brand /><main class="body">{content}</main></>;
}

function CareCard({ care }: { care: CareRequest }) {
  const cancel = () => enqueue({ key: `care-cancel:${care.id}`, method: 'DELETE', path: `/care/${care.id}`, token: store.profile.token, body: null });
  const place = care.meetPlace || care.place;
  return (
    <div class="card stack"><span>
      <b>{care.status === 'assigned' ? care.meetAt ? t('{name} will meet you at {place}, {time}', { name: care.helper, place, time: when(care.meetAt) }) : place ? t('{name} will come to you at {place}', { name: care.helper, place }) : t('{name} will call you', { name: care.helper }) : care.wants ? t('We’ve asked {name}', { name: care.wants }) : t('We’re finding you a pastor')}</b>
      {care.status === 'new' && <><br /><small>{care.place ? `${care.wanted ? when(care.wanted) : t('Now')}, ${care.place}` : t('A pastor will call you to agree on a time and place.')}</small></>}</span>
      {care.status === 'new' && care.wants && <Button kind="light" class="small" onClick={() => enqueue({ key: `care-anyone:${care.id}`, method: 'POST', path: `/care/${care.id}/anyone`, token: store.profile.token, body: null })}>{t('Any pastor is fine')}</Button>}
      {care.status === 'new' && <div><Button kind="text" class="small flush" onClick={cancel}>{t('I don’t need this anymore')}</Button></div>}
    </div>
  );
}

const PLACES: [StayKind, string][] = [['tent', 'Tents'], ['room', 'Rooms']];

// A hotel room that isn't in the list is picked as "room:" and the number the guest types.
const ROOM = 'room:';
export const placeMissing = (place: string | null | undefined) => !place || (place.startsWith(ROOM) && !/^[\p{L}\d]/u.test(place.slice(ROOM.length).trim()));
export const placeBody = (place: string | null) => (place?.startsWith(ROOM) ? { placeId: null, room: place.slice(ROOM.length).trim() } : { placeId: place });
const placeName = (units: Unit[], place: string | null) => (place?.startsWith(ROOM) ? `Room ${place.slice(ROOM.length).trim()}` : units.find((u) => u.id === place)?.name ?? '');

export function PlacePick({ title, all, orders, here, value, onPick }: { title: string; all: Unit[]; orders: Order[]; here: string | null; value: string | null; onPick: (id: string) => void }) {
  const units = all.filter((u) => u.open);
  const mine = new Set(orders.filter((o) => o.kind !== 'food' && (o.status === 'paid' || o.status === 'checking')).flatMap((o) => o.stays.map((s) => s.unitId)));
  const quick = units.filter((u) => u.name === here || mine.has(u.id));
  const label = (u: Unit) => (u.label ? `${u.name}, ${t(u.label)}` : u.name);
  useEffect(() => {
    const only = quick.find((u) => u.name === here) ?? (quick.length === 1 ? quick[0] : undefined);
    if (!value && (only || here?.startsWith('Room '))) onPick(only?.id ?? ROOM + here?.slice(5));
  }, [quick.length]);
  return (
    <div class="stack">
      <h3>{title}</h3>
      {quick.length > 0 && <Chips label={title} options={quick.map((u) => ({ value: u.id, label: label(u) }))} value={value} onPick={onPick} />}
      {quick.length > 0 && <span class="muted">{t('Another place')}</span>}
      <Select label={t('Another place')} hint={t('Choose the code on the sign')} value={quick.some((u) => u.id === value) ? null : value} onPick={onPick} groups={[
        { options: [{ value: value?.startsWith(ROOM) ? value : ROOM, label: t('Hotel room, type the number') }] },
        { title: t('Shared places'), options: units.filter((u) => u.kind === 'hall' || u.kind === 'desk').map((u) => ({ value: u.id, label: label(u) })) },
        ...PLACES.map(([kind, title]) => ({ title: t(title), codes: true, options: units.filter((u) => u.kind === kind).map((u) => ({ value: u.id, label: kind === 'room' ? roomNumber(u.name) : u.name })) })),
      ]} />
      {value?.startsWith(ROOM) && <Field label={t('Hotel room number')} name="room" maxLength={12} autoComplete="off" value={value.slice(ROOM.length)} onValue={(v) => onPick(ROOM + v)} hint={t('It is on the door or your key.')} />}
    </div>
  );
}

export function WhoSheet({ title, action, place, onPlace, onClose, onGo, children }: {
  children?: ComponentChildren; title: string; action: string; place?: string | null; onPlace?: (p: string) => void; onClose: () => void; onGo: () => void;
}) {
  const { guest, here, profile } = useStore();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [edit, setEdit] = useState(!profile.name);
  const [error, setError] = useState('');
  const submit = (event: Event) => {
    event.preventDefault();
    if (onPlace && placeMissing(place)) return setError(t(place ? 'Write the room number.' : 'Choose where you are.'));
    if (name.trim().length < 2) return setError(t('Write your name.'));
    if (!cleanPhone(phone)) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    saveProfile(name.trim(), phone.trim());
    buzz();
    onGo();
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <form class="form" onSubmit={submit} noValidate>
        {children}
        {onPlace && <PlacePick title={t('Where are you?')} all={guest?.units ?? []} orders={guest?.orders ?? []} here={here} value={place ?? null} onPick={onPlace} />}
        {edit ? <>
          <Field label={t('Your name')} name="name" autoComplete="name" value={name} onValue={setName} />
          <Field label={t('Phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" placeholder="078 123 4567" value={phone} onValue={setPhone} hint={t('We ask once. No password.')} />
        </> : <div class="row between"><span><b>{profile.name}</b><br /><small>{profile.phone || t('No phone')}</small></span><Button kind="text" onClick={() => setEdit(true)}>{t('Change')}</Button></div>}
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit" class="wide">{action}</Button>
      </form>
    </Sheet>
  );
}

export function submitOrder(id: string, body: Record<string, unknown>) {
  const job: NewJob = { key: `order:${id}`, method: 'POST', path: '/orders', token: store.profile.token, body: { id, ...body } };
  enqueue(profileJob(), job);
  go(`#/order/${id}`);
}

type Cart = Record<string, number>;
const max = (d: Dish) => (d.open ? d.stock ?? 50 : 0);
/** A dish with choices has one cart entry for each choice. */
const entries = (d: Dish) => (d.choices.length ? d.choices : ['']).map((choice) => ({ choice, key: choice ? `${d.id} ${choice}` : d.id }));
export function basketOf(dishes: Dish[], cart: Cart) {
  const picked = dishes.filter((d) => sectionOpen(d.section, now())).flatMap((dish) => entries(dish).map(({ choice, key }) => ({ dish, choice, qty: Math.min(cart[key] ?? 0, max(dish)) }))).filter((l) => l.qty > 0);
  return {
    lines: picked.map((l) => ({ dishId: l.dish.id, qty: l.qty, ...(l.choice ? { choice: l.choice } : {}) })),
    total: picked.reduce((sum, l) => sum + l.qty * l.dish.price, 0),
    count: picked.reduce((sum, l) => sum + l.qty, 0),
  };
}

function Count({ name, qty, full, onChange }: { name: string; qty: number; full: boolean; onChange: (by: number) => void }) {
  const change = (by: number) => { buzz(); onChange(by); };
  return qty === 0
    ? <button type="button" class="round add" aria-label={`${t('Add')}: ${name}`} disabled={full} onClick={() => change(1)}>+</button>
    : <span class="count"><button type="button" class="round" aria-label={`${t('One less')}: ${name}`} onClick={() => change(-1)}>−</button><b aria-live="polite">{qty}</b><button type="button" class="round" aria-label={`${t('One more')}: ${name}`} disabled={full} onClick={() => change(1)}>+</button></span>;
}

export function Dishes({ dishes, cart, serving, onChange }: { dishes: Dish[]; cart: Cart; serving: boolean; onChange: (key: string, by: number) => void }) {
  return (
    <>
      {SECTIONS.map((section) => {
        const list = dishes.filter((d) => d.section === section.key);
        if (!list.length) return null;
        const hours = hoursOf(section);
        const open = sectionOpen(section.key, now());
        return (
          <section class="menu" key={section.key}>
            <h2>{t(section.title)}</h2>
            <p class="muted">{t(section.where)}{hours && `, ${hours}`}</p>
            {serving && !open && <p class="tag warm">{t('Available {hours}', { hours })}</p>}
            {list.map((d) => {
              const rows = entries(d).map((e) => ({ ...e, qty: Math.min(cart[e.key] ?? 0, max(d)) }));
              const full = rows.reduce((sum, r) => sum + r.qty, 0) >= max(d);
              const can = serving && open && max(d) > 0;
              return (
                <div class="dish" key={d.id}>
                  <div class="item">
                    {dishIcon(d.name)}
                    <span class="grow"><b>{t(d.name)}</b>{d.detail && <><br /><small>{t(d.detail)}</small></>}<br />{rwf(d.price)}{d.open && d.stock !== null && d.stock > 0 && d.stock <= 10 && <small>, {t('{n} left', { n: d.stock })}</small>}</span>
                    {max(d) === 0 ? <small>{t('Sold out')}</small> : can && !d.choices.length && rows.map((r) => <Count key={r.key} name={t(d.name)} qty={r.qty} full={full} onChange={(by) => onChange(r.key, by)} />)}
                  </div>
                  {can && d.choices.length > 0 && rows.map((r) => <div class="choice" key={r.key}><span class="grow">{t(r.choice)}</span><Count name={`${t(d.name)}, ${t(r.choice)}`} qty={r.qty} full={full} onChange={(by) => onChange(r.key, by)} /></div>)}
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

export function Food() {
  const guest = useGuest();
  const { cart } = useStore();
  useClock(30_000);
  const selling = !!guest?.event.sellFood;
  const serving = selling && phase(guest) === 'open';
  const [open, setOpen] = useState(false);
  const dishes = guest?.dishes ?? [];
  const { lines, total, count } = basketOf(dishes, cart);
  const change = (key: string, by: number) => setCart({ ...store.cart, [key]: Math.max(0, (store.cart[key] ?? 0) + by) });
  const order = () => {
    submitOrder(uuid(), { kind: 'food', total, lines });
    setCart({});
  };
  return (
    <>
      <Head title={t(selling ? 'Order food' : 'Food menu')} color="blue"><p>{!guest ? '' : !selling ? t('Food is not sold in the app. Pay at the restaurant or the snack station (Main hall or Big tent) before you eat.') : t('Pay here first, then show your paid order at the restaurant or the snack station (Main hall or Big tent).')}</p></Head>
      <main class="body list" style="gap:0;padding-top:6px">
        {selling && !serving && dishes.length > 0 && <p class="card yellow" style="margin:14px 0"><b>{opensAt(guest)}</b>{phase(guest) === 'before' && <><br />{t('You can look at the menu now and order when we start.')}</>}</p>}
        <Dishes dishes={dishes} cart={cart} serving={serving} onChange={change} />
        {!guest && <Skeleton />}
        {guest && !dishes.length && <Empty icon="menu" title={t('The menu isn’t ready yet.')} text={t('Look again a little later.')} />}
      </main>
      {serving && count > 0 && <div class="bar"><Button class="split" onClick={() => setOpen(true)}><span>{t('{n} in your order', { n: count })}</span><span>{rwf(total)}</span></Button></div>}
      {serving && open && count > 0 && <WhoSheet title={t('Almost done')} action={`${t('Order')}, ${rwf(total)}`} onClose={() => setOpen(false)} onGo={order} />}
    </>
  );
}

export function Care() {
  const guest = useGuest();
  useClock(30_000);
  const before = !!guest && phase(guest) === 'before';
  const over = !!guest && phase(guest) === 'after';
  const [party, setParty] = useState<Party>('alone');
  const [topic, setTopic] = useState<Topic>('private');
  const [time, setTime] = useState('');
  const [later, setLater] = useState(false);
  const [note, setNote] = useState('');
  const [where, setWhere] = useState<string | null>(null);
  const [pastor, setPastor] = useState('');
  const [another, setAnother] = useState(false);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const failed = sent ? problem(`care:${sent}`) : undefined;
  const waitingFor = guest?.care ?? [];
  const pastors = guest?.pastors ?? [];
  const asked = pastors.find((p) => p.id === pastor);
  if (sent) {
    const waiting = queued(`care:${sent}`);
    const place = placeName(guest?.units ?? [], where);
    return (
      <main class="full blue">
        <span class="big-icon">{icons.care}</span>
        <h1>{failed ? t('That didn’t go through') : waiting ? t('Sending…') : asked ? t('We’ve asked {name}', { name: asked.name }) : t('We’re finding you a pastor')}</h1>
        <p>{failed ? t(failed.message) : waiting ? store.offline ? t('There’s no internet. It sends by itself when you’re connected. If you need someone now, speak to any volunteer.') : '' : place ? t('Stay near {place}. This screen tells you who is coming. Only the pastors, deacons and admins can see your request.', { place }) : t('A pastor will call you to agree on a time and place.')}</p>
        <a class="btn main wide" href="#/">{t('Back to home')}</a>
      </main>
    );
  }
  if (waitingFor.length && !another) return (
    <>
      <Head title={t('Talk to a pastor')} color="blue"><p>{t(waitingFor.length === 1 ? 'You already have a request open.' : 'You already have requests open.')}</p></Head>
      <main class="body">
        {waitingFor.map((c) => <CareCard key={c.id} care={c} />)}
        {!over && waitingFor.length < 3 && <Button kind="light" class="wide" onClick={() => setAnother(true)}>{t('Ask for something else')}</Button>}
      </main>
    </>
  );
  if (over) return (
    <>
      <Head title={t('Talk to a pastor')} color="blue" />
      <main class="body"><Empty icon="care" title={t('The event has ended.')} text={t('Thank you for praying with us.')} /></main>
    </>
  );
  return (
    <>
      <Head title={t('Talk to a pastor')} color="blue"><p>{t('It’s free. Our pastors, deacons and the event’s admins will see your name, phone number and what you write.')}</p></Head>
      <main class="body">
        {before && <p class="card yellow">{t('We haven’t started yet. A pastor will call you to agree on a time and place.')}</p>}
        <h3>{t('Who is coming?')}</h3>
        <Chips label={t('Who is coming?')} value={party} options={PARTIES.map(([value, label]) => ({ value, label: t(label) }))} onPick={setParty} />
        <details>
          <summary>{t('Add details (optional)')}</summary>
          <div class="stack">
            <h3>{t('What is it about?')}</h3>
            <Chips label={t('What is it about?')} value={topic} options={TOPICS.map(([value, label]) => ({ value, label: t(label) }))} onPick={setTopic} />
            {pastors.length > 0 && guest && <>
              <h3>{t('Who would you like to talk to?')}</h3>
              <Pastors guest={guest} pastors={pastors} value={pastor} onPick={setPastor} />
            </>}
            {!before && <>
              <h3>{t('When')}</h3>
              <Chips label={t('When')} value={later ? 1 : 0} options={[{ value: 0, label: t('Now') }, { value: 1, label: t('Choose a time') }]} onPick={(v) => setLater(v === 1)} />
              {later && guest && <MomentPick days={daysLeft(guest.event, now())} value={time} onValue={setTime} />}
            </>}
            <label class="field"><span>{t('Anything you want to add? (optional)')}</span><textarea maxLength={400} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></label>
          </div>
        </details>
      </main>
      <div class="bar"><Button disabled={!guest || (later && !/T\d/.test(time))} onClick={() => setOpen(true)}>{t('Ask for a pastor')}</Button></div>
      {open && <WhoSheet title={t('Ask for a pastor')} action={t('Send')} {...(before ? {} : { place: where, onPlace: setWhere })} onClose={() => setOpen(false)} onGo={() => {
        const id = uuid();
        const wanted = later && time ? momentOf(time) : null;
        enqueue(profileJob(), { key: `care:${id}`, method: 'POST', path: '/care', token: store.profile.token, body: { id, party, topic, wanted, note, ...placeBody(before ? null : where), pastorId: pastor || null, told: true, toldAdmins: true } });
        setSent(id);
      }} />}
    </>
  );
}

function Pastors({ guest, pastors, value, onPick }: { guest: GuestState; pastors: Pastor[]; value: string; onPick: (id: string) => void }) {
  const shift = shiftNow(guest.event, now());
  const on = (p: Pastor) => shift !== null && p.shifts.includes(shift);
  const list = [...pastors].sort((a, b) => Number(on(b)) - Number(on(a)));
  return (
    <div class="stack" role="group" aria-label={t('Who would you like to talk to?')}>
      <button type="button" class="room" aria-pressed={!value} onClick={() => onPick('')}><span class="grow"><b>{t('Anyone')}</b><br /><small>{t('The first pastor who is free. Usually the fastest.')}</small></span></button>
      {list.map((p) => <button type="button" class="room" key={p.id} aria-pressed={p.id === value} onClick={() => onPick(p.id)}><span class="grow"><b>{p.name}</b>{on(p) && <><br /><small>{t('On duty now')}</small></>}</span></button>)}
      {value && <small>{t('If they can’t come, another pastor will.')}</small>}
    </div>
  );
}

export function SiteMap() {
  const guest = useGuest();
  const [find, setFind] = useState('');
  const units = (guest?.units ?? []).filter((u) => `${u.name} ${u.label} ${u.direction}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <Head title={t('Find your way')} color="blue" />
      <main class="body">
        {!!guest?.event.mapVersion && <a href={`/api/map?v=${guest.event.mapVersion}`}><img class="map-img" src={`/api/map?v=${guest.event.mapVersion}`} alt={t('Map of the site')} loading="lazy" /></a>}
        <Field label={t('Find a code or place')} type="search" value={find} onValue={setFind} />
        {!guest && <Skeleton />}
        {guest && !units.length && <Empty icon="search" title={t('Nothing matches.')} text={t('Ask at the information desk, at the entrance')} />}
        <div class="list">{units.map((u) => <div class="item" key={u.id}>{icons[u.kind]}<span class="grow"><b>{u.name}</b>{u.label && `, ${t(u.label)}`}<br /><small>{u.direction || t(u.kind === 'hall' ? 'Shared place, no booking needed' : u.kind === 'desk' ? 'At the entrance' : 'Ask at the information desk, at the entrance')}</small></span></div>)}</div>
      </main>
    </>
  );
}

export function Pass() {
  const guest = useGuest();
  const me = guest?.me;
  const orders = guest?.orders ?? [];
  return (
    <>
      <Head title={t('My pass')} color="blue">
        {me || queued(profileJob().key) ? <div class="pass"><Ticket /></div> : <p class="card out">{t('Book a place to get your pass.')}</p>}
      </Head>
      <main class="body">
        <SavePass kind="main" />
        {([['Tents and rooms', orders.filter((o) => o.kind !== 'food')], ['Food', orders.filter((o) => o.kind === 'food')]] as const).map(([title, list]) => list.length > 0 && <section key={title}><h2>{t(title)}</h2>
        <div class="list">{list.map((o) => (
          <a class="item" key={o.id} href={`#/order/${o.id}`} style="text-decoration:none">
            <KindGlyph kind={o.kind} />
            <span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}. {guest && o.kind !== 'food' ? `${staysLabel(guest.event, o, lang())}. ` : ''}{statusOf(o)}</small></span><Chevron />
          </a>
        ))}</div></section>)}
        {guest && !orders.length && <Empty icon="orders" title={t('Nothing booked yet.')} text={t('The tents and rooms you book show up here.')} />}
        {!guest && <Skeleton />}
      </main>
    </>
  );
}

export function Recover() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    const reply = await send('POST', '/recover', store.profile.token, { phone, code });
    if (reply.ok) {
      setSignedOut(false);
      await refresh();
      if (store.guest?.me) saveProfile(store.guest.me.name, store.guest.me.phone);
      return go('#/pass');
    }
    setBusy(false);
    setError(t(reply.code === 'invalid' ? 'The code has 5 letters and numbers.' : reply.message));
  };
  return (
    <>
      <Head title={t('Find my bookings')} color="blue"><p>{t('Use the phone number and code from your pass')}</p></Head>
      <form class="body" onSubmit={submit} noValidate>
        <Field label={t('Phone')} type="tel" inputMode="tel" autoComplete="tel" value={phone} onValue={setPhone} />
        <Field label={t('Code')} autoComplete="off" maxLength={5} value={code} onValue={(v) => setCode(v.toUpperCase())} hint={t('Lost it? The information desk can find you by name.')} />
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit" disabled={busy}>{t(busy ? 'One moment…' : 'Find my bookings')}</Button>
        <HelpCall />
      </form>
    </>
  );
}
