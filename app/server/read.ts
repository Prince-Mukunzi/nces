import type { Db } from './db.ts';
import { one, rows } from './db.ts';
import { Fail } from './auth.ts';
import type { Care, Dish, EventInfo, Line, OrderKind, OrderStatus, Slots, Stage, StaffOrder, Unit } from '../shared/types.ts';

export async function readEvent(db: Db): Promise<EventInfo> {
  const event = await one<EventInfo>(db, `
    select name, motto, church, first_day as "firstDay", days, nights, to_char(day_starts, 'HH24:MI') as "dayStarts", to_char(midday, 'HH24:MI') as midday,
      to_char(day_ends, 'HH24:MI') as "dayEnds", pay_code as "payCode", pay_name as "payName", pay_dial as "payDial", help_phone as "helpPhone",
      hold_minutes as "holdMinutes", shift_hours as "shiftHours", shifts, map_version as "mapVersion", show_food as "showFood", show_tent as "showTent",
      show_room as "showRoom", show_care as "showCare", notice
    from event`);
  if (!event) throw new Fail(503, 'not_set_up', 'The event has not been set up yet.');
  return event;
}

export const readDishes = (db: Db) =>
  rows<Dish>(db, 'select id, name, detail, price, stock, open, sort from dishes where not gone order by sort, name');

export const readUnits = (db: Db) =>
  rows<Unit>(db, `
    select u.id, u.kind, u.name, u.label, u.direction, u.sleeps, u.price_half as "priceHalf", u.price_full as "priceFull", u.open,
      coalesce(json_agg(json_build_array(lower(s.slots), upper(s.slots)) order by lower(s.slots)) filter (where s.live), '[]') as busy
    from units u left join stays s on s.unit_id = u.id
    where not u.gone group by u.id
    order by u.kind, length(u.name), u.name`);

type OrderRow = {
  id: string; number: number; guestId: string; guest: string; phone: string; code: string; kind: OrderKind; total: number; confirmed: number;
  status: OrderStatus; stage: Stage; place: string | null; direction: string | null; hasPhoto: boolean; paidAt: Date | null; expiresAt: Date | null; createdAt: Date; lines: Line[];
  unitId: string | null; unitName: string | null; slots: Slots | null; rejected: string | null; usher: string | null; usherId: string | null;
};

export async function readOrders(db: Db, where: string, args: unknown[] = []): Promise<StaffOrder[]> {
  const found = await rows<OrderRow>(db, `
    select o.id, o.number, o.guest_id as "guestId", g.name as guest, g.phone, g.code, o.kind, o.total, o.status, o.stage, coalesce(u.name, at.name) as place, coalesce(u.direction, at.direction) as direction,
      o.photo is not null as "hasPhoto", o.paid_at as "paidAt",
      o.expires_at as "expiresAt", o.created_at as "createdAt", o.usher_id as "usherId", st.name as usher,
      (select coalesce(sum(p.amount), 0)::int from payments p where p.order_id = o.id and p.status = 'confirmed') as confirmed,
      (select p.reason from payments p where p.order_id = o.id order by p.created_at desc limit 1) as rejected,
      (select coalesce(json_agg(json_build_object('dishId', l.dish_id, 'name', l.name, 'price', l.price, 'qty', l.qty) order by l.name), '[]')
        from order_lines l where l.order_id = o.id) as lines,
      s.unit_id as "unitId", u.name as "unitName",
      case when s.slots is not null then json_build_array(lower(s.slots), upper(s.slots)) end as slots
    from orders o join guests g on g.id = o.guest_id
      left join stays s on s.order_id = o.id left join units u on u.id = s.unit_id left join staff st on st.id = o.usher_id left join units at on at.id = o.place_id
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

export const CARE_COLUMNS = `c.id, c.topic, c.wanted, coalesce(u.name, '') as place, c.note, c.status, coalesce(s.name, '') as helper,
  c.meet_at as "meetAt", c.meet_place as "meetPlace"`;

export const readCare = (db: Db, guestId: string) =>
  rows<Care>(db, `
    select ${CARE_COLUMNS} from care c left join staff s on s.id = c.staff_id left join units u on u.id = c.place_id
    where c.guest_id = $1 and c.status in ('new', 'assigned') order by c.created_at desc`, [guestId]);
