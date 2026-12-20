create table attempts (
  key text primary key,
  count int not null,
  until timestamptz not null
);
create index attempts_until on attempts (until);

alter table staff add column invite_until timestamptz;
update staff set invite_until = now() + interval '7 days' where invite_hash is not null;

create index care_guest on care (guest_id);
create index care_waiting on care (status) where status in ('new', 'assigned');
create index receipts_payment on receipts (payment_id);

-- Starts from the clock so a restored or rebuilt database never repeats a number a phone has already seen.
create table revision (
  id int primary key default 1 check (id = 1),
  everything bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  shared bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint
);
insert into revision default values;

-- Deferred to commit: the one revision row is then locked last and only briefly, so writers neither queue nor deadlock on it.
create function bump_revision() returns trigger language plpgsql as $$
declare
  done text := coalesce(current_setting('app.bumped', true), '');
  wanted text := tg_argv[0];
begin
  if done = 'shared' or done = wanted then return null; end if;
  update revision set everything = everything + 1, shared = shared + (wanted = 'shared')::int;
  perform set_config('app.bumped', wanted, true);
  return null;
end $$;

do $$
declare
  name text;
begin
  foreach name in array array['event', 'units', 'dishes', 'stays'] loop
    execute format('create constraint trigger bump after insert or update or delete on %I deferrable initially deferred for each row execute function bump_revision(''shared'')', name);
  end loop;
  foreach name in array array['guests', 'visits', 'staff', 'orders', 'payments', 'receipts', 'care', 'desk_log'] loop
    execute format('create constraint trigger bump after insert or update or delete on %I deferrable initially deferred for each row execute function bump_revision(''everything'')', name);
  end loop;
end $$;
