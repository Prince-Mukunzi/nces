import { useState } from 'preact/hooks';
import type { Role } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Chips, Empty, Head } from './ui.tsx';

type Who = 'guest' | Role;
type Topic = { who: Who; q: [string, string]; a: [string, string] };

const WHO: { value: Who; label: string }[] = [
  { value: 'guest', label: 'Guests' },
  { value: 'usher', label: 'Volunteers' },
  { value: 'money', label: 'Desk and cashier' },
  { value: 'hotel', label: 'Hotel' },
  { value: 'care', label: 'Pastors' },
  { value: 'deacon', label: 'Deacons' },
  { value: 'admin', label: 'Admins' },
];

const JOIN: [string, string] = [
  `Open booking.nces.church/admin and type your phone number and the password an admin gave you. Forgot it? Ask an admin for a new one. To choose your own, tap your initials at the top and open **Change my password**. Signing in on another phone signs the first one out.`,
  `Fungura booking.nces.church/admin, wandike nimero yawe ya telefoni n’ijambo ry’ibanga umuyobozi yaguhaye. Waryibagiwe? Saba umuyobozi irindi. Niba ushaka iryawe, kanda inyuguti z’izina ryawe hejuru, ufungure **Hindura ijambo ry’ibanga**. Kwinjirira ku yindi telefoni bisohora iya mbere.`,
];

const TOPICS: Topic[] = [
  { who: 'guest', q: [`What can I do in this app?`, `Iyi porogaramu inkorera iki?`], a: [
    `Book a tent or room, see the food menu, and ask to talk to a pastor. There is no account and no password: the app remembers you on this phone.`,
    `Gufata ihema cyangwa icyumba, gutumiza amafunguro no gusaba kuganira na pasiteri. Nta konti, nta jambo ry’ibanga: porogaramu ikwibuka kuri iyi telefoni.`] },
  { who: 'guest', q: [`How do I get my pass?`, `Nabona nte ikarita yanjye?`], a: [
    `You get it when you book a place or ask for a pastor. The app asks your name and phone number once. Your pass has a QR code and a 5-letter code.`,
    `Uyibona iyo ufashe umwanya, utumije amafunguro cyangwa usabye pasiteri. Porogaramu ikubaza izina na nimero ya telefoni rimwe gusa. Ikarita yawe iriho QR na kode y’inyuguti 5.`] },
  { who: 'guest', q: [`How do I keep my pass?`, `Nabika nte ikarita yanjye?`], a: [
    `Open **My pass** and tap **Save as PDF**, or take a screenshot. Show it when you arrive. No smartphone? The information desk can print one.`,
    `Fungura **Ikarita yanjye**, ukande **Bika nka PDF**, cyangwa ufate ifoto ya ekara. Uyerekana uhageze. Nta telefoni igezweho ufite? Ku biro by’amakuru bayigucapira.`] },
  { who: 'guest', q: [`When can I book or order?`, `Nafata cyangwa natumiza ryari?`], a: [
    `Tents and rooms: any time, even before the event. A pastor: any time; before the event, one calls you. The home page shows when they open.`,
    `Amahema n’ibyumba: igihe cyose, na mbere y’igikorwa. Pasiteri: igihe cyose; mbere y’igikorwa, arakwihamagarira. Urupapuro rw’ibanze rukwereka igihe bifungurwa.`] },
  { who: 'guest', q: [`How do I book a tent or room?`, `Nafata nte ihema cyangwa icyumba?`], a: [
    `1. On the home page tap **Book a tent** or **Get a room**.\n2. Choose the day and the time. For a tent on both days, tap **Both days**.\n3. Tap every place you need, up to 10. Places that are taken are hidden. Grey ones marked **Morning only** or **Afternoon only** are free for that half; change the time to pick them. For a room, tap the type, then the room numbers you want.\n4. Tap the yellow bar at the bottom, check, then book.\n5. Pay. The place is held for a few minutes, and the screen shows how many are left.`,
    `1. Ku rupapuro rw’ibanze kanda **Fata ihema** cyangwa **Fata icyumba**.\n2. Hitamo umunsi n’isaha. Ku ihema ry’iminsi yombi, kanda **Iminsi yombi**.\n3. Kanda ahantu hose ukeneye, kugeza ku 10. Ahafashwe ntihagaragara. **Mu gitondo gusa** cyangwa **Nyuma ya saa sita gusa** bivuga ko ari icyo gice gisigaye; hindura isaha ubone kuhafata. Ku cyumba, kanda ubwoko, hanyuma ukande nimero z’ibyumba ushaka.\n4. Kanda umurongo w’umuhondo wo hasi, ugenzure, hanyuma ufate.\n5. Ishyura. Umwanya ubikwa iminota mike, ekara ikakwereka isigaye.`] },
  { who: 'guest', q: [`Where do I get food?`, `Amafunguro nyakura he?`], a: [
    `Tap **Food menu** to see what there is, the prices, the place and the hours. Food is not sold in the app: pay there before you eat.\nBreakfast 07:00–10:00, lunch 13:00–15:00 and hot drinks: the restaurant. Snacks and drinks: the Main hall and the Big tent, all day.`,
    `Kanda **Urutonde rw’amafunguro** urebe ibihari, ibiciro, aho bitangirwa n’amasaha. Amafunguro ntagurishirizwa muri porogaramu: wishyurira aho bitangirwa mbere yo kurya.\nIfunguro rya mu gitondo 07:00–10:00, irya saa sita 13:00–15:00 n’ibyo kunywa bishyushye: resitora. Udufunguro n’ibyo kunywa: Icyumba kinini n’Ihema rinini, umunsi wose.`] },
  { who: 'guest', q: [`How do I pay with MoMo?`, `Nishyura nte na MoMo?`], a: [
    `If the app asks for your MoMo number: type it, tap **Pay**, and approve the request MoMo sends to your phone. No pop-up? On MTN, dial *182*7*1#. The order changes to paid by itself.\nIf the button opens a code instead:\n1. Tap **Pay** and check the name before your PIN.\n2. Come back and tap **I’ve paid**.\nThe order changes to paid once we check it.`,
    `Niba porogaramu igusabye nimero ya MoMo: yandike, ukande **Ishyura**, hanyuma wemeze ubusabe MoMo ikoherereje kuri telefoni. Nta butumwa bwaje? Kuri MTN, kanda *182*7*1#. Komande ihinduka iyishyuwe ubwayo.\nNiba akabuto gafunguye kode:\n1. Kanda **Ishyura**, urebe izina mbere ya PIN.\n2. Garuka ukande **Nishyuye**.\nKomande ihinduka iyishyuwe tumaze kubigenzura.`] },
  { who: 'guest', q: [`The time ran out before I paid`, `Igihe cyarangiye ntarishyura`], a: [
    `Tap **Choose again**. If you already sent the money, tap **I already paid** on the same page. Your place comes back if it is still free. If it isn’t, the information desk helps you.`,
    `Kanda **Ongera uhitemo**. Niba waramaze kohereza amafaranga, kanda **Namaze kwishyura** kuri urwo rupapuro. Umwanya wawe ugaruka niba ukiri ubusa. Niba atari ko bimeze, ku biro by’amakuru baragufasha.`] },
  { who: 'guest', q: [`How do I talk to a pastor?`, `Naganira nte na pasiteri?`], a: [
    `Tap **Talk to a pastor**, say who is coming (just you, a couple or a family), then tap **Ask for a pastor**. To choose a pastor, a time or a subject, open **Add details (optional)**. Before the event, a pastor calls you. It is free. Our pastors, deacons and the event’s admins see your name, phone number and what you write. The screen tells you who is coming.`,
    `Kanda **Ganira na pasiteri**, uvuge uzaza (wowe gusa, umugabo n’umugore cyangwa umuryango), hanyuma **Saba pasiteri**. Guhitamo pasiteri, isaha cyangwa icyo muvugaho, fungura **Ongeraho ibisobanuro (si ngombwa)**. Mbere y’igikorwa, pasiteri araguhamagara. Ni ubuntu. Abapasiteri, abadiyakoni n’abayobozi b’iki gikorwa babona izina ryawe, nimero ya telefoni n’ibyo wanditse. Ekara ikubwira ugiye kuza.`] },
  { who: 'guest', q: [`How do I find a place?`, `Nabona nte aho ngiye?`], a: [
    `Tap **Find your way** for the map and a short direction to every tent, room and hall. Each place has a code on its sign, such as T07.`,
    `Kanda **Menya inzira** urebe ikarita n’uko wagera kuri buri hema, icyumba n’icyumba kinini. Buri hantu hafite kode ku cyapa cyaho, nka T07.`] },
  { who: 'guest', q: [`New phone, or I lost everything`, `Telefoni nshya, cyangwa nabuze byose`], a: [
    `Tap **Find my bookings**, or **I booked on another phone**, and type your phone number and the code on your pass. Lost the code? The information desk can find you by name.`,
    `Kanda **Shaka ibyo nafashe**, cyangwa **Nafashe umwanya kuri indi telefoni**, wandike nimero yawe na kode iri ku ikarita. Wataye kode? Ku biro by’amakuru bagushakira ku izina.`] },
  { who: 'guest', q: [`There is no internet`, `Nta interineti ihari`], a: [
    `Keep going. What you send waits on your phone and goes by itself when the internet comes back. If you need someone now, speak to any volunteer.`,
    `Komeza. Ibyo wohereje bitegerereza kuri telefoni yawe, bikiyohereza interineti igarutse. Niba ukeneye umuntu ubu, vugana n’umukorerabushake uwo ari we wese.`] },
  { who: 'guest', q: [`How do I change the language?`, `Nahindura nte ururimi?`], a: [
    `Tap **Kinyarwanda** or **English** at the top of any page.`,
    `Kanda **Kinyarwanda** cyangwa **English** hejuru kuri buri rupapuro.`] },
  { who: 'guest', q: [`Is my MoMo PIN safe?`, `PIN yanjye ya MoMo irinzwe?`], a: [
    `Nobody from the church will ever ask for your MoMo PIN. You type it only in MoMo, never in this app and never to a person.`,
    `Nta muntu wo mu itorero uzigera agusaba PIN ya MoMo. Uyandika muri MoMo gusa, ntuyandike muri iyi porogaramu, ntuyibwire umuntu.`] },

  { who: 'usher', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'usher', q: [`Where do I start?`, `Ntangirira he?`], a: [
    `Open **Guests**: check people in and book for someone. Your shifts are behind your initials at the top.`,
    `Fungura **Abashyitsi**: wakire abahageze kandi ufatire abandi. Amasimburana yawe ari inyuma y’inyuguti z’izina ryawe hejuru.`] },
  { who: 'usher', q: [`How do I check someone in?`, `Nakira nte uhageze?`], a: [
    `Only tents and rooms are checked in. Open **Guests**, tap **Scan a pass**, or search their name or code. Tap **Check in**, then **Leaving** when they go.`,
    `Amahema n’ibyumba ni byo byonyine bakirirwaho. Fungura **Abashyitsi**, ukande **Sikana ikarita**, cyangwa ushake izina cyangwa kode. Kanda **Yinjiye**, hanyuma **Aragiye** agiye.`] },
  { who: 'usher', q: [`Someone has no phone`, `Umuntu adafite telefoni`], a: [
    `1. Open **Guests**, tap **Book for someone**, and write their name. If they are already on the list, tap their name.\n2. Tap what they need, choose it, and tap the yellow button.\n3. For MoMo, they dial the code on the screen; then tap **They have paid**. For cash, send them to the information desk.\n4. Tap **Next person** when you finish.`,
    `1. Fungura **Abashyitsi**, ukande **Fatira undi muntu**, wandike izina rye. Niba asanzwe ku rutonde, kanda izina rye.\n2. Kanda icyo akeneye, ugihitemo, hanyuma ukande akabuto k’umuhondo.\n3. Kuri MoMo, akanda kode iri kuri ekara; hanyuma ukande **Yishyuye**. Niba ari mu ntoki, mwohereze ku biro by’amakuru.\n4. Nurangiza kanda **Undi ukurikira**.`] },
  { who: 'usher', q: [`What can’t I see or do?`, `Ni iki ntabona cyangwa ntakora?`], a: [
    `Guests’ phone numbers, payments and what people write to pastors. Never take cash and never ask for a MoMo PIN: send people to the information desk.`,
    `Nimero za telefoni z’abitabiriye, ubwishyu n’ibyo abantu bandikira abapasiteri. Ntukakire amafaranga mu ntoki kandi ntuzigere usaba PIN ya MoMo: ohereza abantu ku biro by’amakuru.`] },
  { who: 'usher', q: [`No internet, or I lost my phone`, `Nta interineti, cyangwa nataye telefoni`], a: [
    `No internet: keep working. The top bar shows what is waiting, and it sends by itself. Lost phone: tell an admin at once. They turn off your access and send a new link.`,
    `Nta interineti: komeza ukore. Hejuru herekana ibitegereje, bikiyohereza. Wataye telefoni: bwira umuyobozi ako kanya. Afunga uburenganzira bwawe akakoherereza link nshya.`] },

  { who: 'money', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'money', q: [`Check MoMo payments`, `Kugenzura ubwishyu bwa MoMo`], a: [
    `Payments made in the app approve themselves. The others wait under **To check**: find the money on the church phone, then tap **Approve** or **Reject**. A guest saying they paid proves nothing.\nEvery payment says who decided: **Approved by the system** means Paypack confirmed the money. Otherwise you see the name of the person who approved it, rejected it or put it back.`,
    `Ibyishyuwe muri porogaramu birakemezwa ubwabyo. Ibindi bitegereza muri **Ibyo kugenzura**: shaka amafaranga kuri telefoni y’itorero, ukande **Emeza** cyangwa **Anga**. Kuba umushyitsi avuze ko yishyuye nta cyo byemeza.\nBuri bwishyu bwerekana uwabyemeje: **Byemejwe na sisitemu** bivuga ko Paypack yemeje amafaranga. Naho ubundi ubona izina ry’umuntu wabyemeje, wabyanze cyangwa wabisubije inyuma.`] },
  { who: 'money', q: [`I approved by mistake`, `Nemeje nibeshye`], a: [
    `Open the order in **Payments**, tap the payment, then **This was approved by mistake** and **Yes, undo it**. This no longer works once the food is taken or the guest has checked in.`,
    `Fungura komande muri **Ubwishyu**, kanda ku bwishyu, hanyuma **Byemejwe ku bw’ikosa** na **Yego, bisubize uko byari**. Ntibishoboka iyo amafunguro yafashwe cyangwa umuntu yinjiye.`] },
  { who: 'money', q: [`Take a payment yourself`, `Kwakira ubwishyu`], a: [
    `In **Payments**, tap **Record a payment**, pick the order, choose **Cash** or **MoMo**, check the amount and tap **Save**. Count cash first. For MoMo, first find the money on the church phone. Rooms are under **DOVE Hotel**: ask its reception if the money came.`,
    `Muri **Ubwishyu**, kanda **Andika ubwishyu**, uhitemo komande, uhitemo **Amafaranga mu ntoki** cyangwa **MoMo**, urebe umubare ukande **Bika**. Banza ubare ayo mu ntoki. Kuri MoMo, banza urebe amafaranga kuri telefoni y’itorero. Ibyumba biri muri **DOVE Hotel**: baza resepusiyo yayo niba amafaranga yageze.`] },
  { who: 'money', q: [`Part paid, extra money and refunds`, `Abishyuye igice, amafaranga arenzeho no gusubiza`], a: [
    `In **Payments**, **Waiting for payment** shows how much of each has been paid. A part-paid place stays held, so call them. Only an admin can refund. Open the order in **Payments**, tap **Refund**, choose how they get it, and confirm. Refunding cancels the booking and opens the place for others at once. **To give back** lists extra money and money for cancelled orders.`,
    `Muri **Ubwishyu**, **Itegereje kwishyurwa** yerekana ayamaze kwishyurwa kuri buri komande. Umwanya wishyuwe igice ugumaho, bahamagare. Umuyobozi wenyine ni we usubiza amafaranga. Fungura komande muri **Ubwishyu**, kanda **Subiza**, hitamo uko ayabona, wemeze. Gusubiza bihagarika uwo mwanya, uhita ufungurirwa abandi. **Ayo gusubiza** hariho amafaranga arenzeho n’aya komande zahagaritswe.`] },
  { who: 'money', q: [`Walk-ins and lost codes`, `Abaje batiyandikishije n’abataye kode`], a: [
    `Walk-in: **Guests**, **Book for someone**. Who, what and the payment are on one screen. **Print their pass** gives them a paper one. Lost code: find them by name in **Guests**, and ask for something only they know, such as their phone number, before you read the code out.`,
    `Uje atarafashe umwanya: **Abashyitsi**, **Fatira undi muntu**. Umuntu, icyo akeneye no kwishyura biri kuri ekara imwe. **Capisha pasi ye** imuha iyo ku rupapuro. Uwataye kode: mushake ku izina muri **Abashyitsi**, umubaze ikintu azi wenyine, nka nimero ye, mbere yo kumubwira kode.`] },
  { who: 'money', q: [`An order says Needs help`, `Komande yanditseho Ikeneye ubufasha`], a: [
    `The guest paid late and someone else took the place. Only an admin can move the order to another place of the same kind.`,
    `Uwishyuye yatinze, undi afata umwanya. Umuyobozi wenyine ni we uyimurira ahandi hameze kimwe.`] },
  { who: 'money', q: [`End of my shift`, `Ndangije amasaha yanjye`], a: [
    `Look at the total at the top of **Payments** and compare it with the church phone and the cash box. Never share screenshots of the team screens: they show names and phone numbers.`,
    `Reba amafaranga yose ari hejuru muri **Ubwishyu**, uyagereranye n’ari kuri telefoni y’itorero n’ari mu isanduku. Ntugasangize abandi amafoto y’ekara z’itsinda: ziriho amazina na nimero.`] },

  { who: 'hotel', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'hotel', q: [`Check room payments`, `Kugenzura ubwishyu bw’ibyumba`], a: [
    `1. Open **Payments**. Guests who say they paid are under **To check**.\n2. Look for the money in the hotel’s MoMo or cash, with the name and the amount.\n3. Tap **Approve**, or **Reject** if it never came.\nPaid at reception without telling the app? Tap **Record a payment**. A refund is made by a church admin.`,
    `1. Fungura **Ubwishyu**. Abavuze ko bishyuye bari muri **Ibyo kugenzura**.\n2. Shaka amafaranga kuri MoMo ya hoteli cyangwa mu ntoki, urebe izina n’umubare.\n3. Kanda **Emeza**, cyangwa **Anga** niba ataraje.\nUwishyuriye kuri resepusiyo atabivuze muri porogaramu? Kanda **Andika ubwishyu**. Gusubiza amafaranga bikorwa n’umuyobozi wo mu itorero.`] },
  { who: 'hotel', q: [`Change a room or a price`, `Guhindura icyumba cyangwa igiciro`], a: [
    `1. Open **Rooms** and tap the room to change its type, number or direction. The count of each type follows by itself.\n2. For prices, the number of rooms of each type and the total, tap **Change** at the top.\n3. After adding or removing a room, change its type’s count and the total too.\nA new price is for new bookings only.`,
    `1. Fungura **Ibyumba**, ukande icyumba uhindure ubwoko, nimero cyangwa aho giherereye. Umubare wa buri bwoko urihindura ubwawo.\n2. Ibiciro, umubare w’ibyumba bya buri bwoko n’umubare wose: kanda **Hindura** hejuru.\n3. Niwongeraho cyangwa ugakuraho icyumba, hindura n’umubare w’ubwoko bwacyo n’umubare wose.\nIgiciro gishya kireba abafata icyumba nyuma yaho gusa.`] },
  { who: 'hotel', q: [`Room numbers and check-in`, `Nimero z’ibyumba no kwakira abashyitsi`], a: [
    `1. Guests choose their own room number. **Rooms** shows who has each room. Tap **Booked**, **Free** or **Closed** to see only those. Turn the switch off for a room that can’t be used, or tap **Add** for a new one.\n2. Some booked before the numbers were in the app. Under **Paid, waiting for a room number**, choose a room for each. They see it in the app.\n3. When they arrive, open their order in **Payments** and tap **Check in**. Tap **Leaving** when they go.`,
    `1. Umushyitsi yihitiramo nimero y’icyumba. Muri **Ibyumba**, urabona uwafashe buri cyumba. Kanda **Byafashwe**, **Ubusa** cyangwa **Harafunze** urebe ibyo gusa. Zimya akabuto k’icyumba kidakoreshwa, cyangwa ukande **Ongeraho** ushyireho ikindi.\n2. Hari abafashe icyumba nimero zitarashyirwamo. Muri **Byishyuwe, bitegereje nimero y’icyumba**, hitamo icyumba cya buri mushyitsi. Akibona muri porogaramu.\n3. Uhageze, fungura komande ye muri **Ubwishyu** ukande **Yinjiye**.`] },
  { who: 'care', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'care', q: [`How do I meet someone?`, `Nahura nte n’umuntu?`], a: [
    `1. Open **Requests**. New requests appear by themselves, with the place, the time and what it is about.\n2. Tap **I’ll go**, check the time and place, then **Tell them I’m coming**.\n3. Plans changed? **Change time**. Can’t go? **I can’t go**, and it returns to the other pastors.\n4. Afterwards tap **We’ve met**, then **Close** when nothing is left to follow up.\n**No place yet** means they have no place yet: call them, then tap **I’ll go** and write the time and place you agreed.`,
    `1. Fungura **Ababasaba**. Ubusabe bushya buza ubwabwo, buriho aho ari, igihe n’icyo ashaka kuvugaho.\n2. Kanda **Ndajyayo**, urebe isaha n’ahantu, hanyuma **Mubwire ko nje**.\n3. Byahindutse? **Hindura isaha**. Ntushobora kujyayo? **Sinshobora kujyayo**, busubire ku bandi bapasiteri.\n4. Nyuma kanda **Twahuye**, hanyuma **Funga** igihe nta kindi gisigaye.\n**Nta hantu harateganywa** bivuga ko nta hantu aratanga: muhamagare, hanyuma ukande **Ndajyayo** wandike isaha n’ahantu mwumvikanye.`] },
  { who: 'care', q: [`Someone asked for me by name`, `Umuntu yansabye ku izina`], a: [
    `Those requests come to you alone. If you can’t go, tap **Pass to another pastor** so they aren’t left waiting.`,
    `Ubwo busabe bugera kuri wowe wenyine. Niba utabishoboye, kanda **Bihe undi mupasiteri** kugira ngo badakomeza gutegereza.`] },
  { who: 'care', q: [`Who sees what people write?`, `Ni nde ubona ibyo abantu banditse?`], a: [
    `Pastors see waiting requests with the name, phone, topic and note. Once you take one, the other pastors no longer see it. The deacons and admins see every request, including ones asked of you by name. Lock your phone, take no screenshots, and if someone may be in danger, stay with them and call for help first.`,
    `Abapasiteri babona ubusabe butegereje, izina, telefoni, icyo ari cyo n’ibyo yanditse. Iyo umaze kubufata, abandi bapasiteri ntibongera kububona. Abadiyakoni n’abayobozi babona ubusabe bwose, n’ubwo wasabwe ku izina. Shyira urufunguzo kuri telefoni, ntufate amafoto ya ekara, kandi niba umuntu ari mu kaga, gumana na we ubanze uhamagare ubufasha.`] },

  { who: 'deacon', q: [`How do we sign in?`, `Twinjira dute?`], a: [
    `Open booking.nces.church/admin and type the username and password an admin shared with your group. Everyone uses the same ones, and many phones can be signed in at once. Only an admin can change the password.`,
    `Fungura booking.nces.church/admin, wandike izina ryo kwinjira n’ijambo ry’ibanga umuyobozi yahaye itsinda ryanyu. Mwese mukoresha bimwe, kandi telefoni nyinshi zinjirira icyarimwe. Umuyobozi wenyine ni we uhindura ijambo ry’ibanga.`] },
  { who: 'deacon', q: [`How do we send someone?`, `Twohereza umuntu dute?`], a: [
    `1. Open **Pastor requests**. New requests appear by themselves.\n2. Call the person if you need to, then tap **Say who is going**.\n3. Choose a pastor, or **Someone else** and write the name. Check the time and place, then tap **Tell the guest**. They see the name, the time and the place.\n4. Plans changed? Tap **Change**. If **Nobody can go**, the request waits again.\n5. Afterwards tap **They’ve met**, then **Close** when nothing is left to follow up.`,
    `1. Fungura **Abasaba pasiteri**. Ubusabe bushya buza ubwabwo.\n2. Hamagara uwo muntu niba ari ngombwa, hanyuma ukande **Vuga ugiye kujyayo**.\n3. Hitamo pasiteri, cyangwa **Undi muntu** wandike izina. Reba isaha n’ahantu, hanyuma ukande **Bwira umushyitsi**. Abona izina, isaha n’ahantu.\n4. Byahindutse? Kanda **Hindura**. Niba **Nta wabishobora**, ubusabe bwongera gutegereza.\n5. Nyuma kanda **Barahuye**, hanyuma **Funga** igihe nta kindi gisigaye.`] },
  { who: 'deacon', q: [`Keep it private`, `Mubigire ibanga`], a: [
    `You see names, phone numbers and what people wrote. Don’t forward the password or take screenshots, and lock your phone. If the password reaches someone else, tell an admin to change it. If someone may be in danger, stay with them and call for help first.`,
    `Mubona amazina, nimero za telefoni n’ibyo abantu banditse. Ntimwohereze ijambo ry’ibanga ahandi, ntimufate amafoto ya ekara, kandi mushyire urufunguzo kuri telefoni. Niba ijambo ry’ibanga rigeze ku wundi, mubwire umuyobozi arihindure. Niba umuntu ari mu kaga, mugumane na we mubanze muhamagare ubufasha.`] },

  { who: 'admin', q: [`Checklist before the event`, `Ibyo gukora mbere y’igikorwa`], a: [
    `1. **Manage**, **Settings**: dates, times, MoMo code, account name, help phone. Send one small real payment to be sure it works.\n2. **Places**: under **Rooms** check the types, prices and how many; write a direction for every place; add the site map.\n3. **Menu**: check prices.\n4. **Team**: give everyone access, with their shifts. Make a second admin.\n5. **Settings**, **Print QR signs**, once the final web address is live.\n6. Practise with a real phone, then **Clear test data**.`,
    `1. **Gucunga**, **Igenamiterere**: amatariki, amasaha, kode ya MoMo, izina rya konti, telefoni y’ubufasha. Ohereza amafaranga make nyayo urebe ko bikora.\n2. **Ahantu**: muri **Ibyumba** genzura ubwoko, ibiciro n’umubare; andika uko bagera kuri buri hantu; shyiraho ikarita y’aho.\n3. **Amafunguro**: genzura ibiciro.\n4. **Itsinda**: ha buri wese uburenganzira n’amasaha ye. Shyiraho undi muyobozi wa kabiri.\n5. **Igenamiterere**, **Capa ibyapa bya QR**, aderesi nyayo imaze gukora.\n6. Gerageza na telefoni nyayo, hanyuma **Siba ibyo kugerageza**.`] },
  { who: 'admin', q: [`Add tents and halls`, `Kongeramo amahema n’ibyumba binini`], a: [
    `Open **Manage**, **Places**, choose the kind, then **Add**. For a row, give the first code and how many, such as T21 and 5. Write the price and a short direction. **Add a map** puts the site map on guests’ phones.`,
    `Fungura **Gucunga**, **Ahantu**, hitamo ubwoko, hanyuma **Ongeraho**. Ku byinshi icyarimwe, tanga kode ya mbere n’umubare, nka T21 na 5. Andika igiciro n’uko bahagera. **Shyiraho ikarita** ishyira ikarita y’aho kuri telefoni z’abantu.`] },
  { who: 'admin', q: [`Hotel rooms and room numbers`, `Ibyumba bya hoteli na nimero zabyo`], a: [
    `1. Guests choose a type, then their own room number.\n2. In **Manage**, **Places**, **Rooms**, tap **Change** to set the prices, how many rooms there are of each type, and the total. Booking stops when they are taken.\n3. A type without a price can’t be booked. To add a room, tap **Add**, choose the type and write the number.\n4. Some booked before the numbers were in the app. Under **Paid, waiting for a room number**, give each guest their room. They see it in the app.\nFor the list to send the hotel, open **Reports**, **Room enquiry log**.`,
    `1. Abantu bahitamo ubwoko, hanyuma bakihitiramo nimero y’icyumba.\n2. Muri **Ahantu**, **Ibyumba**, kanda **Hindura** ushyireho ibiciro, umubare w’ibyumba bya buri bwoko n’umubare wose. Gufata birahagarara byose bimaze gufatwa.\n3. Ubwoko budafite igiciro ntibufatwa. Kongeraho icyumba, kanda **Ongeraho**, uhitemo ubwoko, wandike nimero.\n4. Hari abafashe icyumba nimero zitarashyirwamo. Muri **Byishyuwe, bitegereje nimero y’icyumba**, ha buri wese icyumba cye. Akibona muri porogaramu.\nUrutonde rwo koherereza hoteli ruri muri **Raporo**.`] },
  { who: 'admin', q: [`Menu and food that runs out`, `Amafunguro n’ayashize`], a: [
    `Guests only read the menu and pay the hotel. In **Menu**, set the prices. When something runs out, turn it off. Guests see the change within seconds. Each item belongs to a section, which sets where and when it is served. If one choice of the main dish runs out, such as fish, open the item and take it out of **Choices**.\nTo sell food in the app again, turn on **Sell food in the app** in **Settings**. Guests then pay first, and volunteers tick each paid order in **Give out food**.`,
    `Abashyitsi basoma urutonde gusa, bakishyura hoteli. Muri **Amafunguro**, shyiraho ibiciro. Iyo kimwe gishize, kizimye. Abantu babibona mu masegonda make. Buri funguro riri mu gice kigena aho ritangirwa n’amasaha. Iyo hashize kimwe mu ifunguro nyamukuru, nk’ifi, rifungure ugikure mu **Mahitamo**.\nKongera kugurisha amafunguro muri porogaramu, fungura **Kugurisha amafunguro muri porogaramu** muri **Igenamiterere**. Icyo gihe abashyitsi babanza kwishyura, abakorerabushake bagatanga komande zishyuwe muri **Gutanga amafunguro**.`] },
  { who: 'admin', q: [`Give someone access`, `Guha umuntu uburenganzira`], a: [
    `1. Open **Manage**, **Team**, tap **Give someone access**.\n2. Choose the role and the shifts. Everyone works shifts, admins too.\n3. Keep the password or type your own, then send the message on WhatsApp. They sign in with their phone number and that password.`,
    `1. Fungura **Gucunga**, **Itsinda**, ukande **Ha umuntu uburenganzira**.\n2. Hitamo uruhare n’amasaha. Buri wese akora mu masaha, n’abayobozi.\n3. Rekeraho ijambo ry’ibanga cyangwa wandike irindi, hanyuma wohereze ubutumwa kuri WhatsApp. Yinjiza nimero ye n’iryo jambo ry’ibanga.`] },
  { who: 'admin', q: [`One login for the deacons`, `Konti imwe y’abadiyakoni`], a: [
    `1. Open **Manage**, **Team**, tap **Shared login for deacons**.\n2. Keep the username and password or type your own, tap **Give access**, then send the message to the group on WhatsApp.\nMany phones can use it at once. It opens pastor requests only, with names, phone numbers, topics and notes. If it leaks, open it in **Team**, tap **Give a new password**, then **Save**: every phone is signed out.`,
    `1. Fungura **Gucunga**, **Itsinda**, ukande **Konti abadiyakoni basangiye**.\n2. Rekeraho izina n’ijambo ry’ibanga cyangwa wandike ibindi, ukande **Tanga uburenganzira**, hanyuma wohereze ubutumwa mu itsinda kuri WhatsApp.\nTelefoni nyinshi ziyikoresha icyarimwe. Ifungura ubusabe bw’abapasiteri gusa, n’amazina, nimero, ingingo n’ibyanditswe. Niba imenyekanye ahandi, yifungure muri **Itsinda**, ukande **Tanga ijambo ry’ibanga rishya**, hanyuma **Bika**: telefoni zose zirasohoka.`] },
  { who: 'admin', q: [`Who can do what?`, `Ni nde ukora iki?`], a: [
    `**Volunteer**: check bookings in and book for people.\n**Desk and cashier**: bookings, orders, payments and reports.\n**Hotel**: rooms only. Room payments, room numbers and check-in. Sees no church money, other guests or pastor requests.\n**Pastor**: pastoral requests.\n**Deacons and pastors** (shared login): pastoral requests, and who goes to each.\n**Admin**: everything.\nOne person can have several roles. Give only what they need.`,
    `**Umukorerabushake**: kwakira abafashe imyanya no gufatira abandi.\n**Ibiro n’umubitsi**: abafashe imyanya, komande, ubwishyu na raporo.\n**Hoteli**: ibyumba gusa. Ubwishyu bw’ibyumba, nimero zabyo no kwakira abashyitsi. Ntibona amafaranga y’itorero, abandi bashyitsi cyangwa ubusabe bw’abapasiteri.\n**Pasiteri**: ubusabe bwo kuganira.\n**Abadiyakoni n’abapasiteri** (konti basangiye): ubusabe bwo kuganira n’ugiye kuri buri wese.\n**Umuyobozi**: byose.\nUmuntu umwe ashobora kugira inshingano nyinshi. Muhe izo akeneye gusa.`] },
  { who: 'admin', q: [`Practise, then clear the test data`, `Kugerageza, hanyuma gusiba ibyo kugerageza`], a: [
    `To practise, set **First day** in **Settings** to today, try everything with a real phone, then set the real date back. Then, in **Settings**, open **Clear test data**, tick **Everything**, type DELETE and confirm. The team, places, menu and settings stay. It can’t be undone, and it is closed once the event starts.`,
    `Kugira ngo ugerageze, shyira **Umunsi wa mbere** muri **Igenamiterere** ku munsi w’uyu munsi, ugerageze byose na telefoni nyayo, hanyuma usubizeho itariki nyayo. Nyuma muri **Igenamiterere** fungura **Siba ibyo kugerageza**, uhitemo **Byose**, wandike DELETE wemeze. Itsinda, ahantu, amafunguro n’igenamiterere birasigara. Ntibisubizwa, kandi birafungwa igikorwa gitangiye.`] },
  { who: 'admin', q: [`Change the MoMo code people dial`, `Guhindura kode ya MoMo abantu bakanda`], a: [
    `In **Settings**, **What phones dial** holds the code. {code} becomes the church’s MoMo code and {amount} the price. If dialling with the amount fails on a test payment, remove *{amount} and guests type the amount themselves.`,
    `Muri **Igenamiterere**, **Ibyo telefoni ikanda** ni ho kode iri. {code} isimburwa na kode ya MoMo y’itorero, {amount} igasimburwa n’igiciro. Niba gukanda hamwe n’amafaranga binaniye mu igerageza, siba *{amount}, abantu bakajya bandika amafaranga ubwabo.`] },
  { who: 'admin', q: [`Take money out of Paypack`, `Kubikuza amafaranga kuri Paypack`], a: [
    `In **Payments**, tap **Withdraw**. Type the MoMo number and the amount, check them, then type your password for this app. Only admins can do this, and the list shows who sent what. **Look in Paypack** means the answer got lost: check there before you send it again.`,
    `Muri **Ubwishyu**, kanda **Bikuza**. Andika nimero ya MoMo n’amafaranga, ubirebe neza, hanyuma wandike ijambo ry’ibanga ryawe ry’iyi porogaramu. Abayobozi bonyine ni bo babikora, kandi urutonde rwerekana uwohereje n’ibyo yohereje. **Reba muri Paypack** bivuze ko igisubizo cyabuze: banza urebeyo mbere yo kongera kohereza.`] },
  { who: 'admin', q: [`During the event`, `Igikorwa kiri kuba`], a: [
    `**Home** shows what needs you, the totals, and every tent and room. Tap a free one to book it, or a booked one to see who has it. **Send a message** from **Home**, to everyone or to one place, for a set time. In **Payments**, an order nobody takes: open it and give it to a volunteer. **Needs help**: move it to another place of the same kind. To give money back, open the order and tap **Refund**. It opens the place for others.`,
    `**Ahabanza** herekana ibigukeneye, imibare, n’amahema n’ibyumba byose. Kanda ahari ubusa uhafate, cyangwa ahafashwe urebe uwahafashe. **Ohereza ubutumwa** uhereye **Ahabanza**, ku bantu bose cyangwa ahantu hamwe, mu gihe runaka. Muri **Ubwishyu**, komande nta wayifashe: yifungure uyihe umukorerabushake. **Ikeneye ubufasha**: yimurire ahandi hameze kimwe. Gusubiza amafaranga, fungura komande ukande **Subiza**. Umwanya uhita ufungurirwa abandi.`] },
  { who: 'admin', q: [`Pastoral care as an admin`, `Kwita ku bantu ku muyobozi`], a: [
    `Open **Manage**, **Pastor requests**. You see who asked, their phone number, what it is about and the pastor they asked for. Call if you need to, then tap **Say who is going** and choose a pastor, or **Someone else** and write the name. The guest sees who is coming. Keep what you read there private.`,
    `Fungura **Gucunga**, **Abasaba pasiteri**. Ubona uwabisabye, nimero ye, icyo ashaka kuvugaho na pasiteri yasabye. Muhamagare niba ari ngombwa, hanyuma ukande **Vuga ugiye kujyayo**, uhitemo pasiteri, cyangwa **Undi muntu** wandike izina. Umushyitsi abona ugiye kuza. Ibyo usoma aho bigire ibanga.`] },
  { who: 'admin', q: [`Delete something`, `Gusiba ikintu`], a: [
    `Open the order or person and tap **Delete** or **Remove**. Deleting a person deletes their orders and payments too.`,
    `Fungura komande cyangwa umuntu, ukande **Siba** cyangwa **Kuraho**. Gusiba umuntu bisiba na komande n’ubwishyu bwe.`] },
  { who: 'admin', q: [`A team link doesn’t open, or a phone is lost`, `Link y’itsinda idafunguka, cyangwa telefoni yatakaye`], a: [
    `Open the person in **Team**, tap **Give a new password**, then **Save**. Send it to them. The old password stops and their old phone is signed out, so do the same for a lost or stolen phone. To stop someone completely, turn **Access** off. The last admin can’t be removed.`,
    `Fungura uwo muntu muri **Itsinda**, ukande **Tanga ijambo ry’ibanga rishya**, hanyuma **Bika**. Rimwoherereze. Irya kera rirahagarara na telefoni ye ya kera igasohoka, bityo ubigenze utyo no kuri telefoni yatakaye cyangwa yibwe. Guhagarika umuntu burundu, zimya **Uburenganzira**. Umuyobozi wa nyuma ntashobora gukurwamo.`] },
  { who: 'admin', q: [`Something looks wrong`, `Hari ikitagenda`], a: [
    `**No internet on one phone**: it’s that phone; work waits and sends later.\n**No internet on every phone**: open /api/health on the app’s address. If it doesn’t say ok, call whoever runs the server.\n**Too many tries**: wait 10 minutes.\n**The whole app is down**: write orders on paper with name, place and amount, and add them later under **Guests**.`,
    `**Nta interineti kuri telefoni imwe**: ni iyo telefoni; ibyakozwe birategereza bikoherezwa nyuma.\n**Nta interineti kuri telefoni zose**: fungura /api/health kuri aderesi ya porogaramu. Niba itanditse ok, hamagara ushinzwe seriveri.\n**Wagerageje kenshi**: tegereza iminota 10.\n**Porogaramu yose yahagaze**: andika komande ku rupapuro, izina, ahantu n’amafaranga, uzazongeremo nyuma muri **Abashyitsi**.`] },
  { who: 'admin', q: [`After the event`, `Igikorwa kirangiye`], a: [
    `1. For the church leaders: **Reports**, **Report for church leaders**, then **Print or save as PDF**. It shows the money by MoMo code, app and cash, with Paypack’s exact charges, and no names. Read the yellow box first; it is not printed.\n2. Download the other reports and keep them private; they hold names and phone numbers.\n3. Ask whoever runs the server for a last backup, then to delete guest data.`,
    `1. Raporo y’abayobozi b’itorero: **Raporo**, **Raporo y’abayobozi b’itorero**, hanyuma **Capa cyangwa ubike nka PDF**. Yerekana amafaranga yishyuwe kuri kode, muri porogaramu no mu ntoki, n’ikiguzi nyacyo cya Paypack, nta mazina. Banza usome agasanduku k’umuhondo; ntigacapwa.\n2. Kuramo izindi raporo, uzibike ahantu h’ibanga; ziriho amazina na nimero.\n3. Saba ushinzwe seriveri kubika kopi ya nyuma, hanyuma gusiba amakuru y’abitabiriye.`] },
];

const bold = (text: string) => text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

function Answer({ text }: { text: string }) {
  const lines = text.split('\n');
  const steps = lines.filter((line) => /^\d+\. /.test(line));
  const rest = lines.filter((line) => !/^\d+\. /.test(line));
  return (
    <div class="stack">
      {steps.length > 0 && <ol>{steps.map((line) => <li key={line}>{bold(line.replace(/^\d+\. /, ''))}</li>)}</ol>}
      {rest.map((line) => <p key={line}>{bold(line)}</p>)}
    </div>
  );
}

export function Guide({ roles }: { roles: Role[] }) {
  const has = (who: Who) => roles.some((role) => role === who);
  const mine = WHO.filter((w) => w.value === 'guest' || has('admin') || has(w.value));
  const [who, setWho] = useState<Who>(WHO.find((w) => has(w.value))?.value ?? 'guest');
  const [find, setFind] = useState('');
  const i = lang() === 'rw' ? 1 : 0;
  const words = find.trim().toLowerCase();
  const shown = TOPICS.filter((x) => (words ? mine.some((w) => w.value === x.who) && `${x.q[i]} ${x.a[i]}`.toLowerCase().includes(words) : x.who === who));
  return (
    <div class="stack guide">
      <label class="search"><span class="sr">{t('Search the help')}</span><Icon name="search" />
        <input type="search" placeholder={t('Search the help')} value={find} onInput={(e) => setFind(e.currentTarget.value)} /></label>
      {mine.length > 1 && !words && <Chips label={t('Help for')} options={mine.map((w) => ({ value: w.value, label: t(w.label) }))} value={who} onPick={setWho} />}
      {shown.length ? <div class="faq">{shown.map((x) => <details key={x.who + x.q[0]}><summary>{x.q[i]}</summary><Answer text={x.a[i]} /></details>)}</div>
        : <Empty icon="search" title={t('Nothing matches.')} text={t('Ask at the information desk, at the entrance')} />}
      <p class="muted">{t('Still stuck? Ask at the information desk.')}</p>
    </div>
  );
}

export function HelpPage() {
  return (
    <>
      <Head title={t('How to use this app')} color="blue" />
      <main class="body"><Guide roles={[]} /></main>
    </>
  );
}
