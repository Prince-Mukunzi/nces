create table pay_requests (
  id uuid primary key,
  order_id uuid not null references orders (id) on delete cascade,
  phone text not null,
  amount int not null check (amount > 0),
  status text not null default 'waiting' check (status in ('waiting', 'paid', 'failed')),
  looked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index pay_requests_order on pay_requests (order_id, created_at);
create constraint trigger bump after insert or update of status or delete on pay_requests deferrable initially deferred for each row execute function bump_revision('everything');
