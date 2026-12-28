import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { constants } from 'node:zlib';
import compress from '@fastify/compress';
import Fastify, { type FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { cleanPhone, isWholeMessage, readTxid } from '../shared/momo.ts';
import { bookingLabel, phaseOf, type Lang } from '../shared/time.ts';
import type { GuestState, Me, Message, StaffOrder } from '../shared/types.ts';
import { Fail, helperOf, limiter, newCode, readJpeg, secretOf } from './auth.ts';
import { codeOf, one, tx, type Db } from './db.ts';
import { phoneOrNone } from './guests.ts';
import { limit } from './limit.ts';
import { answer, liveData, REVISION, same, seen, type Revision } from './live.ts';
import { cancelOrder, createOrder, duringEvent, placeOf, submitProof } from './orders.ts';
import { askToPay, checkKeys, keyShapes, lookForPayments } from './provider.ts';
import { readCare, readEvent, readOrders } from './read.ts';
import { staffRoutes } from './staff.ts';
import { PAGE_HEADERS } from './headers.ts';
import { applePass, googleLink, makeTicket, offered, readTicket, type Holder, type WalletKeys } from './wallet.ts';

const WEB = fileURLToPath(new URL('../dist/', import.meta.url));
const id = z.uuid();
const slots = z.tuple([z.int().min(0).max(40), z.int().min(1).max(40)]);

const profileInput = z.object({ name: z.string().trim().min(2).max(60), phone: z.string().max(25) });
const room = z.string().trim().max(12).regex(/^([\p{L}\d][\p{L}\d .-]*)?$/u).default('');
const orderInput = z.discriminatedUnion('kind', [
  z.object({
    id, kind: z.literal('food'), placeId: id.nullable(), room, total: z.int().min(0),
    lines: z.array(z.object({ dishId: id, qty: z.int().min(1).max(50) })).min(1).max(30),
  }),
  z.object({ id, kind: z.enum(['tent', 'igitaka', 'room']), stays: z.array(z.union([z.object({ unitId: id, slots }), z.object({ roomType: z.string().max(60), slots })])).min(1).max(10), total: z.int().min(0) }),
]);
const jpeg = z.string().max(900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);
const proofInput = z.object({ id, orderId: id, message: z.string().max(1500), image: jpeg.nullable().default(null) });
const careInput = z.object({ id, topic: z.enum(['prayer', 'counselling', 'family', 'other', 'private']), wanted: z.iso.datetime().nullable(), placeId: id.nullable(), room, note: z.string().trim().max(400), pastorId: id.nullable().default(null), party: z.enum(['alone', 'couple', 'family']).nullable().default(null) });

const reaches = (message: Message, orders: StaffOrder[]) => !message.place || message.kind === 'hall' || message.kind === 'desk'
  || orders.some((o) => o.status !== 'cancelled' && o.status !== 'expired' && (o.kind === 'food' ? o.place === message.place : o.stays.some((s) => s.unit === message.place)));

type Options = { logger?: boolean; publicUrl: string; wallets?: WalletKeys; behindCdn?: boolean };

export async function buildApp(pool: pg.Pool, options: Options) {
  const wallets = options.wallets ?? {};
  const app = Fastify({ logger: options.logger ? { level: 'info', redact: ['req.headers.authorization'] } : false, bodyLimit: 1_200_000, trustProxy: (_address, hop) => hop < 1 });
  const perGuest = limiter(60, 60_000);
  const live = liveData(pool);

  // Vercel compresses small replies itself but refuses function replies over 4.5 MB, which the full team list can reach uncompressed.
  await app.register(compress, { threshold: options.behindCdn ? 100_000 : 800, brotliOptions: { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } } });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-now', Date.now());
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'private, no-cache').header('vary', 'Authorization').header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
    else for (const [name, value] of Object.entries(PAGE_HEADERS)) reply.header(name, value);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof Fail) {
      const reason = error.cause instanceof Error ? error.cause.message : undefined;
      if (reason) request.log.warn(reason);
      return reply.status(error.status).send({ code: error.code, message: error.message, reason });
    }
    if (error instanceof z.ZodError) return reply.status(400).send({ code: 'invalid', message: 'Something is missing or not filled in correctly.' });
    const code = codeOf(error);
    if (code === '23505') {
      const usedTxid = error instanceof Error && 'constraint' in error && error.constraint === 'payments_txid';
      return reply.status(409).send(usedTxid
        ? { code: 'txid_used', message: 'That transaction ID was already used. Check the number.' }
        : { code: 'exists', message: 'That name is already used.' });
    }
    if (code === '23503') return reply.status(409).send({ code: 'missing', message: 'That is no longer there. Refresh and try again.' });
    const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 500) request.log.error(error);
    return reply.status(status).send({ code: status === 413 ? 'too_big' : 'server', message: 'That did not go through. Try again.' });
  });

  async function helped(db: Db, request: FastifyRequest) {
    const helper = helperOf(request);
    if (!helper) return null;
    const person = await one<{ id: string; roles: string[] }>(db, `select id, roles from staff where token_hash = $1 and active and not gone and roles && '{usher,money,admin}'`, [helper.staff]);
    if (!person) throw new Fail(401, 'no_access', 'You’re signed out on this phone. Sign in again, or ask an admin for a new link.');
    if (!await one(db, 'select 1 from guests where id = $1', [helper.guestId])) throw new Fail(404, 'gone', 'That is no longer there. Refresh and try again.');
    if (request.method !== 'GET') await db.query('insert into audit (staff_id, action, detail) values ($1, $2, $3)', [person.id, 'helped', { guest: helper.guestId, did: `${request.method} ${request.url}` }]);
    return { guestId: helper.guestId, staffId: person.id, seesPhones: person.roles.some((role) => role === 'money' || role === 'admin') };
  }

  async function guestId(db: Db, request: FastifyRequest): Promise<string> {
    return (await helped(db, request))?.guestId ?? ownId(db, request);
  }

  async function ownId(db: Db, request: FastifyRequest): Promise<string> {
    const secret = secretOf(request);
    if (!secret) throw new Fail(401, 'no_guest', 'Tell us your name first.');
    perGuest(secret);
    const guest = await one<{ id: string }>(db, 'select id from guests where token_hash = $1', [secret]);
    if (!guest) throw new Fail(401, 'no_guest', 'Tell us your name first.');
    return guest.id;
  }

  app.get('/api/health', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    await pool.query('select 1');
    return { ok: true };
  });

  type Found = Revision & { me: Me & { id: string } | null };
  const findMe = (secret: string | null, helping: string | null) => one<Found>(pool, `select ${REVISION}, to_json(g) as me from revision r left join lateral (
      select id, name, phone, code from guests where token_hash = $1 or id = $2) g on true`, [secret, helping]);

  app.get('/api/state', async (request, reply) => {
    const secret = secretOf(request);
    const helping = await helped(pool, request);
    const look = () => findMe(secret, helping?.guestId ?? null);
    let found = await look();
    if (found?.late) {
      await live.release().catch((error: unknown) => request.log.error(error, 'releasing unpaid bookings failed'));
      found = await look();
    }
    if (!found) throw new Fail(503, 'not_set_up', 'The event has not been set up yet.');
    const guest = found.me;
    const version = guest ? `guest:${found.everything}:${guest.id}:${helping?.seesPhones ?? 'self'}` : `anyone:${found.shared}`;
    if (seen(request, version)) return same(reply);
    if (guest && helping && !helping.seesPhones) Object.assign(guest, { phone: '' });
    const [shared, orders, care] = await Promise.all([
      live.shared(found),
      guest ? readOrders(pool, 'o.guest_id = $1', [guest.id]) : [],
      guest ? readCare(pool, guest.id) : [],
    ]);
    const state: GuestState = {
      ...shared, messages: shared.messages.filter((m) => reaches(m, orders)), care, wallets: offered(wallets),
      me: guest ? (({ id: _id, ...me }) => me)(guest) : null,
      orders: orders.map(({ guestId: _g, guest: _n, phone: _p, code: _c, usherId: _u, ...order }) => order),
    };
    return answer(request, reply, version, state);
  });

  const holderOf = async (guest: string, lang: Lang): Promise<Holder> => {
    const holder = await one<Omit<Holder, 'booked'>>(pool, 'select name, code from guests where id = $1', [guest]);
    if (!holder) throw new Fail(404, 'gone', 'That is no longer there. Refresh and try again.');
    const [event, orders] = await Promise.all([readEvent(pool), readOrders(pool, `o.guest_id = $1 and o.status = 'paid' and o.kind <> 'food' and o.stage <> 'out'`, [guest])]);
    return { ...holder, booked: orders.map((o) => bookingLabel(event, o, lang)).join('. ') };
  };

  app.post('/api/wallet/:kind', async (request) => {
    const guest = await guestId(pool, request);
    const { kind } = z.object({ kind: z.enum(['apple', 'google']) }).parse(request.params);
    const { lang } = z.object({ lang: z.enum(['en', 'rw']) }).parse(request.body);
    if (kind === 'apple' && wallets.apple) return { url: `/api/wallet/apple/${makeTicket(wallets.apple.key, guest, lang)}/pass.pkpass` };
    if (kind === 'google' && wallets.google) return { url: googleLink(wallets.google, await readEvent(pool), await holderOf(guest, lang), lang, options.publicUrl) };
    throw new Fail(404, 'no_wallet', 'That did not go through. Try again.');
  });

  app.get('/api/wallet/apple/:ticket/pass.pkpass', { logLevel: 'warn' }, async (request, reply) => {
    const { ticket: given } = z.object({ ticket: z.string().max(300) }).parse(request.params);
    const ticket = wallets.apple && readTicket(wallets.apple.key, given);
    if (!ticket || !wallets.apple) throw new Fail(404, 'gone', 'That is no longer there. Refresh and try again.');
    const pass = await applePass(wallets.apple, await readEvent(pool), await holderOf(ticket.guestId, ticket.lang), ticket.lang);
    return reply.type('application/vnd.apple.pkpass').header('content-disposition', 'attachment; filename="pass.pkpass"').send(pass);
  });

  app.put('/api/me', async (request) => {
    const helping = await helped(pool, request);
    if (helping) {
      const { name, phone } = profileInput.parse(request.body);
      const saved = await pool.query(`update guests set name = $2, phone = case when $3 = '' then phone else $3 end
        where id = $1 and ($3 = '' or phone in ('', $3) or $4::boolean or added_by = $5)`, [helping.guestId, name, phoneOrNone(phone), helping.seesPhones, helping.staffId]);
      if (!saved.rowCount) throw new Fail(403, 'role', 'Your role cannot do that.');
      return { ok: true };
    }
    const secret = secretOf(request);
    if (!secret) throw new Fail(401, 'no_guest', 'This phone could not be recognised.');
    perGuest(secret);
    const { id: newId } = z.object({ id }).parse(request.body);
    const { name, phone: typed } = profileInput.parse(request.body);
    const phone = cleanPhone(typed);
    if (!phone) throw new Fail(400, 'phone', 'Check the phone number.');
    const known = await pool.query('update guests set name = $2, phone = $3 where token_hash = $1', [secret, name, phone]);
    if (known.rowCount) return { ok: true };
    // The id belongs to a phone that has since recovered these bookings with its own secret.
    if (await one(pool, 'select 1 from guests where id = $1', [newId])) throw new Fail(409, 'moved', 'Your bookings moved to another phone.');
    await limit(pool, 'new-guest', request.ip, 300, 10);
    for (let attempt = 0; attempt < 5; attempt++) {
      const saved = await pool.query(`insert into guests (id, token_hash, name, phone, code) values ($1, $2, $3, $4, $5)
        on conflict (token_hash) do update set name = excluded.name, phone = excluded.phone`, [newId, secret, name, phone, newCode()])
        .catch((error: unknown) => { if (codeOf(error) === '23505') return null; throw error; });
      if (saved) return { ok: true };
    }
    throw new Fail(409, 'retry', 'That did not go through. Try again.');
  });

  // Phones still on the old version may have a queued registration; accept it so it does not show as an error.
  app.put('/api/registration', async () => ({ ok: true }));

  app.get('/api/map', async (_request, reply) => {
    const found = await one<{ map: Buffer | null }>(pool, 'select map from event');
    if (!found?.map) throw new Fail(404, 'missing', 'There is no map yet.');
    return reply.removeHeader('vary').header('cache-control', 'public, max-age=31536000, s-maxage=31536000, immutable').type('image/jpeg').send(found.map);
  });

  app.post('/api/recover', async (request) => {
    const secret = secretOf(request);
    const body = z.object({ phone: z.string().max(25), code: z.string().trim().toUpperCase().length(5) }).parse(request.body);
    const phone = cleanPhone(body.phone);
    if (!secret || !phone) throw new Fail(400, 'phone', 'Check the phone number.');
    await limit(pool, 'recover-from', request.ip, 60, 10);
    await limit(pool, 'recover', phone, 6, 10);
    await tx(pool, async (db) => {
      const found = await one<{ id: string }>(db, 'select id from guests where phone = $1 and code = $2', [phone, body.code]);
      if (!found) throw new Fail(404, 'no_match', 'That phone number and code do not match.');
      const here = await one<{ id: string; used: boolean }>(db, `select id, exists(select 1 from orders o where o.guest_id = g.id)
        or exists(select 1 from care c where c.guest_id = g.id) as used from guests g where token_hash = $1`, [secret]);
      if (here?.id === found.id) return;
      if (here?.used) throw new Fail(409, 'in_use', 'This phone already has bookings of its own.');
      if (here) await db.query('delete from guests where id = $1', [here.id]);
      await db.query('update guests set token_hash = $2 where id = $1', [found.id, secret]);
    });
    return { ok: true };
  });

  app.post('/api/orders', async (request) => {
    const input = orderInput.parse(request.body);
    await tx(pool, async (db) => createOrder(db, await guestId(db, request), input));
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/orders/:id', async (request) => {
    await tx(pool, async (db) => cancelOrder(db, id.parse(request.params.id), await guestId(db, request)));
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/received', async (request) => {
    const guest = await guestId(pool, request);
    await pool.query(`update orders set stage = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
      where id = $1 and guest_id = $2 and kind = 'food' and status = 'paid' and stage in ('accepted', 'onway')`, [id.parse(request.params.id), guest]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/ask', async (request) => {
    const body = z.object({ id, phone: z.string().max(25) }).parse(request.body);
    const phone = cleanPhone(body.phone);
    if (!phone?.startsWith('+2507')) throw new Fail(400, 'phone', 'Use a Rwandan MoMo number.');
    await askToPay(pool, await guestId(pool, request), { id: body.id, orderId: id.parse(request.params.id), phone });
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/api/orders/:id/ask', async (request) => {
    const [guest, order] = [await guestId(pool, request), id.parse(request.params.id)];
    const mine = () => readOrders(pool, 'o.id = $1 and o.guest_id = $2', [order, guest]);
    if (!(await mine()).length) throw new Fail(404, 'missing', 'That order was not found.');
    await lookForPayments(pool, { orderId: order });
    const [found] = await mine();
    return { status: found?.status, asked: found?.asked };
  });

  // Paypack's message only says where to look: Paypack itself is asked before anything is approved, so a forged one does nothing.
  app.get('/api/paypack', async () => ({ ok: true, keys: await checkKeys(pool), shape: keyShapes() }));
  app.post('/api/paypack', async (request) => {
    const told = z.object({ data: z.object({ ref: z.string().min(1).max(100) }) }).safeParse(request.body);
    if (told.success) await lookForPayments(pool, { ref: told.data.data.ref });
    return { ok: true };
  });

  app.post('/api/proofs', async (request) => {
    const body = proofInput.parse(request.body);
    // An empty message is a guest saying they paid; the desk looks for it on the church phone.
    const claim = !body.message.trim() && !body.image;
    const txid = claim ? null : readTxid(body.message);
    if (!txid && !claim) throw new Fail(400, 'no_txid', 'We could not find a transaction ID in that. Paste the whole MoMo message.');
    if (!claim && !body.image && !isWholeMessage(body.message)) throw new Fail(400, 'no_image', 'Paste the whole MoMo message, or add the screenshot too.');
    const image = body.image ? readJpeg(body.image) : null;
    await tx(pool, async (db) => submitProof(db, await guestId(db, request), { id: body.id, orderId: body.orderId, txid, message: body.message, image }));
    return { ok: true };
  });

  app.post('/api/care', async (request) => {
    const body = careInput.parse(request.body);
    await tx(pool, async (db) => {
      const guest = await guestId(db, request);
      // Without a place it was asked before the event: the pastor calls.
      const event = await readEvent(db);
      if (body.placeId || body.room || phaseOf(event, Date.now()) === 'after') duringEvent(event);
      const open = await one<{ n: number }>(db, `select count(*)::int as n from care where guest_id = $1 and status in ('new', 'assigned') and id <> $2`, [guest, body.id]);
      if ((open?.n ?? 0) >= 3) throw new Fail(409, 'too_many', 'You already have requests waiting. Someone will come to you.');
      if (body.pastorId && !await one(db, `select 1 from staff where id = $1 and active and not gone and 'care' = any(roles)`, [body.pastorId])) {
        throw new Fail(409, 'no_pastor', 'That pastor isn’t available anymore. Choose another one.');
      }
      const place = await placeOf(db, body.placeId, body.room);
      await db.query('insert into care (id, guest_id, topic, wanted, place_id, note, wants_id, party, room) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing',
        [body.id, guest, body.topic, body.wanted, place.id, body.note, body.pastorId, body.party, place.room]);
    });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/care/:id', async (request) => {
    const guest = await guestId(pool, request);
    await pool.query(`update care set status = 'cancelled' where id = $1 and guest_id = $2 and status in ('new', 'assigned')`, [id.parse(request.params.id), guest]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/care/:id/anyone', async (request) => {
    const guest = await guestId(pool, request);
    await pool.query(`update care set wants_id = null where id = $1 and guest_id = $2 and status = 'new'`, [id.parse(request.params.id), guest]);
    return { ok: true };
  });

  await app.register(staffRoutes, { pool, live, publicUrl: options.publicUrl });

  if (existsSync(WEB)) {
    await app.register((await import('@fastify/static')).default, {
      root: WEB,
      setHeaders: (reply, path) => {
        reply.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    if (request.method === 'GET' && !/^\/api\/|\.\w+(\?|$)/.test(request.url) && existsSync(WEB)) return reply.sendFile('index.html');
    return reply.status(404).send({ code: 'missing', message: 'Not found.' });
  });
  return app;
}
