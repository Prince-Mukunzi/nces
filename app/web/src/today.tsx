import { useState } from 'preact/hooks';
import { overlaps, shiftNow, shiftStart } from '../../shared/time.ts';
import type { EventInfo, Message, Role, StaffState, Unit } from '../../shared/types.ts';
import { dayOfShift, hoursOf, partOf } from './charts.tsx';
import { change } from './desk.ts';
import { t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { SearchBox } from './list.tsx';
import { needRooms } from './rooms.tsx';
import { PageHead } from './shell.tsx';
import { canScan } from './scan.tsx';
import { helpGuest, now, useClock, uuid } from './store.ts';
import { Button, Chips, Empty, go, Select, Sheet, when } from './ui.tsx';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inTime = (ms: number) => (ms >= 2 * DAY ? t('in {n} days', { n: Math.floor(ms / DAY) }) : ms >= 2 * HOUR ? t('in {n} hours', { n: Math.floor(ms / HOUR) }) : t('in {n} minutes', { n: Math.max(1, Math.ceil(ms / 60_000)) }));
const has = (staff: StaffState, ...roles: Role[]) => roles.some((role) => staff.me.roles.includes(role));
const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n }));

function Hero({ staff, shift, mine }: { staff: StaffState; shift: number | null; mine: boolean }) {
  const { event, me } = staff;
  const time = now();
  const own = mine && me.shifts.length > 0;
  const next = own ? me.shifts.find((n) => shiftStart(event, n + 1) > time) ?? null : shift ?? (time < shiftStart(event, 1) ? 1 : null);
  const onNow = next !== null && next === shift;
  const crew = next === null ? [] : staff.crew.filter((c) => c.name !== me.name && c.shifts.includes(next));

  if (next === null) {
    return <section class="now"><div class="now-text"><span class="eyebrow">{t(time >= shiftStart(event, event.shifts + 1) ? 'The event has ended.' : 'Your shifts are done')}</span><h2>{t('Thank you for serving')}</h2></div></section>;
  }
  const part = partOf(event, next);
  const from = shiftStart(event, next);
  const gone = Math.min(1, Math.max(0, (time - from) / (event.shiftHours * HOUR)));
  const before = !own && time < shiftStart(event, 1);
  return (
    <section class="now">
      <div class="now-text">
        <span class="eyebrow">{onNow ? t(own ? 'You’re on shift now' : 'Happening now') : own ? `${t('Your next shift starts')} ${inTime(from - time)}` : `${t('We start')} ${inTime(from - time)}`}</span>
        <h2><Icon name={part.icon} size={34} />{before && !mine ? dayOfShift(event, 1) : `${dayOfShift(event, next)}, ${part.name}`}</h2>
        <p>{hoursOf(event, next)}</p>
        {onNow && <i class="now-bar" role="img" aria-label={t('{n}% of this shift is done', { n: Math.round(gone * 100) })}><u style={`width:${gone * 100}%`} /></i>}
        {own && <p>{crew.length ? `${t('With you')}: ${crew.map((c) => c.name).join(', ')}` : t('Nobody else is on this shift yet.')}</p>}
        {mine && !own && <p>{t('You can help in any shift.')}</p>}
      </div>
    </section>
  );
}

function TakeOrder({ staff, onClose }: { staff: StaffState; onClose: () => void }) {
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const found = staff.guests.filter((g) => !needle || `${g.name} ${g.code} ${g.phone}`.toLowerCase().includes(needle));
  return (
    <Sheet title={t('Who is it for?')} onClose={onClose}>
      <SearchBox label={t('Find by name or code')} value={find} onValue={setFind} />
      <div class="stack">{found.slice(0, 8).map((g) => <button type="button" class="room" key={g.id} onClick={() => { helpGuest(g); go('#/'); }}><span class="grow"><b>{g.name}</b><br /><small>{g.code}</small></span><Icon name="next" /></button>)}</div>
      {!found.length && <p>{t(needle ? 'Nothing matches.' : 'Nobody has booked yet')}</p>}
      <a class="btn light" href="#/team/guests/add"><Icon name="addPerson" />{t('Someone new')}</a>
    </Sheet>
  );
}

type Lasts = '30' | '60' | '180' | 'shift' | 'open';

export const stillUp = (staff: StaffState) => staff.messages.filter((m) => !m.until || Date.parse(m.until) > now());

function Told({ message, onRemove }: { message: Message; onRemove?: () => void }) {
  return <p class="told"><Icon name="megaphone" /><span class="grow">{message.text}<br /><small>{message.place ? t('For {place}', { place: message.place }) : t('For everyone')}, {message.until ? t('until {time}', { time: when(message.until) }) : t('until you remove it')}</small></span>
    {onRemove && <Button kind="light" class="small" onClick={onRemove}>{t('Remove')}</Button>}</p>;
}

function Tell({ staff, onClose }: { staff: StaffState; onClose: () => void }) {
  const { event, units } = staff;
  const [text, setText] = useState('');
  const [one, setOne] = useState(false);
  const [placeId, setPlace] = useState<string | null>(null);
  const [lasts, setLasts] = useState<Lasts>('60');
  const shift = shiftNow(event, now());
  const place = units.find((u) => u.id === placeId);
  const until = () => (lasts === 'open' ? null : new Date(lasts === 'shift' && shift ? shiftStart(event, shift + 1) : now() + Number(lasts) * 60_000).toISOString());
  const send = async (e: Event) => {
    e.preventDefault();
    if (await change('PUT', `/messages/${uuid()}`, { text: text.trim(), placeId: one ? placeId : null, until: until() }, { label: t('Send a message'), done: one && place ? t('People at {place} can see it now.', { place: place.name }) : t('Everyone can see it now.') })) onClose();
  };
  const remove = (m: Message) => void change('DELETE', `/messages/${m.id}`, {}, { label: t('Remove the message'), done: t('Message removed.') });
  const name = (u: Unit) => (u.label ? `${u.name}, ${t(u.label)}` : u.name);
  const kinds = [['hall', 'Halls'], ['desk', 'Desks'], ['tent', 'Tents'], ['igitaka', 'Umbrellas'], ['room', 'Rooms']] as const;
  const live = stillUp(staff);
  return (
    <Sheet title={t('Send a message')} onClose={onClose}>
      <form class="form" onSubmit={send}>
        <label class="field"><span>{t('Your message')}</span><textarea maxLength={200} value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        <h3>{t('Who should see it?')}</h3>
        <Chips label={t('Who should see it?')} value={one ? 1 : 0} options={[{ value: 0, label: t('Everyone') }, { value: 1, label: t('One place') }]} onPick={(v) => setOne(v === 1)} />
        {one && <><Select label={t('Place')} hint={t('Choose the place')} value={placeId} onPick={setPlace} groups={kinds.map(([kind, title]) => ({ title: t(title), codes: kind !== 'hall' && kind !== 'desk', options: units.filter((u) => u.kind === kind).map((u) => ({ value: u.id, label: codeOnly(kind) ? u.name : name(u) })) }))} />
          <small>{t('It shows to people who booked that place, ordered food there or scanned its sign.')}</small></>}
        <h3>{t('How long?')}</h3>
        <Chips label={t('How long?')} value={lasts} options={[{ value: '30' as Lasts, label: t('30 minutes') }, { value: '60' as Lasts, label: t('1 hour') }, { value: '180' as Lasts, label: t('3 hours') }, ...(shift ? [{ value: 'shift' as Lasts, label: t('Until this shift ends') }] : []), { value: 'open' as Lasts, label: t('Until I remove it') }]} onPick={setLasts} />
        <Button type="submit" disabled={!text.trim() || (one && !place)}><Icon name="megaphone" />{t('Send')}</Button>
      </form>
      {live.length > 0 && <section class="stack"><h3>{t('Showing now')}</h3>{live.map((m) => <Told key={m.id} message={m} onRemove={() => remove(m)} />)}</section>}
    </Sheet>
  );
}
const codeOnly = (kind: Unit['kind']) => kind !== 'hall' && kind !== 'desk';

type Action = { icon: IconName; label: string; to: string | (() => void); show: boolean };

function Actions({ staff }: { staff: StaffState }) {
  const [open, setOpen] = useState<'' | 'order' | 'tell'>('');
  const door = has(staff, 'usher', 'money', 'admin');
  const scan = canScan();
  const actions: Action[] = [
    { icon: scan ? 'signs' : 'search', label: t(scan ? 'Scan a pass' : 'Find a booking'), to: scan ? '#/team/guests/scan' : '#/team/guests', show: door },
    { icon: 'addPerson', label: t('Book or order for someone'), to: () => setOpen('order'), show: door },
    { icon: 'deliver', label: t('Deliver food'), to: '#/team/deliver', show: has(staff, 'usher') },
    { icon: 'payments', label: t('Check payments'), to: '#/team/payments', show: has(staff, 'money', 'admin') },
    { icon: 'care', label: t('See who needs a pastor'), to: '#/team/care', show: has(staff, 'care', 'admin') },
    { icon: 'map', label: t('Find a place'), to: '#/map', show: !has(staff, 'admin', 'money') },
    { icon: 'megaphone', label: t('Send a message'), to: () => setOpen('tell'), show: has(staff, 'admin') },
  ];
  return (
    <section class="stack" aria-label={t('Quick actions')}>
      <div class="quick">{actions.filter((a) => a.show).map(({ icon, label, to }) => typeof to === 'string'
        ? <a class="tile blue" key={label} href={to}><Glyph name={icon} /><b>{label}</b></a>
        : <button type="button" class="tile blue" key={label} onClick={to}><Glyph name={icon} /><b>{label}</b></button>)}</div>
      {open === 'order' && <TakeOrder staff={staff} onClose={() => setOpen('')} />}
      {open === 'tell' && <Tell staff={staff} onClose={() => setOpen('')} />}
    </section>
  );
}

function Waiting({ staff }: { staff: StaffState }) {
  const { event, orders } = staff;
  const office = has(staff, 'admin', 'money');
  const food = orders.filter((o) => o.kind === 'food' && o.status === 'paid');
  const mine = food.filter((o) => o.usherId === staff.me.id && (o.stage === 'accepted' || o.stage === 'onway')).length;
  const volunteers = staff.team.filter((m) => m.active && m.roles.includes('usher'));
  const empty = has(staff, 'admin') && volunteers.length > 0 && volunteers.every((m) => m.shifts.length)
    ? Array.from({ length: event.shifts }, (_, i) => i + 1).filter((n) => shiftStart(event, n + 1) > now() && !volunteers.some((m) => m.shifts.includes(n))) : [];
  const firstEmpty = empty[0];
  const items: [number, string, string, string, IconName][] = [
    [mine, '1 order is with you', '{n} orders are with you', 'deliver', 'deliver'],
    [has(staff, 'usher', 'admin') ? food.filter((o) => o.stage === 'new').length : 0, '1 food order has nobody to deliver it', '{n} food orders have nobody to deliver them', 'deliver', 'deliver'],
    [office ? staff.payments.filter((p) => p.status === 'checking').length : 0, '1 payment is waiting to be checked', '{n} payments are waiting to be checked', 'payments', 'payments'],
    [office ? orders.filter((o) => o.status === 'stuck').length : 0, '1 booking needs your help', '{n} bookings need your help', 'orders', 'alert'],
    [has(staff, 'admin') ? staff.careWaiting : has(staff, 'care') ? staff.care.filter((c) => c.status === 'new').length : 0, '1 person is waiting for a pastor', '{n} people are waiting for a pastor', 'care', 'care'],
    [has(staff, 'admin') ? needRooms(orders).length : 0, '1 room booking needs a room number', '{n} room bookings need a room number', 'locations/room', 'room'],
    [has(staff, 'admin') ? staff.team.filter((m) => m.active && !m.shifts.length).length : 0, '1 person on the team has no shift', '{n} people on the team have no shift', 'people', 'people'],
  ];
  const due = items.filter(([n]) => n > 0);
  if (!due.length && !firstEmpty) return <p class="calm"><Icon name="done" size={28} />{t('All caught up. Nothing is waiting for you.')}</p>;
  return (
    <section class="stack"><h2>{t('Needs you now')}</h2><div class="tasks">
      {due.map(([n, one, many, to, icon]) => <a key={one} class="task" href={`#/team/${to}`}><Icon name={icon} /><span class="grow">{plural(n, one, many)}</span><Icon name="next" /></a>)}
      {firstEmpty && <a class="task" href="#/team/people"><Icon name="people" /><span class="grow">{empty.length === 1 ? t('No volunteer on {day}, {part}', { day: dayOfShift(event, firstEmpty), part: partOf(event, firstEmpty).name }) : t('{n} shifts have no volunteer', { n: empty.length })}</span><Icon name="next" /></a>}
    </div></section>
  );
}

function FoodNow({ staff }: { staff: StaffState }) {
  const food = staff.orders.filter((o) => o.kind === 'food' && o.status === 'paid');
  const steps = [['new', 'Ordered', 'orders'], ['accepted', 'Being prepared', 'food'], ['onway', 'On its way', 'deliver'], ['delivered', 'Delivered', 'done']] as const;
  return (
    <section class="panel"><h2>{t('Food')}</h2>
      {food.length ? <ol class="steps">{steps.map(([stage, label, icon]) => { const n = food.filter((o) => o.stage === stage).length; return <li key={stage} class={n ? 'on' : ''}><i><Icon name={icon} /></i><b>{n}</b><span>{t(label)}</span></li>; })}</ol>
        : <p class="calm"><Icon name="food" size={28} />{t('No food has been ordered yet.')}</p>}
    </section>
  );
}

function slotIndexNow(event: EventInfo): number {
  const local = new Date(now() + 2 * HOUR).toISOString();
  const day = Math.round((Date.parse(local.slice(0, 10)) - Date.parse(event.firstDay)) / DAY);
  return day * 2 + (local.slice(11, 16) >= event.midday ? 1 : 0);
}

function Places({ staff }: { staff: StaffState }) {
  const { event } = staff;
  const slot = slotIndexNow(event);
  const inside = new Set(staff.orders.filter((o) => o.stage === 'in' && o.status === 'paid').flatMap((o) => o.stays.filter((s) => overlaps(s.slots, [slot, slot + 1])).map((s) => s.unitId)));
  const status = (u: Unit) => (!u.open ? 'shut' : inside.has(u.id) ? 'in' : u.busy.some((b) => slot < 0 || overlaps(b, [slot, slot + 1])) ? 'busy' : 'free');
  const word = { shut: 'Closed', in: 'Here', busy: 'Booked', free: 'Free' };
  const kinds = ([['tent', 'Tents'], ['igitaka', 'Umbrellas'], ['room', 'Rooms']] as const).map(([kind, label]) => ({ kind, label, units: staff.units.filter((u) => u.kind === kind) })).filter(({ units }) => units.length);
  if (!kinds.length) return null;
  return (
    <section class="panel wide-panel"><div class="row between wrap"><h2>{t('Places to rest')}</h2><span class="key"><span><i class="c" />{t('Free')}</span><span><i />{t('Booked')}</span><span><i class="in" />{t('Here')}</span></span></div>
      <div class="places">{kinds.map(({ kind, label, units }) => {
        const taken = units.filter((u) => status(u) === 'busy' || status(u) === 'in').length;
        const open = units.filter((u) => u.open).length;
        return <div key={kind}><p class="row"><Icon name={kind} size={28} /><span><b>{t(label)}</b><br /><small>{taken === 0 ? t('All {n} are free', { n: open }) : taken >= open ? t('All {n} are booked', { n: open }) : t('{n} of {m} booked', { n: taken, m: open })}</small></span></p>
          <div class="dots" aria-hidden="true">{units.map((u) => <i key={u.id} class={status(u)} />)}</div></div>;
      })}</div>
      <details><summary>{t('See each one')}</summary><div class="board">{kinds.flatMap(({ units }) => units).map((u) => <span key={u.id} class={`spot ${status(u)}`}><b>{u.name}</b><small>{t(word[status(u)])}</small></span>)}</div></details>
    </section>
  );
}

export function Today({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const { event, me } = staff;
  const admin = has(staff, 'admin');
  const office = has(staff, 'admin', 'money');
  const shift = shiftNow(event, now());
  const own = me.shifts.find((n) => shiftStart(event, n + 1) > now());
  const served = staff.orders.filter((o) => o.usherId === me.id && o.stage === 'delivered').length;
  return (
    <>
      <PageHead title={t(admin ? 'Today' : 'My shift')} about={admin && own ? `${t(own === shift ? 'You’re on shift now' : 'Your next shift')}: ${dayOfShift(event, own)}, ${hoursOf(event, own)}` : undefined} />
      <Hero staff={staff} shift={shift} mine={!admin} />
      {stillUp(staff).map((m) => <Told key={m.id} message={m} />)}
      <Waiting staff={staff} />
      <Actions staff={staff} />
      {served > 0 && <p class="calm"><Icon name="done" size={28} />{plural(served, 'You’ve delivered 1 order. Thank you!', 'You’ve delivered {n} orders. Thank you!')}</p>}
      {office && <div class="panels">
        <FoodNow staff={staff} />
        <Places staff={staff} />
      </div>}
    </>
  );
}
