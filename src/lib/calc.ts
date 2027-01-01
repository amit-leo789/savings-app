import type { Category, CategoryGroup, Debt, DebtPayment, GoalEntry, SavingsItem, SavingsMove, Transaction } from './types';
import { daysInMonth } from './dates';

export interface MonthSummary {
  income: number;
  expenses: number;
  saved: number;
  debtPaid: number;
  /** What is left after expenses, savings and debt payments. */
  balance: number;
  byCategory: { categoryId: string | undefined; total: number }[];
}

/** Category key used for debt payments when they are counted as expenses. */
export const DEBT_CATEGORY_ID = '__debts';

export interface SummaryOptions {
  /** Count debt payments as expenses (setting "debtAsExpense"). */
  debtAsExpense?: boolean;
}

export function summarizeMonth(txs: Transaction[], options: SummaryOptions = {}): MonthSummary {
  let income = 0;
  let expenses = 0;
  let saved = 0;
  let debtPaid = 0;
  const cats = new Map<string | undefined, number>();
  for (const t of txs) {
    switch (t.type) {
      case 'income':
        income += t.amount;
        break;
      case 'expense':
        expenses += t.amount;
        cats.set(t.categoryId, (cats.get(t.categoryId) ?? 0) + t.amount);
        break;
      case 'saving':
        saved += t.amount;
        break;
      case 'debt':
        debtPaid += t.amount;
        if (options.debtAsExpense) {
          expenses += t.amount;
          cats.set(DEBT_CATEGORY_ID, (cats.get(DEBT_CATEGORY_ID) ?? 0) + t.amount);
        }
        break;
      case 'transfer':
        break;
    }
  }
  const byCategory = [...cats.entries()]
    .map(([categoryId, total]) => ({ categoryId, total }))
    .sort((a, b) => b.total - a.total);
  return { income, expenses, saved, debtPaid, balance: income - expenses - saved - (options.debtAsExpense ? 0 : debtPaid), byCategory };
}

/** Entries whose date has arrived. Later ones are only expected and don't count in any total yet. */
export function happened<T extends { date: string }>(entries: T[], now: string): T[] {
  return entries.filter((e) => e.date <= now);
}

/** What is still expected after today: money going out (expenses, savings, debts) and coming in. */
export function expectedTotals(txs: Transaction[], now: string): { out: number; in: number } {
  const s = summarizeMonth(txs.filter((t) => t.date > now));
  return { out: s.expenses + s.saved + s.debtPaid, in: s.income };
}

/**
 * Expected expenses for the whole month. Everyday spending continues at its pace so far; recurring items and
 * installments have known dates, so they count once instead of being multiplied by the pace.
 */
export function projectExpenses(txs: Transaction[], month: string, now: string, options: SummaryOptions = {}): number {
  const [y, m] = month.split('-').map(Number);
  const inMonth = txs.filter((t) => t.date.startsWith(month));
  const isFixed = (t: Transaction) => t.source === 'recurring' || t.source === 'installment';
  const everyday = summarizeMonth(happened(inMonth, now).filter((t) => !isFixed(t)), options).expenses;
  const known = summarizeMonth(inMonth.filter((t) => isFixed(t) || t.date > now), options).expenses;
  const days = daysCounted(month, now);
  return known + (days ? (everyday / days) * daysInMonth(y, m) : 0);
}

export function savingsValue(item: SavingsItem, moves: SavingsMove[]): number {
  const own = moves.filter((m) => m.savingsId === item.id);
  if (item.manualValue != null && item.manualValueDate) {
    return item.manualValue + own.filter((m) => m.date > item.manualValueDate!).reduce((s, m) => s + m.amount, 0);
  }
  return own.reduce((s, m) => s + m.amount, 0);
}

export function savingsDeposited(item: SavingsItem, moves: SavingsMove[]): number {
  return moves.filter((m) => m.savingsId === item.id).reduce((s, m) => s + m.amount, 0);
}

export function debtRemaining(debt: Debt, payments: DebtPayment[]): number {
  const own = payments.filter((p) => p.debtId === debt.id);
  if (debt.manualBalance != null && debt.manualBalanceDate) {
    return Math.max(0, debt.manualBalance - own.filter((p) => p.date > debt.manualBalanceDate!).reduce((s, p) => s + p.amount, 0));
  }
  return Math.max(0, debt.originalAmount - own.reduce((s, p) => s + p.amount, 0));
}

export interface NetWorth {
  checking: number;
  savings: number;
  owe: number;
  owed: number;
  total: number;
}

export function netWorth(
  checking: number,
  savings: SavingsItem[],
  moves: SavingsMove[],
  debts: Debt[],
  payments: DebtPayment[],
): NetWorth {
  const savingsTotal = savings.reduce((s, i) => s + savingsValue(i, moves), 0);
  let owe = 0;
  let owed = 0;
  for (const d of debts) {
    if (d.closed) continue;
    const r = debtRemaining(d, payments);
    if (d.direction === 'owe') owe += r;
    else owed += r;
  }
  return { checking, savings: savingsTotal, owe, owed, total: checking + savingsTotal - owe + owed };
}

export function goalTotal(goalId: string, entries: GoalEntry[]): number {
  return entries.filter((e) => e.goalId === goalId).reduce((s, e) => s + e.amount, 0);
}

export function categoryMap(categories: Category[]): Map<string, Category> {
  return new Map(categories.map((c) => [c.id, c]));
}

export interface GroupTotal {
  /** Group id, or the category id for a category that is not in any group. */
  key: string;
  group?: CategoryGroup;
  category?: Category;
  total: number;
  children: { categoryId: string | undefined; total: number }[];
}

/** Rolls category totals up into their summary categories (macro view). */
export function totalsByGroup(
  byCategory: { categoryId: string | undefined; total: number }[],
  categories: Category[],
  groups: CategoryGroup[],
): GroupTotal[] {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const out = new Map<string, GroupTotal>();
  for (const item of byCategory) {
    const cat = item.categoryId ? catById.get(item.categoryId) : undefined;
    const group = cat?.groupId ? groupById.get(cat.groupId) : undefined;
    const key = group ? `g:${group.id}` : `c:${item.categoryId ?? 'none'}`;
    const entry = out.get(key) ?? { key, group, category: group ? undefined : cat, total: 0, children: [] };
    entry.total += item.total;
    entry.children.push(item);
    out.set(key, entry);
  }
  return [...out.values()].sort((a, b) => b.total - a.total);
}

/** Days that count for a month's daily average: days so far for the current month, all days for a past one. */
export function daysCounted(month: string, todayISO: string): number {
  const [y, m] = month.split('-').map(Number);
  const all = daysInMonth(y, m);
  const current = todayISO.slice(0, 7);
  if (month < current) return all;
  if (month > current) return 0;
  return Number(todayISO.slice(8, 10));
}

/** Share of income that was not spent on expenses, in percent (null without income). */
export function savingsRate(s: Pick<MonthSummary, 'income' | 'expenses'>): number | null {
  if (s.income <= 0) return null;
  return ((s.income - s.expenses) / s.income) * 100;
}

/** Average over the months that have any data, so months before you started don't pull it down. */
export function averageOfActiveMonths(summaries: MonthSummary[]): { expenses: number; rate: number | null; months: number } {
  const active = summaries.filter((s) => s.income || s.expenses || s.saved || s.debtPaid);
  if (!active.length) return { expenses: 0, rate: null, months: 0 };
  const expenses = active.reduce((sum, s) => sum + s.expenses, 0) / active.length;
  const income = active.reduce((sum, s) => sum + s.income, 0);
  const spent = active.reduce((sum, s) => sum + s.expenses, 0);
  return { expenses, rate: income > 0 ? ((income - spent) / income) * 100 : null, months: active.length };
}
