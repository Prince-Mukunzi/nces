import { z } from 'zod';
import { fileOrText, readGoogleKeys, type WalletKeys } from './wallet.ts';

const optional = z.string().optional().transform((text) => text || undefined);
const env = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
  PORT: z.coerce.number().int().default(8080),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/$/, '')),
  APPLE_TEAM_ID: optional,
  APPLE_PASS_TYPE: optional,
  APPLE_CERT_FILE: optional,
  APPLE_KEY_FILE: optional,
  APPLE_WWDR_FILE: optional,
  APPLE_KEY_PASSWORD: optional,
  GOOGLE_WALLET_ISSUER: optional,
  GOOGLE_WALLET_KEY_FILE: optional,
});

const { VERCEL_PROJECT_PRODUCTION_URL: host } = process.env;
export const config = env.parse({ ...process.env, PUBLIC_URL: process.env.PUBLIC_URL || (host && `https://${host}`) });

function readWalletKeys(): WalletKeys {
  const { APPLE_TEAM_ID: team, APPLE_PASS_TYPE: passType, APPLE_CERT_FILE: cert, APPLE_KEY_FILE: key, APPLE_WWDR_FILE: wwdr, GOOGLE_WALLET_ISSUER: issuer, GOOGLE_WALLET_KEY_FILE: file } = config;
  const keys: WalletKeys = {};
  if (team && passType && cert && key && wwdr) keys.apple = { team, passType, cert: fileOrText(cert), key: fileOrText(key), wwdr: fileOrText(wwdr), password: config.APPLE_KEY_PASSWORD };
  else if (team || passType || cert || key || wwdr) throw new Error('Apple Wallet needs all of APPLE_TEAM_ID, APPLE_PASS_TYPE, APPLE_CERT_FILE, APPLE_KEY_FILE and APPLE_WWDR_FILE.');
  if (issuer && file) keys.google = readGoogleKeys(issuer, file);
  else if (issuer || file) throw new Error('Google Wallet needs both GOOGLE_WALLET_ISSUER and GOOGLE_WALLET_KEY_FILE.');
  return keys;
}
export const walletKeys = readWalletKeys();
