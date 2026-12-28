import { useState } from 'preact/hooks';
import { orderRef, slotsLabel } from '../../shared/time.ts';
import type { StaffOrder, StaffState, Stay, Unit } from '../../shared/types.ts';
import { change } from './desk.ts';
import { lang, t } from './i18n.ts';
import { Button, Field, rwf, Select, Sheet } from './ui.tsx';

const digits = (v: string) => v.replace(/\D/g, '');
const whole = (v: string) => (digits(v) ? Number(digits(v)) : null);

export const needRooms = (orders: StaffOrder[]) => orders.filter((o) => o.kind === 'room' && o.status === 'paid' && o.stage !== 'out' && o.stays.some((s) => !s.unitId));

/** Free rooms for one booked room, those of the type they paid for first. */
export const roomChoices = (stay: Stay, free: Unit[]) => [
  { title: t(stay.unit), codes: true, options: free.filter((u) => u.label === stay.unit).map((u) => ({ value: u.id, label: u.name })) },
  { title: t('Other types'), codes: true, options: free.filter((u) => u.label !== stay.unit).map((u) => ({ value: u.id, label: u.name })) },
].filter((g) => g.options.length > 0);

export function RoomDesk({ staff, fixed, freeFor }: { staff: StaffState; fixed: boolean; freeFor: (stay: Stay) => Unit[] }) {
  const [edit, setEdit] = useState<{ total: string; types: { name: string; price: string; rooms: string }[] } | null>(null);
  const begin = () => setEdit({ total: String(staff.event.rooms), types: staff.roomTypes.map((r) => ({ name: r.name, price: String(r.price), rooms: r.rooms === null ? '' : String(r.price ? r.rooms : staff.units.filter((u) => u.kind === 'room' && u.label === r.name).length) })) });
  const save = async (e: Event) => {
    e.preventDefault();
    if (!edit) return;
    const types = edit.types.map((r) => ({ name: r.name, price: Number(r.price) || 0, rooms: whole(r.rooms) }));
    if (await change('PUT', '/rooms', { total: whole(edit.total) ?? 0, types }, { label: t('Room types and prices'), done: t('Saved') })) setEdit(null);
  };
  const set = (name: string, more: { price?: string; rooms?: string }) => edit && setEdit({ ...edit, types: edit.types.map((r) => (r.name === name ? { ...r, ...more } : r)) });
  const waiting = needRooms(staff.orders).flatMap((o) => o.stays.filter((s) => !s.unitId).map((s) => ({ o, s })));
  return (
    <>
      <section class="card stack">
        <div class="row between wrap"><h2>{t('Room types and prices')}</h2>{!fixed && <Button kind="light" class="small" onClick={begin}>{t('Change')}</Button>}</div>
        <dl class="facts">{staff.roomTypes.map((r) => <><dt>{t(r.name)}</dt><dd>{!r.price ? t('Set a price first. Guests can’t book it yet.') : <>{rwf(r.price)}, {r.rooms === null ? t('number not set') : r.rooms === 1 ? t('1 room') : t('{n} rooms', { n: r.rooms })}</>}</dd></>)}<dt>{t('All rooms together')}</dt><dd>{staff.event.rooms}</dd></dl>
      </section>
      {waiting.length > 0 && <section class="stack"><h2>{t('Paid, waiting for a room number')}</h2>
        <div class="grid">{waiting.map(({ o, s }) => {
          const free = freeFor(s);
          return <article class="card out stack" key={s.id}><span><b>{o.guest}</b><br /><small>{orderRef(o.number)}, {t(s.unit)}, {slotsLabel(staff.event, 'room', s.slots, lang())}</small></span>
            {free.length ? <Select label={`${t('Give a room number')}: ${o.guest}`} hint={t('Give a room number')} value={null} groups={roomChoices(s, free)}
              onPick={(unitId) => void change('POST', `/orders/${o.id}/move`, { unitId, stayId: s.id }, { label: `${orderRef(o.number)}: ${t('Give a room number')}`, done: t('Saved') })} /> : <small>{t('Add the room numbers first.')}</small>}
          </article>;
        })}</div></section>}
      {edit && <Sheet title={t('Room types and prices')} onClose={() => setEdit(null)}><form class="form" onSubmit={save}>
        <Field label={t('All rooms together')} inputMode="numeric" value={edit.total} onValue={(v) => setEdit({ ...edit, total: digits(v) })} hint={t('Booking stops when this many are taken.')} />
        {edit.types.map((r) => <fieldset class="plain stack" key={r.name}><legend><b>{t(r.name)}</b></legend>
          <div class="two"><Field label={t('Per night')} inputMode="numeric" value={r.price} onValue={(v) => set(r.name, { price: digits(v) })} />
            <Field label={t('How many')} inputMode="numeric" placeholder={t('Not known yet')} value={r.rooms} onValue={(v) => set(r.name, { rooms: digits(v) })} /></div></fieldset>)}
        <Button type="submit">{t('Save')}</Button></form></Sheet>}
    </>
  );
}
