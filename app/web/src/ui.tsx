import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { dateLabel, clockLabel } from '../../shared/time.ts';
import { lang, setLang, t } from './i18n.ts';
import { changed, store } from './store.ts';

export const rwf = (n: number) => `${n.toLocaleString('en-US')} RWF`;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent);
export const go = (path: string) => { location.hash = path; };
export const buzz = () => { try { navigator.vibrate?.(25); } catch { /* some browsers block vibration until a tap */ } };

const Svg = ({ w, h, children }: { w: number; h: number; children: ComponentChildren }) => (
  <svg class="line" aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>{children}</svg>
);

export const icons = {
  food: <Svg w={46} h={44}><path d="M4 22h38a19 19 0 0 1-38 0z" fill="#fff" /><path d="M15 14c-3-4 3-6 0-10M24 14c-3-4 3-6 0-10M33 14c-3-4 3-6 0-10" fill="none" /></Svg>,
  tent: <Svg w={50} h={44}><path d="M3 40L25 6l22 34z" fill="#fff" /><path d="M17 40l8-17 8 17z" fill="#111" /></Svg>,
  igitaka: <Svg w={50} h={44}><path d="M25 4v36M15 40h20" fill="none" /><path d="M3 22C5 10 14 5 25 5s20 5 22 17z" fill="#fff" /><path d="M17 22c0-9 4-15 8-17 4 2 8 8 8 17z" fill="#b8cee9" /></Svg>,
  room: <Svg w={52} h={44}><path d="M4 8v32M48 40V28a6 6 0 0 0-6-6H4v12h44" fill="#fff" /><rect x="9" y="14" width="14" height="8" rx="3" fill="#f7e44d" /></Svg>,
  care: <Svg w={52} h={44}><path d="M7 4h24a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H17l-7 7v-7H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" fill="#b8cee9" /><path d="M24 17h21a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4h-2v6l-7-6H24a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4z" fill="#f7e44d" /></Svg>,
  plate: <Svg w={48} h={48}><circle cx="24" cy="24" r="21" fill="#fff" /><circle cx="24" cy="24" r="12" fill="#b8cee9" /><path d="M17 26c4-6 9-6 14-2" fill="none" /></Svg>,
  cup: <Svg w={48} h={48}><path d="M8 16h26v14a11 11 0 0 1-11 11h-4A11 11 0 0 1 8 30z" fill="#f7e44d" /><path d="M34 20h4a5 5 0 0 1 0 11h-4M16 10c-2-3 2-4 0-7M25 10c-2-3 2-4 0-7" fill="none" /></Svg>,
  map: <Svg w={46} h={44}><path d="M3 10l13-6 14 6 13-6v30l-13 6-14-6-13 6z" fill="#fff" /><path d="M16 4v30M30 10v30" /><circle cx="23" cy="20" r="4" fill="#b8cee9" /></Svg>,
  hall: <Svg w={50} h={44}><path d="M4 40V18L25 5l21 13v22z" fill="#fff" /><path d="M19 40V27h12v13z" fill="#111" /></Svg>,
  desk: <Svg w={50} h={44}><path d="M4 20h42v20H4z" fill="#fff" /><circle cx="25" cy="9" r="6" fill="#f7e44d" /></Svg>,
  bottle: <Svg w={48} h={48}><path d="M19 4h10v8l4 6v24a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V18l4-6z" fill="#fff" /><path d="M15 25h18v12H15z" fill="#b8cee9" /></Svg>,
};

export const dishIcon = (name: string) => (/water|juice|bottle|amazi|umutobe/i.test(name) ? icons.bottle : /^hot|tea|coffee|drink$/i.test(name) && !/snack/i.test(name) ? icons.cup : icons.plate);

export const Chevron = () => <svg aria-hidden="true" width="12" height="20" viewBox="0 0 12 20"><path d="M2 2l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>;

export const when = (iso: string) => {
  const ms = new Date(iso).getTime();
  return `${dateLabel(ms, lang())}, ${clockLabel(ms)}`;
};

export const LangSwitch = () => {
  const other = lang() === 'en' ? 'rw' : 'en';
  return <button type="button" class="lang" lang={other} onClick={() => { setLang(other); changed(); }}>{other === 'rw' ? 'Kinyarwanda' : 'English'}</button>;
};

export const Logo = ({ size = 72 }: { size?: number }) => <img src="/logo.png" alt="" width={size} height={size * 0.92} />;

export function Button({ kind = 'main', ...props }: JSX.IntrinsicElements['button'] & { kind?: 'main' | 'light' | 'text' }) {
  return <button type="button" {...props} class={`btn ${kind} ${props.class ?? ''}`} />;
}

export function Chips<T extends string | number>({ label, options, value, onPick }: { label: string; options: { value: T; label: string; off?: boolean }[]; value: T | T[] | null; onPick: (value: T) => void }) {
  const on = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div class="chips" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o.value} aria-pressed={on(o.value)} disabled={o.off} onClick={() => onPick(o.value)}>{o.label}</button>)}
    </div>
  );
}

export type Group = { title?: string; codes?: boolean; options: { value: string; label: string }[] };
export function Select({ label, hint, groups, value, onPick }: { label: string; hint: string; groups: Group[]; value: string | null; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const full = groups.filter((g) => g.options.length > 0);
  const chosen = full.flatMap((g) => g.options).find((o) => o.value === value);
  useEffect(() => {
    if (!open) return;
    panel.current?.scrollIntoView({ block: 'nearest' });
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
  }, [open]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return (
    <div class="select" onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <button type="button" class="select-top" ref={trigger} aria-expanded={open} aria-label={`${label}: ${chosen?.label ?? hint}`} onClick={() => setOpen(!open)}>
        <span class="grow">{chosen?.label ?? hint}</span><svg aria-hidden="true" width="20" height="12" viewBox="0 0 20 12"><path d="M2 2l8 8 8-8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      {open && <div class="select-list" ref={panel} role="group" aria-label={label}>
        {full.map((g, i) => <div key={g.title ?? i}>
          {g.title && <h3>{g.title}</h3>}
          <div class={g.codes ? 'codes' : 'choices'}>{g.options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => { buzz(); onPick(o.value); close(); }}>{o.label}</button>)}</div>
        </div>)}
        {!full.length && <p>{t('Nothing here yet.')}</p>}
      </div>}
    </div>
  );
}

const Person = ({ you }: { you: boolean }) => <svg class={you ? 'you' : ''} viewBox="0 0 28 36"><circle cx="14" cy="9" r="7" /><path d="M2 34v-5a9 9 0 0 1 9-9h6a9 9 0 0 1 9 9v5z" /></svg>;

const MOST = 200;
const SEATS = 8;
export function People({ value, onValue }: { value: number; onValue: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const others = value - 1;
  const shown = value > SEATS ? SEATS - 1 : value;
  const step = (by: number) => { buzz(); setTyped(null); onValue(value + by); };
  const type = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 3);
    setTyped(digits);
    if (Number(digits) >= 2 && Number(digits) <= MOST) onValue(Number(digits));
  };
  return (
    <div class="people">
      <div class="crowd" aria-hidden="true">{Array.from({ length: shown }, (_, i) => <Person key={i} you={i === 0} />)}{value > SEATS && <b>+{value - shown}</b>}</div>
      <p aria-live="polite">{others === 1 ? t('You and 1 other') : t('You and {n} others', { n: others })}</p>
      <div class="stepper">
        <button type="button" aria-label={t('One less')} disabled={value <= 2} onClick={() => step(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16" /></svg></button>
        <input aria-label={t('How many of you, counting yourself?')} inputMode="numeric" value={typed ?? value} onFocus={(e) => e.currentTarget.select()} onInput={(e) => type(e.currentTarget.value)} onBlur={() => setTyped(null)} />
        <button type="button" aria-label={t('One more')} disabled={value >= MOST} onClick={() => step(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M12 4v16" /></svg></button>
      </div>
    </div>
  );
}

type FieldProps = {
  label: string; value: string; onValue: (v: string) => void; hint?: string; type?: 'text' | 'tel' | 'number' | 'time' | 'date' | 'datetime-local' | 'search';
  name?: string; autoComplete?: string; inputMode?: 'tel' | 'numeric'; placeholder?: string; maxLength?: number; min?: string | number; max?: string | number;
};
export function Field({ label, value, onValue, hint, ...rest }: FieldProps) {
  const attributes: Record<string, unknown> = rest;
  return (
    <label class="field"><span>{label}</span>
      <input {...attributes} value={value} onInput={(e) => onValue(e.currentTarget.value)} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Head({ title, color, back = '#/', children }: { title: string; color: string; back?: string; children?: ComponentChildren }) {
  return (
    <header class={`head ${color}`}>
      <div class="row between"><a class="round" href={back} aria-label={t('Back')}><svg aria-hidden="true" width="12" height="20" viewBox="0 0 12 20"><path d="M10 2l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg></a><LangSwitch /></div>
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', key);
      document.body.style.overflow = '';
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  return (
    <div class="veil" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div class="row between"><h2>{title}</h2><button type="button" class="round soft" aria-label={t('Close')} onClick={onClose}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="3" stroke-linecap="round" /></svg></button></div>
        {children}
      </div>
    </div>
  );
}

export const Switch = ({ on, label, text, onFlip }: { on: boolean; label: string; text?: string; onFlip: (on: boolean) => void }) => (
  <button type="button" class="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onFlip(!on)}><i /><span>{text}</span></button>
);

export const Rays = ({ tone = 'yellow', children }: { tone?: string; children: ComponentChildren }) => (
  <svg class="rays" aria-hidden="true" viewBox="0 0 240 170" width="240" height="170">
    <path class="spark" d="M120 24V4M62 46L46 30M178 46l16-16M44 96H18M196 96h26" />
    <circle cx="120" cy="102" r="49" class={tone} />
    {children}
  </svg>
);

export function Offline() {
  const waiting = store.jobs.length;
  if (!store.offline && !waiting) return null;
  return (
    <div class="offline" role="status">
      {store.offline ? waiting ? t('No internet. {n} waiting to send.', { n: waiting }) : t('No internet. Showing what we last saw.') : t('Sending…')}
    </div>
  );
}

export async function shrink(file: File, longest = 1100, limit = 350_000): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.7, 0.5, 0.3]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length < limit) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
