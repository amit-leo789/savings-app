import Dexie, { type EntityTable } from 'dexie';
import type {
  Category,
  CategoryGroup,
  CategoryRule,
  Debt,
  DebtPayment,
  Goal,
  GoalEntry,
  Recurring,
  SavingsItem,
  SavingsMove,
  Setting,
  Transaction,
} from './types';

export class MoneyDB extends Dexie {
  categories!: EntityTable<Category, 'id'>;
  groups!: EntityTable<CategoryGroup, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  recurring!: EntityTable<Recurring, 'id'>;
  savings!: EntityTable<SavingsItem, 'id'>;
  savingsMoves!: EntityTable<SavingsMove, 'id'>;
  debts!: EntityTable<Debt, 'id'>;
  debtPayments!: EntityTable<DebtPayment, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  goalEntries!: EntityTable<GoalEntry, 'id'>;
  rules!: EntityTable<CategoryRule, 'id'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor(name = 'money-app') {
    super(name);
    this.version(1).stores({
      categories: 'id, kind, order',
      transactions: 'id, date, type, categoryId, savingsId, debtId, recurringId, groupId, importKey',
      recurring: 'id, active',
      savings: 'id, type, provider',
      savingsMoves: 'id, savingsId, date, transactionId',
      debts: 'id, direction',
      debtPayments: 'id, debtId, date, transactionId',
      goals: 'id',
      goalEntries: 'id, goalId, date',
      rules: 'id, pattern',
      settings: 'key',
    });
    this.version(2).stores({
      categories: 'id, kind, order, groupId',
      groups: 'id, kind, order',
    });
  }
}

export const db = new MoneyDB();

export function newId(): string {
  return crypto.randomUUID();
}

export const TABLE_NAMES = [
  'categories',
  'groups',
  'transactions',
  'recurring',
  'savings',
  'savingsMoves',
  'debts',
  'debtPayments',
  'goals',
  'goalEntries',
  'rules',
  'settings',
] as const;

export async function getSetting<T>(key: string, fallback: T, database: MoneyDB = db): Promise<T> {
  const row = await database.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown, database: MoneyDB = db): Promise<void> {
  await database.settings.put({ key, value });
}
