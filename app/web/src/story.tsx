import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { dayName } from '../../shared/time.ts';
import type { EventInfo, StaffState, Story as Numbers } from '../../shared/types.ts';
import { dayOfShift, num, partOf, ShiftChart } from './charts.tsx';
import { say } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { PageHead } from './shell.tsx';
import { send, store } from './store.ts';
import { Button, Empty, Logo, Skeleton, Switch } from './ui.tsx';

type Slide = { key: string; icon: IconName | null; value: number | null; title: string; line: string; body?: ComponentChildren };
const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n: num(n) }));
const figures = 120;
const KEYS = new Map([['ArrowRight', 1], ['PageDown', 1], [' ', 1], ['Enter', 1], ['ArrowLeft', -1], ['PageUp', -1]]);

function People({ of }: { of: Numbers }) {
  const each = Math.max(1, Math.ceil(of.people / figures));
  const groups = [['a', of.families.people], ['b', of.groups.people], ['c', of.alone]] as const;
  return <div class="figures" aria-hidden="true"><div>{groups.flatMap(([kind, n]) => Array.from({ length: Math.round(n / each) }, (_, i) => <svg key={`${kind}${i}`} class={kind} viewBox="0 0 28 36"><circle cx="14" cy="9" r="7" /><path d="M2 34v-5a9 9 0 0 1 9-9h6a9 9 0 0 1 9 9v5z" /></svg>))}</div>
    <p class="key">{of.families.people > 0 && <span><i class="a" />{t('Families')}</span>}{of.groups.people > 0 && <span><i class="b" />{t('Small groups')}</span>}{of.alone > 0 && <span><i class="c" />{t('On their own')}</span>}{each > 1 && <span>{t('1 figure is {n} people', { n: each })}</span>}</p></div>;
}

const Rows = ({ list }: { list: { name: string; n: number }[] }) => {
  const most = Math.max(1, ...list.map((x) => x.n));
  return <ul class="rows-chart">{list.map((x) => <li key={x.name}><span>{t(x.name)}</span><i><u style={`width:${(x.n / most) * 100}%`} /></i><b>{num(x.n)}</b></li>)}</ul>;
};

export function slidesOf(s: Numbers, event: EventInfo): Slide[] {
  const came = s.basis === 'came';
  const hours = event.shifts * event.shiftHours;
  const busiest = s.shifts.indexOf(Math.max(...s.shifts)) + 1;
  const nights = s.shifts.map((people, i) => ({ people, shift: i + 1 })).filter(({ shift }) => partOf(event, shift).night);
  const night = Math.max(0, ...nights.map((n) => n.people));
  const mix = [[s.families.count, '1 family', '{n} families'], [s.groups.count, '1 small group', '{n} small groups'], [s.alone, '1 person on their own', '{n} people on their own']] as const;
  const favourite = s.dishes[0];
  const slides: (Slide | false)[] = [
    { key: 'cover', icon: null, value: null, title: event.name, line: event.days > 1 ? t('{from} to {to}', { from: dayName(event, 0, lang()), to: dayName(event, event.days - 1, lang()) }) : dayName(event, 0, lang()) },
    s.people > 0 && { key: 'people', icon: 'guests', value: s.people, title: came ? t('people prayed with us') : t('people have signed up'), line: mix.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many)).join(', '), body: <People of={s} /> },
    s.families.count > 0 && { key: 'families', icon: 'home', value: s.families.count, title: t(came ? 'families came together' : 'families are coming together'), line: plural(s.families.people, '1 person between them', '{n} people between them') },
    s.children > 0 && { key: 'children', icon: 'child', value: s.children, title: t(came ? 'children were with us' : 'children are coming'), line: s.people >= s.children * 2 ? t('About 1 in every {n} people', { n: Math.round(s.people / s.children) }) : t('More than half of everyone') },
    s.churches.length > 1 && { key: 'churches', icon: 'church', value: s.churches.length, title: t('churches under one roof'), line: s.visitors > 0 ? plural(s.visitors, 'And 1 visitor', 'And {n} visitors') : '', body: <Rows list={s.churches.slice(0, 6).map((c) => ({ name: c.name, n: c.people }))} /> },
    s.shifts.some(Boolean) && { key: 'shifts', icon: 'clock', value: hours, title: t(came ? 'hours of prayer, day and night' : 'hours of prayer ahead of us'), line: t('Most people: {day}, {part}', { day: dayOfShift(event, busiest), part: partOf(event, busiest).name }), body: <ShiftChart event={event} shifts={s.shifts.map((n) => ({ expected: n, came: 0 }))} current={null} mine={[]} /> },
    night > 0 && { key: 'night', icon: 'night', value: night, title: t(came ? 'people stayed through the night' : 'people plan to stay through the night'), line: t('While the city was asleep') },
    s.wholeTime > 0 && { key: 'whole', icon: 'afternoon', value: s.wholeTime, title: t(came ? 'people were there in every shift' : 'people plan to come to every shift'), line: t('From the first hour to the last') },
    s.hours > 0 && { key: 'hours', icon: 'heart', value: s.hours, title: t('hours given, all together'), line: t('If we add up the time of every person') },
    !!favourite && { key: 'food', icon: 'food', value: s.dishes.reduce((n, d) => n + d.qty, 0), title: t('plates and drinks served'), line: s.minutes !== null ? t('Brought by volunteers in about {n} minutes', { n: Math.max(1, s.minutes) }) : '', body: <Rows list={s.dishes.slice(0, 5).map((d) => ({ name: d.name, n: d.qty }))} /> },
    s.shelters + s.rooms > 0 && { key: 'places', icon: 'tent', value: s.shelters + s.rooms, title: t('tents, umbrellas and rooms used'), line: s.nights > 0 ? plural(s.nights, '1 night slept in the rooms', '{n} nights slept in the rooms') : '' },
    s.talks > 0 && { key: 'talks', icon: 'talk', value: s.talks, title: t('conversations with a pastor'), line: t('Names and words stay private') },
    s.team > 0 && { key: 'team', icon: 'care', value: s.team, title: t('people served on the team'), line: t('Thank you to every one of them') },
    { key: 'end', icon: null, value: null, title: t(came ? 'Thank you for praying with us' : 'See you there'), line: event.motto },
  ];
  return slides.filter((x): x is Slide => !!x && x.value !== 1);
}

const asText = (slides: Slide[]) => slides.map((s) => (s.value === null ? [s.title, s.line].filter(Boolean).join('\n') : `${num(s.value)} ${s.title}${s.line ? `. ${s.line}` : ''}`)).join('\n\n');

function Count({ to, run }: { to: number; run: boolean }) {
  const [shown, setShown] = useState(run ? 0 : to);
  useEffect(() => {
    if (!run || matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown(to);
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const part = Math.min(1, (time - start) / 1100);
      setShown(Math.round(to * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, run]);
  return <>{num(shown)}</>;
}

const Face = ({ slide, n, run = false }: { slide: Slide; n: number; run?: boolean }) => (
  <div class={`slide tone-${n % 3} ${slide.body ? 'has-body' : ''}`}>
    <div class="slide-text">{slide.icon ? <span class="slide-icon"><Icon name={slide.icon} /></span> : <span class="slide-logo"><Logo /></span>}
      {slide.value !== null && <b class="slide-n"><Count to={slide.value} run={run} /></b>}
      <h2>{slide.title}</h2>{slide.line && <p>{slide.line}</p>}</div>
    {slide.body && <div class="slide-body">{slide.body}</div>}
  </div>
);

function Deck({ slides, onClose }: { slides: Slide[]; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const move = (by: number) => setAt((n) => Math.min(slides.length - 1, Math.max(0, n + by)));
  useEffect(() => {
    box.current?.focus();
    box.current?.requestFullscreen?.().catch(() => undefined);
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return;
      const by = KEYS.get(e.key);
      if (by) { e.preventDefault(); move(by); }
      if (e.key === 'Escape') onClose();
    };
    const left = () => { if (!document.fullscreenElement) onClose(); };
    addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', left);
    return () => {
      removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', left);
      document.body.style.overflow = '';
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);
  const slide = slides[at];
  return createPortal(
    <div class="deck" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('Our story')} onClick={(e) => { if (!(e.target instanceof Element && e.target.closest('button'))) move(e.clientX < innerWidth / 3 ? -1 : 1); }}>
      {slide && <Face key={slide.key} slide={slide} n={at} run />}
      <div class="deck-bar"><button type="button" aria-label={t('Back')} disabled={at === 0} onClick={() => move(-1)}><Icon name="back" /></button><span>{at + 1} / {slides.length}</span>
        <button type="button" aria-label={t('Next')} disabled={at === slides.length - 1} onClick={() => move(1)}><Icon name="next" /></button><button type="button" aria-label={t('Close')} onClick={onClose}><Icon name="close" /></button></div>
    </div>, document.body);
}

function Sheets({ slides, onDone }: { slides: Slide[]; onDone: () => void }) {
  useEffect(() => {
    document.body.dataset['print'] = 'story';
    addEventListener('afterprint', onDone);
    requestAnimationFrame(() => print());
    return () => { delete document.body.dataset['print']; removeEventListener('afterprint', onDone); };
  }, []);
  return createPortal(<div class="story-print"><style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>{slides.map((slide, n) => <Face key={slide.key} slide={slide} n={n} />)}</div>, document.body);
}

const read = <T,>(key: string, blank: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T ?? blank; } catch { return blank; } };
const keep = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be blocked */ } };

export function Story({ staff }: { staff: StaffState }) {
  const [numbers, setNumbers] = useState<Numbers | null>(() => read<Numbers | null>('story', null));
  const [failed, setFailed] = useState('');
  const [hidden, setHidden] = useState<string[]>(() => read('story-hidden', []));
  const [show, setShow] = useState<'' | 'deck' | 'print'>('');
  const load = async () => {
    setFailed('');
    const reply = await send('GET', '/staff/story', store.staffToken);
    if (!reply.ok) return setFailed(reply.message);
    setNumbers(reply.data as Numbers);
    keep('story', reply.data);
  };
  useEffect(() => { void load(); }, []);
  if (!numbers) return <><PageHead title={t('Our story')} />{failed ? <Empty icon="offline" title={t('This page didn’t open')} text={t(failed)}><Button onClick={load}><Icon name="refresh" />{t('Try now')}</Button></Empty> : <Skeleton tiles={6} rows={0} />}</>;
  const all = slidesOf(numbers, staff.event);
  const slides = all.filter((s) => !hidden.includes(s.key));
  const flip = (key: string) => { const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]; setHidden(next); keep('story-hidden', next); };
  const copy = async () => { try { await navigator.clipboard.writeText(asText(slides)); say(t('Copied. Paste it in WhatsApp or anywhere.')); } catch { say(t('Copying didn’t work on this phone.'), { bad: true }); } };
  return (
    <>
      <PageHead title={t('Our story')} about={t(numbers.basis === 'came' ? 'What happened, ready to show in church' : 'So far from registrations. When the event starts, it counts the people who really came.')}>
        <Button kind="light" onClick={copy}><Icon name="paste" />{t('Copy as text')}</Button><Button kind="light" onClick={() => setShow('print')}><Icon name="print" />{t('Print or save as PDF')}</Button><Button disabled={!slides.length} onClick={() => setShow('deck')}><Icon name="present" />{t('Present')}</Button></PageHead>
      {failed && <p class="calm"><Icon name="offline" />{t('No internet. These are the last numbers we saw.')}</p>}
      <div class="slides">{all.map((slide) => { const off = hidden.includes(slide.key); return <article key={slide.key} class={off ? 'off' : ''}><Face slide={slide} n={off ? 0 : slides.indexOf(slide)} /><Switch on={!off} label={`${t('Show')}: ${slide.title}`} text={t(off ? 'Hidden' : 'Shown')} onFlip={() => flip(slide.key)} /></article>; })}</div>
      {show === 'deck' && <Deck slides={slides} onClose={() => setShow('')} />}
      {show === 'print' && <Sheets slides={slides} onDone={() => setShow('')} />}
    </>
  );
}
