import type { Db } from './db.ts';
import { one, rows } from './db.ts';
import { Fail } from './auth.ts';
import { takesPayments } from './provider.ts';
import type { Care, CareStats, Dish, EventInfo, Line, Message, Order, OrderKind, OrderStatus, Pastor, RoomType, Stage, StaffOrder, Stay, Topic, Unit } from '../shared/types.ts';

export async function readEvent(db: Db): Promise<EventInfo> {
  const event = await one<Omit<EventInfo, 'payInApp'>>(db, `
    select name, motto, church, first_day as "firstDay", days, nights, to_char(day_starts, 'HH24:MI') as "dayStarts", to_char(midday, 'HH24:MI') as midday,
      to_char(day_ends, 'HH24:MI') as "dayEnds", pay_code as "payCode", pay_name as "payName", pay_dial as "payDial", room_pay_code as "roomPayCode", room_pay_name as "roomPayName", help_phone as "helpPhone",
      hold_minutes as "holdMinutes", shift_hours as "shiftHours", shifts, map_version as "mapVersion", rooms, show_food as "showFood", sell_food as "sellFood", show_tent as "showTent",
      show_room as "showRoom", show_care as "showCare"
    from event`);
  if (!event) throw new Fail(503, 'not_set_up', 'The event has not been set up yet.');
  return { ...event, payInApp: takesPayments(), ...(process.env.VITE_TEST_SITE === '1' ? { openEarly: true } : {}) };
}

export const readDishes = (db: Db) =>
  rows<Dish>(db, 'select id, name, detail, price, stock, open, sort, section, choices from dishes where not gone order by sort, name');

export const readUnits = (db: Db) =>
  rows<Unit>(db, `
    select u.id, u.kind, u.name, u.label, u.direction, u.sleeps, u.price_half as "priceHalf", case when u.kind = 'room' then coalesce(r.price, u.price_full) else u.price_full end as "priceFull", u.open,
      coalesce(json_agg(json_build_array(lower(s.slots), upper(s.slots)) order by lower(s.slots)) filter (where s.live), '[]') as busy
    from units u left join stays s on s.unit_id = u.id left join room_types r on r.name = u.label
    where not u.gone group by u.id, r.price
    order by u.kind, length(u.name), u.name`);

export const readRoomTypes = (db: Db) =>
  rows<RoomType>(db, `
    select r.name, r.sleeps, r.price, r.rooms, coalesce(json_agg(json_build_array(lower(s.slots), upper(s.slots))) filter (where s.live), '[]') as busy
    from room_types r left join stays s on s.room_type = r.name group by r.name order by r.sort, r.name`);

type OrderRow = {
  id: string; number: number; guestId: string; guest: string; phone: string; code: string; kind: OrderKind; total: number; confirmed: number; refunded: number;
  status: OrderStatus; stage: Stage; place: string | null; direction: string | null; paidAt: Date | null; expiresAt: Date | null; createdAt: Date; lines: Line[];
  stays: Stay[]; rejected: string | null; asked: Order['asked']; usher: string | null; usherId: string | null;
};

export async function readOrders(db: Db, where: string, args: unknown[] = []): Promise<StaffOrder[]> {
  const found = await rows<OrderRow>(db, `
    select o.id, o.number, o.guest_id as "guestId", g.name as guest, g.phone, g.code, o.kind, o.total, o.status, o.stage, coalesce(b.places, at.name, 'Room ' || nullif(o.room, '')) as place, coalesce(b.direction, at.direction) as direction,
      o.paid_at as "paidAt",
      o.expires_at as "expiresAt", o.created_at as "createdAt", o.usher_id as "usherId", st.name as usher,
      ((select coalesce(sum(p.amount), 0) from payments p where p.order_id = o.id and p.status = 'confirmed')
        - (select coalesce(sum(f.amount), 0) from refunds f where f.order_id = o.id))::int as confirmed,
      (select coalesce(sum(f.amount), 0)::int from refunds f where f.order_id = o.id) as refunded,
      (select p.reason from payments p where p.order_id = o.id order by p.created_at desc limit 1) as rejected,
      (select json_build_object('status', r.status, 'digits', right(r.phone, 3), 'at', r.created_at) from pay_requests r where r.order_id = o.id order by r.created_at desc limit 1) as asked,
      (select coalesce(json_agg(json_build_object('dishId', l.dish_id, 'name', l.name, 'price', l.price, 'qty', l.qty, 'choice', l.choice, 'section', d.section, 'given', l.given_at is not null) order by d.sort, l.name, l.choice), '[]')
        from order_lines l join dishes d on d.id = l.dish_id where l.order_id = o.id) as lines,
      coalesce(b.stays, '[]') as stays
    from orders o join guests g on g.id = o.guest_id
      left join lateral (
        select string_agg(distinct coalesce(u.name, s.room_type), ', ' order by coalesce(u.name, s.room_type)) as places, (array_agg(u.direction order by length(u.name), u.name))[1] as direction,
          json_agg(json_build_object('id', s.id, 'unitId', s.unit_id, 'unit', coalesce(u.name, s.room_type), 'type', s.room_type, 'slots', json_build_array(lower(s.slots), upper(s.slots)), 'price', s.price, 'held', s.live) order by lower(s.slots), length(u.name), u.name, s.id) as stays
        from stays s left join units u on u.id = s.unit_id where s.order_id = o.id) b on true
      left join staff st on st.id = o.usher_id left join units at on at.id = o.place_id
    where ${where} order by o.created_at desc, o.id`, args);
  return found.map((o) => ({
    ...o,
    place: o.place ?? '',
    direction: o.direction ?? '',
    paidAt: o.paidAt?.toISOString() ?? null,
    expiresAt: o.expiresAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    rejected: o.rejected ?? '',
    usher: o.usher ?? '',
  }));
}

export const CARE_COLUMNS = `c.id, c.wanted, coalesce(u.name, 'Room ' || nullif(c.room, ''), '') as place, c.status, coalesce(nullif(c.going, ''), s.name, '') as helper, coalesce(w.name, '') as wants,
  c.meet_at as "meetAt", c.meet_place as "meetPlace"`;

export const readCare = (db: Db, guestId: string) =>
  rows<Care>(db, `
    select ${CARE_COLUMNS} from care c left join staff s on s.id = c.staff_id left join staff w on w.id = c.wants_id left join units u on u.id = c.place_id
    where c.guest_id = $1 and c.status in ('new', 'assigned') order by c.created_at desc`, [guestId]);

export const readPastors = (db: Db) =>
  rows<Pastor>(db, `select id, name, shifts from staff where active and not gone and token_hash is not null and 'care' = any(roles) order by name, id`);

export const readMessages = (db: Db) =>
  rows<Message>(db, `
    select m.id, m.text, coalesce(u.name, '') as place, u.kind, m.until, m.created_at as "createdAt"
    from messages m left join units u on u.id = m.place_id
    where not m.gone and (m.until is null or m.until > now()) order by m.created_at desc, m.id`);

export async function readCareStats(db: Db): Promise<CareStats> {
  const [totals, topics, pastors] = await Promise.all([
    one<Omit<CareStats, 'topics' | 'pastors'>>(db, `
      select count(*)::int as asked, count(*) filter (where status = 'new')::int as waiting, count(*) filter (where status = 'assigned')::int as assigned,
        count(*) filter (where status in ('met', 'closed'))::int as met, count(*) filter (where status = 'cancelled')::int as cancelled,
        round(percentile_cont(0.5) within group (order by extract(epoch from answered_at - created_at) / 60))::int as minutes from care`),
    rows<{ topic: Topic; n: number }>(db, 'select topic, count(*)::int as n from care group by topic order by n desc, topic'),
    rows<CareStats['pastors'][number]>(db, `
      select s.name, count(c.id) filter (where c.status = 'assigned')::int as open, count(c.id) filter (where c.status in ('met', 'closed'))::int as met
      from staff s left join care c on c.staff_id = s.id where 'care' = any(s.roles) and s.active and not s.gone group by s.id order by s.name, s.id`),
  ]);
  return { asked: 0, waiting: 0, assigned: 0, met: 0, cancelled: 0, minutes: null, ...totals, topics, pastors };
}

export async function careCounts(db: Db) {
  const counts = await rows<{ status: string; n: number }>(db, 'select status, count(*)::int as n from care group by status');
  const of = (...s: string[]) => counts.filter((c) => s.includes(c.status)).reduce((n, c) => n + c.n, 0);
  return { asked: of('new', 'assigned', 'met', 'closed', 'cancelled'), met: of('met', 'closed'), waiting: of('new', 'assigned'), cancelled: of('cancelled') };
}
