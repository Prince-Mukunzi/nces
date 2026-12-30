import { useState } from 'preact/hooks';
import { hotelOnly } from '../../shared/money.ts';
import { shiftLabel } from '../../shared/time.ts';
import type { EventInfo, Role, StaffState, TeamMember } from '../../shared/types.ts';
import { act, change, say } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { DataView, Tag } from './list.tsx';
import { PageHead } from './shell.tsx';
import { uuid } from './store.ts';
import { Button, Chips, Field, Phone, Sheet, Switch } from './ui.tsx';

const ROLES: [Role, string, string][] = [['usher', 'Volunteer', 'Checks bookings in and books for people'], ['money', 'Desk and cashier', 'Checks payments and helps walk-ins'], ['hotel', 'Hotel', 'Rooms only: checks room payments, gives room numbers and checks guests in'], ['care', 'Pastor', 'Sees who asked for a pastor'], ['admin', 'Admin', 'Changes everything, but never sees what people tell pastors']];
const SHARED = 'Deacons and pastors';
const roleOf = (role: Role, language = lang()) => t(role === 'deacon' ? SHARED : ROLES.find(([r]) => r === role)?.[1] ?? '', {}, language);
const digits = (v: string) => v.replace(/\D/g, '');
const flip = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
const flipShift = (list: number[], n: number) => flip(list, n).sort((a, b) => a - b);

type Draft = Pick<TeamMember, 'id' | 'name' | 'phone' | 'roles' | 'shifts' | 'active' | 'username'>;
const body = ({ name, phone, roles, shifts, active, username }: Draft) => ({ name, phone, roles, shifts, active, username });

type Invite = { person: Draft; password: string };

/** Easy to read out and type, such as "kamo4827". No letters or numbers that look alike. */
const easyPassword = () => {
  const pick = (from: string) => from.charAt(Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32 * from.length));
  const [sound, vowel, number] = ['bdfghkmnprstz', 'aeu', '2346789'];
  return [sound, vowel, sound, vowel, number, number, number, number].map(pick).join('');
};

export function People({ staff }: { staff: StaffState }) {
  const [person, setPerson] = useState<Draft | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [password, setPassword] = useState('');
  const open = (p: Draft) => { setPassword(p.id ? '' : easyPassword()); setPerson(p); };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!person) return;
    if (!person.roles.length) return say(t('Choose what they can do.'), { bad: true });
    if (person.id && !password) { if (await change('PUT', `/team/${person.id}`, body(person), { label: `${t('Team')}: ${person.name}`, done: t('Saved') })) setPerson(null); return; }
    const saved = { ...person, id: person.id || uuid(), username: person.username && person.username.trim().toLowerCase() };
    if (!await act('PUT', `/team/${saved.id}`, { ...body(saved), password })) return;
    setPerson(null);
    setInvite({ person: saved, password });
  };
  const remove = async (p: Draft) => { if (await change('DELETE', `/team/${p.id}`, {}, { label: `${t('Remove')}: ${p.name}`, done: t('{name} removed', { name: p.name }) })) setPerson(null); };
  const add = () => open({ id: '', name: '', phone: '', roles: ['usher'], shifts: [], active: true, username: null });
  const addShared = () => open({ id: '', name: t('Deacons and pastors'), phone: '', roles: ['deacon'], shifts: [], active: true, username: 'deacons' });
  const shared = person?.username != null;
  const without = staff.team.filter((m) => m.active && !m.username && !m.shifts.length && !hotelOnly(m.roles)).length;
  return (
    <>
      <PageHead title={t('Team')} about={t('Who serves, and when')}>{!staff.team.some((m) => m.username) && <Button kind="light" onClick={addShared}>{t('Shared login for deacons')}</Button>}<Button onClick={add}><Icon name="addPerson" />{t('Give someone access')}</Button></PageHead>
      {without > 0 && <p class="card yellow">{without === 1 ? t('1 person has no shift, so they count as always on duty.') : t('{n} people have no shift, so they count as always on duty.', { n: without })}</p>}
      <DataView name="team" rows={staff.team} id={(m) => m.id} onOpen={open} empty={{ icon: 'people', title: t('Nobody here yet'), children: <Button onClick={add}>{t('Give someone access')}</Button> }} columns={[
        { label: t('Name'), spot: 'main', cell: (m) => <b>{m.name}</b>, sort: (m) => m.name },
        { label: t('What can they do?'), spot: 'sub', cell: (m) => m.roles.map((r) => roleOf(r)).join(', '), sort: (m) => m.roles.join() },
        { label: t('Shifts'), spot: 'sub', cell: (m) => (m.username ? t('Shared login') : m.shifts.length ? `${t('Shifts')} ${m.shifts.join(', ')}` : t('No shift yet')), sort: (m) => m.shifts.join() },
        { label: t('Phone'), cell: (m) => m.username ?? <Phone number={m.phone} /> },
        { label: t('Signed in'), spot: 'sub', cell: (m) => (m.joined ? <Tag tone="good">{t('Signed in')}</Tag> : <Tag>{t('Not signed in yet')}</Tag>), sort: (m) => Number(m.joined) },
        { label: t('Access'), spot: 'side', cell: (m) => <Switch on={m.active} label={`${t('Access')}: ${m.name}`} text={t(m.active ? 'On' : 'Off')} onFlip={(active) => void change('PUT', `/team/${m.id}`, body({ ...m, active }), { label: `${t('Access')}: ${m.name}` })} />, sort: (m) => Number(!m.active) },
      ]} />
      {person && <Sheet title={person.id ? person.name : t(shared ? 'Shared login for deacons' : 'Give someone access')} onClose={() => setPerson(null)}><form class="form" onSubmit={save}>
        {shared && <p>{t('Everyone uses the same username and password, on as many phones as they like. They see who asked for a pastor, with the phone number, topic and note, and nothing else.')}</p>}
        <Field label={t('Name')} value={person.name} onValue={(name) => setPerson({ ...person, name })} />
        {shared ? <Field label={t('Username')} autoComplete="off" autoCapitalize="none" spellcheck={false} maxLength={30} hint={t('At least 3 small letters or numbers, starting with a letter. No spaces.')} value={person.username ?? ''} onValue={(username) => setPerson({ ...person, username })} />
          : <Field label={t('Phone')} type="tel" inputMode="tel" value={person.phone} onValue={(phone) => setPerson({ ...person, phone })} />}
        {password || !person.id ? <Field label={t(person.id ? 'New password' : 'Password')} name="team-password" autoComplete="off" autoCapitalize="none" spellcheck={false} maxLength={100} hint={t(person.id ? shared ? 'It replaces the old one and signs out every phone that used it.' : 'It replaces the old one and signs them out.' : shared ? 'Everyone signs in with the username and this. Change it if you like.' : 'They sign in with their phone number and this. Change it if you like.')} value={password} onValue={setPassword} />
          : <Button kind="light" onClick={() => setPassword(easyPassword())}>{t('Give a new password')}</Button>}
        {!shared && <><h3>{t('What can they do?')}</h3><div class="stack">{ROLES.map(([role, label, about]) => <label class="check" key={role}><input type="checkbox" checked={person.roles.includes(role)} onChange={() => setPerson({ ...person, roles: flip(person.roles, role) })} /><span>{t(label)}<br /><small>{t(about)}</small></span></label>)}</div>
        <h3>{t('Which shifts do they work?')}</h3><Chips label={t('Which shifts do they work?')} value={person.shifts} options={Array.from({ length: staff.event.shifts }, (_, i) => ({ value: i + 1, label: `${i + 1}. ${shiftLabel(staff.event, i + 1, lang())}` }))} onPick={(n) => setPerson({ ...person, shifts: flipShift(person.shifts, n) })} /></>}
        <Button type="submit" disabled={!person.name.trim() || (!person.id && !password)}>{t(person.id ? 'Save' : 'Give access')}</Button>
        {person.id && <Button kind="text" onClick={() => remove(person)}>{t('Remove')}</Button>}</form></Sheet>}
      {invite && <InviteSheet invite={invite} staff={staff} onClose={() => setInvite(null)} />}
    </>
  );
}

const WORDING = {
  en: 'Hello {name}, thank you for serving at {event}.\n\nYour work: {work}\nYour shifts: {shifts}\n\nSign in here: {link}\nPhone number: {phone}\nPassword: {password}\n\nPlease don’t share it.',
  rw: 'Muraho {name}, murakoze kwitanga muri {event}.\n\nUmurimo wawe: {work}\nIgihe ukoreramo: {shifts}\n\nInjirira hano: {link}\nNimero ya telefoni: {phone}\nIjambo ry’ibanga: {password}\n\nNtuyihe undi muntu.',
};
const SHARED_WORDING: typeof WORDING = {
  en: 'Dear deacons and pastors of {event},\n\nHere you can see who asked for a pastor, and say who is going.\n\nSign in here: {link}\nUsername: {phone}\nPassword: {password}\n\nWhat people write is private. Please don’t forward this message.',
  rw: 'Badiyakoni n’abapasiteri ba {event},\n\nHano murabona abasabye pasiteri, mukavuga ugiye kubareba.\n\nInjirira hano: {link}\nIzina ryo kwinjira: {phone}\nIjambo ry’ibanga: {password}\n\nIbyo abantu bandika ni ibanga. Ntimwohereze ubu butumwa ahandi.',
};
type Wording = 'en' | 'rw' | 'ours';

const shiftsText = (event: EventInfo, shifts: number[], language: 'en' | 'rw') => (shifts.length ? shifts.map((n) => `\n- ${shiftLabel(event, n, language)}`).join('') : language === 'rw' ? 'tuzabikumenyesha' : 'we’ll tell you');

function InviteSheet({ invite, staff, onClose }: { invite: Invite; staff: StaffState; onClose: () => void }) {
  const { person, password } = invite;
  const link = `${location.origin}/admin`;
  const phone = person.username ?? person.phone.replace(/^\+250/, '0');
  // Wording saved when invites held a PIN no longer fits.
  const ours = !person.username && staff.inviteText.includes('{password}');
  const [wording, setWording] = useState<Wording>(ours ? 'ours' : lang());
  const blanksFor = (w: Wording): Record<string, string> => {
    const language = w === 'ours' ? lang() : w;
    return { name: person.name, event: staff.event.name, work: person.roles.map((r) => roleOf(r, language)).join(', '), shifts: shiftsText(staff.event, person.shifts, language), link, phone, password };
  };
  const blanks = blanksFor(wording);
  const fill = (w: Wording) => textOf(w).replace(/\{(\w+)\}/g, (blank, key: string) => blanksFor(w)[key] ?? blank);
  const textOf = (w: Wording) => (w === 'ours' ? staff.inviteText : (person.username ? SHARED_WORDING : WORDING)[w]);
  const [text, setText] = useState(fill(wording));
  const pick = (w: Wording) => {
    setWording(w);
    setText(fill(w));
  };
  const complete = text.includes(link) && text.includes(password);
  const template = () => ['link', 'password', 'phone', 'name', 'shifts', 'event', 'work'].reduce((made, key) => (blanks[key] ? made.split(blanks[key]).join(`{${key}}`) : made), text);
  const keep = () => void change('PUT', '/invite-text', { text: template() }, { label: t('Invite wording'), done: t('Next invites start with this wording.') });
  const copy = async () => { try { await navigator.clipboard.writeText(text); say(t('Copied')); } catch { say(t('Press and hold the text to copy it.'), { bad: true }); } };
  return (
    <Sheet title={t('Send this to {name}', { name: person.name })} onClose={onClose}>
      <div class="form">
        <Chips label={t('Wording')} value={wording} options={[...(ours ? [{ value: 'ours' as Wording, label: t('Our wording') }] : []), { value: 'rw' as Wording, label: 'Kinyarwanda' }, { value: 'en' as Wording, label: 'English' }]} onPick={pick} />
        <label class="field"><span>{t('Your message. Change anything you like.')}</span><textarea class="tall" maxLength={1000} value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        {!complete && <p class="error" role="alert">{t('Keep the address and the password in the message, or they can’t sign in.')}</p>}
        <a class={`btn main ${complete ? '' : 'off'}`} aria-disabled={!complete} {...(complete ? { href: `https://wa.me/${person.username ? '' : digits(person.phone).replace(/^0/, '250')}?text=${encodeURIComponent(text)}` } : {})} target="_blank" rel="noreferrer"><Icon name="talk" />{t('Send on WhatsApp')}</a>
        <Button kind="light" disabled={!complete} onClick={copy}><Icon name="paste" />{t('Copy')}</Button>
        {complete && !person.username && template() !== textOf(wording) && <Button kind="text" onClick={keep}>{t('Use this wording for everyone')}</Button>}
        <small>{t('You won’t see this password again. If they forget it, give them a new one.')}</small>
      </div>
    </Sheet>
  );
}
