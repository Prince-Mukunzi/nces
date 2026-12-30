import { useState } from 'preact/hooks';
import { clockLabel, daysLeft, localTime, momentOf, shiftStart } from '../../shared/time.ts';
import type { CareTicket, StaffCare, StaffState } from '../../shared/types.ts';
import { change } from './desk.ts';
import { PARTY_NAMES, TOPIC_NAMES } from './guest.tsx';
import { t } from './i18n.ts';
import { Tag } from './list.tsx';
import { PageHead } from './shell.tsx';
import { now, useClock } from './store.ts';
import { Where } from './team.tsx';
import { Button, Empty, Field, MomentPick, Phone, Select, Sheet, when } from './ui.tsx';

export function CarePage({ staff }: { staff: StaffState }) {
  useClock(30_000);
  const pastor = staff.me.roles.includes('care');
  const admin = staff.me.roles.includes('admin');
  const deacon = staff.me.roles.includes('deacon');
  return (
    <>
      <PageHead title={t(pastor ? 'Requests' : 'Pastor requests')} about={t(pastor || deacon ? 'What people write here stays with the pastors and deacons.' : 'Names, topics and notes stay with the pastors and deacons.')} />
      {pastor && <Queue staff={staff} />}
      {deacon && <Send staff={staff} />}
      {admin && <Tickets staff={staff} titled={pastor} />}
    </>
  );
}

const waited = (iso: string) => {
  const minutes = Math.max(1, Math.floor((now() - Date.parse(iso)) / 60_000));
  return minutes < 60 ? t('Waiting {n} min', { n: minutes }) : minutes < 2880 ? t('Waiting {n} h', { n: Math.floor(minutes / 60) }) : t('Waiting {n} days', { n: Math.floor(minutes / 1440) });
};

const firstTime = (staff: StaffState, c: StaffCare) => {
  const soon = Math.max(now() + 10 * 60_000, staff.event.openEarly ? 0 : shiftStart(staff.event, 1), Date.parse(c.meetAt ?? c.wanted ?? '') || 0);
  return localTime(Math.ceil(soon / 300_000) * 300_000);
};

const Asked = ({ care: c }: { care: StaffCare }) => (
  <>
    <div class="row between">{c.place || c.meetPlace ? <Where code={c.place || c.meetPlace} direction={c.direction} /> : <span class="grow"><b>{t('No place yet')}</b><br /><small>{t('Call to agree on a time and place.')}</small></span>}<b>{c.status === 'new' ? c.wanted ? when(c.wanted) : c.place ? t('Now') : '' : c.meetAt ? c.place ? clockLabel(Date.parse(c.meetAt)) : when(c.meetAt) : ''}</b></div>
    <p><b>{c.guest}</b>, {t(TOPIC_NAMES[c.topic])}{c.party && <><br />{t(PARTY_NAMES[c.party])}</>}</p><Phone number={c.phone} />
    {c.note && <p>{c.note}</p>}
  </>
);

function Queue({ staff }: { staff: StaffState }) {
  const [taking, setTaking] = useState<StaffCare | null>(null);
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const begin = (c: StaffCare) => {
    setTime(firstTime(staff, c));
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
      <Asked care={c} />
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

const OTHER = 'other';

function Send({ staff }: { staff: StaffState }) {
  const [sending, setSending] = useState<StaffCare | null>(null);
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const hasLogin = (staffId: string | null) => staff.pastors.some((p) => p.id === staffId);
  const begin = (c: StaffCare) => {
    const pastor = c.status === 'new' ? staff.pastors.find((p) => p.name === c.wants)?.id : hasLogin(c.staffId) ? c.staffId : null;
    setWho(pastor ?? (c.helper || !staff.pastors.length ? OTHER : ''));
    setName(pastor ? '' : c.helper);
    setTime(firstTime(staff, c));
    setPlace(c.meetPlace || c.place);
    setSending(c);
  };
  const going = who === OTHER ? name.trim() : '';
  const ready = (who === OTHER ? !!going : !!who) && /T\d/.test(time) && !!place.trim();
  const save = async (e: Event) => {
    e.preventDefault();
    if (!sending || !ready) return;
    const body = { status: 'assigned', was: sending.status, staffId: who === OTHER ? null : who, going, meetAt: momentOf(time), meetPlace: place };
    if (await change('POST', `/care/${sending.id}`, body, { label: `${t('Pastoral care')}: ${sending.guest}`, done: t('They can see who is coming.') })) setSending(null);
  };
  const set = (c: StaffCare, status: StaffCare['status']) => void change('POST', `/care/${c.id}`, { status, was: c.status }, { label: `${t('Pastoral care')}: ${c.guest}` });
  const waiting = staff.care.filter((c) => c.status === 'new');
  const taken = staff.care.filter((c) => c.status !== 'new');
  const earlier = staff.careWaiting - waiting.length;
  const card = (c: StaffCare) => (
    <article class={`card stack ${c.status === 'new' ? '' : 'out'}`} key={c.id}>
      <div class="row wrap">{c.status === 'new' ? <><Tag>{waited(c.createdAt)}</Tag>{c.wants && <Tag tone="warm">{t('Asked for {name}', { name: c.wants })}</Tag>}</> : <Tag tone="good">{t(c.status === 'met' ? 'Met: {name}' : 'Going: {name}', { name: c.helper })}</Tag>}</div>
      <Asked care={c} />
      {c.status === 'new' && <Button onClick={() => begin(c)}>{t('Say who is going')}</Button>}
      {c.status === 'assigned' && <div class="two"><Button onClick={() => set(c, 'met')}>{t('They’ve met')}</Button><Button kind="light" onClick={() => begin(c)}>{t('Change')}</Button></div>}
      {c.status === 'assigned' && <Button kind="text" onClick={() => set(c, 'new')}>{t('Nobody can go')}</Button>}
      {c.status === 'met' && <Button kind="light" onClick={() => set(c, 'closed')}>{t('Close')}</Button>}
    </article>
  );
  return (
    <>
      <section class="stack"><h2>{t('Waiting')}</h2>{waiting.length ? <div class="grid">{waiting.map(card)}</div> : <Empty icon="care" title={t('Nobody is waiting.')} text={t('New requests appear here by themselves.')} />}
        {earlier > 0 && <p class="muted">{earlier === 1 ? t('1 more person asked before deacons could see requests. The pastors have it.') : t('{n} more people asked before deacons could see requests. The pastors have them.', { n: earlier })}</p>}</section>
      {taken.length > 0 && <section class="stack"><h2>{t('Someone is going')}</h2><div class="grid">{taken.map(card)}</div></section>}
      {sending && <Sheet title={t('Who will meet {name}?', { name: sending.guest })} onClose={() => setSending(null)}>
        <form class="form" onSubmit={save}>
          {staff.pastors.length > 0 && <Select label={t('Who is going')} hint={t('Choose')} value={who} onPick={setWho} groups={[{ options: [...staff.pastors.map((p) => ({ value: p.id, label: p.name })), { value: OTHER, label: t('Someone else') }] }]} />}
          {who === OTHER && <Field label={t('Their name')} maxLength={80} value={name} onValue={setName} />}
          <MomentPick days={daysLeft(staff.event, now())} value={time} onValue={setTime} /><Field label={t('Where')} value={place} onValue={setPlace} />
          <Button type="submit" disabled={!ready}>{t('Tell the guest')}</Button></form></Sheet>}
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
