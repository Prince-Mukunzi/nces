# Admin guide

Admins can change everything except pastoral requests, whose topics and notes stay with the pastors.

## Before the event

1. **Event.** Check the dates, times, MoMo code, account name and help phone number. Send a small real payment to the code to be sure.
2. **Locations.** Add each room the hotel gives you, with its price. Write a short direction for every tent, room and hall. Add the site map.
3. **Menu.** Check prices. Set a stock number only for food that can run out.
4. **Team.** Tap **Give someone access**, choose the role and, for volunteers, the shifts. Send the link and PIN. The safest way is the link on WhatsApp and the PIN by voice.
5. Make a second admin now. If the only admin loses their phone, someone with the server password must help.
6. **Print QR signs** only after the final web address is live. The signs contain it.
7. Practise once with a real phone: register, order food, pay, approve, deliver.

| Role | Can do | Cannot see |
| --- | --- | --- |
| Volunteer | Deliver food, check people in, add people, order for them | Phone list, payments, pastoral requests |
| Desk and cashier | All of that except delivering, plus payments, orders, desk log, reports | Pastoral requests |
| Pastor | Answer pastoral requests | Guest list, payments |
| Admin | Everything in the app | What a pastoral request is about, and who asked |

One person can have several roles. Give only what they need.

## During the event

- **Today** shows what needs you first.
- **Orders, Needs help.** Someone paid late and lost their place. Open the order and move it to another tent or room of the same kind. To give money back, do it on the church phone, then cancel the order.
- **An order nobody takes.** Open it and give it to a volunteer.
- **Pastoral requests.** You see that one is waiting, without the name. Give it to a pastor if nobody has taken it.
- **Food ran out.** Turn the item off in **Menu**.
- **Notice.** A short message shown to everyone. Phones that are open show it within about half a minute.

## Access problems

- **Link does not open.** It works once and for 7 days. Open the person in **Team** and tap **Make a new link and PIN**. A new link also stops any older unused one. After five wrong PINs the link stops too.
- **Lost or stolen phone.** Turn **Access** off at once. When they have a phone again, make a new link, then turn access on. The new link signs out the old phone when it is used.
- **Someone left the team.** Remove them. The last admin cannot be removed.

## After the event

1. Download every report as Excel. Keep them somewhere private; they hold names and phone numbers.
2. Open **Our story** for the summary to show in church.
3. Ask whoever runs the server to make a last backup and then delete guest data, as in [deploy.md](deploy.md#after-the-event).

## If something looks wrong

| You see | Do this |
| --- | --- |
| "No internet" on one phone | That phone's connection. It keeps the work and sends it later. |
| "No internet" on every phone | Open `/api/health` on the app's address. If it does not say `ok`, call whoever runs the server. |
| "Too many tries" | Wait 10 minutes. It protects guests' codes and team PINs from guessing. |
| Two people given the same tent | This can't happen in the app. Check whether someone is in the wrong tent. |
| The whole app is down | Write orders on paper with name, place and amount. Add them later under **Guests**. |
