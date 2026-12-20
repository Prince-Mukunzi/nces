import { slotsLabel } from '../../shared/time.ts';
import type { GuestState, Order, StaffOrder, StaffPayment, StaffState, Stage } from '../../shared/types.ts';

export type Change = { method: 'POST' | 'PUT' | 'DELETE'; path: string; body: Record<string, unknown> | null };

const edit = <T extends { id: string }>(list: T[], id: string, change: Partial<T> | ((item: T) => Partial<T>)): T[] =>
  list.map((item) => (item.id === id ? { ...item, ...(typeof change === 'function' ? change(item) : change) } : item));
const put = <T extends { id: string }>(list: T[], item: T): T[] =>
  (list.some((other) => other.id === item.id) ? edit(list, item.id, item) : [...list, item]);
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((item) => item.id !== id);

const settled = <T extends Order>(order: T, confirmed: number): Partial<T> => {
  const paid = confirmed >= order.total;
  return { confirmed, status: paid ? 'paid' : 'unpaid', paidAt: paid ? order.paidAt ?? new Date().toISOString() : null } as Partial<T>;
};

type Body = {
  stage: Stage; staffId: string; unitId: string; amount: number; txid: string | null; reason: string; arrived: boolean; at?: string; open: boolean; notice: string;
  status: StaffState['care'][number]['status']; meetAt: string | null; meetPlace: string; units: StaffState['units'];
};
type Guest = StaffState['guests'][number];
function here(guest: Guest, arrived: boolean, at = new Date().toISOString()): Guest {
  if (arrived === guest.arrived) return guest;
  const open = guest.visits.find(([, left]) => !left);
  if (arrived) return { ...guest, arrived, visits: [...guest.visits, [at, null]] };
  const closed = guest.visits.filter((v) => v !== open);
  return { ...guest, arrived, visits: !open || Date.parse(at) - Date.parse(open[0]) < 5 * 60_000 ? closed : [...closed, [open[0], at]] };
}
type Rule = (state: StaffState, id: string, body: Body, method: Change['method']) => Partial<StaffState>;

function payment(state: StaffState, id: string, change: Partial<StaffPayment>, order: (o: StaffOrder, p: StaffPayment) => Partial<StaffOrder>): Partial<StaffState> {
  const target = state.payments.find((p) => p.id === id);
  if (!target) return {};
  const by = { checkedBy: state.me.name, checkedAt: new Date().toISOString() };
  return { payments: edit(state.payments, id, { ...by, ...change }), orders: edit(state.orders, target.orderId, (o) => order(o, target)) };
}
const approve = (state: StaffState, id: string, amount: number) =>
  payment(state, id, { status: 'confirmed', amount }, (o) => (o.status === 'stuck' ? {} : settled(o, o.confirmed + amount)));

const RULES: [RegExp, Rule][] = [
  [/^orders\/([^/]+)\/stage$/, (s, id, { stage }) => ({ orders: edit(s.orders, id, stage === 'new' ? { stage, usher: '', usherId: null } : (o) => ({ stage, usher: o.usher || s.me.name, usherId: o.usherId ?? s.me.id })) })],
  [/^orders\/([^/]+)\/assign$/, (s, id, { staffId }) => ({ orders: edit(s.orders, id, (o) => ({ usherId: staffId, usher: s.team.find((m) => m.id === staffId)?.name ?? '', stage: o.stage === 'new' ? 'accepted' : o.stage })) })],
  [/^orders\/([^/]+)\/cancel$/, (s, id) => ({ orders: edit(s.orders, id, { status: 'cancelled' }) })],
  [/^orders\/([^/]+)\/move$/, (s, id, { unitId }) => {
    const unit = s.units.find((u) => u.id === unitId);
    return unit ? { orders: edit(s.orders, id, { unitId, unitName: unit.name, place: unit.name, direction: unit.direction }) } : {};
  }],
  [/^orders\/([^/]+)\/payment$/, (s, id, { amount, txid }) => ({ orders: edit(s.orders, id, (o) => settled(o, o.confirmed + amount)), receipts: s.receipts.filter((r) => r.txid !== txid) })],
  [/^payments\/([^/]+)\/confirm$/, (s, id, { amount }) => approve(s, id, amount)],
  [/^payments\/([^/]+)\/match$/, (s, id, { txid }) => ({ ...approve(s, id, s.receipts.find((r) => r.txid === txid)?.amount ?? 0), receipts: s.receipts.filter((r) => r.txid !== txid) })],
  [/^payments\/([^/]+)\/reject$/, (s, id, { reason }) => payment(s, id, { status: 'rejected', reason }, (o) => (o.status === 'checking' ? { status: 'unpaid', rejected: reason } : {}))],
  [/^payments\/([^/]+)\/undo$/, (s, id) => payment(s, id, { status: 'checking', amount: null, checkedBy: '', checkedAt: null }, (o, p) => (p.status === 'confirmed' ? { confirmed: o.confirmed - (p.amount ?? 0), status: 'checking' } : {}))],
  [/^stays\/([^/]+)$/, (s, id, { stage }) => ({
    orders: edit(s.orders, id, { stage }),
    guests: s.guests.map((g) => (g.stays.some((stay) => stay.orderId === id) ? { ...(stage === 'in' ? here(g, true) : g), stays: g.stays.map((stay) => (stay.orderId === id ? { ...stay, stage } : stay)) } : g)),
  })],
  [/^guests\/([^/]+)\/arrived$/, (s, id, { arrived, at }) => ({ guests: edit(s.guests, id, (g) => here(g, arrived, at)) })],
  [/^guests\/([^/]+)$/, (s, id, body, method) => ({
    guests: method === 'DELETE' ? without(s.guests, id) : put(s.guests, { ...(s.guests.find((g) => g.id === id) ?? { id, code: '', addedBy: s.me.name, createdAt: new Date().toISOString(), stays: [], visits: body.arrived ? [[body.at ?? new Date().toISOString(), null]] : [] }), ...(body as object), registered: true } as StaffState['guests'][number]),
  })],
  [/^care\/([^/]+)\/assign$/, (s, id, { staffId }) => ({ careTickets: edit(s.careTickets, id, { staffId, status: 'assigned', helper: s.team.find((m) => m.id === staffId)?.name ?? '' }) })],
  [/^care\/([^/]+)$/, (s, id, { status, meetAt, meetPlace }) => ({
    care: status === 'closed' ? without(s.care, id) : edit(s.care, id, (c) => (status === 'new' ? { status, meetAt: null, meetPlace: '' } : { status, meetAt: meetAt ?? c.meetAt, meetPlace: meetPlace || c.meetPlace })),
  })],
  [/^log\/([^/]+)$/, (s, id, body) => ({ log: s.log.some((l) => l.id === id) ? edit(s.log, id, body as object) : [{ id, createdAt: new Date().toISOString(), ...(body as object) } as StaffState['log'][number], ...s.log] })],
  [/^units\/([^/]+)$/, (s, id, body, method) => ({ units: method === 'DELETE' ? without(s.units, id) : put(s.units, { busy: [], ...s.units.find((u) => u.id === id), ...(body as object), id } as unknown as StaffState['units'][number]) })],
  [/^units$/, (s, _id, { units }) => ({ units: units.reduce((list, unit) => put(list, { ...unit, busy: [] }), s.units) })],
  [/^dishes\/([^/]+)\/open$/, (s, id, { open }) => ({ dishes: edit(s.dishes, id, (d) => ({ open, stock: open && d.stock === 0 ? null : d.stock })) })],
  [/^dishes\/([^/]+)$/, (s, id, body, method) => ({ dishes: method === 'DELETE' ? without(s.dishes, id) : put(s.dishes, { stock: null, sort: s.dishes.length, ...s.dishes.find((d) => d.id === id), ...(body as object), id } as StaffState['dishes'][number]) })],
  [/^team\/([^/]+)$/, (s, id, body, method) => ({ team: method === 'DELETE' ? without(s.team, id) : put(s.team, { joined: false, ...s.team.find((m) => m.id === id), ...(body as object), id } as StaffState['team'][number]) })],
  [/^event$/, (s, _id, body) => ({ event: { ...s.event, ...(body as object) } })],
  [/^notice$/, (s, _id, { notice }) => ({ event: { ...s.event, notice } })],
];

export function staffView(state: StaffState, changes: Change[]): StaffState {
  return changes.reduce((now, { method, path, body }) => {
    const rest = path.replace(/^\/staff\//, '');
    for (const [pattern, rule] of RULES) {
      const found = pattern.exec(rest);
      if (found) return { ...now, ...rule(now, found[1] ?? '', (body ?? {}) as unknown as Body, method) };
    }
    return now;
  }, state);
}

export function guestView(state: GuestState, changes: Change[]): GuestState {
  return changes.reduce((now, { method, path }) => {
    const [, what, id = '', action] = path.split('/');
    if (what === 'orders' && method === 'DELETE') return { ...now, orders: edit(now.orders, id, { status: 'cancelled' }) };
    if (what === 'orders' && action === 'received') return { ...now, orders: edit(now.orders, id, { stage: 'delivered' }) };
    if (what === 'care' && method === 'DELETE') return { ...now, care: without(now.care, id) };
    return now;
  }, state);
}

export const stayLabel = (state: Pick<StaffState, 'event'>, order: StaffOrder, lang: 'en' | 'rw') =>
  (order.slots && order.kind !== 'food' ? slotsLabel(state.event, order.kind, order.slots, lang) : '');
