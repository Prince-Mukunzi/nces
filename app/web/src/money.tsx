import { useEffect, useState } from 'preact/hooks';
import { forHotel, HOTEL, hotelOnly, toGiveBack } from '../../shared/money.ts';
import { orderRef, staysLabel } from '../../shared/time.ts';
import type { StaffOrder, StaffPayment, StaffRefund, StaffState, Withdrawals } from '../../shared/types.ts';
import { change, helperToken, say } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { statusOf, titleOf } from './guest.tsx';
import { SearchBox, Tag } from './list.tsx';
import { Claim, dialOf, payTo } from './pay.tsx';
import { now, problem, queued, refreshStaff, send, store, uuid } from './store.ts';
import { Button, Chips, Field, Phone, rwf, Sheet, when } from './ui.tsx';

const REASONS = ['We can’t find this payment', 'The amount is too low', 'This is for a different order'];
/** The hotel looks for the money itself. The church asks. */
const hotelNote = (staff: StaffState) => (hotelOnly(staff.me.roles) ? t('First check that the money reached the hotel.') : t('Paid to the hotel. Ask {name} if the money came.', { name: staff.event.roomPayName || HOTEL }));
const digits = (v: string) => v.replace(/\D/g, '');
/** The status in words for the team. The guest's own words say "your payment". */
export const teamStatus = (o: StaffOrder) => (o.status === 'checking' ? t('To check') : o.status === 'stuck' ? t('Needs help') : statusOf(o));
/** What a payment is for, in the language on the screen. */
const whatFor = (staff: StaffState, p: StaffPayment) => {
  const order = staff.orders.find((o) => o.id === p.orderId);
  return order ? [titleOf(order), staysLabel(staff.event, order, lang())].filter(Boolean).join(', ') : p.what;
};

function Proof({ id }: { id: string }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = '';
    void fetch(`/api/staff/proof/${id}`, { headers: { authorization: `Bearer ${store.staffToken}` } }).then(async (r) => {
      if (!r.ok) return setFailed(true);
      url = URL.createObjectURL(await r.blob());
      setSrc(url);
    }).catch(() => setFailed(true));
    return () => URL.revokeObjectURL(url);
  }, [id]);
  if (failed) return <p class="muted">{t('The picture didn’t load.')}</p>;
  return src ? <a href={src} target="_blank" rel="noreferrer"><img class="proof" src={src} alt={t('Payment screenshot')} /></a> : <i class="proof bone" role="status" aria-label={t('Loading the picture…')} />;
}

const paymentTag = (p: StaffPayment) => (p.status === 'confirmed' ? <Tag tone="good">{t('Approved')}</Tag> : p.status === 'rejected' ? <Tag tone="off">{t('Rejected')}</Tag> : <Tag tone="warm">{t('To check')}</Tag>);
/** Who decided. Only money Paypack reported by itself is approved with nobody's name. */
const decidedBy = (p: StaffPayment) => (p.status === 'confirmed' ? p.checkedBy ? t('Approved by {name}', { name: p.checkedBy }) : t('Approved by the system')
  : !p.checkedBy ? '' : p.status === 'rejected' ? t('Rejected by {name}', { name: p.checkedBy }) : t('Put back by {name}', { name: p.checkedBy }));
export const moneyNote = (order: StaffOrder, staff: StaffState) => {
  const last = staff.payments.find((p) => p.orderId === order.id);
  return last ? decidedBy(last) : order.asked?.status === 'failed' && !order.confirmed ? t('Not approved on MoMo (system)') : '';
};
const methodOf = (p: StaffPayment) => (p.method === 'cash' ? t('Cash') : 'MoMo');

export function PaymentCard({ payment, staff }: { payment: StaffPayment; staff: StaffState }) {
  const due = Math.max(0, payment.total - payment.confirmed);
  const hotel = staff.orders.some((o) => o.id === payment.orderId && forHotel(o.kind));
  const [amount, setAmount] = useState(String(due || payment.total));
  const [mode, setMode] = useState<'' | 'reject' | 'other'>('');
  const run = (path: string, body: object, done: string) => change('POST', `/payments/${payment.id}/${path}`, body, { label: `${orderRef(payment.number)}: ${done}`, done });
  return (
    <article class="card out pay">
      {payment.hasImage && <Proof id={payment.id} />}
      <div class="stack grow">
        <div class="row between wrap"><span class="amount">{rwf(due || payment.total)}</span><a href={`#/team/orders/${payment.orderId}`}><b>{orderRef(payment.number)}</b></a></div>
        <p><b>{payment.guest}</b><br />{whatFor(staff, payment)}<br /><small>{when(payment.createdAt)}{payment.checkedBy && `. ${decidedBy(payment)}`}</small></p>
        <Phone number={payment.phone} />
        {payment.txid ? <p>{t('Transaction ID')}<br /><b class="dial">{payment.txid}</b></p>
          : !hotel && <p>{t('Look for the money on the church phone.')}</p>}
        {hotel && <p class="card yellow">{hotelNote(staff)}</p>}
        {due === 0 && <p class="error">{t('Already paid in full.')}</p>}
        {mode === 'reject' ? <div class="stack"><b>{t('Why?')}</b>
          {REASONS.map((reason) => <Button kind="light" class="small" key={reason} onClick={() => run('reject', { reason }, t('Rejected. The guest can send it again.'))}>{t(reason)}</Button>)}
          <Button kind="text" onClick={() => setMode('')}>{t('Back')}</Button></div>
        : mode === 'other' ? <form class="form" onSubmit={(e) => { e.preventDefault(); if (Number(amount) > 0) void run('confirm', { amount: Number(amount) }, t('Approved')); }}>
          <Field label={t('How much did we receive?')} inputMode="numeric" value={amount} onValue={(v) => setAmount(digits(v))} /><Button type="submit">{t('Save')}</Button><Button kind="text" onClick={() => setMode('')}>{t('Back')}</Button></form>
        : <>{due > 0 ? <div class="two"><Button onClick={() => run('confirm', { amount: due }, t('Approved'))}><Icon name="tick" />{t('Approve')}</Button><Button kind="light" onClick={() => setMode('reject')}>{t('Reject')}</Button></div> : <Button onClick={() => setMode('reject')}>{t('Reject')}</Button>}
          <Button kind="text" class="small" onClick={() => setMode('other')}>{t('A different amount came')}</Button></>}
      </div>
    </article>
  );
}

export function PaymentSheet({ payment, staff, onClose }: { payment: StaffPayment; staff: StaffState; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const undo = async () => { if (await change('POST', `/payments/${payment.id}/undo`, {}, { label: `${orderRef(payment.number)}: ${t('Undo')}`, done: t('Moved back to the ones to check.') })) onClose(); };
  return (
    <Sheet title={rwf(payment.amount ?? payment.total)} onClose={onClose}>
      <div class="row">{paymentTag(payment)}{payment.checkedAt && <small><b>{decidedBy(payment)}</b><br />{when(payment.checkedAt)}</small>}</div>
      {payment.reason && <p class="card">{t(payment.reason)}</p>}
      <dl class="facts"><dt>{t('Order')}</dt><dd><a href={`#/team/orders/${payment.orderId}`}><b>{orderRef(payment.number)}</b></a>, {whatFor(staff, payment)}</dd><dt>{t('Guest')}</dt><dd>{payment.guest}</dd><dt>{t('Paid by')}</dt><dd>{methodOf(payment)}</dd>
        {payment.txid && <><dt>{t('Transaction ID')}</dt><dd class="dial">{payment.txid}</dd></>}<dt>{t('Sent')}</dt><dd>{when(payment.createdAt)}</dd></dl>
      {payment.hasImage && <Proof id={payment.id} />}
      <a class="btn main" href={`#/team/orders/${payment.orderId}`}><Icon name="invoice" />{t('Open the order')}</a>
      {!(payment.method === 'cash' && payment.status === 'rejected') && (sure
        ? <><p>{t(payment.method === 'cash' ? 'The order goes back to unpaid.' : 'The payment goes back to the ones to check.')}</p><Button kind="light" onClick={undo}>{t('Yes, undo it')}</Button></>
        : <Button kind="text" onClick={() => setSure(true)}>{t(payment.status === 'confirmed' ? 'This was approved by mistake' : 'This was rejected by mistake')}</Button>)}
    </Sheet>
  );
}

export const owes = (o: StaffOrder) => o.status !== 'stuck' && o.status !== 'paid' && o.confirmed < o.total && !(o.status === 'cancelled' && o.refunded > 0);

const record = (order: StaffOrder, method: 'cash' | 'momo', amount: number) => {
  const id = uuid();
  return change('POST', `/orders/${order.id}/payment`, { id, method, amount }, { also: id, label: `${orderRef(order.number)}: ${rwf(amount)}`, done: t('{amount} added to {order}', { amount: rwf(amount), order: orderRef(order.number) }) });
};

/** A guest who already tapped "I've paid" has a payment waiting. Approving that one keeps the money from counting twice. */
const receive = (order: StaffOrder, staff: StaffState, method: 'cash' | 'momo', amount: number) => {
  const claim = method === 'momo' && staff.payments.find((p) => p.orderId === order.id && p.status === 'checking');
  return claim ? change('POST', `/payments/${claim.id}/confirm`, { amount }, { label: `${orderRef(order.number)}: ${t('Approved')}`, done: t('Approved') }) : record(order, method, amount);
};

/** Money that came by hand: cash at the desk, or MoMo found on the church phone. */
export function RecordSheet({ staff, hotel, onClose }: { staff: StaffState; hotel: boolean; onClose: () => void }) {
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState('');
  const [method, setMethod] = useState<'cash' | 'momo' | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const needle = find.trim().toLowerCase();
  const open = staff.orders.filter((o) => owes(o) && o.status !== 'cancelled' && forHotel(o.kind) === hotel);
  const list = open.filter((o) => (needle || o.status !== 'expired') && `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.code} ${o.place} ${titleOf(o)}`.toLowerCase().includes(needle)).slice(0, 8);
  const order = open.find((o) => o.id === picked);
  const due = order ? order.total - order.confirmed : 0;
  const save = async (e: Event) => {
    e.preventDefault();
    if (!order || !method) return;
    setBusy(true);
    if (await receive(order, staff, method, Number(amount))) onClose();
    else setBusy(false);
  };
  return (
    <Sheet title={t(hotel ? 'Record a hotel payment' : 'Record a payment')} onClose={onClose}>
      {!order ? <>
        <SearchBox label={t('Find by order number, name or place')} value={find} onValue={setFind} />
        {list.map((o) => <button type="button" class="room" key={o.id} onClick={() => { setPicked(o.id); setAmount(String(o.total - o.confirmed)); }}><Icon name={o.kind} /><span class="grow"><b>{o.guest}</b><br /><small>{titleOf(o)}, {orderRef(o.number)}</small></span><b>{rwf(o.total - o.confirmed)}</b></button>)}
        {!list.length && <p>{t('No unpaid order found.')}</p>}
      </> : <form class="form" onSubmit={save}>
        <p><b>{order.guest}</b><br />{titleOf(order)}, {orderRef(order.number)}</p>
        <Chips<'cash' | 'momo'> label={t('How did they pay?')} value={method} onPick={setMethod} options={[{ value: 'cash', label: t('Cash') }, { value: 'momo', label: 'MoMo' }]} />
        <Field label={t('How much did we receive?')} name="amount" inputMode="numeric" autoComplete="off" maxLength={8} value={amount} onValue={(v) => setAmount(digits(v))} />
        {Number(amount) > due && <p class="card yellow">{t('{amount} to give back', { amount: rwf(Number(amount) - due) })}</p>}
        {method && (hotel || method === 'momo') && <p>{hotel ? hotelNote(staff) : t('For MoMo, first find the money on the church phone.')}</p>}
        <Button type="submit" disabled={busy || !method || !Number(amount)}><Icon name="tick" />{t('Save')}</Button>
        <Button kind="text" disabled={busy} onClick={() => { setPicked(''); setMethod(null); }}>{t('Back')}</Button>
      </form>}
    </Sheet>
  );
}

export const backOf = (o: StaffOrder) => toGiveBack(o.status, o.total, o.confirmed);
export const partPaid = (o: StaffOrder) => o.status === 'unpaid' && o.confirmed > 0;

type Way = 'paypack' | 'cash' | 'momo';

/** Admins only. Gives back all of a live order and cancels it, which opens the place, or only what is extra. */
function Refund({ order, staff }: { order: StaffOrder; staff: StaffState }) {
  const from = staff.payments.find((p) => p.orderId === order.id && p.paidFrom)?.paidFrom;
  const [part, setPart] = useState<'' | 'all' | 'extra'>('');
  const [way, setWay] = useState<Way | null>(null);
  const [phone, setPhone] = useState((from || order.phone).replace(/^\+250/, '0'));
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState(uuid);
  const extra = backOf(order);
  const amount = part === 'all' ? order.confirmed : extra;
  const live = order.status !== 'cancelled' && order.status !== 'expired';
  const hotel = forHotel(order.kind) && !from;
  const save = async (e: Event) => {
    e.preventDefault();
    setWrong('');
    setBusy(true);
    const reply = await send('POST', `/staff/orders/${order.id}/refund`, store.staffToken, { id, method: way, amount, cancel: part === 'all', phone, password });
    await refreshStaff();
    setBusy(false);
    if (reply.ok) return say(t(way === 'paypack' ? 'The money is on its way.' : 'Refund saved.'));
    // After no answer the same id is kept, so trying again can never send it twice.
    if (reply.code !== 'refused') return setWrong(t(reply.message));
    setId(uuid());
    setPart('extra');
    setWrong(t('Paypack refused, so no money was sent. It is still to give back.'));
  };
  if (!part) return (
    <>
      {extra > 0 && <div class="card yellow stack"><b>{t('{amount} to give back', { amount: rwf(extra) })}</b><Button onClick={() => setPart('extra')}>{t('Give it back')}</Button></div>}
      {live && <Button kind="light" onClick={() => setPart('all')}>{t('Refund {amount}', { amount: rwf(order.confirmed) })}</Button>}
    </>
  );
  return (
    <form class="card out form" onSubmit={save}>
      <h3>{t('Refund {amount}', { amount: rwf(amount) })}</h3>
      {live && part === 'all' && <p>{order.kind === 'food' ? t('This cancels the order.') : t('This cancels the booking. {place} opens for others at once.', { place: order.place })}</p>}
      {hotel && <p class="card yellow">{t('This was paid to the hotel. Ask {name} to give it back.', { name: staff.event.roomPayName || HOTEL })}</p>}
      <Chips<Way> label={t('How do they get it?')} value={way} onPick={(next) => { setWay(next); setWrong(''); }} options={[
        ...(staff.event.payInApp && !hotel && amount >= 100 ? [{ value: 'paypack' as const, label: t('Send from Paypack') }] : []), { value: 'cash', label: t('Cash') }, { value: 'momo', label: t('MoMo, by hand') }]} />
      {way === 'paypack' && (staff.me.hasPassword ? <>
        <Field label={t('Send to this MoMo number')} name="tel" type="tel" inputMode="tel" autoComplete="off" maxLength={25} hint={from ? t('The number that paid.') : t('The guest’s number. Check that it has MoMo.')} value={phone} onValue={setPhone} />
        <Field label={t('Your password for this app')} name="password" type="password" autoComplete="current-password" maxLength={100} hint={t('Not your MoMo PIN.')} value={password} onValue={setPassword} />
      </> : <p class="card yellow">{t('Set a password first. Tap your initials at the top.')}</p>)}
      {(way === 'cash' || way === 'momo') && <p>{t('Tap yes only after the guest has the money.')}</p>}
      {wrong && <p class="error" role="alert">{wrong}</p>}
      {way && <Button type="submit" disabled={busy || (way === 'paypack' && (!password || !phone.trim()))}>{way === 'paypack' ? t('Send {amount}', { amount: rwf(amount) }) : t('Yes, I gave {amount} back', { amount: rwf(amount) })}</Button>}
      <Button kind="text" disabled={busy} onClick={() => { setPart(''); setWay(null); setWrong(''); }}>{t('Back')}</Button>
    </form>
  );
}

const LOST_MS = 2 * 60_000;

function Returned({ refund, order, admin }: { refund: StaffRefund; order: StaffOrder; admin: boolean }) {
  const [sure, setSure] = useState(false);
  const lost = refund.sending === 'waiting' && now() - Date.parse(refund.createdAt) > LOST_MS;
  return (
    <div class="card row between wrap">
      <span class="grow"><b>{t('{amount} given back', { amount: rwf(refund.amount) })}</b><br /><small>{refund.sending ? 'Paypack' : refund.method === 'cash' ? t('Cash') : 'MoMo'}, {when(refund.createdAt)}{refund.by && `, ${refund.by}`}</small></span>
      {refund.sending && ENDS[lost ? 'unsure' : refund.sending]()}
      {admin && (!refund.sending || lost) && <Button kind="text" class="small" onClick={() => (sure ? void change('DELETE', `/refunds/${refund.id}`, {}, { label: `${orderRef(order.number)}: ${t('Undo')}`, done: t('Removed') }) : setSure(true))}>{t(sure ? 'Yes, remove it' : lost ? 'It was not sent' : 'Recorded by mistake')}</Button>}
    </div>
  );
}

export function OrderMoney({ order, staff }: { order: StaffOrder; staff: StaffState }) {
  const due = order.total - order.confirmed;
  const payments = staff.payments.filter((p) => p.orderId === order.id);
  const admin = staff.me.roles.includes('admin');
  const claim = owes(order) ? payments.find((p) => p.status === 'checking') : undefined;
  return (
    <section class="stack">
      {payments.length > 0 && <h3>{t('Payments')}</h3>}
      {payments.map((p) => <a class="room" key={p.id} href={`#/team/payments/${p.id}`}><Icon name={p.method === 'cash' ? 'cash' : 'payments'} /><span class="grow"><b>{rwf(p.amount ?? p.total)}</b><br /><small>{p.txid ?? methodOf(p)}{decidedBy(p) && <><br />{decidedBy(p)}</>}</small></span>{paymentTag(p)}</a>)}
      {!payments.length && moneyNote(order, staff) && <p class="card">{moneyNote(order, staff)}</p>}
      {partPaid(order) && <p class="card yellow"><b>{t('Paid {paid} of {total}', { paid: rwf(order.confirmed), total: rwf(order.total) })}</b></p>}
      {staff.refunds.filter((f) => f.orderId === order.id).map((f) => <Returned key={f.id} refund={f} order={order} admin={admin} />)}
      {order.confirmed > 0 && (admin ? <Refund order={order} staff={staff} /> : <small>{t('Only an admin can refund this.')}</small>)}
      {claim ? <Button onClick={() => void change('POST', `/payments/${claim.id}/confirm`, { amount: due }, { label: `${orderRef(order.number)}: ${t('Approved')}`, done: t('Approved') })}><Icon name="payments" />{t('Received {amount} by MoMo', { amount: rwf(due) })}</Button>
        : owes(order) && <Button onClick={() => void record(order, 'momo', due)}><Icon name="payments" />{t('Received {amount} by MoMo', { amount: rwf(due) })}</Button>}
      {owes(order) && <Button kind="light" onClick={() => void record(order, 'cash', due)}><Icon name="cash" />{t('Received {amount} in cash', { amount: rwf(due) })}</Button>}
      {owes(order) && <small>{forHotel(order.kind) ? hotelNote(staff) : t('For MoMo, first find the money on the church phone.')}</small>}
    </section>
  );
}

/** Volunteers never handle cash, so they only pass on that a MoMo payment was made. */
export function VolunteerPay({ order, guestId, staff }: { order: Pick<StaffOrder, 'id' | 'kind' | 'total' | 'confirmed' | 'status'>; guestId: string; staff: StaffState }) {
  const key = `proof:${order.id}`;
  const [asked] = useState(() => new Set<string>());
  const waiting = !!queued(key);
  if (waiting) asked.add(key);
  if (order.status === 'checking' || (asked.has(key) && !waiting && !problem(key))) return <p class="card">{t('The desk is checking this payment.')}</p>;
  return (
    <section class="stack">
      {payTo(staff.event, order.kind).code && <p>{t('They dial this on their phone:')}<br /><b class="dial">{dialOf(staff.event, order.total - order.confirmed, order.kind)}</b></p>}
      <Claim order={order} token={helperToken(guestId)} label={t('They have paid')} />
      <p class="muted">{t('Paying cash? Send them to the information desk.')}</p>
    </section>
  );
}

const ENDS: Record<Withdrawals['list'][number]['status'], () => preact.JSX.Element> = {
  waiting: () => <Tag tone="warm">{t('On its way')}</Tag>, sent: () => <Tag tone="good">{t('Sent')}</Tag>, failed: () => <Tag tone="off">{t('Not sent')}</Tag>, unsure: () => <Tag tone="bad">{t('Look in Paypack')}</Tag>,
};

/** Admins only. Never queued for later: it sends real money, so it goes now or not at all. */
export function WithdrawSheet({ staff, onClose }: { staff: StaffState; onClose: () => void }) {
  const [money, setMoney] = useState<Withdrawals | null>(null);
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState(uuid);
  const [wrong, setWrong] = useState('');
  const load = async () => {
    const reply = await send('GET', '/staff/withdrawals', store.staffToken);
    if (reply.ok) setMoney(reply.data as Withdrawals);
  };
  const waiting = !money || money.list.some((w) => w.status === 'waiting');
  useEffect(() => {
    void load();
    const timer = waiting && setInterval(() => void load(), 4000);
    return () => { if (timer) clearInterval(timer); };
  }, [waiting]);
  const save = async (e: Event) => {
    e.preventDefault();
    setWrong('');
    if (!sure) return setSure(true);
    setBusy(true);
    const reply = await send('POST', '/staff/withdrawals', store.staffToken, { id, phone, amount: Number(amount), password });
    await load();
    setBusy(false);
    // After no answer the same id is kept, so trying again can never send it twice.
    if (!reply.ok) {
      if (reply.code === 'refused') setId(uuid());
      return setWrong(t(reply.message));
    }
    setId(uuid());
    setSure(false);
    setAmount('');
    setPassword('');
  };
  return (
    <Sheet firm title={t('Withdraw')} onClose={onClose}>
      {money && money.balance !== null && <p>{t('{amount} in Paypack', { amount: rwf(money.balance) })}</p>}
      {!staff.me.hasPassword ? <p class="card yellow">{t('Set a password first. Tap your initials at the top.')}</p> : (
        <form class="form" onSubmit={save}>
          {sure ? <>
            <p class="card yellow"><b>{t('Send {amount} to {phone}?', { amount: rwf(Number(amount)), phone })}</b><br />{t('This is real money and can’t be taken back. Check the number.')}</p>
            <Field label={t('Your password for this app')} name="password" type="password" autoComplete="current-password" maxLength={100} hint={t('Not your MoMo PIN.')} value={password} onValue={setPassword} />
            {wrong && <p class="card yellow" role="alert">{wrong}</p>}
            <Button type="submit" disabled={busy || !password}>{t('Send {amount}', { amount: rwf(Number(amount)) })}</Button>
            <Button kind="text" disabled={busy} onClick={() => { setWrong(''); setSure(false); }}>{t('Back')}</Button>
          </> : <>
            <Field label={t('Send to this MoMo number')} name="tel" type="tel" inputMode="tel" autoComplete="off" maxLength={25} value={phone} onValue={setPhone} />
            <Field label={t('Amount')} name="amount" inputMode="numeric" autoComplete="off" maxLength={8} hint={t('At least 100 RWF. Paypack may take a fee.')} value={amount} onValue={(v) => setAmount(digits(v))} />
            <Button type="submit" disabled={!phone.trim() || Number(amount) < 100}>{t('Next')}</Button>
          </>}
        </form>
      )}
      {money && money.list.length > 0 && <section class="stack"><h3>{t('Withdrawals')}</h3>
        {money.list.map((w) => <div class="card row between wrap" key={w.id}><span class="grow"><b>{rwf(w.amount)}</b> {w.phone}{w.order !== null && <><br /><small>{t('Refund for {order}', { order: orderRef(w.order) })}</small></>}<br /><small>{when(w.createdAt)}, {w.by}</small>{w.reason && <><br /><small>{w.reason}</small></>}</span>{ENDS[w.status]()}</div>)}</section>}
    </Sheet>
  );
}
