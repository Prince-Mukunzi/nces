import { useState } from 'preact/hooks';
import { crowdOf, headcount } from '../../shared/crowd.ts';
import { comesTo, overlaps, shiftNow, shiftStart } from '../../shared/time.ts';
import type { EventInfo, Role, StaffGuest, StaffState, Unit } from '../../shared/types.ts';
import { dayOfShift, hoursOf, num, partOf, Ring, ShiftChart } from './charts.tsx';
import { change } from './desk.ts';
import { t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { SearchBox } from './list.tsx';
import { PageHead } from './shell.tsx';
import { helpGuest, now, useClock } from './store.ts';
import { Button, Empty, Field, go, Sheet } from './ui.tsx';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inTime = (ms: number) => (ms >= 2 * DAY ? t('in {n} days', { n: Math.floor(ms / DAY) }) : ms >= 2 * HOUR ? t('in {n} hours', { n: Math.floor(ms / HOUR) }) : t('in {n} minutes', { n: Math.max(1, Math.ceil(ms / 60_000)) }));
const has = (staff: StaffState, ...roles: Role[]) => roles.some((role) => staff.me.roles.includes(role));
const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n }));

export function shape(guests: StaffGuest[]): string {
  const of = (party: StaffGuest['party']) => guests.filter((g) => g.party === party).length;
  const parts = [[of('family'), '1 family', '{n} families'], [of('group'), '1 small group', '{n} small groups'], [of('individual'), '1 person on their own', '{n} people on their own']] as const;
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many)).join(', ');
}

function Hero({ staff, crowd, shift, mine }: { staff: StaffState; crowd: ReturnType<typeof crowdOf>; shift: number | null; mine: boolean }) {
  const { event, me } = staff;
  const time = now();
  const guests = staff.guests.filter((g) => g.registered);
  const own = mine && me.shifts.length > 0;
  const next = own ? me.shifts.find((n) => shiftStart(event, n + 1) > time) ?? null : shift ?? (time < shiftStart(event, 1) ? 1 : null);
  const onNow = next !== null && next === shift;
  const crew = next === null ? [] : staff.crew.filter((c) => c.name !== me.name && c.shifts.includes(next));

  if (next === null) {
    const done = time >= shiftStart(event, event.shifts + 1);
    return <section class="now"><div class="now-text"><span class="eyebrow">{t(done ? 'The event has ended.' : 'Your shifts are done')}</span><h2>{t('Thank you for serving')}</h2>
      {has(staff, 'admin') && done && <a class="btn light" href="#/team/story"><Icon name="story" />{t('See our story')}</a>}</div>
      <Ring value={1} max={1} big={num(headcount(staff.guests.filter((g) => g.visits.length > 0)) || crowd.total)} small={t('people')} /></section>;
  }
  const part = partOf(event, next);
  const expected = crowd.shifts[next - 1]?.expected ?? 0;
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
        {before && guests.length > 0 && <p><b>{shape(guests)}</b></p>}
        {own && <p>{crew.length ? `${t('With you')}: ${crew.map((c) => c.name).join(', ')}` : t('Nobody else is on this shift yet.')}</p>}
        {mine && !own && <p>{t('You can help in any shift.')}</p>}
      </div>
      {onNow ? <Ring value={crowd.here} max={expected} big={num(crowd.here)} small={expected ? t('here of {n} expected', { n: num(expected) }) : t('people here')} />
        : <Ring value={0} max={1} big={num(before ? crowd.total : expected)} small={t(before ? 'signed up' : 'people expected')} />}
    </section>
  );
}

function TakeOrder({ staff, onClose }: { staff: StaffState; onClose: () => void }) {
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const found = staff.guests.filter((g) => !needle || `${g.name} ${g.code} ${g.phone}`.toLowerCase().includes(needle)).sort((a, b) => Number(b.arrived) - Number(a.arrived));
  return (
    <Sheet title={t('Who is it for?')} onClose={onClose}>
      <SearchBox label={t('Find by name or code')} value={find} onValue={setFind} />
      <div class="stack">{found.slice(0, 8).map((g) => <button type="button" class="room" key={g.id} onClick={() => { helpGuest(g); go('#/'); }}><span class="grow"><b>{g.name}</b><br /><small>{g.code}</small></span><Icon name="next" /></button>)}</div>
      {!found.length && <p>{t(needle ? 'Nothing matches.' : 'Nobody has registered yet')}</p>}
      <a class="btn light" href="#/team/guests/add"><Icon name="addPerson" />{t('Someone new')}</a>
    </Sheet>
  );
}

function TellEveryone({ event, onClose }: { event: EventInfo; onClose: () => void }) {
  const [notice, setNotice] = useState(event.notice);
  const send = async (text: string) => { if (await change('PUT', '/notice', { notice: text }, { label: t('Tell everyone'), done: t(text ? 'Everyone can see it now.' : 'Message removed.') })) onClose(); };
  return (
    <Sheet title={t('Tell everyone')} onClose={onClose}>
      <form class="form" onSubmit={(e) => { e.preventDefault(); void send(notice.trim()); }}>
        <Field label={t('Your message')} maxLength={200} value={notice} onValue={setNotice} hint={t('It shows at the top of every guest’s home screen.')} />
        <Button type="submit" disabled={!notice.trim()}><Icon name="megaphone" />{t('Send')}</Button>
        {event.notice && <Button kind="text" onClick={() => send('')}>{t('Remove the message')}</Button>}
      </form>
    </Sheet>
  );
}

type Action = { icon: IconName; label: string; to: string | (() => void); show: boolean };

function Actions({ staff }: { staff: StaffState }) {
  const [open, setOpen] = useState<'' | 'order' | 'tell'>('');
  const door = has(staff, 'usher', 'money', 'admin');
  const scan = 'BarcodeDetector' in window;
  const actions: Action[] = [
    { icon: scan ? 'signs' : 'search', label: t(scan ? 'Scan a pass' : 'Check someone in'), to: scan ? '#/team/guests/scan' : '#/team/guests', show: door },
    { icon: 'orders', label: t('Take an order'), to: () => setOpen('order'), show: door },
    { icon: 'addPerson', label: t('Add a person'), to: '#/team/guests/add', show: door },
    { icon: 'deliver', label: t('Deliver food'), to: '#/team/deliver', show: has(staff, 'usher') },
    { icon: 'payments', label: t('Check payments'), to: '#/team/payments', show: has(staff, 'money', 'admin') },
    { icon: 'care', label: t('See who needs a pastor'), to: '#/team/care', show: has(staff, 'care') },
    { icon: 'map', label: t('Find a place'), to: '#/map', show: !has(staff, 'admin', 'money') },
    { icon: 'megaphone', label: t('Tell everyone'), to: () => setOpen('tell'), show: has(staff, 'admin') },
  ];
  return (
    <section class="stack" aria-label={t('Quick actions')}>
      <div class="quick">{actions.filter((a) => a.show).map(({ icon, label, to }) => typeof to === 'string'
        ? <a class="tile blue" key={label} href={to}><Glyph name={icon} /><b>{label}</b></a>
        : <button type="button" class="tile blue" key={label} onClick={to}><Glyph name={icon} /><b>{label}</b></button>)}</div>
      {open === 'order' && <TakeOrder staff={staff} onClose={() => setOpen('')} />}
      {open === 'tell' && <TellEveryone event={staff.event} onClose={() => setOpen('')} />}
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
    [has(staff, 'care') ? staff.care.filter((c) => c.status === 'new').length : has(staff, 'admin') ? staff.careWaiting : 0, '1 person is waiting for a pastor', '{n} people are waiting for a pastor', has(staff, 'care') ? 'care' : 'orders', 'care'],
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

function Coming({ staff, crowd, shift }: { staff: StaffState; crowd: ReturnType<typeof crowdOf>; shift: number | null }) {
  const { event, me } = staff;
  const mine = me.roles.includes('admin') ? [] : me.shifts;
  const busiest = crowd.shifts.reduce((best, s, i) => (s.expected > (crowd.shifts[best - 1]?.expected ?? 0) ? i + 1 : best), 1);
  const [picked, setPicked] = useState<number | null>(null);
  const chosen = picked ?? shift ?? mine.find((n) => shiftStart(event, n + 1) > now()) ?? busiest;
  const one = crowd.shifts[chosen - 1] ?? { expected: 0, came: 0 };
  const started = shiftStart(event, chosen) <= now();
  const guests = staff.guests.filter((g) => g.registered && comesTo(event, g, chosen));
  const unsure = headcount(staff.guests.filter((g) => g.registered && !g.days.length && !g.shifts.length));
  const crew = staff.crew.filter((c) => c.shifts.includes(chosen));
  const anytime = staff.crew.filter((c) => !c.shifts.length && c.roles.includes('usher')).length;
  const part = partOf(event, chosen);
  const anyone = crowd.shifts.some((s) => s.expected || s.came);
  return (
    <section class="panel coming">
      <div class="row between wrap"><h2>{t('When people are coming')}</h2>{crowd.shifts.some((s) => s.came > 0) && <span class="key"><span><i />{t('Expected')}</span><span><i class="in" />{t('Came')}</span></span>}</div>
      {anyone ? <><ShiftChart event={event} shifts={crowd.shifts} current={shift} mine={mine} selected={chosen} onPick={setPicked} />
        <div class="chosen" aria-live="polite">
          <Glyph name={part.icon} /><div class="grow"><b>{dayOfShift(event, chosen)}, {part.name}</b><small>{hoursOf(event, chosen)}</small></div>
          <p><b>{plural(one.expected, '1 person expected', '{n} people expected')}</b>{started && <>, {t('{n} came', { n: one.came })}</>}{guests.length > 0 && <><br /><small>{shape(guests)}</small></>}</p>
          <p><b>{crew.length ? crew.map((c) => c.name).join(', ') : t(anytime ? 'Anyone can help' : 'Nobody is serving yet')}</b>{crew.length > 0 && <><br /><small>{t('Serving in this shift')}</small></>}</p>
        </div></>
        : <Empty icon="guests" title={t(staff.guests.some((g) => g.registered) ? 'Nobody has chosen a time yet' : 'Nobody has registered yet')} text={t('This chart fills in as people say when they’re coming.')} />}
      {unsure > 0 && <p class="muted">{plural(unsure, '1 more person isn’t sure when they’ll come.', '{n} more people aren’t sure when they’ll come.')}</p>}
    </section>
  );
}

function Who({ staff }: { staff: StaffState }) {
  const guests = staff.guests.filter((g) => g.registered);
  const total = headcount(guests);
  if (!total) return null;
  const of = (party: StaffGuest['party']) => guests.filter((g) => g.party === party);
  const children = guests.reduce((n, g) => n + (g.party === 'individual' ? Number(g.ageGroup === 'child') : g.children), 0);
  const kinds = [{ key: 'a', icon: 'home', list: of('family'), one: '1 family', many: '{n} families' }, { key: 'b', icon: 'guests', list: of('group'), one: '1 small group', many: '{n} small groups' }, { key: 'c', icon: 'person', list: of('individual'), one: '1 person on their own', many: '{n} people on their own' }] as const;
  return (
    <section class="panel"><h2>{t('Who is coming')}</h2>
      <div class="share" aria-hidden="true">{kinds.map(({ key, list }) => list.length > 0 && <i key={key} class={key} style={`flex-grow:${headcount(list)}`} />)}</div>
      <ul class="who">{kinds.map(({ key, icon, list, one, many }) => list.length > 0 && <li key={key}><i class={key}><Icon name={icon} size={22} /></i><span class="grow"><b>{plural(list.length, one, many)}</b></span><span>{plural(headcount(list), '1 person', '{n} people')}</span></li>)}
        {children > 0 && <li><i><Icon name="child" size={22} /></i><span class="grow"><b>{plural(children, '1 of them is a child', '{n} of them are children')}</b></span></li>}</ul>
    </section>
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
  const inside = new Set(staff.orders.filter((o) => o.stage === 'in' && o.status === 'paid').map((o) => o.unitId));
  const status = (u: Unit) => (!u.open ? 'shut' : inside.has(u.id) ? 'in' : u.busy.some((b) => slot < 0 || overlaps(b, [slot, slot + 1])) ? 'busy' : 'free');
  const word = { shut: 'Closed', in: 'Here', busy: 'Booked', free: 'Free' };
  const kinds = ([['tent', 'Tents'], ['igitaka', 'Imitaka'], ['room', 'Rooms']] as const).map(([kind, label]) => ({ kind, label, units: staff.units.filter((u) => u.kind === kind) })).filter(({ units }) => units.length);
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
  const crowd = has(staff, 'usher', 'money', 'admin') ? crowdOf(event, staff.guests, now()) : staff.crowd;
  const shift = shiftNow(event, now());
  const served = staff.orders.filter((o) => o.usherId === me.id && o.stage === 'delivered').length;
  return (
    <>
      <PageHead title={t(admin ? 'Today' : 'My shift')} />
      <Hero staff={staff} crowd={crowd} shift={shift} mine={!admin} />
      {event.notice && <p class="told"><Icon name="megaphone" /><span class="grow">{event.notice}</span></p>}
      <Waiting staff={staff} />
      <Actions staff={staff} />
      {served > 0 && <p class="calm"><Icon name="done" size={28} />{plural(served, 'You’ve delivered 1 order. Thank you!', 'You’ve delivered {n} orders. Thank you!')}</p>}
      <div class="panels">
        <Coming staff={staff} crowd={crowd} shift={shift} />
        {office && <Who staff={staff} />}
        {office && <FoodNow staff={staff} />}
        {office && <Places staff={staff} />}
      </div>
    </>
  );
}
