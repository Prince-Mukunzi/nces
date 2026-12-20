import { useEffect, useState } from 'preact/hooks';
import { dayName } from '../../shared/time.ts';
import type { EventInfo, Me, WalletKind } from '../../shared/types.ts';
import { lang, t } from './i18n.ts';
import { qrSquares } from './qr.ts';
import { send, store, useStore } from './store.ts';
import { Button, isApple } from './ui.tsx';

export const qrText = (me: Pick<Me, 'code'>) => `NTORA:${me.code}`;

function facts(event: EventInfo, me: Me): [string, string][] {
  if (!me.registered) return [];
  const days = me.days.length === event.days && event.days > 1 ? t('{from} to {to}', { from: dayName(event, 0, lang()), to: dayName(event, event.days - 1, lang()) }) : me.days.map((d) => dayName(event, d, lang())).join(', ');
  return [...(days ? [[t('Days'), days] satisfies [string, string]] : []), [t('People'), String(me.people)]];
}

export function Qr({ text, label, onReady }: { text: string; label: string; onReady?: () => void }) {
  const [squares, setSquares] = useState<boolean[][]>([]);
  useEffect(() => { void qrSquares(text).then(setSquares).catch(() => undefined); }, [text]);
  useEffect(() => { if (squares.length) onReady?.(); }, [squares]);
  const path = squares.flatMap((line, y) => line.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return <svg class="qr-code" data-ready={!!path} role="img" aria-label={label} viewBox={`0 0 ${squares.length || 1} ${squares.length || 1}`} shape-rendering="crispEdges"><path d={path} /></svg>;
}

export function Ticket() {
  const guest = useStore().guest;
  const me = guest?.me;
  if (!guest || !me) return <span class="pass-top"><b>{t('Your pass is on its way')}</b><span>{t('It appears when you have internet.')}</span></span>;
  return (
    <>
      <span class="pass-top"><b>{me.name}</b><span>{t('Show this when you arrive')}</span></span>
      <span class="pass-qr"><Qr text={qrText(me)} label={t('Your code')} /></span>
      <span class="pass-code"><span>{t('Or say this code')}</span><span class="cells" role="img" aria-label={[...me.code].join(' ')}>{[...me.code].map((letter, i) => <i key={i}>{letter}</i>)}</span></span>
      {me.registered && <span class="pass-facts">{facts(guest.event, me).map(([label, value]) => <span key={label}><span>{label}</span><b>{value}</b></span>)}</span>}
    </>
  );
}

async function keep(file: File) {
  const installed = matchMedia('(display-mode: standalone)').matches;
  if (isApple && installed && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

const WALLET: Record<WalletKind, string> = { apple: 'Add to Apple Wallet', google: 'Add to Google Wallet' };

export function SavePass({ kind = 'light' }: { kind?: 'main' | 'light' }) {
  const { guest } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const me = guest?.me;
  if (!guest || !me) return null;
  const wallets = (guest.wallets ?? []).filter((w) => (w === 'apple' ? !/Android/.test(navigator.userAgent) : !isApple));

  const attempt = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    try {
      setError((await work()) ?? '');
    } catch (failure) {
      if (!(failure instanceof Error && failure.name === 'AbortError')) setError(t('That did not go through. Try again.'));
    }
    setBusy(false);
  };
  const pdf = () => attempt(async () => {
    const [{ passPdf }, squares] = await Promise.all([import('./pdf.ts'), qrSquares(qrText(me))]);
    const sheet = passPdf({ event: guest.event.name, church: guest.event.church, name: me.name, hint: t('Show this when you arrive'), codeLabel: t('Or say this code'), code: me.code, facts: facts(guest.event, me), squares });
    await keep(new File([sheet], `pass-${me.code}.pdf`, { type: 'application/pdf' }));
  });
  const wallet = (which: WalletKind) => attempt(async () => {
    const reply = await send('POST', `/wallet/${which}`, store.profile.token, { lang: lang() });
    if (!reply.ok) return t(reply.message);
    if (reply.data && typeof reply.data === 'object' && 'url' in reply.data && typeof reply.data.url === 'string') location.href = reply.data.url;
  });

  return (
    <div class="stack wide">
      <Button kind={kind} class="wide" disabled={busy} onClick={pdf}>{t('Save as PDF')}</Button>
      {wallets.map((w) => <Button kind="light" key={w} class="wide" disabled={busy} onClick={() => wallet(w)}>{t(WALLET[w])}</Button>)}
      {error && <p class="error" role="alert">{error}</p>}
    </div>
  );
}
