import type { StayKind } from '../../shared/types.ts';
import { t } from './i18n.ts';
import { changed, clearProblem, enqueue, outcome, problem, refreshStaff, send, store } from './store.ts';
import { buzz } from './ui.tsx';

type Toast = { text: string; bad: boolean; undo: (() => void) | null };
let showing: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export const toast = () => showing;
export function say(text: string, options: { bad?: boolean; undo?: (() => void) | undefined } = {}) {
  clearTimeout(timer);
  showing = { text, bad: options.bad ?? false, undo: options.undo ?? null };
  timer = setTimeout(hush, options.bad ? 8000 : 5000);
  changed();
}
export function hush() {
  clearTimeout(timer);
  showing = null;
  changed();
}

export type Want = { who?: string; what?: StayKind; unitId?: string; roomType?: string };
let wanted: Want | null = null;
export const booking = () => wanted;
export function book(want: Want | null) {
  wanted = want;
  changed();
}

export async function act(method: string, path: string, body?: unknown): Promise<unknown | null> {
  const reply = await send(method, `/staff${path}`, store.staffToken, body);
  if (!reply.ok) {
    say(t(reply.message), { bad: true });
    return null;
  }
  await refreshStaff();
  return reply.data;
}

type Options = { label: string; done?: string; undo?: () => void; also?: string; as?: string };

/** The desk may use a guest's own requests with the staff secret and that guest's id. */
export const helperToken = (guestId: string) => `${store.staffToken}.${guestId}`;

export async function change(method: 'POST' | 'PUT' | 'DELETE', path: string, body: object, { label, done, undo, also = '', as }: Options): Promise<boolean> {
  const key = `staff:${path}:${also}`;
  buzz();
  const stored = enqueue({ key, method, body: { ...body }, label, ...(as ? { path, token: helperToken(as) } : { path: `/staff${path}`, token: '', staff: true }) });
  const result = await outcome(key);
  if (result === 'failed') {
    say(t(problem(key)?.message ?? ''), { bad: true });
    clearProblem(key);
    return false;
  }
  if (!stored) say(t('This phone is full, so keep this screen open until it sends.'), { bad: true });
  else if (result === 'later') say(t('Saved on this phone. It sends when you have internet.'), { undo });
  else if (done) say(done, { undo });
  return true;
}
