import { forHotel, HOTEL } from '../shared/money.ts';
import { lineLabel, SECTIONS } from '../shared/menu.ts';
import { clockLabel, dateLabel, orderRef, localTime, placesOf, shiftNow, shiftStart, slotsLabel, staysLabel } from '../shared/time.ts';
import type { OrderKind, Report, StayKind } from '../shared/types.ts';
import { Fail } from './auth.ts';
import { rows, type Db } from './db.ts';
import { readEvent, readOrders, readUnits } from './read.ts';

export const REPORTS = ['summary', 'bookings', 'allocation', 'rooms', 'sales', 'payments', 'deliveries', 'care', 'desk'] as const;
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

async function careRows(db: Db): Promise<[string, number][]> {
  const counts = await rows<{ status: string; n: number }>(db, `select status, count(*)::int as n from care group by status`);
  const of = (...s: string[]) => counts.filter((c) => s.includes(c.status)).reduce((n, c) => n + c.n, 0);
  return [['Requests', of('new', 'assigned', 'met', 'closed', 'cancelled')], ['Met', of('met', 'closed')], ['Waiting', of('new', 'assigned')], ['Cancelled by the guest', of('cancelled')]];
}

/** Totals only: this one is sent outside the team, so never a name, a phone or an order number. */
async function summary(db: Db): Promise<Report[]> {
  const [event, orders, units] = [await readEvent(db), await readOrders(db, 'true'), await readUnits(db)];
  const day = (ms: number) => `${dateLabel(ms)} ${localTime(ms).slice(0, 4)}, ${clockLabel(ms)}`;
  const paid = orders.filter((o) => o.status === 'paid');
  const came = (list: typeof orders) => list.filter((o) => o.stage !== 'new').length;
  const guests = (list: typeof orders) => new Set(list.map((o) => o.guestId)).size;
  const sum = (list: { amount: number }[]) => list.reduce((n, x) => n + x.amount, 0);
  const [tents, rooms] = [paid.filter((o) => o.kind === 'tent'), paid.filter((o) => o.kind === 'room')];
  const nights = rooms.flatMap((o) => o.stays.map((s) => ({ type: s.type || s.unit, n: (s.slots[1] - s.slots[0]) / 2, amount: s.price })));
  const taken = await rows<{ kind: OrderKind; method: string; n: number; amount: number }>(db, `
    select o.kind, p.method, count(*)::int as n, sum(p.amount)::int as amount from payments p join orders o on o.id = p.order_id where p.status = 'confirmed' group by 1, 2`);
  const back = await rows<{ kind: OrderKind; n: number; amount: number }>(db, 'select o.kind, count(*)::int as n, sum(f.amount)::int as amount from refunds f join orders o on o.id = f.order_id group by 1');
  const money = (group: string, hotel: boolean) => {
    const [mine, given] = [taken.filter((p) => forHotel(p.kind) === hotel), back.filter((f) => forHotel(f.kind) === hotel)];
    const line = (name: string, list: { n: number; amount: number }[]) => [group, name, list.reduce((n, x) => n + x.n, 0), sum(list)];
    return [line('Received by MoMo', mine.filter((p) => p.method !== 'cash')), line('Received in cash', mine.filter((p) => p.method === 'cash')), line('Given back', given), [group, 'Total kept', '', sum(mine) - sum(given)]];
  };
  const open = orders.filter((o) => o.status === 'unpaid' || o.status === 'checking' || o.status === 'stuck').length;
  return [{ title: 'Summary for church leaders', columns: ['Group', 'Name', 'Number', 'Amount (RWF)'], rows: [
    ['Event', event.name, '', ''], ['Event', `${event.church}, at ${HOTEL}`, '', ''],
    ['Event', `${day(shiftStart(event, 1))} to ${day(shiftStart(event, event.shifts + 1))}`, '', ''], ['Event', `Numbers from the booking app on ${day(Date.now())}`, '', ''],
    ['Guests', 'Booked and paid', guests(paid), ''], ['Guests', 'Checked in', guests(paid.filter((o) => o.stage !== 'new')), ''],
    ['Guests', 'Bookings not paid in time or cancelled', orders.filter((o) => o.status === 'expired' || o.status === 'cancelled').length, ''],
    ...(open ? [['Guests', 'Bookings still to settle', open, '']] : []),
    ['Tents', `Tents used, of ${units.filter((u) => u.kind === 'tent').length}`, new Set(tents.flatMap((o) => o.stays.map((s) => s.unitId))).size, ''],
    ['Tents', 'Paid bookings', tents.length, tents.reduce((n, o) => n + o.total, 0)], ['Tents', 'Bookings checked in', came(tents), ''],
    ...[...new Set(nights.map((s) => s.type))].sort().map((type) => { const some = nights.filter((s) => s.type === type); return ['Rooms', `${type}, nights`, some.reduce((n, s) => n + s.n, 0), sum(some)]; }),
    ['Rooms', 'Paid bookings', rooms.length, rooms.reduce((n, o) => n + o.total, 0)], ['Rooms', 'Bookings checked in', came(rooms), ''],
    ...money('Church money', false), ...money(`${HOTEL} money, paid to the hotel`, true),
    ...(await careRows(db)).map(([name, n]) => ['Pastoral care', name, n, '']),
  ] }];
}

export async function report(db: Db, name: ReportName): Promise<Report[]> {
  if (name === 'summary') return summary(db);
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
      if (o.kind === 'food') for (const l of o.lines) {
        add(`Item\u0000${l.name}${l.choice && `, ${l.choice}`}`, l.qty, l.qty * l.price);
        add(`Location\u0000${SECTIONS.find((s) => s.key === l.section)?.collect ?? ''}`, l.qty, l.qty * l.price);
      }
      else add(`Item\u0000${kindOf(o.kind)}`, o.stays.length, o.total);
      if (o.kind !== 'food') for (const s of o.stays) add(`Location\u0000${s.unit}`, 1, s.price);
      add(`Day\u0000${day}`, 1, o.total);
    }
    return [{ title: 'Sales', columns: ['Group', 'Name', 'Quantity', 'Amount (RWF)'], rows: [['All', 'Total', paid.length, paid.reduce((n, o) => n + o.total, 0)],
      ...[...sums].sort(([a], [b]) => a.localeCompare(b)).map(([key, [qty, amount]]) => [...key.split('\u0000'), qty, amount])] }];
  }

  if (name === 'payments') {
    const list = await rows<{ number: number; guest: string; phone: string; method: string; txid: string | null; kind: OrderKind; total: number; amount: number | null; status: string; reason: string; by: string | null; created_at: Date; image: boolean }>(db, `
      select o.number, g.name as guest, g.phone, p.method, p.txid, o.kind, o.total, p.amount, p.status, p.reason, s.name as by, p.created_at, p.image is not null as image
      from payments p join orders o on o.id = p.order_id join guests g on g.id = o.guest_id left join staff s on s.id = p.checked_by order by p.created_at`);
    const back = await rows<{ number: number; guest: string; kind: OrderKind; method: string; amount: number; by: string | null; created_at: Date }>(db, `
      select o.number, g.name as guest, o.kind, f.method, f.amount, s.name as by, f.created_at
      from refunds f join orders o on o.id = f.order_id join guests g on g.id = o.guest_id left join staff s on s.id = f.staff_id order by f.created_at`);
    const totals = (title: string, hotel: boolean) => {
      const [mine, given] = [list.filter((p) => forHotel(p.kind) === hotel), back.filter((f) => forHotel(f.kind) === hotel)];
      const returned = given.reduce((n, f) => n + f.amount, 0);
      const count = (status: string): [number, number] => { const some = mine.filter((p) => p.status === status); return [some.length, some.reduce((n, p) => n + (p.amount ?? 0), 0)]; };
      return { title, columns: ['Status', 'Payments', 'Amount (RWF)'], rows: [['Approved', ...count('confirmed')], ['Rejected', ...count('rejected')], ['Waiting', ...count('checking')], ['Given back', given.length, returned], ['Approved less given back', '', count('confirmed')[1] - returned]] };
    };
    const side = (kind: OrderKind) => (forHotel(kind) ? HOTEL : 'Church');
    return [
      totals('Church money', false), totals('DOVE Hotel rooms', true),
      { title: 'Payments', columns: ['Order', 'Paid to', 'Sent', 'Guest', 'Phone', 'Method', 'Transaction ID', 'Due', 'Received', 'Status', 'Reason', 'Checked by', 'Screenshot'],
        rows: list.map((p) => [orderRef(p.number), side(p.kind), at(p.created_at), p.guest, p.phone, p.method === 'cash' ? 'Cash' : 'MoMo', p.txid ?? '', p.total, p.amount ?? '', PAYMENT[p.status] ?? p.status, p.reason, p.by ?? (p.status === 'confirmed' ? 'System' : ''), yes(p.image)]) },
      { title: 'Money given back', columns: ['Order', 'Paid to', 'When', 'Guest', 'Method', 'Amount (RWF)', 'By'],
        rows: back.map((f) => [orderRef(f.number), side(f.kind), at(f.created_at), f.guest, f.method === 'cash' ? 'Cash' : 'MoMo', f.amount, f.by ?? '']) },
    ];
  }

  if (name === 'deliveries') {
    const paid = await readOrders(db, `o.kind = 'food' and o.status = 'paid'`);
    const items = new Map<string, [number, number]>();
    for (const l of paid.flatMap((o) => o.lines)) {
      const key = `${SECTIONS.find((s) => s.key === l.section)?.title ?? ''}\u0000${l.name}${l.choice && `, ${l.choice}`}`;
      const [sold, given] = items.get(key) ?? [0, 0];
      items.set(key, [sold + l.qty, given + (l.given ? l.qty : 0)]);
    }
    return [
      { title: 'Food paid and given out', columns: ['Section', 'Item', 'Paid', 'Given out', 'Still to give'], rows: [...items].sort(([a], [b]) => a.localeCompare(b)).map(([key, [sold, given]]) => [...key.split('\u0000'), sold, given, sold - given]) },
      { title: 'Food orders', columns: ['Order', 'Guest', 'Phone', 'Items', 'Paid', 'Given out', 'By'],
        rows: paid.map((o) => [orderRef(o.number), o.guest, o.phone, o.lines.map((l) => lineLabel(l)).join(', '), at(o.paidAt), o.lines.every((l) => l.given) ? 'Yes' : o.lines.some((l) => l.given) ? 'Partly' : 'No', o.usher]) },
    ];
  }

  if (name === 'care') return [{ title: 'Pastoral care', columns: ['', 'Number'], rows: await careRows(db) }];

  if (name === 'desk') {
    const log = await rows<{ kind: string; item: string; detail: string; found_at: string; owner: string; returned: boolean; created_at: Date }>(db, 'select kind, item, detail, found_at, owner, returned, created_at from desk_log order by created_at');
    return [{ title: 'Enquiries and lost and found', columns: ['When', 'Type', 'Item', 'Description', 'Where found', 'Owner', 'Returned'],
      rows: log.map((l) => [at(l.created_at), l.kind === 'lost' ? 'Lost and found' : 'Enquiry', l.item, l.detail, l.found_at, l.owner, l.kind === 'lost' ? yes(l.returned) : '']) }];
  }
  throw new Fail(404, 'missing', 'There is no such report.');
}
