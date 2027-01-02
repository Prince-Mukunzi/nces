import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { cleanPhone } from '../shared/momo.ts';
import { hotelOnly } from '../shared/money.ts';
import { lineLabel } from '../shared/menu.ts';
import { bookingLabel, shiftNow, shiftStart } from '../shared/time.ts';
import type { CareTicket, CrewMember, DeskEntry, EventInfo, Role, StaffCare, StaffGuest, StaffOrder, StaffPayment, StaffRefund, StaffState, TeamMember } from '../shared/types.ts';
import { Fail, hash, hashPin, NO_ONE, newPin, newSecret, pinMatches, readJpeg, secretOf } from './auth.ts';
import { one, rows, tx, type Db } from './db.ts';
import { forgive, limit } from './limit.ts';
import { answer, remember, REVISION, same, seen, type Live, type Revision } from './live.ts';
import { addGuest, phoneOrNone } from './guests.ts';
import { cancelOrder, confirmPayment, deleteOrder, expireHolds, giveBack, moveStay, recordPayment, rejectPayment, undoPayment } from './orders.ts';
import { notSent, readWithdrawals, withdraw } from './provider.ts';
import { CARE_COLUMNS, readCareStats, readEvent, readOrders } from './read.ts';
import { CLEARABLE, clearData, readActivity } from './records.ts';
import { leadersReport } from './leaders.ts';
import { report, REPORTS } from './report.ts';

const id = z.uuid();
const name = z.string().trim().min(1).max(60);
const money = z.int().min(0).max(10_000_000);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const roles = z.array(z.enum(['usher', 'care', 'deacon', 'money', 'hotel', 'admin'])).min(1);
const unitKind = z.enum(['tent', 'igitaka', 'room', 'hall', 'desk']);
const shiftList = z.array(z.int().min(1).max(48)).max(48);

const unitInput = z.object({
  kind: unitKind, name: name.max(12).transform((v) => v.toUpperCase()), label: z.string().trim().max(60), direction: z.string().trim().max(160),
  sleeps: z.int().min(1).max(50), priceHalf: money.nullable(), priceFull: money, open: z.boolean(),
});
const sectionInput = z.enum(['snacks', 'lunch', 'breakfast', 'hot']);
const dishInput = z.object({ name, detail: z.string().trim().max(120), price: money, stock: z.int().min(0).max(100_000).nullable().optional(), open: z.boolean(),
  // Optional, so a phone on the older version can't move a dish.
  section: sectionInput.optional(), choices: z.array(z.string().trim().min(1).max(40)).max(10).optional() });
const eventInput = z.object({
  name, motto: z.string().trim().max(120), church: z.string().trim().max(80), firstDay: z.iso.date(), days: z.int().min(1).max(14), nights: z.int().min(0).max(14), dayStarts: clock, midday: clock, dayEnds: clock,
  payCode: z.string().trim().regex(/^\d{0,12}$/), payName: z.string().trim().max(60), payDial: z.string().trim().regex(/^[*#\d]*(\{code\}|\{amount\}|[*#\d])*$/).max(60),
  // Optional, so a phone on the older version can't wipe them.
  roomPayCode: z.string().trim().regex(/^\d{0,12}$/).optional(), roomPayName: z.string().trim().max(60).optional(),
  helpPhone: z.string().trim().max(25), holdMinutes: z.int().min(5).max(240), shiftHours: z.int().min(1).max(24), shifts: z.int().min(1).max(48),
  sellFood: z.boolean().optional(),
  showFood: z.boolean(), showTent: z.boolean(), showRoom: z.boolean(), showCare: z.boolean(),
}).refine((e) => e.dayStarts < e.midday && e.midday < e.dayEnds, { path: ['midday'] });

const FEW_REQUESTS = 5;
const DAY = 86_400_000;
// A request for one pastor by name stays with them, unless they have left the team.
const MAY_TAKE = '(w.id is null or w.id = $1 or not w.active or w.gone)';

type Staff = { id: string; name: string; roles: Role[]; shifts: number[]; hasPassword: boolean; shared: boolean };
const username = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9.-]{2,29}$/);
const checkStrength = (password: string) => {
  if (password.length < 8 || !/\p{L}/u.test(password)) throw new Fail(400, 'weak', 'Use at least 8 characters, with at least one letter.');
};
const careChange = z.object({
  status: z.enum(['new', 'assigned', 'met', 'closed']), was: z.enum(['new', 'assigned', 'met']).optional(),
  staffId: id.nullable().default(null), going: z.string().trim().max(80).default(''), meetAt: z.iso.datetime().nullable().default(null), meetPlace: z.string().trim().max(80).default(''),
});
type GuestRow = Omit<StaffGuest, 'stays'>;
type Params = { Params: { id: string } };

export const staffRoutes: FastifyPluginAsync<{ pool: pg.Pool; live: Live; publicUrl: string }> = async (app, { pool, live, publicUrl }) => {
  async function staff(request: FastifyRequest, ...need: Role[]): Promise<Staff> {
    const secret = secretOf(request);
    const person = secret && await one<Staff>(pool, 'select id, name, roles, shifts, password_hash is not null as "hasPassword", username is not null as shared from staff where (token_hash = $1 or id = (select staff_id from sessions where token_hash = $1)) and active and not gone', [secret]);
    if (!person) throw new Fail(401, 'no_access', 'You’re signed out on this phone. Sign in again, or ask an admin for a new link.');
    if (need.length && !need.some((role) => person.roles.includes(role))) throw new Fail(403, 'role', 'Your role cannot do that.');
    return person;
  }

  /** Hotel staff may touch rooms and nothing else. Everyone else allowed here is not limited. */
  async function onlyRooms(db: Db, who: Staff, orderId: string) {
    if (!hotelOnly(who.roles)) return;
    if (!await one(db, `select 1 from orders where id = $1 and kind = 'room'`, [orderId])) throw new Fail(403, 'role', 'Your role cannot do that.');
  }
  async function onlyRoomMoney(db: Db, who: Staff, paymentId: string) {
    const payment = hotelOnly(who.roles) && await one<{ order_id: string }>(db, 'select order_id from payments where id = $1', [paymentId]);
    if (payment !== false) await onlyRooms(db, who, payment?.order_id ?? paymentId);
  }
  async function onlyRoomUnits(db: Db, who: Staff, units: { id: string; kind?: string }[]) {
    if (!hotelOnly(who.roles)) return;
    const other = await one(db, `select 1 from units where id = any($1::uuid[]) and kind <> 'room'`, [units.map((u) => u.id)]);
    if (other || units.some((u) => u.kind && u.kind !== 'room')) throw new Fail(403, 'role', 'Your role cannot do that.');
  }

  const onDuty = (person: Staff, event: EventInfo) => {
    const shift = shiftNow(event, Date.now());
    return person.roles.includes('admin') || !person.shifts.length || shift === null || person.shifts.includes(shift);
  };

  const log = (db: Db, who: Staff, action: string, detail: object = {}) =>
    db.query('insert into audit (staff_id, action, detail) values ($1, $2, $3)', [who.id, action, detail]);

  // 403, because a 401 signs the phone out.
  async function checkPassword(who: Staff, password: string) {
    await limit(pool, 'password', who.id, 8, 10);
    const saved = await one<{ password_hash: string | null }>(pool, 'select password_hash from staff where id = $1', [who.id]);
    if (!saved?.password_hash) throw new Fail(409, 'no_password', 'Set a password first. Tap your initials at the top.');
    if (!pinMatches(password, saved.password_hash)) throw new Fail(403, 'password', 'Your current password is not right.');
  }

  async function keepAnAdmin(db: Db) {
    await db.query(`select id from staff where 'admin' = any(roles) for update`);
    const left = await one(db, `select 1 from staff where 'admin' = any(roles) and active and not gone and token_hash is not null`);
    if (!left) throw new Fail(409, 'last_admin', 'This is the only admin. Give someone else admin access first, and have them open their link.');
  }

  app.post('/api/staff/join', async (request) => {
    const body = z.object({ invite: z.string().min(20).max(100), pin: z.string().trim().regex(/^\d{6}$/) }).parse(request.body);
    const invite = hash(body.invite);
    await limit(pool, 'join', request.ip, 60, 10);
    const token = newSecret();
    const joined = await tx(pool, async (db) => {
      const person = await one<{ id: string; pin_hash: string | null; pin_tries: number }>(db,
        'select id, pin_hash, pin_tries from staff where invite_hash = $1 and invite_until > now() and active and not gone for update', [invite]);
      if (!person?.pin_hash || person.pin_tries >= 5) return 'dead';
      if (!pinMatches(body.pin, person.pin_hash)) {
        await db.query('update staff set pin_tries = pin_tries + 1 where id = $1', [person.id]);
        return 'wrong';
      }
      await db.query('update staff set token_hash = $2, invite_hash = null, invite_until = null, pin_hash = null, pin_tries = 0 where id = $1', [person.id, hash(token)]);
      await db.query(`insert into audit (staff_id, action) values ($1, 'joined')`, [person.id]);
      return 'ok';
    });
    if (joined === 'dead') throw new Fail(410, 'used', 'This link was already used or replaced. Each link works once. Ask an admin for a new one.');
    if (joined === 'wrong') throw new Fail(401, 'pin', 'That PIN is not right.');
    return { token };
  });

  /** Every phone gets its own session, so signing in on one never signs out another. */
  async function signInShared(request: FastifyRequest, name: string, password: string) {
    // A whole group signs in within minutes, often from one Wi-Fi, so tries that work are not counted.
    await limit(pool, 'shared-from', request.ip, 60, 10);
    await limit(pool, 'shared', name, 30, 10);
    const login = await one<{ id: string; password_hash: string }>(pool, 'select id, password_hash from staff where username = $1 and password_hash is not null and active and not gone', [name]);
    const right = pinMatches(password, login?.password_hash ?? NO_ONE);
    const token = newSecret();
    // Locks the row, so a password changed meanwhile can't leave this session behind.
    const saved = right && login && await pool.query(`with ok as (select id from staff where id = $2 and password_hash = $3 and active and not gone for update)
      insert into sessions (token_hash, staff_id) select $1, id from ok`, [hash(token), login.id, login.password_hash]);
    if (!login || !saved || !saved.rowCount) throw new Fail(401, 'sign_in', 'That username and password do not match.');
    await Promise.all([forgive(pool, 'shared-from', request.ip), forgive(pool, 'shared', name)]);
    await pool.query(`insert into audit (staff_id, action) values ($1, 'signed_in')`, [login.id]);
    return { token };
  }

  app.post('/api/staff/sign-in', async (request) => {
    const body = z.object({ phone: z.string().max(25), password: z.string().min(1).max(100) }).parse(request.body);
    const shared = username.safeParse(body.phone);
    if (shared.success) return signInShared(request, shared.data, body.password);
    const phone = cleanPhone(body.phone);
    if (!phone) throw new Fail(400, 'phone', 'Check the phone number or username.');
    await limit(pool, 'sign-in-from', request.ip, 60, 10);
    await limit(pool, 'sign-in', phone, 8, 10);
    const people = await rows<{ id: string; password_hash: string }>(pool, 'select id, password_hash from staff where phone = $1 and password_hash is not null and active and not gone order by id limit 5', [phone]);
    const person = people.find((p) => pinMatches(body.password, p.password_hash));
    if (!people.length) pinMatches(body.password, NO_ONE);
    const token = newSecret();
    // Checks the password again as it saves, in case it was cleared or access was turned off meanwhile.
    const saved = person && await pool.query('update staff set token_hash = $2 where id = $1 and password_hash = $3 and active and not gone', [person.id, hash(token), person.password_hash]);
    if (!person || !saved?.rowCount) throw new Fail(401, 'sign_in', 'That phone number and password do not match.');
    await pool.query(`insert into audit (staff_id, action) values ($1, 'signed_in')`, [person.id]);
    return { token };
  });

  app.put('/api/staff/password', async (request) => {
    const me = await staff(request);
    if (me.shared) throw new Fail(403, 'shared', 'Only an admin can change this password.');
    const { password, current } = z.object({ password: z.string().max(100), current: z.string().max(100).default('') }).parse(request.body);
    if (me.hasPassword) await checkPassword(me, current);
    checkStrength(password);
    await pool.query('update staff set password_hash = $2 where id = $1', [me.id, hashPin(password)]);
    await log(pool, me, 'password_set');
    return { ok: true };
  });

  // Everyone in the office sees the same lists, so one read serves them all until something changes.
  const office = remember<Awaited<ReturnType<typeof readOffice>>>();
  const deskLog = remember<(Omit<DeskEntry, 'mine'> & { staffId: string | null })[]>();
  const careStats = remember<Awaited<ReturnType<typeof readCareStats>>>();
  const everyOrder = remember<StaffOrder[]>();
  const everyGuest = remember<GuestRow[]>();
  const volunteerGuests = remember<GuestRow[]>();

  const readGuests = (phones: boolean) =>
    rows<GuestRow>(pool, `select id, name, case when $1 then phone else '' end as phone, code, created_at as "createdAt", coalesce((select s.name from staff s where s.id = added_by), '') as "addedBy"
      from guests where added_by is not null or exists (select 1 from orders o where o.guest_id = guests.id) order by name, id`, [phones]);

  async function readOffice() {
    const [payments, refunds] = await Promise.all([
      rows<Omit<StaffPayment, 'what'>>(pool, `
        select p.id, p.order_id as "orderId", o.number, g.name as guest, g.phone, o.kind, o.total, p.method, p.status, p.amount, p.reason, coalesce(s.name, '') as "checkedBy", p.checked_at as "checkedAt", p.txid, coalesce((select r.phone from pay_requests r where r.id = p.id), '') as "paidFrom", case when p.status = 'checking' then p.message else '' end as message, p.image is not null as "hasImage", p.created_at as "createdAt",
          (select coalesce(sum(x.amount), 0)::int from payments x where x.order_id = o.id and x.status = 'confirmed') as confirmed
        from payments p join orders o on o.id = p.order_id join guests g on g.id = o.guest_id left join staff s on s.id = p.checked_by order by coalesce(p.checked_at, p.created_at) desc, p.id`),
      rows<StaffRefund>(pool, `select f.id, f.order_id as "orderId", f.method, f.amount, coalesce(s.name, '') as by, f.created_at as "createdAt", (select w.status from withdrawals w where w.id = f.id) as sending
        from refunds f left join staff s on s.id = f.staff_id order by f.created_at desc, f.id`),
    ]);
    return { payments, refunds };
  }

  const readDeskLog = () => rows<Omit<DeskEntry, 'mine'> & { staffId: string | null }>(pool, `
    select d.id, d.kind, d.item, d.detail, d.found_at as "foundAt", d.owner, d.returned, d.created_at as "createdAt", d.staff_id as "staffId", coalesce(s.name, '') as by
    from desk_log d left join staff s on s.id = d.staff_id order by d.created_at desc, d.id limit 300`);

  const readRevision = () => one<Revision>(pool, `select ${REVISION} from revision r`);

  app.get('/api/staff/state', async (request, reply) => {
    const me = await staff(request);
    let revision = await readRevision();
    if (revision?.late) {
      await live.release().catch((error: unknown) => request.log.error(error, 'releasing unpaid bookings failed'));
      revision = await readRevision();
    }
    if (!revision) throw new Fail(503, 'not_set_up', 'The event has not been set up yet.');
    const can = (...r: Role[]) => r.some((role) => me.roles.includes(role));
    const { event, units, roomTypes, dishes, messages, pastors } = await live.shared(revision);
    const version = `staff:${revision.everything}:${me.id}:${shiftNow(event, Date.now()) ?? (Date.now() < shiftStart(event, 1) ? 'before' : 'after')}`;
    if (seen(request, version)) return same(reply);
    const duty = onDuty(me, event);
    const all = can('admin', 'money');
    const sends = can('admin', 'deacon');
    const readsNote = can('care') ? 'true' : can('admin') ? 'c.admins' : 'c.deacons';

    const hotel = hotelOnly(me.roles);
    // Church staff, or someone with a second role. Hotel staff alone get no desk log, team list or count of pastor requests.
    const church = can('admin', 'money', 'usher', 'care');
    const rooms = hotel ? `or o.kind = 'room'` : '';
    const scope = can('usher') ? `(o.status = 'paid' and (o.kind <> 'food' or o.usher_id = $1 or $2::boolean) or (o.status in ('unpaid', 'checking') and g.added_by = $1)) ${rooms}` : 'false';
    const [{ payments, refunds }, orders, guests, care, waiting, careTickets, team, crew, desk, stats, invite] = await Promise.all([
      all || hotel ? office(revision.everything, readOffice) : { payments: [], refunds: [] },
      all ? everyOrder(revision.everything, () => readOrders(pool, 'true')) : can('usher') ? readOrders(pool, scope, [me.id, duty]) : hotel ? readOrders(pool, `o.kind = 'room'`) : [],
      all ? everyGuest(revision.everything, () => readGuests(true)) : volunteerGuests(revision.everything, () => readGuests(false)),
      sends || can('care') ? rows<StaffCare>(pool, `
        select ${CARE_COLUMNS}, c.staff_id as "staffId", c.topic, c.party, case when ${readsNote} then c.note else '' end as note, c.note <> '' and not ${readsNote} as "noteHidden", g.name as guest, g.phone, coalesce(u.direction, '') as direction, c.created_at as "createdAt"
        from care c join guests g on g.id = c.guest_id left join staff s on s.id = c.staff_id left join staff w on w.id = c.wants_id left join units u on u.id = c.place_id
        where ${sends ? `$1::uuid is not null and c.status in ('new', 'assigned', 'met')` : `(c.status = 'new' and ${MAY_TAKE}) or (c.staff_id = $1 and c.status in ('assigned', 'met'))`} order by c.status desc, c.created_at`, [me.id]) : [],
      one<{ n: number }>(pool, `select count(*)::int as n from care where status = 'new'`),
      can('admin') ? rows<CareTicket>(pool, `select c.id, c.status, c.wanted, coalesce(w.name, '') as wants, c.staff_id as "staffId", coalesce(nullif(c.going, ''), s.name, '') as helper, c.created_at as "createdAt"
        from care c left join staff s on s.id = c.staff_id left join staff w on w.id = c.wants_id where c.status in ('new', 'assigned') order by c.created_at`) : [],
      can('admin') ? rows<TeamMember>(pool, 'select id, name, phone, roles, shifts, active, username, token_hash is not null or exists (select 1 from sessions x where x.staff_id = staff.id) as joined from staff where not gone order by name, id') : [],
      rows<CrewMember>(pool, 'select name, roles, shifts from staff where active and not gone and token_hash is not null order by name, id'),
      deskLog(revision.everything, readDeskLog),
      can('admin', 'care') ? careStats(revision.everything, () => readCareStats(pool)) : null,
      can('admin') ? one<{ text: string }>(pool, 'select invite_text as text from event') : undefined,
    ]);

    const whatOf = (order: (typeof orders)[number] | undefined, kind: string) => {
      if (!order) return kind;
      return order.kind === 'food' ? order.lines.map((l) => lineLabel(l)).join(', ')
        : bookingLabel(event, order);
    };
    const stays = new Map<string, StaffGuest['stays']>();
    for (const o of orders) {
      if (o.status !== 'paid' || o.kind === 'food') continue;
      stays.set(o.guestId, [...(stays.get(o.guestId) ?? []), { orderId: o.id, label: bookingLabel(event, o), stage: o.stage }]);
    }
    const byId = new Map(orders.map((o) => [o.id, o]));
    const mine = (orderId: string) => all || byId.get(orderId)?.kind === 'room';
    const state: StaffState = {
      me: { ...me, onDuty: duty }, event, units, roomTypes, dishes, receipts: [], care, careTickets, team, messages, pastors: sends ? pastors : [],
      // A guest's code opens their bookings, so it never goes to the hotel.
      orders: can('usher') || !hotel ? orders : orders.map((o) => ({ ...o, code: '' })),
      refunds: refunds.filter((r) => mine(r.orderId)),
      crew: church ? crew : [],
      log: (church ? desk : []).map(({ staffId, ...entry }) => ({ ...entry, mine: staffId === me.id })),
      careStats: stats && !can('care') && stats.asked < FEW_REQUESTS ? { ...stats, topics: [] } : stats,
      inviteText: invite?.text ?? '',
      guests: !can('admin', 'money', 'usher') ? [] : guests.map((g) => ({ ...g, stays: stays.get(g.id) ?? [] })),
      payments: payments.filter((p) => mine(p.orderId)).map((p) => ({ ...p, what: whatOf(byId.get(p.orderId), p.kind) })),
      careWaiting: church || can('deacon') ? waiting?.n ?? 0 : 0,
    };
    return answer(request, reply, version, state);
  });

  app.get<Params>('/api/staff/proof/:id', async (request, reply) => {
    await staff(request, 'money', 'admin');
    const found = await one<{ image: Buffer | null }>(pool, 'select image from payments where id = $1', [id.parse(request.params.id)]);
    if (!found?.image) throw new Fail(404, 'missing', 'There is no picture for this payment.');
    return reply.type('image/jpeg').send(found.image);
  });

  app.put<Params>('/api/staff/guests/:id', async (request) => {
    const me = await staff(request, 'usher', 'money', 'admin');
    const guest = id.parse(request.params.id);
    const body = z.object({ name: name.min(2), phone: z.string().max(25) }).parse(request.body);
    const phone = phoneOrNone(body.phone);
    const office = me.roles.includes('admin') || me.roles.includes('money');
    const before = await one<{ added_by: string | null }>(pool, 'select added_by from guests where id = $1', [guest]);
    if (before && !office && before.added_by !== me.id) throw new Fail(403, 'role', 'Your role cannot do that.');
    await tx(pool, async (db) => {
      if (!before) await addGuest(db, { id: guest, name: body.name, phone, addedBy: me.id });
      await db.query(`update guests set name = $2, phone = case when $3 = '' and not $4::boolean then phone else $3 end where id = $1`, [guest, body.name, phone, office]);
      await log(db, me, before ? 'guest_changed' : 'guest_added', { guest });
    });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/guests/:id', async (request) => {
    const me = await staff(request, 'admin');
    const guest = id.parse(request.params.id);
    const { all } = z.object({ all: z.boolean().default(false) }).parse(request.body ?? {});
    await tx(pool, async (db) => {
      const known = await one<{ name: string }>(db, 'select name from guests where id = $1 for update', [guest]);
      if (all) {
        for (const o of await rows<{ id: string }>(db, 'select id from orders where guest_id = $1 order by id', [guest])) await deleteOrder(db, o.id);
        await db.query('delete from care where guest_id = $1', [guest]);
      }
      const used = await one(db, 'select 1 from orders where guest_id = $1 union all select 1 from care where guest_id = $1 limit 1', [guest]);
      if (used) throw new Fail(409, 'in_use', 'This person has bookings or requests, so they stay on the list.');
      await db.query('delete from guests where id = $1', [guest]);
      await log(db, me, 'guest_removed', { guest, name: known?.name });
    });
    return { ok: true };
  });

  // Phones still on the old version may have a queued arrival; accept it so it does not show as an error.
  app.post<Params>('/api/staff/guests/:id/arrived', async (request) => {
    await staff(request, 'usher', 'money', 'admin');
    return { ok: true };
  });

  app.post<Params>('/api/staff/stays/:id', async (request) => {
    const me = await staff(request, 'usher', 'money', 'hotel', 'admin');
    const { stage } = z.object({ stage: z.enum(['new', 'in', 'out']) }).parse(request.body);
    const orderId = id.parse(request.params.id);
    await tx(pool, async (db) => {
      if (!me.roles.includes('usher')) await onlyRooms(db, me, orderId);
      const order = await one(db, `update orders set stage = $2, updated_at = now() where id = $1 and kind <> 'food' and status = 'paid' returning id`, [orderId, stage]);
      if (!order) throw new Fail(409, 'missing', 'That booking is not paid or no longer active.');
      await log(db, me, 'stay', { order: orderId, stage });
    });
    return { ok: true };
  });

  /** One part of a paid order is handed over at its station. Each part can be collected once. */
  app.post<Params>('/api/staff/orders/:id/give', async (request) => {
    const me = await staff(request, 'usher', 'admin');
    const { section, given } = z.object({ section: sectionInput, given: z.boolean() }).parse(request.body);
    await tx(pool, async (db) => {
      const order = await one<{ usher_id: string | null }>(db, `select usher_id from orders where id = $1 and kind = 'food' and status = 'paid' for update`, [id.parse(request.params.id)]);
      if (!order) throw new Fail(409, 'missing', 'That order is no longer active.');
      const changed = await db.query(`update order_lines l set given_at = case when $3 then now() end from dishes d
        where l.order_id = $1 and d.id = l.dish_id and d.section = $2 and (l.given_at is null) = $3`, [request.params.id, section, given]);
      if (!changed.rowCount) {
        // The same tap sent twice on weak internet is fine. Someone else's is not.
        if (!given || order.usher_id === me.id) return;
        throw new Fail(409, 'given', 'This was already given out.');
      }
      const left = await one<{ all: boolean; some: boolean }>(db, 'select bool_and(given_at is not null) as all, bool_or(given_at is not null) as some from order_lines where order_id = $1', [request.params.id]);
      const stage = left?.all ? 'delivered' : left?.some ? 'accepted' : 'new';
      await db.query(`update orders set stage = $2, usher_id = $3, updated_at = now(), delivered_at = case when $2 = 'delivered' then now() end where id = $1`,
        [request.params.id, stage, stage === 'new' ? null : me.id]);
      await log(db, me, given ? 'food_given' : 'food_undone', { order: request.params.id });
    });
    return { ok: true };
  });

  /** Deacons and admins act for others, so they say who goes. `was` is what their phone showed, so two of them never send two people. */
  async function sendSomeone(me: Staff, request: string, { status, was = 'new', staffId, going, meetAt, meetPlace }: z.infer<typeof careChange>) {
    if (status === 'assigned') {
      if (!staffId === !going) throw new Fail(400, 'who', 'Say who is going.');
      if (staffId && !await one(pool, `select 1 from staff where id = $1 and active and not gone and 'care' = any(roles)`, [staffId])) throw new Fail(409, 'no_pastor', 'That pastor isn’t available anymore. Choose another one.');
    }
    const done = status === 'assigned'
      ? await pool.query(`update care set status = 'assigned', staff_id = $3, going = $4, meet_at = $5, meet_place = $6, answered_at = coalesce(answered_at, now())
          where id = $1 and (status = $2 or (status = 'assigned' and staff_id = $3 and going = $4))`, [request, was, staffId ?? me.id, going, meetAt, meetPlace])
      : status === 'new'
        ? await pool.query(`update care set status = 'new', staff_id = null, going = '', wants_id = null, meet_at = null, meet_place = '', answered_at = null where id = $1 and status in ('new', $2)`, [request, was])
        : await pool.query('update care set status = $3 where id = $1 and status in ($2, $3)', [request, was, status]);
    if (!done.rowCount) throw new Fail(409, 'taken', 'Someone else is already helping.');
    if (status === 'assigned' && staffId) await log(pool, me, 'care_assigned', { care: request, staffId });
    return { ok: true };
  }

  app.post<Params>('/api/staff/care/:id', async (request) => {
    const me = await staff(request, 'care', 'deacon', 'admin');
    const body = careChange.parse(request.body);
    // An admin who is also a pastor may still have the older screen open, which sends no `was`.
    if (!me.roles.includes('care') || (body.was && me.roles.includes('admin'))) return sendSomeone(me, id.parse(request.params.id), body);
    const done = await pool.query(`update care set status = $2, staff_id = case when $2 = 'new' then null else $3::uuid end,
        meet_at = case when $2 = 'new' then null else coalesce($4, meet_at) end, meet_place = case when $2 = 'new' then '' when $5 <> '' then $5 else meet_place end,
        going = '', wants_id = case when $2 = 'new' then null else wants_id end, answered_at = case when $2 = 'new' then null else coalesce(answered_at, now()) end
      where id = $1 and status <> 'cancelled' and (staff_id = $3 or (staff_id is null and (wants_id is null or wants_id = $3 or not exists (select 1 from staff w where w.id = wants_id and w.active and not w.gone))))`, [id.parse(request.params.id), body.status, me.id, body.meetAt, body.meetPlace]);
    if (!done.rowCount) throw new Fail(409, 'taken', 'Someone else is already helping.');
    return { ok: true };
  });

  app.post<Params>('/api/staff/care/:id/assign', async (request) => {
    const me = await staff(request, 'admin');
    const { staffId } = z.object({ staffId: id }).parse(request.body);
    const done = await pool.query(`update care set staff_id = $2, going = '', status = 'assigned', answered_at = coalesce(answered_at, now()) where id = $1 and status in ('new', 'assigned')
      and exists (select 1 from staff where id = $2 and active and not gone and 'care' = any(roles))`, [id.parse(request.params.id), staffId]);
    if (!done.rowCount) throw new Fail(409, 'missing', 'That request is no longer open.');
    await log(pool, me, 'care_assigned', { care: request.params.id, staffId });
    return { ok: true };
  });

  app.put<Params>('/api/staff/log/:id', async (request) => {
    const me = await staff(request, 'usher', 'care', 'money', 'admin');
    const d = z.object({ kind: z.enum(['enquiry', 'lost']), item: name.max(80), detail: z.string().trim().max(300), foundAt: z.string().trim().max(80), owner: z.string().trim().max(80), returned: z.boolean() }).parse(request.body);
    await pool.query(`insert into desk_log (id, kind, item, detail, found_at, owner, returned, staff_id) values ($1, $2, $3, $4, $5, $6, $7, $8)
      on conflict (id) do update set kind = excluded.kind, item = excluded.item, detail = excluded.detail, found_at = excluded.found_at, owner = excluded.owner, returned = excluded.returned`,
      [id.parse(request.params.id), d.kind, d.item, d.detail, d.foundAt, d.owner, d.returned, me.id]);
    await log(pool, me, 'desk_saved', { name: d.item });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/log/:id', async (request) => {
    const me = await staff(request, 'usher', 'care', 'money', 'admin');
    const gone = await one<{ item: string }>(pool, 'delete from desk_log where id = $1 and (staff_id = $2 or $3::boolean) returning item', [id.parse(request.params.id), me.id, me.roles.includes('admin')]);
    if (gone) await log(pool, me, 'desk_removed', { name: gone.item });
    return { ok: true };
  });

  app.get<{ Querystring: { before?: string } }>('/api/staff/activity', async (request) => {
    await staff(request, 'admin');
    const { before } = z.object({ before: z.coerce.number().int().positive().optional() }).parse(request.query);
    return { list: await readActivity(pool, before) };
  });

  app.post('/api/staff/clear', async (request) => {
    const me = await staff(request, 'admin');
    const { what } = z.object({ what: z.array(z.enum(CLEARABLE)).min(1) }).parse(request.body);
    return tx(pool, async (db) => {
      if (shiftStart(await readEvent(db), 1) <= Date.now()) throw new Fail(409, 'started', 'The event has started, so you can’t clear everything. Remove entries one by one.');
      const cleared = await clearData(db, what);
      await log(db, me, 'cleared', { what });
      return cleared;
    });
  });

  app.get('/api/staff/reports/summary', async (request) => {
    const me = await staff(request, 'admin');
    await log(pool, me, 'report', { which: 'summary' });
    return { tables: await leadersReport(pool) };
  });

  app.get<{ Params: { name: string } }>('/api/staff/reports/:name', async (request) => {
    const me = await staff(request, 'money', 'admin');
    const which = z.enum(REPORTS).parse(request.params.name);
    await log(pool, me, 'report', { which });
    return { tables: await report(pool, which) };
  });

  app.put('/api/staff/map', async (request) => {
    const me = await staff(request, 'admin');
    const { image } = z.object({ image: z.string().max(1_100_000).nullable() }).parse(request.body);
    await pool.query('update event set map = $1, map_version = case when $1::bytea is null then 0 else floor(extract(epoch from now()))::int end', [image ? readJpeg(image) : null]);
    await log(pool, me, 'map');
    return { ok: true };
  });

  app.post<Params>('/api/staff/payments/:id/confirm', async (request) => {
    const me = await staff(request, 'money', 'hotel', 'admin');
    const { amount } = z.object({ amount: money.min(1) }).parse(request.body);
    await tx(pool, async (db) => {
      await onlyRoomMoney(db, me, id.parse(request.params.id));
      await confirmPayment(db, id.parse(request.params.id), amount, me.id);
      await log(db, me, 'payment_confirmed', { payment: request.params.id, amount });
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/payments/:id/reject', async (request) => {
    const me = await staff(request, 'money', 'hotel', 'admin');
    const { reason } = z.object({ reason: z.string().trim().min(1).max(160) }).parse(request.body);
    await tx(pool, async (db) => {
      await onlyRoomMoney(db, me, id.parse(request.params.id));
      await rejectPayment(db, id.parse(request.params.id), reason, me.id);
      await log(db, me, 'payment_rejected', { payment: request.params.id, reason });
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/payments/:id/undo', async (request) => {
    const me = await staff(request, 'money', 'hotel', 'admin');
    await tx(pool, async (db) => {
      await onlyRoomMoney(db, me, id.parse(request.params.id));
      await undoPayment(db, id.parse(request.params.id), me.id);
      await log(db, me, 'payment_undone', { payment: request.params.id });
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/orders/:id/payment', async (request) => {
    const me = await staff(request, 'money', 'hotel', 'admin');
    const body = z.object({ id, method: z.enum(['cash', 'momo']), amount: money.min(1) }).parse(request.body);
    await tx(pool, async (db) => {
      await onlyRooms(db, me, id.parse(request.params.id));
      await recordPayment(db, id.parse(request.params.id), body, me.id);
      await log(db, me, 'payment_recorded', { order: request.params.id, method: body.method, amount: body.amount });
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/orders/:id/refund', async (request) => {
    const me = await staff(request, 'admin');
    const orderId = id.parse(request.params.id);
    const body = z.object({ id, method: z.enum(['cash', 'momo', 'paypack']), amount: money.min(1), cancel: z.boolean().default(false), phone: z.string().max(25).default(''), password: z.string().max(100).default('') }).parse(request.body);
    // Cancelling first is what opens the place again, in the same step as the refund.
    const save = async (db: Db) => {
      if (body.cancel) await cancelOrder(db, orderId);
      await giveBack(db, orderId, { id: body.id, method: body.method === 'cash' ? 'cash' : 'momo', amount: body.amount }, me.id);
      await log(db, me, 'money_returned', { order: orderId, amount: body.amount });
    };
    if (body.method !== 'paypack') await tx(pool, save);
    else {
      const phone = cleanPhone(body.phone);
      if (!phone?.startsWith('+2507')) throw new Fail(400, 'phone', 'Use a Rwandan MoMo number.');
      if (body.amount < 100) throw new Fail(400, 'small', 'Paypack sends 100 RWF or more. Give it back in cash.');
      if (await one(pool, `select 1 from orders o where o.id = $1 and o.kind = 'room' and not exists (select 1 from pay_requests r where r.order_id = o.id and r.status = 'paid')`, [orderId])) throw new Fail(409, 'hotel', 'This was paid to the hotel, so the hotel gives it back.');
      await checkPassword(me, body.password);
      await withdraw(pool, me.id, { id: body.id, phone, amount: body.amount }, save);
    }
    return { ok: true };
  });

  app.delete<Params>('/api/staff/refunds/:id', async (request) => {
    const me = await staff(request, 'admin');
    const refund = id.parse(request.params.id);
    const sent = await one<{ status: string; fresh: boolean }>(pool, `select status, created_at > now() - interval '2 minutes' as fresh from withdrawals where id = $1`, [refund]);
    if (sent?.status === 'sent' || sent?.status === 'waiting' && sent.fresh) throw new Fail(409, 'sent', 'Paypack sent this money, so it stays.');
    await tx(pool, async (db) => {
      const gone = await one<{ order_id: string; amount: number }>(db, 'delete from refunds where id = $1 returning order_id, amount', [refund]);
      if (gone) await log(db, me, 'money_return_removed', { order: gone.order_id, amount: gone.amount });
    });
    if (sent) await notSent(pool, refund, 'An admin saw it was not sent.');
    return { ok: true };
  });

  app.get('/api/staff/withdrawals', async (request) => {
    await staff(request, 'admin');
    return readWithdrawals(pool);
  });

  app.post('/api/staff/withdrawals', async (request) => {
    const me = await staff(request, 'admin');
    const body = z.object({ id, phone: z.string().max(25), amount: money.min(100), password: z.string().max(100) }).parse(request.body);
    const phone = cleanPhone(body.phone);
    if (!phone?.startsWith('+2507')) throw new Fail(400, 'phone', 'Use a Rwandan MoMo number.');
    await checkPassword(me, body.password);
    await withdraw(pool, me.id, { id: body.id, phone, amount: body.amount });
    return { ok: true };
  });

  app.post<Params>('/api/staff/orders/:id/cancel', async (request) => {
    const me = await staff(request, 'admin', 'money');
    await tx(pool, async (db) => {
      const orderId = id.parse(request.params.id);
      if (!me.roles.includes('admin') && await one(db, `select 1 from payments where order_id = $1 and status = 'confirmed'`, [orderId])) throw new Fail(403, 'role', 'This is paid, so only an admin can cancel and refund it.');
      await cancelOrder(db, orderId);
      await log(db, me, 'order_cancelled', { order: request.params.id });
    });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/orders/:id', async (request) => {
    const me = await staff(request, 'admin');
    const orderId = id.parse(request.params.id);
    await tx(pool, async (db) => {
      const order = await one<{ number: number; name: string }>(db, 'select o.number, g.name from orders o join guests g on g.id = o.guest_id where o.id = $1', [orderId]);
      if (!order) return;
      await deleteOrder(db, orderId);
      await log(db, me, 'order_removed', order);
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/orders/:id/move', async (request) => {
    const me = await staff(request, 'hotel', 'admin');
    const { unitId, stayId } = z.object({ unitId: id, stayId: z.int().optional() }).parse(request.body);
    await tx(pool, async (db) => {
      await onlyRooms(db, me, id.parse(request.params.id));
      await expireHolds(db);
      await moveStay(db, id.parse(request.params.id), unitId, stayId);
      await log(db, me, 'order_moved', { order: request.params.id, unitId });
    });
    return { ok: true };
  });

  app.put<Params>('/api/staff/units/:id', async (request) => {
    const me = await staff(request, 'hotel', 'admin');
    const u = unitInput.parse(request.body);
    await onlyRoomUnits(pool, me, [{ id: id.parse(request.params.id), kind: u.kind }]);
    await tx(pool, async (db) => {
      const old = await one<{ label: string }>(db, `select label from units where id = $1 and kind = 'room' and not gone for update`, [request.params.id]);
      // A room that changes type is one less of the old type to sell and one more of the new.
      if (old && old.label !== u.label) {
        await db.query('select 1 from room_types order by name for update');
        await db.query('update room_types set rooms = greatest(rooms + case when name = $2 then 1 else -1 end, 0) where name in ($1, $2)', [old.label, u.label]);
      }
      await db.query(`insert into units (id, kind, name, label, sleeps, price_half, price_full, open, direction) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      on conflict (id) do update set name = excluded.name, label = excluded.label, sleeps = excluded.sleeps, price_half = excluded.price_half,
        price_full = excluded.price_full, open = excluded.open, direction = excluded.direction, gone = false`,
      [request.params.id, u.kind, u.name, u.label, u.sleeps, u.priceHalf, u.priceFull, u.open, u.direction]);
      await log(db, me, 'unit_saved', { unit: request.params.id, ...u });
    });
    return { ok: true };
  });

  app.post('/api/staff/units', async (request) => {
    const me = await staff(request, 'hotel', 'admin');
    const body = z.object({ units: z.array(unitInput.extend({ id })).min(1).max(200) }).parse(request.body);
    await onlyRoomUnits(pool, me, body.units);
    await tx(pool, async (db) => {
      for (const u of body.units) {
        await db.query('insert into units (id, kind, name, label, sleeps, price_half, price_full, open, direction) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing',
          [u.id, u.kind, u.name, u.label, u.sleeps, u.priceHalf, u.priceFull, u.open, u.direction]);
      }
      await log(db, me, 'units_added', { count: body.units.length });
    });
    return { ok: true };
  });

  app.put('/api/staff/rooms', async (request) => {
    const me = await staff(request, 'hotel', 'admin');
    const body = z.object({ total: z.int().min(0).max(1000), types: z.array(z.object({ name, price: money, rooms: z.int().min(0).max(1000).nullable() })).max(10) }).parse(request.body);
    await tx(pool, async (db) => {
      await db.query('update event set rooms = $1', [body.total]);
      for (const type of body.types) await db.query('update room_types set price = $2, rooms = $3 where name = $1', [type.name, type.price, type.rooms]);
      await log(db, me, 'rooms_saved', body);
    });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/units/:id', async (request) => {
    const me = await staff(request, 'hotel', 'admin');
    await onlyRoomUnits(pool, me, [{ id: id.parse(request.params.id) }]);
    await tx(pool, async (db) => {
      await expireHolds(db);
      await db.query('select 1 from units where id = $1 for update', [id.parse(request.params.id)]);
      const booked = await one<{ name: string }>(db, `select g.name from stays s join orders o on o.id = s.order_id join guests g on g.id = o.guest_id
        where s.unit_id = $1 and s.live limit 1`, [request.params.id]);
      if (booked) throw new Fail(409, 'booked', `${booked.name} booked this. Move or cancel the booking first.`);
      await db.query('update units set gone = true where id = $1', [request.params.id]);
      await log(db, me, 'unit_removed', { unit: request.params.id });
    });
    return { ok: true };
  });

  app.put<Params>('/api/staff/dishes/:id', async (request) => {
    const me = await staff(request, 'admin');
    const d = dishInput.parse(request.body);
    await pool.query(`insert into dishes (id, name, detail, price, stock, open, sort, section, choices) values ($1, $2, $3, $4, $5::int, $6, (select coalesce(max(sort), 0) + 1 from dishes), coalesce($8, 'snacks'), coalesce($9::text[], '{}'))
      on conflict (id) do update set name = excluded.name, detail = excluded.detail, price = excluded.price, stock = case when $7 then excluded.stock else dishes.stock end, open = excluded.open, gone = false,
        section = coalesce($8, dishes.section), choices = coalesce($9::text[], dishes.choices)`,
      [id.parse(request.params.id), d.name, d.detail, d.price, d.stock ?? null, d.open, d.stock !== undefined, d.section ?? null, d.choices ?? null]);
    await log(pool, me, 'dish_saved', { dish: request.params.id, ...d });
    return { ok: true };
  });

  app.post<Params>('/api/staff/dishes/:id/open', async (request) => {
    const me = await staff(request, 'admin');
    const { open } = z.object({ open: z.boolean() }).parse(request.body);
    await pool.query('update dishes set open = $2, stock = case when $2 and stock = 0 then null else stock end where id = $1', [id.parse(request.params.id), open]);
    await log(pool, me, 'dish_open', { dish: request.params.id, open });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/dishes/:id', async (request) => {
    const me = await staff(request, 'admin');
    await pool.query('update dishes set gone = true where id = $1', [id.parse(request.params.id)]);
    await log(pool, me, 'dish_removed', { dish: request.params.id });
    return { ok: true };
  });

  app.put('/api/staff/event', async (request) => {
    const me = await staff(request, 'admin');
    const e = eventInput.parse(request.body);
    await tx(pool, async (db) => {
      const outside = await one(db, `select 1 from stays s join orders o on o.id = s.order_id
        where s.live and upper(s.slots) > case when o.kind = 'room' then $1::int else $2::int end`, [2 * e.nights, 2 * e.days]);
      if (outside) throw new Fail(409, 'booked', 'Some bookings fall outside those days. Cancel them first.');
      await db.query(`update event set name = $1, first_day = $2, days = $3, nights = $4, day_starts = $5, midday = $6, day_ends = $7, pay_code = $8, pay_name = $9,
        pay_dial = $10, help_phone = $11, hold_minutes = $12, shift_hours = $13, show_food = $14, show_tent = $15, show_room = $16, show_care = $17, shifts = $18, motto = $19, church = $20,
        room_pay_code = coalesce($21, room_pay_code), room_pay_name = coalesce($22, room_pay_name), sell_food = coalesce($23, sell_food)`,
        [e.name, e.firstDay, e.days, e.nights, e.dayStarts, e.midday, e.dayEnds, e.payCode, e.payName, e.payDial, e.helpPhone, e.holdMinutes, e.shiftHours, e.showFood, e.showTent, e.showRoom, e.showCare, e.shifts, e.motto, e.church, e.roomPayCode ?? null, e.roomPayName ?? null, e.sellFood ?? null]);
      await log(db, me, 'event_saved', e);
    });
    return { ok: true };
  });

  app.put<Params>('/api/staff/messages/:id', async (request) => {
    const me = await staff(request, 'admin');
    const m = z.object({ text: z.string().trim().min(1).max(200), placeId: id.nullable(), until: z.iso.datetime().nullable() }).parse(request.body);
    await tx(pool, async (db) => {
      const place = m.placeId ? await one<{ name: string }>(db, 'select name from units where id = $1 and not gone', [m.placeId]) : null;
      if (m.placeId && !place) throw new Fail(409, 'place', 'That location is no longer used. Pick another.');
      const added = await db.query('insert into messages (id, text, place_id, until, staff_id) values ($1, $2, $3, $4, $5) on conflict (id) do nothing',
        [id.parse(request.params.id), m.text, m.placeId, m.until, me.id]);
      if (added.rowCount) await log(db, me, 'message_sent', { text: m.text, place: place?.name });
    });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/messages/:id', async (request) => {
    const me = await staff(request, 'admin');
    const gone = await one<{ text: string }>(pool, 'update messages set gone = true where id = $1 and not gone returning text', [id.parse(request.params.id)]);
    if (gone) await log(pool, me, 'message_removed', { text: gone.text });
    return { ok: true };
  });

  app.put('/api/staff/invite-text', async (request) => {
    const me = await staff(request, 'admin');
    const { text } = z.object({ text: z.string().trim().max(1000).refine((v) => !v || (v.includes('{link}') && (v.includes('{password}') || v.includes('{pin}')))) }).parse(request.body);
    await pool.query('update event set invite_text = $1', [text]);
    await log(pool, me, 'invite_text');
    return { ok: true };
  });

  app.put<Params>('/api/staff/team/:id', async (request) => {
    const me = await staff(request, 'admin');
    const body = z.object({ name, phone: z.string().max(25), roles, shifts: shiftList, active: z.boolean(), password: z.string().max(100).optional(), username: username.nullable().default(null) }).parse(request.body);
    // A login many people share opens pastoral requests and nothing more.
    if (body.username ? body.roles.join() !== 'deacon' : body.roles.includes('deacon')) throw new Fail(400, 'role', 'Your role cannot do that.');
    const phone = body.username ? '' : cleanPhone(body.phone);
    if (phone === null) throw new Fail(400, 'phone', 'Check the phone number.');
    if (body.password !== undefined) checkStrength(body.password);
    await tx(pool, async (db) => {
      if (body.username && await one(db, 'select 1 from staff where username = $1 and id <> $2', [body.username, request.params.id])) throw new Fail(409, 'username', 'That username is already used.');
      await db.query(`insert into staff (id, name, phone, roles, active, shifts, username) values ($1, $2, $3, $4, $5, $6, $7)
        on conflict (id) do update set name = excluded.name, phone = excluded.phone, roles = excluded.roles, active = excluded.active, shifts = excluded.shifts, username = excluded.username, gone = false`,
        [id.parse(request.params.id), body.name, phone, body.roles, body.active, body.shifts, body.username]);
      // A new password signs out the phone they had, and ends any link still unused. An admin changing their own stays in.
      if (body.password !== undefined) {
        await db.query(`update staff set password_hash = $2, invite_hash = null, invite_until = null, pin_hash = null, token_hash = case when id = $3 then token_hash end where id = $1`, [request.params.id, hashPin(body.password), me.id]);
        await db.query('delete from sessions where staff_id = $1', [request.params.id]);
        await log(db, me, 'team_password', { person: request.params.id });
      }
      await keepAnAdmin(db);
      await log(db, me, 'team_saved', { person: request.params.id, roles: body.roles, active: body.active });
    });
    return { ok: true };
  });

  app.delete<Params>('/api/staff/team/:id', async (request) => {
    const me = await staff(request, 'admin');
    await tx(pool, async (db) => {
      await db.query('update staff set gone = true, token_hash = null, invite_hash = null, pin_hash = null, password_hash = null, username = null where id = $1', [id.parse(request.params.id)]);
      await db.query('delete from sessions where staff_id = $1', [request.params.id]);
      await keepAnAdmin(db);
      await log(db, me, 'team_removed', { person: request.params.id });
    });
    return { ok: true };
  });

  app.post<Params>('/api/staff/team/:id/invite', async (request) => {
    const me = await staff(request, 'admin');
    const invite = await makeInvite(pool, id.parse(request.params.id), publicUrl);
    await log(pool, me, 'team_invited', { person: request.params.id });
    return invite;
  });
};

export async function makeInvite(db: Db, staffId: string, publicUrl: string) {
  const invite = newSecret();
  const pin = newPin();
  const saved = await db.query(`update staff set invite_hash = $2, invite_until = now() + interval '7 days', pin_hash = $3, pin_tries = 0, password_hash = null where id = $1 and username is null and not gone`, [staffId, hash(invite), hashPin(pin)]);
  if (!saved.rowCount) throw new Fail(404, 'missing', 'That person was not found.');
  return { link: `${publicUrl}/#/join/${invite}`, pin };
}
