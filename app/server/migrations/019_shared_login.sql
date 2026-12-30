-- One login that many phones use at once, such as the deacons'. It has a username in place of a phone number.
alter table staff add column username text unique;
create table sessions (
  token_hash text primary key,
  staff_id uuid not null references staff (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index sessions_staff on sessions (staff_id);
create constraint trigger bump after insert or delete on sessions deferrable initially deferred for each row execute function bump_revision('everything');
-- True only when the guest was told that deacons read it too. Phones on the older version still promise "only the pastors".
alter table care add column deacons boolean not null default false;
-- The name of who is going, when that person has no login of their own.
alter table care add column going text not null default '';
