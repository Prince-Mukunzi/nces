import type pg from 'pg';
import { Fail } from './auth.ts';
import { one, rows, tx } from './db.ts';
import { limit } from './limit.ts';
import { payByRequest } from './orders.ts';

type Asked = { id: string; phone: string; amount: number; createdAt: Date };
/** A payment company: it sends the MoMo prompt to a phone and later says what happened. */
export type Provider = {
  ask(request: Omit<Asked, 'createdAt'>): Promise<void>;
  look(request: Asked): Promise<'waiting' | 'paid' | 'failed'>;
};

const PRACTICE_SECONDS = 6;
/** Moves no money. Numbers ending in 000 refuse, so both endings can be tried. */
const practice: Provider = {
  ask: async () => undefined,
  look: async ({ phone, createdAt }) => (Date.now() - createdAt.getTime() < PRACTICE_SECONDS * 1000 ? 'waiting' : phone.endsWith('000') ? 'failed' : 'paid'),
};

export const payProvider = (): Provider | null => (process.env.VITE_TEST_SITE === '1' ? practice : null);

const MAX_REQUESTS = 12;
const ASK_AGAIN_SECONDS = 45;

export async function askToPay(pool: pg.Pool, guestId: string, asked: { id: string; orderId: string; phone: string }) {
  const provider = payProvider();
  if (!provider) throw new Fail(409, 'no_provider', 'Paying in the app is not ready yet. Pay at the information desk.');
  if (await one(pool, 'select 1 from pay_requests where id = $1', [asked.id])) return;
  await limit(pool, 'ask', asked.phone, 8, 10);
  const amount = await tx(pool, async (db) => {
    const order = await one<{ status: string; due: number }>(db, `select o.status, o.total - ((select coalesce(sum(amount), 0) from payments where order_id = o.id and status = 'confirmed')
        - (select coalesce(sum(amount), 0) from refunds where order_id = o.id))::int as due
      from orders o where o.id = $1 and o.guest_id = $2 for update`, [asked.orderId, guestId]);
    if (!order) throw new Fail(404, 'missing', 'That order was not found.');
    if (order.status === 'paid' || order.due <= 0) throw new Fail(409, 'paid', 'This is already paid.');
    if (order.status !== 'unpaid') throw new Fail(409, 'taken', 'This is no longer held. Make a new booking.');
    const before = await one<{ n: number; fresh: boolean }>(db, `select count(*)::int as n, coalesce(bool_or(status = 'waiting' and created_at > now() - make_interval(secs => $2)), false) as fresh
      from pay_requests where order_id = $1`, [asked.orderId, ASK_AGAIN_SECONDS]);
    if (before?.fresh) throw new Fail(409, 'asked', 'A request is already on that phone. Approve it, or wait a moment.');
    if ((before?.n ?? 0) >= MAX_REQUESTS) throw new Fail(429, 'too_many', 'Too many tries. Wait a few minutes and try again.');
    await db.query('insert into pay_requests (id, order_id, phone, amount) values ($1, $2, $3, $4)', [asked.id, asked.orderId, asked.phone, order.due]);
    await db.query(`update orders set expires_at = greatest(expires_at, now() + interval '5 minutes') where id = $1 and expires_at is not null`, [asked.orderId]);
    return order.due;
  });
  try {
    await provider.ask({ id: asked.id, phone: asked.phone, amount });
  } catch {
    await pool.query(`update pay_requests set status = 'failed' where id = $1 and status = 'waiting'`, [asked.id]);
    throw new Fail(502, 'provider', 'MoMo did not answer. Try again in a moment.');
  }
}

/** Asks the provider about every open request of an order, so an older prompt approved late still counts. */
export async function lookForPayment(pool: pg.Pool, guestId: string, orderId: string) {
  const provider = payProvider();
  if (!provider) return;
  // Claiming the rows first keeps many open screens from asking the provider about the same request at once.
  const open = await rows<Asked>(pool, `update pay_requests r set looked_at = now() from orders o
    where o.id = r.order_id and o.id = $1 and o.guest_id = $2 and r.status = 'waiting' and r.looked_at < now() - interval '2 seconds'
    returning r.id, r.phone, r.amount, r.created_at as "createdAt"`, [orderId, guestId]);
  for (const request of open) {
    const answer = await provider.look(request);
    if (answer === 'failed') await pool.query(`update pay_requests set status = 'failed' where id = $1 and status = 'waiting'`, [request.id]);
    if (answer === 'paid') await tx(pool, async (db) => payByRequest(db, orderId, request));
  }
}
