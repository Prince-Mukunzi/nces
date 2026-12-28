import { useState } from 'preact/hooks';
import { shiftNow, shiftStart } from '../../shared/time.ts';
import { forHotel } from '../../shared/money.ts';
import type { Message, StaffState, StayKind, Unit } from '../../shared/types.ts';
import { dayOfShift, partOf } from './charts.tsx';
import { book, change } from './desk.ts';
import { t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { placeRows, Places } from './places.tsx';
import { needRooms } from './rooms.tsx';
import { PageHead } from './shell.tsx';
import { now, useClock, uuid } from './store.ts';
import { Button, Chips, rwf, Select, Sheet, when } from './ui.tsx';

const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n }));

export const stillUp = (staff: StaffState) => staff.messages.filter((m) => !m.until || Date.parse(m.until) > now());

export const removeMessage = (m: Message) => void change('DELETE', `/messages/${m.id}`, {}, { label: t('Remove the message'), done: t('Message removed.') });

export function Told({ message, onRemove }: { message: Message; onRemove?: () => void }) {
  return <p class="told"><Icon name="megaphone" /><span class="grow">{message.text}<br /><small>{message.place ? t('For {place}', { place: message.place }) : t('For everyone')}, {message.until ? t('until {time}', { time: when(message.until) }) : t('until you remove it')}</small></span>
    {onRemove && <Button kind="light" class="small" onClick={onRemove}>{t('Remove')}</Button>}</p>;
}

type Lasts = '30' | '60' | '180' | 'shift' | 'open';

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
  const name = (u: Unit) => (u.label ? `${u.name}, ${t(u.label)}` : u.name);
  const kinds = [['hall', 'Halls'], ['desk', 'Desks'], ['tent', 'Tents'], ['room', 'Rooms']] as const;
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
      {live.length > 0 && <section class="stack"><h3>{t('Showing now')}</h3>{live.map((m) => <Told key={m.id} message={m} onRemove={() => removeMessage(m)} />)}</section>}
    </Sheet>
  );
}
const codeOnly = (kind: Unit['kind']) => kind !== 'hall' && kind !== 'desk';

function Waiting({ staff }: { staff: StaffState }) {
  const { event, orders } = staff;
  const volunteers = staff.team.filter((m) => m.active && m.roles.includes('usher'));
  const empty = volunteers.length > 0 && volunteers.every((m) => m.shifts.length)
    ? Array.from({ length: event.shifts }, (_, i) => i + 1).filter((n) => shiftStart(event, n + 1) > now() && !volunteers.some((m) => m.shifts.includes(n))) : [];
  const firstEmpty = empty[0];
  const items: [number, string, string, string, IconName][] = [
    [orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage === 'new').length, '1 food order has nobody to deliver it', '{n} food orders have nobody to deliver them', 'deliver', 'deliver'],
    [staff.payments.filter((p) => p.status === 'checking').length, '1 payment is waiting to be checked', '{n} payments are waiting to be checked', 'orders', 'payments'],
    [orders.filter((o) => o.status === 'stuck').length, '1 booking needs your help', '{n} bookings need your help', 'orders', 'alert'],
    [staff.careWaiting, '1 person is waiting for a pastor', '{n} people are waiting for a pastor', 'care', 'care'],
    [needRooms(orders).length, '1 room booking needs a room number', '{n} room bookings need a room number', 'locations/room', 'room'],
    [staff.team.filter((m) => m.active && !m.shifts.length).length, '1 person on the team has no shift', '{n} people on the team have no shift', 'people', 'people'],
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

/** Money approved for one side, less what was given back. Church and hotel money are never added together. */
export const received = (staff: StaffState, hotel: boolean) => {
  const rooms = new Set(staff.orders.filter((o) => forHotel(o.kind)).map((o) => o.id));
  const sum = (list: { orderId: string; amount: number | null }[]) => list.reduce((n, p) => n + (rooms.has(p.orderId) === hotel ? p.amount ?? 0 : 0), 0);
  return sum(staff.payments.filter((p) => p.status === 'confirmed')) - sum(staff.refunds);
};
export const usesHotel = (staff: StaffState) => staff.event.showRoom || staff.orders.some((o) => forHotel(o.kind));

type Stat = { label: string; icon: IconName; big: string; of?: number; used?: number; note: string; to?: string; row?: StayKind };

function Stats({ staff }: { staff: StaffState }) {
  const { orders } = staff;
  const places = placeRows(staff).map(({ kind, title, used, all }): Stat => ({ label: title, icon: kind, big: String(used), of: all, used, note: t('{n} free', { n: all - used }), row: kind }));
  const paid = orders.filter((o) => o.status === 'paid');
  const stays = paid.filter((o) => o.kind !== 'food');
  const food = paid.filter((o) => o.kind === 'food');
  const owed = (hotel: boolean) => orders.filter((o) => forHotel(o.kind) === hotel && (o.status === 'unpaid' || o.status === 'checking')).reduce((sum, o) => sum + o.total - o.confirmed, 0);
  const stats: Stat[] = [
    ...places,
    { label: 'Guests', icon: 'guests', big: String(staff.guests.length), note: t('{n} to check in', { n: stays.filter((o) => o.stage === 'new').length }), to: 'guests' },
    { label: 'Church money', icon: 'payments', big: rwf(received(staff, false)), note: t('{amount} not paid yet', { amount: rwf(owed(false)) }), to: 'orders' },
    ...(usesHotel(staff) ? [{ label: 'DOVE Hotel rooms', icon: 'room' as const, big: rwf(received(staff, true)), note: t('{amount} not paid yet', { amount: rwf(owed(true)) }), to: 'orders/hotel' }] : []),
    { label: 'Food orders', icon: 'food', big: String(food.length), note: t('{n} to deliver', { n: food.filter((o) => o.stage !== 'delivered').length }), to: 'deliver' },
  ];
  return (
    <div class="stat-grid">{stats.map((s) => {
      const inside = <><span class="row between"><b>{t(s.label)}</b><Icon name={s.icon} /></span><span class="big">{s.big}{s.of !== undefined && <small> / {s.of}</small>}</span>
        {s.of !== undefined && <i class="meter"><u style={`width: ${s.of ? Math.round(((s.used ?? 0) / s.of) * 100) : 0}%`} /></i>}<small>{s.note}</small></>;
      return s.to ? <a key={s.label} class="stat" href={`#/team/${s.to}`}>{inside}</a> : <button type="button" key={s.label} class="stat" onClick={() => document.getElementById(`row-${s.row}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{inside}</button>;
    })}</div>
  );
}

export function Home({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const [telling, setTelling] = useState(false);
  return (
    <>
      <PageHead title={t('Home')}>
        <Button kind="light" onClick={() => setTelling(true)}><Icon name="megaphone" />{t('Send a message')}</Button>
        <Button onClick={() => book({})}><Icon name="addPerson" />{t('Book for someone')}</Button></PageHead>
      <Waiting staff={staff} />
      <Stats staff={staff} />
      <Places staff={staff} />
      {telling && <Tell staff={staff} onClose={() => setTelling(false)} />}
    </>
  );
}

const MANAGE: [string, string, IconName][] = [['menu', 'Menu', 'menu'], ['locations', 'Places', 'locations'], ['people', 'Team', 'people'], ['care', 'Pastor requests', 'care'], ['reports', 'Reports', 'reports'], ['event', 'Settings', 'event']];

export const Manage = () => (
  <>
    <PageHead title={t('Manage')} />
    <div class="quick">{MANAGE.map(([to, label, icon]) => <a class="tile blue" key={to} href={`#/team/${to}`}><Glyph name={icon} /><b>{t(label)}</b></a>)}</div>
  </>
);
