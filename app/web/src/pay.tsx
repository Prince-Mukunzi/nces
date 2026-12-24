import { useEffect, useState } from 'preact/hooks';
import { isWholeMessage, readTxid } from '../../shared/momo.ts';
import { orderRef, staysLabel } from '../../shared/time.ts';
import type { EventInfo, Order } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { HelpCall, noNumber, statusOf, stepOf, titleOf } from './guest.tsx';
import { clearProblem, enqueue, now, problem, queued, refresh, send, store, useClock, useStore, uuid } from './store.ts';
import { Button, buzz, go, Head, isApple, Rays, rwf, shrink } from './ui.tsx';

const REBOOK: Record<string, string> = { food: '#/food', tent: '#/tent', igitaka: '#/igitaka', room: '#/room' };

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
  const title = good ? order.kind === 'food' ? t(order.stage === 'onway' ? 'On its way' : order.stage === 'delivered' ? 'Enjoy your meal' : order.stage === 'accepted' ? 'Being prepared' : 'Your order is in') : t(order.stays.length > 1 ? '{place} are yours' : '{place} is yours', { place: titleOf(order) })
    : order.status === 'checking' ? t('Checking your payment') : order.status === 'stuck' ? t('Your money is safe') : statusOf(order);
  const about = good ? order.kind !== 'food' ? t(noNumber(order) ? 'Show your pass when you arrive. Your room number will show here once the hotel gives it.' : 'Show your pass when you arrive.') : order.stage === 'delivered' ? '' : order.usher ? t('{name} is bringing it to {place}.', { name: order.usher, place: order.place }) : t('We’ll bring it to {place}.', { place: order.place })
    : order.status === 'checking' ? t('The desk is looking at it. You can close the app.')
    : order.status === 'stuck' ? t('Someone else took this one before your payment came. Come to the information desk for another place or your money back.')
    : order.status === 'expired' ? t('We couldn’t hold it any longer. If you already paid, send the proof now and we’ll sort it out.') : '';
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
      {order.status === 'expired' && <Proof order={order} />}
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
  const [copied, setCopied] = useState('');
  const [paying, setPaying] = useState(order.confirmed > 0);
  useClock(15_000);
  const event = guest?.event;
  if (!event) return null;
  const due = order.total - order.confirmed;
  const minutes = order.expiresAt ? Math.max(0, Math.ceil((new Date(order.expiresAt).getTime() - now()) / 60_000)) : null;
  const dial = dialOf(event, due);
  const filled = event.payDial.includes('{amount}');
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied(''); }
  };
  const stopped = problem(`cancel:${order.id}`);
  const cancel = () => {
    enqueue({ key: `cancel:${order.id}`, method: 'DELETE', path: `/orders/${order.id}`, token: store.profile.token, body: null });
    go(REBOOK[order.kind] ?? '#/');
  };
  const copyRow = (key: string, label: string, value: string) => (
    <div class="row between"><span>{label}<br /><b class="dial">{value}</b></span><Button kind="light" class="small" onClick={() => copy(key, value)}>{t(copied === key ? 'Copied' : 'Copy')}</Button></div>
  );
  return (
    <>
      <Head title={t(order.confirmed ? 'Pay the rest' : 'Pay with MoMo')} color="blue"><p><b>{titleOf(order)}</b>{order.kind !== 'food' ? `, ${staysLabel(event, order, lang())}` : ''}</p></Head>
      <main class="body">
        <div class="row between wrap"><span class="amount">{rwf(due)}</span>{minutes !== null && <span role="timer">{t('Held for {n} min', { n: minutes })}</span>}</div>
        {order.confirmed > 0 && <p class="card">{t('We received {amount}. Your place is safe while you send the rest.', { amount: rwf(order.confirmed) })}</p>}
        {order.rejected && <p class="error" role="alert">{t(order.rejected)}. {t('Check it and send it again.')}</p>}
        {event.payCode ? <section class="stack">
          <a class="btn main wide" href={`tel:${encodeURIComponent(dial)}`} onClick={() => setPaying(true)}>{t('Pay {amount} with MoMo', { amount: rwf(due) })}</a>
          {/* Some iPhones ignore links that dial * and #, and the page cannot tell. */}
          {isApple && <div class="card stack">
            <p>{t('Nothing opened? Copy the code, paste it in your Phone app and call.')}</p>
            <Button kind="light" class="small" onClick={() => { void copy('dial', dial); setPaying(true); }}>{t(copied === 'dial' ? 'Copied' : 'Copy the MoMo code')}</Button>
          </div>}
          <small>{t(filled ? 'The amount is filled in. Check that the name is {name}, then enter your PIN.' : 'Type the amount. Check that the name is {name}, then enter your PIN.', { name: event.payName })}</small>
          <small>{t('MoMo code {code}, order {ref}', { code: event.payCode, ref: orderRef(order.number) })}</small>
          <details><summary>{t('Pay another way')}</summary><div class="card stack">
            {copyRow('code', `MoMo Pay, ${event.payName}`, event.payCode)}
            {copyRow('dialled', t('Or dial'), dial)}
            {copyRow('ref', t('Reference to write'), orderRef(order.number))}
          </div></details>
        </section> : <p class="card">{t('Pay at the information desk.')}</p>}
        {paying || order.rejected || queued(`proof:${order.id}`) || problem(`proof:${order.id}`)
          ? <section class="stack"><h2>{t('Paid? Show us')}</h2><Proof order={order} /></section>
          : <Button kind="light" class="wide" onClick={() => setPaying(true)}>{t('I’ve already paid')}</Button>}
        {stopped && <p class="error" role="alert">{t(stopped.message)}</p>}
        {!order.confirmed && !queued(`proof:${order.id}`) && <Button kind="text" onClick={cancel}>{t('I don’t want this anymore')}</Button>}
        <HelpCall />
      </main>
    </>
  );
}

export const dialOf = (event: EventInfo, due: number) => event.payDial.replace('{code}', event.payCode).replace('{amount}', String(due));

export function Proof({ order, token = store.profile.token, action = t('Send my proof'), onSent }: { order: Pick<Order, 'id'>; token?: string; action?: string; onSent?: () => void }) {
  const key = `proof:${order.id}`;
  const { offline } = useStore();
  const waiting = queued(key);
  const failed = problem(key);
  const [text, setText] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState('');
  const txid = readTxid(text);
  const whole = isWholeMessage(text);

  const submit = () => {
    if (!txid) return setError(t('We can’t see a transaction ID. It’s the long number after TxId.'));
    if (!image && !whole) return setError(t('Paste the whole MoMo message, or add the screenshot too.'));
    const saved = enqueue({ key, method: 'POST', path: '/proofs', token, body: { id: uuid(), orderId: order.id, message: text.slice(0, 1500), image: whole ? null : image } });
    setError(saved ? '' : t('This phone is full, so keep this screen open until it sends.'));
    buzz();
    onSent?.();
  };
  const picture = async (file: File | undefined) => {
    if (!file) return;
    const small = await shrink(file);
    setImage(small);
    setError(small ? '' : t('That picture could not be opened. Try another one.'));
  };

  if (waiting) return <p class="card" role="status"><b>{t(offline ? 'Saved. It sends when you have internet.' : 'Sending…')}</b></p>;
  return (
    <div class="stack">
      <label class="field"><span>{t('Paste the MoMo message')}</span>
        <textarea value={text} placeholder="TxId:12345678901*S*Your payment of…" onInput={(e) => { setText(e.currentTarget.value); setError(''); }} /></label>
      {txid && <small class="row"><Icon name={whole ? 'done' : 'alert'} size={20} /><span>{t('Transaction ID')}: <b>{txid}</b>{whole && <>. {t('That’s all we need.')}</>}</span></small>}
      {!whole && <details><summary>{t('Can’t copy the message?')}</summary><p class="muted">{t('Type the transaction ID above and add a screenshot.')}</p>
      <label class="btn light wide file">{image ? <img src={image} alt="" /> : <Icon name="picture" />}{t(image ? 'Screenshot added' : 'Add the screenshot')}
        <input type="file" accept="image/*" onChange={(e) => { void picture(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></label></details>}
      {(error || failed) && <p class="error" role="alert">{error || t(failed?.message ?? '')}</p>}
      <Button class="wide" disabled={!text.trim()} onClick={submit}>{action}</Button>
    </div>
  );
}
