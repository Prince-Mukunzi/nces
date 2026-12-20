import { headcount, wasIn } from '../shared/crowd.ts';
import { comesTo, shiftStart } from '../shared/time.ts';
import type { Story, Visit } from '../shared/types.ts';
import { one, rows, type Db } from './db.ts';
import { readEvent } from './read.ts';

type Guest = { church: string; ageGroup: string; party: 'individual' | 'family' | 'group'; people: number; children: number; days: number[]; shifts: number[]; registered: boolean; visits: Visit[] };

const FEW_TALKS = 5;

export async function story(db: Db, now: number): Promise<Story> {
  const event = await readEvent(db);
  const all = await rows<Guest>(db, `select church, age_group as "ageGroup", party, people, children, days, shifts, registered_at is not null as registered,
    (select coalesce(json_agg(json_build_array(v.came_at, v.left_at) order by v.came_at), '[]') from visits v where v.guest_id = guests.id) as visits from guests`);
  const started = now >= shiftStart(event, 1);
  const came = started ? all.filter((g) => g.visits.length > 0) : [];
  const basis = came.length ? 'came' : 'registered';
  const guests = came.length ? came : all.filter((g) => g.registered);
  const there = (g: Guest, shift: number) => (basis === 'came' ? wasIn(event, g, shift, now) : comesTo(event, g, shift));

  const kind = (party: Guest['party']) => { const list = guests.filter((g) => g.party === party); return { count: list.length, people: headcount(list) }; };
  const churches = new Map<string, { name: string; people: number }>();
  for (const g of guests) {
    const name = g.church.trim();
    if (!name || name === 'Visitor') continue;
    const key = name.toLowerCase().replace(/\s+/g, ' ');
    const known = churches.get(key);
    churches.set(key, { name: known?.name ?? name, people: (known?.people ?? 0) + g.people });
  }
  const numbers = Array.from({ length: event.shifts }, (_, i) => i + 1);
  const shifts = numbers.map((shift) => headcount(guests.filter((g) => there(g, shift))));

  const [dishes, served, stays, team, talks] = await Promise.all([
    rows<{ name: string; qty: number }>(db, `select l.name, sum(l.qty)::int as qty from order_lines l join orders o on o.id = l.order_id where o.status = 'paid' and o.stage = 'delivered' group by l.name order by qty desc, l.name`),
    one<{ orders: number; minutes: number | null }>(db, `select count(*)::int as orders, round(avg(extract(epoch from delivered_at - paid_at) / 60))::int as minutes from orders where kind = 'food' and status = 'paid' and stage = 'delivered'`),
    one<{ shelters: number; rooms: number; nights: number }>(db, `select count(distinct s.unit_id) filter (where o.kind in ('tent', 'igitaka'))::int as shelters, count(distinct s.unit_id) filter (where o.kind = 'room')::int as rooms,
      coalesce(sum((upper(s.slots) - lower(s.slots)) / 2) filter (where o.kind = 'room'), 0)::int as nights from orders o join stays s on s.order_id = o.id where o.status = 'paid' and s.live`),
    one<{ n: number }>(db, `select count(*)::int as n from staff where active and not gone and token_hash is not null`),
    one<{ n: number }>(db, `select count(*)::int as n from care where status in ('met', 'closed')`),
  ]);

  return {
    basis, people: headcount(guests), parties: guests.length, alone: kind('individual').count, families: kind('family'), groups: kind('group'),
    children: guests.reduce((n, g) => n + (g.party === 'individual' ? Number(g.ageGroup === 'child') : g.children), 0),
    churches: [...churches.values()].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name)),
    visitors: headcount(guests.filter((g) => g.church.trim() === 'Visitor')),
    shifts, wholeTime: event.shifts > 1 ? headcount(guests.filter((g) => numbers.every((shift) => there(g, shift)))) : 0,
    hours: basis === 'came' ? shifts.reduce((n, people) => n + people * event.shiftHours, 0) : 0,
    dishes, deliveries: served?.orders ?? 0, minutes: served?.minutes ?? null,
    shelters: stays?.shelters ?? 0, rooms: stays?.rooms ?? 0, nights: stays?.nights ?? 0,
    team: team?.n ?? 0, talks: (talks?.n ?? 0) >= FEW_TALKS ? talks?.n ?? 0 : 0,
  };
}
