alter table care add column party text check (party in ('alone', 'couple', 'family'));

-- The church no longer offers umbrellas. One that is still booked stays until its booking ends.
update units u set gone = true where u.kind = 'igitaka' and not exists (select 1 from stays s where s.unit_id = u.id and s.live);
