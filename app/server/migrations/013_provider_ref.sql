-- The payment company's own number for a request, needed to ask it what happened.
alter table pay_requests add column ref text not null default '';
create index pay_requests_waiting on pay_requests (looked_at) where status = 'waiting';
