import { db, setSetting, TABLE_NAMES, type MoneyDB } from './db';
import { savingsDeposited, savingsValue, debtRemaining, goalTotal, happened } from './calc';
import { today } from './dates';

const TYPE_LABELS: Record<string, string> = {
  expense: 'הוצאה',
  income: 'הכנסה',
  saving: 'הפקדה לחיסכון',
  debt: 'תשלום חוב',
  transfer: 'העברה (לא נספר)',
};

export interface BackupFile {
  app: 'money-app';
  version: 1;
  exportedAt: string;
  tables: Record<string, unknown[]>;
}

export async function makeBackup(database: MoneyDB = db): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  for (const name of TABLE_NAMES) tables[name] = await database.table(name).toArray();
  return { app: 'money-app', version: 1, exportedAt: new Date().toISOString(), tables };
}

export async function restoreBackup(data: unknown, database: MoneyDB = db): Promise<void> {
  const file = data as BackupFile;
  if (!file || file.app !== 'money-app' || typeof file.tables !== 'object') {
    throw new Error('זה לא קובץ גיבוי של האפליקציה');
  }
  await database.transaction('rw', TABLE_NAMES.map((n) => database.table(n)), async () => {
    for (const name of TABLE_NAMES) {
      await database.table(name).clear();
      const rows = file.tables[name];
      if (Array.isArray(rows) && rows.length) await database.table(name).bulkAdd(rows);
    }
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves a backup file; on iPhone this opens the share sheet so it can go to Files or iCloud. */
export async function downloadBackup(): Promise<void> {
  const data = await makeBackup();
  const filename = `גיבוי-הכסף-שלי-${today()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], filename, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'גיבוי' });
      await setSetting('lastBackup', today());
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  download(blob, filename);
  await setSetting('lastBackup', today());
}

const shekels = (agorot: number) => Math.round(agorot) / 100;

export async function exportExcel(): Promise<void> {
  const XLSX = await import('xlsx');
  const [groups, categories, txs, savings, moves, debts, payments, goals, entries] = await Promise.all([
    db.groups.toArray(),
    db.categories.toArray(),
    db.transactions.orderBy('date').toArray(),
    db.savings.toArray(),
    db.savingsMoves.toArray(),
    db.debts.toArray(),
    db.debtPayments.toArray(),
    db.goals.toArray(),
    db.goalEntries.toArray(),
  ]);
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const catGroup = new Map(categories.map((c) => [c.id, c.groupId ? groupName.get(c.groupId) ?? '' : '']));
  const sav = new Map(savings.map((s) => [s.id, `${s.type} - ${s.provider}${s.name ? ` (${s.name})` : ''}`]));
  const debtName = new Map(debts.map((d) => [d.id, d.name]));

  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: Record<string, unknown>[]) => {
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!views'] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  add(
    'תנועות',
    txs.map((t) => ({
      תאריך: t.date,
      תיאור: t.description,
      סוג: TYPE_LABELS[t.type],
      קטגוריה: t.categoryId ? cat.get(t.categoryId) ?? '' : '',
      'קטגוריה מסכמת': t.categoryId ? catGroup.get(t.categoryId) ?? '' : '',
      'חיסכון / חוב': t.savingsId ? sav.get(t.savingsId) ?? '' : t.debtId ? debtName.get(t.debtId) ?? '' : '',
      'סכום (₪)': shekels(t.amount),
      תשלום: t.installment ? `${t.installment.index}/${t.installment.total}` : '',
      הערה: t.note ?? '',
    })),
  );
  add(
    'חסכונות',
    savings.map((s) => ({
      סוג: s.type,
      'בית השקעות': s.provider,
      שם: s.name ?? '',
      'סה"כ הופקד (₪)': shekels(savingsDeposited(s, happened(moves, today()))),
      'שווי (₪)': shekels(savingsValue(s, happened(moves, today()))),
      'שווי עודכן ידנית ב': s.manualValueDate ?? '',
    })),
  );
  add(
    'הפקדות לחיסכון',
    moves
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ תאריך: m.date, חיסכון: sav.get(m.savingsId) ?? '', 'סכום (₪)': shekels(m.amount), הערה: m.note ?? '' })),
  );
  add(
    'חובות',
    debts.map((d) => ({
      שם: d.name,
      כיוון: d.direction === 'owe' ? 'אני חייב' : 'חייבים לי',
      מול: d.counterparty ?? '',
      'סכום מקורי (₪)': shekels(d.originalAmount),
      'נשאר (₪)': shekels(debtRemaining(d, happened(payments, today()))),
      'ריבית %': d.interestRate ?? '',
      'תשלום חודשי (₪)': d.monthlyPayment != null ? shekels(d.monthlyPayment) : '',
      סגור: d.closed ? 'כן' : '',
    })),
  );
  add(
    'יעדים',
    goals.map((g) => ({
      יעד: g.name,
      'יעד (₪)': g.target != null ? shekels(g.target) : '',
      'נאסף (₪)': shekels(goalTotal(g.id, entries)),
    })),
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  download(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `הכסף-שלי-${today()}.xlsx`,
  );
}
