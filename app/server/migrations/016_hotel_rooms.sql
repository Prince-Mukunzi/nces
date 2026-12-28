-- DOVE Hotel's own list, 59 rooms. Its sheet also shows a "59" under twin rooms; without it the 25 twins add up, so it is left out.
alter table event alter column rooms set default 59;

-- The hotel has not given a price for doubles. With no price and a count of 0 nobody can book one until an admin sets both.
update room_types set sort = 3 where name = 'Triple room';
insert into room_types (name, sleeps, price, rooms, sort) values ('Double room', 2, 0, 0, 2) on conflict (name) do nothing;
update room_types r set rooms = n.rooms from (values ('Single room', 14), ('Twin room', 25), ('Triple room', 9)) n (name, rooms) where r.name = n.name and r.rooms is null;
update event set rooms = 59 where rooms = 60;

-- A room the team already added, such as "ROOM 110", "R110" or "110", stays as it is.
insert into units (id, kind, name, label, sleeps, price_full)
select gen_random_uuid(), 'room', 'ROOM ' || n, r.name, r.sleeps, r.price
from (values
  ('Single room', array[501, 503, 504, 505, 506, 507, 508, 603, 604, 605, 606, 607, 608, 609]),
  ('Twin room', array[110, 201, 203, 204, 205, 206, 207, 208, 209, 210, 212, 301, 303, 305, 306, 307, 308, 309, 310, 311, 312, 511, 512, 601, 602]),
  ('Double room', array[401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 412]),
  ('Triple room', array[101, 102, 103, 104, 105, 106, 107, 108, 411])
) list (type, numbers) join room_types r on r.name = list.type, unnest(numbers) n
where not exists (select 1 from units u where not u.gone and lower(u.name) ~ ('^(r|room)?[ .-]*' || n || '$'));
