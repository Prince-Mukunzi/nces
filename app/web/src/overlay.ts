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
  stage: Stage; staffId: string; unitId: string; stayId?: number; amount: number; txid: string | null; reason: string; arrived: boolean; at?: string; open: boolean;
  status: StaffState['care'][number]['status']; meetAt: string | null; meetPlace: string; units: StaffState['units'];
  total: number; types: { name: string; price: number; rooms: number | null }[];
  text: string; placeId: string | null; until: string | null;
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
  [/^orders\/([^/]+)\/move$/, (s, id, { unitId, stayId }) => {
    const unit = s.units.find((u) => u.id === unitId);
    return unit ? { orders: edit(s.orders, id, (o) => { const stays = o.stays.map((stay, i) => ((stayId === undefined ? i === 0 : stay.id === stayId) ? { ...stay, unitId, unit: unit.name, held: true } : stay)); return { stays, place: [...new Set(stays.map((stay) => stay.unit))].join(', ') }; }) } : {};
  }],
  [/^orders\/([^/]+)$/, (s, id) => ({ orders: without(s.orders, id), payments: s.payments.filter((p) => p.orderId !== id) })],
  [/^orders\/([^/]+)\/payment$/, (s, id, { amount, txid }) => ({ orders: edit(s.orders, id, (o) => settled(o, o.confirmed + amount)), receipts: s.receipts.filter((r) => r.txid !== txid) })],
  [/^orders\/([^/]+)\/refund$/, (s, orderId, body) => {
    const { id, method: by, amount } = body as unknown as { id: string; method: 'cash' | 'momo'; amount: number };
    if (s.refunds.some((f) => f.id === id)) return {};
    return { orders: edit(s.orders, orderId, (o) => ({ confirmed: o.confirmed - amount })), refunds: [{ id, orderId, method: by, amount, by: s.me.name, createdAt: new Date().toISOString() }, ...s.refunds] };
  }],
  [/^refunds\/([^/]+)$/, (s, id) => {
    const gone = s.refunds.find((f) => f.id === id);
    return gone ? { refunds: without(s.refunds, id), orders: edit(s.orders, gone.orderId, (o) => ({ confirmed: o.confirmed + gone.amount })) } : {};
  }],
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
    ...(method === 'DELETE' ? { orders: s.orders.filter((o) => o.guestId !== id) } : {}),
    guests: method === 'DELETE' ? without(s.guests, id) : put(s.guests, { ...(s.guests.find((g) => g.id === id) ?? { id, code: '', addedBy: s.me.name, createdAt: new Date().toISOString(), stays: [], visits: body.arrived ? [[body.at ?? new Date().toISOString(), null]] : [] }), ...(body as object), registered: true } as StaffState['guests'][number]),
  })],
  [/^care\/([^/]+)\/assign$/, (s, id, { staffId }) => ({ careTickets: edit(s.careTickets, id, { staffId, status: 'assigned', helper: s.team.find((m) => m.id === staffId)?.name ?? '' }) })],
  [/^care\/([^/]+)$/, (s, id, { status, meetAt, meetPlace }) => ({
    care: status === 'closed' ? without(s.care, id) : edit(s.care, id, (c) => (status === 'new' ? { status, meetAt: null, meetPlace: '', wants: '' } : { status, meetAt: meetAt ?? c.meetAt, meetPlace: meetPlace || c.meetPlace })),
  })],
  [/^log\/([^/]+)$/, (s, id, body, method) => ({ log: method === 'DELETE' ? without(s.log, id) : s.log.some((l) => l.id === id) ? edit(s.log, id, body as object) : [{ id, createdAt: new Date().toISOString(), by: s.me.name, mine: true, ...(body as object) } as StaffState['log'][number], ...s.log] })],
  [/^units\/([^/]+)$/, (s, id, body, method) => ({ units: method === 'DELETE' ? without(s.units, id) : put(s.units, { busy: [], ...s.units.find((u) => u.id === id), ...(body as object), id } as unknown as StaffState['units'][number]) })],
  [/^rooms$/, (s, _id, { total, types }) => ({ event: { ...s.event, rooms: total }, roomTypes: s.roomTypes.map((r) => ({ ...r, ...types.find((x) => x.name === r.name) })) })],
  [/^units$/, (s, _id, { units }) => ({ units: units.reduce((list, unit) => put(list, { ...unit, busy: [] }), s.units) })],
  [/^dishes\/([^/]+)\/open$/, (s, id, { open }) => ({ dishes: edit(s.dishes, id, (d) => ({ open, stock: open && d.stock === 0 ? null : d.stock })) })],
  [/^dishes\/([^/]+)$/, (s, id, body, method) => ({ dishes: method === 'DELETE' ? without(s.dishes, id) : put(s.dishes, { stock: null, sort: s.dishes.length, ...s.dishes.find((d) => d.id === id), ...(body as object), id } as StaffState['dishes'][number]) })],
  [/^team\/([^/]+)$/, (s, id, body, method) => ({ team: method === 'DELETE' ? without(s.team, id) : put(s.team, { joined: false, ...s.team.find((m) => m.id === id), ...(body as object), id } as StaffState['team'][number]) })],
  [/^event$/, (s, _id, body) => ({ event: { ...s.event, ...(body as object) } })],
  [/^invite-text$/, (_s, _id, { text }) => ({ inviteText: text })],
  [/^messages\/([^/]+)$/, (s, id, { text, placeId, until }, method) => {
    const place = s.units.find((u) => u.id === placeId);
    return { messages: method === 'DELETE' ? without(s.messages, id) : [{ id, text, until, place: place?.name ?? '', kind: place?.kind ?? null, createdAt: new Date().toISOString() }, ...without(s.messages, id)] };
  }],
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
    if (what === 'care' && action === 'anyone') return { ...now, care: edit(now.care, id, { wants: '' }) };
    if (what === 'care' && method === 'DELETE') return { ...now, care: without(now.care, id) };
    return now;
  }, state);
}
