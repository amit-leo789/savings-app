import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MoneyDB } from '../src/lib/db';
import { addInstallments, addTransaction, deleteTransaction, generateRecurring, stopRecurring } from '../src/lib/ops';
import { debtRemaining, netWorth, summarizeMonth } from '../src/lib/calc';
import { parseMoney, splitInstallments } from '../src/lib/money';
import { addMonths, parseDateCell } from '../src/lib/dates';
import { detectColumns, parseRows, rulePattern } from '../src/lib/importer';

let database: MoneyDB;
beforeEach(async () => {
  database = new MoneyDB(`test-${Math.random()}`);
  await database.open();
});

describe('money and dates', () => {
  it('parses money', () => {
    expect(parseMoney('1,234.50')).toBe(123450);
    expect(parseMoney('₪ 80-')).toBe(-8000);
    expect(parseMoney(12.3)).toBe(1230);
    expect(parseMoney('abc')).toBeNull();
  });
  it('splits installments with remainder first', () => {
    expect(splitInstallments(1000, 3)).toEqual([334, 333, 333]);
  });
  it('clamps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
  });
  it('parses date cells', () => {
    expect(parseDateCell('18/12/2026')).toBe('2026-12-18');
    expect(parseDateCell('5.1.27')).toBe('2027-01-05');
    expect(parseDateCell(46009)).toBe('2025-12-18');
    expect(parseDateCell('סה"כ')).toBeNull();
  });
});

describe('recurring and installments', () => {
  it('creates monthly items through the end of the current month, once', async () => {
    await database.recurring.add({
      id: 'r1', description: 'שכירות', amount: 400000, type: 'expense',
      frequency: 'monthly', startDate: '2026-10-01', active: true,
    });
    expect(await generateRecurring('2026-12-18', database)).toBe(3);
    expect(await generateRecurring('2026-12-20', database)).toBe(0);
    expect(await generateRecurring('2027-01-02', database)).toBe(1);
    const dates = (await database.transactions.orderBy('date').toArray()).map((t) => t.date);
    expect(dates).toEqual(['2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01']);
  });

  it('yearly items repeat every 12 months', async () => {
    await database.recurring.add({
      id: 'r2', description: 'ביטוח רכב', amount: 300000, type: 'expense',
      frequency: 'yearly', startDate: '2025-03-10', active: true,
    });
    await generateRecurring('2026-12-18', database);
    expect((await database.transactions.toArray()).map((t) => t.date).sort()).toEqual(['2025-03-10', '2026-03-10']);
  });

  it('stopping removes future copies', async () => {
    await database.recurring.add({
      id: 'r3', description: 'חדר כושר', amount: 20000, type: 'expense',
      frequency: 'monthly', startDate: '2026-12-25', active: true,
    });
    await generateRecurring('2026-12-18', database);
    expect(await database.transactions.count()).toBe(1);
    await stopRecurring('r3', '2026-12-18', database);
    expect(await database.transactions.count()).toBe(0);
    expect(await generateRecurring('2027-02-01', database)).toBe(0);
  });

  it('installments spread over months', async () => {
    await addInstallments({ date: '2026-12-31', type: 'expense', description: 'מקרר' }, 360000, 3, database);
    const txs = await database.transactions.orderBy('date').toArray();
    expect(txs.map((t) => [t.date, t.amount, t.installment?.index])).toEqual([
      ['2026-12-31', 120000, 1],
      ['2027-01-31', 120000, 2],
      ['2027-02-28', 120000, 3],
    ]);
  });
});

describe('savings, debts and summary', () => {
  it('saving transactions feed the savings item and are not expenses', async () => {
    await database.savings.add({ id: 's1', type: 'קרן השתלמות', provider: 'מור', createdAt: 0 });
    const id = await addTransaction({ date: '2026-12-01', amount: 100000, type: 'saving', savingsId: 's1', description: 'הפקדה', source: 'manual' }, database);
    await addTransaction({ date: '2026-12-02', amount: 50000, type: 'expense', description: 'סופר', source: 'manual' }, database);
    await addTransaction({ date: '2026-12-03', amount: 1000000, type: 'income', description: 'משכורת', source: 'manual' }, database);
    const sum = summarizeMonth(await database.transactions.toArray());
    expect(sum).toMatchObject({ income: 1000000, expenses: 50000, saved: 100000, balance: 850000 });
    expect(await database.savingsMoves.count()).toBe(1);
    await deleteTransaction(id, database);
    expect(await database.savingsMoves.count()).toBe(0);
  });

  it('net worth = checking + savings - debts I owe + debts owed to me', async () => {
    const debt = { id: 'd1', name: 'הלוואה', direction: 'owe' as const, originalAmount: 500000, startDate: '2026-01-01', createdAt: 0 };
    const payments = [{ id: 'p', debtId: 'd1', date: '2026-02-01', amount: 100000 }];
    expect(debtRemaining(debt, payments)).toBe(400000);
    const nw = netWorth(
      200000,
      [{ id: 's', type: 'פנסיה', provider: 'מגדל', manualValue: 900000, manualValueDate: '2026-06-01', createdAt: 0 }],
      [{ id: 'm1', savingsId: 's', date: '2026-05-01', amount: 50000 }, { id: 'm2', savingsId: 's', date: '2026-07-01', amount: 10000 }],
      [debt, { ...debt, id: 'd2', direction: 'owed', originalAmount: 30000 }],
      payments,
    );
    expect(nw).toEqual({ checking: 200000, savings: 910000, owe: 400000, owed: 30000, total: 740000 });
  });
});

describe('importer', () => {
  it('reads a bank statement with debit/credit columns and flags the card charge', () => {
    const rows = [
      ['בנק הפועלים'],
      [],
      ['תאריך', 'תיאור הפעולה', 'אסמכתא', 'בחובה', 'בזכות', 'יתרה בש"ח'],
      ['01/12/2026', 'משכורת', '1', null, '12,000.00', '15000'],
      ['02/12/2026', 'ישראכרט', '2', '4,321.10', null, '10678.9'],
      ['03/12/2026', 'העברה לבעל הבית', '3', '4000', null, '6678.9'],
    ];
    const m = detectColumns(rows)!;
    expect(m).toMatchObject({ headerRow: 2, date: 0, description: 1, debit: 3, credit: 4 });
    const parsed = parseRows(rows, m, 'bank', [{ id: 'x', pattern: rulePattern('העברה לבעל הבית'), categoryId: 'rent' }], new Set());
    expect(parsed.map((r) => [r.type, r.amount, r.categoryId])).toEqual([
      ['income', 1200000, undefined],
      ['transfer', 432110, undefined],
      ['expense', 400000, 'rent'],
    ]);
  });

  it('reads a card statement with positive charges and marks duplicates', () => {
    const rows = [
      ['תאריך רכישה', 'שם בית עסק', 'סכום עסקה', 'מטבע', 'סכום חיוב', 'פירוט נוסף'],
      ['15/11/2026', 'שופרסל דיל 123', 200, '₪', 200, ''],
      ['16/11/2026', 'החזר אמזון', -50, '₪', -50, ''],
      ['סה"כ', null, null, null, 150, null],
    ];
    const m = detectColumns(rows)!;
    expect(m.amount).toBe(4);
    const first = parseRows(rows, m, 'card', [], new Set());
    expect(first.map((r) => [r.type, r.amount])).toEqual([['expense', 20000], ['income', 5000]]);
    const again = parseRows(rows, m, 'card', [], new Set(first.map((r) => r.importKey)));
    expect(again.every((r) => r.duplicate && !r.include)).toBe(true);
  });
});

describe('concurrency', () => {
  it('parallel recurring runs do not create doubles', async () => {
    await database.recurring.add({
      id: 'r9', description: 'נטפליקס', amount: 5000, type: 'expense',
      frequency: 'monthly', startDate: '2026-11-05', active: true,
    });
    await Promise.all([generateRecurring('2026-12-18', database), generateRecurring('2026-12-18', database)]);
    expect(await database.transactions.count()).toBe(2);
  });
});

describe('importer: files from other money apps', () => {
  it('keeps the type and category written in the file', () => {
    const rows = [
      ['תאריך', 'סוג', 'קטגוריה', 'אמצעי תשלום', 'בית עסק / מקור', 'הערה', 'סכום חודשי', 'מטבע', 'תשלום', 'סכום מקורי'],
      ['2026-01-05', 'הוצאה', 'בילויים', 'כרטיס אשראי', 'קולנוע', '', '-45', '₪', '', '45'],
      ['2026-01-06', 'הכנסה', "צ'קים מאירוע", 'העברה לבנק', '', '', '5000', '₪', '', '5000'],
      ['2026-01-07', 'הוצאה', 'גאדג׳טים', 'כרטיס אשראי', '', 'אוזניות', '-300', '₪', '', '300'],
      ['2026-01-07', 'הוצאה', 'קפה', 'כרטיס אשראי', '', '', '-12', '₪', '', '12'],
      ['2026-01-07', 'הוצאה', 'קפה', 'כרטיס אשראי', '', '', '-12', '₪', '', '12'],
    ];
    const m = detectColumns(rows)!;
    expect(m).toMatchObject({ date: 0, type: 1, category: 2, description: 4, amount: 6, note: 5 });
    const parsed = parseRows(rows, m, 'card', [], new Set());
    expect(parsed.map((r) => [r.type, r.categoryName, r.description, r.amount])).toEqual([
      ['expense', 'בילויים', 'קולנוע', 4500],
      ['income', "צ'קים מאירוע", "צ'קים מאירוע", 500000],
      ['expense', 'גאדג׳טים', 'אוזניות', 30000],
      ['expense', 'קפה', 'קפה', 1200],
      ['expense', 'קפה', 'קפה', 1200],
    ]);
    // Two identical coffees on the same day are both kept, and a second import finds both as duplicates.
    expect(new Set(parsed.map((r) => r.importKey)).size).toBe(5);
    const again = parseRows(rows, m, 'card', [], new Set(parsed.map((r) => r.importKey)));
    expect(again.every((r) => r.duplicate)).toBe(true);
  });
});
