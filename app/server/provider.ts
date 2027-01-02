import type pg from 'pg';
import { z } from 'zod';
import { Fail } from './auth.ts';
import { one, rows, tx, type Db } from './db.ts';
import { limit } from './limit.ts';
import type { Withdrawals } from '../shared/types.ts';
import { payByRequest } from './orders.ts';

const PAYPACK = 'https://payments.paypack.rw/api';
const TIMEOUT_MS = 6000;
const TOKEN_MS = 5 * 60_000;
const MIN_AMOUNT = 100;
const MAX_REQUESTS = 12;
const ASK_AGAIN_SECONDS = 45;

const keys = () => {
  const [client_id, client_secret] = [process.env.CLIENT_ID?.trim(), process.env.CLIENT_SECRET?.trim()];
  return client_id && client_secret ? { client_id, client_secret } : null;
};
export const takesPayments = () => !!keys();

/** Paypack answered and said no, so nothing was sent to the phone. */
class Refused extends Error {
  status: number;
  constructor(what: string, status: number, reason: string) {
    super(`Paypack refused ${what}: ${status} ${reason}`.trim());
    this.status = status;
  }
}

const signedIn = z.object({ access: z.string().min(1) });
const sent = z.object({ ref: z.string().min(1) });
const events = z.object({ transactions: z.array(z.object({ event_kind: z.string(), data: z.object({ ref: z.string(), amount: z.number(), fee: z.number().nullish(), status: z.string().nullish() }) })).nullish() });

let token: { value: string; until: number } | undefined;

async function request(path: string, init: RequestInit): Promise<unknown> {
  const reply = await fetch(`${PAYPACK}/${path}`, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json', ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!reply.ok) {
    const said = z.object({ message: z.string() }).safeParse(await reply.json().catch(() => null));
    throw new Refused(path.split('?')[0] ?? path, reply.status, said.success ? said.data.message.slice(0, 200) : '');
  }
  return reply.json();
}

async function signIn() {
  if (!token || token.until < Date.now()) {
    const { access } = signedIn.parse(await request('auth/agents/authorize', { method: 'POST', body: JSON.stringify(keys()) }));
    token = { value: access, until: Date.now() + TOKEN_MS };
  }
  return token.value;
}

/** Describes how a key is written, never what it says, so a bad paste can be spotted from outside. */
const shapeOf = (key = '') => [`${key.length} characters`, z.uuid().safeParse(key.trim()).success ? 'like an ID' : /^[0-9a-f]+$/i.test(key.trim()) ? 'like a secret' : 'unusual',
  /["'`]/.test(key) && 'has quotes', key.includes('=') && 'has =', /\s/.test(key) && 'has spaces', /[*\u2022\u2026]|\.\.\./.test(key) && 'has dots or stars'].filter(Boolean).join(', ');
export const keyShapes = () => ({ CLIENT_ID: shapeOf(process.env.CLIENT_ID), CLIENT_SECRET: shapeOf(process.env.CLIENT_SECRET) });

/** Whether Paypack accepts the keys. Moves no money and never shows them. */
export async function checkKeys(pool: pg.Pool): Promise<string> {
  if (!takesPayments()) return 'missing';
  await limit(pool, 'check-keys', 'everyone', 30, 10);
  token = undefined;
  try {
    await signIn();
    return 'accepted';
  } catch (error) {
    return error instanceof Refused ? error.message : 'no answer';
  }
}

async function paypack(path: string, init: RequestInit = {}) {
  const go = async () => request(path, { ...init, headers: { authorization: `Bearer ${await signIn()}`, 'x-webhook-mode': 'production' } });
  try {
    return await go();
  } catch (error) {
    if (!(error instanceof Refused && error.status === 401 && token)) throw error;
    token = undefined;
    return go();
  }
}

async function eventOf(ref: string, kind: 'CASHIN' | 'CASHOUT') {
  const { transactions } = events.parse(await paypack(`events/transactions?${new URLSearchParams({ ref, kind, limit: '20', offset: '0' })}`));
  return transactions?.find((e) => e.event_kind === 'transaction:processed' && e.data.ref === ref)?.data;
}

/** What Paypack took for each transaction, in its own words. One it does not answer for is left out, never guessed. */
export async function chargesOf(list: { ref: string; kind: 'CASHIN' | 'CASHOUT' }[]): Promise<Map<string, number>> {
  const [found, queue] = [new Map<string, number>(), takesPayments() ? list.filter((x) => x.ref) : []];
  const next = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      const done = await eventOf(x.ref, x.kind).catch(() => undefined);
      if (done?.status?.startsWith('success') && typeof done.fee === 'number') found.set(x.ref, done.fee);
    }
  };
  await Promise.all(Array.from({ length: 10 }, next));
  return found;
}
export const paypackBalance = async () => (takesPayments() ? paypack('merchants/me').then((me) => z.object({ balance: z.number() }).parse(me).balance, () => null) : null);

type Asked = { id: string; orderId: string; ref: string; amount: number; old: boolean };

async function outcome({ ref, amount, old }: Asked): Promise<'waiting' | 'paid' | 'failed'> {
  // Without a ref the prompt was never confirmed as sent, so there is nothing to ask about.
  if (!ref) return old ? 'failed' : 'waiting';
  const done = await eventOf(ref, 'CASHIN');
  if (done?.status === 'failed') return 'failed';
  return done?.status?.startsWith('success') && done.amount === amount ? 'paid' : 'waiting';
}

export async function askToPay(pool: pg.Pool, guestId: string, asked: { id: string; orderId: string; phone: string }) {
  if (!takesPayments()) throw new Fail(409, 'no_provider', 'Paying in the app is not ready yet. Use another way to pay.');
  if (await one(pool, 'select 1 from pay_requests where id = $1', [asked.id])) return;
  await limit(pool, 'ask', asked.phone, 8, 10);
  await limit(pool, 'ask-from', guestId, 20, 10);
  const amount = await tx(pool, async (db) => {
    const order = await one<{ status: string; due: number; hotel: boolean }>(db, `select o.status, o.total - ((select coalesce(sum(amount), 0) from payments where order_id = o.id and status = 'confirmed')
        - (select coalesce(sum(amount), 0) from refunds where order_id = o.id))::int as due, o.kind = 'room' as hotel
      from orders o where o.id = $1 and o.guest_id = $2 for update of o`, [asked.orderId, guestId]);
    if (!order) throw new Fail(404, 'missing', 'That order was not found.');
    if (order.status === 'paid' || order.due <= 0) throw new Fail(409, 'paid', 'This is already paid.');
    if (order.status !== 'unpaid') throw new Fail(409, 'taken', 'This is no longer held. Make a new booking.');
    if (order.hotel || order.due < MIN_AMOUNT) throw new Fail(409, 'no_provider', 'Paying in the app is not ready yet. Use another way to pay.');
    const before = await one<{ n: number; fresh: boolean }>(db, `select count(*)::int as n, coalesce(bool_or(status = 'waiting' and created_at > now() - make_interval(secs => $2)), false) as fresh
      from pay_requests where order_id = $1`, [asked.orderId, ASK_AGAIN_SECONDS]);
    if (before?.fresh) throw new Fail(409, 'asked', 'A request is already on that phone. Approve it, or wait a moment.');
    if ((before?.n ?? 0) >= MAX_REQUESTS) throw new Fail(429, 'too_many', 'Too many tries. Wait a few minutes and try again.');
    await db.query('insert into pay_requests (id, order_id, phone, amount) values ($1, $2, $3, $4)', [asked.id, asked.orderId, asked.phone, order.due]);
    await db.query(`update orders set expires_at = greatest(expires_at, now() + interval '5 minutes') where id = $1 and expires_at is not null`, [asked.orderId]);
    return order.due;
  });
  try {
    const { ref } = sent.parse(await paypack('transactions/cashin', { method: 'POST', body: JSON.stringify({ amount, number: asked.phone.replace(/^\+250/, '0') }) }));
    await pool.query('update pay_requests set ref = $2 where id = $1', [asked.id, ref]);
  } catch (error) {
    // After a lost answer the prompt may still be on the phone, so only a clear refusal ends the request.
    if (!(error instanceof Refused)) return;
    await pool.query(`update pay_requests set status = 'failed' where id = $1 and status = 'waiting'`, [asked.id]);
    throw Object.assign(new Fail(502, `provider_${error.status}`, 'MoMo did not answer. Try again in a moment.'), { cause: error });
  }
}

/** Asks Paypack about open requests: one it just told us about, one order's while its guest watches, or everyone's, so closing the app loses nothing. */
export async function lookForPayments(pool: pg.Pool, { orderId = null, ref = null }: { orderId?: string | null; ref?: string | null } = {}) {
  if (!takesPayments()) return;
  if (!orderId) await lookForPayouts(pool, ref ? { ref } : {});
  // Claiming the rows first keeps many open screens from asking about the same request at once.
  const open = await rows<Asked>(pool, `update pay_requests set looked_at = now() where id in (
      select id from pay_requests where status = 'waiting' and case when $2::text is not null then ref = $2 when $1::uuid is null then ${UNSEEN} else order_id = $1 and looked_at < now() - interval '2 seconds' end
      order by looked_at limit 10 for update skip locked)
    returning id, order_id as "orderId", ref, amount, created_at < now() - interval '2 minutes' as old`, [orderId, ref]);
  await Promise.all(open.map(async (asked) => {
    const answer = await outcome(asked).catch(() => 'waiting');
    if (answer === 'failed') await pool.query(`update pay_requests set status = 'failed' where id = $1 and status = 'waiting'`, [asked.id]);
    if (answer === 'paid') await tx(pool, async (db) => payByRequest(db, asked));
  }));
}

export const UNSEEN = `looked_at < now() - interval '10 seconds' and created_at > now() - interval '1 hour'`;

/** Sends money out of the Paypack account. It is asked for once: after a lost answer it stays unsure, and is never sent again by itself.
 * A refund does its own bookkeeping in `refund`, saved together with the withdrawal. */
export async function withdraw(pool: pg.Pool, staffId: string, asked: { id: string; phone: string; amount: number }, refund?: (db: Db) => Promise<void>) {
  if (!takesPayments()) throw new Fail(409, 'no_provider', 'Withdrawing is not ready yet.');
  await signIn().catch((cause: unknown) => { throw Object.assign(new Fail(502, 'provider', 'Paypack did not answer, so nothing was sent. Try again in a moment.'), { cause }); });
  const isNew = await tx(pool, async (db) => {
    await db.query('lock table withdrawals in share row exclusive mode');
    if (await one(db, 'select 1 from withdrawals where id = $1', [asked.id])) return false;
    if (!refund && await one(db, `select 1 from withdrawals w where status = 'waiting' and created_at > now() - interval '2 minutes' and not exists (select 1 from refunds where id = w.id)`)) throw new Fail(409, 'busy', 'Another withdrawal is still going through. Wait a moment.');
    await db.query('insert into withdrawals (id, staff_id, phone, amount) values ($1, $2, $3, $4)', [asked.id, staffId, asked.phone, asked.amount]);
    if (refund) await refund(db);
    else await db.query(`insert into audit (staff_id, action, detail) values ($1, 'money_withdrawn', $2)`, [staffId, { amount: asked.amount }]);
    return true;
  });
  if (!isNew) return;
  try {
    const { ref } = sent.parse(await paypack('transactions/cashout', { method: 'POST', body: JSON.stringify({ amount: asked.amount, number: asked.phone.replace(/^\+250/, '0') }) }));
    await pool.query('update withdrawals set ref = $2 where id = $1', [asked.id, ref]);
  } catch (error) {
    // Only a clear no means nothing left the account. A server error or silence may have come after the money did.
    if (!(error instanceof Refused) || error.status >= 500) return;
    await notSent(pool, asked.id, error.message);
    throw Object.assign(new Fail(502, 'refused', 'Paypack refused, so nothing was sent. The reason is in the list.'), { cause: error });
  }
}

/** The money never left, so a refund goes back to being owed. */
export const notSent = (pool: pg.Pool, id: string, reason: string) => tx(pool, async (db) => {
  const ended = await db.query(`update withdrawals set status = 'failed', reason = $2 where id = $1 and status = 'waiting'`, [id, reason]);
  if (ended.rowCount) await db.query('delete from refunds where id = $1', [id]);
});

async function lookForPayouts(pool: pg.Pool, { ref = null, all = false }: { ref?: string | null; all?: boolean }) {
  const open = await rows<{ id: string; ref: string }>(pool, `update withdrawals set looked_at = now() where id in (
      select id from withdrawals where status = 'waiting' and ref <> '' and ($2 or case when $1::text is not null then ref = $1 else ${UNSEEN} end)
      order by looked_at limit 10 for update skip locked)
    returning id, ref`, [ref, all]);
  await Promise.all(open.map(async (out) => {
    const done = await eventOf(out.ref, 'CASHOUT').catch(() => undefined);
    if (done?.status === 'failed') await notSent(pool, out.id, 'Paypack said it failed.');
    if (done?.status?.startsWith('success')) await pool.query(`update withdrawals set status = 'sent' where id = $1 and status = 'waiting'`, [out.id]);
  }));
}

export async function readWithdrawals(pool: pg.Pool): Promise<Withdrawals> {
  const [balance] = await Promise.all([
    paypackBalance(),
    lookForPayouts(pool, { all: true }),
  ]);
  const list = await rows<Withdrawals['list'][number]>(pool, `select w.id, w.phone, w.amount, w.reason, s.name as by, (select o.number from refunds f join orders o on o.id = f.order_id where f.id = w.id) as "order", w.created_at as "createdAt",
      case when w.status = 'waiting' and w.created_at < now() - interval '2 minutes' then 'unsure' else w.status end as status
    from withdrawals w join staff s on s.id = w.staff_id order by w.created_at desc limit 100`);
  return { balance, list };
}
