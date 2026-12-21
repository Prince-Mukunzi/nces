import { useState } from 'preact/hooks';
import { shiftStart } from '../../shared/time.ts';
import type { StaffState } from '../../shared/types.ts';
import { act, say } from './desk.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { PageHead } from './shell.tsx';
import { now } from './store.ts';
import { Button, Empty, Field } from './ui.tsx';

type What = 'orders' | 'care' | 'log' | 'messages' | 'guests' | 'activity';

export function ClearPage({ staff }: { staff: StaffState }) {
  const [what, setWhat] = useState<What[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const guests = what.includes('guests');
  const on = (key: What) => what.includes(key) || (guests && (key === 'orders' || key === 'care'));
  const word = t('DELETE');
  const choices: [What, string, number | null][] = [
    ['orders', t('Orders, bookings and payments'), staff.orders.length], ['care', t('Pastoral requests'), staff.careStats?.asked ?? 0], ['guests', t('Guests, with their orders and requests'), staff.guests.length],
    ['log', t('Desk log'), staff.log.length], ['messages', t('Messages'), staff.messages.length], ['activity', t('Activity log'), null],
  ];
  const all = choices.every(([key]) => what.includes(key));
  const clear = async () => {
    setBusy(true);
    const done = await act('POST', '/clear', { what });
    setBusy(false);
    if (!done) return;
    setWhat([]);
    setTyped('');
    say(t('Test data cleared.'));
  };
  const head = <PageHead title={t('Clear test data')} about={t('The team, places, menu and event settings stay.')} />;
  if (shiftStart(staff.event, 1) <= now()) return (
    <>{head}
      <Empty icon="event" title={t('The event has started')} text={t('This is off so real orders can’t be deleted by accident. If you were only practising, set the first day back to the real date.')}><a class="btn main" href="#/team/event">{t('Open the event settings')}</a></Empty>
    </>
  );
  return (
    <>{head}
      <div class="form narrow">
        <label class="check whole"><input type="checkbox" checked={all} onChange={() => setWhat(all ? [] : choices.map(([key]) => key))} /><b class="grow">{t('Everything')}</b></label>
        <div class="stack">{choices.map(([key, label, count]) => <label class="check" key={key}><input type="checkbox" checked={on(key)} disabled={guests && key !== 'guests' && on(key) && !what.includes(key)}
          onChange={() => setWhat(what.includes(key) ? what.filter((x) => x !== key) : [...what, key])} /><span class="grow">{label}</span>{count !== null && <b>{count}</b>}</label>)}</div>
        {what.length > 0 && <><p class="error">{t('This deletes them for everyone and can’t be undone.')}</p>
          <Field label={t('Type {word} to confirm', { word })} autoComplete="off" value={typed} onValue={setTyped} /></>}
        <Button disabled={busy || !what.length || typed.trim().toUpperCase() !== word} onClick={clear}><Icon name="remove" />{t('Clear them')}</Button>
      </div>
    </>
  );
}
