-- Money an admin sent out of the Paypack account. Never cleared with test data: it was real money.
create table withdrawals (
  id uuid primary key,
  staff_id uuid not null references staff (id),
  phone text not null,
  amount int not null check (amount > 0),
  ref text not null default '',
  status text not null default 'waiting' check (status in ('waiting', 'sent', 'failed')),
  reason text not null default '',
  created_at timestamptz not null default now()
);
