-- The hotel sells the food itself, so the menu is only for reading unless an admin turns selling on.
alter table event add column sell_food boolean not null default false;
