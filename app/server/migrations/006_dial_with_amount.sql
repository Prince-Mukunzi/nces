alter table event alter column pay_dial set default '*182*8*1*{code}*{amount}#';
update event set pay_dial = '*182*8*1*{code}*{amount}#' where pay_dial = '*182*8*1*{code}#';
