import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { localTime, overlaps, shiftNow, shiftStart } from '../../shared/time.ts';
import type { EventInfo, Message, Role, Slots, StaffState, StayKind, Unit } from '../../shared/types.ts';
import { dayOfShift, partOf } from './charts.tsx';
import { change } from './desk.ts';
import { t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { needRooms } from './rooms.tsx';
import { PageHead } from './shell.tsx';
import { now, useClock, uuid } from './store.ts';
import { Button, Chips, rwf, Select, Sheet, when } from './ui.tsx';

const has = (staff: StaffState, ...roles: Role[]) => roles.some((role) => staff.me.roles.includes(role));
const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n }));

export const stillUp = (staff: StaffState) => staff.messages.filter((m) => !m.until || Date.parse(m.until) > now());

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

/** The half day it is now, or null before the event. */
function halfNow(event: EventInfo): number | null {
  const [date = '', clock = ''] = localTime(now()).split('T');
  const half = Math.round((Date.parse(date) - Date.parse(event.firstDay)) / 86_400_000) * 2 + (clock >= event.midday ? 1 : 0);
  return half < 0 ? null : half;
}

type Spot = 'free' | 'busy' | 'in' | 'shut';
const SPOT: Record<Spot, string> = { shut: 'Closed', in: 'Here', busy: 'Booked', free: 'Free' };

function Places({ staff }: { staff: StaffState }) {
  const { event, units, roomTypes } = staff;
  const half = halfNow(event);
  const at = (slots: Slots) => half === null || overlaps(slots, [half, half + 1]);
  const inside = new Set(staff.orders.filter((o) => o.stage === 'in' && o.status === 'paid').flatMap((o) => o.stays.filter((s) => at(s.slots)).map((s) => s.unitId)));
  const spotOf = (u: Unit): Spot => (!u.open ? 'shut' : inside.has(u.id) ? 'in' : u.busy.some(at) ? 'busy' : 'free');
  const usedOf = (busy: Slots[]) => Math.max(0, ...(half === null ? Array.from({ length: event.days * 2 }, (_, i) => i) : [half]).map((i) => busy.filter((b) => overlaps(b, [i, i + 1])).length));
  const count = (used: number, all: number) => (used === 0 ? t('All {n} are free', { n: all }) : used >= all ? t('All {n} are booked', { n: all }) : t('{n} of {m} booked', { n: used, m: all }));
  const card = (kind: StayKind, title: string, note: string, tiles: ComponentChildren) => (
    <section class="card out stack" key={kind}><div class="row"><Glyph name={kind} tone="blue" /><span><h3>{t(title)}</h3><small>{note}</small></span></div>{tiles}</section>
  );
  const board = (kind: StayKind) => {
    const list = units.filter((u) => u.kind === kind);
    return list.length > 0 && <ul class="board">{list.map((u) => { const spot = spotOf(u); return <li key={u.id} class={`spot ${spot}`}><b><Icon name={kind} size={18} />{u.name}</b><small>{t(SPOT[spot])}</small></li>; })}</ul>;
  };
  const simple = (kind: 'tent' | 'igitaka', title: string) => {
    const open = units.filter((u) => u.kind === kind && u.open);
    return open.length > 0 && card(kind, title, count(open.filter((u) => spotOf(u) !== 'free').length, open.length), board(kind));
  };
  return (
    <section class="stack places">
      <div class="row between wrap"><h2>{t('Places to rest')}</h2><span class="key"><span><i />{t('Free')}</span><span><i class="busy" />{t('Booked')}</span><span><i class="in" />{t('Here')}</span></span></div>
      {simple('tent', 'Tents')}
      {simple('igitaka', 'Umbrellas')}
      {roomTypes.length > 0 && card('room', 'Rooms', count(usedOf(roomTypes.flatMap((r) => r.busy)), event.rooms), <>
        <ul class="board wide">{roomTypes.map((r) => {
          const used = usedOf(r.busy);
          return <li key={r.name} class={`spot ${used ? 'busy' : 'free'}`}><b><Icon name="room" size={18} />{t(r.name)}</b><small>{r.rooms === null ? used ? t('{n} booked', { n: used }) : t('None booked') : count(used, r.rooms)}</small></li>;
        })}</ul>
        {board('room')}
      </>)}
    </section>
  );
}

export const received = (staff: StaffState) => staff.payments.reduce((sum, p) => sum + (p.status === 'confirmed' ? p.amount ?? 0 : 0), 0) - staff.refunds.reduce((sum, f) => sum + f.amount, 0);

export function Home({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const [telling, setTelling] = useState(false);
  return (
    <>
      <PageHead title={t('Home')} about={t('{amount} approved so far', { amount: rwf(received(staff)) })} />
      {has(staff, 'admin') && <Waiting staff={staff} />}
      <Button kind="light" onClick={() => setTelling(true)}><Icon name="megaphone" />{t('Send a message')}</Button>
      {has(staff, 'admin') && <Places staff={staff} />}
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
