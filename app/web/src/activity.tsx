import { useEffect, useState } from 'preact/hooks';
import type { Activity } from '../../shared/types.ts';
import { t } from './i18n.ts';
import type { IconName } from './icons.tsx';
import { Icon } from './icons.tsx';
import { DataView, Filters, SearchBox } from './list.tsx';
import { PageHead } from './shell.tsx';
import { send, store } from './store.ts';
import { Button, Empty, Skeleton, when } from './ui.tsx';

type Kind = 'orders' | 'money' | 'people' | 'team' | 'setup';
const KINDS: [Kind, string][] = [['orders', 'Orders'], ['money', 'Payments'], ['people', 'Guests'], ['team', 'Team'], ['setup', 'Set up']];
const ICONS: Record<Kind, IconName> = { orders: 'orders', money: 'payments', people: 'guests', team: 'people', setup: 'event' };
const DID: Record<string, readonly [Kind, string]> = {
  stage_new: ['orders', 'Put an order back'], stage_accepted: ['orders', 'Took an order to deliver'], stage_onway: ['orders', 'Went to deliver'], stage_delivered: ['orders', 'Delivered an order'],
  stay_new: ['orders', 'Undid a check-in'], stay_in: ['orders', 'Gave a place to a guest'], stay_out: ['orders', 'Closed a stay'],
  order_assigned: ['orders', 'Gave an order to a volunteer'], order_cancelled: ['orders', 'Cancelled an order'], order_moved: ['orders', 'Moved a booking'], order_removed: ['orders', 'Deleted an order'], helped_order: ['orders', 'Ordered or booked for a guest'],
  payment_confirmed: ['money', 'Approved a payment'], payment_matched: ['money', 'Matched a payment'], payment_rejected: ['money', 'Rejected a payment'], payment_undone: ['money', 'Undid a payment decision'], payment_recorded: ['money', 'Recorded a payment'], money_returned: ['money', 'Gave money back'], money_return_removed: ['money', 'Removed a money-back record'], receipts: ['money', 'Pasted MoMo messages'], report: ['money', 'Opened a report'],
  guest_added: ['people', 'Added a person'], guest_changed: ['people', 'Changed a person’s details'], guest_removed: ['people', 'Deleted a person'], arrived: ['people', 'Checked someone in'], left: ['people', 'Marked someone as left'], helped: ['people', 'Helped a guest'], desk_saved: ['people', 'Wrote in the desk log'], desk_removed: ['people', 'Deleted from the desk log'],
  joined: ['team', 'Joined the team'], team_saved: ['team', 'Saved a team member'], team_removed: ['team', 'Removed a team member'], team_invited: ['team', 'Made an invite link'], care_assigned: ['team', 'Gave a pastoral request to a pastor'],
  message_sent: ['team', 'Sent a message'], message_removed: ['team', 'Removed a message'], notice: ['team', 'Sent a message'], invite_text: ['team', 'Changed the invite wording'],
  unit_saved: ['setup', 'Saved a place'], units_added: ['setup', 'Added places'], unit_removed: ['setup', 'Removed a place'], dish_saved: ['setup', 'Saved a menu item'], dish_on: ['setup', 'Put an item back on the menu'], dish_off: ['setup', 'Marked an item sold out'], dish_removed: ['setup', 'Removed a menu item'],
  rooms_saved: ['setup', 'Changed the room types'], event_saved: ['setup', 'Changed the event settings'], map: ['setup', 'Changed the map'], cleared: ['setup', 'Cleared test data'],
};
const didOf = (a: Activity) => DID[a.action] ?? (['setup', 'Changed something'] as const);

export function ActivityPage() {
  const [list, setList] = useState<Activity[] | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(true);
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | Kind>('all');
  const load = async (before?: number) => {
    setBusy(true);
    setFailed('');
    const reply = await send('GET', `/staff/activity${before ? `?before=${before}` : ''}`, store.staffToken);
    setBusy(false);
    if (!reply.ok) return setFailed(reply.message);
    const next = (reply.data as { list: Activity[] }).list;
    setMore(next.length === 100);
    setList((old) => (before ? [...old ?? [], ...next] : next));
  };
  useEffect(() => { void load(); }, []);
  const needle = find.trim().toLowerCase();
  const rows = (list ?? []).filter((a) => (show === 'all' || didOf(a)[0] === show) && (!needle || `${a.who} ${t(didOf(a)[1])} ${a.about}`.toLowerCase().includes(needle)));
  const oldest = list?.[list.length - 1]?.id;
  return (
    <>
      <PageHead title={t('Activity log')} about={t('What the team did, newest first')}><Button kind="light" disabled={busy} onClick={() => load()}><Icon name="refresh" />{t('Refresh')}</Button></PageHead>
      {failed && !list ? <Empty icon="offline" title={t('The log didn’t open')} text={t(failed)}><Button onClick={() => load()}>{t('Try now')}</Button></Empty> : !list ? <Skeleton rows={6} /> : <>
        <div class="tools"><SearchBox label={t('Find a person, order or place')} value={find} onValue={setFind} />
          <Filters label={t('Activity log')} value={show} onPick={setShow} options={[{ value: 'all' as const, label: t('All') }, ...KINDS.map(([value, label]) => ({ value, label: t(label) }))]} /></div>
        <DataView name="activity" rows={rows} id={(a) => String(a.id)} narrowed={!!needle || show !== 'all'} empty={{ icon: 'story', title: t('Nothing here yet.'), text: t('Every change the team makes is written here.') }} columns={[
          { label: t('What happened'), spot: 'main', cell: (a) => <span class="row"><Icon name={ICONS[didOf(a)[0]]} /><b>{t(didOf(a)[1])}</b></span>, sort: (a) => t(didOf(a)[1]) },
          { label: t('About'), spot: 'sub', cell: (a) => a.about, sort: (a) => a.about },
          { label: t('Who'), spot: 'sub', cell: (a) => a.who || t('The system'), sort: (a) => a.who },
          { label: t('When'), spot: 'side', cell: (a) => <small>{when(a.at)}</small>, sort: (a) => a.at },
        ]} />
        {failed && <p class="error" role="alert">{t(failed)}</p>}
        {more && oldest !== undefined && <Button kind="light" disabled={busy} onClick={() => load(oldest)}>{t('Show older')}</Button>}
      </>}
    </>
  );
}
