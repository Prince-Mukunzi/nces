import type { Crowd } from './crowd.ts';

export type StayKind = 'tent' | 'igitaka' | 'room';
export type UnitKind = StayKind | 'hall' | 'desk';
export type OrderKind = StayKind | 'food';
export type OrderStatus = 'unpaid' | 'checking' | 'paid' | 'stuck' | 'expired' | 'cancelled';
export type Stage = 'new' | 'accepted' | 'onway' | 'delivered' | 'in' | 'out';
export type Role = 'usher' | 'care' | 'money' | 'admin';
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
  helpPhone: string;
  holdMinutes: number;
  shiftHours: number;
  shifts: number;
  mapVersion: number;
  rooms: number;
  showFood: boolean;
  showTent: boolean;
  showRoom: boolean;
  showCare: boolean;
};

export type Dish = { id: string; name: string; detail: string; price: number; stock: number | null; open: boolean; sort: number };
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
export type Line = { dishId: string; name: string; price: number; qty: number };

/** A room without a number yet has no `unitId`, and its type as `unit`. */
export type Stay = { id: number; unitId: string | null; unit: string; slots: Slots; price: number; held: boolean };
export type Order = {
  id: string;
  number: number;
  kind: OrderKind;
  total: number;
  confirmed: number;
  status: OrderStatus;
  stage: Stage;
  place: string;
  direction: string;
  hasPhoto: boolean;
  paidAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  lines: Line[];
  stays: Stay[];
  rejected: string;
  usher: string;
};

export type Topic = 'prayer' | 'counselling' | 'family' | 'other' | 'private';
export type CareStatus = 'new' | 'assigned' | 'met' | 'closed' | 'cancelled';
export type Care = { id: string; wanted: string | null; place: string; status: CareStatus; helper: string; wants: string; meetAt: string | null; meetPlace: string };
export type Pastor = { id: string; name: string; shifts: number[] };
export type Message = { id: string; text: string; place: string; kind: UnitKind | null; until: string | null; createdAt: string };
export type WalletKind = 'apple' | 'google';
export type Registration = {
  church: string;
  gender: '' | 'female' | 'male';
  ageGroup: '' | 'child' | 'youth' | 'adult';
  party: 'individual' | 'family' | 'group';
  people: number;
  children: number;
  emergency: string;
  shifts: number[];
  days: number[];
};
export type Me = Registration & { name: string; phone: string; code: string; arrived: boolean; registered: boolean };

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

export type Visit = [came: string, left: string | null];
export type StaffGuest = Me & { id: string; addedBy: string; visits: Visit[]; createdAt: string; stays: { orderId: string; label: string; stage: Stage }[] };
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
  message: string;
  hasImage: boolean;
  createdAt: string;
};
export type StaffReceipt = { txid: string; amount: number; sender: string; createdAt: string };
export type StaffCare = Care & { topic: Topic; note: string; guest: string; phone: string; direction: string; createdAt: string };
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
export type Report = { title: string; columns: string[]; rows: (string | number)[][] };
export type TeamMember = { id: string; name: string; phone: string; roles: Role[]; shifts: number[]; active: boolean; joined: boolean };

export type CrewMember = { name: string; roles: Role[]; shifts: number[] };
export type Story = {
  basis: 'came' | 'registered';
  people: number;
  parties: number;
  alone: number;
  families: { count: number; people: number };
  groups: { count: number; people: number };
  children: number;
  churches: { name: string; people: number }[];
  visitors: number;
  shifts: number[];
  wholeTime: number;
  hours: number;
  dishes: { name: string; qty: number }[];
  deliveries: number;
  minutes: number | null;
  shelters: number;
  rooms: number;
  nights: number;
  team: number;
  talks: number;
};

export type StaffRefund = { id: string; orderId: string; method: 'cash' | 'momo'; amount: number; by: string; createdAt: string };

export type StaffState = {
  me: { id: string; name: string; roles: Role[]; shifts: number[]; onDuty: boolean };
  crowd: Crowd;
  crew: CrewMember[];
  event: EventInfo;
  units: Unit[];
  roomTypes: RoomType[];
  dishes: Dish[];
  guests: StaffGuest[];
  orders: StaffOrder[];
  payments: StaffPayment[];
  receipts: StaffReceipt[];
  refunds: StaffRefund[];
  care: StaffCare[];
  careWaiting: number;
  careTickets: CareTicket[];
  careStats: CareStats | null;
  messages: Message[];
  inviteText: string;
  log: DeskEntry[];
  team: TeamMember[];
};
