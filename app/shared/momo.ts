export type Receipt = { txid: string; amount: number; sender: string; message: string };

const ID = /(?:financial\s*transaction\s*id|transaction\s*id|tx\s*id|ft\s*id|nimero\s*y['’]?igikorwa)\s*[:#.]?\s*(\d{6,20})/i;
const AMOUNT = /(?:RWF|FRW)\s*(\d[\d, ]*)|(\d[\d, ]*)(?:\.\d+)?\s*(?:RWF|FRW)/i;
const INCOMING = /received|wakiriye|re[cç]u/i;
const SENDER = /(?:\bfrom|\bavuye kuri|\bde)\s+([^\n.(]+?)\s*(?:\(|\.|,|\s+on\b|\s+at\b|\s+ku\b|$)/i;

export function readTxid(text: string): string | null {
  const labelled = ID.exec(text)?.[1];
  if (labelled) return labelled;
  const bare = text.trim().replace(/\s+/g, '');
  return /^\d{6,20}$/.test(bare) ? bare : null;
}

export function readAmount(text: string): number | null {
  const found = AMOUNT.exec(text);
  const digits = (found?.[1] ?? found?.[2] ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

export const isWholeMessage = (text: string) => ID.test(text) && readAmount(text) !== null;

export function readReceipts(paste: string): Receipt[] {
  const blocks = paste
    .replace(/\r\n/g, '\n')
    .replace(/(?=you have received|wakiriye|vous avez re[cç]u)/gi, '\u0000')
    .replace(/\n{2,}/g, '\u0000')
    .split('\u0000');

  const found = new Map<string, Receipt>();
  for (const block of blocks) {
    if (!INCOMING.test(block)) continue;
    const txid = readTxid(block);
    const amount = readAmount(block);
    if (!txid || !amount) continue;
    found.set(txid, { txid, amount, sender: SENDER.exec(block)?.[1]?.trim() ?? '', message: block.trim().slice(0, 600) });
  }
  return [...found.values()];
}

export function cleanPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '').replace(/^00/, '');
  if (/^07[2389]\d{7}$/.test(digits)) return `+25${digits}`;
  if (/^7[2389]\d{7}$/.test(digits)) return `+250${digits}`;
  if (/^2507[2389]\d{7}$/.test(digits)) return `+${digits}`;
  return input.trim().startsWith('+') && /^[1-9]\d{8,14}$/.test(digits) ? `+${digits}` : null;
}
