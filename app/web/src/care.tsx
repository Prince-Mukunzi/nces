import { useState } from 'preact/hooks';
import { clockLabel, daysLeft, localTime, momentOf, shiftStart } from '../../shared/time.ts';
import type { CareStats, CareTicket, StaffCare, StaffState } from '../../shared/types.ts';
import { change } from './desk.ts';
import { TOPIC_NAMES } from './guest.tsx';
import { t } from './i18n.ts';
import { Filters, Tag } from './list.tsx';
import { PageHead } from './shell.tsx';
import { now, useClock } from './store.ts';
import { Where } from './team.tsx';
import { Button, Empty, Field, MomentPick, Phone, Select, Sheet, when } from './ui.tsx';

type Show = 'open' | 'insights';

export function CarePage({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const [show, setShow] = useState<Show>('open');
  const pastor = staff.me.roles.includes('care');
  const admin = staff.me.roles.includes('admin');
  const open = admin ? staff.careTickets.length : staff.care.filter((c) => c.status === 'new' || c.status === 'assigned').length;
  return (
    <>
      <PageHead title={t('Pastoral care')} about={t(pastor ? 'What people write here stays with the pastors.' : 'Names, topics and notes stay with the pastors.')} />
      <Filters label={t('Pastoral care')} value={show} onPick={setShow} options={[{ value: 'open', label: t('Open requests'), count: open }, { value: 'insights', label: t('Insights') }]} />
      {show === 'insights' ? staff.careStats && <Insights stats={staff.careStats} /> : <>
        {pastor && <Queue staff={staff} />}
        {admin && <Tickets staff={staff} titled={pastor} />}
      </>}
    </>
  );
}

const waited = (iso: string) => {
  const minutes = Math.max(1, Math.floor((now() - Date.parse(iso)) / 60_000));
  return minutes < 60 ? t('Waiting {n} min', { n: minutes }) : minutes < 2880 ? t('Waiting {n} h', { n: Math.floor(minutes / 60) }) : t('Waiting {n} days', { n: Math.floor(minutes / 1440) });
};

function Queue({ staff }: { staff: StaffState }) {
  const [taking, setTaking] = useState<StaffCare | null>(null);
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const begin = (c: StaffCare) => {
    const soon = Math.max(now() + 10 * 60_000, staff.event.openEarly ? 0 : shiftStart(staff.event, 1), Date.parse(c.meetAt ?? c.wanted ?? '') || 0);
    setTime(localTime(Math.ceil(soon / 300_000) * 300_000));
    setPlace(c.meetPlace || c.place);
    setTaking(c);
  };
  const accept = async (e: Event) => {
    e.preventDefault();
    if (!taking || !/T\d/.test(time)) return;
    if (await change('POST', `/care/${taking.id}`, { status: 'assigned', meetAt: momentOf(time), meetPlace: place }, { label: `${t('Pastoral care')}: ${taking.guest}`, done: t('They can see you’re coming.') })) setTaking(null);
  };
  const set = (c: StaffCare, status: StaffCare['status']) => void change('POST', `/care/${c.id}`, { status }, { label: `${t('Pastoral care')}: ${c.guest}` });
  const mine = staff.care.filter((c) => c.status !== 'new');
  const waiting = staff.care.filter((c) => c.status === 'new').sort((a, b) => Number(!!b.wants) - Number(!!a.wants));
  const elsewhere = staff.careWaiting - waiting.length;
  const card = (c: StaffCare) => (
    <article class={`card stack ${c.status === 'new' ? '' : 'out'}`} key={c.id}>
      {c.status === 'new' && <div class="row wrap">{c.wants && <Tag tone="warm">{t('Asked for you')}</Tag>}<Tag>{waited(c.createdAt)}</Tag></div>}
      <div class="row between">{c.place || c.meetPlace ? <Where code={c.place || c.meetPlace} direction={c.direction} /> : <span class="grow"><b>{t('Asked while registering')}</b><br /><small>{t('Call to agree on a time and place.')}</small></span>}<b>{c.status === 'new' ? c.wanted ? when(c.wanted) : c.place ? t('Now') : '' : c.meetAt ? c.place ? clockLabel(Date.parse(c.meetAt)) : when(c.meetAt) : ''}</b></div>
      <p><b>{c.guest}</b>, {t(TOPIC_NAMES[c.topic])}</p><Phone number={c.phone} />
      {c.note && <p>{c.note}</p>}
      {c.status === 'new' && <Button onClick={() => begin(c)}>{t('I’ll go')}</Button>}
      {c.status === 'new' && c.wants && <Button kind="text" onClick={() => set(c, 'new')}>{t('Pass to another pastor')}</Button>}
      {c.status === 'assigned' && <div class="two"><Button onClick={() => set(c, 'met')}>{t('We’ve met')}</Button><Button kind="light" onClick={() => begin(c)}>{t('Change time')}</Button></div>}
      {c.status === 'assigned' && <Button kind="text" onClick={() => set(c, 'new')}>{t('I can’t go')}</Button>}
      {c.status === 'met' && <Button kind="light" onClick={() => set(c, 'closed')}>{t('Close')}</Button>}
    </article>
  );
  return (
    <>
      {mine.length > 0 && <section class="stack"><h2>{t('Yours')}</h2><div class="grid">{mine.map(card)}</div></section>}
      <section class="stack"><h2>{t('Waiting')}</h2>{waiting.length ? <div class="grid">{waiting.map(card)}</div> : <Empty icon="care" title={t('Nobody is waiting.')} text={t('New requests appear here by themselves.')} />}
        {elsewhere > 0 && <p class="muted">{elsewhere === 1 ? t('1 more person asked for another pastor by name.') : t('{n} more people asked for another pastor by name.', { n: elsewhere })}</p>}</section>
      {taking && <Sheet title={t('Meet {name}', { name: taking.guest })} onClose={() => setTaking(null)}>
        <form class="form" onSubmit={accept}><MomentPick days={daysLeft(staff.event, now())} value={time} onValue={setTime} /><Field label={t('Where')} value={place} onValue={setPlace} /><Button type="submit" disabled={!/T\d/.test(time) || !place.trim()}>{t('Tell them I’m coming')}</Button></form></Sheet>}
    </>
  );
}

function Tickets({ staff, titled }: { staff: StaffState; titled: boolean }) {
  const pastors = staff.team.filter((m) => m.active && m.roles.includes('care')).map((m) => ({ value: m.id, label: m.name }));
  const give = (c: CareTicket, staffId: string) => void change('POST', `/care/${c.id}/assign`, { staffId }, { label: t('Give to a pastor'), done: t('Saved') });
  const card = (c: CareTicket, i: number) => (
    <article class={`card stack ${c.status === 'new' ? '' : 'out'}`} key={c.id}>
      <div class="row between wrap"><b>{t('Request')} {i + 1}</b><Tag tone={c.status === 'new' ? 'warm' : 'good'}>{c.status === 'new' ? waited(c.createdAt) : c.helper}</Tag></div>
      <dl class="facts"><dt>{t('Asked')}</dt><dd>{when(c.createdAt)}</dd><dt>{t('Wants to meet')}</dt><dd>{c.wanted ? when(c.wanted) : t(Date.parse(c.createdAt) < shiftStart(staff.event, 1) ? 'To agree by phone' : 'Now')}</dd>{c.wants && <><dt>{t('Asked for')}</dt><dd>{c.wants}</dd></>}</dl>
      <Select label={t('Give to a pastor')} hint={t('Give to a pastor')} value={c.staffId} onPick={(staffId) => give(c, staffId)} groups={[{ options: pastors }]} />
    </article>
  );
  return (
    <section class="stack">{titled && <h2>{t('All open requests')}</h2>}
      {staff.careTickets.length ? <div class="grid">{staff.careTickets.map(card)}</div> : <Empty icon="care" title={t('No open requests')} text={t('New requests appear here by themselves.')} />}
    </section>
  );
}

function Insights({ stats }: { stats: CareStats }) {
  if (!stats.asked) return <Empty icon="care" title={t('Nobody has asked for a pastor yet')} text={t('Insights fill in as requests come.')} />;
  const steps = [[stats.asked, 'Asked'], [stats.waiting, 'Waiting for a pastor'], [stats.assigned, 'Meeting arranged'], [stats.met, 'Met'], [stats.cancelled, 'Cancelled by the guest']] as const;
  const most = Math.max(1, ...stats.topics.map((x) => x.n));
  return (
    <>
      <div class="counts">{steps.map(([n, label]) => <div key={label}><b>{n}</b><span>{t(label)}</span></div>)}
        <div><b>{stats.minutes === null ? '–' : t('{n} min', { n: Math.max(1, stats.minutes) })}</b><span>{t('Usual wait for an answer')}</span></div></div>
      <div class="panels">
        <section class="panel"><h2>{t('What people ask about')}</h2>
          {stats.topics.length ? <ul class="bars">{stats.topics.map(({ topic, n }) => <li key={topic}><span>{t(TOPIC_NAMES[topic])}</span><b>{n}</b><i style={`width:${(n / most) * 100}%`} /></li>)}</ul>
            : <p class="muted">{t('Topics show once 5 people have asked, so nobody can be recognised.')}</p>}</section>
        <section class="panel"><h2>{t('Pastors')}</h2>
          {stats.pastors.length ? <ul class="who">{stats.pastors.map((p) => <li key={p.name}><span class="grow"><b>{p.name}</b></span><span>{t('{n} met, {m} to meet', { n: p.met, m: p.open })}</span></li>)}</ul> : <p class="muted">{t('Nobody has the pastor role yet.')}</p>}</section>
      </div>
    </>
  );
}
