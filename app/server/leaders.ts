import type pg from 'pg';
import { HOTEL, forHotel, toGiveBack } from '../shared/money.ts';
import type { OrderKind, Report } from '../shared/types.ts';
import { rows, type Db } from './db.ts';
import { chargesOf, paypackBalance } from './provider.ts';
import { careCounts, readEvent, readOrders, readUnits } from './read.ts';

type Cell = string | number;
type Paid = { kind: OrderKind; method: 'momo' | 'cash'; amount: number; ref: string | null };
type Out = { kind: OrderKind | null; method: string; amount: number; ref: string | null; status: string };

const sum = (list: { amount: number }[]) => list.reduce((n, x) => n + x.amount, 0);
const UNKNOWN = 'Not known';

/** The event report for people outside the team: totals only, never a name, a phone or an order number. Charges are Paypack's own figures, never worked out here. */
export async function leadersReport(pool: pg.Pool): Promise<Report[]> {
  const db: Db = pool;
  const [event, orders, units, care] = [await readEvent(db), await readOrders(db, 'true'), await readUnits(db), await careCounts(db)];
  // A payment made through Paypack keeps the id of the request that asked for it, and a refund the id of its withdrawal.
  const taken = await rows<Paid>(db, `select o.kind, p.method, p.amount, r.ref from payments p join orders o on o.id = p.order_id left join pay_requests r on r.id = p.id where p.status = 'confirmed'`);
  const back = await rows<Out>(db, `select o.kind, f.method, f.amount, w.ref, coalesce(w.status, 'sent') as status from refunds f join orders o on o.id = f.order_id left join withdrawals w on w.id = f.id`);
  const moved = await rows<Out>(db, `select null as kind, 'momo' as method, amount, ref, status from withdrawals w where status <> 'failed' and not exists (select 1 from refunds where id = w.id)`);
  const claims = await rows<{ n: number }>(db, `select count(*)::int as n from payments where status = 'checking'`);

  const [viaIn, viaBack, viaOut] = [taken.filter((p) => p.ref !== null), back.filter((f) => f.ref !== null), moved.filter((m) => m.status === 'sent')];
  const [fees, balance] = await Promise.all([chargesOf([...viaIn.map((p) => ({ ref: p.ref ?? '', kind: 'CASHIN' as const })), ...[...viaBack, ...viaOut].map((x) => ({ ref: x.ref ?? '', kind: 'CASHOUT' as const }))]), viaIn.length ? paypackBalance() : null]);
  const missing = [...viaIn, ...viaBack, ...viaOut].filter((x) => !fees.has(x.ref ?? '')).length;
  const charge = (list: { ref: string | null }[]): number | null => (list.every((x) => fees.has(x.ref ?? '')) ? Math.round(list.reduce((n, x) => n + (fees.get(x.ref ?? '') ?? 0), 0)) : null);
  const less = (from: number, ...charges: (number | null)[]): Cell => (charges.includes(null) ? UNKNOWN : charges.reduce<number>((n, c) => n - (c ?? 0), from));

  const way = (name: string, mine: Paid[], given: Out[], charges: number | null | '—') =>
    [name, mine.length, sum(mine), charges ?? UNKNOWN, sum(given), less(sum(mine) - sum(given), charges === '—' ? 0 : charges)] satisfies Cell[];
  const church = (x: { kind: OrderKind | null }) => x.kind === null || !forHotel(x.kind);
  const byHand = (method: string, hotel: boolean) => [taken.filter((p) => p.ref === null && p.method === method && forHotel(p.kind) === hotel), back.filter((f) => f.ref === null && f.method === method && forHotel(f.kind as OrderKind) === hotel)] as const;
  const appCharge = charge([...viaIn, ...viaBack, ...viaOut].filter(church));
  const [inChurch, outChurch] = [taken.filter(church), back.filter(church)];
  const kept = less(sum(inChurch) - sum(outChurch), appCharge);
  const left = less(sum(viaIn) - sum(viaBack) - sum(viaOut), charge([...viaIn, ...viaBack, ...viaOut]));

  const paid = orders.filter((o) => o.status === 'paid');
  const came = new Set(paid.filter((o) => o.stage !== 'new').map((o) => o.guestId)).size;
  const guests = new Set(paid.map((o) => o.guestId)).size;
  const stays = (kind: string) => paid.filter((o) => o.kind === kind).flatMap((o) => o.stays);
  const [tents, rooms] = [stays('tent'), stays('room')];
  const used = (list: typeof tents) => new Set(list.map((s) => s.unitId ?? s.id)).size;
  const group = (list: typeof tents, names: string[], nameOf: (s: typeof tents[number]) => string, count: (s: typeof tents[number]) => number): Cell[][] => {
    const all = [...names, ...new Set(list.map(nameOf).filter((n) => !names.includes(n)))].map((name) => [name, list.filter((s) => nameOf(s) === name)] as const).filter(([, some]) => some.length);
    const line = (name: string, some: typeof tents): Cell[] => [name, some.reduce((n, s) => n + count(s), 0), some.reduce((n, s) => n + s.price, 0)];
    return [...all.map(([name, some]) => line(name, some)), line('Total', list)];
  };
  const length = (s: typeof tents[number]) => s.slots[1] - s.slots[0];
  const lengthName = (s: typeof tents[number]) => (length(s) === 1 ? 'Half day' : length(s) === 2 ? 'Full day' : length(s) === 4 ? 'Both days' : `${length(s) / 2} days`);

  const owed = orders.reduce((n, o) => n + (o.status === 'stuck' ? o.confirmed : toGiveBack(o.status, o.total, o.confirmed)), 0);
  const short = paid.reduce((n, o) => n + Math.max(0, o.total - o.confirmed), 0);
  const waiting = [...back, ...moved].filter((x) => x.status === 'waiting').length;
  const odd = sum(viaIn.filter((p) => forHotel(p.kind)));
  const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
  const checks = ([
    viaIn.length && (missing ? ['Charges', `Paypack did not give the charge for ${missing} of its payments. Open this report again in a moment.`] : ['Charges', 'Paypack gave the exact charge for every payment.']),
    viaIn.length && !missing && (balance === null ? ['Paypack balance', 'Paypack did not say what is in the account.'] : typeof left === 'number' && Math.abs(balance - left) < 2 ? ['Paypack balance', `Agrees with this report: ${rwf(balance)}.`]
      : ['Paypack balance', `Paypack has ${rwf(balance)}, this report counts ${rwf(Number(left))}. Payments on the test site, or money taken out on Paypack’s own site, make a difference.`]),
    claims[0]?.n && ['Payments to check', `${claims[0].n} guests said they paid and nobody checked yet. They are not counted.`],
    owed && ['Money without a booking', `${rwf(owed)} was received for bookings that ended, need help or were paid too much. It is counted until it is given back.`],
    short && ['Paid too little', `Paid bookings are short by ${rwf(short)}.`],
    waiting && ['Money on its way', `${waiting} sent by Paypack and not confirmed yet.`],
    odd && ['Room money in Paypack', `${rwf(odd)} for rooms is in the church’s Paypack account.`],
  ] as (false | 0 | null | undefined | [string, string])[]).filter((x): x is [string, string] => !!x);

  const COLUMNS = ['How it was paid', 'Payments', 'Received', 'Charges', 'Given back', 'Kept'];
  const total = (mine: Paid[], given: Out[], charges: number | null | '—') => way('Total', mine, given, charges);
  const code = (text: string) => (text ? `MoMo code ${text}` : 'MoMo');
  const churchRows = [way(code(event.payCode), ...byHand('momo', false), '—'), way('In the app (Paypack)', viaIn.filter(church), viaBack.filter(church), appCharge), way('Cash', ...byHand('cash', false), '—'), total(inChurch, outChurch, appCharge)];
  const [inHotel, outHotel] = [taken.filter((p) => !church(p)), back.filter((f) => !church(f))];
  const hotelRows = [way(code(event.roomPayCode), ...byHand('momo', true), '—'), way('Cash at reception', ...byHand('cash', true), '—'), total(inHotel, outHotel, '—')].map((row) => [...row.slice(0, 3), ...row.slice(4)]);
  const fee = (list: Out[] | Paid[]): Cell => { const n = charge(list); return n === null ? UNKNOWN : -n; };

  return [
    { title: 'At a glance', columns: ['', ''], rows: [['Guests who booked and paid', guests], ['Tents used', `${used(tents)} of ${units.filter((u) => u.kind === 'tent').length}`], ['Rooms used', `${used(rooms)} of ${event.rooms}`], ['Church money kept (RWF)', kept]] },
    { title: 'Church money', columns: COLUMNS, rows: churchRows, note: 'All amounts in RWF. Kept is what was received, less charges and money given back. MTN’s own charges on the MoMo code are not in the app: see the statement of the code.' },
    ...(viaIn.length ? [{ title: 'Paypack account', columns: ['', 'Number', 'Amount'], rows: [
      ['Received from guests', viaIn.length, sum(viaIn)], ['Charges on those payments', '', fee(viaIn)],
      ...(viaBack.length ? [['Given back to guests', viaBack.length, -sum(viaBack)], ['Charges on giving back', '', fee(viaBack)]] : []),
      ...(viaOut.length ? [['Sent to the church', viaOut.length, -sum(viaOut)], ['Charges on sending', '', fee(viaOut)]] : []),
      ['Left in Paypack', '', left]], note: 'Charges are the exact amounts Paypack took for each payment.' }] : []),
    { title: 'People', columns: ['', 'Number'], rows: [['Guests who booked and paid', guests], ['Guests checked in', came], ['Bookings not paid in time or cancelled', orders.filter((o) => o.status === 'expired' || o.status === 'cancelled').length],
      ['Asked for a pastor', care.asked], ['Met a pastor', care.met]] },
    { title: `${HOTEL} room money`, columns: COLUMNS.filter((c) => c !== 'Charges'), rows: hotelRows, note: 'Paid straight to the hotel. It is not church money.' },
    { title: 'Tents', columns: ['Booked for', 'Tents', 'Amount'], rows: group(tents, ['Half day', 'Full day', 'Both days'], lengthName, () => 1) },
    { title: 'Rooms', columns: ['Type', 'Nights', 'Amount'], rows: group(rooms, [], (s) => s.type || s.unit, (s) => length(s) / 2) },
    ...(checks.length ? [{ title: 'Check before you send it', columns: ['', ''], rows: checks, screen: true }] : []),
  ];
}
