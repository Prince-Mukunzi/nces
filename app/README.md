# 48 Hours of Prayer app

Tents, imitaka, rooms, food delivery, MoMo payment checks and pastoral requests for the ADEPR Ntora prayer event. Guests open a web address and can add it to their home screen. The team uses the same address with a personal link and PIN.

## Run it

Needs Node 24 or newer and PostgreSQL 16 or newer.

```bash
npm ci
cp .env.example .env        # then set DATABASE_URL and PUBLIC_URL
npm run build
npm run cli -- seed         # tents, imitaka, halls and the menu
npm run cli -- admin "Full Name" 078XXXXXXX
npm start
```

The last `cli` command prints the first admin's link and PIN. It works once, on one phone. If a phone is lost or someone is locked out, run `npm run cli -- link "Full Name"` to print a new link for the same person. After that, the team screens are at `/#/team`, or through **Open the team screens** on the home page.

Database changes run by themselves when the server starts.

## Put it online

1. Host the app and the database, and turn on HTTPS. Phones refuse offline use, the camera and the home screen icon without it. The `Dockerfile` builds everything.
2. Set `DATABASE_URL` and `PUBLIC_URL` (the final `https://` address).
3. Run `seed` and `admin` once, as above.
4. Run `scripts/backup.sh` every day, more often during the event, and copy the files to another machine. They hold names, phone numbers and prayer requests, so keep them private.
5. Restore a backup into an empty database once before the event: `pg_restore --no-owner -d <empty database> <file>`.
6. Print the QR signs only after the final address is live. They contain that address.

Run one copy of the server. Rate limits are kept in its memory.

## Wallet passes (optional)

Guests can always save their pass as a PDF. The wallet buttons appear once these are set in the environment.

- **Apple Wallet** needs a paid Apple Developer account. Create a Pass Type ID and its certificate, then set `APPLE_TEAM_ID`, `APPLE_PASS_TYPE`, `APPLE_CERT_FILE`, `APPLE_KEY_FILE`, `APPLE_WWDR_FILE` (Apple's WWDR certificate) and, if the key has one, `APPLE_KEY_PASSWORD`. The files are PEM.
- **Google Wallet** needs a Google Wallet issuer account with publishing access. Set `GOOGLE_WALLET_ISSUER` to the issuer ID and `GOOGLE_WALLET_KEY_FILE` to the service account's JSON key.

Keep these files out of the repository. Try each button on a real phone before telling guests. A saved pass does not update itself when details change, but its code stays valid.

## Before opening day

- Rooms: Locations, Rooms, Add. Enter each number the hotel gives you.
- Directions and the site map: Locations.
- Team: Team, Give someone access. Choose roles and shifts.
- Event: check dates, times, MoMo code and account name.

- People without a smartphone: volunteers, the desk and admins can add them under Guests, Add a person. A phone number is not needed. The same page orders, books and prints a pass for them.

## After the event

Download the reports, then delete personal data:

```bash
npm run cli -- forget --yes
```

## Checks

```bash
npm run typecheck
TEST_DATABASE_URL=postgres://localhost:5432/church_test npm test
```

Tests erase the database they are given, so never point them at the real one.
