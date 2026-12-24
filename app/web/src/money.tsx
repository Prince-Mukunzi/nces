import { useEffect, useState } from 'preact/hooks';
import { toGiveBack } from '../../shared/money.ts';
import { readAmount, readTxid } from '../../shared/momo.ts';
import { orderRef } from '../../shared/time.ts';
import type { StaffOrder, StaffPayment, StaffReceipt, StaffRefund, StaffState } from '../../shared/types.ts';
import { act, change, helperToken, say } from './desk.ts';
import { titleOf } from './guest.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { SearchBox, Tag } from './list.tsx';
import { dialOf, Proof as SendProof } from './pay.tsx';
import { problem, queued, store, uuid } from './store.ts';
import { Button, Empty, Field, KindGlyph, Phone, rwf, Sheet, when } from './ui.tsx';

const REASONS = ['We can’t find this payment', 'The amount is too low', 'The screenshot isn’t clear', 'This is for a different order'];
const digits = (v: string) => v.replace(/\D/g, '');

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
const methodOf = (p: StaffPayment) => (p.method === 'cash' ? t('Cash') : 'MoMo');

export function PaymentCard({ payment, staff }: { payment: StaffPayment; staff: StaffState }) {
  const due = Math.max(0, payment.total - payment.confirmed);
  const claimed = readAmount(payment.message);
  const [amount, setAmount] = useState(String(due || payment.total));
  const [mode, setMode] = useState<'' | 'reject' | 'other'>('');
  const run = (path: string, body: object, done: string) => change('POST', `/payments/${payment.id}/${path}`, body, { label: `${orderRef(payment.number)}: ${done}`, done });
  const same = staff.receipts.filter((r) => r.amount === due && r.txid !== payment.txid);
  return (
    <article class="card out pay">
      {payment.hasImage && <Proof id={payment.id} />}
      <div class="stack grow">
        <div class="row between wrap"><span class="amount">{rwf(due || payment.total)}</span><a href={`#/team/orders/${payment.orderId}`}><b>{orderRef(payment.number)}</b></a></div>
        <p><b>{payment.guest}</b><br />{payment.what}<br /><small>{when(payment.createdAt)}</small></p>
        <Phone number={payment.phone} />
        <p>{t('Transaction ID')}<br /><b class="dial">{payment.txid ?? '—'}</b></p>
        {!payment.hasImage && payment.message && <details><summary>{t('The message they pasted')}</summary><p class="muted">{payment.message}</p></details>}
        {due === 0 && <p class="error">{t('This order is already paid in full. Reject this one unless extra money really came.')}</p>}
        {due > 0 && claimed !== null && claimed !== due && <p class="error">{t('The message says {amount}.', { amount: rwf(claimed) })}</p>}
        {same.length > 0 && <div class="stack"><small>{t('Same amount received, different ID:')}</small>{same.slice(0, 3).map((r) => <Button kind="light" class="small" key={r.txid} onClick={() => run('match', { txid: r.txid }, t('Approved'))}>{r.sender || r.txid}, {r.txid}</Button>)}</div>}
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

export function PaymentSheet({ payment, onClose }: { payment: StaffPayment; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const undo = async () => { if (await change('POST', `/payments/${payment.id}/undo`, {}, { label: `${orderRef(payment.number)}: ${t('Undo')}`, done: t('Moved back to the ones to check.') })) onClose(); };
  return (
    <Sheet title={rwf(payment.amount ?? payment.total)} onClose={onClose}>
      <div class="row">{paymentTag(payment)}{payment.checkedAt && <small>{when(payment.checkedAt)}{payment.checkedBy && `, ${payment.checkedBy}`}</small>}</div>
      {payment.reason && <p class="card">{t(payment.reason)}</p>}
      <dl class="facts"><dt>{t('Order')}</dt><dd><a href={`#/team/orders/${payment.orderId}`}><b>{orderRef(payment.number)}</b></a>, {payment.what}</dd><dt>{t('Guest')}</dt><dd>{payment.guest}</dd><dt>{t('Paid by')}</dt><dd>{methodOf(payment)}</dd>
        {payment.txid && <><dt>{t('Transaction ID')}</dt><dd class="dial">{payment.txid}</dd></>}<dt>{t('Sent')}</dt><dd>{when(payment.createdAt)}</dd></dl>
      {payment.hasImage && <Proof id={payment.id} />}
      <a class="btn main" href={`#/team/orders/${payment.orderId}`}><Icon name="invoice" />{t('Open the order')}</a>
      {!(payment.method === 'cash' && payment.status === 'rejected') && (sure
        ? <><p>{t(payment.method === 'cash' ? 'The order goes back to unpaid.' : 'The payment goes back to the ones to check.')}</p><Button kind="light" onClick={undo}>{t('Yes, undo it')}</Button></>
        : <Button kind="text" onClick={() => setSure(true)}>{t(payment.status === 'confirmed' ? 'This was approved by mistake' : 'This was rejected by mistake')}</Button>)}
    </Sheet>
  );
}

export const owes = (o: StaffOrder) => o.status !== 'stuck' && o.status !== 'paid' && o.confirmed < o.total;

const record = (order: StaffOrder, body: { method: 'cash' | 'momo'; amount: number; txid?: string }) => {
  const id = uuid();
  return change('POST', `/orders/${order.id}/payment`, { id, ...body }, { also: id, label: `${orderRef(order.number)}: ${rwf(body.amount)}`, done: t('{amount} added to {order}', { amount: rwf(body.amount), order: orderRef(order.number) }) });
};

export const backOf = (o: StaffOrder) => toGiveBack(o.status, o.total, o.confirmed);
export const partPaid = (o: StaffOrder) => o.status === 'unpaid' && o.confirmed > 0;

function GiveBack({ order }: { order: StaffOrder }) {
  const [method, setMethod] = useState<'' | 'cash' | 'momo'>('');
  const amount = backOf(order);
  const save = async (by: 'cash' | 'momo') => {
    const id = uuid();
    if (await change('POST', `/orders/${order.id}/refund`, { id, method: by, amount }, { also: id, label: `${orderRef(order.number)}: ${rwf(amount)}`, done: t('Saved') })) setMethod('');
  };
  return (
    <div class="card yellow stack">
      <b>{t('{amount} to give back', { amount: rwf(amount) })}</b>
      {method ? <><p>{t('Tap yes only after the guest has the money.')}</p><Button onClick={() => void save(method)}>{t('Yes, I gave {amount} back', { amount: rwf(amount) })}</Button><Button kind="text" onClick={() => setMethod('')}>{t('Back')}</Button></>
        : <div class="two"><Button kind="light" onClick={() => setMethod('cash')}>{t('Given back in cash')}</Button><Button kind="light" onClick={() => setMethod('momo')}>{t('Sent back by MoMo')}</Button></div>}
    </div>
  );
}

function Returned({ refund, order }: { refund: StaffRefund; order: StaffOrder }) {
  const [sure, setSure] = useState(false);
  return (
    <div class="card row between wrap">
      <span><b>{t('{amount} given back', { amount: rwf(refund.amount) })}</b><br /><small>{refund.method === 'cash' ? t('Cash') : 'MoMo'}, {when(refund.createdAt)}{refund.by && `, ${refund.by}`}</small></span>
      <Button kind="text" class="small" onClick={() => (sure ? void change('DELETE', `/refunds/${refund.id}`, {}, { label: `${orderRef(order.number)}: ${t('Undo')}`, done: t('Removed') }) : setSure(true))}>{t(sure ? 'Yes, remove it' : 'Recorded by mistake')}</Button>
    </div>
  );
}

export function AttachReceipt({ receipt, staff, onClose }: { receipt: StaffReceipt; staff: StaffState; onClose: () => void }) {
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const fits = (o: StaffOrder) => Number(o.total - o.confirmed === receipt.amount);
  const orders = staff.orders.filter((o) => owes(o) && (!needle || `${orderRef(o.number)} ${o.guest} ${o.phone} ${o.place}`.toLowerCase().includes(needle))).sort((a, b) => fits(b) - fits(a));
  return (
    <Sheet title={t('Which order is this for?')} onClose={onClose}>
      <p><b>{rwf(receipt.amount)}</b>, {receipt.sender}<br /><small>{receipt.txid}</small></p>
      <SearchBox label={t('Find by order number, name or place')} value={find} onValue={setFind} />
      <div class="stack">{orders.slice(0, 12).map((o) => (
        <button type="button" class="room" key={o.id} onClick={async () => { if (await record(o, { method: 'momo', amount: receipt.amount, txid: receipt.txid })) onClose(); }}>
          <KindGlyph kind={o.kind} /><span class="grow"><b>{orderRef(o.number)}</b>, {o.guest}<br /><small>{titleOf(o)}</small></span><span class="end"><b>{rwf(o.total - o.confirmed)}</b>{!!fits(o) && <Tag tone="good">{t('Same amount')}</Tag>}</span></button>
      ))}</div>
      {!orders.length && <Empty icon="invoice" title={t(needle ? 'Nothing matches.' : 'No order is waiting for money.')} />}
    </Sheet>
  );
}

export function OrderMoney({ order, staff }: { order: StaffOrder; staff: StaffState }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [amount, setAmount] = useState('');
  const due = order.total - order.confirmed;
  const payments = staff.payments.filter((p) => p.orderId === order.id);
  const loose = [...staff.receipts].sort((a, b) => Number(b.amount === due) - Number(a.amount === due)).slice(0, 5);
  const txid = readTxid(text);
  const typed = Number(amount) || readAmount(text) || due;
  return (
    <section class="stack">
      <h3>{t('Payments')}</h3>
      {payments.map((p) => <a class="room" key={p.id} href={`#/team/payments/${p.id}`}><Icon name={p.method === 'cash' ? 'cash' : 'payments'} /><span class="grow"><b>{rwf(p.amount ?? p.total)}</b><br /><small>{p.txid ?? methodOf(p)}</small></span>{paymentTag(p)}</a>)}
      {!payments.length && <p class="muted">{t('No payment yet.')}</p>}
      {partPaid(order) && <p class="card yellow"><b>{t('Paid {paid} of {total}', { paid: rwf(order.confirmed), total: rwf(order.total) })}</b></p>}
      {staff.refunds.filter((f) => f.orderId === order.id).map((f) => <Returned key={f.id} refund={f} order={order} />)}
      {backOf(order) > 0 && (staff.me.roles.includes('money') || staff.me.roles.includes('admin')) && <GiveBack order={order} />}
      {owes(order) && <Button onClick={() => void record(order, { method: 'cash', amount: due })}><Icon name="cash" />{t('Received {amount} in cash', { amount: rwf(due) })}</Button>}
      {owes(order) && !adding && <Button kind="light" onClick={() => setAdding(true)}><Icon name="link" />{t('Attach a MoMo payment')}</Button>}
      {owes(order) && adding && <div class="card stack">
        {loose.length > 0 && <><b>{t('Money without an order')}</b>{loose.map((r) => (
          <button type="button" class="room" key={r.txid} onClick={() => void record(order, { method: 'momo', amount: r.amount, txid: r.txid })}><span class="grow"><b>{rwf(r.amount)}</b>, {r.sender}<br /><small>{r.txid}</small></span>{r.amount === due && <Tag tone="good">{t('Same amount')}</Tag>}</button>
        ))}</>}
        <label class="field"><span>{t('Transaction ID, or paste the whole MoMo message')}</span><textarea value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        {txid && <><small>{t('Transaction ID')}: <b>{txid}</b></small><Field label={t('How much did we receive?')} inputMode="numeric" value={amount || String(typed)} onValue={(v) => setAmount(digits(v))} /></>}
        <Button disabled={!txid} onClick={() => { if (txid) void record(order, { method: 'momo', amount: typed, txid }); }}>{t('Attach')}</Button>
      </div>}
    </section>
  );
}

/** Volunteers never handle cash, so they only pass on a MoMo payment. */
export function VolunteerPay({ order, guestId, staff }: { order: Pick<StaffOrder, 'id' | 'total' | 'confirmed' | 'status'>; guestId: string; staff: StaffState }) {
  const [sent, setSent] = useState(order.status === 'checking');
  const key = `proof:${order.id}`;
  if (sent && !queued(key) && !problem(key)) return <p class="card">{t('The desk is checking this payment.')}</p>;
  return (
    <section class="stack">
      {staff.event.payCode && <p>{t('They dial this on their phone:')}<br /><b class="dial">{dialOf(staff.event, order.total - order.confirmed)}</b></p>}
      <SendProof order={order} token={helperToken(guestId)} action={t('Send to the desk')} onSent={() => setSent(true)} />
      <p class="muted">{t('Paying cash? Send them to the information desk.')}</p>
    </section>
  );
}

export function PasteSheet({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const paste = async () => {
    if (store.offline) {
      if (await change('POST', '/receipts', { text }, { also: uuid(), label: t('Pasted MoMo messages') })) onClose();
      return;
    }
    const reply = await act('POST', '/receipts', { text }) as { found: number; added: number; matched: number } | null;
    if (!reply) return;
    if (!reply.found) return say(t('No received payments found in that text.'), { bad: true });
    onClose();
    say(t('{n} read, {m} orders approved.', { n: reply.found, m: reply.matched }));
  };
  return (
    <Sheet title={t('Paste MoMo messages')} onClose={onClose}>
      <p>{t('Copy the “You have received” messages from the church phone and paste them here, as many as you like. Orders with the same transaction ID are approved at once.')}</p>
      <label class="field"><span class="sr">{t('Messages')}</span><textarea rows={8} value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
      <Button disabled={!text.trim()} onClick={paste}>{t('Check them')}</Button>
    </Sheet>
  );
}
