# 48 Hours of Prayer app

Tents, umbrellas, rooms, food delivery, MoMo payment checks and pastoral requests for the ADEPR Ntora prayer event. Guests open a web address and can add it to their home screen. The team uses the same address with a personal link and PIN.

## Run it

Needs Node 24 and PostgreSQL 16 or newer.

```bash
npm ci
cp .env.example .env        # then set DATABASE_URL and PUBLIC_URL
npm run build
npm run cli -- seed         # tents, umbrellas, halls and the menu
npm run cli -- admin "Full Name" 078XXXXXXX
npm start
```

The last `cli` command prints the first admin's link and PIN. It works once, on one phone, within 7 days. If a phone is lost or someone is locked out, run `npm run cli -- link "Full Name"` to print a new link for the same person. After that, the team screens are at `/#/team`, or through **Open the team screens** on the home page.

Database changes run by themselves when the server starts.

## Put it online

Follow [docs/deploy.md](docs/deploy.md). It covers Vercel, the database, the first admin, backups and undoing a release.

## Wallet passes (optional)

Guests can always save their pass as a PDF. The wallet buttons appear once these are set in the environment.

- **Apple Wallet** needs a paid Apple Developer account. Create a Pass Type ID and its certificate, then set `APPLE_TEAM_ID`, `APPLE_PASS_TYPE`, `APPLE_CERT_FILE`, `APPLE_KEY_FILE`, `APPLE_WWDR_FILE` (Apple's WWDR certificate) and, if the key has one, `APPLE_KEY_PASSWORD`. Each `_FILE` setting takes a path, or the contents of the PEM file itself on hosts without a disk, such as Vercel.
- **Google Wallet** needs a Google Wallet issuer account with publishing access. Set `GOOGLE_WALLET_ISSUER` to the issuer ID and `GOOGLE_WALLET_KEY_FILE` to the service account's JSON key, as a path or its contents.

Keep these files out of the repository. Try each button on a real phone before telling guests. A saved pass does not update itself when details change, but its code stays valid.

## Guides

There is one for each role in [docs](docs/README.md): guests, volunteers, desk and cashier, pastors and admins. [docs/how-it-works.md](docs/how-it-works.md) explains live updates, offline use and security.

## Checks

```bash
npm run typecheck
TEST_DATABASE_URL=postgres://localhost:5432/church_test npm test
```

Tests erase the database they are given, so never point them at the real one.
