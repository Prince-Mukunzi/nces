-- A refund sent from Paypack is a withdrawal with the same id. Screens show how it went, so changes reach them at once.
alter table withdrawals add column looked_at timestamptz not null default now();
create constraint trigger bump after insert or update of status on withdrawals deferrable initially deferred for each row execute function bump_revision('everything');
