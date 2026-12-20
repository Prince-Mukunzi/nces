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

export async function act(method: string, path: string, body?: unknown): Promise<unknown | null> {
  const reply = await send(method, `/staff${path}`, store.staffToken, body);
  if (!reply.ok) {
    say(t(reply.message), { bad: true });
    return null;
  }
  await refreshStaff();
  return reply.data;
}

type Options = { label: string; done?: string; undo?: () => void; also?: string };

export async function change(method: 'POST' | 'PUT' | 'DELETE', path: string, body: object, { label, done, undo, also = '' }: Options): Promise<boolean> {
  const key = `staff:${path}:${also}`;
  buzz();
  const stored = enqueue({ key, method, path: `/staff${path}`, token: '', body: { ...body }, staff: true, label });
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
