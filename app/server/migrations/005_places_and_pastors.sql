create table messages (
  id uuid primary key,
  text text not null,
  place_id uuid references units (id),
  until timestamptz,
  staff_id uuid references staff (id),
  gone boolean not null default false,
  created_at timestamptz not null default now()
);
-- event.notice stays behind, unused, so the running version keeps working while the new one goes live.
insert into messages (id, text, created_at) select gen_random_uuid(), notice, coalesce(notice_at, now()) from event where notice <> '';

alter table event add column invite_text text not null default '';

alter table care add column wants_id uuid references staff (id);
alter table care add column answered_at timestamptz;

alter table stays drop constraint stays_pkey;
alter table stays add column id int generated always as identity primary key;
alter table stays add column price int not null default 0;
create index stays_order on stays (order_id);

drop trigger bump on staff;
create constraint trigger bump after insert or update or delete on staff deferrable initially deferred for each row execute function bump_revision('shared');
create constraint trigger bump after insert or update or delete on messages deferrable initially deferred for each row execute function bump_revision('shared');

-- Last, because Postgres refuses to alter a table once its deferred triggers are waiting.
update stays s set price = o.total from orders o where o.id = s.order_id;
