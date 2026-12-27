-- The hotel takes the money for its rooms. Left empty, rooms are paid to the church like everything else.
alter table event add column room_pay_code text not null default '', add column room_pay_name text not null default '';
