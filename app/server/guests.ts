import { z } from 'zod';
import { cleanPhone } from '../shared/momo.ts';
import { Fail, hash, newCode, newSecret } from './auth.ts';
import { one, type Db } from './db.ts';

const numbers = (min: number, max: number) => z.array(z.int().min(min).max(max)).max(48).transform((list) => [...new Set(list)].sort((a, b) => a - b));

export const registrationInput = z.object({
  church: z.string().trim().max(80), gender: z.enum(['', 'female', 'male']), ageGroup: z.enum(['', 'child', 'youth', 'adult']),
  party: z.enum(['individual', 'family', 'group']), people: z.int().min(1).max(200), children: z.int().min(0).max(200).default(0), emergency: z.string().trim().max(80),
  shifts: numbers(1, 48), days: numbers(0, 13),
});
type Registration = z.infer<typeof registrationInput>;

/** `seesPhones` is false for volunteers, who get contact details blanked out and so must not save the blanks back. */
export function saveRegistration(db: Db, id: string, r: Registration, seesPhones = true) {
  return db.query(`update guests set church = $2, gender = $3, age_group = $4, party = $5, people = $6, emergency = case when $7 = '' and not $11::boolean then emergency else $7 end, shifts = $8, days = $9, children = least($10::int, $6::int),
    registered_at = coalesce(registered_at, now()) where id = $1`, [id, r.church, r.gender, r.ageGroup, r.party, r.people, r.emergency, r.shifts, r.days, r.party === 'individual' ? 0 : r.children, seesPhones]);
}

const UNDO_MS = 5 * 60_000;

export async function setHere(db: Db, guest: string, here: boolean, at: Date) {
  if (here) {
    await db.query('insert into visits (guest_id, came_at) select id, $2 from guests where id = $1 on conflict (guest_id) where left_at is null do nothing', [guest, at]);
    await db.query('update guests set arrived_at = coalesce(arrived_at, $2) where id = $1', [guest, at]);
    return;
  }
  const undone = await db.query('delete from visits where guest_id = $1 and left_at is null and came_at > $2', [guest, new Date(at.getTime() - UNDO_MS)]);
  if (!undone.rowCount) await db.query('update visits set left_at = greatest(came_at, $2) where guest_id = $1 and left_at is null', [guest, at]);
  await db.query('update guests set arrived_at = (select min(came_at) from visits where guest_id = $1) where id = $1', [guest]);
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
