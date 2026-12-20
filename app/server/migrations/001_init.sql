create extension if not exists btree_gist;

create table event (
  id int primary key default 1 check (id = 1),
  name text not null,
  motto text not null default '',
  church text not null default '',
  first_day date not null,
  days int not null check (days between 1 and 14),
  nights int not null check (nights between 0 and 14),
  day_starts time not null,
  midday time not null,
  day_ends time not null,
  pay_code text not null default '',
  pay_name text not null default '',
  pay_dial text not null default '*182*8*1*{code}#',
  help_phone text not null default '',
  hold_minutes int not null default 15 check (hold_minutes between 5 and 240),
  shift_hours int not null default 6 check (shift_hours between 1 and 24),
  shifts int not null default 8 check (shifts between 1 and 48),
  map bytea,
  map_version int not null default 0,
  show_food boolean not null default true,
  show_tent boolean not null default true,
  show_room boolean not null default true,
  show_care boolean not null default true,
  notice text not null default '',
  notice_at timestamptz
);

create table units (
  id uuid primary key,
  kind text not null check (kind in ('tent', 'igitaka', 'room', 'hall', 'desk')),
  name text not null,
  label text not null default '',
  direction text not null default '',
  sleeps int not null default 1 check (sleeps between 1 and 50),
  price_half int check (price_half >= 0),
  price_full int not null check (price_full >= 0),
  open boolean not null default true,
  gone boolean not null default false
);
create unique index units_name on units (lower(name)) where not gone;

create table dishes (
  id uuid primary key,
  name text not null,
  detail text not null default '',
  price int not null check (price >= 0),
  stock int check (stock >= 0),
  open boolean not null default true,
  gone boolean not null default false,
  sort int not null default 0
);
create unique index dishes_name on dishes (lower(name)) where not gone;

create table guests (
  id uuid primary key,
  token_hash text not null unique,
  name text not null,
  phone text not null,
  code text not null unique,
  church text not null default '',
  gender text not null default '' check (gender in ('', 'female', 'male')),
  age_group text not null default '' check (age_group in ('', 'child', 'youth', 'adult')),
  party text not null default 'individual' check (party in ('individual', 'family', 'group')),
  people int not null default 1 check (people between 1 and 200),
  emergency text not null default '',
  shifts int[] not null default '{}',
  days int[] not null default '{}',
  wishes text[] not null default '{}' check (wishes <@ array['room', 'tent', 'food']),
  registered_at timestamptz,
  arrived_at timestamptz,
  created_at timestamptz not null default now()
);
create index guests_phone on guests (phone);

create table staff (
  id uuid primary key,
  name text not null,
  phone text not null,
  roles text[] not null,
  shifts int[] not null default '{}',
  active boolean not null default true,
  gone boolean not null default false,
  token_hash text unique,
  invite_hash text unique,
  pin_hash text,
  pin_tries int not null default 0,
  created_at timestamptz not null default now()
);

create table orders (
  id uuid primary key,
  number int not null generated always as identity unique,
  guest_id uuid not null references guests (id),
  kind text not null check (kind in ('food', 'tent', 'igitaka', 'room')),
  total int not null check (total >= 0),
  status text not null check (status in ('unpaid', 'checking', 'paid', 'stuck', 'expired', 'cancelled')),
  stage text not null default 'new' check (stage in ('new', 'accepted', 'onway', 'delivered', 'in', 'out')),
  place_id uuid references units (id),
  usher_id uuid references staff (id),
  photo bytea,
  paid_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_guest on orders (guest_id);
create index orders_status on orders (status, kind);
create index orders_expiry on orders (expires_at) where status = 'unpaid';

create table order_lines (
  order_id uuid not null references orders (id) on delete cascade,
  dish_id uuid not null references dishes (id),
  name text not null,
  price int not null,
  qty int not null check (qty between 1 and 50),
  primary key (order_id, dish_id)
);

create table stays (
  order_id uuid primary key references orders (id) on delete cascade,
  unit_id uuid not null references units (id),
  slots int4range not null,
  live boolean not null default true,
  constraint stays_no_double_booking exclude using gist (unit_id with =, slots with &&) where (live)
);

create table payments (
  id uuid primary key,
  order_id uuid not null references orders (id) on delete cascade,
  method text not null check (method in ('momo', 'cash')),
  txid text,
  message text not null default '',
  image bytea,
  status text not null check (status in ('checking', 'confirmed', 'rejected')),
  amount int check (amount >= 0),
  reason text not null default '',
  checked_by uuid references staff (id),
  created_at timestamptz not null default now()
);
create index payments_order on payments (order_id);
create unique index payments_txid on payments (txid) where txid is not null and status <> 'rejected';

create table receipts (
  txid text primary key,
  amount int not null,
  sender text not null default '',
  message text not null,
  added_by uuid references staff (id),
  payment_id uuid references payments (id) on delete set null,
  created_at timestamptz not null default now()
);

create table care (
  id uuid primary key,
  guest_id uuid not null references guests (id),
  topic text not null check (topic in ('prayer', 'counselling', 'family', 'other', 'private')),
  wanted timestamptz,
  place_id uuid references units (id),
  note text not null default '',
  meet_at timestamptz,
  meet_place text not null default '',
  status text not null default 'new' check (status in ('new', 'assigned', 'met', 'closed', 'cancelled')),
  staff_id uuid references staff (id),
  created_at timestamptz not null default now()
);

create table desk_log (
  id uuid primary key,
  kind text not null check (kind in ('enquiry', 'lost')),
  item text not null,
  detail text not null default '',
  found_at text not null default '',
  owner text not null default '',
  returned boolean not null default false,
  staff_id uuid references staff (id),
  created_at timestamptz not null default now()
);

create table audit (
  id bigint generated always as identity primary key,
  staff_id uuid,
  action text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
