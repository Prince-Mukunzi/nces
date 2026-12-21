import { orderRef } from '../shared/time.ts';
import type { Activity } from '../shared/types.ts';
import { rows, type Db } from './db.ts';

export const CLEARABLE = ['orders', 'care', 'log', 'messages', 'guests', 'activity'] as const;
export type Clearable = (typeof CLEARABLE)[number];

export async function clearData(db: Db, what: Clearable[]): Promise<{ removed: number }> {
  const chosen = new Set<Clearable>(what.includes('guests') ? [...what, 'orders', 'care'] : what);
  let removed = 0;
  const empty = async (table: string) => { removed += (await db.query(`delete from ${table}`)).rowCount ?? 0; };
  if (chosen.has('orders')) {
    await db.query(`update dishes d set stock = d.stock + l.qty from (
      select l.dish_id, sum(l.qty)::int as qty from order_lines l join orders o on o.id = l.order_id where o.status in ('unpaid', 'checking', 'paid') group by l.dish_id) l where l.dish_id = d.id`);
    await db.query('delete from receipts');
    await empty('orders');
    await db.query(`select setval(pg_get_serial_sequence('orders', 'number'), 1, false)`);
  }
  if (chosen.has('care')) await empty('care');
  if (chosen.has('guests')) await empty('guests');
  if (chosen.has('log')) await empty('desk_log');
  if (chosen.has('messages')) await empty('messages');
  if (chosen.has('activity')) await empty('audit');
  return { removed };
}

type Row = {
  id: string; at: Date; action: string; detail: Record<string, unknown>; who: string | null; guest: string | null; number: number | null; buyer: string | null;
  person: string | null; unit: string | null; dish: string | null;
};
const PAGE = 100;
const UUID = `'^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'`;
const key = (name: string) => `case when a.detail->>'${name}' ~ ${UUID} then (a.detail->>'${name}')::uuid end`;

function actionOf({ action, detail }: Row): string {
  if (action === 'arrived') return detail['arrived'] ? 'arrived' : 'left';
  if (action === 'stay' || action === 'stage') return `${action}_${String(detail['stage'])}`;
  if (action === 'dish_open') return detail['open'] ? 'dish_on' : 'dish_off';
  if (action === 'helped') return /\/orders$/.test(String(detail['did'])) ? 'helped_order' : 'helped';
  return action;
}

function aboutOf(row: Row): string {
  const { detail } = row;
  const text = (name: string) => { const value = detail[name]; return typeof value === 'string' || typeof value === 'number' ? String(value) : ''; };
  const amount = typeof detail['amount'] === 'number' ? `${detail['amount'].toLocaleString('en-US')} RWF` : '';
  const number = row.number ?? (typeof detail['number'] === 'number' ? detail['number'] : null);
  return [number === null ? '' : orderRef(number), row.buyer, row.guest, row.person, row.unit, row.dish, text('name'), text('place'), text('text'), text('notice'), text('which'), amount, text('txid'), text('reason'), text('count')]
    .filter((part, n, all) => part && all.indexOf(part) === n).join(', ');
}

/** What the team did, newest first. Pastors taking a request is never written down, so it cannot show here. */
export async function readActivity(db: Db, before?: number): Promise<Activity[]> {
  const found = await rows<Row>(db, `
    select a.id, a.at, a.action, a.detail, s.name as who, g.name as guest, o.number, b.name as buyer, t.name as person, u.name as unit, d.name as dish
    from audit a left join staff s on s.id = a.staff_id
      left join guests g on g.id = ${key('guest')}
      left join payments p on p.id = ${key('payment')}
      left join orders o on o.id = coalesce(${key('order')}, p.order_id)
      left join guests b on b.id = o.guest_id
      left join staff t on t.id = coalesce(${key('staffId')}, ${key('person')})
      left join units u on u.id = coalesce(${key('unitId')}, ${key('unit')})
      left join dishes d on d.id = ${key('dish')}
    where $1::bigint is null or a.id < $1 order by a.id desc limit ${PAGE}`, [before ?? null]);
  return found.map((row) => ({ id: Number(row.id), at: row.at.toISOString(), who: row.who ?? '', action: actionOf(row), about: aboutOf(row) }));
}
