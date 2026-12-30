# How it works

For developers. The setup is in the [README](../README.md).

## Parts

- `web/` is the app people see: Preact, one page, installable, works offline.
- `server/` is a Fastify API over PostgreSQL. `server/main.ts` runs it as a normal server, `server/vercel.ts` as a Vercel Function.
- `shared/` is used by both: types, dates and shifts, MoMo message reading.
- `scripts/vercel-build.ts` bundles the server into one function and writes the routes and headers Vercel uses.

## Staying up to date

Phones ask for changes; nothing is pushed. While the app is on screen the team asks about every 12 seconds, guests with something in progress every 12, and other guests every 25. Hidden apps do not ask. Phones that cannot connect wait longer each time, up to a minute, and try at once when the internet returns. Each wait is slightly random so phones do not ask all together.

WebSockets were left out on purpose. They would hold a connection open per phone, need a shared message service between copies of the server, and drop often on weak mobile data. Asking is cheap instead:

1. The `revision` table holds two counters. Database triggers raise `everything` on any change and `shared` when the event, menu, places or bookings calendar change.
2. Each reply carries a tag made from the counter. A phone sends its tag back, and if the counter has not moved the server answers "nothing new" (304) after one small read, or two for the team.
3. If something moved but this person's page is the same, the content still matches and the reply is still empty.
4. The event, menu and places are kept in memory until `shared` moves. Office staff share one read of the big lists in the same way. The counter lives in the database, so every copy of the server notices a change immediately.

The triggers wait until commit, so the counter row is locked last and briefly. Adding a table that a screen shows? Give it a `bump` trigger in the same migration, or phones will not notice its changes.

Unpaid bookings have no timer. The first request after one runs out releases it.

On a laptop, with 1,200 guests and 3,000 orders, and server and database on the same machine:

| Request | Before | After |
| --- | --- | --- |
| Guest, nothing new | 3 ms | 0.7 ms |
| Admin, nothing new | 212 ms | 0.5 ms |
| Admin, full list | 221–240 ms, 386 KB | 101 ms, 222 KB |

Real requests add the network. The full team list is still the heaviest reply: every change resends it to each open admin or cashier screen, so use Wi-Fi for those.

## Working offline

Changes are queued on the phone (`store.ts`) with an ID made there, and sent in order. Sending twice is safe, because the server recognises the ID. `overlay.ts` shows queued changes before the server has them.

## Payments

With Paypack's keys set (`server/provider.ts`), the guest types a MoMo number, approves the prompt on their phone, and the order turns paid by itself. Each prompt is a row in `pay_requests`. Nothing is approved until Paypack itself says that exact amount was paid. Paypack also calls `/api/paypack` when a payment ends; that message is never trusted, it only makes the server ask Paypack at once. The guest's screen asks every few seconds; if they close the app, the next phone that refreshes asks instead, for up to an hour. The money goes to the Paypack account, so it never shows on the church phone, and the payment keeps Paypack's reference. Rooms paid to the hotel never use it.

Admins can also send that money out (`withdraw` in `server/provider.ts`, table `withdrawals`). The server checks the role and the admin's password each time, sends one at a time, and never repeats one by itself: when Paypack's answer is lost it stays unsure until an admin looks in Paypack.

An admin's refund is one step (`/api/staff/orders/:id/refund`): it cancels the order, which frees the place, and records the money in `refunds`. When Paypack sends it, a withdrawal with the same id is saved in the same transaction; if Paypack refuses or fails, the refund is removed and the money shows as still owed.

The other way, and the only one without keys: guests dial the church's MoMo code and tap **I've paid**. That claim holds their place but approves nothing: the desk finds the money on the church phone and approves it by hand. The `receipts` table is from an earlier version and is no longer used.

## Security

- **Guests have no passwords.** Each phone makes a random secret; the server stores only its SHA-256 hash. An admin gives each staff member a password, stored with scrypt, and they sign in at `/admin` with their phone number: eight tries per number and 60 per address in ten minutes. Signing in replaces the secret, so the earlier phone is signed out. A new link clears the password.
- **Roles are checked on the server** for every request. Hiding a button is never the protection.
- **The shared login** (role `deacon`) has a username, and each phone its own row in `sessions`, so phones don't sign each other out. A new password deletes them all. The server refuses it everything except pastoral requests.
- **Pastoral requests** reach pastors, admins and the shared login. A note reaches admins or that login only if the guest was told so before writing it (`care.admins`, `care.deacons`); otherwise they see that there is a note, and only a pastor reads it. Reports hold only counts.
- **Helping a guest** uses the staff secret plus the guest's ID. Changes are written to `audit`. Volunteers never receive phone numbers there, and cannot replace the number of someone who booked alone, since number plus code opens the bookings.
- **Limits that matter** (recovery codes, joining, new guests) are counted in PostgreSQL, because copies of the server share no memory. Addresses and phone numbers are hashed there.
- **Prices, stock and free places** are decided by the server. A database constraint makes double booking impossible.
- **Input** is checked with Zod, SQL always uses parameters, and pictures must be JPEG.
- **Headers** are in `server/headers.ts`. No scripts from other sites can run.

Known limits: anyone holding an unlocked staff phone has that person's access until an admin turns it off, and staff phones keep a copy of their lists for offline use. A payment screenshot proves nothing by itself; the church phone does.

`npm audit` reports moderate issues in a build-time tool under `@preact/preset-vite`. It never runs on the server or in the browser. `npm audit --omit=dev` is clean.

## Changing things

- An order holds up to 10 stays, each with its own price. They are booked together or not at all.
- Messages end by the clock, which changes no row, so phones hide them by themselves.
- Database changes are new files in `server/migrations/`, never edits to old ones. The previous version of the app must keep working while one runs.
- Every phrase on screen needs Kinyarwanda in `rw.ts` or `rw-team.ts`. A test checks.
- Run `npm run typecheck` and the tests before pushing to `main`, because that deploys.
