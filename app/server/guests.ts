import { z } from 'zod';
import { cleanPhone } from '../shared/momo.ts';
import { Fail, hash, newCode, newSecret } from './auth.ts';
import { one, type Db } from './db.ts';

const numbers = (min: number, max: number) => z.array(z.int().min(min).max(max)).max(48).transform((list) => [...new Set(list)].sort((a, b) => a - b));

export const registrationInput = z.object({
  church: z.string().trim().max(80), gender: z.enum(['', 'female', 'male']), ageGroup: z.enum(['', 'child', 'youth', 'adult']),
  party: z.enum(['individual', 'family', 'group']), people: z.int().min(1).max(200), emergency: z.string().trim().max(80),
  shifts: numbers(1, 48), days: numbers(0, 13),
});
type Registration = z.infer<typeof registrationInput>;

export function saveRegistration(db: Db, id: string, r: Registration) {
  return db.query(`update guests set church = $2, gender = $3, age_group = $4, party = $5, people = $6, emergency = $7, shifts = $8, days = $9,
    registered_at = coalesce(registered_at, now()) where id = $1`, [id, r.church, r.gender, r.ageGroup, r.party, r.people, r.emergency, r.shifts, r.days]);
}

export function phoneOrNone(typed: string): string {
  if (!typed.trim()) return '';
  const phone = cleanPhone(typed);
  if (!phone) throw new Fail(400, 'phone', 'Check the phone number.');
  return phone;
}

export async function addGuest(db: Db, guest: { id: string; name: string; phone: string; addedBy: string }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const added = await db.query('insert into guests (id, token_hash, name, phone, code, added_by) values ($1, $2, $3, $4, $5, $6) on conflict do nothing',
      [guest.id, hash(newSecret()), guest.name, guest.phone, newCode(), guest.addedBy]);
    if (added.rowCount || await one(db, 'select 1 from guests where id = $1', [guest.id])) return;
  }
  throw new Fail(503, 'retry', 'That did not go through. Try again.');
}
