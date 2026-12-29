import { useState } from 'preact/hooks';
import { localTime, overlaps, slotsLabel } from '../../shared/time.ts';
import type { EventInfo, Slots, StaffOrder, StaffState, Stay, StayKind, Unit } from '../../shared/types.ts';
import { book } from './desk.ts';
import { teamStatus } from './money.tsx';
import { StayRow } from './guests.tsx';
import { lang, t } from './i18n.ts';
import { Glyph } from './icons.tsx';
import { firstFree } from './stay.tsx';
import { now } from './store.ts';
import { Button, go, Phone, Sheet } from './ui.tsx';

/** The half day it is now, or null before the event. */
function halfNow(event: EventInfo): number | null {
  const [date = '', clock = ''] = localTime(now()).split('T');
  const half = Math.round((Date.parse(date) - Date.parse(event.firstDay)) / 86_400_000) * 2 + (clock >= event.midday ? 1 : 0);
  return half < 0 ? null : half;
}

type Booked = { order: StaffOrder; stay: Stay };
export const bookedIn = (staff: StaffState, fits: (stay: Stay) => boolean): Booked[] =>
  staff.orders.filter((o) => o.kind !== 'food' && (o.status === 'paid' || o.status === 'unpaid' || o.status === 'checking') && o.stage !== 'out')
    .flatMap((order) => order.stays.filter(fits).map((stay) => ({ order, stay }))).sort((a, b) => a.stay.slots[0] - b.stay.slots[0]);

/** Before the event any booking counts; during it, only the ones for now. */
const nowIn = (event: EventInfo) => { const half = halfNow(event); return (slots: Slots) => half === null || overlaps(slots, [half, half + 1]); };

type Row = { kind: StayKind; title: string; used: number; all: number };
export function placeRows(staff: StaffState): Row[] {
  const { event, units, roomTypes } = staff;
  const at = nowIn(event);
  const half = halfNow(event);
  const simple = ([['tent', 'Tents'], ['igitaka', 'Umbrellas']] as const).map(([kind, title]) => {
    const open = units.filter((u) => u.kind === kind && u.open);
    return { kind, title, used: open.filter((u) => u.busy.some(at)).length, all: open.length };
  });
  const busy = roomTypes.flatMap((r) => r.busy);
  const halves = half === null ? Array.from({ length: event.days * 2 }, (_, i) => i) : [half];
  const rooms = { kind: 'room' as const, title: 'Rooms', used: Math.max(0, ...halves.map((i) => busy.filter((b) => overlaps(b, [i, i + 1])).length)), all: roomTypes.length ? event.rooms : 0 };
  return [...simple, rooms].filter((r) => r.all > 0);
}

type Open = { title: string; kind: StayKind; booked: Booked[]; want: { unitId?: string; roomType?: string }; shut: boolean };

export function Places({ staff }: { staff: StaffState }) {
  const [open, setOpen] = useState<Open | null>(null);
  const at = nowIn(staff.event);
  const pick = (next: Open) => (next.booked.length || next.shut ? setOpen(next) : book({ what: next.kind, ...next.want }));
  const first = (name: string) => name.split(/\s+/)[0];
  const unitTile = (kind: StayKind) => (u: Unit) => {
    const booked = bookedIn(staff, (s) => s.unitId === u.id);
    const current = booked.find(({ stay }) => at(stay.slots));
    const tone = !u.open ? 'shut' : !current ? '' : current.order.stage === 'in' ? 'in' : 'busy';
    return <button type="button" key={u.id} class={`spot ${tone}`} onClick={() => pick({ title: u.name, kind, booked, want: { unitId: u.id }, shut: !u.open })}><b>{u.name}</b><small>{!u.open ? t('Closed') : current ? first(current.order.guest) : t('Free')}</small></button>;
  };
  return (
    <section class="stack">
      <div class="row between wrap"><h2>{t('Places to rest')}</h2><span class="key"><span><i />{t('Free')}</span><span><i class="busy" />{t('Booked')}</span><span><i class="in" />{t('Here')}</span></span></div>
      <p class="muted">{t('Tap a free place to book it, or a booked one to see who has it.')}</p>
      <div class="place-rows">{placeRows(staff).map(({ kind, title, used, all }) => (
        <div class="place-row" id={`row-${kind}`} key={kind}>
          <div class="row"><Glyph name={kind} tone="blue" /><span><h3>{t(title)}</h3><small>{t('{n} of {m} booked', { n: used, m: all })}</small></span></div>
          <div class="spots">
            {kind === 'room' && staff.roomTypes.map((r) => {
              const booked = bookedIn(staff, (s) => (s.unitId ? staff.units.find((u) => u.id === s.unitId)?.label === r.name : s.unit === r.name));
              return <button type="button" key={r.name} class={`spot long ${booked.length ? 'busy' : ''}`} onClick={() => pick({ title: t(r.name), kind, booked, want: { roomType: r.name }, shut: false })}><b>{t(r.name)}</b><small>{booked.length ? t('{n} booked', { n: booked.length }) : t('Free')}</small></button>;
            })}
            {staff.units.filter((u) => u.kind === kind).map(unitTile(kind))}
          </div>
        </div>
      ))}</div>
      {open && <PlaceSheet staff={staff} open={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PlaceSheet({ staff, open, onClose }: { staff: StaffState; open: Open; onClose: () => void }) {
  const more = !open.shut && !!firstFree(staff, open.kind, open.want);
  return (
    <Sheet title={open.title} onClose={onClose}>
      {open.shut && <p class="card">{t('This one is closed for booking.')} <a href={`#/team/locations/${open.kind}`}>{t('Change')}</a></p>}
      {open.booked.map(({ order, stay }) => {
        const mine = staff.guests.find((g) => g.id === order.guestId)?.stays.find((s) => s.orderId === order.id);
        const guest = staff.guests.find((g) => g.id === order.guestId);
        return <article class="card stack" key={stay.id}>
          <div><b class="big-name">{order.guest}</b><br />{!mine && <>{slotsLabel(staff.event, open.kind, stay.slots, lang())}<br /></>}<small>{teamStatus(order)}</small></div>
          <Phone number={order.phone} />
          {mine && guest && <StayRow stay={mine} name={guest.name} />}
          <Button kind="light" onClick={() => { onClose(); go(`#/team/guests/${order.guestId}`); }}>{t(order.status === 'unpaid' ? 'Take the payment' : 'Open their page')}</Button>
        </article>;
      })}
      {more && <Button onClick={() => { onClose(); book({ what: open.kind, ...open.want }); }}>{t(open.kind === 'room' ? 'Book another one' : 'Book a free time here')}</Button>}
    </Sheet>
  );
}
