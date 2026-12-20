import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { GuestState, Registration, StaffState } from '../../shared/types.ts';

export type Profile = { id: string; token: string; name: string; phone: string };
export type Want = 'room' | 'tent' | 'food' | 'care';
export type Draft = { step: number; name: string; phone: string; wants: Want[] } & Omit<Registration, 'wishes'>;
export type Job = { key: string; method: 'POST' | 'PUT' | 'DELETE'; path: string; body: Record<string, unknown> | null; token: string; staff?: boolean };
export type Problem = { key: string; code: string; message: string };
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

export const store = {
  guest: load<GuestState>('guest-state'),
  staff: load<StaffState>('staff-state'),
  profile: load<Profile>('profile') ?? { id: uuid(), token: secret(), name: '', phone: '' },
  own: load<Profile>('own-profile'),
  staffToken: load<string>('staff-token'),
  jobs: load<Job[]>('jobs') ?? [],
  problems: load<Problem[]>('problems') ?? [],
  cart: load<Record<string, number>>('cart') ?? {},
  here: load<string>('here'),
  draft: load<Draft>('draft'),
  wants: load<Want[]>('wants') ?? [],
  looked: load<boolean>('looked') ?? false,
  offline: !navigator.onLine,
  skew: 0,
  staffError: '',
};
save('profile', store.profile);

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

export async function refresh() {
  const token = store.profile.token;
  const reply = await send('GET', '/state', token);
  if (!reply.ok || token !== store.profile.token) return;
  const text = JSON.stringify(reply.data);
  if (text === lastGuest) return;
  lastGuest = text;
  store.guest = reply.data as GuestState;
  save('guest-state', store.guest);
  changed();
}

export async function refreshStaff() {
  if (!store.staffToken) return;
  const reply = await send('GET', '/staff/state', store.staffToken);
  if (!reply.ok) {
    if (reply.status === 401) {
      store.staffError = reply.message;
      store.staff = null;
      save('staff-state', null);
      changed();
    }
    return;
  }
  const text = JSON.stringify(reply.data);
  if (text === lastStaff) return;
  lastStaff = text;
  store.staffError = '';
  store.staff = reply.data as StaffState;
  save('staff-state', store.staff);
  changed();
}

export const onTeam = () => location.hash.startsWith('#/team');

export function enqueue(...jobs: Job[]): boolean {
  const keys = new Set(jobs.map((j) => j.key));
  store.problems = store.problems.filter((p) => !keys.has(p.key));
  store.jobs = [...store.jobs.filter((j) => !keys.has(j.key) || j === sending), ...jobs];
  const saved = save('jobs', store.jobs);
  changed();
  void flush();
  return saved;
}

export const queued = (key: string) => store.jobs.find((j) => j.key === key);
export const problem = (key: string) => store.problems.find((p) => p.key === key);
export function clearProblem(key: string) {
  store.problems = store.problems.filter((p) => p.key !== key);
  save('problems', store.problems);
  changed();
}

let sending: Job | null = null;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

export async function flush() {
  if (sending) return;
  clearTimeout(retry);
  let sent = false;
  for (let job = store.jobs[0]; job; job = store.jobs[0]) {
    sending = job;
    const reply = await send(job.method, job.path, job.token, job.body ?? undefined);
    sending = null;
    if (!reply.ok && (reply.status === 0 || reply.status >= 500 || reply.status === 429)) {
      failures += 1;
      retry = setTimeout(flush, Math.min(60_000, 2000 * 2 ** Math.min(failures, 5)) * (0.7 + Math.random() * 0.6));
      break;
    }
    failures = 0;
    sent = true;
    const done = job;
    store.jobs = store.jobs.filter((j) => j !== done);
    save('jobs', store.jobs);
    if (!reply.ok) {
      store.problems = [...store.problems.filter((p) => p.key !== done.key), { key: done.key, code: reply.code, message: reply.message }].slice(-20);
      save('problems', store.problems);
    }
  }
  if (sent) await (onTeam() ? refreshStaff() : refresh());
  changed();
}

export function setDraft(draft: Draft | null) {
  store.draft = draft;
  save('draft', draft);
  changed();
}
export function setWants(wants: Want[]) {
  store.wants = wants;
  save('wants', wants);
}
export function lookAround() {
  store.looked = true;
  save('looked', true);
}
export const isNew = () => !store.own && !store.looked && !store.profile.name && !store.guest?.me;

export function saveProfile(name: string, phone: string) {
  store.profile = { ...store.profile, name, phone };
  save('profile', store.profile);
  changed();
}
export const profileJob = (): Job => ({
  key: `me:${store.profile.id}`, method: 'PUT', path: '/me', token: store.profile.token,
  body: { id: store.profile.id, name: store.profile.name, phone: store.profile.phone },
});

export function helpSomeone() {
  store.own ??= store.profile;
  save('own-profile', store.own);
  swapTo({ id: uuid(), token: secret(), name: '', phone: '' });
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
  if (store.guest) store.guest = { ...store.guest, me: null, orders: [], care: [] };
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
  changed();
}

let poll: ReturnType<typeof setTimeout> | undefined;
export async function tickNow() {
  clearTimeout(poll);
  if (!document.hidden || !(onTeam() ? store.staff : store.guest)) {
    await (onTeam() ? refreshStaff() : refresh());
    if (store.jobs.length && !sending) void flush();
  }
  const waiting = onTeam() || store.guest?.orders.some((o) => (o.status === 'checking' || o.status === 'unpaid') || (o.kind === 'food' && o.status === 'paid' && o.stage !== 'delivered'));
  const base = store.offline ? 15_000 : waiting ? 8000 : 25_000;
  clearTimeout(poll);
  poll = setTimeout(tickNow, base * (0.85 + Math.random() * 0.3));
}

export function start() {
  addEventListener('online', () => { void flush(); void tickNow(); });
  addEventListener('offline', () => setOffline(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void tickNow(); });
  addEventListener('hashchange', () => { scrollTo(0, 0); changed(); void tickNow(); });
  void flush();
  void tickNow();
}
