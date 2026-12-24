import { cleanPhone } from '../shared/momo.ts';
import { Fail, hash, newCode, newSecret } from './auth.ts';
import { one, type Db } from './db.ts';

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
