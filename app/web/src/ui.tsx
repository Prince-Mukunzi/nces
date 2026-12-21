import type { ComponentChildren, JSX } from 'preact';
import type { OrderKind } from '../../shared/types.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { dateLabel, clockLabel, localTime } from '../../shared/time.ts';
import { lang, setLang, t } from './i18n.ts';
import { Glyph, Icon, type IconName } from './icons.tsx';
import { changed, now, store } from './store.ts';

export const rwf = (n: number) => `${n.toLocaleString('en-US')} RWF`;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent);
export const go = (path: string) => { location.hash = path; };
export const buzz = () => { try { navigator.vibrate?.(25); } catch { /* some browsers block vibration until a tap */ } };

export const icons = {
  food: <Glyph name="food" />, tent: <Glyph name="tent" />, igitaka: <Glyph name="igitaka" />, room: <Glyph name="room" />, care: <Glyph name="talk" />,
  plate: <Glyph name="food" />, cup: <Glyph name="cup" />, bottle: <Glyph name="bottle" />, map: <Glyph name="map" />, hall: <Glyph name="hall" />, desk: <Glyph name="desk" />,
};

export const dishIcon = (name: string) => (/water|juice|bottle|amazi|umutobe/i.test(name) ? icons.bottle : /^hot|tea|coffee|drink$/i.test(name) && !/snack/i.test(name) ? icons.cup : icons.plate);

export const Chevron = () => <Icon name="next" />;
export const Phone = ({ number }: { number: string }) => (number ? <a class="tel" href={`tel:${number}`}><Icon name="call" size={18} />{number}</a> : <small class="tel">{t('No phone')}</small>);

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

export const kindTone = (kind: OrderKind) => (kind === 'food' ? 'yellow' : 'blue');
export const KindGlyph = ({ kind }: { kind: OrderKind }) => <Glyph name={kind} tone={kindTone(kind)} />;

const MANY = 8;
export type Group = { title?: string; codes?: boolean; options: { value: string; label: string }[] };
export function Select({ label, hint, groups, value, onPick }: { label: string; hint: string; groups: Group[]; value: string | null; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState('');
  const all = groups.flatMap((g) => g.options);
  const needle = find.trim().toLowerCase();
  const full = groups.map((g) => ({ ...g, options: g.options.filter((o) => !needle || o.label.toLowerCase().includes(needle) || g.title?.toLowerCase().startsWith(needle)) })).filter((g) => g.options.length > 0);
  const first = full[0]?.options[0];
  const chosen = all.find((o) => o.value === value);
  useEffect(() => {
    if (!open) return;
    panel.current?.scrollIntoView({ block: 'nearest' });
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
  }, [open]);
  const close = () => { setOpen(false); setFind(''); trigger.current?.focus(); };
  const pick = (chosen: string) => { buzz(); onPick(chosen); close(); };
  return (
    <div class="select" onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <button type="button" class="select-top" ref={trigger} aria-expanded={open} aria-label={`${label}: ${chosen?.label ?? hint}`} onClick={() => setOpen(!open)}>
        <span class="grow">{chosen?.label ?? hint}</span><Icon name="down" />
      </button>
      {open && <div class="select-list" ref={panel} role="group" aria-label={label}>
        {all.length > MANY && <label class="select-find"><span class="sr">{t('Search')}</span><Icon name="search" size={20} />
          <input type="search" placeholder={t('Search')} value={find} onInput={(e) => setFind(e.currentTarget.value)} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (needle && first) pick(first.value); }} /></label>}
        {full.map((g, i) => <div key={g.title ?? i}>
          {g.title && <h3>{g.title}</h3>}
          <div class={g.codes ? 'codes' : 'choices'}>{g.options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => pick(o.value)}>{o.label}</button>)}</div>
        </div>)}
        {!full.length && <p>{t(needle ? 'Nothing matches.' : 'Nothing here yet.')}</p>}
      </div>}
    </div>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
const FIVES = Array.from({ length: 12 }, (_, i) => two(i * 5));

export function TimePick({ label, value, from = '', onValue }: { label: string; value: string; from?: string; onValue: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [hour = '', minute = ''] = value.split(':');
  const [fromHour = '', fromMinute = ''] = from.split(':');
  const minutes = !minute || FIVES.includes(minute) ? FIVES : [...FIVES, minute].sort();
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const pickHour = (next: string) => { buzz(); onValue(`${next}:${next === fromHour && (minute || '00') < fromMinute ? FIVES.find((m) => m >= fromMinute) ?? '55' : minute || '00'}`); };
  return (
    <div class="field"><span>{label}</span>
      <div class="select" onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close(); } }}>
        <button type="button" class="select-top" ref={trigger} aria-expanded={open} aria-label={`${label}: ${value || t('Choose a time')}`} onClick={() => setOpen(!open)}>
          <Icon name="clock" /><span class={value ? 'grow clock-value' : 'grow'}>{value || t('Choose a time')}</span><Icon name="down" /></button>
        {open && <div class="select-list clock-list">
          <h3>{t('Hour')}</h3>
          <div class="hours" role="group" aria-label={t('Hour')}>{Array.from({ length: 24 }, (_, i) => two(i)).map((h) => <button type="button" key={h} aria-pressed={h === hour} disabled={h < fromHour} onClick={() => pickHour(h)}>{h}</button>)}</div>
          <h3>{t('Minutes')}</h3>
          <div class="hours" role="group" aria-label={t('Minutes')}>{minutes.map((m) => <button type="button" key={m} aria-pressed={!!hour && m === minute} disabled={!hour || (hour === fromHour && m < fromMinute)} onClick={() => { buzz(); onValue(`${hour}:${m}`); close(); }}>{m}</button>)}</div>
        </div>}
      </div>
    </div>
  );
}

export function MomentPick({ days, value, onValue }: { days: string[]; value: string; onValue: (local: string) => void }) {
  const [today = '', clock = ''] = localTime(now()).split('T');
  const [day = '', time = ''] = value.split('T');
  const chosen = day || days[0] || today;
  const set = (nextDay: string, nextTime: string) => onValue(`${nextDay}T${nextDay === today && nextTime && nextTime < clock ? '' : nextTime}`);
  return (
    <>
      {days.length > 1 && <Chips label={t('Day')} value={chosen} options={days.map((d) => ({ value: d, label: d === today ? t('Today') : dateLabel(Date.parse(`${d}T12:00:00Z`), lang()) }))} onPick={(d) => set(d, time)} />}
      <TimePick label={t('Time')} value={time} from={chosen === today ? clock : ''} onValue={(next) => set(chosen, next)} />
    </>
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

export function Count({ label, value, max, onValue }: { label: string; value: number; max: number; onValue: (n: number) => void }) {
  const step = (by: number) => { buzz(); onValue(value + by); };
  return (
    <div class="count" role="group" aria-label={label}><b class="grow">{label}</b>
      <button type="button" aria-label={t('One less')} disabled={value <= 0} onClick={() => step(-1)}>−</button><span aria-live="polite">{value}</span><button type="button" aria-label={t('One more')} disabled={value >= max} onClick={() => step(1)}>+</button></div>
  );
}

type FieldProps = {
  label: string; value: string; onValue: (v: string) => void; hint?: string; type?: 'text' | 'tel' | 'number' | 'date' | 'search';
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

export type EmptyProps = { icon: IconName; title: string; text?: string; children?: ComponentChildren };
export const Empty = ({ icon, title, text, children }: EmptyProps) => (
  <div class="empty"><span class="empty-icon"><Icon name={icon} size={34} /></span><b>{title}</b>{text && <p>{text}</p>}{children}</div>
);

export const Skeleton = ({ rows = 5, tiles = 0 }: { rows?: number; tiles?: number }) => (
  <div class="skeleton" role="status" aria-label={t('One moment…')}>
    {tiles > 0 && <div class="bones-tiles">{Array.from({ length: tiles }, (_, i) => <i key={i} />)}</div>}
    {Array.from({ length: rows }, (_, i) => <div class="bones" key={i}><i class="bone-icon" /><span><i /><i /></span></div>)}
  </div>
);
