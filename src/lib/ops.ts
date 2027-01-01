import { db, getSetting, newId, setSetting, type MoneyDB } from './db';
import { DEFAULT_CATEGORIES } from './defaults';
import { addMonths, endOfMonth, monthKey, today } from './dates';
import { splitInstallments } from './money';
import type { Recurring, Transaction } from './types';

export async function ensureSeeded(database: MoneyDB = db): Promise<void> {
  const seeded = await getSetting('seeded', false, database);
  if (seeded) return;
  await database.transaction('rw', database.categories, database.settings, async () => {
    if ((await database.categories.count()) === 0) {
      await database.categories.bulkAdd(
        DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: newId(), order: i })),
      );
    }
    await setSetting('seeded', true, database);
    await setSetting('firstUse', today(), database);
  });
}

export type NewTransaction = Omit<Transaction, 'id' | 'createdAt'>;

/**
 * Adds a transaction. A "saving" transaction also records the deposit in the
 * savings item, and a "debt" transaction records a payment on the debt.
 */
export async function addTransaction(input: NewTransaction, database: MoneyDB = db): Promise<string> {
  const tx: Transaction = { ...input, id: newId(), createdAt: Date.now() };
  await database.transaction('rw', [database.transactions, database.savingsMoves, database.debtPayments], async () => {
    await database.transactions.add(tx);
    await linkSideRecords(tx, database);
  });
  return tx.id;
}

async function linkSideRecords(tx: Transaction, database: MoneyDB) {
  if (tx.type === 'saving' && tx.savingsId) {
    await database.savingsMoves.add({
      id: newId(),
      savingsId: tx.savingsId,
      date: tx.date,
      amount: tx.amount,
      note: tx.description,
      transactionId: tx.id,
    });
  }
  if (tx.type === 'debt' && tx.debtId) {
    await database.debtPayments.add({
      id: newId(),
      debtId: tx.debtId,
      date: tx.date,
      amount: tx.amount,
      note: tx.description,
      transactionId: tx.id,
    });
  }
}

export async function updateTransaction(tx: Transaction, database: MoneyDB = db): Promise<void> {
  await database.transaction('rw', [database.transactions, database.savingsMoves, database.debtPayments], async () => {
    await database.savingsMoves.where('transactionId').equals(tx.id).delete();
    await database.debtPayments.where('transactionId').equals(tx.id).delete();
    await database.transactions.put(tx);
    await linkSideRecords(tx, database);
  });
}

export async function deleteTransaction(id: string, database: MoneyDB = db): Promise<void> {
  await database.transaction('rw', [database.transactions, database.savingsMoves, database.debtPayments], async () => {
    await database.savingsMoves.where('transactionId').equals(id).delete();
    await database.debtPayments.where('transactionId').equals(id).delete();
    await database.transactions.delete(id);
  });
}

/**
 * Payments on debts I owe that were logged straight in the debt (not from the main screen) get a
 * matching "debt payment" transaction, so they show in the month's transactions and totals.
 * Payments on money owed to me stay as they are: they are money coming in, not a payment.
 */
export async function linkStandaloneDebtPayments(database: MoneyDB = db): Promise<number> {
  const owe = new Map((await database.debts.toArray()).filter((d) => d.direction === 'owe').map((d) => [d.id, d]));
  const loose = (await database.debtPayments.toArray()).filter((p) => !p.transactionId && owe.has(p.debtId));
  if (!loose.length) return 0;
  await database.transaction('rw', [database.transactions, database.debtPayments], async () => {
    for (const p of loose) {
      const id = newId();
      await database.transactions.add({
        id,
        date: p.date,
        amount: p.amount,
        type: 'debt',
        debtId: p.debtId,
        description: `תשלום ${owe.get(p.debtId)!.name}`,
        note: p.note,
        source: 'manual',
        createdAt: Date.now(),
      });
      await database.debtPayments.update(p.id, { transactionId: id });
    }
  });
  return loose.length;
}

/** Deletes every payment of an installment purchase. */
export async function deleteGroup(groupId: string, database: MoneyDB = db): Promise<void> {
  const ids = await database.transactions.where('groupId').equals(groupId).primaryKeys();
  for (const id of ids) await deleteTransaction(id, database);
}

/** Adds a purchase paid in `count` monthly payments, starting on `firstDate`. */
export async function addInstallments(
  input: Omit<NewTransaction, 'amount' | 'source' | 'groupId' | 'installment'>,
  total: number,
  count: number,
  database: MoneyDB = db,
): Promise<void> {
  const groupId = newId();
  const day = Number(input.date.slice(8, 10));
  const amounts = splitInstallments(total, count);
  for (let i = 0; i < count; i++) {
    await addTransaction(
      {
        ...input,
        date: addMonths(input.date, i, day),
        amount: amounts[i],
        source: 'installment',
        groupId,
        installment: { index: i + 1, total: count },
      },
      database,
    );
  }
}

/** All dates a recurring item falls on, from its start up to and including `until`. */
export function occurrences(r: Recurring, until: string): string[] {
  const day = Number(r.startDate.slice(8, 10));
  const step = r.frequency === 'monthly' ? 1 : 12;
  const out: string[] = [];
  const last = r.endDate && r.endDate < until ? r.endDate : until;
  for (let i = 0; ; i += step) {
    const d = addMonths(r.startDate, i, day);
    if (d > last) break;
    out.push(d);
  }
  return out;
}

/**
 * Creates the transactions of every active recurring item up to the end of the
 * current month, so this month's fixed expenses are listed as expected.
 * Totals leave them out until their date arrives (see `happened` in calc.ts).
 */
let running: Promise<number> = Promise.resolve(0);

export function generateRecurring(now: string = today(), database: MoneyDB = db): Promise<number> {
  // Runs one at a time so two quick calls (app start + returning to the app) never create doubles.
  running = running.catch(() => 0).then(() => generateRecurringNow(now, database));
  return running;
}

async function generateRecurringNow(now: string, database: MoneyDB): Promise<number> {
  const until = endOfMonth(monthKey(now));
  const items = await database.recurring.filter((r) => r.active).toArray();
  let created = 0;
  for (const r of items) {
    const due = occurrences(r, until).filter((d) => !r.lastGenerated || d > r.lastGenerated);
    for (const date of due) {
      await addTransaction(
        {
          date,
          amount: r.amount,
          type: r.type,
          categoryId: r.categoryId,
          savingsId: r.savingsId,
          debtId: r.debtId,
          description: r.description,
          source: 'recurring',
          recurringId: r.id,
        },
        database,
      );
      created++;
    }
    if (due.length) await database.recurring.update(r.id, { lastGenerated: due[due.length - 1] });
  }
  return created;
}

/** Stops a recurring item and removes the copies it already placed in future dates. */
export async function stopRecurring(id: string, now: string = today(), database: MoneyDB = db): Promise<void> {
  await database.recurring.update(id, { active: false, endDate: now });
  const future = await database.transactions
    .where('recurringId')
    .equals(id)
    .filter((t) => t.date > now)
    .primaryKeys();
  for (const txId of future) await deleteTransaction(txId, database);
}

/** Changes a recurring item; future copies already created are updated too. */
export async function updateRecurring(r: Recurring, now: string = today(), database: MoneyDB = db): Promise<void> {
  await database.recurring.put(r);
  const future = await database.transactions
    .where('recurringId')
    .equals(r.id)
    .filter((t) => t.date > now)
    .toArray();
  for (const t of future) {
    await updateTransaction(
      {
        ...t,
        amount: r.amount,
        type: r.type,
        categoryId: r.categoryId,
        savingsId: r.savingsId,
        debtId: r.debtId,
        description: r.description,
      },
      database,
    );
  }
}
