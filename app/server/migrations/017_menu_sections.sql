-- The menu is served in sections, and paid orders are collected there. One dish can have choices.
alter table dishes add column section text not null default 'snacks' check (section in ('snacks', 'lunch', 'breakfast', 'hot'));
alter table dishes add column choices text[] not null default '{}';
alter table order_lines add column choice text not null default '';
alter table order_lines add column given_at timestamptz;
alter table order_lines drop constraint order_lines_pkey;
alter table order_lines add primary key (order_id, dish_id, choice);

update order_lines l set given_at = o.delivered_at from orders o where o.id = l.order_id and o.stage = 'delivered';
update dishes set section = 'breakfast' where name = 'Breakfast';
update dishes set section = 'hot' where name = 'Hot drink';
update dishes set detail = '1 snack + 1 cup of drink' where name = 'Single package' and detail = '1 snack and 1 cup of drink';
update dishes set detail = '3 different snacks + 1 cup of drink' where name = 'Full set' and detail = '3 different snacks and 1 cup of drink';
-- Fish, beef and chicken become one dish. The other two stay behind the scenes for orders already made.
update dishes set section = 'lunch' where name in ('Fish', 'Beef', 'Chicken');
update dishes set name = 'Main dish', detail = 'Fish, beef or chicken + accompaniments', choices = '{Fish,Beef,Chicken}'
  where id = (select id from dishes where name in ('Fish', 'Beef', 'Chicken') and not gone order by sort, name limit 1)
    and not exists (select 1 from dishes where lower(name) = 'main dish' and not gone);
update dishes set gone = true where name in ('Fish', 'Beef', 'Chicken') and exists (select 1 from dishes where name = 'Main dish' and not gone);
