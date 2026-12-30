import { useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import type { StaffGuest, StaffState, StayKind } from '../../shared/types.ts';
import { book, change, type Want } from './desk.ts';
import { basketOf, Dishes, opensAt, phase, placeBody, placeMissing, PlacePick } from './guest.tsx';
import { Badge } from './guests.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { OrderMoney, VolunteerPay } from './money.tsx';
import { chosenLabel, firstFree, PickedStays, stayBody, StayPicker, stillFree, sumOf } from './stay.tsx';
import { problem, queued, useClock, uuid, type StayPick } from './store.ts';
import { Button, Chips, Empty, Field, rwf, Sheet } from './ui.tsx';

type What = StayKind | 'food' | 'care';
type Made = { id: string; what: What; total: number; about: string };
const jobOf = (made: Made) => `staff:/${made.what === 'care' ? 'care' : 'orders'}:${made.id}`;

export function Book({ staff, want }: { staff: StaffState; want: Want }) {
  const [turn, setTurn] = useState(0);
  return <Booking key={turn} staff={staff} want={turn ? {} : want} onNext={() => setTurn(turn + 1)} />;
}

function Booking({ staff, want, onNext }: { staff: StaffState; want: Want; onNext: () => void }) {
  const { event } = staff;
  useClock(30_000);
  const [id, setId] = useState(() => want.who ?? uuid());
  const [name, setName] = useState('');
  const [typed, setTyped] = useState('');
  const kinds: { value: What; label: string }[] = [
    ...(event.showTent ? [{ value: 'tent' as const, label: t('Tent') }] : []),
    ...(event.showRoom ? [{ value: 'room' as const, label: t('Room') }] : []),
    ...(event.showFood && event.sellFood ? [{ value: 'food' as const, label: t('Food') }] : []),
    ...(event.showCare ? [{ value: 'care' as const, label: t('Pastor') }] : []),
  ];
  const [what, setWhat] = useState<What | null>(want.what ?? null);
  const [picked, setPicks] = useState<StayPick[]>(() => { const first = want.what && firstFree(staff, want.what, want); return first ? [first] : []; });
  const [cart, setCart] = useState<Record<string, number>>({});
  const [place, setPlace] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  const guest = staff.guests.find((g) => g.id === id);
  const phone = cleanPhone(typed);
  const needle = name.trim().toLowerCase();
  const alike = guest ? [] : staff.guests.filter((g) => (phone && g.phone === phone) || (needle.length > 2 && g.name.toLowerCase().includes(needle))).slice(0, 3);
  const stay = what === 'tent' || what === 'igitaka' || what === 'room' ? what : null;
  const picks = stillFree(staff, picked);
  const basket = basketOf(staff.dishes, cart);
  const total = stay ? sumOf(picks) : what === 'food' ? basket.total : 0;
  const when = phase(staff);
  const closed = (what === 'food' && when !== 'open') || (what === 'care' && when === 'after');
  const needsPlace = what === 'care' && when === 'open';
  const ready = stay ? picks.length > 0 : what === 'food' ? basket.count > 0 : what === 'care';
  const orders = staff.orders.filter((o) => o.guestId === id);

  const clear = () => { setMade(null); setWhat(null); setPicks([]); setCart({}); setPlace(null); setError(''); };
  const pickWhat = (next: What) => { setWhat(next); setPicks([]); setError(''); };

  const submit = async () => {
    if (!what) return;
    if (!guest && name.trim().length < 2) return setError(t('Write their name.'));
    if (!guest && typed.trim() && !phone) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    if (!guest && what === 'care' && when === 'before' && !phone) return setError(t('A pastor needs a phone number to call them.'));
    if (needsPlace && placeMissing(place)) return setError(t(place ? 'Write the room number.' : 'Choose where they are.'));
    setError('');
    setBusy(true);
    const called = guest?.name ?? name.trim();
    const saved = !!guest || await change('PUT', `/guests/${id}`, { name: called, phone: phone ?? '' }, { label: `${t('Guest')}: ${called}` });
    const next = { id: uuid(), what, total, about: stay ? chosenLabel(stay, picks) : what === 'food' ? t('{n} food items', { n: basket.count }) : t('Pastor') };
    const body = stay ? stayBody(stay, picks) : what === 'food' ? { kind: 'food', total, lines: basket.lines }
      : { topic: 'private', wanted: null, note: '', ...placeBody(needsPlace ? place : null), pastorId: null, told: true, toldAdmins: true };
    if (saved && await change('POST', what === 'care' ? '/care' : '/orders', { id: next.id, ...body }, { as: id, also: next.id, label: `${called}: ${next.about}` })) setMade(next);
    setBusy(false);
  };

  if (made) return <Finish staff={staff} made={made} guest={guest} guestId={id} onMore={clear} onNext={onNext} />;
  return (
    <Sheet wide firm title={t('Book for someone')} onClose={() => book(null)}><div class="booking">
      <section class="stack">
        <h2>{t('Who is it for?')}</h2>
        {guest ? <div class="card out row between"><span class="grow"><b>{guest.name}</b><br /><small>{guest.phone || guest.code}</small></span><Button kind="light" class="small" onClick={onNext}>{t('Someone else')}</Button></div> : <>
          <Field label={t('Full name')} value={name} onValue={(v) => { setName(v); setError(''); }} />
          {alike.length > 0 && <div class="stack"><small>{t('Already here? Tap their name.')}</small>{alike.map((g) => <button type="button" class="room" key={g.id} onClick={() => setId(g.id)}><span class="grow"><b>{g.name}</b><br /><small>{g.phone || g.code}</small></span><Icon name="next" /></button>)}</div>}
          <Field label={t('Phone (leave empty if they have none)')} type="tel" inputMode="tel" placeholder="078 123 4567" value={typed} onValue={(v) => { setTyped(v); setError(''); }} />
        </>}
      </section>
      <section class="stack">
        <h2>{t('What do they need?')}</h2>
        <Chips label={t('What do they need?')} value={what} options={kinds} onPick={pickWhat} />
      </section>
      {what && <section class="stack">
        {!closed && what !== 'care' && <h2>{t(what === 'food' ? 'Choose the food' : 'Choose a time and place')}</h2>}
        {closed ? <Empty icon="clock" title={what === 'food' ? opensAt(staff) : t('The event has ended.')} />
          : stay ? <StayPicker key={stay} guest={staff} kind={stay} picks={picks} onPicks={(p) => { setPicks(p); setError(''); }} />
          : what === 'food' ? <div class="list"><Dishes dishes={staff.dishes} cart={cart} serving onChange={(dish, by) => setCart((c) => ({ ...c, [dish]: Math.max(0, (c[dish] ?? 0) + by) }))} /></div>
          : what === 'care' && <p class="muted">{t(when === 'before' ? 'A pastor will call them to agree on a time and place.' : 'A pastor will come to them.')} {t('Tell them first: the pastors, deacons and admins will see their name, phone number and request.')}</p>}
        {needsPlace && !closed && ready && <PlacePick title={t('Where are they?')} all={staff.units} orders={orders} here={null} value={place} onPick={(p) => { setPlace(p); setError(''); }} />}
      </section>}
      {ready && !closed && <>
        {stay && <PickedStays guest={staff} kind={stay} picks={picks} onPicks={setPicks} />}
        <div class="submit">
          {error && <p class="error" role="alert">{error}</p>}
          <Button class="split" disabled={busy} onClick={() => void submit()}><span>{t(busy ? 'One moment…' : what === 'care' ? 'Ask for a pastor' : stay ? 'Book' : 'Order')}</span>{what !== 'care' && <span>{rwf(total)}</span>}</Button>
        </div>
      </>}
    </div></Sheet>
  );
}

function Finish({ staff, made, guest, guestId, onMore, onNext }: { staff: StaffState; made: Made; guest: StaffGuest | undefined; guestId: string; onMore: () => void; onNext: () => void }) {
  const [printing, setPrinting] = useState(false);
  const office = staff.me.roles.includes('admin') || staff.me.roles.includes('money');
  const order = staff.orders.find((o) => o.id === made.id);
  const failed = problem(jobOf(made));
  const waiting = !!queued(jobOf(made));
  const done = made.what === 'care' || made.total === 0 || order?.status === 'paid';
  const title = failed ? t('That didn’t go through') : waiting ? t('Not sent yet') : made.what === 'care' ? t('A pastor has been asked') : done ? t('All done') : t('Booked. Now the payment.');
  return (
    <Sheet wide firm title={title} onClose={() => book(null)}><div class="booking">
      <p>{guest?.name}, {made.about}</p>
      {failed ? <p class="error" role="alert">{t(failed.message)}</p>
        : waiting ? <p class="card yellow">{t(made.what === 'care' ? 'It sends by itself when there is internet.' : 'It sends by itself when there is internet. Don’t take any money before that.')}</p>
        : !done && <>
          <div><span class="amount">{rwf(made.total)}</span>{order?.status !== 'checking' && <p class="muted">{t('Kept for {n} minutes until it is paid.', { n: staff.event.holdMinutes })}</p>}</div>
          {!office ? <VolunteerPay order={order ?? { id: made.id, kind: made.what === 'care' ? 'food' : made.what, total: made.total, confirmed: 0, status: 'unpaid' }} guestId={guestId} staff={staff} />
            : order ? <OrderMoney order={order} staff={staff} /> : <p class="muted">{t('One moment…')}</p>}
        </>}
      {done && !waiting && !failed && guest?.code && <div class="card stack"><span><small>{t('Their code')}</small><br /><span class="code">{guest.code}</span></span>
        <Button kind="light" onClick={() => setPrinting(true)}><Icon name="print" />{t('Print their pass')}</Button></div>}
      <div class="two"><Button kind="light" onClick={onMore}>{t(failed ? 'Choose again' : 'Book more for them')}</Button><Button kind={done ? 'main' : 'light'} onClick={onNext}>{t('Next person')}</Button></div>
      {printing && guest && <Badge guest={guest} onDone={() => setPrinting(false)} />}
    </div></Sheet>
  );
}
