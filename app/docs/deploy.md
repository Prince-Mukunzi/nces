# Put the app online with Vercel

Vercel serves the app and runs its server. The data lives in a PostgreSQL database; these steps use Neon, which Vercel can add for you.

## 1. Make the project

1. On Vercel choose **Add New, Project** and import the GitHub repository.
2. Set **Root Directory** to `app`. Leave the other build settings alone; `vercel.json` holds them.
3. Before the first deploy, do step 2 below.

## 2. Add the database

1. In the project open **Storage**, add **Neon**, and choose **Frankfurt** (`aws-eu-central-1`). The server runs in Frankfurt too (`fra1`). Keeping them together matters more for speed than anything else here.
2. Connect it to **Production only**. Otherwise test deployments would use the real data.
3. In Neon, turn off scale to zero for the event days, so the first guest does not wait for the database to wake.

## 3. Settings

Under **Settings, Environment Variables**, for Production:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | The **pooled** address. Neon adds it for you. |
| `DATABASE_URL_UNPOOLED` | The direct address, used for database changes during a deploy. Neon adds it too. |
| `PUBLIC_URL` | The final `https://` address, without a slash at the end. Team links use it. |
| `APP_REGION` | Only if the database is not in Frankfurt. A Vercel region code next to it. |

Mark the database values as Sensitive. Never put them in the repository.

Then deploy. Each production deploy updates the database before it goes live, and stops if that fails.

## 4. Fill the database, once

From `app/` on your computer, with the **direct** address from Neon:

```bash
read -rs DATABASE_URL && export DATABASE_URL
```

Paste the address and press Enter. It is not shown or saved in your history. Then:

```bash
export PUBLIC_URL=https://your-address
```

```bash
node server/cli.ts seed
```

```bash
node server/cli.ts admin "Full Name" 078XXXXXXX
```

The last one prints the first admin's link and PIN. If an admin is locked out later, use `node server/cli.ts link "Full Name"`.

Close that terminal when you are done.

## 5. Check it

- `https://your-address/api/health` says `{"ok":true}`.
- Open the app on a phone, register, order something, and see it on the team screens.
- Turn on airplane mode and open the app again. It should still open.
- In **Firewall**, add a rate limit rule for paths starting with `/api/`, for example 1,200 requests a minute per IP address. Keep it generous: everyone on the church Wi-Fi, and many phones on mobile data, share one address. Set it to log first, then to block.

## A separate test site

A second Vercel project with its own database, so testing never touches real bookings.

1. On Vercel choose **Add New, Project**, import the same repository again and name it `nces-test`. Set **Root Directory** to `app`.
2. In its **Storage**, create a **new** Neon database in Frankfurt. Never connect the live one.
3. Under **Environment Variables**, add `VITE_TEST_SITE` with the value `1`. It shows a strip on every page saying nothing there is real. Leave `PUBLIC_URL` out; the project's own address is used.
4. Under **Settings, Git**, set the production branch to `test`.
5. Deploy, then fill it as in step 4 above with the **test** database's address and `PUBLIC_URL` set to the test address.

Push work to `test` first. When it is right there, push the same commits to `main`, which updates the live site. To practise food and pastor requests on the test site, set **Event, First day** to today.

The MoMo code on the test site is the church's real one. Check the steps, but don't enter a PIN.

## Every day during the event

Back up from a computer, with `DATABASE_URL` set to the direct address as in step 4. It needs the PostgreSQL tools, version 17 or the same as your database.

```bash
scripts/backup.sh
```

Copy the file to another private place. Test a restore once before the event, into an empty database:

```bash
pg_restore --no-owner -d "$EMPTY_DATABASE_URL" backups/church-XXXX.dump
```

Watch **Observability** and **Logs** on Vercel for errors, and **Usage** for limits. Check that your plan covers the event before opening day.

## Undo a bad release

On Vercel open **Deployments**, pick the last good one and choose **Instant Rollback**. The database is not rolled back. Pushing to `main` deploys, so avoid pushing during the event unless you must.

## After the event

Back up, download the reports, then delete names, phones, payments and requests:

```bash
node server/cli.ts forget --yes
```

This cannot be undone. Delete old backup files as well once the church no longer needs them.

## Somewhere other than Vercel

The `Dockerfile` runs the same app on any host. Put exactly one proxy with HTTPS in front of it, because the limits trust the address the nearest proxy reports. With no proxy, a visitor could make up an address and get around the limits that count by address.
