alter table guests add column children int not null default 0 check (children between 0 and 200);

create table visits (
  id bigint generated always as identity primary key,
  guest_id uuid not null references guests (id) on delete cascade,
  came_at timestamptz not null,
  left_at timestamptz check (left_at >= came_at)
);
create unique index visits_one_open on visits (guest_id) where left_at is null;
create index visits_guest on visits (guest_id);

insert into visits (guest_id, came_at) select id, arrived_at from guests where arrived_at is not null;
