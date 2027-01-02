
export type StayKind = 'tent' | 'igitaka' | 'room';
export type UnitKind = StayKind | 'hall' | 'desk';
export type OrderKind = StayKind | 'food';
export type OrderStatus = 'unpaid' | 'checking' | 'paid' | 'stuck' | 'expired' | 'cancelled';
export type Stage = 'new' | 'accepted' | 'onway' | 'delivered' | 'in' | 'out';
export type Role = 'usher' | 'care' | 'deacon' | 'money' | 'hotel' | 'admin';
export type Slots = [from: number, to: number];

export type EventInfo = {
  name: string;
  motto: string;
  church: string;
  firstDay: string;
  /** Set only on the test site, so food and pastors can be tried before the date. */
  openEarly?: boolean;
  days: number;
  nights: number;
  dayStarts: string;
  midday: string;
  dayEnds: string;
  payCode: string;
  payName: string;
  payDial: string;
  /** Set when the hotel takes the money for rooms. Empty means the church does. */
  roomPayCode: string;
  roomPayName: string;
  /** A payment provider sends the MoMo prompt. Without one, guests dial the code themselves. */
  payInApp: boolean;
  helpPhone: string;
  holdMinutes: number;
  shiftHours: number;
  shifts: number;
  mapVersion: number;
  rooms: number;
  showFood: boolean;
  /** Off: guests only read the menu and pay the hotel. */
  sellFood: boolean;
  showTent: boolean;
  showRoom: boolean;
  showCare: boolean;
};

export type Section = 'snacks' | 'lunch' | 'breakfast' | 'hot';
/** With `choices`, such as fish or beef, the guest picks one for each portion. */
export type Dish = { id: string; name: string; detail: string; price: number; stock: number | null; open: boolean; sort: number; section: Section; choices: string[] };
export type Unit = {
  id: string;
  kind: UnitKind;
  name: string;
  label: string;
  direction: string;
  sleeps: number;
  priceHalf: number | null;
  priceFull: number;
  open: boolean;
  busy: Slots[];
};
export type RoomType = { name: string; sleeps: number; price: number; rooms: number | null; busy: Slots[] };
export type Line = { dishId: string; name: string; price: number; qty: number; choice: string; section: Section; given: boolean };

/** A room without a number yet has no `unitId`, and its type as `unit`. */
export type Stay = { id: number; unitId: string | null; unit: string; /** The room type that was booked. Empty for a tent. */ type?: string; slots: Slots; price: number; held: boolean };
export type Order = {
  id: string;
  number: number;
  kind: OrderKind;
  total: number;
  confirmed: number;
  refunded: number;
  status: OrderStatus;
  stage: Stage;
  place: string;
  direction: string;
  paidAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  lines: Line[];
  stays: Stay[];
  rejected: string;
  asked: { status: 'waiting' | 'paid' | 'failed'; digits: string; at: string } | null;
  usher: string;
};

export type Party = 'alone' | 'couple' | 'family';
export type Topic = 'prayer' | 'counselling' | 'family' | 'other' | 'private';
export type CareStatus = 'new' | 'assigned' | 'met' | 'closed' | 'cancelled';
export type Care = { id: string; wanted: string | null; place: string; status: CareStatus; helper: string; wants: string; meetAt: string | null; meetPlace: string };
export type Pastor = { id: string; name: string; shifts: number[] };
export type Message = { id: string; text: string; place: string; kind: UnitKind | null; until: string | null; createdAt: string };
export type WalletKind = 'apple' | 'google';
export type Me = { name: string; phone: string; code: string };

export type GuestState = {
  event: EventInfo;
  dishes: Dish[];
  units: Unit[];
  roomTypes: RoomType[];
  pastors: Pastor[];
  messages: Message[];
  me: Me | null;
  orders: Order[];
  care: Care[];
  wallets: WalletKind[];
};

export type StaffGuest = Me & { id: string; addedBy: string; createdAt: string; stays: { orderId: string; label: string; stage: Stage }[] };
export type StaffOrder = Order & { guestId: string; guest: string; phone: string; code: string; usherId: string | null };
export type PaymentStatus = 'checking' | 'confirmed' | 'rejected';
export type StaffPayment = {
  id: string;
  orderId: string;
  number: number;
  guest: string;
  phone: string;
  kind: OrderKind;
  what: string;
  total: number;
  confirmed: number;
  method: 'momo' | 'cash';
  status: PaymentStatus;
  amount: number | null;
  reason: string;
  checkedBy: string;
  checkedAt: string | null;
  txid: string | null;
  /** The number that approved it, when it was paid in the app. */
  paidFrom: string;
  message: string;
  hasImage: boolean;
  createdAt: string;
};
export type StaffCare = Care & { staffId: string | null; /** They wrote a note before being told that this person reads it. */ noteHidden: boolean; topic: Topic; party: Party | null; note: string; guest: string; phone: string; direction: string; createdAt: string };
export type CareTicket = { id: string; status: CareStatus; wanted: string | null; wants: string; staffId: string | null; helper: string; createdAt: string };
export type CareStats = {
  asked: number;
  waiting: number;
  assigned: number;
  met: number;
  cancelled: number;
  minutes: number | null;
  topics: { topic: Topic; n: number }[];
  pastors: { name: string; open: number; met: number }[];
};
export type DeskEntry = { id: string; kind: 'enquiry' | 'lost'; item: string; detail: string; foundAt: string; owner: string; returned: boolean; by: string; mine: boolean; createdAt: string };
export type Activity = { id: number; at: string; who: string; action: string; about: string };
export type Report = { title: string; columns: string[]; rows: (string | number)[][]; note?: string; /** For whoever sends it, never printed. */ screen?: boolean };
export type TeamMember = { id: string; name: string; phone: string; roles: Role[]; shifts: number[]; active: boolean; joined: boolean; /** Set on a login that many phones share. */ username: string | null };

export type CrewMember = { name: string; roles: Role[]; shifts: number[] };
export type StaffRefund = { id: string; orderId: string; method: 'cash' | 'momo'; amount: number; by: string; createdAt: string; sending: 'waiting' | 'sent' | null };

/** `unsure`: Paypack never said how it ended, so an admin has to look there. */
export type Withdrawals = { balance: number | null; list: { id: string; phone: string; amount: number; status: 'waiting' | 'sent' | 'failed' | 'unsure'; reason: string; by: string; order: number | null; createdAt: string }[] };

export type StaffState = {
  me: { id: string; name: string; roles: Role[]; shifts: number[]; onDuty: boolean; hasPassword: boolean; shared: boolean };
  crew: CrewMember[];
  event: EventInfo;
  units: Unit[];
  roomTypes: RoomType[];
  dishes: Dish[];
  guests: StaffGuest[];
  orders: StaffOrder[];
  payments: StaffPayment[];
  /** Always empty. App versions from before SMS was removed crash without it. */
  receipts: never[];
  refunds: StaffRefund[];
  care: StaffCare[];
  careWaiting: number;
  careTickets: CareTicket[];
  /** Who deacons and admins can send. Empty for everyone else. */
  pastors: Pastor[];
  careStats: CareStats | null;
  messages: Message[];
  inviteText: string;
  log: DeskEntry[];
  team: TeamMember[];
};
