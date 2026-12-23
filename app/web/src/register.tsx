import { useState } from 'preact/hooks';
import { cleanPhone } from '../../shared/momo.ts';
import { dayName, shiftLabel } from '../../shared/time.ts';
import type { Registration } from '../../shared/types.ts';
import { phase, PlacePick } from './guest.tsx';
import { lang, t } from './i18n.ts';
import { enqueue, profileJob, saveProfile, store, useStore, uuid } from './store.ts';
import { Button, buzz, Chips, Count, Field, go, Head, People } from './ui.tsx';

export function Register() {
  const { guest, profile, own } = useStore();
  const me = guest?.me;
  const [name, setName] = useState(profile.name || me?.name || '');
  const [phone, setPhone] = useState(profile.phone || me?.phone || '');
  const [more, setMore] = useState<Registration>(() => ({
    church: me?.church ?? '', gender: me?.gender ?? '', ageGroup: me?.ageGroup ?? '', party: me?.party ?? 'individual', people: me?.people ?? 1, children: me?.children ?? 0, emergency: me?.emergency ?? '', shifts: me?.shifts ?? [], days: me?.days ?? [],
  }));
  const [pastor, setPastor] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const [error, setError] = useState('');
  const set = (change: Partial<Registration>) => setMore({ ...more, ...change });
  const event = guest?.event;
  const during = !!guest && phase(guest) === 'open';
  const canAsk = !!guest && guest.event.showCare && !guest.care.length && (during ? !me?.registered : phase(guest) === 'before');

  const submit = (e: Event) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t('Write your name.'));
    if (!cleanPhone(phone) && !(own && !phone.trim())) return setError(t('Check the phone number. It should look like 078 123 4567.'));
    if (!more.church.trim() || !more.gender || !more.ageGroup) return setError(t('Add your church, gender and age group.'));
    if (pastor && during && !where) return setError(t('Choose where you are.'));
    saveProfile(name.trim(), phone.trim());
    const token = store.profile.token;
    enqueue(profileJob(), { key: 'registration', method: 'PUT', path: '/registration', token, body: { ...more } });
    if (pastor) {
      const id = uuid();
      enqueue({ key: `care:${id}`, method: 'POST', path: '/care', token, body: { id, topic: 'private', wanted: null, note: '', placeId: during ? where : null, pastorId: null } });
    }
    buzz();
    go('#/pass');
  };

  return (
    <>
      <Head title={t('Register')} color="blue"><p>{event?.name}</p></Head>
      <form class="body" onSubmit={submit} noValidate>
        <Field label={t('Full name')} name="name" autoComplete="name" value={name} onValue={setName} />
        <Field label={t('Phone')} name="tel" type="tel" inputMode="tel" autoComplete="tel" placeholder="078 123 4567" value={phone} onValue={setPhone} />
        <Field label={t('Church or parish')} value={more.church} onValue={(church) => set({ church })} />
        <div class="stack"><h3>{t('Gender')}</h3><Chips label={t('Gender')} value={more.gender} options={[{ value: 'female', label: t('Female') }, { value: 'male', label: t('Male') }]} onPick={(gender) => set({ gender: gender as Registration['gender'] })} /></div>
        <div class="stack"><h3>{t('Age group')}</h3><Chips label={t('Age group')} value={more.ageGroup} options={[{ value: 'child', label: t('Child') }, { value: 'youth', label: t('Youth') }, { value: 'adult', label: t('Adult') }]} onPick={(ageGroup) => set({ ageGroup: ageGroup as Registration['ageGroup'] })} /></div>
        <div class="stack"><h3>{t('Who is coming?')}</h3>
          <Chips label={t('Who is coming?')} value={more.party} options={[{ value: 'individual', label: t('Just me') }, { value: 'family', label: t('Family') }, { value: 'group', label: t('Small group') }]} onPick={(party) => set({ party: party as Registration['party'], people: party === 'individual' ? 1 : Math.max(2, more.people) })} />
          {more.party !== 'individual' && <><People value={more.people} onValue={(people) => set({ people })} /><Count label={t('How many are children?')} value={Math.min(more.children, more.people)} max={more.people} onValue={(children) => set({ children })} /></>}
        </div>
        {event && event.days > 1 && <div class="stack"><h3>{t('Which days?')}</h3><Chips label={t('Which days?')} value={more.days} options={Array.from({ length: event.days }, (_, i) => ({ value: i, label: dayName(event, i, lang()) }))} onPick={(d) => set({ days: more.days.includes(d) ? more.days.filter((x) => x !== d) : [...more.days, d] })} /></div>}
        {event && <div class="stack"><h3>{t('Which prayer shifts will you attend?')}</h3>
          <Chips label={t('Which prayer shifts will you attend?')} value={more.shifts} options={Array.from({ length: event.shifts }, (_, i) => ({ value: i + 1, label: `${i + 1}. ${shiftLabel(event, i + 1, lang())}` }))}
            onPick={(n) => set({ shifts: more.shifts.includes(n) ? more.shifts.filter((x) => x !== n) : [...more.shifts, n] })} /></div>}
        <Field label={t('Emergency contact (optional)')} placeholder="078 123 4567" value={more.emergency} onValue={(emergency) => set({ emergency })} />
        {canAsk && <label class="check"><input type="checkbox" checked={pastor} onChange={(e) => setPastor(e.currentTarget.checked)} /><span>{t('I would like to talk to a pastor')}<br /><small>{t('It’s free, and only the pastors see this.')}</small></span></label>}
        {pastor && during && <PlacePick value={where} onPick={setWhere} />}
        {error && <p class="error" role="alert">{error}</p>}
        <Button type="submit" class="wide">{t(me?.registered ? 'Save' : 'Register')}</Button>
      </form>
    </>
  );
}
