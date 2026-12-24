import { useState } from 'preact/hooks';
import { shiftLabel, shiftNow } from '../../shared/time.ts';
import type { EventInfo, Role, StaffState, TeamMember } from '../../shared/types.ts';
import { dayOfShift, hoursOf } from './charts.tsx';
import { act, change, say } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DataView, Filters, Tag } from './list.tsx';
import { PageHead } from './shell.tsx';
import { now, uuid } from './store.ts';
import { Button, Chips, Field, Phone, Sheet, Switch } from './ui.tsx';

const ROLES: [Role, string, string][] = [['usher', 'Volunteer', 'Delivers food and checks bookings in'], ['money', 'Desk and cashier', 'Checks payments and helps walk-ins'], ['care', 'Pastor', 'Sees who asked for a pastor'], ['admin', 'Admin', 'Changes everything, but never sees what people tell pastors']];
const roleOf = (role: Role, language = lang()) => t(ROLES.find(([r]) => r === role)?.[1] ?? '', {}, language);
const digits = (v: string) => v.replace(/\D/g, '');
const flip = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
const flipShift = (list: number[], n: number) => flip(list, n).sort((a, b) => a - b);

type Draft = Pick<TeamMember, 'id' | 'name' | 'phone' | 'roles' | 'shifts' | 'active'>;
const body = ({ name, phone, roles, shifts, active }: Draft) => ({ name, phone, roles, shifts, active });
const saveShifts = (m: TeamMember, shifts: number[]) => void change('PUT', `/team/${m.id}`, body({ ...m, shifts }), { label: `${t('Shifts')}: ${m.name}` });

type Invite = { person: Draft; link: string; pin: string };
type Show = 'people' | 'shifts';

export function People({ staff }: { staff: StaffState }) {
  const [show, setShow] = useState<Show>('people');
  const [person, setPerson] = useState<Draft | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const makeLink = async (p: Draft) => {
    const made = await act('POST', `/team/${p.id}/invite`) as { link: string; pin: string } | null;
    if (made) { setPerson(null); setInvite({ person: p, ...made }); }
  };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!person) return;
    if (!person.roles.length) return say(t('Choose what they can do.'), { bad: true });
    if (person.id) { if (await change('PUT', `/team/${person.id}`, body(person), { label: `${t('Team')}: ${person.name}`, done: t('Saved') })) setPerson(null); return; }
    const added = { ...person, id: uuid() };
    if (await act('PUT', `/team/${added.id}`, body(added))) await makeLink(added);
  };
  const remove = async (p: Draft) => { if (await change('DELETE', `/team/${p.id}`, {}, { label: `${t('Remove')}: ${p.name}`, done: t('{name} removed', { name: p.name }) })) setPerson(null); };
  const add = () => setPerson({ id: '', name: '', phone: '', roles: ['usher'], shifts: [], active: true });
  const without = staff.team.filter((m) => m.active && !m.shifts.length).length;
  return (
    <>
      <PageHead title={t('Team')} about={t('Who serves, and when')}><Button onClick={add}><Icon name="addPerson" />{t('Give someone access')}</Button></PageHead>
      <Filters label={t('Team')} value={show} onPick={setShow} options={[{ value: 'people', label: t('People'), count: staff.team.length }, { value: 'shifts', label: t('Shifts'), count: staff.event.shifts }]} />
      {without > 0 && <p class="card yellow">{without === 1 ? t('1 person has no shift, so they count as always on duty.') : t('{n} people have no shift, so they count as always on duty.', { n: without })}</p>}
      {show === 'shifts' ? <Roster staff={staff} /> : <DataView name="team" rows={staff.team} id={(m) => m.id} onOpen={setPerson} empty={{ icon: 'people', title: t('Nobody here yet'), children: <Button onClick={add}>{t('Give someone access')}</Button> }} columns={[
        { label: t('Name'), spot: 'main', cell: (m) => <b>{m.name}</b>, sort: (m) => m.name },
        { label: t('What can they do?'), spot: 'sub', cell: (m) => m.roles.map((r) => roleOf(r)).join(', '), sort: (m) => m.roles.join() },
        { label: t('Shifts'), spot: 'sub', cell: (m) => (m.shifts.length ? `${t('Shifts')} ${m.shifts.join(', ')}` : t('No shift yet')), sort: (m) => m.shifts.join() },
        { label: t('Phone'), cell: (m) => <Phone number={m.phone} /> },
        { label: t('Link'), spot: 'sub', cell: (m) => (m.joined ? <Tag tone="good">{t('Joined')}</Tag> : <Tag>{t('Hasn’t opened the link')}</Tag>), sort: (m) => Number(m.joined) },
        { label: t('Access'), spot: 'side', cell: (m) => <Switch on={m.active} label={`${t('Access')}: ${m.name}`} text={t(m.active ? 'On' : 'Off')} onFlip={(active) => void change('PUT', `/team/${m.id}`, body({ ...m, active }), { label: `${t('Access')}: ${m.name}` })} />, sort: (m) => Number(!m.active) },
      ]} />}
      {person && <Sheet title={person.id ? person.name : t('Give someone access')} onClose={() => setPerson(null)}><form class="form" onSubmit={save}>
        <Field label={t('Name')} value={person.name} onValue={(name) => setPerson({ ...person, name })} /><Field label={t('Phone')} type="tel" inputMode="tel" value={person.phone} onValue={(phone) => setPerson({ ...person, phone })} />
        <h3>{t('What can they do?')}</h3><div class="stack">{ROLES.map(([role, label, about]) => <label class="check" key={role}><input type="checkbox" checked={person.roles.includes(role)} onChange={() => setPerson({ ...person, roles: flip(person.roles, role) })} /><span>{t(label)}<br /><small>{t(about)}</small></span></label>)}</div>
        <h3>{t('Which shifts do they work?')}</h3><Chips label={t('Which shifts do they work?')} value={person.shifts} options={Array.from({ length: staff.event.shifts }, (_, i) => ({ value: i + 1, label: `${i + 1}. ${shiftLabel(staff.event, i + 1, lang())}` }))} onPick={(n) => setPerson({ ...person, shifts: flipShift(person.shifts, n) })} />
        <Button type="submit" disabled={!person.name.trim()}>{t(person.id ? 'Save' : 'Give access')}</Button>
        {person.id && <Button kind="light" onClick={() => makeLink(person)}>{t('Make a new link and PIN')}</Button>}{person.id && <Button kind="text" onClick={() => remove(person)}>{t('Remove')}</Button>}</form></Sheet>}
      {invite && <InviteSheet invite={invite} staff={staff} onClose={() => setInvite(null)} />}
    </>
  );
}

function Roster({ staff }: { staff: StaffState }) {
  const [open, setOpen] = useState<number | null>(null);
  const { event } = staff;
  const current = shiftNow(event, now());
  const team = staff.team.filter((m) => m.active);
  const on = (n: number) => team.filter((m) => m.shifts.includes(n));
  return (
    <>
      <p class="muted">{t('Tap a shift to choose who works in it.')}</p>
      <div class="grid">{Array.from({ length: event.shifts }, (_, i) => i + 1).map((n) => {
        const missing = (['usher', 'money', 'care'] as const).filter((role) => !on(n).some((m) => m.roles.includes(role)));
        return <button type="button" class="card out roster" key={n} onClick={() => setOpen(n)}>
          <span class="row between wrap"><b>{n}. {dayOfShift(event, n)}</b>{n === current && <Tag tone="warm">{t('Now')}</Tag>}</span><span>{hoursOf(event, n)}</span>
          {ROLES.map(([role, label]) => { const names = on(n).filter((m) => m.roles.includes(role)).map((m) => m.name); return names.length > 0 && <span key={role}><small>{t(label)}</small><br /><b>{names.join(', ')}</b></span>; })}
          {missing.length > 0 && <span class="missing"><Icon name="alert" size={20} />{t('Nobody yet')}: {missing.map((r) => roleOf(r)).join(', ')}</span>}
        </button>;
      })}</div>
      {open !== null && <Sheet title={`${dayOfShift(event, open)}, ${hoursOf(event, open)}`} onClose={() => setOpen(null)}>
        <div class="stack">{team.map((m) => <label class="check" key={m.id}><input type="checkbox" checked={m.shifts.includes(open)} onChange={() => saveShifts(m, flipShift(m.shifts, open))} /><span>{m.name}<br /><small>{m.roles.map((r) => roleOf(r)).join(', ')}</small></span></label>)}</div>
        <Button onClick={() => setOpen(null)}>{t('Done')}</Button></Sheet>}
    </>
  );
}

const WORDING = {
  en: 'Hello {name}, thank you for serving at {event}.\n\nYour work: {work}\nYour shifts: {shifts}\n\n1. Open this link on your own phone: {link}\n2. Enter this PIN: {pin}\n\nThe link works once, within 7 days. Please don’t share it.',
  rw: 'Muraho {name}, murakoze kwitanga muri {event}.\n\nUmurimo wawe: {work}\nIgihe ukoreramo: {shifts}\n\n1. Fungura iyi link kuri telefoni yawe: {link}\n2. Andika iyi PIN: {pin}\n\nLink ikora rimwe gusa, mu minsi 7. Ntuyihe undi muntu.',
};
type Wording = 'en' | 'rw' | 'ours';

const shiftsText = (event: EventInfo, shifts: number[], language: 'en' | 'rw') => (shifts.length ? shifts.map((n) => `\n- ${shiftLabel(event, n, language)}`).join('') : language === 'rw' ? 'tuzabikumenyesha' : 'we’ll tell you');

function InviteSheet({ invite, staff, onClose }: { invite: Invite; staff: StaffState; onClose: () => void }) {
  const { person, link, pin } = invite;
  const [wording, setWording] = useState<Wording>(staff.inviteText ? 'ours' : lang());
  const blanksFor = (w: Wording): Record<string, string> => {
    const language = w === 'ours' ? lang() : w;
    return { name: person.name, event: staff.event.name, work: person.roles.map((r) => roleOf(r, language)).join(', '), shifts: shiftsText(staff.event, person.shifts, language), link, pin };
  };
  const blanks = blanksFor(wording);
  const fill = (w: Wording) => textOf(w).replace(/\{(\w+)\}/g, (blank, key: string) => blanksFor(w)[key] ?? blank);
  const textOf = (w: Wording) => (w === 'ours' ? staff.inviteText : WORDING[w]);
  const [text, setText] = useState(fill(wording));
  const pick = (w: Wording) => {
    setWording(w);
    setText(fill(w));
  };
  const complete = text.includes(link) && text.includes(pin);
  const template = () => ['link', 'pin', 'name', 'shifts', 'event', 'work'].reduce((made, key) => (blanks[key] ? made.split(blanks[key]).join(`{${key}}`) : made), text);
  const keep = () => void change('PUT', '/invite-text', { text: template() }, { label: t('Invite wording'), done: t('Next invites start with this wording.') });
  const copy = async () => { try { await navigator.clipboard.writeText(text); say(t('Copied')); } catch { say(t('Press and hold the text to copy it.'), { bad: true }); } };
  return (
    <Sheet title={t('Invite {name}', { name: person.name })} onClose={onClose}>
      <div class="form">
        <Chips label={t('Wording')} value={wording} options={[...(staff.inviteText ? [{ value: 'ours' as Wording, label: t('Our wording') }] : []), { value: 'rw' as Wording, label: 'Kinyarwanda' }, { value: 'en' as Wording, label: 'English' }]} onPick={pick} />
        <label class="field"><span>{t('Your message. Change anything you like.')}</span><textarea class="tall" maxLength={1000} value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        {!complete && <p class="error" role="alert">{t('Keep the link and the PIN in the message, or they can’t join.')}</p>}
        <a class={`btn main ${complete ? '' : 'off'}`} aria-disabled={!complete} {...(complete ? { href: `https://wa.me/${digits(person.phone).replace(/^0/, '250')}?text=${encodeURIComponent(text)}` } : {})} target="_blank" rel="noreferrer"><Icon name="talk" />{t('Send on WhatsApp')}</a>
        <Button kind="light" disabled={!complete} onClick={copy}><Icon name="paste" />{t('Copy')}</Button>
        {complete && template() !== textOf(wording) && <Button kind="text" onClick={keep}>{t('Use this wording for everyone')}</Button>}
        <small>{t('It works once, on one phone, within 7 days. You won’t see the PIN again.')}</small>
      </div>
    </Sheet>
  );
}
