-- A hotel room number the guest typed, for rooms that are not in the list of locations.
alter table orders add column room text not null default '';
alter table care add column room text not null default '';
