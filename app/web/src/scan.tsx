import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.ts';
import { Button, Field, Sheet } from './ui.tsx';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global { interface Window { BarcodeDetector?: { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } } }

export const canScan = () => !!navigator.mediaDevices?.getUserMedia;
const LONGEST = 720;

// iPhones and some Android phones have no built-in reader, so they get one that reads the picture itself.
async function reader(): Promise<(video: HTMLVideoElement) => Promise<string | undefined>> {
  const Native = window.BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.().catch(() => []) ?? ['qr_code']).includes('qr_code')) {
    const detector = new Native({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue;
  }
  const { decodeQR } = await import('qr/decode.js');
  const canvas = document.createElement('canvas');
  const picture = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!picture || !video.videoWidth) return undefined;
    const scale = Math.min(1, LONGEST / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    picture.drawImage(video, 0, 0, canvas.width, canvas.height);
    try { return decodeQR(picture.getImageData(0, 0, canvas.width, canvas.height)); } catch { return undefined; }
  };
}

export type Scanned = { kind: 'pass' | 'place'; code: string };
export function readCode(text: string): Scanned | null {
  const pass = /^NTORA:(\w{5})$/.exec(text)?.[1];
  if (pass) return { kind: 'pass', code: pass };
  const place = /#\/at\/([^/?#]+)$/.exec(text)?.[1];
  return place ? { kind: 'place', code: decodeURIComponent(place) } : null;
}

export function Scanner({ onCode, onClose }: { onCode: (found: Scanned) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    const run = async () => {
      const opening = navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const [opened, read] = await Promise.all([opening, reader()]);
      stream = opened;
      if (!live || !video.current) return stream.getTracks().forEach((track) => track.stop());
      video.current.srcObject = stream;
      await video.current.play();
      while (live && video.current) {
        const text = await read(video.current).catch(() => undefined);
        const found = text && readCode(text);
        if (found && live) return onCode(found);
        if (text) setError(t('That code isn’t one of ours.'));
        await new Promise((ok) => setTimeout(ok, 200));
      }
    };
    run().catch(() => { if (live) setError(t('The camera didn’t open. Type the code instead.')); });
    return () => { live = false; stream?.getTracks().forEach((track) => track.stop()); };
  }, []);
  const code = typed.trim().toUpperCase();
  return (
    <Sheet title={t('Scan a pass')} onClose={onClose}>
      <div class="scan"><video ref={video} muted playsInline /></div>
      {error && <p class="error" role="alert">{error}</p>}
      <form class="form" onSubmit={(e) => { e.preventDefault(); if (code.length === 5) onCode({ kind: 'pass', code }); }}>
        <Field label={t('Or type the 5 letters under it')} maxLength={5} autoComplete="off" value={typed} onValue={(v) => setTyped(v.toUpperCase())} />
        <Button kind="light" type="submit" disabled={code.length !== 5}>{t('Find them')}</Button></form>
    </Sheet>
  );
}
