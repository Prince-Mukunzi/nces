import { roomsLeft } from '../shared/rooms.ts';
import { toGiveBack } from '../shared/money.ts';
import { choices, phaseOf, stayPrice } from '../shared/time.ts';
import type { EventInfo, OrderKind, OrderStatus, Slots, StayKind } from '../shared/types.ts';
import { Fail } from './auth.ts';
import { codeOf, one, rows, type Db } from './db.ts';
import { readEvent, readRoomTypes } from './read.ts';

const MAX_OPEN_ORDERS = 6;
const MAX_PROOFS = 12;
const MAX_UNPAID_PLACES = 10;

type Row = { id: string; guest_id: string; kind: OrderKind; total: number; status: OrderStatus };

type Wanted = { unitId: string; slots: Slots } | { roomType: string; slots: Slots };
export type NewOrder =
  | { id: string; kind: 'food'; placeId: string | null; room: string; total: number; lines: { dishId: string; qty: number }[] }
  | { id: string; kind: StayKind; stays: Wanted[]; total: number };

const lockOrder = (db: Db, id: string) =>
  one<Row>(db, 'select id, guest_id, kind, total, status from orders where id = $1 for update', [id]);

const setStatus = (db: Db, id: string, status: OrderStatus, holdMinutes: number | null = null) =>
  db.query(`update orders set status = $2, updated_at = now(),
    expires_at = case when $3::int is null then null else now() + make_interval(mins => $3::int) end where id = $1`, [id, status, holdMinutes]);

async function savepoint(db: Db, work: () => Promise<void>): Promise<boolean> {
  await db.query('savepoint attempt');
  try {
    await work();
    await db.query('release savepoint attempt');
    return true;
  } catch (error) {
    await db.query('rollback to savepoint attempt');
    if (codeOf(error) === '23P01' || error instanceof Fail) return false;
    throw error;
  }
}

async function takeStock(db: Db, orderId: string) {
  const lines = await rows<{ dish_id: string; name: string; qty: number }>(db,
    'select dish_id, name, qty from order_lines where order_id = $1 order by dish_id', [orderId]);
  for (const line of lines) {
    const taken = await db.query('update dishes set stock = stock - $2 where id = $1 and (stock is null or stock >= $2)', [line.dish_id, line.qty]);
    if (!taken.rowCount) throw new Fail(409, 'sold_out', 'There isn’t enough of something in your order.');
  }
}

async function release(db: Db, order: Pick<Row, 'id' | 'kind'>) {
  if (order.kind !== 'food') {
    await db.query('update stays set live = false where order_id = $1', [order.id]);
    return;
  }
  const lines = await rows<{ dish_id: string; qty: number }>(db, 'select dish_id, qty from order_lines where order_id = $1 order by dish_id', [order.id]);
  for (const line of lines) await db.query('update dishes set stock = stock + $2 where id = $1', [line.dish_id, line.qty]);
}

const retake = (db: Db, order: Pick<Row, 'id' | 'kind'>) =>
  savepoint(db, async () => {
    if (order.kind === 'food') await takeStock(db, order.id);
    else {
      await db.query('update stays set live = true where order_id = $1', [order.id]);
      await roomsFit(db, order.id);
    }
  });

/** Runs after the stays are saved. Locking the types first makes people asking at the same moment take turns. */
async function roomsFit(db: Db, orderId: string) {
  const asked = await rows<{ type: string; slots: Slots }>(db, 'select room_type as type, json_build_array(lower(slots), upper(slots)) as slots from stays where order_id = $1 and unit_id is null', [orderId]);
  if (!asked.length) return;
  await db.query('select 1 from room_types order by name for update');
  const [event, types] = [await readEvent(db), await readRoomTypes(db)];
  if (asked.some(({ type, slots }) => roomsLeft(types, event.rooms, type, slots) < 0)) throw new Fail(409, 'taken', 'There aren’t enough rooms of that type left. Pick again.');
}

/** What one person, or one phone number, holds without a payment the desk has approved. */
async function unapproved(db: Db, guestId: string) {
  const held = await one<{ orders: number; places: number }>(db, `select count(*)::int as orders,
      coalesce(sum((select count(*) from stays s where s.order_id = o.id and s.live)), 0)::int as places
    from orders o where o.status in ('unpaid', 'checking')
      and o.guest_id in (select b.id from guests a join guests b on b.id = a.id or (a.phone <> '' and b.phone = a.phone) where a.id = $1)`, [guestId]);
  return held ?? { orders: 0, places: 0 };
}

async function mayHold(db: Db, order: Row) {
  const held = await unapproved(db, order.guest_id);
  const more = await one<{ n: number }>(db, 'select count(*)::int as n from stays where order_id = $1', [order.id]);
  return held.orders < MAX_OPEN_ORDERS && held.places + (more?.n ?? 0) <= MAX_UNPAID_PLACES;
}

const holds = (status: OrderStatus) => status === 'unpaid' || status === 'checking' || status === 'paid';

export async function expireHolds(db: Db) {
  const late = await rows<Row>(db, `select id, guest_id, kind, total, status from orders
    where status = 'unpaid' and expires_at < now() order by id for update skip locked`);
  for (const order of late) {
    await release(db, order);
    await setStatus(db, order.id, 'expired');
  }
}

export function duringEvent(event: EventInfo, now = Date.now()) {
  const phase = phaseOf(event, now);
  if (phase === 'before') throw new Fail(409, 'not_yet', 'This opens when the event starts.');
  if (phase === 'after') throw new Fail(409, 'ended', 'The event has ended.');
}

/** A typed room number becomes the real room when the hotel's rooms are in the list. */
export async function placeOf(db: Db, placeId: string | null, room: string): Promise<{ id: string | null; room: string }> {
  if (placeId || !room) return { id: placeId, room: '' };
  const known = await one<{ id: string }>(db, `select id from units where kind = 'room' and not gone and lower(name) in (lower($1), 'room ' || lower($1)) limit 1`, [room]);
  return known ? { id: known.id, room: '' } : { id: null, room };
}

export async function createOrder(db: Db, guestId: string, input: NewOrder, now = Date.now()) {
  const existing = await one<Row>(db, 'select id, guest_id, kind, total, status from orders where id = $1', [input.id]);
  if (existing) {
    if (existing.guest_id !== guestId) throw new Fail(403, 'not_yours', 'That order belongs to someone else.');
    return;
  }

  await db.query('select 1 from guests where id = $1 for update', [guestId]);
  await expireHolds(db);
  const held = await unapproved(db, guestId);
  if (held.orders >= MAX_OPEN_ORDERS) throw new Fail(409, 'too_many', 'Pay for or cancel what you already have first.');
  if (input.kind !== 'food' && held.places + input.stays.length > MAX_UNPAID_PLACES) {
    throw new Fail(409, 'too_many', 'You can hold 10 places until your payments are approved.');
  }

  const event = await readEvent(db);
  const shown = { food: event.showFood, tent: event.showTent, igitaka: event.showTent, room: event.showRoom }[input.kind];
  if (!shown) throw new Fail(409, 'closed', 'This is closed at the moment.');
  if (input.kind === 'food') duringEvent(event, now);

  const insert = (total: number, placeId: string | null, room = '') => {
    if (total !== input.total) throw new Fail(409, 'price_changed', 'The price just changed. Check it and try again.');
    return db.query(`insert into orders (id, guest_id, kind, total, status, place_id, expires_at, paid_at, room)
      values ($1, $2, $3, $4, $5, $6, case when $4 = 0 then null else now() + make_interval(mins => $7) end, case when $4 = 0 then now() end, $8)`,
      [input.id, guestId, input.kind, total, total === 0 ? 'paid' : 'unpaid', placeId, event.holdMinutes, room]);
  };

  if (input.kind === 'food') {
    const place = await placeOf(db, input.placeId, input.room);
    if (!place.room && !await one(db, 'select 1 from units where id = $1 and not gone', [place.id])) throw new Fail(409, 'place', 'That location is no longer used. Pick another.');
    const wanted = new Map<string, number>();
    for (const line of input.lines) wanted.set(line.dishId, (wanted.get(line.dishId) ?? 0) + line.qty);
    const dishes = await rows<{ id: string; name: string; price: number; open: boolean }>(db,
      'select id, name, price, open from dishes where id = any($1) and not gone', [[...wanted.keys()]]);
    const missing = dishes.find((d) => !d.open);
    if (missing) throw new Fail(409, 'sold_out', 'Something in your order has sold out.');
    if (dishes.length !== wanted.size) throw new Fail(409, 'sold_out', 'Something in your order is no longer on the menu.');
    await insert(dishes.reduce((sum, d) => sum + d.price * (wanted.get(d.id) ?? 0), 0), place.id, place.room);
    for (const dish of dishes) {
      await db.query('insert into order_lines (order_id, dish_id, name, price, qty) values ($1, $2, $3, $4, $5)',
        [input.id, dish.id, dish.name, dish.price, wanted.get(dish.id)]);
    }
    await takeStock(db, input.id);
    return;
  }

  const units = await rows<{ id: string; kind: StayKind; label: string; priceHalf: number | null; priceFull: number; open: boolean }>(db,
    'select id, kind, label, price_half as "priceHalf", price_full as "priceFull", open from units where id = any($1) and not gone order by id for share', [input.stays.flatMap((s) => ('unitId' in s ? s.unitId : []))]);
  const types = input.kind === 'room' ? await readRoomTypes(db) : [];
  const times = choices(event, input.kind, now);
  const stays: { unitId: string | null; type: string; slots: Slots; price: number }[] = [];
  for (const wanted of input.stays) {
    const { slots } = wanted;
    const type = 'roomType' in wanted ? types.find((r) => r.name === wanted.roomType) : undefined;
    const unit = 'unitId' in wanted ? units.find((u) => u.id === wanted.unitId) : type && { id: null, kind: 'room' as const, label: type.name, priceHalf: null, priceFull: type.price, open: true };
    if (!unit || unit.kind !== input.kind || !unit.open) throw new Fail(409, 'closed', 'That one is not open for booking.');
    const price = stayPrice(unit, slots);
    if (price === null || !times.some((c) => c.slots[0] === slots[0] && c.slots[1] === slots[1])) throw new Fail(409, 'too_late', 'That time is no longer available.');
    stays.push({ unitId: unit.id, type: unit.kind === 'room' ? unit.label : '', slots, price });
  }
  await insert(stays.reduce((sum, s) => sum + s.price, 0), null);
  // Always in the same order, so two people booking the same tents wait for each other instead of deadlocking.
  stays.sort((a, b) => (a.unitId ?? '').localeCompare(b.unitId ?? '') || a.slots[0] - b.slots[0]);
  for (const { unitId, type, slots, price } of stays) {
    await orTaken(db.query('insert into stays (order_id, unit_id, slots, price, room_type) values ($1, $2, int4range($3, $4), $5, $6)', [input.id, unitId, ...slots, price, type]),
      stays.length > 1 ? 'Someone just booked one of those. Pick again.' : 'Someone just booked that one. Pick another.');
  }
  await roomsFit(db, input.id);
}

async function orTaken(work: Promise<unknown>, message: string) {
  try {
    await work;
  } catch (error) {
    if (codeOf(error) === '23P01') throw new Fail(409, 'taken', message);
    throw error;
  }
}

export async function moveStay(db: Db, orderId: string, unitId: string, stayId?: number) {
  const order = await lockOrder(db, orderId);
  if (!order || order.kind === 'food' || order.status === 'cancelled' || order.status === 'expired') throw new Fail(404, 'missing', 'That booking is gone.');
  const unit = await one<{ kind: StayKind; label: string }>(db, 'select kind, label from units where id = $1 and not gone', [unitId]);
  const stay = await one<{ id: number }>(db, 'select id from stays where order_id = $1 and ($2::int is null or id = $2) order by id limit 1', [orderId, stayId ?? null]);
  if (!unit || unit.kind !== order.kind || !stay) throw new Fail(409, 'closed', 'Pick one of the same kind.');
  await orTaken(db.query(`update stays set unit_id = $2, live = true, room_type = case when $3 = '' then room_type else $3 end where id = $1`, [stay.id, unitId, unit.kind === 'room' ? unit.label : '']), 'Someone just booked that one. Pick another.');
  if (order.status === 'stuck' && await retake(db, order)) await settle(db, { ...order, status: 'checking' });
}

export async function deleteOrder(db: Db, orderId: string) {
  const order = await lockOrder(db, orderId);
  if (!order) return;
  if (holds(order.status)) await release(db, order);
  await db.query('delete from orders where id = $1', [orderId]);
}

export async function cancelOrder(db: Db, orderId: string, guestId?: string) {
  const order = await lockOrder(db, orderId);
  if (!order || (guestId && order.guest_id !== guestId)) throw new Fail(404, 'missing', 'That order was not found.');
  if (order.status === 'cancelled' || order.status === 'expired') return;
  if (guestId) {
    const paid = await one(db, `select 1 from payments where order_id = $1 and status <> 'rejected'`, [orderId]);
    if (order.status !== 'unpaid' || paid) throw new Fail(409, 'paid', 'You already sent payment. Ask the help desk to cancel it.');
  }
  if (holds(order.status) || order.status === 'stuck' && order.kind !== 'food') await release(db, order);
  await setStatus(db, orderId, 'cancelled');
}

export type Proof = { id: string; orderId: string; txid: string | null; message: string; image: Buffer | null };

export async function submitProof(db: Db, guestId: string, proof: Proof) {
  const order = await lockOrder(db, proof.orderId);
  if (!order || order.guest_id !== guestId) throw new Fail(404, 'missing', 'That order was not found.');
  if (await one(db, 'select 1 from payments where id = $1', [proof.id])) return;
  if (order.status === 'paid') throw new Fail(409, 'paid', 'This is already paid.');

  const sent = await one<{ n: number }>(db, 'select count(*)::int as n from payments where order_id = $1', [proof.orderId]);
  if ((sent?.n ?? 0) >= MAX_PROOFS) throw new Fail(429, 'too_many', 'Too many tries. Wait a few minutes and try again.');

  if (!proof.txid && await one(db, `select 1 from payments where order_id = $1 and status = 'checking'`, [proof.orderId])) return;
  if (proof.txid && await one(db, `select 1 from payments where txid = $1 and status <> 'rejected'`, [proof.txid])) {
    throw new Fail(409, 'txid_used', 'That transaction ID was already used. Check the number.');
  }
  await db.query(`insert into payments (id, order_id, method, txid, message, image, status) values ($1, $2, 'momo', $3, $4, $5, 'checking')`,
    [proof.id, proof.orderId, proof.txid, proof.message, proof.image]);

  const held = holds(order.status) || (order.status === 'expired' && await mayHold(db, order) && await retake(db, order));
  await setStatus(db, order.id, held ? 'checking' : 'stuck');
  if (proof.txid) await matchReceipt(db, proof.txid);
}

export async function matchReceipt(db: Db, txid: string): Promise<boolean> {
  const match = await one<{ id: string; amount: number; added_by: string | null }>(db, `
    select p.id, r.amount, r.added_by from receipts r join payments p on p.txid = r.txid and p.status = 'checking'
    where r.txid = $1 and r.payment_id is null`, [txid]);
  if (!match) return false;
  await db.query('update receipts set payment_id = $2 where txid = $1', [txid, match.id]);
  await confirmPayment(db, match.id, match.amount, match.added_by);
  return true;
}

async function settle(db: Db, order: Row) {
  const sum = await one<{ paid: number; waiting: number }>(db, `
    select (coalesce(sum(amount) filter (where status = 'confirmed'), 0) - (select coalesce(sum(amount), 0) from refunds where order_id = $1))::int as paid,
      count(*) filter (where status = 'checking')::int as waiting
    from payments where order_id = $1`, [order.id]);
  const paid = sum?.paid ?? 0;
  if (order.status === 'stuck' || order.status === 'cancelled' || order.status === 'expired') return;
  if (paid >= order.total) {
    await db.query('update orders set paid_at = coalesce(paid_at, now()) where id = $1', [order.id]);
    return setStatus(db, order.id, 'paid');
  }
  if (sum?.waiting) return setStatus(db, order.id, 'checking');
  const { holdMinutes } = await readEvent(db);
  return setStatus(db, order.id, 'unpaid', paid > 0 ? null : holdMinutes);
}

export async function confirmPayment(db: Db, paymentId: string, amount: number, staffId: string | null) {
  const target = await one<{ order_id: string }>(db, 'select order_id from payments where id = $1', [paymentId]);
  const order = target && await lockOrder(db, target.order_id);
  if (!order) throw new Fail(404, 'missing', 'That payment was not found.');
  const done = await db.query(`update payments set status = 'confirmed', amount = $2, checked_by = $3, checked_at = now(), reason = '' where id = $1 and status = 'checking'`,
    [paymentId, amount, staffId]);
  if (done.rowCount) await settle(db, order);
}

export async function rejectPayment(db: Db, paymentId: string, reason: string, staffId: string) {
  const target = await one<{ order_id: string }>(db, 'select order_id from payments where id = $1', [paymentId]);
  const order = target && await lockOrder(db, target.order_id);
  if (!order) throw new Fail(404, 'missing', 'That payment was not found.');
  const done = await db.query(`update payments set status = 'rejected', reason = $2, checked_by = $3, checked_at = now() where id = $1 and status = 'checking'`,
    [paymentId, reason, staffId]);
  if (!done.rowCount) return;
  if (order.status !== 'stuck') return settle(db, order);
  const left = await one(db, `select 1 from payments where order_id = $1 and status <> 'rejected'`, [order.id]);
  if (left) return;
  if (order.kind !== 'food') await release(db, order);
  await setStatus(db, order.id, 'cancelled');
}

const reopened = (db: Db, order: Row) => (order.status === 'expired' || order.status === 'cancelled' ? retake(db, order) : Promise.resolve(false));

export type Received = { id: string; method: 'cash' | 'momo'; amount: number; txid: string | null; image: Buffer | null };

export async function recordPayment(db: Db, orderId: string, received: Received, staffId: string) {
  const order = await lockOrder(db, orderId);
  if (!order) throw new Fail(404, 'missing', 'That order was not found.');
  const { txid } = received;
  const again = await one<{ order_id: string; status: string }>(db, `select order_id, status from payments where id = $1 or (order_id = $2 and txid = $3 and status = 'confirmed')`, [received.id, orderId, txid]);
  if (again) return;
  if (!holds(order.status) && !await reopened(db, order)) throw new Fail(409, 'taken', 'This is no longer held. Make a new booking.');

  const receipt = txid ? await one<{ amount: number; payment_id: string | null }>(db, 'select amount, payment_id from receipts where txid = $1 for update', [txid]) : undefined;
  if (receipt?.payment_id) throw new Fail(409, 'txid_used', 'That money was already matched to another order.');
  const amount = receipt?.amount ?? received.amount;
  const sent = txid ? await one<{ id: string }>(db, `update payments set status = 'confirmed', amount = $3, checked_by = $4, checked_at = now(), image = coalesce(image, $5)
    where order_id = $1 and txid = $2 and status = 'checking' returning id`, [orderId, txid, amount, staffId, received.image]) : undefined;
  if (!sent) {
    await db.query(`insert into payments (id, order_id, method, txid, image, status, amount, checked_by, checked_at) values ($1, $2, $3, $4, $5, 'confirmed', $6, $7, now())`,
      [received.id, orderId, received.method, txid, received.image, amount, staffId]);
  }
  if (receipt) await db.query('update receipts set payment_id = $2 where txid = $1', [txid, sent?.id ?? received.id]);
  await settle(db, { ...order, status: 'checking' });
}

/** Money Paypack says has arrived. It is always recorded, even when the order has ended meanwhile. */
export async function payByRequest(db: Db, request: { id: string; orderId: string; ref: string; amount: number }) {
  const order = await lockOrder(db, request.orderId);
  const done = await db.query(`update pay_requests set status = 'paid' where id = $1 and status <> 'paid'`, [request.id]);
  if (!order || !done.rowCount) return;
  await db.query(`insert into payments (id, order_id, method, txid, status, amount, checked_at) values ($1, $2, 'momo', $3, 'confirmed', $4, now())`, [request.id, order.id, request.ref, request.amount]);
  if (order.status === 'expired' && !await retake(db, order)) return setStatus(db, order.id, 'stuck');
  await settle(db, { ...order, status: order.status === 'expired' ? 'checking' : order.status });
}

export async function undoPayment(db: Db, paymentId: string) {
  const payment = await one<{ order_id: string; method: string; status: string }>(db, 'select order_id, method, status from payments where id = $1', [paymentId]);
  const order = payment && await lockOrder(db, payment.order_id);
  if (!order) throw new Fail(404, 'missing', 'That payment was not found.');
  if (payment.status === 'checking') return;
  if (payment.status === 'confirmed') {
    if (!holds(order.status)) throw new Fail(409, 'closed', 'That order is no longer active.');
    if (await one(db, 'select 1 from refunds where order_id = $1', [order.id])) throw new Fail(409, 'late', 'Money was already given back for this order.');
    if (await one(db, `select 1 from orders where id = $1 and stage <> 'new'`, [order.id])) throw new Fail(409, 'late', 'This order is already being used, so its payment stays.');
    await db.query('update receipts set payment_id = null where payment_id = $1', [paymentId]);
    if (payment.method === 'cash') {
      await db.query(`update payments set status = 'rejected', reason = 'Recorded by mistake' where id = $1`, [paymentId]);
    } else await db.query(`update payments set status = 'checking', amount = null, checked_by = null, checked_at = null where id = $1`, [paymentId]);
    await db.query('update orders set paid_at = null where id = $1', [order.id]);
    return settle(db, { ...order, status: 'checking' });
  }
  if (payment.method === 'cash') throw new Fail(409, 'closed', 'Record the cash again instead.');
  await db.query(`update payments set status = 'checking', reason = '', checked_by = null, checked_at = null where id = $1`, [paymentId]);
  if (order.status === 'paid') return;
  await setStatus(db, order.id, holds(order.status) || await reopened(db, order) ? 'checking' : 'stuck');
}

export type Refund = { id: string; method: 'cash' | 'momo'; amount: number };

export async function giveBack(db: Db, orderId: string, refund: Refund, staffId: string) {
  const order = await lockOrder(db, orderId);
  if (!order) throw new Fail(404, 'missing', 'That order was not found.');
  if (await one(db, 'select 1 from refunds where id = $1', [refund.id])) return;
  const net = await one<{ n: number }>(db, `select (coalesce((select sum(amount) from payments where order_id = $1 and status = 'confirmed'), 0)
    - coalesce((select sum(amount) from refunds where order_id = $1), 0))::int as n`, [orderId]);
  if (refund.amount > toGiveBack(order.status, order.total, net?.n ?? 0)) throw new Fail(409, 'too_much', 'That is more than there is to give back.');
  await db.query('insert into refunds (id, order_id, method, amount, staff_id) values ($1, $2, $3, $4, $5)', [refund.id, orderId, refund.method, refund.amount, staffId]);
}
