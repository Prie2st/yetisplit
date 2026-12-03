/** Base units -> display string, e.g. 1500000n with 6 decimals -> "1.50". */
export function formatAmount(units: bigint, decimals: number, maxFraction = 4): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  let fraction = (abs % base).toString().padStart(decimals, '0').slice(0, maxFraction);
  fraction = fraction.replace(/0+$/, '');
  if (fraction.length < 2) fraction = fraction.padEnd(2, '0');
  const wholeStr = whole.toLocaleString('en-US');
  return `${negative ? '-' : ''}${wholeStr}.${fraction}`;
}

/** Display string -> base units. Throws on invalid input. */
export function parseAmount(input: string, decimals: number): bigint {
  const clean = input.trim().replace(/,/g, '');
  if (!/^\d*(\.\d*)?$/.test(clean) || clean === '' || clean === '.') {
    throw new Error('Enter a valid amount');
  }
  const [whole = '0', fraction = ''] = clean.split('.');
  if (fraction.length > decimals) throw new Error(`At most ${decimals} decimal places`);
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
}

/** Percentage string ("33.5") -> basis points (3350). */
export function parsePercent(input: string): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n < 0) throw new Error('Enter a valid percentage');
  return Math.round(n * 100);
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function isValidAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{1,64}$/.test(value.trim());
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
