import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { cleanPhone } from '../../shared/momo.ts';
import type { Me } from '../../shared/types.ts';
import { clockLabel, dayName, shiftLabel, shiftStart } from '../../shared/time.ts';
import { Brand } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { SavePass, Ticket } from './pass.tsx';
import { clearProblem, enqueue, lookAround, problem, profileJob, saveProfile, setDraft, store, useStore, uuid, type Draft, type StayPick } from './store.ts';
import { anyFree, KindChips, PickedStays, StayPicker, stayBody, stillFree, sumOf } from './stay.tsx';
import { Button, buzz, Chips, Count, Field, go, People, rwf } from './ui.tsx';

type Step = 'hello' | 'days' | 'name' | 'phone' | 'who' | 'church' | 'about' | 'shifts' | 'tent' | 'ready';
const STEPS: Step[] = ['hello', 'days', 'name', 'phone', 'who', 'church', 'about', 'shifts', 'tent', 'ready'];

const Answer = ({ on = false, onPick, children }: { on?: boolean; onPick: () => void; children: ComponentChildren }) =>
  <button type="button" class="answer" aria-pressed={on} onClick={() => { buzz(); onPick(); }}>{children}</button>;

const BLANK: Me = { name: '', phone: '', code: '', church: '', gender: '', ageGroup: '', party: 'individual', people: 1, children: 0, emergency: '', shifts: [], days: [], arrived: false, registered: false };

export function Welcome() {
  const { guest, draft: saved, profile } = useStore();
  const me = guest?.me;
  const draft: Draft = saved ?? {
    step: 0, name: profile.name || me?.name || '', phone: profile.phone || me?.phone || '', church: me?.church ?? '', gender: me?.gender ?? '', ageGroup: me?.ageGroup ?? '',
    party: me?.party ?? 'individual', people: me?.people ?? 1, children: me?.children ?? 0, emergency: me?.emergency ?? '', shifts: me?.shifts ?? [], days: me?.days ?? [],
  };
  const [error, setError] = useState('');
  const [other, setOther] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const event = guest?.event;
  const step = STEPS[draft.step] ?? 'hello';
  useEffect(() => { if (step !== 'hello') title.current?.focus(); scrollTo(0, 0); }, [step]);

  const keep = (change: Partial<Draft>) => { setError(''); setDraft({ ...draft, ...(store.draft ?? {}), ...change }); };
  const offersTents = !!guest && guest.event.showTent && anyFree(guest, ['tent', 'igitaka']);
  const skipped = (n: number) => (STEPS[n] === 'days' && (event?.days ?? 1) < 2) || (STEPS[n] === 'tent' && !offersTents);
  const next = (change: Partial<Draft> = {}) => keep({ ...change, step: draft.step + (skipped(draft.step + 1) ? 2 : 1) });
  const back = () => keep({ step: Math.max(0, draft.step - (skipped(draft.step - 1) ? 2 : 1)) });
  const tents = draft.stays ?? { kind: 'tent' as const, picks: [] };
  const picks = guest ? stillFree(guest, tents.picks) : [];
  const first = draft.name.trim().split(/\s+/)[0] ?? '';

  const finish = (wanted: StayPick[] = []) => {
    const { church, gender, ageGroup, party, people, children, emergency, shifts, days } = draft;
    saveProfile(draft.name.trim(), draft.phone.trim());
    enqueue(profileJob(), { key: 'registration', method: 'PUT', path: '/registration', token: store.profile.token, body: { church, gender, ageGroup, party, people, children: Math.min(children ?? 0, people), emergency, shifts, days } });
    const careId = uuid();
    if (draft.pastor) enqueue({ key: `care:${careId}`, method: 'POST', path: '/care', token: store.profile.token, body: { id: careId, topic: 'private', wanted: null, note: '', placeId: null, pastorId: null } });
    const orderId = wanted.length ? uuid() : undefined;
    if (orderId) enqueue({ key: `order:${orderId}`, method: 'POST', path: '/orders', token: store.profile.token, body: { id: orderId, ...stayBody(tents.kind, wanted) } });
    buzz();
    keep({ step: STEPS.length - 1, ...(orderId ? { orderId } : {}) });
  };
  const heading = (text: string, about = '') => <><h1 ref={title} tabIndex={-1}>{text}</h1>{about && <p>{about}</p>}</>;

  if (step === 'hello') {
    const last = event ? dayName(event, event.days - 1, lang()) : '';
    return (
      <div class="welcome"><Brand />
        <main class="ask" key="hello">
          {heading(event ? t('Welcome to the {event}', { event: event.name }) : t('Welcome'), event?.motto)}
          {event && <p><b>{event.days > 1 ? t('{from} to {to}', { from: dayName(event, 0, lang()), to: last }) : last}</b></p>}
          <p>{t('We’ll ask a few quick questions, then give you your pass.')}</p>
          <Button disabled={!event} onClick={() => next()}>{t(event ? 'Let’s begin' : 'One moment…')}</Button>
          <a class="btn light" href="#/recover">{t('I booked on another phone')}</a>
          <Button kind="text" onClick={() => { lookAround(); go('#/'); }}>{t('Look around first')}</Button>
        </main>
      </div>
    );
  }
  if (!event) return <p class="body">{t('One moment…')}</p>;

  if (step === 'ready') {
    const failed = problem('registration') ?? problem('profile');
    const { orderId } = draft;
    const leave = (to: string) => { setDraft(null); go(to); };
    return (
      <div class="welcome"><main class="ask done" key="ready">
        {failed ? <>{heading(t('That didn’t go through'), t(failed.message))}<Button class="wide" onClick={() => { clearProblem(failed.key); leave('#/register'); }}>{t('Check my answers')}</Button></> : <>
          <div class="row"><svg class="done-tick" aria-hidden="true" viewBox="0 0 48 48"><path class="tick" d="M12 25l9 9 16-19" /></svg><h1 ref={title} tabIndex={-1}>{t('You’re in, {name}!', { name: first })}</h1></div>
          <div class="pass"><Ticket /></div>
          {orderId && <Button class="wide" onClick={() => leave(`#/order/${orderId}`)}>{t('Next: pay for your booking')}</Button>}
          <SavePass />
          <Button class="wide" kind={orderId ? 'text' : 'main'} onClick={() => leave('#/')}>{t(orderId ? 'I’ll pay later' : 'Go to the menu')}</Button>
        </>}
      </main></div>
    );
  }

  const shiftDay = (n: number) => Math.floor((shiftStart(event, n) - shiftStart(event, 1)) / 86_400_000);
  const shifts = Array.from({ length: event.shifts }, (_, i) => i + 1).filter((n) => !draft.days.length || draft.days.includes(shiftDay(n)));
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  const go2 = (e: Event, ok: boolean, message: string) => { e.preventDefault(); if (ok) next(); else setError(message); };
  const mistake = error && <p class="error" role="alert">{error}</p>;

  const ask = {
    days: () => <>
      {heading(event.days === 2 ? t('Will you be with us for both days, or just one?') : t('Which days will you be with us?'))}
      <Answer on={draft.days.length === event.days} onPick={() => next({ days: Array.from({ length: event.days }, (_, i) => i) })}><span>{t(event.days === 2 ? 'Both days' : 'All the days')}<br /><small>{t('{from} to {to}', { from: dayName(event, 0, lang()), to: dayName(event, event.days - 1, lang()) })}</small></span></Answer>
      {Array.from({ length: event.days }, (_, i) => <Answer key={i} on={draft.days.length === 1 && draft.days[0] === i} onPick={() => next({ days: [i], shifts: [] })}>{t('Only {day}', { day: dayName(event, i, lang()) })}</Answer>)}
      <Answer onPick={() => next({ days: [] })}>{t('I’m not sure yet')}</Answer>
    </>,
    name: () => <form class="ask-form" noValidate onSubmit={(e) => go2(e, draft.name.trim().length > 1, t('Write your name.'))}>
      {heading(draft.days.length === event.days ? t('Wonderful, we’ll see you for all of it! What’s your name?') : t('Good to have you. What’s your name?'))}
      <Field label={t('Full name')} name="name" autoComplete="name" value={draft.name} onValue={(name) => keep({ name })} />{mistake}
      <Button type="submit">{t('Continue')}</Button></form>,
    phone: () => <form class="ask-form" noValidate onSubmit={(e) => go2(e, !!cleanPhone(draft.phone), t('Check the phone number. It should look like 078 123 4567.'))}>
      {heading(t('Nice to meet you, {name}. What number can we reach you on?', { name: first }), t('Our team uses it to find you, for example when your food arrives. No password needed.'))}
      <Field label={t('Phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" placeholder="078 123 4567" value={draft.phone} onValue={(phone) => keep({ phone })} />{mistake}
      <Button type="submit">{t('Continue')}</Button></form>,
    who: () => <>
      {heading(t('Who is coming with you?'))}
      <Answer on={draft.party === 'individual' && draft.people === 1 && !!draft.church} onPick={() => next({ party: 'individual', people: 1 })}>{t('It’s just me')}</Answer>
      <Answer on={draft.party === 'family'} onPick={() => keep({ party: 'family', people: Math.max(2, draft.people) })}>{t('My family')}</Answer>
      <Answer on={draft.party === 'group'} onPick={() => keep({ party: 'group', people: Math.max(2, draft.people) })}>{t('A small group')}</Answer>
      {draft.party !== 'individual' && <>
        <h2>{t('How many of you, counting yourself?')}</h2>
        <People value={draft.people} onValue={(people) => keep({ people })} />
        <Count label={t('How many are children?')} value={Math.min(draft.children ?? 0, draft.people)} max={draft.people} onValue={(children) => keep({ children })} />
        <Button onClick={() => next()}>{t('Continue')}</Button></>}
    </>,
    church: () => {
      const ours = event.church.split(',')[0] ?? '';
      const typing = other || (!!draft.church && draft.church !== ours);
      return <form class="ask-form" noValidate onSubmit={(e) => go2(e, draft.church.trim().length > 1, t('Write the name of your church.'))}>
        {heading(t('Which church do you call home?'))}
        {ours && <Answer on={draft.church === ours} onPick={() => { setOther(false); next({ church: ours }); }}>{ours}</Answer>}
        {!typing && <Answer onPick={() => { setOther(true); keep({ church: '' }); }}>{t('Another church')}</Answer>}
        {!typing && <Answer onPick={() => next({ church: 'Visitor' })}>{t('I’m just visiting')}</Answer>}
        {typing && <Field label={t('Church or parish')} value={draft.church === ours ? '' : draft.church} onValue={(church) => { setOther(true); keep({ church }); }} />}{mistake}
        {typing && <Button type="submit">{t('Continue')}</Button>}</form>;
    },
    about: () => <>
      {heading(t('A little about you, {name}', { name: first }), t('This helps us prepare for everyone.'))}
      <h2>{t('Gender')}</h2>
      <Chips label={t('Gender')} value={draft.gender} options={[{ value: 'female' as const, label: t('Female') }, { value: 'male' as const, label: t('Male') }]} onPick={(gender) => keep({ gender })} />
      <h2>{t('Age group')}</h2>
      <Chips label={t('Age group')} value={draft.ageGroup} options={[{ value: 'child' as const, label: t('Child') }, { value: 'youth' as const, label: t('Youth') }, { value: 'adult' as const, label: t('Adult') }]} onPick={(ageGroup) => keep({ ageGroup })} />
      {event.showCare && !guest?.care.length && <label class="check"><input type="checkbox" checked={!!draft.pastor} onChange={(e) => keep({ pastor: e.currentTarget.checked })} /><span>{t('I would like to talk to a pastor')}<br /><small>{t('It’s free, and only the pastors see this.')}</small></span></label>}
      <Button disabled={!draft.gender || !draft.ageGroup} onClick={() => next()}>{t('Continue')}</Button>
    </>,
    shifts: () => <>
      {heading(t('When will you be praying with us, {name}?', { name: first }), t('Pick as many as you like. You can change this later.'))}
      <Answer on={draft.shifts.length === shifts.length} onPick={() => keep({ shifts: draft.shifts.length === shifts.length ? [] : shifts })}>{t('The whole time')}</Answer>
      {[...new Set(shifts.map(shiftDay))].map((d) => <section class="stack slots" key={d}><h2>{dayName(event, d, lang())}</h2>
        <Chips label={dayName(event, d, lang())} value={draft.shifts} options={shifts.filter((n) => shiftDay(n) === d).map((n) => ({ value: n, label: shiftLabel(event, n, lang()).split(', ')[1] ?? clockLabel(shiftStart(event, n)) }))} onPick={(n) => keep({ shifts: toggle(draft.shifts, n) })} /></section>)}
      <Button onClick={() => (offersTents ? next() : finish())}>{t(!draft.shifts.length ? 'I’ll decide later' : offersTents ? 'Continue' : 'Get my pass')}</Button>
    </>,
    tent: () => guest && <>
      {heading(t('Last one, {name}. Would you like a tent or umbrella?', { name: first }), t('A place to rest during the day. You pay with MoMo after this.'))}
      <KindChips guest={guest} kind={tents.kind} onKind={(kind) => keep({ stays: { kind, picks: [] } })} />
      <StayPicker key={tents.kind} guest={{ ...guest, me: guest.me ?? { ...BLANK, days: draft.days } }} kind={tents.kind} picks={picks} onPicks={(chosen) => keep({ stays: { ...tents, picks: chosen } })} />
      {picks.length > 0 && <PickedStays guest={guest} kind={tents.kind} picks={picks} onPicks={(chosen) => keep({ stays: { ...tents, picks: chosen } })} />}
      {picks.length > 0 && <Button class="split" onClick={() => finish(picks)}><span>{t('Book and get my pass')}</span><span>{rwf(sumOf(picks))}</span></Button>}
      <Button kind={picks.length ? 'text' : 'main'} onClick={() => finish()}>{t('Not now, get my pass')}</Button>
    </>,
  }[step];

  return (
    <div class="welcome">
      <div class="brand"><button type="button" class="round soft" aria-label={t('Back')} onClick={back}><svg aria-hidden="true" width="12" height="20" viewBox="0 0 12 20"><path d="M10 2l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg></button>
        <div class="progress grow" style="margin:0" role="progressbar" aria-valuemin={0} aria-valuemax={STEPS.length - 2} aria-valuenow={draft.step} aria-label={t('Questions')}><i style={`width:${(draft.step / (STEPS.length - 2)) * 100}%`} /></div></div>
      <main class="ask" key={step}>{ask()}</main>
    </div>
  );
}
