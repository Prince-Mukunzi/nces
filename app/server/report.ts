import { clockLabel, dateLabel, orderRef, placesOf, shiftNow, slotsLabel, staysLabel } from '../shared/time.ts';
import type { Report, StayKind } from '../shared/types.ts';
import { Fail } from './auth.ts';
import { rows, type Db } from './db.ts';
import { readEvent, readOrders, readUnits } from './read.ts';

export const REPORTS = ['bookings', 'allocation', 'rooms', 'sales', 'payments', 'deliveries', 'care', 'desk'] as const;
export type ReportName = (typeof REPORTS)[number];

const at = (value: string | Date | null) => {
  if (!value) return '';
  const ms = new Date(value).getTime();
  return `${dateLabel(ms)} ${clockLabel(ms)}`;
};
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const kindOf = (kind: string) => (kind === 'igitaka' ? 'Umbrella' : capital(kind));
const yes = (value: boolean) => (value ? 'Yes' : 'No');
const minutes = (from: string | Date, to: string | Date) => (new Date(to).getTime() - new Date(from).getTime()) / 60_000;

const ORDER = { unpaid: 'Waiting for payment', checking: 'Payment being checked', paid: 'Paid', stuck: 'Needs help', expired: 'Not paid in time', cancelled: 'Cancelled' };
const PAYMENT: Record<string, string> = { confirmed: 'Approved', rejected: 'Rejected', checking: 'Waiting' };

export async function report(db: Db, name: ReportName): Promise<Report[]> {
  const event = await readEvent(db);
  const isStay = `o.kind <> 'food'`;

  if (name === 'bookings' || name === 'rooms') {
    const orders = await readOrders(db, name === 'rooms' ? `o.kind = 'room'` : isStay);
    return [{ title: name === 'rooms' ? 'Room enquiry log' : 'Booking records', columns: ['Order', 'Asked', 'Type', 'Location', 'When', 'Payer', 'Phone', 'Amount', 'Received', 'Status', 'Stage'],
      rows: orders.map((o) => [orderRef(o.number), at(o.createdAt), kindOf(o.kind), placesOf(o.stays), staysLabel(event, o), o.guest, o.phone, o.total, o.confirmed, ORDER[o.status], o.stage === 'in' ? 'Checked in' : o.stage === 'out' ? 'Finished' : 'Not arrived']) }];
  }

  if (name === 'allocation') {
    const [units, orders] = [await readUnits(db), await readOrders(db, `${isStay} and o.status = 'paid'`)];
    return [{ title: 'Retreat allocation list', columns: ['Location', 'Type', 'Direction', 'When', 'Guest', 'Phone', 'ID', 'Checked in'],
      rows: [...orders.flatMap((o) => o.stays.filter((s) => !s.unitId).map((s) => ['No room number yet', s.unit, '', slotsLabel(event, 'room', s.slots), o.guest, o.phone, o.code, yes(o.stage !== 'new')])),
        ...units.filter((u) => u.kind !== 'desk' && u.kind !== 'hall').flatMap((u) => {
        const here = orders.flatMap((o) => o.stays.filter((s) => s.unitId === u.id).map((s) => ({ ...o, slots: s.slots }))).sort((a, b) => a.slots[0] - b.slots[0]);
        return here.length ? here.map((o) => [u.name, u.label || kindOf(u.kind), u.direction, slotsLabel(event, o.kind as StayKind, o.slots), o.guest, o.phone, o.code, yes(o.stage !== 'new')]) : [[u.name, u.label || kindOf(u.kind), u.direction, 'Free', '', '', '', '']];
      })] }];
  }

  if (name === 'sales') {
    const paid = await readOrders(db, `o.status = 'paid'`);
    const sums = new Map<string, [number, number]>();
    const add = (key: string, qty: number, amount: number) => { const s = sums.get(key) ?? [0, 0]; sums.set(key, [s[0] + qty, s[1] + amount]); };
    for (const o of paid) {
      const day = dateLabel(new Date(o.paidAt ?? o.createdAt).getTime());
      if (o.kind === 'food') for (const l of o.lines) add(`Item\u0000${l.name}`, l.qty, l.qty * l.price);
      else add(`Item\u0000${kindOf(o.kind)}`, o.stays.length, o.total);
      if (o.kind === 'food') add(`Location\u0000${o.place}`, 1, o.total);
      else for (const s of o.stays) add(`Location\u0000${s.unit}`, 1, s.price);
      add(`Day\u0000${day}`, 1, o.total);
    }
    return [{ title: 'Sales', columns: ['Group', 'Name', 'Quantity', 'Amount (RWF)'], rows: [['All', 'Total', paid.length, paid.reduce((n, o) => n + o.total, 0)],
      ...[...sums].sort(([a], [b]) => a.localeCompare(b)).map(([key, [qty, amount]]) => [...key.split('\u0000'), qty, amount])] }];
  }

  if (name === 'payments') {
    const list = await rows<{ number: number; guest: string; phone: string; method: string; txid: string | null; kind: string; total: number; amount: number | null; status: string; reason: string; by: string | null; created_at: Date; image: boolean }>(db, `
      select o.number, g.name as guest, g.phone, p.method, p.txid, o.kind, o.total, p.amount, p.status, p.reason, s.name as by, p.created_at, p.image is not null as image
      from payments p join orders o on o.id = p.order_id join guests g on g.id = o.guest_id left join staff s on s.id = p.checked_by order by p.created_at`);
    const loose = await rows<{ txid: string; amount: number; sender: string; created_at: Date }>(db, 'select txid, amount, sender, created_at from receipts where payment_id is null order by created_at');
    const back = await rows<{ number: number; guest: string; method: string; amount: number; by: string | null; created_at: Date }>(db, `
      select o.number, g.name as guest, f.method, f.amount, s.name as by, f.created_at
      from refunds f join orders o on o.id = f.order_id join guests g on g.id = o.guest_id left join staff s on s.id = f.staff_id order by f.created_at`);
    const event = await readEvent(db);
    const toHotel = list.filter((p) => p.kind === 'room' && p.method === 'momo' && p.status === 'confirmed');
    const returned = back.reduce((n, f) => n + f.amount, 0);
    const count = (status: string) => [list.filter((p) => p.status === status).length, list.filter((p) => p.status === status).reduce((n, p) => n + (p.amount ?? 0), 0)];
    return [
      { title: 'Payment totals', columns: ['Status', 'Payments', 'Amount (RWF)'], rows: [['Approved', ...count('confirmed')], ['Rejected', ...count('rejected')], ['Waiting', ...count('checking')], ['Given back', back.length, returned],
        ['Approved less given back', '', (count('confirmed')[1] ?? 0) - returned],
        ...(event.roomPayCode ? [['Of the approved: hotel rooms by MoMo, paid to the hotel', toHotel.length, toHotel.reduce((n, p) => n + (p.amount ?? 0), 0)]] : [])] },
      { title: 'Payments', columns: ['Order', 'Sent', 'Guest', 'Phone', 'Method', 'Transaction ID', 'Due', 'Received', 'Status', 'Reason', 'Checked by', 'Screenshot'],
        rows: list.map((p) => [orderRef(p.number), at(p.created_at), p.guest, p.phone, p.method === 'cash' ? 'Cash' : 'MoMo', p.txid ?? '', p.total, p.amount ?? '', PAYMENT[p.status] ?? p.status, p.reason, p.by ?? '', yes(p.image)]) },
      { title: 'Money given back', columns: ['Order', 'When', 'Guest', 'Method', 'Amount (RWF)', 'By'],
        rows: back.map((f) => [orderRef(f.number), at(f.created_at), f.guest, f.method === 'cash' ? 'Cash' : 'MoMo', f.amount, f.by ?? '']) },
      { title: 'Money without an order', columns: ['Transaction ID', 'Amount (RWF)', 'From', 'Added'], rows: loose.map((r) => [r.txid, r.amount, r.sender, at(r.created_at)]) },
    ];
  }

  if (name === 'deliveries') {
    const done = await rows<{ number: number; volunteer: string | null; place: string | null; paid_at: Date; accepted_at: Date | null; delivered_at: Date | null; stage: string }>(db, `
      select o.number, s.name as volunteer, coalesce(u.name, 'Room ' || nullif(o.room, '')) as place, o.paid_at, o.accepted_at, o.delivered_at, o.stage
      from orders o left join staff s on s.id = o.usher_id left join units u on u.id = o.place_id where o.kind = 'food' and o.status = 'paid' order by o.paid_at`);
    const people = [...new Set(done.map((d) => d.volunteer ?? 'Nobody yet'))].sort();
    return [
      { title: 'Deliveries by volunteer', columns: ['Volunteer', 'Orders', 'Delivered', 'Average minutes'], rows: people.map((person) => {
        const mine = done.filter((d) => (d.volunteer ?? 'Nobody yet') === person);
        const times = mine.flatMap((d) => (d.delivered_at ? [minutes(d.paid_at, d.delivered_at)] : []));
        return [person, mine.length, times.length, times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : ''];
      }) },
      { title: 'Deliveries', columns: ['Order', 'Location', 'Volunteer', 'Shift', 'Paid', 'Accepted', 'Delivered'],
        rows: done.map((d) => [orderRef(d.number), d.place ?? '', d.volunteer ?? '', shiftNow(event, d.paid_at.getTime()) ?? '', at(d.paid_at), at(d.accepted_at), at(d.delivered_at)]) },
    ];
  }

  if (name === 'care') {
    const counts = await rows<{ status: string; n: number }>(db, `select status, count(*)::int as n from care group by status`);
    const of = (...s: string[]) => counts.filter((c) => s.includes(c.status)).reduce((n, c) => n + c.n, 0);
    return [{ title: 'Pastoral care', columns: ['', 'Number'], rows: [['Requests', of('new', 'assigned', 'met', 'closed', 'cancelled')], ['Met', of('met', 'closed')], ['Waiting', of('new', 'assigned')], ['Cancelled by the guest', of('cancelled')]] }];
  }

  if (name === 'desk') {
    const log = await rows<{ kind: string; item: string; detail: string; found_at: string; owner: string; returned: boolean; created_at: Date }>(db, 'select kind, item, detail, found_at, owner, returned, created_at from desk_log order by created_at');
    return [{ title: 'Enquiries and lost and found', columns: ['When', 'Type', 'Item', 'Description', 'Where found', 'Owner', 'Returned'],
      rows: log.map((l) => [at(l.created_at), l.kind === 'lost' ? 'Lost and found' : 'Enquiry', l.item, l.detail, l.found_at, l.owner, l.kind === 'lost' ? yes(l.returned) : '']) }];
  }
  throw new Fail(404, 'missing', 'There is no such report.');
}
