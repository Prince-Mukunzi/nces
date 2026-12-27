import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

const ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';

export class Fail extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
export const newSecret = () => randomBytes(24).toString('base64url');
export const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const newCode = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function hashPin(pin: string): string {
  const salt = randomBytes(12).toString('hex');
  return `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
}

// Checked when nobody has that phone number, so a wrong number takes as long as a wrong password.
export const NO_ONE = hashPin(newSecret());

export function pinMatches(pin: string, stored: string): boolean {
  const [salt = '', digest = ''] = stored.split(':');
  const actual = scryptSync(pin, salt, 32);
  const expected = Buffer.from(digest, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Kept in memory, so on several copies of the app it only softens a single noisy phone. Anything worth guarding uses limit.ts.
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; until: number }>();
  return (key: string) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const entry = hits.get(key);
    if (!entry || entry.until < now) {
      hits.set(key, { count: 1, until: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > max) throw new Fail(429, 'slow_down', 'Too many tries. Wait a few minutes and try again.');
  };
}

export const secretOf = (request: FastifyRequest) => {
  const token = /^Bearer ([\w-]{20,100})$/.exec(request.headers.authorization ?? '')?.[1];
  return token ? hash(token) : null;
};

export const helperOf = (request: FastifyRequest) => {
  const [, secret, guestId] = /^Bearer ([\w-]{20,100})\.([0-9a-f-]{36})$/.exec(request.headers.authorization ?? '') ?? [];
  return secret && guestId ? { staff: hash(secret), guestId } : null;
};

export function readJpeg(data: string): Buffer {
  const image = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
  if (image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) throw new Fail(400, 'image', 'That picture could not be read.');
  return image;
}
