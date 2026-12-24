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
  { value: 'care', label: 'Pastors' },
  { value: 'admin', label: 'Admins' },
];

const JOIN: [string, string] = [
  `Open the link an admin sent you and type the 6-number PIN that came with it. You do this once, within 7 days, on the phone you will use. If the link doesn’t open, ask an admin for a new one.`,
  `Fungura link umuyobozi yakoherereje, wandike PIN y’imibare 6 yaje na yo. Ubikora rimwe, mu minsi 7, kuri telefoni uzakoresha. Niba link idafunguka, saba umuyobozi indi nshya.`,
];

const TOPICS: Topic[] = [
  { who: 'guest', q: [`What can I do in this app?`, `Iyi porogaramu inkorera iki?`], a: [
    `Get your pass, book a tent, umbrella or room, order food, and ask to talk to a pastor. There is no account and no password: the app remembers you on this phone.`,
    `Kubona ikarita yawe, gufata ihema, umutaka cyangwa icyumba, gutumiza amafunguro no gusaba kuganira na pasiteri. Nta konti, nta jambo ry’ibanga: porogaramu ikwibuka kuri iyi telefoni.`] },
  { who: 'guest', q: [`How do I get my pass?`, `Nabona nte ikarita yanjye?`], a: [
    `Scan the QR code on a sign, or open the address you were given. Answer the questions one at a time. The last one offers a tent or umbrella, which you can skip. At the end you get your pass, with a QR code and a 5-letter code.`,
    `Sikana kode ya QR iri ku cyapa, cyangwa ufungure aderesi baguhaye. Subiza ibibazo kimwe kimwe. Icya nyuma ni icy’ihema cyangwa umutaka; ushobora kugisimbuka. Urangije ubona ikarita yawe iriho QR na kode y’inyuguti 5.`] },
  { who: 'guest', q: [`How do I keep my pass?`, `Nabika nte ikarita yanjye?`], a: [
    `Open **My pass** and tap **Save as PDF**, or take a screenshot. Show it when you arrive. No smartphone? The information desk can print one.`,
    `Fungura **Ikarita yanjye**, ukande **Bika nka PDF**, cyangwa ufate ifoto ya ekara. Uyerekana uhageze. Nta telefoni igezweho ufite? Ku biro by’amakuru bayigucapira.`] },
  { who: 'guest', q: [`When can I book or order?`, `Nafata cyangwa natumiza ryari?`], a: [
    `Tents, umbrellas and rooms: any time, even before the event. Food: only while the event is on. A pastor: while the event is on, or tick the box when you register and one will call you. The home page shows when they open.`,
    `Amahema, imitaka n’ibyumba: igihe cyose, na mbere y’igikorwa. Amafunguro: igikorwa kiri kuba gusa. Pasiteri: igikorwa kiri kuba, cyangwa ubihitemo wiyandikisha azaguhamagare. Urupapuro rw’ibanze rukwereka igihe bifungurwa.`] },
  { who: 'guest', q: [`How do I book a tent, umbrella or room?`, `Nafata nte ihema, umutaka cyangwa icyumba?`], a: [
    `1. On the home page tap **Book a tent or umbrella** or **Get a room**.\n2. Choose the day and the time.\n3. Tap every place you need, up to 10. Places that are taken are hidden. Grey ones marked **Morning only** or **Afternoon only** are free for that half; change the time to pick them. For a room, choose the type and how many; the hotel gives the number later and it shows in the app.\n4. Tap the yellow bar at the bottom, check, then book.\n5. Pay. The place is held for a few minutes, and the screen shows how many are left.`,
    `1. Ku rupapuro rw’ibanze kanda **Ihema cyangwa umutaka** cyangwa **Fata icyumba**.\n2. Hitamo umunsi n’isaha.\n3. Kanda ahantu hose ukeneye, kugeza ku 10. Ahafashwe ntihagaragara. **Mu gitondo gusa** cyangwa **Nyuma ya saa sita gusa** bivuga ko ari icyo gice gisigaye; hindura isaha ubone kuhafata. Ku cyumba, hitamo ubwoko n’umubare; nimero yacyo itangwa na hoteli nyuma, ikagaragara muri porogaramu.\n4. Kanda umurongo w’umuhondo wo hasi, ugenzure, hanyuma ufate.\n5. Ishyura. Umwanya ubikwa iminota mike, ekara ikakwereka isigaye.`] },
  { who: 'guest', q: [`How do I order food?`, `Natumiza nte amafunguro?`], a: [
    `1. Tap **Order food**.\n2. Choose where you are: the code on the nearest sign, such as T07.\n3. Add what you want, then pay.\n4. Stay near that place. A volunteer brings it. When it arrives, tap **I received it**.`,
    `1. Kanda **Tumiza amafunguro**.\n2. Hitamo aho uri: kode iri ku cyapa kiri hafi, nka T07.\n3. Ongeramo ibyo ushaka, hanyuma wishyure.\n4. Guma hafi y’aho hantu. Umukorerabushake arabikuzanira. Nibikugeraho, kanda **Nabibonye**.`] },
  { who: 'guest', q: [`How do I pay with MoMo?`, `Nishyura nte na MoMo?`], a: [
    `1. Tap **Pay ... with MoMo**. The amount is already filled in.\n2. Check that the name is the church’s name shown on the screen, then type your PIN.\n3. Come back to the app. Paste the whole MoMo message and tap **Send my proof**.\n4. Someone checks it. The order changes to paid by itself.\nIf nothing opens on an iPhone, tap **Copy the MoMo code**, paste it in the Phone app and call. Can’t copy the message? Open **Can’t copy the message?**, type the transaction ID and add a screenshot.`,
    `1. Kanda **Ishyura ... na MoMo**. Amafaranga aba yamaze kwandikwamo.\n2. Reba ko izina ari iry’itorero ryanditse kuri ekara, hanyuma wandike PIN yawe.\n3. Garuka muri porogaramu. Shyiramo ubutumwa bwa MoMo bwose, ukande **Ohereza icyemezo**.\n4. Hari ubigenzura. Komande ihinduka iyishyuwe ubwayo.\nNiba nta cyafungutse kuri iPhone, kanda **Kopora kode ya MoMo**, uyishyire aho bahamagarira, uhamagare. Ntushobora gukopora ubutumwa? Fungura **Ntushobora gukopora ubutumwa?**, wandike umubare w’igikorwa, wongereho ifoto ya ekara.`] },
  { who: 'guest', q: [`The time ran out before I paid`, `Igihe cyarangiye ntarishyura`], a: [
    `Tap **Choose again**. If you already sent the money, send the proof on the same page. Your place comes back if it is still free. If it isn’t, the information desk helps you.`,
    `Kanda **Ongera uhitemo**. Niba waramaze kohereza amafaranga, ohereza icyemezo kuri urwo rupapuro. Umwanya wawe ugaruka niba ukiri ubusa. Niba atari ko bimeze, ku biro by’amakuru baragufasha.`] },
  { who: 'guest', q: [`How do I talk to a pastor?`, `Naganira nte na pasiteri?`], a: [
    `Tap **Talk to a pastor**. Say where you are and when, then choose a pastor or **Anyone**, which is usually faster. It is free, and only the pastors can read what you write. The screen tells you who is coming.`,
    `Kanda **Ganira na pasiteri**. Vuga aho uri n’igihe, hanyuma uhitemo pasiteri cyangwa **Uwo ari we wese**, akenshi ni we wihuta. Ni ubuntu, kandi abapasiteri ni bo bonyine basoma ibyo wanditse. Ekara ikubwira ugiye kuza.`] },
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
    `**My shift** shows when you serve and what needs you now. Open **Deliver** and tap **Turn on sound** so new orders ring. New orders show only during your shift.`,
    `**Amasaha yanjye** ikwereka igihe ukora n’ibigukeneye ubu. Fungura **Gushyikiriza**, ukande **Fungura ijwi** kugira ngo komande nshya zivuge. Komande nshya zigaragara mu masaha yawe gusa.`] },
  { who: 'usher', q: [`How do I deliver food?`, `Nshyikiriza nte amafunguro?`], a: [
    `1. A new order rings. The oldest is at the top, marked **Late** after 15 minutes.\n2. Tap **I’ll take it** and collect the food from the hotel kitchen.\n3. Tap **I have the food, going now**. The big code, such as T07, is where to go. Tap it for the map.\n4. Can’t find them? Tap the phone number to call.\n5. Hand it over, tap **Delivered**, then **Yes, delivered**.\nTook one by mistake? Tap **I can’t take it** before you collect the food.`,
    `1. Komande nshya iravuga. Imaze igihe kinini iba hejuru, ikandikwaho **Byatinze** nyuma y’iminota 15.\n2. Kanda **Ndayijyana**, ufate amafunguro mu gikoni cya hoteli.\n3. Kanda **Mfite amafunguro, ndagiye**. Kode nini, nka T07, ni yo ujyaho. Yikandeho urebe ikarita.\n4. Ntumubona? Kanda nimero ya telefoni umuhamagare.\n5. Muhe amafunguro, ukande **Byashyikirijwe**, hanyuma **Yego, byashyikirijwe**.\nWayifashe wibeshye? Kanda **Sinshobora kuyijyana** utarafata amafunguro.`] },
  { who: 'usher', q: [`How do I check someone in?`, `Nakira nte uhageze?`], a: [
    `Tap the yellow QR button at the top, or open **Guests** and tap **Scan a pass**, or search their name or code. Tap **They’re here** when they come in and **They’re leaving** when they go. For a tent or room, tap **Check in**, then **Leaving** when they go.`,
    `Kanda akabuto k’umuhondo ka QR hejuru, cyangwa ufungure **Abitabiriye** ukande **Sikana ikarita**, cyangwa ushake izina cyangwa kode. Kanda **Yahageze** yinjiye, na **Aragiye** asohotse. Ku ihema cyangwa icyumba, kanda **Yinjiye**, hanyuma **Aragiye** agiye.`] },
  { who: 'usher', q: [`Someone has no phone`, `Umuntu adafite telefoni`], a: [
    `1. Open **Guests**, tap **Add a person** and write their name.\n2. Tap **Order or book for them**. A yellow bar shows who you are helping.\n3. Tap **Done** in the yellow bar when you finish, or the next order goes to the wrong person.`,
    `1. Fungura **Abitabiriye**, ukande **Ongeraho umuntu**, wandike izina rye.\n2. Kanda **Mutumirize cyangwa umufatire umwanya**. Umurongo w’umuhondo ukwereka uwo ufasha.\n3. Nurangiza kanda **Byarangiye** kuri uwo murongo, naho ubundi komande ikurikira yajya ku wundi.`] },
  { who: 'usher', q: [`Someone lost something or has a question`, `Umuntu yataye ikintu cyangwa afite ikibazo`], a: [
    `Write it in the **Desk log**. The whole team sees it. Turn on **Returned** when the owner collects the item.`,
    `Byandike mu **Gitabo cy’ibiro**. Itsinda ryose rirabibona. Fungura **Byasubijwe** igihe nyirabyo abifashe.`] },
  { who: 'usher', q: [`What can’t I see or do?`, `Ni iki ntabona cyangwa ntakora?`], a: [
    `Guests’ phone numbers, payments and what people write to pastors. Never take cash and never ask for a MoMo PIN: send people to the information desk.`,
    `Nimero za telefoni z’abitabiriye, ubwishyu n’ibyo abantu bandikira abapasiteri. Ntukakire amafaranga mu ntoki kandi ntuzigere usaba PIN ya MoMo: ohereza abantu ku biro by’amakuru.`] },
  { who: 'usher', q: [`No internet, or I lost my phone`, `Nta interineti, cyangwa nataye telefoni`], a: [
    `No internet: keep working. The top bar shows what is waiting, and it sends by itself. Lost phone: tell an admin at once. They turn off your access and send a new link.`,
    `Nta interineti: komeza ukore. Hejuru herekana ibitegereje, bikiyohereza. Wataye telefoni: bwira umuyobozi ako kanya. Afunga uburenganzira bwawe akakoherereza link nshya.`] },

  { who: 'money', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'money', q: [`Check payments the quick way`, `Kugenzura ubwishyu vuba`], a: [
    `1. On the church phone, copy the "You have received" messages.\n2. Open **Payments**, tap **Paste MoMo messages**, paste them all and tap **Check them**.\n3. Orders with the same transaction ID are approved at once. Pasting a message twice does no harm.`,
    `1. Kuri telefoni y’itorero, kopora ubutumwa bw’amafaranga yinjiye.\n2. Fungura **Ubwishyu**, ukande **Shyiramo ubutumwa bwa MoMo**, ubushyiremo bwose, ukande **Bigenzure**.\n3. Komande zifite umubare w’igikorwa umwe zihita zemezwa. Gushyiramo ubutumwa kabiri nta cyo bitwara.`] },
  { who: 'money', q: [`Check payments one by one`, `Kugenzura ubwishyu bumwe bumwe`], a: [
    `1. Open **Payments**. The oldest is first under **To check**.\n2. Compare the amount and transaction ID with the message on the church phone. A screenshot alone proves nothing.\n3. Tap **Approve**. If a different amount came, tap **A different amount came** and write what arrived.\n4. If nothing came, tap **Reject** and choose why. The guest sees the reason and can send it again.`,
    `1. Fungura **Ubwishyu**. Ubumaze igihe ni bwo bubanza muri **Ibyo kugenzura**.\n2. Gereranya amafaranga n’umubare w’igikorwa n’ubutumwa buri kuri telefoni y’itorero. Ifoto yonyine ntihagije.\n3. Kanda **Emeza**. Niba haje andi mafaranga, kanda **Haje andi mafaranga** wandike ayaje.\n4. Niba nta yaje, kanda **Anga** uhitemo impamvu. Uwishyuye arayibona, akongera kohereza.`] },
  { who: 'money', q: [`I approved by mistake`, `Nemeje nibeshye`], a: [
    `Open the payment, tap **This was approved by mistake**, then **Yes, undo it**. This no longer works once the food is taken or the guest has checked in.`,
    `Fungura ubwo bwishyu, ukande **Byemejwe ku bw’ikosa**, hanyuma **Yego, bisubize uko byari**. Ntibishoboka iyo amafunguro yafashwe cyangwa umuntu yinjiye.`] },
  { who: 'money', q: [`Cash, and money without an order`, `Amafaranga mu ntoki, n’adafite komande`], a: [
    `Cash: open the order in **Orders**, count the money, then tap **Received ... in cash**. Money that matches nothing is under **Payments**, **Without an order**. Tap **Attach to an order** if you find whose it is. Otherwise leave it; it may be a gift.`,
    `Mu ntoki: fungura komande muri **Komande**, ubare amafaranga, ukande **Nakiriye ... mu ntoki**. Amafaranga adahuye n’ikintu ari muri **Ubwishyu**, **Adafite komande**. Kanda **Huza na komande** niba umenye nyirayo. Bitabaye ibyo yareke; ashobora kuba ari ituro.`] },
  { who: 'money', q: [`Part paid, extra money and refunds`, `Abishyuye igice, amafaranga arenzeho no gusubiza`], a: [
    `Under **Payments**, **Part paid** lists people who sent less than the price. Their place stays held, so call them, or cancel the order. **To give back** lists extra money and money for cancelled orders. Give the money back first, then open the order and tap **Given back in cash** or **Sent back by MoMo**.`,
    `Muri **Ubwishyu**, **Hishyuwe igice** hariho abohereje make ku giciro. Umwanya wabo ugumaho, bahamagare cyangwa uhagarike komande. **Ayo gusubiza** hariho amafaranga arenzeho n’aya komande zahagaritswe. Banza uyasubize, hanyuma ufungure komande ukande **Yasubijwe mu ntoki** cyangwa **Yasubijwe kuri MoMo**.`] },
  { who: 'money', q: [`Walk-ins and lost codes`, `Abaje batiyandikishije n’abataye kode`], a: [
    `Walk-in: **Guests**, **Add a person**, then **Order or book for them**, and **Done** when you finish. **Print their pass** gives them a paper one. Lost code: find them by name in **Guests**, and ask for something only they know, such as their phone number, before you read the code out.`,
    `Uje atiyandikishije: **Abitabiriye**, **Ongeraho umuntu**, hanyuma **Mutumirize cyangwa umufatire umwanya**, na **Byarangiye** urangije. **Capisha pasi ye** imuha iyo ku rupapuro. Uwataye kode: mushake ku izina muri **Abitabiriye**, umubaze ikintu azi wenyine, nka nimero ye, mbere yo kumubwira kode.`] },
  { who: 'money', q: [`An order says Needs help`, `Komande yanditseho Ikeneye ubufasha`], a: [
    `The guest paid late and someone else took the place. Only an admin can move the order to another place of the same kind.`,
    `Uwishyuye yatinze, undi afata umwanya. Umuyobozi wenyine ni we uyimurira ahandi hameze kimwe.`] },
  { who: 'money', q: [`End of my shift`, `Ndangije amasaha yanjye`], a: [
    `Open **Reports**, then **Payments**, and compare the totals with the church phone and the cash box. Never share screenshots of the team screens: they show names and phone numbers.`,
    `Fungura **Raporo**, hanyuma **Ubwishyu**, ugereranye n’ibiri kuri telefoni y’itorero n’ibiri mu isanduku. Ntugasangize abandi amafoto y’ekara z’itsinda: ziriho amazina na nimero.`] },

  { who: 'care', q: [`How do I join the team?`, `Ninjira nte mu itsinda?`], a: JOIN },
  { who: 'care', q: [`How do I meet someone?`, `Nahura nte n’umuntu?`], a: [
    `1. Open **Pastoral care**. New requests appear by themselves, with the place, the time and what it is about.\n2. Tap **I’ll go**, check the time and place, then **Tell them I’m coming**.\n3. Plans changed? **Change time**. Can’t go? **I can’t go**, and it returns to the other pastors.\n4. Afterwards tap **We’ve met**, then **Close** when nothing is left to follow up.\n**Asked while registering** means they have no place yet: call them, then tap **I’ll go** and write the time and place you agreed.`,
    `1. Fungura **Kwita ku bantu**. Ubusabe bushya buza ubwabwo, buriho aho ari, igihe n’icyo ashaka kuvugaho.\n2. Kanda **Ndajyayo**, urebe isaha n’ahantu, hanyuma **Mubwire ko nje**.\n3. Byahindutse? **Hindura isaha**. Ntushobora kujyayo? **Sinshobora kujyayo**, busubire ku bandi bapasiteri.\n4. Nyuma kanda **Twahuye**, hanyuma **Funga** igihe nta kindi gisigaye.\n**Yabisabye yiyandikisha** bivuga ko nta hantu aratanga: muhamagare, hanyuma ukande **Ndajyayo** wandike isaha n’ahantu mwumvikanye.`] },
  { who: 'care', q: [`Someone asked for me by name`, `Umuntu yansabye ku izina`], a: [
    `Those requests come to you alone. If you can’t go, tap **Pass to another pastor** so they aren’t left waiting.`,
    `Ubwo busabe bugera kuri wowe wenyine. Niba utabishoboye, kanda **Bihe undi mupasiteri** kugira ngo badakomeza gutegereza.`] },
  { who: 'care', q: [`Who sees what people write?`, `Ni nde ubona ibyo abantu banditse?`], a: [
    `Pastors see waiting requests with the name, phone, topic and note. Once you take one, the others no longer see it. Admins see only that a request exists. **Insights** shows totals, never names. Lock your phone, take no screenshots, and if someone may be in danger, stay with them and call for help first.`,
    `Abapasiteri babona ubusabe butegereje, izina, telefoni, icyo ari cyo n’ibyo yanditse. Iyo umaze kubufata, abandi ntibongera kububona. Abayobozi babona gusa ko buhari. **Imibare** yerekana imibare gusa, nta mazina. Shyira urufunguzo kuri telefoni, ntufate amafoto ya ekara, kandi niba umuntu ari mu kaga, gumana na we ubanze uhamagare ubufasha.`] },

  { who: 'admin', q: [`Checklist before the event`, `Ibyo gukora mbere y’igikorwa`], a: [
    `1. **Event**: dates, times, MoMo code, account name, help phone. Send one small real payment to be sure it works.\n2. **Locations**: under **Rooms** check the types, prices and how many; write a direction for every place; add the site map.\n3. **Menu**: check prices.\n4. **Team**: give everyone access, with their shifts. Make a second admin.\n5. **Print QR signs** once the final web address is live.\n6. Practise with a real phone, then **Clear test data**.`,
    `1. **Igikorwa**: amatariki, amasaha, kode ya MoMo, izina rya konti, telefoni y’ubufasha. Ohereza amafaranga make nyayo urebe ko bikora.\n2. **Ahantu**: muri **Ibyumba** genzura ubwoko, ibiciro n’umubare; andika uko bagera kuri buri hantu; shyiraho ikarita y’aho.\n3. **Amafunguro**: genzura ibiciro.\n4. **Itsinda**: ha buri wese uburenganzira n’amasaha ye. Shyiraho undi muyobozi wa kabiri.\n5. **Capa ibyapa bya QR** aderesi nyayo imaze gukora.\n6. Gerageza na telefoni nyayo, hanyuma **Siba ibyo kugerageza**.`] },
  { who: 'admin', q: [`Add tents, umbrellas and halls`, `Kongeramo amahema, imitaka n’ibyumba binini`], a: [
    `Open **Locations**, choose the kind, then **Add**. For a row, give the first code and how many, such as T21 and 5. Write the price and a short direction. **Add a map** puts the site map on guests’ phones.`,
    `Fungura **Ahantu**, hitamo ubwoko, hanyuma **Ongeraho**. Ku byinshi icyarimwe, tanga kode ya mbere n’umubare, nka T21 na 5. Andika igiciro n’uko bahagera. **Shyiraho ikarita** ishyira ikarita y’aho kuri telefoni z’abantu.`] },
  { who: 'admin', q: [`Hotel rooms and room numbers`, `Ibyumba bya hoteli na nimero zabyo`], a: [
    `1. Guests book and pay for a room by type: single, twin or triple.\n2. In **Locations**, **Rooms**, tap **Change** to set the prices, how many rooms there are of each type, and the total. Booking stops when they are taken.\n3. When the hotel gives the numbers, tap **Add**, choose the type and write the number, such as R101.\n4. Under **Paid, waiting for a room number**, give each guest their room. They see it in the app.\nFor the list to send the hotel, open **Reports**, **Room enquiry log**.`,
    `1. Abantu bafata icyumba bakishyura bahisemo ubwoko: umuntu umwe, babiri cyangwa batatu.\n2. Muri **Ahantu**, **Ibyumba**, kanda **Hindura** ushyireho ibiciro, umubare w’ibyumba bya buri bwoko n’umubare wose. Gufata birahagarara byose bimaze gufatwa.\n3. Hoteli imaze gutanga nimero, kanda **Ongeraho**, uhitemo ubwoko, wandike nimero, nka R101.\n4. Muri **Byishyuwe, bitegereje nimero y’icyumba**, ha buri wese icyumba cye. Akibona muri porogaramu.\nUrutonde rwo koherereza hoteli ruri muri **Raporo**.`] },
  { who: 'admin', q: [`Menu and food that runs out`, `Amafunguro n’ayashize`], a: [
    `In **Menu**, set prices and a stock number only for food that can run out. When something runs out, turn it off. Guests see the change within seconds.`,
    `Muri **Amafunguro**, shyiraho ibiciro, n’umubare w’ibihari ku biribwa bishobora gushira gusa. Iyo kimwe gishize, kizimye. Abantu babibona mu masegonda make.`] },
  { who: 'admin', q: [`Give someone access`, `Guha umuntu uburenganzira`], a: [
    `1. Open **Team**, tap **Give someone access**.\n2. Choose the role and the shifts. Everyone works shifts, admins too.\n3. Send the message on WhatsApp. It holds a link and a PIN that work once, within 7 days.\n**Shifts** on the same page shows who serves when, and which shift still needs someone.`,
    `1. Fungura **Itsinda**, ukande **Ha umuntu uburenganzira**.\n2. Hitamo uruhare n’amasaha. Buri wese akora mu masaha, n’abayobozi.\n3. Ohereza ubutumwa kuri WhatsApp. Burimo link na PIN bikora rimwe, mu minsi 7.\n**Amasaha** kuri urwo rupapuro yerekana ukora ryari, n’amasaha agikeneye umuntu.`] },
  { who: 'admin', q: [`Who can do what?`, `Ni nde ukora iki?`], a: [
    `**Volunteer**: deliver food, check people in, add people and order for them, desk log.\n**Desk and cashier**: the same except delivering, plus payments, orders and reports.\n**Pastor**: pastoral requests and their insights.\n**Admin**: everything, except reading what a pastoral request says.\nOne person can have several roles. Give only what they need.`,
    `**Umukorerabushake**: gushyikiriza amafunguro, kwakira abahageze, kongeramo abantu no kubatumiriza, igitabo cy’ibiro.\n**Ibiro n’umubitsi**: ibyo byose uretse gushyikiriza, wongeyeho ubwishyu, komande na raporo.\n**Pasiteri**: ubusabe bwo kuganira n’imibare yabwo.\n**Umuyobozi**: byose, uretse gusoma ibyanditswe mu busabe bw’abapasiteri.\nUmuntu umwe ashobora kugira inshingano nyinshi. Muhe izo akeneye gusa.`] },
  { who: 'admin', q: [`Practise, then clear the test data`, `Kugerageza, hanyuma gusiba ibyo kugerageza`], a: [
    `Food and pastors open only during the event. To practise, set **First day** in **Event** to today, try everything with a real phone, then set the real date back. Then open **Clear test data**, tick **Everything**, type DELETE and confirm. The team, places, menu and settings stay. It can’t be undone, and it is closed once the event starts.`,
    `Amafunguro n’abapasiteri bifungurwa igikorwa kiri kuba gusa. Kugira ngo ugerageze, shyira **Umunsi wa mbere** muri **Igikorwa** ku munsi w’uyu munsi, ugerageze byose na telefoni nyayo, hanyuma usubizeho itariki nyayo. Nyuma fungura **Siba ibyo kugerageza**, uhitemo **Byose**, wandike DELETE wemeze. Itsinda, ahantu, amafunguro n’igenamiterere birasigara. Ntibisubizwa, kandi birafungwa igikorwa gitangiye.`] },
  { who: 'admin', q: [`Change the MoMo code people dial`, `Guhindura kode ya MoMo abantu bakanda`], a: [
    `In **Event**, **What phones dial** holds the code. {code} becomes the church’s MoMo code and {amount} the price. If dialling with the amount fails on a test payment, remove *{amount} and guests type the amount themselves.`,
    `Muri **Igikorwa**, **Ibyo telefoni ikanda** ni ho kode iri. {code} isimburwa na kode ya MoMo y’itorero, {amount} igasimburwa n’igiciro. Niba gukanda hamwe n’amafaranga binaniye mu igerageza, siba *{amount}, abantu bakajya bandika amafaranga ubwabo.`] },
  { who: 'admin', q: [`During the event`, `Igikorwa kiri kuba`], a: [
    `**Today** shows how many people are here and what needs you first. **Send a message** from **Today**, to everyone or to one place, for a set time. **Orders** keeps food (yellow) apart from tents and rooms (blue). An order nobody takes: open it and give it to a volunteer. **Needs help**: move it to another place of the same kind. To give money back, send it from the church phone, then cancel the order.`,
    `**Uyu munsi** yerekana abantu bahari n’ibigukeneye mbere. **Ohereza ubutumwa** uhereye kuri **Uyu munsi**, ku bantu bose cyangwa ahantu hamwe, mu gihe runaka. **Komande** itandukanya amafunguro (umuhondo) n’amahema n’ibyumba (ubururu). Komande nta wayifashe: yifungure uyihe umukorerabushake. **Ikeneye ubufasha**: yimurire ahandi hameze kimwe. Gusubiza amafaranga, yohereze uhereye kuri telefoni y’itorero, hanyuma uhagarike komande.`] },
  { who: 'admin', q: [`Pastoral care as an admin`, `Kwita ku bantu ku muyobozi`], a: [
    `You see each open request without the name or topic, how long it has waited and the pastor asked for. If nobody has taken it, give it to a pastor. **Insights** shows totals; a topic appears once 5 people have asked about it.`,
    `Ubona buri busabe budasubijwe nta zina n’icyo buvuga, igihe bumaze butegereje na pasiteri wasabwe. Niba nta wabufashe, bwihe pasiteri. **Imibare** yerekana imibare yose; icyo babaza kigaragara iyo abantu 5 bakibajije.`] },
  { who: 'admin', q: [`Delete something, or see who did what`, `Gusiba ikintu, cyangwa kureba uwakoze iki`], a: [
    `Open the order, person or desk log entry and tap **Delete** or **Remove**. Deleting a person deletes their orders and payments too. **Activity log** shows who did what, and when.`,
    `Fungura komande, umuntu cyangwa icyanditswe mu gitabo cy’ibiro, ukande **Siba** cyangwa **Kuraho**. Gusiba umuntu bisiba na komande n’ubwishyu bwe. **Ibyakozwe** yerekana uwakoze iki n’igihe.`] },
  { who: 'admin', q: [`A team link doesn’t open, or a phone is lost`, `Link y’itsinda idafunguka, cyangwa telefoni yatakaye`], a: [
    `Open the person in **Team** and tap **Make a new link and PIN**. This also stops any older unused link. Lost or stolen phone: turn **Access** off at once, make a new link when they have a phone again, then turn access back on. The last admin can’t be removed.`,
    `Fungura uwo muntu muri **Itsinda**, ukande **Kora link na PIN bishya**. Bihagarika na link ya kera itarakoreshwa. Telefoni yatakaye cyangwa yibwe: zimya **Uburenganzira** ako kanya, umukorere link nshya abonye indi telefoni, hanyuma wongere ufungure. Umuyobozi wa nyuma ntashobora gukurwamo.`] },
  { who: 'admin', q: [`Something looks wrong`, `Hari ikitagenda`], a: [
    `**No internet on one phone**: it’s that phone; work waits and sends later.\n**No internet on every phone**: open /api/health on the app’s address. If it doesn’t say ok, call whoever runs the server.\n**Too many tries**: wait 10 minutes.\n**The whole app is down**: write orders on paper with name, place and amount, and add them later under **Guests**.`,
    `**Nta interineti kuri telefoni imwe**: ni iyo telefoni; ibyakozwe birategereza bikoherezwa nyuma.\n**Nta interineti kuri telefoni zose**: fungura /api/health kuri aderesi ya porogaramu. Niba itanditse ok, hamagara ushinzwe seriveri.\n**Wagerageje kenshi**: tegereza iminota 10.\n**Porogaramu yose yahagaze**: andika komande ku rupapuro, izina, ahantu n’amafaranga, uzazongeremo nyuma muri **Abitabiriye**.`] },
  { who: 'admin', q: [`After the event`, `Igikorwa kirangiye`], a: [
    `1. Download every report from **Reports** and keep them private; they hold names and phone numbers.\n2. Open **Our story** for the summary to show in church.\n3. Ask whoever runs the server for a last backup, then to delete guest data.`,
    `1. Kuramo raporo zose muri **Raporo**, uzibike ahantu h’ibanga; ziriho amazina na nimero.\n2. Fungura **Inkuru yacu** ubone incamake yo kwereka itorero.\n3. Saba ushinzwe seriveri kubika kopi ya nyuma, hanyuma gusiba amakuru y’abitabiriye.`] },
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
        : <Empty icon="search" title={t('Nothing matches.')} text={t('Ask at the information desk')} />}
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
