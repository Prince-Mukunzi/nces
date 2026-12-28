export function cleanPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '').replace(/^00/, '');
  if (/^07[2389]\d{7}$/.test(digits)) return `+25${digits}`;
  if (/^7[2389]\d{7}$/.test(digits)) return `+250${digits}`;
  if (/^2507[2389]\d{7}$/.test(digits)) return `+${digits}`;
  return input.trim().startsWith('+') && /^[1-9]\d{8,14}$/.test(digits) ? `+${digits}` : null;
}
