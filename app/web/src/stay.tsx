import { useState } from 'preact/hooks';
import { roomsLeft } from '../../shared/rooms.ts';
import { choices, overlaps, slotsLabel, stayPrice, type Choice } from '../../shared/time.ts';
import type { GuestState, Slots, StayKind, Unit } from '../../shared/types.ts';
import { kindName, kindsName, submitOrder, WhoSheet } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { now, useStore, uuid, type StayPick } from './store.ts';
import { Button, buzz, Chips, Count, Empty, Head, icons, roomNumber, rwf, Skeleton } from './ui.tsx';

export type Catalog = Pick<GuestState, 'event' | 'units' | 'roomTypes'>;
export const MOST_PICKS = 10;
export const sumOf = (picks: StayPick[]) => picks.reduce((sum, p) => sum + p.price, 0);
const pickName = (kind: StayKind, p: StayPick) => (p.unitId ? `${kindName(kind)} ${kind === 'room' ? roomNumber(p.unit) : p.unit}` : t(p.unit));
export const chosenLabel = (kind: StayKind, picks: StayPick[]) => (picks.length === 1 && picks[0] ? pickName(kind, picks[0]) : t('{n} chosen', { n: picks.length }));

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const partOf = (c: Choice) => `${c.slots[1] - c.slots[0]}${c.slots[0] % 2}`;
const part = (c: Choice) => capital(c.label.split(', ')[1] ?? c.label);
const freeAt = (unit: Unit, choice: Choice) => unit.open && stayPrice(unit, choice.slots) !== null && !unit.busy.some((b) => overlaps(b, choice.slots));

const typeOf = (guest: Catalog, p: StayPick) => (p.unitId ? guest.units.find((u) => u.id === p.unitId && u.kind === 'room')?.label : p.unit);

const moreRooms = (guest: Catalog, picks: StayPick[], type: string, slots: Slots) =>
  roomsLeft(guest.roomTypes.map((r) => ({ ...r, busy: [...r.busy, ...picks.filter((p) => typeOf(guest, p) === r.name).map((p) => p.slots)] })), guest.event.rooms, type, slots);

export const stillFree = (guest: Catalog, picks: StayPick[]) =>
  picks.reduce<StayPick[]>((kept, p) => {
    const type = guest.roomTypes.find((r) => r.name === typeOf(guest, p));
    const there = !p.unitId || guest.units.some((u) => u.id === p.unitId && u.open && !u.busy.some((b) => overlaps(b, p.slots)));
    return there && (type ? moreRooms(guest, kept, type.name, p.slots) > 0 : p.unitId) ? [...kept, p] : kept;
  }, []);

export function PickedStays({ guest, kind, picks, onPicks }: { guest: Catalog; kind: StayKind; picks: StayPick[]; onPicks: (picks: StayPick[]) => void }) {
  return (
    <div class="picked">{picks.map((p, i) => <div class="row between" key={i}>
      <span class="row">{icons[kind]}<span><b>{pickName(kind, p)}</b><br /><small>{kind === 'room' && p.unitId && `${t(typeOf(guest, p) ?? '')}, `}{slotsLabel(guest.event, kind, p.slots, lang())}</small></span></span>
      <span class="row"><b>{rwf(p.price)}</b><button type="button" class="round soft" aria-label={`${t('Remove')}: ${p.unit}`} onClick={() => onPicks(picks.filter((x) => x !== p))}><Icon name="close" size={20} /></button></span>
    </div>)}</div>
  );
}

/** The first time a place, or a room type, can still be booked. */
export function firstFree(guest: Catalog, kind: StayKind, want: { unitId?: string; roomType?: string }): StayPick | null {
  const unit = guest.units.find((u) => u.id === want.unitId);
  const type = guest.roomTypes.find((r) => r.name === want.roomType);
  const numbered = type && guest.units.filter((u) => u.kind === 'room' && u.label === type.name);
  for (const c of choices(guest.event, kind, now(), lang())) {
    if (type && (!type.price || moreRooms(guest, [], type.name, c.slots) <= 0)) continue;
    const free = unit ? (freeAt(unit, c) ? unit : undefined) : numbered?.find((u) => freeAt(u, c));
    if (free) return { unitId: free.id, unit: free.name, slots: c.slots, price: stayPrice(free, c.slots) ?? 0 };
    if (type && !numbered?.length) return { unitId: null, unit: type.name, slots: c.slots, price: type.price * (c.slots[1] - c.slots[0]) / 2 };
  }
  return null;
}

export function StayPicker({ guest, kind, picks, onPicks }: { guest: Catalog; kind: StayKind; picks: StayPick[]; onPicks: (picks: StayPick[]) => void }) {
  const times = choices(guest.event, kind, now(), lang());
  const [chosen, setTime] = useState<number | null>(() => { const at = picks[0]?.slots; return at ? times.findIndex((c) => c.slots[0] === at[0] && c.slots[1] === at[1]) : null; });
  const time = chosen !== null && times[chosen] ? chosen : 0;
  const choice = times[time];
  if (!choice) return <Empty icon="clock" title={t('Booking has ended.')} />;

  const chips = <Chips label={t('When')} value={time} options={times.map((c, i) => ({ value: i, label: c.label }))} onPick={setTime} />;
  if (kind === 'room') return <>{chips}<RoomTypes guest={guest} choice={choice} picks={picks} onPicks={onPicks} /></>;

  const units = guest.units.filter((u) => u.kind === kind);
  const best = (u: Unit) => { const free = times.filter((c) => c.day === choice.day && freeAt(u, c)); return free.find((c) => c === choice) ?? free[0]; };
  const pickedIn = (u: Unit) => picks.find((p) => p.unitId === u.id && overlaps(p.slots, choice.day === null ? choice.slots : [2 * choice.day, 2 * choice.day + 2]));
  const shown = units.flatMap((u) => { const offer = best(u); const picked = pickedIn(u); return offer ? [{ unit: u, offer, picked, off: !picked && (offer !== choice || picks.length >= MOST_PICKS) }] : []; });
  const hidden = units.filter((u) => u.open).length - shown.length;
  const full = picks.length >= MOST_PICKS;
  const flip = (u: Unit, offer: Choice, picked: StayPick | undefined) => {
    buzz();
    onPicks(picked ? picks.filter((p) => p !== picked) : [...picks, { unitId: u.id, unit: u.name, slots: offer.slots, price: stayPrice(u, offer.slots) ?? 0 }]);
  };
  const partial = (offer: Choice, picked: StayPick | undefined) => {
    const at = picked ? times.find((c) => c.slots[0] === picked.slots[0] && c.slots[1] === picked.slots[1]) : offer;
    return at && at !== choice ? at.day === null ? t('Both days') : choice.day === null ? at.label.split(', ')[0] ?? '' : at.full ? part(at) : t(at.slots[0] % 2 ? 'Afternoon only' : 'Morning only') : '';
  };
  const sample = units[0];

  return (
    <>
      <Chips label={t('When')} value={choice.day ?? -1} options={[...new Map(times.map((c) => [c.day, { value: c.day ?? -1, label: c.day === null ? t('Both days') : c.label.split(', ')[0] ?? '' }])).values()]}
          onPick={(day) => { const same = times.findIndex((c) => (c.day ?? -1) === day && partOf(c) === partOf(choice)); setTime(same >= 0 ? same : times.findIndex((c) => (c.day ?? -1) === day)); }} />
        {choice.day !== null && <Chips label={t('Time')} value={time} options={times.flatMap((c, i) => (c.day === choice.day ? [{ value: i, label: part(c) }] : []))} onPick={setTime} />}
      {sample && <p class="muted">{sample.priceHalf !== null && <>{t('Half day')} {rwf(sample.priceHalf)}, </>}{t('full day')} {rwf(sample.priceFull)}{guest.event.days > 1 && <>, {t('both days')} {rwf(sample.priceFull * guest.event.days)}</>}. {t('Morning {a} to {b}, afternoon until {c}.', { a: guest.event.dayStarts, b: guest.event.midday, c: guest.event.dayEnds })}</p>}
      {shown.length > 0 && (
        <div class="map">{shown.map(({ unit, offer, picked, off }) => (
          <button type="button" class="unit" key={unit.id} aria-pressed={!!picked} disabled={off} aria-label={`${kindName(kind)} ${unit.name}${partial(offer, picked) && `, ${partial(offer, picked)}`}`} onClick={() => flip(unit, offer, picked)}>
            <Icon name={kind} size={28} />{unit.name}{partial(offer, picked) && <small>{partial(offer, picked)}</small>}
          </button>
        ))}</div>
      )}
      {!units.length ? <Empty icon={kind} title={t('Nothing to book here yet.')} text={t('Look again a little later.')} />
        : shown.every((s) => s.off) && !full ? <p><b>{t('All taken for this time.')}</b> {t('Try another time.')}</p>
        : <p class="muted">{full ? t('You can book up to {n} at once.', { n: MOST_PICKS }) : t('Tap as many as you need.')}{hidden > 0 && ` ${choice.day === null ? t('Tents taken on one of the days are not shown.') : hidden === 1 ? t('1 is fully booked.') : t('{n} are fully booked.', { n: hidden })}`}</p>}
    </>
  );
}

function RoomTypes({ guest, choice, picks, onPicks }: { guest: Catalog; choice: Choice; picks: StayPick[]; onPicks: (picks: StayPick[]) => void }) {
  const [open, setOpen] = useState<string | null>(() => (picks[0] && typeOf(guest, picks[0])) ?? null);
  // A type without a price is not for sale yet.
  const types = guest.roomTypes.filter((r) => r.price > 0);
  if (!types.length) return <Empty icon="room" title={t('Nothing to book here yet.')} text={t('Look again a little later.')} />;
  const nights = (choice.slots[1] - choice.slots[0]) / 2;
  const full = picks.length >= MOST_PICKS;
  return (
    <>
      <p class="muted">{t('Choose a type, then tap the room you want.')}</p>
      {types.map((r) => {
        const price = r.price * nights;
        const more = Math.max(0, moreRooms(guest, picks, r.name, choice.slots));
        const rooms = guest.units.filter((u) => u.kind === 'room' && u.label === r.name);
        const pickedIn = (u: Unit) => picks.find((p) => p.unitId === u.id && overlaps(p.slots, choice.slots));
        const shown = rooms.filter((u) => freeAt(u, choice) || pickedIn(u)).sort((a, b) => Number(roomNumber(a.name)) - Number(roomNumber(b.name)));
        const free = Math.min(more, shown.filter((u) => !pickedIn(u)).length);
        const mine = rooms.length ? picks.filter((p) => typeOf(guest, p) === r.name) : picks.filter((p) => p.unit === r.name && p.slots[0] === choice.slots[0] && p.slots[1] === choice.slots[1]);
        const about = <>{icons.room}<span class="grow"><b>{t(r.name)}</b><br /><small>{t('Sleeps {n}', { n: r.sleeps })}{rooms.length > 0 && `, ${free ? t('{n} free', { n: free }) : t('none left')}`}</small></span><span class="right"><b>{rwf(price)}</b><br /><small>{nights > 1 ? t('for {n} nights', { n: nights }) : t('per night')}</small></span></>;
        if (!rooms.length) {
          const set = (n: number) => onPicks(n > mine.length ? [...picks, { unitId: null, unit: r.name, slots: choice.slots, price }] : picks.filter((p) => p !== mine[mine.length - 1]));
          const most = mine.length + Math.min(MOST_PICKS - picks.length, more);
          return <section class="card stack" key={r.name}><div class="row">{about}</div>
            {most > 0 ? <Count label={t('How many')} value={mine.length} max={most} onValue={set} /> : <b>{t(full ? 'You can book up to {n} at once.' : 'All taken for this time.', { n: MOST_PICKS })}</b>}
            <small>{t('You choose the type. The hotel gives the room number, and it shows here in the app.')}</small></section>;
        }
        const flip = (u: Unit) => { const had = pickedIn(u); buzz(); onPicks(had ? picks.filter((p) => p !== had) : [...picks, { unitId: u.id, unit: u.name, slots: choice.slots, price }]); };
        return <section class="card room-type" key={r.name}>
          <button type="button" class="room-top" aria-expanded={open === r.name} onClick={() => setOpen(open === r.name ? null : r.name)}>{about}<Icon name="next" size={20} /></button>
          {open === r.name && <div class="stack">
            {shown.length > 0 && <div class="map numbers">{shown.map((u) => <button type="button" class="unit" key={u.id} aria-pressed={!!pickedIn(u)} disabled={!pickedIn(u) && (full || more <= 0)} aria-label={`${t('Room')} ${roomNumber(u.name)}`} onClick={() => flip(u)}>{roomNumber(u.name)}</button>)}</div>}
            <small>{full ? t('You can book up to {n} at once.', { n: MOST_PICKS }) : free || mine.length ? t('Rooms already taken are not shown.') : <><b>{t('All taken for this time.')}</b> {t('Try another time.')}</>}</small>
          </div>}
        </section>;
      })}
    </>
  );
}

export function Stay({ kind }: { kind: 'tent' | 'room' }) {
  const { guest } = useStore();
  const [picked, setPicks] = useState<StayPick[]>([]);
  const [open, setOpen] = useState(false);
  const title = t(kind === 'room' ? 'Pick your rooms' : 'Pick your tents');
  if (!guest) return <><Head title={title} color="blue" /><main class="body"><Skeleton rows={0} tiles={8} /></main></>;
  const picks = stillFree(guest, picked);
  const total = sumOf(picks);
  return (
    <>
      <Head title={title} color="blue" />
      <main class="body"><StayPicker key={kind} guest={guest} kind={kind} picks={picks} onPicks={setPicks} /></main>
      {picks.length > 0 && <div class="bar"><Button class="split" onClick={() => setOpen(true)}><span>{chosenLabel(kind, picks)}</span><span>{rwf(total)}</span></Button></div>}
      {open && picks.length > 0 && (
        <WhoSheet title={picks.length === 1 ? chosenLabel(kind, picks) : `${kindsName(kind)}: ${picks.length}`} action={`${t('Book')}, ${rwf(total)}`} onClose={() => setOpen(false)}
          onGo={() => submitOrder(uuid(), stayBody(kind, picks))}><PickedStays guest={guest} kind={kind} picks={picks} onPicks={setPicks} /></WhoSheet>
      )}
    </>
  );
}

export const stayBody = (kind: StayKind, picks: StayPick[]) => ({ kind, stays: picks.map(({ unitId, unit, slots }) => (unitId ? { unitId, slots } : { roomType: unit, slots })), total: sumOf(picks) });
