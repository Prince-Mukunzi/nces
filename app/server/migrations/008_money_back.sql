create table refunds (
  id uuid primary key,
  order_id uuid not null references orders (id) on delete cascade,
  method text not null check (method in ('momo', 'cash')),
  amount int not null check (amount > 0),
  staff_id uuid references staff (id),
  created_at timestamptz not null default now()
);
create index refunds_order on refunds (order_id);
create constraint trigger bump after insert or update or delete on refunds deferrable initially deferred for each row execute function bump_revision('everything');
