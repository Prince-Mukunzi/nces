# Admin guide

Admins can see and change everything in the app.

## Before the event

1. **Manage, Settings.** Check the dates, times, MoMo code, account name and help phone number. Guests can call that number from the home, payment and recovery screens. Send a small real payment to the code to be sure. Under **DOVE Hotel**, fill in the hotel's MoMo Pay code and account name, and send a small payment there too. Room money goes only there. Without a code, guests are told to pay at the hotel reception.
2. **Manage, Places.** Under **Rooms**, tap **Change** to check the prices, how many rooms there are of each type, and the total. Guests choose their own room number. A type without a price can't be booked. Anyone who booked before the numbers were in shows under **Paid, waiting for a room number**; give each a room. Write a short direction for every tent, room and hall. Add the site map.
3. **Menu.** Check prices and the section of each item, which sets where and when it is served. Guests only read it and pay the hotel. To sell food in the app, turn on **Sell food in the app** in **Settings**; volunteers then tick paid orders in **Give out food**.
4. **Manage, Team.** Tap **Give someone access**, choose the role and the shifts. Everyone works shifts, admins too. Change the message if you like, then send it on WhatsApp. It has the address, their phone number and their password. **Use this wording for everyone** keeps your words for the next person.
5. Make a second admin now. Then each admin taps their initials, **Set a password**. If you lose your phone, open the app's address with `/admin` at the end and sign in with your phone number and password.
6. **Settings, Print QR signs** only after the final web address is live. The signs contain it.
7. Practise once with a real phone: book a tent, pay, approve, check in.
8. **Clear the practice data.** In **Settings**, open **Clear test data** and choose what to delete, or **Everything**. The team, places and menu stay. It can't be undone, and it closes when the event starts.

| Role | Can do | Cannot see |
| --- | --- | --- |
| Volunteer | Check bookings in, book for people | Phone list, payments, pastoral requests |
| Desk and cashier | All of that, plus payments and reports | Pastoral requests |
| Hotel | Rooms only: change room types, prices, numbers and counts, check room payments, check guests in | Church money, tents, food, other guests, guests' codes, pastoral requests. Cannot refund |
| Pastor | Answer pastoral requests | Booking list, payments |
| Deacons and pastors (shared login) | See every pastoral request with its topic and note, say who goes | Everything else |
| Admin | Everything in the app | Notes guests wrote to pastors before they were told that admins read them |

One person can have several roles. Give only what they need.

## During the event

- On a computer, every page is in the menu on the left. On a phone, the buttons are at the bottom: **Home**, **Guests**, **Payments** and **Manage**.
- **Home** shows what needs you, the totals, and every tent and room. Tap a free one to book it, or a booked one to see who has it.
- **Payments, Needs help.** Someone paid late and lost their place. Open the order and move it to another tent or room of the same kind. To give the money back instead, use **Refund**.
- **Refund.** Only admins can. Open the order in **Payments**, tap **Refund**, then choose **Send from Paypack**, **Cash** or **MoMo, by hand**. It cancels the booking and opens the place for others at once. If Paypack refuses, the money stays under **To give back**. **Look in Paypack** means the answer got lost: check there, and tap **It was not sent** only if it really wasn't.
- **Withdraw.** In **Payments**, admins can send money from the church's Paypack account to a MoMo number. It asks for your password each time, can't be taken back, and the list shows who sent what. **Look in Paypack** means the answer got lost: check there before sending again.
- **Manage, Team, Shared login for deacons.** One username and password for the whole group, on many phones at once. Send it to the group from the last step. If it leaks, give it a new password: every phone is signed out.
- **Manage, Pastor requests.** You see who asked, their phone number, the topic and the pastor they asked for. Tap **Say who is going** and choose a pastor or write a name. Keep it private.
- **Food ran out.** Turn the item off in **Menu**. If one choice runs out, such as fish, open the item and take it out of **Choices**.
- **Send a message.** From **Home**, to everyone or to one place, for 30 minutes up to a whole shift, or until you remove it. One place means people who booked it or scanned its sign. Phones that are open show it within about half a minute. To take it down, tap **Remove** on the message itself, on any page. The team sees every message, so don't write anything private.
- **Delete an entry.** Open the order or person and tap **Delete** or **Remove**. Deleting a person in **Guests** deletes their orders and payments too.

## Access problems

- **Forgot the password, or lost the phone.** Open the person in **Manage, Team**, tap **Give a new password**, then **Save**, and send it. The old password stops and the old phone is signed out.
- **Forgot the password.** Make them a new link. It clears the old password, and they set another one.
- **Lost or stolen phone.** Sign in on another phone, which signs the lost one out, then change your password. For someone else, turn **Access** off at once. When they have a phone again, make a new link, then turn access on. The new link signs out the old phone when it is used.
- **Someone left the team.** Remove them. The last admin cannot be removed.

## After the event

1. For the church leaders, open **Reports**, **Report for church leaders** and tap **Print or save as PDF**. It shows the money by MoMo code, app and cash, with Paypack’s exact charges, and no names. Read the yellow box first; it is not printed.
2. Download the other reports as Excel. Keep them somewhere private; they hold names and phone numbers.
3. Ask whoever runs the server to make a last backup and then delete guest data, as in [deploy.md](deploy.md#after-the-event).

## If something looks wrong

| You see | Do this |
| --- | --- |
| "No internet" on one phone | That phone's connection. It keeps the work and sends it later. |
| "No internet" on every phone | Open `/api/health` on the app's address. If it does not say `ok`, call whoever runs the server. |
| "Too many tries" | Wait 10 minutes. It protects guests' codes and team PINs from guessing. |
| Two people given the same tent | This can't happen in the app. Check whether someone is in the wrong tent. |
| The whole app is down | Write orders on paper with name, place and amount. Add them later under **Guests**. |
