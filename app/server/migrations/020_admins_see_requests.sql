-- True only when the guest was told that admins read it too. Without it, or `deacons` for that login, the note itself stays with the pastors.
alter table care add column admins boolean not null default false;
