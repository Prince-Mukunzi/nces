# Admin guide

Admins can change everything except pastoral requests, whose topics and notes stay with the pastors.

## Before the event

1. **Event.** Check the dates, times, MoMo code, account name and help phone number. Guests can call that number from the home, payment and recovery screens. Send a small real payment to the code to be sure.
2. **Locations.** Under **Rooms**, tap **Change** to check the prices, how many rooms there are of each type, and the total. Guests book by type. When the hotel gives the numbers, add them (for a row, the first number and how many), then give each paid booking its room. Write a short direction for every tent, room and hall. Add the site map.
3. **Menu.** Check prices. Set a stock number only for food that can run out.
4. **Team.** Tap **Give someone access**, choose the role and the shifts. Everyone works shifts, admins too. Change the message if you like, then send it on WhatsApp. **Use this wording for everyone** keeps your words for the next person. **Shifts** on the same page shows who serves when, and which shift still needs someone.
5. Make a second admin now. If the only admin loses their phone, someone with the server password must help.
6. **Print QR signs** only after the final web address is live. The signs contain it.
7. Practise once with a real phone: register, order food, pay, approve, deliver. Food and the pastor page only open when the event starts, so set **First day** to today in **Event** while you practise. Set the real date back afterwards.
8. **Clear the practice data.** Open **Clear test data** in the menu and choose what to delete, or **Everything**. The team, places and menu stay. It can't be undone, and it closes when the event starts.

| Role | Can do | Cannot see |
| --- | --- | --- |
| Volunteer | Deliver food, check people in, add people, order for them, desk log | Phone list, payments, pastoral requests |
| Desk and cashier | All of that except delivering, plus payments, orders, desk log, reports | Pastoral requests |
| Pastor | Answer pastoral requests, pastoral insights, desk log | Guest list, payments |
| Admin | Everything in the app | What a pastoral request is about, and who asked |

One person can have several roles. Give only what they need.

## During the event

- **Today** shows how many people are in the compound now and what needs you first. The number is only as good as the check-ins and check-outs at the gate.
- **Orders** keeps food (yellow) apart from tents and rooms (blue).
- **Orders, Needs help.** Someone paid late and lost their place. Open the order and move it to another tent or room of the same kind. To give money back, do it on the church phone, then cancel the order.
- **An order nobody takes.** Open it and give it to a volunteer.
- **Pastoral care.** You see each open request without the name or topic, how long it has waited, and the pastor the guest asked for. Give it to a pastor if nobody has taken it. **Insights** shows totals; topics appear once 5 people have asked.
- **Food ran out.** Turn the item off in **Menu**.
- **Send a message.** From **Today**, to everyone or to one place, for 30 minutes up to a whole shift, or until you remove it. One place means people who booked it, ordered food there or scanned its sign. Phones that are open show it within about half a minute. The team sees every message, so don't write anything private.
- **Delete an entry.** Open the order, person or desk log entry and tap **Delete** or **Remove**. Deleting a person deletes their orders and payments too.
- **Activity log.** Who did what, and when. Pastoral work by pastors is not written there.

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
