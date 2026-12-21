import { useState } from 'preact/hooks';
import { shiftStart } from '../../shared/time.ts';
import type { StaffState } from '../../shared/types.ts';
import { act, say } from './desk.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { now } from './store.ts';
import { Button, Field, Sheet } from './ui.tsx';

type What = 'orders' | 'care' | 'log' | 'messages' | 'guests' | 'activity';

export function ClearData({ staff }: { staff: StaffState }) {
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState<What[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (shiftStart(staff.event, 1) <= now()) return null;
  const guests = what.includes('guests');
  const on = (key: What) => what.includes(key) || (guests && (key === 'orders' || key === 'care'));
  const word = t('DELETE');
  const choices: [What, string, number | null][] = [
    ['orders', t('Orders, bookings and payments'), staff.orders.length], ['care', t('Pastoral requests'), staff.careStats?.asked ?? 0], ['guests', t('Guests, with their orders and requests'), staff.guests.length],
    ['log', t('Desk log'), staff.log.length], ['messages', t('Messages'), staff.messages.length], ['activity', t('Activity log'), null],
  ];
  const close = () => { setOpen(false); setWhat([]); setTyped(''); };
  const clear = async () => {
    setBusy(true);
    const done = await act('POST', '/clear', { what });
    setBusy(false);
    if (!done) return;
    close();
    say(t('Test data cleared.'));
  };
  return (
    <section class="danger">
      <div class="grow"><h2>{t('Clear test data')}</h2><p>{t('Empty the lists before real guests arrive. This closes when the event starts.')}</p></div>
      <Button kind="light" onClick={() => setOpen(true)}><Icon name="remove" />{t('Choose what to clear')}</Button>
      {open && <Sheet title={t('Clear test data')} onClose={close}><div class="form">
        <p>{t('The team, places, menu and event settings stay.')}</p>
        <div class="stack">{choices.map(([key, label, count]) => <label class="check" key={key}><input type="checkbox" checked={on(key)} disabled={guests && key !== 'guests' && on(key) && !what.includes(key)}
          onChange={() => setWhat(what.includes(key) ? what.filter((x) => x !== key) : [...what, key])} /><span class="grow">{label}</span>{count !== null && <b>{count}</b>}</label>)}</div>
        {what.length > 0 && <><p class="error">{t('This deletes them for everyone and can’t be undone.')}</p>
          <Field label={t('Type {word} to confirm', { word })} autoComplete="off" value={typed} onValue={setTyped} /></>}
        <Button disabled={busy || !what.length || typed.trim().toUpperCase() !== word} onClick={clear}>{t('Clear them')}</Button>
      </div></Sheet>}
    </section>
  );
}
