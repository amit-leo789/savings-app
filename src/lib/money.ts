/** All amounts are stored as whole agorot (1 ₪ = 100) to avoid floating point errors. */

const whole = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 });
const withAgorot = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1,250 ₪" for whole shekels, "1,250.50 ₪" when there are agorot. */
export function formatMoney(agorot: number): string {
  return (agorot % 100 === 0 ? whole : withAgorot).format(agorot / 100);
}

/** Parses user input or spreadsheet cells such as "1,234.50", "-80", "₪ 12" into agorot. */
export function parseMoney(input: unknown): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) : null;
  }
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[₪\s\u200e\u200f]/g, '').replace(/,/g, '');
  if (!s) return null;
  let negative = false;
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const agorot = Math.round(n * 100);
  return negative ? -agorot : agorot;
}

/** Splits a total into `count` payments; any remainder goes to the first payment. */
export function splitInstallments(total: number, count: number): number[] {
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  return Array.from({ length: count }, (_, i) => (i === 0 ? base + remainder : base));
}
