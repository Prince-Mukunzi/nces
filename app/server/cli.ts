import { randomUUID } from 'node:crypto';
import { cleanPhone } from '../shared/momo.ts';
import { config } from './config.ts';
import { openPool, tx } from './db.ts';
import { migrate } from './migrate.ts';
import { seed } from './seed.ts';
import { makeInvite } from './staff.ts';

const HELP = `
  migrate                       update the database
  seed                          add the event, locations and menu
  admin "Full name" 0781234567  make an admin and print their link and PIN
  forget                        delete guest names, phones, payments and care requests
`;

const pool = openPool(config.DATABASE_URL);
const [command, ...args] = process.argv.slice(2);
const say = (text: string) => process.stdout.write(`${text}\n`);

try {
  if (command === 'migrate') {
    say(`Applied: ${(await migrate(pool)).join(', ') || 'nothing new'}`);
  } else if (command === 'seed') {
    await migrate(pool);
    say(await tx(pool, seed) ? 'Event added.' : 'The event already exists. Nothing changed.');
  } else if (command === 'admin') {
    const name = args[0]?.trim();
    const phone = cleanPhone(args[1] ?? '');
    if (!name || !phone) throw new Error('Give a name and a phone number.');
    const id = randomUUID();
    await pool.query(`insert into staff (id, name, phone, roles) values ($1, $2, $3, '{admin}')`, [id, name, phone]);
    const { link, pin } = await makeInvite(pool, id, config.PUBLIC_URL);
    say(`Open this on your phone: ${link}\nPIN: ${pin}`);
  } else if (command === 'forget') {
    if (args[0] !== '--yes') throw new Error('This cannot be undone. Back up first, then run: npm run cli -- forget --yes');
    await pool.query('truncate orders, order_lines, stays, payments, receipts, care, desk_log, guests, visits, audit');
    say('Guest data deleted.');
  } else say(HELP);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
