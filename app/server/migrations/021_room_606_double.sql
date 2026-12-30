-- The hotel now sells ROOM 606 as a double. A booking made on it in the meantime, or a change the team already made, stays.
with moved as (
  update units u set label = d.name, sleeps = d.sleeps, price_full = d.price
  from room_types d
  where d.name = 'Double room' and u.kind = 'room' and u.name = 'ROOM 606' and u.label = 'Single room' and not u.gone
    and not exists (select 1 from stays s where s.unit_id = u.id and s.live)
  returning u.id
)
update room_types set rooms = greatest(rooms + case name when 'Double room' then 1 else -1 end, 0)
where name in ('Single room', 'Double room') and exists (select 1 from moved);
