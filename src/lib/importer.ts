import { parseDateCell } from './dates';
import { parseMoney } from './money';
import type { CategoryRule } from './types';

export type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

export type FileKind = 'bank' | 'card';

export interface ColumnMapping {
  headerRow: number;
  date: number;
  description: number;
  /** Single signed amount column. */
  amount?: number;
  /** Separate debit / credit columns (bank statements). */
  debit?: number;
  credit?: number;
  /** Files that already say "הוצאה/הכנסה" and the category (exports from other money apps). */
  type?: number;
  category?: number;
  note?: number;
}

export interface ImportRow {
  date: string;
  description: string;
  /** Positive agorot. */
  amount: number;
  direction: 'out' | 'in';
  /** Suggested handling; the user can change it before saving. */
  type: 'expense' | 'income' | 'transfer';
  categoryId?: string;
  /** Category name as written in the file, when the file has a category column. */
  categoryName?: string;
  note?: string;
  importKey: string;
  duplicate: boolean;
  include: boolean;
}

const norm = (v: Cell) =>
  String(v ?? '')
    .replace(/["'״׳\s\u200e\u200f]/g, '')
    .toLowerCase();

const DATE_PREFERRED = ['תאריךעסקה', 'תאריךרכישה', 'תאריךהעסקה', 'תאריך'];
const DESC_KEYS = ['שםביתהעסק', 'ביתעסק', 'תיאורהפעולה', 'תיאור', 'פרטים', 'הפעולה', 'שםהעסק', 'description'];
const AMOUNT_KEYS = ['סכוםחיוב', 'סכוםהחיוב', 'סכוםבשח', 'סכוםחיובבשח', 'סכום', 'amount'];
const DEBIT_KEYS = ['בחובה', 'חובה', 'חיוב'];
const CREDIT_KEYS = ['בזכות', 'זכות', 'זיכוי'];

function findCol(header: string[], keys: string[], exclude: (h: string) => boolean = () => false): number {
  for (const key of keys) {
    const exact = header.findIndex((h) => h === key && !exclude(h));
    if (exact >= 0) return exact;
  }
  for (const key of keys) {
    const partial = header.findIndex((h) => h.includes(key) && !exclude(h));
    if (partial >= 0) return partial;
  }
  return -1;
}

/** Looks for the header row and guesses which column holds what. */
export function detectColumns(rows: Row[]): ColumnMapping | null {
  const limit = Math.min(rows.length, 40);
  for (let r = 0; r < limit; r++) {
    const header = (rows[r] ?? []).map(norm);
    const date = findCol(header, DATE_PREFERRED, (h) => h.includes('ערך') || h.includes('חיוב'));
    const dateAny = date >= 0 ? date : findCol(header, ['תאריך']);
    if (dateAny < 0) continue;
    const description = findCol(header, DESC_KEYS);
    const type = header.findIndex((h) => h === 'סוג' || h === 'סוגתנועה');
    const category = header.findIndex((h) => h === 'קטגוריה');
    if (type >= 0 && category >= 0) {
      const amount = findCol(header, ['סכוםחודשי', ...AMOUNT_KEYS], (h) => h.includes('מקורי'));
      const note = header.findIndex((h) => h === 'הערה' || h === 'הערות');
      if (amount >= 0) {
        return { headerRow: r, date: dateAny, description, amount, type, category, note: note >= 0 ? note : undefined };
      }
    }
    if (description < 0) continue;
    const debit = findCol(header, DEBIT_KEYS, (h) => h.includes('תאריך') || h.includes('סכום'));
    const credit = findCol(header, CREDIT_KEYS, (h) => h.includes('תאריך') || h.includes('סכום'));
    if (debit >= 0 && credit >= 0) {
      return { headerRow: r, date: dateAny, description, debit, credit };
    }
    const amount = findCol(header, AMOUNT_KEYS, (h) => h.includes('עסקהמקורי') || h.includes('מקורי'));
    const amountAny = amount >= 0 ? amount : findCol(header, AMOUNT_KEYS);
    if (amountAny >= 0) return { headerRow: r, date: dateAny, description, amount: amountAny };
  }
  return null;
}

const CARD_CHARGE = /ישראכרט|ישרכרט|isracard|כרטיסי? ?אשראי|כאל|ויזה|מקס איט|max|לאומי ?קארד|אמריקן ?אקספרס|דיינרס|מסטרקארד/i;

export function isCardCharge(description: string): boolean {
  return CARD_CHARGE.test(description);
}

export function normalizeDescription(s: string): string {
  return s
    .replace(/[\u200e\u200f"'״׳]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The part of a description used as a learned rule: drops branch numbers and dates. */
export function rulePattern(description: string): string {
  return normalizeDescription(description)
    .replace(/[\d/.\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function suggestCategory(description: string, rules: CategoryRule[]): string | undefined {
  const d = normalizeDescription(description).toLowerCase();
  let best: CategoryRule | undefined;
  for (const r of rules) {
    if (r.pattern && d.includes(r.pattern) && (!best || r.pattern.length > best.pattern.length)) best = r;
  }
  return best?.categoryId;
}

export function parseRows(
  rows: Row[],
  mapping: ColumnMapping,
  kind: FileKind,
  rules: CategoryRule[],
  existingKeys: Set<string>,
): ImportRow[] {
  const out: ImportRow[] = [];
  const seen = new Map<string, number>();
  for (let r = mapping.headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const date = parseDateCell(row[mapping.date]);
    if (!date) continue;
    if (mapping.type != null && mapping.category != null) {
      const parsed = parseCategorizedRow(row, mapping, date);
      if (parsed) pushRow(parsed);
      continue;
    }
    const description = normalizeDescription(String(row[mapping.description] ?? ''));
    if (!description) continue;

    let signed: number | null = null;
    if (mapping.debit != null && mapping.credit != null) {
      const debit = parseMoney(row[mapping.debit]) ?? 0;
      const credit = parseMoney(row[mapping.credit]) ?? 0;
      if (!debit && !credit) continue;
      signed = credit - debit; // negative = money out
    } else if (mapping.amount != null) {
      const v = parseMoney(row[mapping.amount]);
      if (v == null || v === 0) continue;
      // Card statements list charges as positive numbers; bank statements use negative for money out.
      signed = kind === 'card' ? -v : v;
    }
    if (signed == null || signed === 0) continue;

    const direction = signed < 0 ? 'out' : 'in';
    let type: ImportRow['type'] = direction === 'out' ? 'expense' : 'income';
    if (kind === 'bank' && direction === 'out' && isCardCharge(description)) type = 'transfer';
    pushRow({
      date,
      description,
      amount: Math.abs(signed),
      direction,
      type,
      categoryId: type === 'transfer' ? undefined : suggestCategory(description, rules),
    });
  }
  return out;

  function pushRow(r: Omit<ImportRow, 'importKey' | 'duplicate' | 'include'>) {
    const baseKey = `${r.date}|${r.amount}|${r.description}`;
    const n = (seen.get(baseKey) ?? 0) + 1;
    seen.set(baseKey, n);
    const importKey = `${baseKey}|${n}`;
    const duplicate = existingKeys.has(importKey);
    out.push({ ...r, importKey, duplicate, include: !duplicate });
  }
}

function parseCategorizedRow(row: Row, mapping: ColumnMapping, date: string): Omit<ImportRow, 'importKey' | 'duplicate' | 'include'> | null {
  const signed = parseMoney(row[mapping.amount!]);
  if (signed == null || signed === 0) return null;
  // Text is kept as the user wrote it (quotes included, e.g. "ג'ינס"); only spaces and direction marks are cleaned.
  const clean = (v: Cell) => String(v ?? '').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
  const typeText = clean(row[mapping.type!]);
  const categoryName = clean(row[mapping.category!]) || undefined;
  const note = mapping.note != null ? clean(row[mapping.note]) || undefined : undefined;
  const business = mapping.description >= 0 ? clean(row[mapping.description]) : '';
  let type: ImportRow['type'];
  if (typeText.includes('הכנס')) type = 'income';
  else if (typeText.includes('הוצא')) type = 'expense';
  else if (typeText.includes('העבר')) type = 'transfer';
  else type = signed < 0 ? 'expense' : 'income';
  return {
    date,
    description: business || note || categoryName || (type === 'income' ? 'הכנסה' : 'הוצאה'),
    note: business && note ? note : undefined,
    amount: Math.abs(signed),
    direction: type === 'income' ? 'in' : 'out',
    type,
    categoryName,
  };
}

/** A fitting icon for a category name that came from a file. */
export function guessIcon(name: string): string {
  const table: [RegExp, string][] = [
    [/משכורת|שכר|בונוס/, '💼'],
    [/פרילנס|עצמאי|לקוח/, '🧑‍💻'],
    [/מתנ|אירוע|חתונ|יום הולדת/, '🎁'],
    [/החזר|זיכוי/, '↩️'],
    [/ריבית|דיבידנד|השקע/, '📈'],
    [/חשמל/, '💡'],
    [/(^|\s)מים($|\s)/, '🚰'],
    [/(^|\s)גז($|\s)/, '🔥'],
    [/ארנונה|מיס|ביטוח לאומי|מע"מ/, '🧾'],
    [/ועד בית/, '🏢'],
    [/שכירות|משכנתא|דיור/, '🏠'],
    [/אינטרנט|סלולר|טלפון|תקשורת|טלוויזיה/, '📶'],
    [/מנוי|סטרימינג|נטפליקס|ספוטיפיי/, '📺'],
    [/ביטוח/, '🛡️'],
    [/דלק|חניה|כביש/, '⛽'],
    [/רכב|טסט|מוסך/, '🚗'],
    [/אופניים|קורקינט/, '🚲'],
    [/תחבורה|אוטובוס|רכבת|מונית/, '🚌'],
    [/סופר|מכולת|ירקות/, '🛒'],
    [/מסעד|אוכל|משלוח|קפה/, '🍔'],
    [/מאפייה|לחם|עוג/, '🥐'],
    [/בגד|ביגוד|נעל/, '👕'],
    [/בריאות|רופא|תרופ|שיניים|קופת חולים/, '💊'],
    [/ספורט|חדר כושר|ג'ים/, '🏋️'],
    [/טיפוח|תספורת|קוסמטיק|מספרה/, '💇'],
    [/חינוך|לימוד|קורס|ספר/, '🎓'],
    [/ילד|(^|\s)גן($|\s)|צהרון|בייביסיטר/, '🧸'],
    [/חיות|כלב|חתול|וטרינר/, '🐾'],
    [/נופש|חופש|טיול|טיסה|מלון/, '🏖️'],
    [/בילוי|סרט|הופעה|פאב/, '🎉'],
    [/סיגר|טבק|עישון/, '🚬'],
    [/תרומ|צדקה/, '🤝'],
    [/מחשב|גאדג|אלקטרוניקה/, '💻'],
    [/בית|ריהוט|כלי בית|תיקון/, '🛋️'],
    [/קניות/, '🛍️'],
  ];
  return table.find(([re]) => re.test(name))?.[1] ?? '📦';
}

/** Reads every sheet of an Excel/CSV file into rows of cells. */
export type Sheet = { name: string; rows: Row[] };

export async function readSpreadsheet(file: File): Promise<Sheet[]> {
  const isText = /\.(csv|txt|tsv)$/i.test(file.name) || file.type.startsWith('text/');
  // Text files are decoded as UTF-8 first (Hebrew breaks otherwise) and kept as plain strings.
  if (isText) return parseTextTable(await file.text());
  const XLSX = await import('xlsx');
  return toSheets(XLSX, XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }));
}

/** Reads CSV (or tab separated) text that was pasted or loaded from a text file. */
export async function parseTextTable(text: string): Promise<Sheet[]> {
  const XLSX = await import('xlsx');
  return toSheets(XLSX, XLSX.read(text.replace(/^\uFEFF/, '').trim(), { type: 'string', raw: true }));
}

function toSheets(XLSX: typeof import('xlsx'), wb: import('xlsx').WorkBook): Sheet[] {
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<Row>(wb.Sheets[name], { header: 1, raw: true, defval: null }),
  }));
}

/** Picks the sheet whose header can be recognized and that has the most data rows. */
export function pickSheet(sheets: Sheet[]): { index: number; mapping: ColumnMapping | null } {
  let best = { index: 0, mapping: null as ColumnMapping | null, count: -1 };
  sheets.forEach((s, index) => {
    const mapping = detectColumns(s.rows);
    const count = mapping ? s.rows.length - mapping.headerRow : -1;
    if (count > best.count) best = { index, mapping, count };
  });
  return { index: best.index, mapping: best.mapping };
}
