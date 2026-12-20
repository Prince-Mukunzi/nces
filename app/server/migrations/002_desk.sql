alter table guests add column added_by uuid references staff (id);
alter table payments add column checked_at timestamptz;
update payments set checked_at = created_at where status <> 'checking';
