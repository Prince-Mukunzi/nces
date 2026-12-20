import { createHmac, createSign, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { dayName, type Lang } from '../shared/time.ts';
import type { EventInfo, WalletKind } from '../shared/types.ts';

export type Holder = { name: string; code: string; days: number[] };
export type AppleKeys = { team: string; passType: string; cert: Buffer; key: Buffer; wwdr: Buffer; password: string | undefined };
export type GoogleKeys = { issuer: string; email: string; key: string };
export type WalletKeys = { apple?: AppleKeys | undefined; google?: GoogleKeys | undefined };

const account = z.object({ client_email: z.email(), private_key: z.string().includes('PRIVATE KEY') });
/** Hosts without a disk, such as Vercel, get the contents pasted into the setting instead of a path. */
export const fileOrText = (value: string) => (/^\s*(-----BEGIN|\{)/.test(value) ? Buffer.from(value.replaceAll('\\n', '\n')) : readFileSync(value));

export function readGoogleKeys(issuer: string, file: string): GoogleKeys {
  const text = /^\s*\{/.test(file) ? file : readFileSync(file, 'utf8');
  const found = account.parse(JSON.parse(text));
  return { issuer, email: found.client_email, key: found.private_key };
}

export const offered = (keys: WalletKeys): WalletKind[] => [...(keys.apple ? ['apple' as const] : []), ...(keys.google ? ['google' as const] : [])];

const LABELS = { en: { name: 'Name', days: 'Days', code: 'Code' }, rw: { name: 'Izina', days: 'Iminsi', code: 'Kode' } };
const daysOf = (event: EventInfo, days: number[], lang: Lang) =>
  (days.length ? days : Array.from({ length: event.days }, (_, i) => i)).map((d) => dayName(event, d, lang)).join(', ');

const picture = (name: string) => readFileSync(fileURLToPath(new URL(`./wallet/${name}`, import.meta.url)));
const PICTURES = ['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png'];

export async function applePass(keys: AppleKeys, event: EventInfo, holder: Holder, lang: Lang): Promise<Buffer> {
  const { PKPass } = await import('passkit-generator');
  const labels = LABELS[lang];
  const design = {
    formatVersion: 1,
    passTypeIdentifier: keys.passType,
    teamIdentifier: keys.team,
    organizationName: event.church,
    description: event.name,
    serialNumber: holder.code,
    logoText: event.church.split(',')[0] ?? '',
    backgroundColor: 'rgb(247, 228, 77)',
    foregroundColor: 'rgb(17, 17, 17)',
    labelColor: 'rgb(17, 17, 17)',
    eventTicket: {
      primaryFields: [{ key: 'name', label: labels.name, value: holder.name }],
      secondaryFields: [{ key: 'event', label: event.motto, value: event.name }],
      auxiliaryFields: [{ key: 'days', label: labels.days, value: daysOf(event, holder.days, lang) }, { key: 'code', label: labels.code, value: holder.code }],
    },
  };
  const pass = new PKPass({ ...Object.fromEntries(PICTURES.map((name) => [name, picture(name)])), 'pass.json': Buffer.from(JSON.stringify(design)) }, {
    wwdr: keys.wwdr, signerCert: keys.cert, signerKey: keys.key, ...(keys.password ? { signerKeyPassphrase: keys.password } : {}),
  });
  pass.setBarcodes({ format: 'PKBarcodeFormatQR', message: `NTORA:${holder.code}`, messageEncoding: 'iso-8859-1', altText: holder.code });
  return pass.getAsBuffer();
}

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function googleLink(keys: GoogleKeys, event: EventInfo, holder: Holder, lang: Lang, site: string): string {
  const text = (value: string) => ({ defaultValue: { language: lang, value } });
  const classId = `${keys.issuer}.prayer-${event.firstDay}`;
  const claims = {
    iss: keys.email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [site],
    payload: {
      eventTicketClasses: [{ id: classId, issuerName: event.church, eventName: text(event.name), reviewStatus: 'UNDER_REVIEW', dateTime: { start: `${event.firstDay}T${event.dayStarts}:00+02:00` } }],
      eventTicketObjects: [{
        id: `${keys.issuer}.prayer-${event.firstDay}-${holder.code}`, classId, state: 'ACTIVE', ticketHolderName: holder.name, ticketNumber: holder.code, hexBackgroundColor: '#f7e44d',
        barcode: { type: 'QR_CODE', value: `NTORA:${holder.code}`, alternateText: holder.code },
        textModulesData: [{ id: 'days', header: LABELS[lang].days, body: daysOf(event, holder.days, lang) }],
      }],
    },
  };
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part(claims)}`;
  return `https://pay.google.com/gp/v/save/${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(keys.key, 'base64url')}`;
}

const sign = (key: Buffer, text: string) => createHmac('sha256', key).update(`ticket:${text}`).digest('base64url');
export function makeTicket(key: Buffer, guestId: string, lang: Lang, ms = 5 * 60_000): string {
  const text = `${guestId}.${lang}.${Date.now() + ms}`;
  return `${text}.${sign(key, text)}`;
}
export function readTicket(key: Buffer, ticket: string): { guestId: string; lang: Lang } | null {
  const [guestId = '', lang, until = '', mark = ''] = ticket.split('.');
  const expected = Buffer.from(sign(key, `${guestId}.${lang}.${until}`));
  const given = Buffer.from(mark);
  if (given.length !== expected.length || !timingSafeEqual(given, expected) || Number(until) < Date.now()) return null;
  return { guestId, lang: lang === 'rw' ? 'rw' : 'en' };
}
