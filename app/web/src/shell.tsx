import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { shiftLabel, shiftNow, shiftStart } from '../../shared/time.ts';
import type { Role, StaffState } from '../../shared/types.ts';
import { act, say } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { needRooms } from './rooms.tsx';
import { clearProblem, flush, now, store, useStore } from './store.ts';
import { Button, Field, LangSwitch, Logo, Sheet, Skeleton } from './ui.tsx';

type Page = { key: string; icon: IconName; label: string; need: Role[]; bar?: Role[]; under?: string; count?: (s: StaffState) => number };
const PAGES: Page[] = [
  { key: 'board', icon: 'home', label: 'Home', need: ['admin'], bar: ['admin'] },
  { key: 'deliver', icon: 'food', label: 'Give out food', need: ['usher', 'admin'], bar: ['usher'], under: 'board' },
  { key: 'guests', icon: 'guests', label: 'Guests', need: ['usher', 'money', 'admin'], bar: ['usher', 'money', 'admin'] },
  { key: 'orders', icon: 'payments', label: 'Payments', need: ['money', 'hotel', 'admin'], bar: ['money', 'hotel', 'admin'], count: (s) => s.payments.filter((p) => p.status === 'checking').length + s.orders.filter((o) => o.status === 'stuck').length },
  { key: 'rooms', icon: 'room', label: 'Rooms', need: ['hotel'], bar: ['hotel'], count: (s) => needRooms(s.orders).length },
  { key: 'care', icon: 'care', label: 'Pastor requests', need: ['care', 'deacon', 'admin'], bar: ['care', 'deacon'], under: 'manage', count: (s) => (s.me.roles.includes('care') || s.me.roles.includes('deacon') ? s.care.filter((c) => c.status === 'new').length : s.careWaiting) },
  { key: 'manage', icon: 'event', label: 'Manage', need: ['admin'], bar: ['admin'] },
  { key: 'menu', icon: 'menu', label: 'Menu', need: ['admin'], under: 'manage' },
  { key: 'locations', icon: 'locations', label: 'Places', need: ['admin'], under: 'manage' },
  { key: 'people', icon: 'people', label: 'Team', need: ['admin'], under: 'manage' },
  { key: 'reports', icon: 'reports', label: 'Reports', need: ['money', 'admin'], under: 'manage' },
  { key: 'event', icon: 'event', label: 'Settings', need: ['admin'], under: 'manage' },
  { key: 'signs', icon: 'signs', label: 'Print QR signs', need: ['admin'], under: 'event' },
  { key: 'clear', icon: 'remove', label: 'Clear test data', need: ['admin'], under: 'event' },
  { key: 'help', icon: 'list', label: 'Help', need: ['usher', 'care', 'deacon', 'money', 'hotel', 'admin'] },
];
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase();
const roleName = (role: Role) => t({ usher: 'Volunteer', money: 'Desk and cashier', care: 'Pastor', deacon: 'Deacons and pastors', hotel: 'Hotel', admin: 'Admin' }[role]);
const allows = (roles: Role[], staff: StaffState) => roles.some((role) => staff.me.roles.includes(role));

/** Food sold in the app, now or before. */
export const hasFood = (staff: StaffState) => staff.event.sellFood || staff.orders.some((o) => o.kind === 'food' && o.status === 'paid');
// An admin has rooms under Places.
export const pagesFor = (staff: StaffState) => PAGES.filter((page) => allows(page.need, staff) && !(page.key === 'rooms' && allows(['admin'], staff)) && !(page.key === 'deliver' && !hasFood(staff)));
// An admin who is also a pastor reaches requests through Home and Manage, so a phone never gets more than five buttons.
const barFor = (staff: StaffState) => pagesFor(staff).filter((page) => allows(page.bar ?? [], staff) && !((page.key === 'care' || page.key === 'rooms') && allows(['admin'], staff)));

export function Shell({ staff, current, children }: { staff: StaffState; current: string; children: ComponentChildren }) {
  const [account, setAccount] = useState(false);
  const bar = barFor(staff);
  const page = PAGES.find((x) => x.key === current);
  const inBar = bar.some((x) => x.key === current);
  const above = inBar ? undefined : PAGES.find((x) => x.key === page?.under);
  // The wide sidebar has room for every page; a phone shows only the bar and reaches the rest through Manage.
  const side = pagesFor(staff).filter((x) => x.under !== 'event');
  const lit = (key: string) => key === current || (!inBar && (key === page?.under || (key === 'manage' && page?.under === 'event')));
  return (
    <div class="shell">
      <header class="topbar noprint">
        <Logo size={36} /><span class="grow" />
        <Sync /><LangSwitch />
        <button type="button" class="initials" aria-label={staff.me.name} onClick={() => setAccount(true)}>{initials(staff.me.name)}</button>
      </header>
      <nav class="tabs noprint" aria-label={t('Team')}>
        {side.map((x) => {
          const count = x.count?.(staff) ?? 0;
          const place = x.key === 'manage' ? 'narrow' : bar.includes(x) ? '' : 'broad';
          return <a key={x.key} class={`${place} ${lit(x.key) ? 'lit' : ''}`} href={`#/team/${x.key}`} aria-current={x.key === current || (x.key === 'event' && page?.under === 'event') ? 'page' : undefined}><Icon name={x.icon} /><span>{t(x.label)}</span>{count > 0 && <span class="badge">{count}</span>}</a>;
        })}
      </nav>
      <main>
        {above && <a class={`backlink noprint ${side.some((x) => x.key === current) ? 'narrow' : ''}`} href={`#/team/${above.key}`}><Icon name="back" size={20} />{t(above.label)}</a>}
        {current === 'board' && !staff.me.hasPassword && <div class="card yellow row between wrap noprint"><span class="grow">{t('Set a password, so you can still get in if you lose this phone.')}</span><Button kind="light" class="small" onClick={() => setAccount(true)}>{t('Set a password')}</Button></div>}
        {children}
      </main>
      {account && <Account staff={staff} onClose={() => setAccount(false)} />}
    </div>
  );
}

function Account({ staff, onClose }: { staff: StaffState; onClose: () => void }) {
  const { me, event } = staff;
  const left = me.shifts.filter((n) => shiftStart(event, n + 1) > now()).sort((a, b) => a - b);
  const [first, ...later] = left;
  const label = (n: number) => shiftLabel(event, n, lang());
  const links: [string, string, IconName][] = [['#/team/help', t('Help'), 'list'], ['#/map', t('Find a place'), 'map'], ['#/', t('Guest screens'), 'home']];
  return (
    <Sheet title={t('My account')} onClose={onClose}>
      <div class="who"><span class="initials">{initials(me.name)}</span><span class="grow"><b>{me.name}</b><small>{me.roles.map(roleName).join(', ')}</small></span></div>
      {first !== undefined && <div class="next-shift"><small>{t(first === shiftNow(event, now()) ? 'Your shift now' : 'Your next shift')}</small><b>{label(first)}</b>
        {later.length > 0 && <details><summary>{later.length === 1 ? t('1 more shift') : t('{n} more shifts', { n: later.length })}</summary>{later.map((n) => <p key={n}>{label(n)}</p>)}</details>}</div>}
      <nav class="links">{links.map(([to, text, icon]) => <a key={to} href={to} onClick={onClose}><Icon name={icon} /><span class="grow">{text}</span><Icon name="next" size={20} /></a>)}</nav>
      {!me.shared && <PasswordForm has={me.hasPassword} />}
    </Sheet>
  );
}

function PasswordForm({ has }: { has: boolean }) {
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const save = async (e: Event) => {
    e.preventDefault();
    if (!await act('PUT', '/password', { password, current })) return;
    setPassword('');
    setCurrent('');
    say(t('Password saved'));
  };
  return (
    <details open={!has}><summary>{t(has ? 'Change my password' : 'Set a password')}</summary>
      <form class="form" onSubmit={save}>
        <p class="muted">{t('Sign in at {address} with your phone number and this password. Signing in on another phone signs this one out.', { address: `${location.host}/admin` })}</p>
        {has && <Field label={t('Current password')} name="password" type="password" autoComplete="current-password" maxLength={100} value={current} onValue={setCurrent} />}
        <Field label={t('New password')} name="new-password" type="password" autoComplete="new-password" maxLength={100} hint={t('At least 8 characters, with at least one letter. Not your MoMo PIN.')} value={password} onValue={setPassword} />
        <Button type="submit" disabled={!password || (has && !current)}>{t('Save')}</Button>
      </form></details>
  );
}

function Sync() {
  const { offline, jobs, problems } = useStore();
  const [open, setOpen] = useState(false);
  const failed = problems.filter((p) => p.key.startsWith('staff:') && p.label);
  const n = jobs.length;
  const text = failed.length ? t('{n} didn’t go through', { n: failed.length }) : offline ? n ? t('Offline, {n} waiting', { n }) : t('Offline') : n ? t('Sending {n}', { n }) : t('Up to date');
  return (
    <>
      <button type="button" class={`sync ${failed.length ? 'bad' : offline || n ? 'busy' : ''}`} aria-label={text} onClick={() => setOpen(true)}>
        <Icon name={failed.length ? 'alert' : offline ? 'offline' : n ? 'waiting' : 'done'} size={20} /><span role="status">{text}</span></button>
      {open && <Sheet title={t('Saving your work')} onClose={() => setOpen(false)}>
        <p>{t(offline ? 'There’s no internet. Keep working: changes stay on this phone and send by themselves later.' : n ? 'These are being sent now.' : 'Everything on this phone has been sent.')}</p>
        {failed.length > 0 && <section class="stack"><h3>{t('Didn’t go through')}</h3>{failed.map((p) => (
          <div class="card out row between" key={p.key}><span class="grow"><b>{p.label}</b><br /><small>{t(p.message)}</small></span><Button kind="light" class="small" onClick={() => clearProblem(p.key)}>{t('OK')}</Button></div>
        ))}</section>}
        {n > 0 && <section class="stack"><h3>{t('Waiting to send')}</h3><div class="list">{jobs.map((job) => <div class="item" key={job.id}><Icon name="waiting" /><span>{job.label ?? t('A guest’s order or details')}</span></div>)}</div></section>}
        {n > 0 && <Button onClick={() => { void flush(); }}>{t('Try now')}</Button>}
        {!n && !failed.length && store.staff && <Button kind="light" onClick={() => setOpen(false)}>{t('OK')}</Button>}
      </Sheet>}
    </>
  );
}

export const ShellSkeleton = ({ children }: { children: ComponentChildren }) => (
  <div class="shell"><header class="topbar"><Logo size={36} /><b class="grow">{t('Team screens')}</b></header><main>{children}</main></div>
);

export const PageHead = ({ title, about, children }: { title: string; about?: ComponentChildren | undefined; children?: ComponentChildren }) => (
  <div class="page-head"><div class="grow"><h1>{title}</h1>{about && <p class="muted">{about}</p>}</div>{children && <div class="row wrap noprint">{children}</div>}</div>
);
