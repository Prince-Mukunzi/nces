create table room_types (
  name text primary key,
  sleeps int not null check (sleeps between 1 and 50),
  price int not null check (price >= 0),
  rooms int check (rooms >= 0),
  sort int not null default 0
);
insert into room_types (name, sleeps, price, sort) values ('Single room', 1, 30000, 0), ('Twin room', 2, 35000, 1), ('Triple room', 3, 40000, 2);
create constraint trigger bump after insert or update or delete on room_types deferrable initially deferred for each row execute function bump_revision('shared');

alter table event add column rooms int not null default 60 check (rooms >= 0);

alter table stays alter column unit_id drop not null;
alter table stays add column room_type text not null default '';
alter table stays add constraint stays_somewhere check (unit_id is not null or room_type <> '');

update stays s set room_type = u.label from units u where u.id = s.unit_id and u.kind = 'room';
-- I01 reads like the number 101 on a phone.
update units u set name = 'U' || substr(u.name, 2) where u.kind = 'igitaka' and u.name ~ '^I[0-9]+$'
  and not exists (select 1 from units x where not x.gone and lower(x.name) = lower('U' || substr(u.name, 2)));
