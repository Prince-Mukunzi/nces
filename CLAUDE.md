# ADEPR Ntora 48 Hours of Prayer app

Installable web app (PWA) for the church's "48 Hours End of the Year Thanksgiving Prayers", DOVE Hotel, Kigali: 30 Dec 2026 05:00 to 1 Jan 2027 05:00. Go-live Sun 27 Dec 2026. Guests book tents and rooms, read the food menu, pay with MoMo and ask for a pastor. The team (volunteers, desk and cashier, pastors, admins) runs it from `#/team`. Everything is managed by the church: no hotel API, no MTN merchant API. Paypack sends MoMo prompts when its keys are set.

Code is in `app/`. `mockups/` and `brand/` are early references, not the product.

## Stack and commands (run in `app/`)

Node 24 (native TS, no build step for the server), Fastify 5, PostgreSQL, zod, Preact + Vite, generated service worker. npm only.

- `npm run typecheck`, `npm run build`
- `TEST_DATABASE_URL=postgres://.../church_test npm test` (tests wipe that database; never point at real data). Tests fake the clock: `test/helpers.ts` `DURING`.
- `npm run cli -- seed | admin "Name" 078... | link "Name" | forget --yes`

Layout: `server/` API, `server/migrations/NNN_*.sql`, `shared/` types, time, shifts, `web/src/` UI, `docs/` role guides, `test/`. Read `docs/how-it-works.md` before changing sync, offline or security.

## Release (live data, be careful)

- GitHub `Prince-Mukunzi/nces`, two Vercel projects with root `app`, each with its own Neon database. Test: branch `test`, project `nces`, https://nces-zeta.vercel.app, `VITE_TEST_SITE=1`. Real: branch `main`, project `adepr-ntora`, https://adepr-ntora.vercel.app. Push to `test` first, then `main`. Never share a database between them.
- **Pushing `main` deploys and migrates the real database.** Never push without the owner typing approval. Never clear, reset or edit live data yourself.
- Vercel runs several server copies: no timers, no in-memory state or rate limits (use PostgreSQL).
- Migrations: new files only, never edit old ones. The previous app version must keep working while one runs. Put row `update`s last in a file (Postgres refuses ALTER/CREATE INDEX with pending trigger events). A table a screen shows needs a `bump` trigger.
- Back up any local database before migrating it.

## Product rules

- Guests: no sign-up, no password. A phone secret plus a pass (QR + 5-letter code). Recovery is phone number + code.
- Team: an admin types or keeps a suggested password when adding someone and sends it on WhatsApp. They sign in at `/admin` with phone number + password, one phone at a time; a new password signs the old phone out. The one-use link + PIN remains only for the first admin (`npm run cli -- admin|link`) and links already sent; never bring it back to the Team page. `/admin` never opens without signing in. Roles: `usher` (volunteer), `money` (desk and cashier), `care` (pastor), `hotel` (DOVE Hotel staff), `deacon`, `admin`. `deacon` is only for the shared login: a username in place of a phone, many phones at once (`sessions`), pastoral requests and nothing else. A person with only `hotel` sees and changes rooms alone (`hotelOnly` in `shared/money.ts`): no church money, other guests, guest codes or pastor requests, and no refunds. It changes room types, prices and counts (asked for on 30 Dec 2026). Everyone works shifts. Roles are checked on the server, never by hiding buttons.
- The app is for booking, not attendance. It knows a person only once they book, order or ask for a pastor, and asks only name and phone. No registration, no headcount; only booked tents and rooms are checked in.
- Team words: **Guests** is who (find, check in, take money, book for someone), **Payments** is the money queue, **Give out food** shows only while food is sold in the app. Never bring back separate "Bookings" and "Orders" pages. Booking for someone is one pop-up (`book.tsx`, opened with `book({...})`), never a page or the guest's screens. Simple forms are pop-ups.
- Admin sidebar on a computer lists every page; only a phone folds them under **Manage**. Home has totals and one row each for tents and rooms: free opens booking, booked shows who.
- Food is not sold in the app since 29 Dec 2026: guests read the menu and pay the hotel. The admin switch `sellFood` (Settings) turns selling back on. Then food is paid first and collected: no delivery. The menu has fixed sections with their place and hours in `shared/menu.ts` (page and server both follow them). Volunteers tick each section of an order as given out, once.
- When sold, food opens only from event start to end. A pastor can be asked for any time before the end; before the start the request has no place and the pastor calls. Tents and rooms can be booked any time. The guest says who is coming (just me, a couple, a family); like topics, only pastors, admins and the deacons login see it.
- Umbrellas are no longer offered: never show them to guests. `igitaka` survives only as an internal kind, so an old booking still has a name.
- Guests pick a type (`room_types`: single, twin, double, triple), then their own room number (`units` of kind `room`, `label` = type). Price always comes from the type; a type at price 0 is not for sale. Capped by count per type and `event.rooms` in total, counting numbered and unnumbered bookings. A stay booked before the numbers existed, or from an old cached app, has no `unit_id` until the hotel gives it a room. The 59 rooms are the hotel's own list (`016_hotel_rooms.sql`); never invent counts, numbers or prices. Changing a room's type moves one from the old type's count to the new one's.
- Tents: half day, full day or both days (full day price for each), up to 10 places per order, held a few minutes while unpaid. Hide taken places unless part of the day is free; then grey them out until that part is chosen. Double booking is blocked by a database constraint.
- Pay in the app: with `CLIENT_ID` and `CLIENT_SECRET` set, Paypack (`server/provider.ts`) sends a MoMo prompt and only its own answer marks an order paid. Never for rooms. It is real money on the test site too. The dial way below stays under **Other options**.
- **Report for church leaders** (`server/leaders.ts`, admins only) leaves the team: totals only, no names, phones or order numbers. Charges are the fee Paypack gives for each transaction; one it does not give is shown as not known, never estimated.
- Room money belongs to DOVE Hotel (`forHotel` in `shared/money.ts`): paid by hand to the hotel's code or reception, never through Paypack or the church's code, and never added to church totals.
- Withdrawing from Paypack is for admins only, with their password each time. Never send one twice or queue it: only a clear refusal means nothing was sent.
- Refunds are for admins only, in one step: it cancels the order, frees the place, and sends the money from Paypack or records it.
- Pay without it: one button dials `event.pay_dial` (`*182*8*1*{code}*{amount}#`) with the amount filled in. Some iPhones ignore such links, so iPhone shows a copy button after the tap. The amount appears once, on that button. The guest then taps **I've paid**, which approves nothing: the desk approves by hand against the church phone. No SMS pasting and no screenshots, for guests or the desk. Keep the words on these screens few. The amount-in-dial format is not officially confirmed by MTN: test a real payment.
- Pastoral requests reach pastors, admins and the shared deacons login, and guests are told so before they ask. A note written before the guest was told (`care.deacons` or `care.admins` false) stays with the pastors: the others see that there is one. Volunteers, desk and hotel see nothing of it. Reports hold counts.
- Clearing test data is its own admin page and closes once the event starts.
- Never ask anyone for a MoMo PIN, anywhere in copy.

## UI rules

- Uncluttered, familiar patterns, quick actions, rewarding small animations. Progressive disclosure: one obvious action, the rest folded (`details`, sheets).
- Neobrutalist: thick dark borders, offset shadows (`--off`, `--off-small`). Light blue surfaces, yellow = primary and selected. No orange. Light only: there is no dark mode. Icons are Hugeicons.
- Must work on weak internet and low-end phones: offline queue (`store.ts`) with optimistic overlay (`overlay.ts`), skeletons, empty states, small bundles, team code lazy-loaded.
- Plain, short, human words. Every on-screen phrase needs Kinyarwanda: guest-visible and server messages in `web/src/rw.ts`, team-only in `web/src/rw-team.ts` (team-only files are listed in `test/i18n.test.ts`). The test finds phrases through `t('...')`; keep them literal.
- The in-app guide is `web/src/help.tsx` (English and Kinyarwanda side by side). When a feature or button name changes, update it and `docs/`.
- Open the page and look at it (phone and desktop, both languages) before saying UI works.

## Code rules

- TS `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. No `any`; no `as` outside parse boundaries. zod at every boundary.
- Minimal code, few files, no speculative features or fallbacks. Edit existing files first.
- Comments only for a non-obvious why. No emojis anywhere.
- No `console.log` in committed code. Secrets never in source or the client bundle.
- CSP is `default-src 'self'`: no third-party scripts, fonts or images.

## Process

- Conventional Commits, `type(scope): subject`, lowercase, imperative, max 72 chars, one change per commit. Commit after each working change; run typecheck and tests first.
- Never add Claude, AI or any co-author/attribution lines to commits or PRs.
- Keep the owner's and guests' personal data private; never send it to outside services.
- Ask before pushing, deploying, deleting data or anything that touches the live site.
