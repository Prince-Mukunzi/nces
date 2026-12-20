import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { choices, orderRef, overlaps, slotsLabel, stayPrice, type Choice } from '../../shared/time.ts';
import type { Care as CareRequest, GuestState, Order, StayKind, Topic, Unit } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { enqueue, now, problem, profileJob, queued, refresh, saveProfile, send, setCart, setHere, store, useStore, uuid, type Job, type Want } from './store.ts';
import { Button, buzz, Chevron, Chips, dishIcon, Field, go, Head, icons, LangSwitch, Logo, rwf, Sheet, when } from './ui.tsx';

const TOPICS: [Topic, string][] = [['prayer', 'Prayer'], ['counselling', 'Counselling'], ['family', 'Family'], ['other', 'Something else'], ['private', 'I’d rather not say']];

export const kindName = (kind: StayKind) => t({ tent: 'Tent', igitaka: 'Igitaka', room: 'Room' }[kind]);
export const titleOf = (o: Order) => (o.kind === 'food' ? o.lines.map((l) => `${l.qty} ${t(l.name)}`).join(', ') : `${kindName(o.kind)} ${o.unitName ?? ''}`);

export function statusOf(o: Order): string {
  if (o.status === 'unpaid') return t('Waiting for payment');
  if (o.status === 'checking') return t('Checking your payment');
  if (o.status === 'stuck') return t('Come to the information desk');
  if (o.status === 'expired') return t('Not paid in time');
  if (o.status === 'cancelled') return t('Cancelled');
  return t({ new: o.kind === 'food' ? 'Paid, finding a volunteer' : 'Confirmed', accepted: 'Being prepared', onway: 'On its way', delivered: 'Delivered', in: 'Checked in', out: 'Finished' }[o.stage]);
}
export const stepOf = (o: Order) => (o.status !== 'paid' ? 0 : { new: 1, accepted: 2, onway: 3, delivered: 4, in: 4, out: 4 }[o.stage]);
export const active = (o: Order) => o.status === 'unpaid' || o.status === 'checking' || o.status === 'stuck' || (o.status === 'paid' && o.stage !== 'delivered' && o.stage !== 'out');

function useGuest(): GuestState | null {
  return useStore().guest;
}

export function Brand() {
  const [church = '', ...service] = (useGuest()?.event.church ?? '').split(',');
  return <div class="brand"><Logo size={50} /><span class="grow"><b>{church}</b>{service.length > 0 && <><br /><span>{service.join(',').trim()}</span></>}</span><LangSwitch /></div>;
}

export function useQr(text: string | undefined) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!text) return;
    void import('qrcode-generator').then(({ default: make }) => {
      const code = make(0, 'M');
      code.addData(text);
      code.make();
      setSrc(code.createDataURL(8, 0));
    }).catch(() => undefined);
  }, [text]);
  return src;
}

export function Ticket({ open = true }: { open?: boolean }) {
  const me = useGuest()?.me;
  const qr = useQr(me ? `NTORA:${me.code}` : undefined);
  if (!me) return <p><b>{t('Your pass is on its way')}</b><br />{t('It appears when you have internet.')}</p>;
  return (
    <>
      <span class="row between ticket-top"><span class="grow"><b>{me.name}</b><br /><small>{t('Show this, or say your code')}</small></span><span class="code">{me.code}</span></span>
      <span class="qrbox">{qr && <img src={qr} alt={open ? t('Your code') : ''} />}</span>
    </>
  );
}

const PULL = 60;

function PullPass({ children }: { children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ from: number; by: number } | null>(null);
  const toggle = (to: boolean) => { if (to !== open) buzz(); setOpen(to); };
  const begin = (e: TouchEvent) => { drag.current = scrollY <= 0 && e.touches.length === 1 ? { from: e.touches[0]?.clientY ?? 0, by: 0 } : null; };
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
      <button type="button" class="ticket" aria-expanded={open} aria-label={t(open ? 'Hide my pass' : 'Show my pass')} onClick={() => toggle(!open)}><Ticket open={open} /></button>
      <main class="home body" ref={sheet}><i class="grab" aria-hidden="true" />{children}</main>
    </div>
  );
}

const NEXT: Record<Want, [title: string, about: string, href: string, show: 'showFood' | 'showTent' | 'showRoom' | 'showCare']> = {
  room: ['Pick your room', 'A place to sleep for the night', '#/room', 'showRoom'],
  tent: ['Pick your tent', 'Your own quiet place for the day', '#/tent', 'showTent'],
  food: ['Order food', 'A volunteer brings it to you', '#/food', 'showFood'],
  care: ['Talk to a pastor', 'It’s free, and only the pastors see this.', '#/care', 'showCare'],
};
const TILES: [Want, string][] = [['food', 'Order food'], ['tent', 'Book a tent'], ['room', 'Get a room'], ['care', 'Talk to a pastor']];

export function Home() {
  const guest = useGuest();
  const { offline, own, wants: mine } = useStore();
  const wants = own ? [] : mine;
  const live = guest?.orders.filter(active) ?? [];
  const urgent = live.find((o) => o.status === 'stuck') ?? live.find((o) => o.status === 'unpaid') ?? live.find((o) => o.kind === 'food' && o.status === 'paid') ?? live[0];
  const e = guest?.event;
  const has = (want: Want) => (want === 'care' ? !!guest?.care.length : !!guest?.orders.some((o) => o.status !== 'cancelled' && o.status !== 'expired' && (o.kind === want || (want === 'tent' && o.kind === 'igitaka'))));
  const next = e ? wants.filter((w) => e[NEXT[w][3]] && !has(w)) : [];
  const rest = e ? TILES.filter(([w]) => e[NEXT[w][3]] && !next.includes(w)) : [];
  const known = !!guest?.me || !!queued('registration');
  const heading = t(next.length ? 'Anything else?' : 'What do you need?');
  const content = (
    <>
      {!guest && <p class="card">{offline ? t('Connect to the internet once to see what is available.') : t('One moment…')}</p>}
      {e?.notice && <p class="card yellow"><b>{e.notice}</b></p>}
      {urgent && (
        <a class="card out" href={`#/order/${urgent.id}`}>
          <span class="row between"><span class="grow"><b>{statusOf(urgent)}</b><br /><small>{titleOf(urgent)}</small></span><Chevron /></span>
          {urgent.kind === 'food' && urgent.status === 'paid' && <span class="steps">{[1, 2, 3, 4].map((n) => <i key={n} class={stepOf(urgent) >= n ? 'on' : ''} />)}</span>}
        </a>
      )}
      {guest?.care.map((c) => <CareCard key={c.id} care={c} />)}
      {guest && !guest.me?.registered && !queued('registration') && (
        <a class="card row" href="#/welcome"><span class="grow"><b>{t('Get your pass')}</b><br /><small>{t('A few quick questions, about a minute')}</small></span><Chevron /></a>
      )}
      {next.length > 0 && <section class="stack"><h2>{t('Next for you')}</h2>
        {next.map((w, i) => <a key={w} class={`next ${i % 2 ? 'blue' : 'yellow'}`} href={NEXT[w][2]}>{icons[w]}<span class="grow"><b>{t(NEXT[w][0])}</b><br /><small>{t(NEXT[w][1])}</small></span><Chevron /></a>)}</section>}
      {rest.length > 0 && <h2>{heading}</h2>}
      {rest.length > 0 && <nav class="tiles" aria-label={heading}>
        {rest.map(([w, label], i) => <a key={w} class={`tile ${i % 4 === 0 || i % 4 === 3 ? 'yellow' : 'blue'}`} href={NEXT[w][2]}>{icons[w]}{t(label)}</a>)}
      </nav>}
      {guest && <a class="card row" href="#/map">{icons.map}<b class="grow">{t('Find your way')}</b><Chevron /></a>}
      {guest?.orders.length ? <a class="btn light wide" href="#/pass">{t('My bookings')}</a>
        : guest && !guest.me && <a class="btn text" href="#/recover">{t('I booked on another phone')}</a>}
    </>
  );
  return <><Brand />{known ? <PullPass>{content}</PullPass> : <main class="body">{content}</main>}</>;
}

function CareCard({ care }: { care: CareRequest }) {
  const [error, setError] = useState('');
  const cancel = async () => {
    const reply = await send('DELETE', `/care/${care.id}`, store.profile.token);
    if (reply.ok) await refresh();
    else setError(t(reply.message));
  };
  const place = care.meetPlace || care.place;
  return (
    <div class="card">
      <b>{care.status === 'assigned' ? care.meetAt ? t('{name} will meet you at {place}, {time}', { name: care.helper, place, time: when(care.meetAt) }) : t('{name} will come to you at {place}', { name: care.helper, place }) : t('We’re finding you a pastor')}</b>
      {care.status === 'new' && <><br /><small>{care.wanted ? when(care.wanted) : t('Now')}, {care.place}</small></>}
      {care.status === 'new' && <div><Button kind="text" class="small flush" onClick={cancel}>{t('I don’t need this anymore')}</Button></div>}
      {error && <p class="error" role="alert">{error}</p>}
    </div>
  );
}

export function PlacePick({ value, onPick }: { value: string | null; onPick: (id: string) => void }) {
  const { guest, here } = useStore();
  const units = (guest?.units ?? []).filter((u) => u.open);
  const mine = new Set((guest?.orders ?? []).filter((o) => o.kind !== 'food' && (o.status === 'paid' || o.status === 'checking')).map((o) => o.unitId));
  const quick = units.filter((u) => u.name === here || mine.has(u.id));
  const label = (u: Unit) => (u.label ? `${u.name}, ${u.label}` : u.name);
  useEffect(() => {
    const only = quick.find((u) => u.name === here) ?? (quick.length === 1 ? quick[0] : undefined);
    if (!value && only) onPick(only.id);
  }, [quick.length]);
  return (
    <div class="stack">
      <h3>{t('Where are you?')}</h3>
      {quick.length > 0 && <Chips label={t('Where are you?')} options={quick.map((u) => ({ value: u.id, label: label(u) }))} value={value} onPick={onPick} />}
      <label class="field"><span class={quick.length ? 'muted' : 'sr'}>{t('Another place')}</span>
        <select value={value && !quick.some((u) => u.id === value) ? value : ''} onChange={(e) => e.currentTarget.value && onPick(e.currentTarget.value)}>
          <option value="">{t('Choose the code on the sign')}</option>
          {units.map((u) => <option key={u.id} value={u.id}>{label(u)}</option>)}
        </select></label>
    </div>
  );
}

function WhoSheet({ title, action, place, onPlace, onClose, onGo }: {
  title: string; action: string; place?: string | null; onPlace?: (p: string) => void; onClose: () => void; onGo: () => void;
}) {
  const { profile } = useStore();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [edit, setEdit] = useState(!profile.name);
  const [error, setError] = useState('');
  const submit = (event: Event) => {
    event.preventDefault();
    if (onPlace && !place) return setError(t('Choose where you are.'));
    if (name.trim().length < 2) return setError(t('Write your name.'));
    if (!cleanPhone(phone)) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    saveProfile(name.trim(), phone.trim());
    buzz();
    onGo();
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <form class="form" onSubmit={submit} noValidate>
        {onPlace && <PlacePick value={place ?? null} onPick={onPlace} />}
        {edit ? <>
          <Field label={t('Your name')} name="name" autoComplete="name" value={name} onValue={setName} />
          <Field label={t('Phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" placeholder="078 123 4567" value={phone} onValue={setPhone} hint={t('We ask once. No password.')} />
        </> : <div class="row between"><span><b>{profile.name}</b><br /><small>{profile.phone}</small></span><Button kind="text" onClick={() => setEdit(true)}>{t('Change')}</Button></div>}
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit" class="wide">{action}</Button>
      </form>
    </Sheet>
  );
}

function submitOrder(id: string, body: Record<string, unknown>) {
  const job: Job = { key: `order:${id}`, method: 'POST', path: '/orders', token: store.profile.token, body: { id, ...body } };
  enqueue(profileJob(), job);
  go(`#/order/${id}`);
}

export function Food() {
  const guest = useGuest();
  const { cart, here } = useStore();
  const [open, setOpen] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const dishes = guest?.dishes ?? [];
  const left = (d: (typeof dishes)[number]) => (d.open ? d.stock ?? 50 : 0);
  const lines = dishes.map((d) => ({ dish: d, qty: Math.min(cart[d.id] ?? 0, left(d)) })).filter((l) => l.qty > 0);
  const total = lines.reduce((sum, l) => sum + l.qty * l.dish.price, 0);
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  const change = (id: string, by: number) => { buzz(); setCart({ ...store.cart, [id]: Math.max(0, (store.cart[id] ?? 0) + by) }); };
  const order = () => {
    const chosen = guest?.units.find((u) => u.id === where);
    if (chosen) setHere(chosen.name);
    submitOrder(uuid(), { kind: 'food', placeId: where, total, lines: lines.map((l) => ({ dishId: l.dish.id, qty: l.qty })) });
    setCart({});
  };
  return (
    <>
      <Head title={t('Order food')} color="blue"><p>{t('A volunteer brings it to you')}{here && `, ${here}`}</p></Head>
      <main class="body list" style="gap:0;padding-top:6px">
        {dishes.map((d) => {
          const qty = Math.min(cart[d.id] ?? 0, left(d));
          return (
            <div class="item" key={d.id}>
              {dishIcon(d.name)}
              <span class="grow"><b>{t(d.name)}</b>{d.detail && <><br /><small>{t(d.detail)}</small></>}<br />{rwf(d.price)}{d.open && d.stock !== null && d.stock > 0 && d.stock <= 10 && <small>, {t('{n} left', { n: d.stock })}</small>}</span>
              {left(d) === 0 ? <small>{t('Sold out')}</small> : qty === 0
                ? <button type="button" class="round add" aria-label={`${t('Add')}: ${t(d.name)}`} onClick={() => change(d.id, 1)}>+</button>
                : <span class="count"><button type="button" class="round" aria-label={`${t('One less')}: ${t(d.name)}`} onClick={() => change(d.id, -1)}>−</button><b aria-live="polite">{qty}</b><button type="button" class="round" aria-label={`${t('One more')}: ${t(d.name)}`} disabled={qty >= left(d)} onClick={() => change(d.id, 1)}>+</button></span>}
            </div>
          );
        })}
        {guest && !dishes.length && <p>{t('The menu isn’t ready yet.')}</p>}
      </main>
      {count > 0 && <div class="bar"><Button class="split" onClick={() => setOpen(true)}><span>{t('{n} in your order', { n: count })}</span><span>{rwf(total)}</span></Button></div>}
      {open && <WhoSheet title={t('Almost done')} action={`${t('Order')}, ${rwf(total)}`} place={where} onPlace={setWhere} onClose={() => setOpen(false)} onGo={order} />}
    </>
  );
}

const partOf = (c: Choice) => `${c.slots[1] - c.slots[0]}${c.slots[0] % 2}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Stay({ first }: { first: StayKind }) {
  const guest = useGuest();
  const [kind, setKind] = useState<StayKind>(first);
  const [chosen, setTime] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const title = t({ room: 'Pick a room', igitaka: 'Pick your igitaka', tent: 'Pick your tent' }[kind]);
  const color = 'blue';
  if (!guest) return <Head title={title} color={color} />;

  const times = choices(guest.event, kind, now(), lang());
  const days = guest.me?.days ?? [];
  const wanted = times.findIndex((c) => (days.length > 1 && kind === 'room' ? c.slots[1] - c.slots[0] === 2 * days.length : c.day === days[0]));
  const time = chosen ?? Math.max(0, wanted);
  const choice = times[time] ?? times[0];
  const units = guest.units.filter((u) => u.kind === kind);
  const free = (u: Unit) => u.open && !!choice && !u.busy.some((b) => overlaps(b, choice.slots)) && stayPrice(u, choice.slots) !== null;
  const unit = units.find((u) => u.id === picked && free(u));
  const price = unit && choice ? stayPrice(unit, choice.slots) : null;
  const pick = (id: string) => { buzz(); setPicked(picked === id ? null : id); };
  const sample = units[0];
  const hasShelters = guest.units.some((u) => u.kind === 'igitaka');
  const groups = [...new Set(units.map((u) => u.label))];

  return (
    <>
      <Head title={title} color={color}>
        {kind !== 'room' && hasShelters && <Chips label={t('Pick your tent')} value={kind} options={[{ value: 'tent', label: t('Tent') }, { value: 'igitaka', label: t('Igitaka') }]} onPick={(k) => { setKind(k as StayKind); setPicked(null); }} />}
      </Head>
      <main class="body">
        {!times.length ? <p>{t('Booking has ended.')}</p> : <>
          {kind === 'room' ? <Chips label={t('When')} value={time} options={times.map((c, i) => ({ value: i, label: c.label }))} onPick={setTime} /> : <>
            <Chips label={t('When')} value={choice?.day ?? 0} options={[...new Map(times.map((c) => [c.day, { value: c.day, label: c.label.split(', ')[0] ?? '' }])).values()]}
              onPick={(day) => { const same = times.findIndex((c) => c.day === day && partOf(c) === (choice && partOf(choice))); setTime(same >= 0 ? same : times.findIndex((c) => c.day === day)); }} />
            <Chips label={t('Time')} value={time} options={times.flatMap((c, i) => (c.day === choice?.day ? [{ value: i, label: capital(c.label.split(', ')[1] ?? '') }] : []))} onPick={setTime} />
          </>}
          {kind !== 'room' && sample && <p class="muted">{sample.priceHalf !== null && <>{t('Half day')} {rwf(sample.priceHalf)}, </>}{t('full day')} {rwf(sample.priceFull)}. {t('Morning {a} to {b}, afternoon until {c}.', { a: guest.event.dayStarts, b: guest.event.midday, c: guest.event.dayEnds })}</p>}
          {kind === 'room' ? groups.map((label) => (
            <section class="stack" key={label}>
              {label && <h2>{t(label)}</h2>}
              {units.filter((u) => u.label === label).map((u) => (
                <button type="button" class="room" key={u.id} aria-pressed={u.id === unit?.id} disabled={!free(u)} onClick={() => pick(u.id)}>
                  {icons.room}<span class="grow"><b>{u.name}</b><br /><small>{free(u) ? t('Sleeps {n}', { n: u.sleeps }) : t('Taken')}</small></span><b>{choice && rwf(stayPrice(u, choice.slots) ?? u.priceFull)}</b>
                </button>
              ))}
            </section>
          )) : (
            <div class="map">
              {units.map((u) => (
                <button type="button" class="unit" key={u.id} aria-pressed={u.id === unit?.id} disabled={!free(u)} aria-label={`${kindName(kind)} ${u.name}, ${free(u) ? t('Free') : t('Taken')}`} onClick={() => pick(u.id)}>
                  {kind === 'igitaka' ? icons.igitaka : icons.tent}{u.name}
                </button>
              ))}
            </div>
          )}
          {!units.length ? <p>{t(kind === 'room' ? 'Rooms open here soon.' : 'Nothing to book here yet.')}</p>
            : !units.some(free) ? <p><b>{t('All taken for this time.')}</b> {t('Try another time.')}</p>
            : kind !== 'room' && <p class="muted">{t('Yellow is free, grey is taken.')}</p>}
        </>}
      </main>
      {unit && choice && price !== null && <div class="bar"><Button class="split" onClick={() => setOpen(true)}><span>{kindName(kind)} {unit.name}</span><span>{rwf(price)}</span></Button></div>}
      {open && unit && choice && price !== null && (
        <WhoSheet title={`${kindName(kind)} ${unit.name}, ${choice.label}`} action={`${t('Book')}, ${rwf(price)}`} onClose={() => setOpen(false)}
          onGo={() => submitOrder(uuid(), { kind, unitId: unit.id, slots: choice.slots, total: price })} />
      )}
    </>
  );
}

export function Care() {
  const guest = useGuest();
  const [topic, setTopic] = useState<Topic>('prayer');
  const [time, setTime] = useState('');
  const [later, setLater] = useState(false);
  const [note, setNote] = useState('');
  const [where, setWhere] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const failed = sent ? problem(`care:${sent}`) : undefined;
  if (sent) {
    const waiting = queued(`care:${sent}`);
    const place = guest?.units.find((u) => u.id === where)?.name ?? '';
    return (
      <main class="full blue">
        <span class="big-icon">{icons.care}</span>
        <h1>{failed ? t('That didn’t go through') : waiting ? t('Sending…') : t('We’re finding you a pastor')}</h1>
        <p>{failed ? t(failed.message) : waiting ? store.offline ? t('There’s no internet. It sends by itself when you’re connected. If you need someone now, speak to any volunteer.') : '' : t('Stay near {place}. This screen tells you who is coming. Only the pastors can see your request.', { place })}</p>
        <a class="btn main wide" href="#/">{t('Back to home')}</a>
      </main>
    );
  }
  return (
    <>
      <Head title={t('Talk to a pastor')} color="blue"><p>{t('It’s free, and only the pastors see this.')}</p></Head>
      <main class="body">
        <h3>{t('What is it about?')}</h3>
        <Chips label={t('What is it about?')} value={topic} options={TOPICS.map(([value, label]) => ({ value, label: t(label) }))} onPick={setTopic} />
        <h3>{t('When')}</h3>
        <Chips label={t('When')} value={later ? 1 : 0} options={[{ value: 0, label: t('Now') }, { value: 1, label: t('Choose a time') }]} onPick={(v) => setLater(v === 1)} />
        {later && <Field label={t('Time')} type="datetime-local" value={time} onValue={setTime} />}
        <label class="field"><span>{t('Anything you want to add? (optional)')}</span><textarea maxLength={400} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></label>
      </main>
      <div class="bar"><Button disabled={later && !time} onClick={() => setOpen(true)}>{t('Ask for a pastor')}</Button></div>
      {open && <WhoSheet title={t('Ask for a pastor')} action={t('Send')} place={where} onPlace={setWhere} onClose={() => setOpen(false)} onGo={() => {
        const id = uuid();
        const wanted = later && time ? new Date(`${time}:00+02:00`).toISOString() : null;
        enqueue(profileJob(), { key: `care:${id}`, method: 'POST', path: '/care', token: store.profile.token, body: { id, topic, wanted, note, placeId: where } });
        setSent(id);
      }} />}
    </>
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
        <div class="list">{units.map((u) => <div class="item" key={u.id}>{icons[u.kind]}<span class="grow"><b>{u.name}</b>{u.label && `, ${t(u.label)}`}<br /><small>{u.direction || t('Ask at the information desk')}</small></span></div>)}</div>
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
        {me || queued('registration') ? <div class="ticket still"><Ticket /></div> : <p class="card out">{t('Register or book something to get your pass.')}</p>}
      </Head>
      <main class="body">
        <div class="list">{orders.map((o) => (
          <a class="item" key={o.id} href={`#/order/${o.id}`} style="text-decoration:none">
            {o.kind === 'food' ? icons.food : icons[o.kind]}
            <span class="grow"><b>{titleOf(o)}</b><br /><small>{orderRef(o.number)}. {o.slots && guest && o.kind !== 'food' ? `${slotsLabel(guest.event, o.kind, o.slots, lang())}. ` : ''}{statusOf(o)}</small></span><Chevron />
          </a>
        ))}</div>
        {me && <a class="btn light wide" href="#/register">{t(me.registered ? 'Change my details' : 'Finish registering')}</a>}
        {!orders.length && <p>{t('Nothing booked yet.')}</p>}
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
      </form>
    </>
  );
}
