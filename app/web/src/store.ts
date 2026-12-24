import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { GuestState, Registration, Slots, StaffGuest, StaffState, StayKind } from '../../shared/types.ts';
import { guestView, staffView, type Change } from './overlay.ts';

export type Profile = { id: string; token: string; name: string; phone: string };
/** Rooms are picked by type, so they have no `unitId`. */
export type StayPick = { unitId: string | null; unit: string; slots: Slots; price: number };
export type Draft = { step: number; name: string; phone: string; stays?: { kind: StayKind; picks: StayPick[] }; pastor?: boolean; orderId?: string } & Registration;
export type NewJob = Change & { key: string; token: string; staff?: boolean; label?: string };
export type Job = NewJob & { id: string; tries: number };
export type Problem = { key: string; code: string; message: string; label?: string };
type Reply = { ok: true; data: unknown } | { ok: false; status: number; code: string; message: string };

const API = '/api';
const listeners = new Set<() => void>();

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}
function save(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const server = { guest: load<GuestState>('guest-state-2'), staff: load<StaffState>('staff-state-3') };

export const store = {
  guest: server.guest,
  staff: server.staff,
  profile: load<Profile>('profile') ?? { id: uuid(), token: secret(), name: '', phone: '' },
  own: load<Profile>('own-profile'),
  staffToken: load<string>('staff-token'),
  jobs: (load<Job[]>('jobs') ?? []).map((job) => ({ ...job, id: job.id ?? uuid(), tries: job.tries ?? 0 })),
  problems: load<Problem[]>('problems') ?? [],
  cart: load<Record<string, number>>('cart') ?? {},
  here: load<string>('here'),
  draft: load<Draft>('draft'),
  looked: load<boolean>('looked') ?? false,
  offline: !navigator.onLine,
  signedOut: load<boolean>('signed-out') ?? false,
  skew: 0,
  staffError: '',
};
save('profile', store.profile);

let landed: Job[] = [];
function compose() {
  const changes = [...landed, ...store.jobs];
  store.staff = server.staff && staffView(server.staff, changes.filter((job) => job.staff));
  store.guest = server.guest && guestView(server.guest, changes.filter((job) => !job.staff && job.token === store.profile.token));
}
compose();

export const now = () => Date.now() + store.skew;
export const changed = () => listeners.forEach((fn) => fn());

export function useStore() {
  const [, tick] = useState(0);
  useLayoutEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return store;
}

export function useClock(everyMs: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
}

export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] ?? 0) & 15) | 64;
  b[8] = ((b[8] ?? 0) & 63) | 128;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function secret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function send(method: string, path: string, token: string | null, body?: unknown): Promise<Reply> {
  const abort = new AbortController();
  const size = body ? JSON.stringify(body) : undefined;
  const timer = setTimeout(() => abort.abort(), (size?.length ?? 0) > 20_000 ? 90_000 : 15_000);
  try {
    const response = await fetch(API + path, {
      method, signal: abort.signal,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(size ? { 'content-type': 'application/json' } : {}) },
      ...(size ? { body: size } : {}),
    });
    const serverTime = Number(response.headers.get('x-now'));
    if (serverTime) store.skew = serverTime - Date.now();
    const data: unknown = await response.json();
    setOffline(false);
    if (response.ok) return { ok: true, data };
    const error = data as { code?: string; message?: string };
    return { ok: false, status: response.status, code: error.code ?? 'server', message: error.message ?? 'That did not go through. Try again.' };
  } catch {
    setOffline(true);
    return { ok: false, status: 0, code: 'offline', message: 'No internet. Check your connection and try again.' };
  } finally {
    clearTimeout(timer);
  }
}

function setOffline(value: boolean) {
  if (store.offline === value) return;
  store.offline = value;
  changed();
}

let lastGuest = '';
let lastStaff = '';

const forget = (seen: Job[]) => { landed = landed.filter((job) => !seen.includes(job)); };

export async function refresh() {
  const token = store.profile.token;
  const seen = landed.filter((job) => !job.staff);
  const reply = await send('GET', '/state', token);
  if (!reply.ok || token !== store.profile.token) return;
  forget(seen);
  const known = !!server.guest?.me;
  const found = !!(reply.data as GuestState).me;
  if (!store.own && (found || known)) setSignedOut(!found);
  const text = JSON.stringify(reply.data);
  if (text === lastGuest && !seen.length) return;
  lastGuest = text;
  server.guest = reply.data as GuestState;
  save('guest-state-2', server.guest);
  compose();
  changed();
}

export function setSignedOut(value: boolean) {
  if (store.signedOut === value) return;
  store.signedOut = value;
  save('signed-out', value || null);
  changed();
}

export function startAgain() {
  const old = store.profile.token;
  setJobs((jobs) => jobs.filter((job) => job.token !== old));
  setDraft(null);
  setSignedOut(false);
  swapTo({ id: uuid(), token: secret(), name: '', phone: '' });
}

function loseAccess(message: string) {
  store.staffError = message;
  server.staff = null;
  lastStaff = '';
  save('staff-state-3', null);
  compose();
  changed();
}

export async function refreshStaff() {
  const token = store.staffToken;
  if (!token) return;
  const seen = landed.filter((job) => job.staff);
  const reply = await send('GET', '/staff/state', token);
  if (token !== store.staffToken) return;
  if (!reply.ok) {
    if (reply.status === 401) loseAccess(reply.message);
    return;
  }
  forget(seen);
  const text = JSON.stringify(reply.data);
  if (text === lastStaff && !seen.length) return;
  lastStaff = text;
  store.staffError = '';
  server.staff = reply.data as StaffState;
  save('staff-state-3', server.staff);
  compose();
  changed();
}

export const onTeam = () => location.hash.startsWith('#/team');

let stored = true;
function setJobs(change: (jobs: Job[]) => Job[]) {
  store.jobs = change(stored ? load<Job[]>('jobs') ?? [] : store.jobs);
  stored = save('jobs', store.jobs);
  compose();
}

export function enqueue(...added: NewJob[]): boolean {
  const keys = new Set(added.map((job) => job.key));
  store.problems = store.problems.filter((p) => !keys.has(p.key));
  setJobs((jobs) => [...jobs.filter((job) => !keys.has(job.key) || job.id === sending), ...added.map((job) => ({ ...job, id: uuid(), tries: 0 }))]);
  changed();
  void flush();
  return stored;
}

export const queued = (key: string) => store.jobs.find((j) => j.key === key);
export const problem = (key: string) => store.problems.find((p) => p.key === key);
export function clearProblem(key: string) {
  store.problems = store.problems.filter((p) => p.key !== key);
  save('problems', store.problems);
  changed();
}

const PATIENCE = 6000;
export function outcome(key: string): Promise<'sent' | 'later' | 'failed'> {
  return new Promise((done) => {
    const check = () => {
      const result = problem(key) ? 'failed' : !queued(key) ? 'sent' : store.offline ? 'later' : null;
      if (result) finish(result);
    };
    const finish = (result: 'sent' | 'later' | 'failed') => { listeners.delete(check); clearTimeout(timer); done(result); };
    const timer = setTimeout(() => finish('later'), PATIENCE);
    listeners.add(check);
    check();
  });
}

let sending: string | null = null;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

const GIVE_WAY = 5;
const ready = () => store.jobs.find((job) => !job.staff || (store.staffToken && !store.staffError));

export async function flush() {
  if (sending) return;
  if (!('locks' in navigator)) return sendAll();
  await navigator.locks.request('send', { ifAvailable: true }, (lock) => (lock ? sendAll() : undefined));
}

async function sendAll() {
  if (sending) return;
  clearTimeout(retry);
  let sent = false;
  for (let job = ready(); job; job = ready()) {
    const { id } = job;
    sending = id;
    const reply = await send(job.method, job.path, job.staff ? store.staffToken : job.token, job.body ?? undefined);
    sending = null;
    if (!reply.ok && job.staff && reply.status === 401) {
      loseAccess(reply.message);
      continue;
    }
    if (!reply.ok && (reply.status === 0 || reply.status >= 500 || reply.status === 429)) {
      failures += 1;
      const tries = job.tries + (reply.status === 500 ? 1 : 0);
      const again = { ...job, tries: tries >= GIVE_WAY ? 0 : tries };
      setJobs((jobs) => (tries >= GIVE_WAY ? [...jobs.filter((j) => j.id !== id), again] : jobs.map((j) => (j.id === id ? again : j))));
      retry = setTimeout(flush, Math.min(60_000, 2000 * 2 ** Math.min(failures, 5)) * (0.7 + Math.random() * 0.6));
      break;
    }
    failures = 0;
    sent = true;
    if (reply.ok) landed = [...landed, job];
    else {
      if (reply.code === 'moved' && job.token === store.profile.token) setSignedOut(true);
      store.problems = [...store.problems.filter((p) => p.key !== job.key), { key: job.key, code: reply.code, message: reply.message, ...(job.label ? { label: job.label } : {}) }].slice(-20);
      save('problems', store.problems);
    }
    setJobs((jobs) => jobs.filter((j) => j.id !== id));
    changed();
  }
  if (sent) await Promise.all([store.staffToken && onTeam() ? refreshStaff() : null, onTeam() ? null : refresh()]);
  changed();
}

export function setDraft(draft: Draft | null) {
  store.draft = draft;
  save('draft', draft);
  changed();
}
export function lookAround() {
  store.looked = true;
  save('looked', true);
}
export const isNew = () => !store.own && !store.staffToken && !store.looked && !store.profile.name && !store.guest?.me;

export function saveProfile(name: string, phone: string) {
  store.profile = { ...store.profile, name, phone };
  save('profile', store.profile);
  changed();
}
export const profileJob = (): NewJob => ({
  key: `me:${store.profile.id}`, method: 'PUT', path: '/me', token: store.profile.token,
  body: { id: store.profile.id, name: store.profile.name, phone: store.profile.phone },
});

export function helpGuest(guest: Pick<StaffGuest, 'id' | 'name' | 'phone'>) {
  store.own ??= store.profile;
  save('own-profile', store.own);
  swapTo({ id: guest.id, token: `${store.staffToken}.${guest.id}`, name: guest.name, phone: guest.phone });
}
export function stopHelping() {
  if (!store.own) return;
  swapTo(store.own);
  store.own = null;
  save('own-profile', null);
}
function swapTo(profile: Profile) {
  store.profile = profile;
  save('profile', profile);
  setCart({});
  store.here = null;
  save('here', null);
  lastGuest = '';
  if (server.guest) server.guest = { ...server.guest, me: null, orders: [], care: [] };
  compose();
  changed();
  void refresh();
}

export function setCart(cart: Record<string, number>) {
  store.cart = cart;
  save('cart', cart);
  changed();
}
export function setHere(code: string | null) {
  store.here = code;
  save('here', code);
  changed();
}
export function setStaffToken(token: string) {
  store.staffToken = token;
  store.staffError = '';
  save('staff-token', token);
  void navigator.storage?.persist?.().catch(() => undefined);
  changed();
  void flush();
}

let poll: ReturnType<typeof setTimeout> | undefined;
let misses = 0;
export async function tickNow() {
  clearTimeout(poll);
  if (!document.hidden || !(onTeam() ? store.staff : store.guest)) {
    await (onTeam() ? refreshStaff() : refresh());
    misses = store.offline ? misses + 1 : 0;
    if (store.jobs.length && !sending) void flush();
  }
  const waiting = onTeam() || store.guest?.orders.some((o) => (o.status === 'checking' || o.status === 'unpaid') || (o.kind === 'food' && o.status === 'paid' && o.stage !== 'delivered'));
  const base = store.offline ? Math.min(60_000, 4000 * 2 ** Math.min(misses, 4)) : !(onTeam() ? store.staff : store.guest) ? 5000 : waiting ? 12_000 : 25_000;
  clearTimeout(poll);
  poll = setTimeout(tickNow, base * (0.85 + Math.random() * 0.3));
}

export function start() {
  addEventListener('online', () => { misses = 0; void flush(); void tickNow(); });
  addEventListener('offline', () => setOffline(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void tickNow(); });
  addEventListener('hashchange', () => { scrollTo(0, 0); changed(); void tickNow(); });
  addEventListener('storage', (e) => {
    if (e.key !== 'jobs') return;
    store.jobs = load<Job[]>('jobs') ?? [];
    compose();
    changed();
  });
  void flush();
  void tickNow();
}
