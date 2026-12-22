import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Role, StaffState } from '../../shared/types.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { canScan } from './scan.tsx';
import { clearProblem, flush, store, useStore } from './store.ts';
import { Button, LangSwitch, Logo, Sheet, Skeleton } from './ui.tsx';

type Tab = { key: string; group: string; icon: IconName; label: string; need: Role[]; count?: (s: StaffState) => number };
const TABS: Tab[] = [
  { key: 'board', group: 'Now', icon: 'board', label: 'Today', need: ['usher', 'care', 'money', 'admin'] },
  { key: 'deliver', group: 'Now', icon: 'deliver', label: 'Deliver', need: ['usher', 'admin'], count: (s) => s.orders.filter((o) => o.kind === 'food' && o.status === 'paid' && o.stage === 'new').length },
  { key: 'payments', group: 'Now', icon: 'payments', label: 'Payments', need: ['money', 'admin'], count: (s) => s.payments.filter((p) => p.status === 'checking').length },
  { key: 'orders', group: 'Now', icon: 'orders', label: 'Orders', need: ['admin', 'money'], count: (s) => s.orders.filter((o) => o.status === 'stuck').length },
  { key: 'care', group: 'Now', icon: 'care', label: 'Pastoral care', need: ['care', 'admin'], count: (s) => (s.me.roles.includes('admin') ? s.careWaiting : s.care.filter((c) => c.status === 'new').length) },
  { key: 'guests', group: 'People', icon: 'guests', label: 'Guests', need: ['usher', 'money', 'admin'] },
  { key: 'people', group: 'People', icon: 'people', label: 'Team', need: ['admin'] },
  { key: 'log', group: 'People', icon: 'log', label: 'Desk log', need: ['usher', 'care', 'money', 'admin'] },
  { key: 'menu', group: 'Set up', icon: 'menu', label: 'Menu', need: ['admin'] },
  { key: 'locations', group: 'Set up', icon: 'locations', label: 'Locations', need: ['admin'] },
  { key: 'signs', group: 'Set up', icon: 'signs', label: 'Print QR signs', need: ['admin'] },
  { key: 'event', group: 'Set up', icon: 'event', label: 'Event', need: ['admin'] },
  { key: 'story', group: 'Records', icon: 'story', label: 'Our story', need: ['admin'] },
  { key: 'reports', group: 'Records', icon: 'reports', label: 'Reports', need: ['money', 'admin'] },
  { key: 'activity', group: 'Records', icon: 'clock', label: 'Activity log', need: ['admin'] },
  { key: 'clear', group: 'Records', icon: 'remove', label: 'Clear test data', need: ['admin'] },
  { key: 'help', group: 'Help', icon: 'list', label: 'Help', need: ['usher', 'care', 'money', 'admin'] },
];
const GROUPS = ['Now', 'People', 'Set up', 'Records'];
const groupName = (group: string) => t({ Now: 'Now', People: 'People', 'Set up': 'Set up', Records: 'Records', Help: 'Help' }[group] ?? group);
const roleName = (role: Role) => t({ usher: 'Volunteer', money: 'Desk and cashier', care: 'Pastor', admin: 'Admin' }[role]);

export const tabsFor = (staff: StaffState) => TABS.filter((tab) => tab.need.some((role) => staff.me.roles.includes(role)));

const narrow = matchMedia('(max-width: 859px)');
const remembered = () => { try { return localStorage.getItem('sidebar') !== 'closed'; } catch { return true; } };

export function Shell({ staff, current, children }: { staff: StaffState; current: string; children: ComponentChildren }) {
  const [wide, setWide] = useState(remembered);
  const [drawer, setDrawer] = useState(false);
  const side = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tabs = tabsFor(staff);
  const tab = tabs.find((x) => x.key === current);
  const nameOf = (x: Tab) => t(x.key === 'board' && !staff.me.roles.includes('admin') ? 'My shift' : x.label);

  const toggle = () => {
    if (narrow.matches) return setDrawer((open) => !open);
    setWide((open) => {
      try { localStorage.setItem('sidebar', open ? 'closed' : 'open'); } catch { /* storage can be blocked */ }
      return !open;
    });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'b' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); toggle(); }
      if (e.key === 'Escape') setDrawer(false);
    };
    const widened = () => setDrawer(false);
    addEventListener('keydown', onKey);
    narrow.addEventListener?.('change', widened);
    return () => { removeEventListener('keydown', onKey); narrow.removeEventListener?.('change', widened); };
  }, []);
  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    if (drawer) side.current?.querySelector<HTMLElement>('[aria-current=page]')?.focus();
    return () => { document.body.style.overflow = ''; };
  }, [drawer]);
  const close = () => { if (drawer) { setDrawer(false); trigger.current?.focus(); } };

  return (
    <div class="shell" data-wide={wide} data-drawer={drawer}>
      {drawer && <div class="side-veil noprint" onClick={close} />}
      <aside class="side noprint" ref={side} id="sidebar">
        <div class="side-head"><Logo size={38} /><span class="side-text"><b>{staff.event.church.split(',')[0]}</b><small>{t('Team screens')}</small></span>
          <button type="button" class="side-close" aria-label={t('Close')} onClick={close}><Icon name="close" /></button></div>
        <nav class="side-body" aria-label={t('Team')}>
          {GROUPS.map((group) => {
            const links = tabs.filter((x) => x.group === group);
            return links.length > 0 && <div class="side-group" key={group}><h2 class="side-text">{groupName(group)}</h2>
              {links.map((x) => {
                const count = x.count?.(staff) ?? 0;
                return <a key={x.key} href={`#/team/${x.key}`} data-tip={nameOf(x)} aria-current={x.key === current ? 'page' : undefined} onClick={close}><Icon name={x.icon} /><span class="side-text">{nameOf(x)}</span>{count > 0 && <span class="badge">{count}</span>}</a>;
              })}</div>;
          })}
        </nav>
        <div class="side-foot">
          <a href="#/team/help" data-tip={t('Help')} aria-current={current === 'help' ? 'page' : undefined} onClick={close}><Icon name="list" /><span class="side-text">{t('Help')}</span></a>
          <a href="#/" data-tip={t('Guest screens')}><Icon name="home" /><span class="side-text">{t('Guest screens')}</span></a>
          <div class="side-me"><span class="initials" aria-hidden="true">{staff.me.name.split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase()}</span>
            <span class="side-text"><b>{staff.me.name}</b><small>{staff.me.roles.map(roleName).join(', ')}</small></span></div>
        </div>
        <button type="button" class="rail" tabIndex={-1} aria-hidden="true" title={t('Show or hide the menu')} onClick={toggle} />
      </aside>
      <div class="inset">
        <header class="topbar noprint">
          <button type="button" class="round" ref={trigger} aria-label={t('Show or hide the menu')} aria-expanded={drawer || wide} aria-controls="sidebar" onClick={toggle}><Icon name="sidebar" /></button>
          <span class="crumbs">{tab && <>{tab.group !== 'Help' && <><span>{groupName(tab.group)}</span><Icon name="next" size={18} /></>}<b>{nameOf(tab)}</b></>}</span>
          <Sync />{canScan() && tabs.some((x) => x.key === 'guests') && <a class="round scan-open" href="#/team/guests/scan" aria-label={t('Scan a pass')}><Icon name="signs" /></a>}<LangSwitch />
        </header>
        <main>{children}</main>
      </div>
    </div>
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
  <div class="shell" data-wide="true"><aside class="side noprint"><div class="side-head"><Logo size={38} /></div><div class="side-body"><Skeleton rows={6} /></div></aside>
    <div class="inset"><header class="topbar"><span class="crumbs"><b>{t('Team screens')}</b></span></header><main>{children}</main></div></div>
);

export const PageHead = ({ title, about, children }: { title: string; about?: ComponentChildren | undefined; children?: ComponentChildren }) => (
  <div class="page-head"><div class="grow"><h1>{title}</h1>{about && <p class="muted">{about}</p>}</div>{children && <div class="row wrap noprint">{children}</div>}</div>
);
