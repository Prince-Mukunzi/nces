import { useEffect, useState } from 'preact/hooks';
import { cleanPhone, isWholeMessage } from '../../shared/momo.ts';
import { orderRef, staysLabel } from '../../shared/time.ts';
import type { EventInfo, Order, OrderKind } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { HelpCall, noNumber, statusOf, stepOf, titleOf } from './guest.tsx';
import { clearProblem, enqueue, now, problem, queued, refresh, send, store, useClock, useStore, uuid } from './store.ts';
import { Button, buzz, Field, go, Head, isApple, Rays, rwf } from './ui.tsx';

const REBOOK: Record<string, string> = { food: '#/food', tent: '#/tent', igitaka: '#/tent', room: '#/room' };

export function OrderPage({ id }: { id: string }) {
  const { guest, offline } = useStore();
  const order = guest?.orders.find((o) => o.id === id);
  const job = queued(`order:${id}`);
  const failed = problem(`order:${id}`);

  if (failed && !order) {
    return (
      <main class="full blue">
        <Rays tone="white"><path d="M120 78v28M120 124v1" stroke-width="10" /></Rays>
        <h1>{t(failed.code === 'taken' ? 'Someone was faster' : 'That didn’t go through')}</h1>
        <p>{t(failed.message)} {t('You haven’t paid anything.')}</p>
        <Button class="wide" onClick={() => { clearProblem(failed.key); go(failed.code === 'sold_out' ? '#/food' : '#/'); }}>{t('Choose again')}</Button>
      </main>
    );
  }
  if (!order) {
    return (
      <main class="full blue">
        <Rays tone="white"><path d="M120 76v28l16 12" stroke-width="8" /></Rays>
        <h1>{t(job ? offline ? 'Waiting for internet' : 'Sending…' : 'One moment…')}</h1>
        {job && offline && <p>{t('It isn’t booked yet. It sends by itself when you’re connected. Don’t pay until this screen asks you to.')}</p>}
        <a class="btn light wide" href="#/">{t('Back to home')}</a>
      </main>
    );
  }
  if (order.status === 'unpaid') return <Pay order={order} />;
  return <Status order={order} />;
}

function Status({ order }: { order: Order }) {
  const { guest } = useStore();
  const good = order.status === 'paid';
  useEffect(() => { if (good) buzz(); }, [good]);
  useAnswer(order);
  const title = good ? order.kind === 'food' ? t(order.stage === 'onway' ? 'On its way' : order.stage === 'delivered' ? 'Enjoy your meal' : order.stage === 'accepted' ? 'Being prepared' : 'Your order is in') : t(order.stays.length > 1 ? '{place} are yours' : '{place} is yours', { place: titleOf(order) })
    : order.status === 'checking' ? t('Checking your payment') : order.status === 'stuck' ? t('Your money is safe') : statusOf(order);
  const about = good ? order.kind !== 'food' ? t(noNumber(order) ? 'Show your pass when you arrive. Your room number will show here once the hotel gives it.' : 'Show your pass when you arrive.') : order.stage === 'delivered' ? '' : order.usher ? t('{name} is bringing it to {place}.', { name: order.usher, place: order.place }) : t('We’ll bring it to {place}.', { place: order.place })
    : order.status === 'checking' ? t('The desk is looking at it. You can close the app.')
    : order.status === 'stuck' ? t('Someone else took this one before your payment came. Come to the information desk for another place or your money back.')
    : order.status === 'expired' ? t('We couldn’t hold it any longer. Already paid? Send the SMS below.') : '';
  const received = () => { buzz(); enqueue({ key: `received:${order.id}`, method: 'POST', path: `/orders/${order.id}/received`, token: store.profile.token, body: null }); };
  return (
    <main class="full blue">
      <Rays tone={good ? 'yellow' : order.status === 'stuck' ? 'orange' : 'white'}>
        {good ? <path class="tick" d="M98 104l15 15 29-33" /> : order.status === 'checking' ? <path d="M120 76v28l16 12" stroke-width="8" /> : <path d="M120 78v28M120 124v1" stroke-width="10" />}
      </Rays>
      <h1>{title}</h1>
      {about && <p>{about}</p>}
      <div class="card out wide">
        <h2>{titleOf(order)}</h2>
        <p class="muted">{orderRef(order.number)}</p>
        <p class="muted">{guest && order.kind !== 'food' ? staysLabel(guest.event, order, lang()) : order.place}</p>
        <p class="row between" style="margin-top:8px"><span>{t(good ? 'Paid' : 'Total')}</span><b>{rwf(order.total)}</b></p>
        {good && order.kind === 'food' && <div class="steps" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} class={stepOf(order) >= n ? 'on' : ''} />)}</div>}
        {guest?.me && <p class="row between" style="margin-top:8px"><span>{t('Your code')}</span><span class="code">{guest.me.code}</span></p>}
      </div>
      {order.status === 'expired' && <><SendSms order={order} /><details><summary>{t('Other options')}</summary><Claim order={order} label={t('I’ve paid, but have no SMS')} kind="light" /></details></>}
      {(order.status === 'expired' || order.status === 'cancelled') && <a class="btn main wide" href={REBOOK[order.kind] ?? '#/'}>{t('Choose again')}</a>}
      {good && order.kind === 'food' && (order.stage === 'accepted' || order.stage === 'onway') && <Button class="wide" onClick={received}>{t('I received it')}</Button>}
      {good && order.kind !== 'food' && <a class="btn main wide" href="#/pass">{t('Show my pass')}</a>}
      <HelpCall />
      <a class="btn text" href="#/">{t('Back to home')}</a>
    </main>
  );
}

function Pay({ order }: { order: Order }) {
  const { guest } = useStore();
  useClock(15_000);
  const event = guest?.event;
  if (!event) return null;
  const due = order.total - order.confirmed;
  const minutes = order.expiresAt ? Math.max(0, Math.ceil((new Date(order.expiresAt).getTime() - now()) / 60_000)) : null;
  const stopped = problem(`cancel:${order.id}`);
  const cancel = () => {
    enqueue({ key: `cancel:${order.id}`, method: 'DELETE', path: `/orders/${order.id}`, token: store.profile.token, body: null });
    go(REBOOK[order.kind] ?? '#/');
  };
  return (
    <>
      <Head title={titleOf(order)} color="blue">{order.kind !== 'food' && <p>{staysLabel(event, order, lang())}</p>}</Head>
      <main class="body">
        {order.confirmed > 0 && <p class="card">{t('We received {amount}. Pay the rest.', { amount: rwf(order.confirmed) })}</p>}
        {order.rejected && <p class="error" role="alert">{t(order.rejected)}. {t('Check it and send it again.')}</p>}
        <Dial order={order} event={event} due={due} minutes={minutes} onCancel={!order.confirmed && order.asked?.status !== 'waiting' && !queued(`proof:${order.id}`) ? cancel : null} />
        {stopped && <p class="error" role="alert">{t(stopped.message)}</p>}
        <HelpCall />
      </main>
    </>
  );
}

function Dial({ order, event, due, minutes, onCancel }: { order: Order; event: EventInfo; due: number; minutes: number | null; onCancel: (() => void) | null }) {
  const [tapped, setTapped] = useState(false);
  const [copied, setCopied] = useState('');
  const { code, name } = payTo(event, order.kind);
  const dial = dialOf(event, due, order.kind);
  const timer = minutes !== null && <small role="timer">{t('{n} min left', { n: minutes })}</small>;
  const filled = event.payDial.includes('{amount}');
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied(''); }
  };
  const copyRow = (key: string, label: string, value: string) => (
    <div class="row between"><span>{label}<br /><b class="dial">{value}</b></span><Button kind="light" class="small" onClick={() => copy(key, value)}>{t(copied === key ? 'Copied' : 'Copy')}</Button></div>
  );
  const inApp = event.payInApp && !paysHotel(event, order.kind) && due >= 100;
  const byHand = (
    <>
      {code ? <section class="stack">
        <a class={`btn wide ${inApp ? 'light' : 'main'}`} href={`tel:${encodeURIComponent(dial)}`} onClick={() => setTapped(true)}>{t(inApp ? 'Dial the MoMo code' : 'Pay {amount}', { amount: rwf(due) })}</a>
        {/* Some iPhones ignore links that dial * and #, and the page cannot tell. */}
        {isApple && tapped && <Button kind="light" class="wide" onClick={() => void copy('dial', dial)}>{t(copied === 'dial' ? 'Copied' : 'Nothing opened? Copy the code')}</Button>}
        <div class="row between"><small>{t(filled ? 'To {name}' : 'Type the amount. To {name}', { name })}</small>{!inApp && timer}</div>
      </section> : <p class="card">{t('Pay {amount} at the information desk.', { amount: rwf(due) })}</p>}
      <SendSms order={order} />
    </>
  );
  return (
    <>
      {inApp ? <><AskToPay order={order} due={due} />{timer}</> : byHand}
      <details><summary>{t('Other options')}</summary><div class="stack">
        {inApp && byHand}
        {code && <div class="card stack">{copyRow('code', 'MoMo Pay', code)}{copyRow('dialled', t('Or dial'), dial)}</div>}
        <Claim order={order} label={t('I’ve paid, but have no SMS')} kind="light" />
        {onCancel && <Button kind="text" onClick={onCancel}>{t('I don’t want this anymore')}</Button>}
      </div></details>
    </>
  );
}

const ASK_AGAIN_MS = 45_000;
/** MTN's own list of payments waiting for approval. */
const APPROVALS = '*182*7*1#';

/** While a request is on the phone, keeps asking what came of it. */
function useAnswer(order: Order) {
  const waiting = order.asked?.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      const reply = await send('GET', `/orders/${order.id}/ask`, store.profile.token);
      if (reply.ok && (reply.data as { asked: Order['asked'] }).asked?.status !== 'waiting') await refresh();
    }, 3500);
    return () => clearInterval(timer);
  }, [waiting, order.id]);
}

function AskToPay({ order, due }: { order: Order; due: number }) {
  const { offline, guest } = useStore();
  const [typed, setTyped] = useState((guest?.me?.phone ?? '').replace(/^\+250/, '0'));
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useAnswer(order);
  useClock(5000);
  const { asked } = order;
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!cleanPhone(typed)?.startsWith('+2507')) return setError(t('Use a Rwandan MoMo number.'));
    setError('');
    setBusy(true);
    buzz();
    const reply = await send('POST', `/orders/${order.id}/ask`, store.profile.token, { id: uuid(), phone: typed });
    if (!reply.ok) setError(t(reply.message));
    await refresh();
    setBusy(false);
  };
  if (asked?.status === 'waiting' && again !== asked.at) return (
    <section class="card out asking" role="status">
      <span class="ringing"><Icon name="phone" size={34} /></span>
      <h2>{t('Look at your phone')}</h2>
      <p>{t('MoMo is asking the number ending in {digits} to approve {amount}.', { digits: asked.digits, amount: rwf(due) })}</p>
      <p>{t('No pop-up? On MTN, dial this to approve:')}</p>
      <a class="btn light" href={`tel:${encodeURIComponent(APPROVALS)}`}>{APPROVALS}</a>
      <small>{t('This changes to paid by itself.')}</small>
      {now() - Date.parse(asked.at) > ASK_AGAIN_MS && <Button kind="light" class="small" onClick={() => setAgain(asked.at)}>{t('Nothing came? Try again')}</Button>}
    </section>
  );
  return (
    <form class="form" onSubmit={submit} noValidate>
      {asked?.status === 'failed' && !error && <p class="error" role="alert">{t('The payment didn’t go through. Check the balance and try again.')}</p>}
      <Field label={t('Your MoMo number')} type="tel" inputMode="tel" placeholder="078 123 4567" value={typed} onValue={(v) => { setTyped(v); setError(''); }} />
      {error && <p class="error" role="alert">{error}</p>}
      <Button type="submit" class="wide" disabled={busy || offline}>{t(offline ? 'Connect to the internet to pay' : busy ? 'One moment…' : 'Pay {amount}', { amount: rwf(due) })}</Button>
      <small>{t('MoMo asks you to approve it on your phone.')}</small>
    </form>
  );
}

/** Rooms are paid to the hotel once an admin adds its code. */
export const paysHotel = (event: EventInfo, kind: OrderKind) => kind === 'room' && !!event.roomPayCode;
export const payTo = (event: EventInfo, kind: OrderKind) => (paysHotel(event, kind) ? { code: event.roomPayCode, name: event.roomPayName } : { code: event.payCode, name: event.payName });
export const dialOf = (event: EventInfo, due: number, kind: OrderKind) => event.payDial.replace('{code}', payTo(event, kind).code).replace('{amount}', String(due));

function SendSms({ order }: { order: Pick<Order, 'id'> }) {
  const key = `proof:${order.id}`;
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const failed = problem(key);
  if (queued(key)) return <Claim order={order} label="" />;
  const submit = (e: Event) => {
    e.preventDefault();
    if (!isWholeMessage(text)) return setError(t('That isn’t the whole SMS. Copy all of it.'));
    buzz();
    enqueue({ key, method: 'POST', path: '/proofs', token: store.profile.token, body: { id: uuid(), orderId: order.id, message: text.slice(0, 1500) } });
  };
  return (
    <form class="form wide" onSubmit={submit}>
      <label class="field"><span>{t('Paid? Paste the MoMo SMS')}</span>
        <textarea rows={3} value={text} onInput={(e) => { setText(e.currentTarget.value); setError(''); }} /></label>
      {(error || failed) && <p class="error" role="alert">{error || t(failed?.message ?? '')}</p>}
      {text.trim() && <Button type="submit" class="wide">{t('Send')}</Button>}
    </form>
  );
}

export function Claim({ order, token = store.profile.token, label, kind = 'main' }: { order: Pick<Order, 'id'>; token?: string; label: string; kind?: 'main' | 'light' }) {
  const key = `proof:${order.id}`;
  const { offline } = useStore();
  if (queued(key)) return <p class="card" role="status"><b>{t(offline ? 'Saved. It sends when you have internet.' : 'Sending…')}</b></p>;
  return (
      <Button kind={kind} class="wide" onClick={() => { buzz(); enqueue({ key, method: 'POST', path: '/proofs', token, body: { id: uuid(), orderId: order.id, message: '' } }); }}><Icon name="tick" />{label}</Button>
  );
}
