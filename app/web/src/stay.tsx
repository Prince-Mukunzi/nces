import { useState } from 'preact/hooks';
import { choices, overlaps, slotsLabel, stayPrice, type Choice } from '../../shared/time.ts';
import type { GuestState, StayKind, Unit } from '../../shared/types.ts';
import { kindName, kindsName, submitOrder, WhoSheet } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { now, useStore, uuid, type StayPick } from './store.ts';
import { Button, buzz, Chips, Empty, Head, icons, rwf, Skeleton } from './ui.tsx';

export const MOST_PICKS = 10;
export const sumOf = (picks: StayPick[]) => picks.reduce((sum, p) => sum + p.price, 0);
export const chosenLabel = (kind: StayKind, picks: StayPick[]) => (picks.length === 1 ? `${kindName(kind)} ${picks[0]?.unit}` : t('{n} chosen', { n: picks.length }));

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const partOf = (c: Choice) => `${c.slots[1] - c.slots[0]}${c.slots[0] % 2}`;
const part = (c: Choice) => capital(c.label.split(', ')[1] ?? c.label);
const freeAt = (unit: Unit, choice: Choice) => unit.open && stayPrice(unit, choice.slots) !== null && !unit.busy.some((b) => overlaps(b, choice.slots));

export const stillFree = (guest: GuestState, picks: StayPick[]) =>
  picks.filter((p) => guest.units.some((u) => u.id === p.unitId && u.open && !u.busy.some((b) => overlaps(b, p.slots))));

export const anyFree = (guest: GuestState, kinds: StayKind[]) =>
  kinds.some((kind) => { const times = choices(guest.event, kind, now()); return guest.units.some((u) => u.kind === kind && times.some((c) => freeAt(u, c))); });

export function PickedStays({ guest, kind, picks, onPicks }: { guest: GuestState; kind: StayKind; picks: StayPick[]; onPicks: (picks: StayPick[]) => void }) {
  return (
    <div class="picked">{picks.map((p) => <div class="row between" key={`${p.unitId}${p.slots[0]}`}>
      <span class="row">{icons[kind]}<span><b>{kindName(kind)} {p.unit}</b><br /><small>{slotsLabel(guest.event, kind, p.slots, lang())}</small></span></span>
      <span class="row"><b>{rwf(p.price)}</b><button type="button" class="round soft" aria-label={`${t('Remove')}: ${p.unit}`} onClick={() => onPicks(picks.filter((x) => x !== p))}><Icon name="close" size={20} /></button></span>
    </div>)}</div>
  );
}

export function StayPicker({ guest, kind, picks, onPicks }: { guest: GuestState; kind: StayKind; picks: StayPick[]; onPicks: (picks: StayPick[]) => void }) {
  const [chosen, setTime] = useState<number | null>(null);
  const times = choices(guest.event, kind, now(), lang());
  const days = guest.me?.days ?? [];
  const wanted = times.findIndex((c) => (days.length > 1 && kind === 'room' ? c.slots[1] - c.slots[0] === 2 * days.length : c.day === days[0]));
  const time = chosen !== null && chosen < times.length ? chosen : Math.max(0, wanted);
  const choice = times[time];
  if (!choice) return <Empty icon="clock" title={t('Booking has ended.')} />;

  const units = guest.units.filter((u) => u.kind === kind);
  const near = (c: Choice) => (kind === 'room' ? overlaps(c.slots, choice.slots) : c.day === choice.day);
  const best = (u: Unit) => { const free = times.filter((c) => near(c) && freeAt(u, c)); return free.find((c) => c === choice) ?? free[0]; };
  const pickedIn = (u: Unit) => picks.find((p) => p.unitId === u.id && overlaps(p.slots, kind === 'room' ? choice.slots : [2 * choice.day, 2 * choice.day + 2]));
  const shown = units.flatMap((u) => { const offer = best(u); return offer ? [{ unit: u, offer, picked: pickedIn(u) }] : []; });
  const hidden = units.filter((u) => u.open).length - shown.length;
  const full = picks.length >= MOST_PICKS;
  const flip = (u: Unit, offer: Choice, picked: StayPick | undefined) => {
    buzz();
    onPicks(picked ? picks.filter((p) => p !== picked) : [...picks, { unitId: u.id, unit: u.name, slots: offer.slots, price: stayPrice(u, offer.slots) ?? 0 }]);
  };
  const partial = (offer: Choice, picked: StayPick | undefined) => {
    const at = picked ? times.find((c) => c.slots[0] === picked.slots[0] && c.slots[1] === picked.slots[1]) : offer;
    return at && at !== choice ? kind === 'room' ? at.label : at.full ? part(at) : t(at.slots[0] % 2 ? 'Afternoon only' : 'Morning only') : '';
  };
  const sample = units[0];
  const labels = [...new Set(shown.map(({ unit }) => unit.label))];

  return (
    <>
      {kind === 'room' ? <Chips label={t('When')} value={time} options={times.map((c, i) => ({ value: i, label: c.label }))} onPick={setTime} /> : <>
        <Chips label={t('When')} value={choice.day} options={[...new Map(times.map((c) => [c.day, { value: c.day, label: c.label.split(', ')[0] ?? '' }])).values()]}
          onPick={(day) => { const same = times.findIndex((c) => c.day === day && partOf(c) === partOf(choice)); setTime(same >= 0 ? same : times.findIndex((c) => c.day === day)); }} />
        <Chips label={t('Time')} value={time} options={times.flatMap((c, i) => (c.day === choice.day ? [{ value: i, label: part(c) }] : []))} onPick={setTime} />
      </>}
      {kind !== 'room' && sample && <p class="muted">{sample.priceHalf !== null && <>{t('Half day')} {rwf(sample.priceHalf)}, </>}{t('full day')} {rwf(sample.priceFull)}. {t('Morning {a} to {b}, afternoon until {c}.', { a: guest.event.dayStarts, b: guest.event.midday, c: guest.event.dayEnds })}</p>}
      {kind === 'room' ? labels.map((label) => (
        <section class="stack" key={label}>
          {label && <h2>{t(label)}</h2>}
          {shown.filter(({ unit }) => unit.label === label).map(({ unit, offer, picked }) => (
            <button type="button" class="room" key={unit.id} aria-pressed={!!picked} disabled={full && !picked} onClick={() => flip(unit, offer, picked)}>
              {icons.room}<span class="grow"><b>{unit.name}</b><br /><small>{partial(offer, picked) || t('Sleeps {n}', { n: unit.sleeps })}</small></span><b>{rwf(stayPrice(unit, offer.slots) ?? unit.priceFull)}</b>
            </button>
          ))}
        </section>
      )) : shown.length > 0 && (
        <div class="map">{shown.map(({ unit, offer, picked }) => (
          <button type="button" class="unit" key={unit.id} aria-pressed={!!picked} disabled={full && !picked} aria-label={`${kindName(kind)} ${unit.name}${partial(offer, picked) && `, ${partial(offer, picked)}`}`} onClick={() => flip(unit, offer, picked)}>
            <Icon name={kind} size={28} />{unit.name}{partial(offer, picked) && <small>{partial(offer, picked)}</small>}
          </button>
        ))}</div>
      )}
      {!units.length ? <Empty icon={kind} title={t(kind === 'room' ? 'Rooms open here soon.' : 'Nothing to book here yet.')} text={t('Look again a little later.')} />
        : !shown.length ? <p><b>{t('All taken for this time.')}</b> {t('Try another time.')}</p>
        : <p class="muted">{full ? t('You can book up to {n} at once.', { n: MOST_PICKS }) : t('Tap as many as you need.')}{hidden > 0 && ` ${hidden === 1 ? t('1 is fully booked.') : t('{n} are fully booked.', { n: hidden })}`}</p>}
    </>
  );
}

export function KindChips({ guest, kind, onKind }: { guest: GuestState; kind: StayKind; onKind: (kind: StayKind) => void }) {
  if (kind === 'room' || !guest.units.some((u) => u.kind === 'igitaka')) return null;
  return <Chips label={t('Pick your tent')} value={kind} options={[{ value: 'tent' as StayKind, label: t('Tent') }, { value: 'igitaka' as StayKind, label: t('Igitaka') }]} onPick={onKind} />;
}

export function Stay({ first }: { first: StayKind }) {
  const { guest } = useStore();
  const [kind, setKind] = useState<StayKind>(first);
  const [picked, setPicks] = useState<StayPick[]>([]);
  const [open, setOpen] = useState(false);
  const title = t({ room: 'Pick your rooms', igitaka: 'Pick your imitaka', tent: 'Pick your tents' }[kind]);
  if (!guest) return <><Head title={title} color="blue" /><main class="body"><Skeleton rows={0} tiles={8} /></main></>;
  const picks = stillFree(guest, picked);
  const total = sumOf(picks);
  return (
    <>
      <Head title={title} color="blue"><KindChips guest={guest} kind={kind} onKind={(k) => { setKind(k); setPicks([]); }} /></Head>
      <main class="body"><StayPicker key={kind} guest={guest} kind={kind} picks={picks} onPicks={setPicks} /></main>
      {picks.length > 0 && <div class="bar"><Button class="split" onClick={() => setOpen(true)}><span>{chosenLabel(kind, picks)}</span><span>{rwf(total)}</span></Button></div>}
      {open && picks.length > 0 && (
        <WhoSheet title={picks.length === 1 ? chosenLabel(kind, picks) : `${kindsName(kind)}: ${picks.length}`} action={`${t('Book')}, ${rwf(total)}`} onClose={() => setOpen(false)}
          onGo={() => submitOrder(uuid(), stayBody(kind, picks))}><PickedStays guest={guest} kind={kind} picks={picks} onPicks={setPicks} /></WhoSheet>
      )}
    </>
  );
}

export const stayBody = (kind: StayKind, picks: StayPick[]) => ({ kind, stays: picks.map(({ unitId, slots }) => ({ unitId, slots })), total: sumOf(picks) });
