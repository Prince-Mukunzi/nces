import { createHash, randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { tx, type Db } from './db.ts';
import { expireHolds } from './orders.ts';
import { lookForPayments, UNSEEN } from './provider.ts';
import { readDishes, readEvent, readMessages, readPastors, readRoomTypes, readUnits } from './read.ts';

const BUILD = (process.env.VERCEL_DEPLOYMENT_ID ?? randomUUID()).slice(-12);

export type Revision = { everything: string; shared: string; late: boolean };
export const REVISION = `r.everything::text as everything, r.shared::text as shared,
  exists (select 1 from orders where status = 'unpaid' and expires_at < now())
    or exists (select 1 from pay_requests where status = 'waiting' and ${UNSEEN})
    or exists (select 1 from withdrawals where status = 'waiting' and ref <> '' and ${UNSEEN}) as late`;

const readShared = async (db: Db) => {
  const [event, dishes, units, roomTypes, pastors, messages] = await Promise.all([readEvent(db), readDishes(db), readUnits(db), readRoomTypes(db), readPastors(db), readMessages(db)]);
  return { event, dishes, units, roomTypes, pastors, messages };
};
type Shared = Awaited<ReturnType<typeof readShared>>;

/** Remembers one result for as long as its key stays the same. People asking together share one read. */
export function remember<T>() {
  let held: { key: string; value: Promise<T> } | undefined;
  return (key: string, read: () => Promise<T>): Promise<T> => {
    if (held?.key === key) return held.value;
    const value = read();
    const mine = { key, value };
    held = mine;
    value.catch(() => { if (held === mine) held = undefined; });
    return value;
  };
}

export function liveData(pool: pg.Pool) {
  const shared = remember<Shared>();
  let sweeping: Promise<void> | undefined;
  return {
    shared: (revision: Revision) => shared(revision.shared, () => readShared(pool)),
    release: () => (sweeping ??= lookForPayments(pool).then(() => tx(pool, expireHolds)).finally(() => { sweeping = undefined; })),
  };
}
export type Live = ReturnType<typeof liveData>;

const tagsOf = (request: FastifyRequest) =>
  /^(?:W\/)?"([^".]+)\.([^".]+)"$/.exec(request.headers['if-none-match'] ?? '')?.slice(1) ?? [];

/** True when the phone already holds this exact revision, so nothing else needs to be read. */
export const seen = (request: FastifyRequest, version: string) => tagsOf(request)[0] === stamp(version);
const stamp = (version: string) => createHash('sha256').update(`${BUILD}:${version}`).digest('base64url').slice(0, 22);

export const same = (reply: FastifyReply) => reply.status(304).send();

export function answer(request: FastifyRequest, reply: FastifyReply, version: string, data: object) {
  const text = JSON.stringify(data);
  const content = createHash('sha256').update(text).digest('base64url').slice(0, 22);
  reply.header('etag', `W/"${stamp(version)}.${content}"`);
  return tagsOf(request)[1] === content ? same(reply) : reply.type('application/json; charset=utf-8').send(text);
}
