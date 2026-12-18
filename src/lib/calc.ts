import type { Category, CategoryGroup, Debt, DebtPayment, GoalEntry, SavingsItem, SavingsMove, Transaction } from './types';

export interface MonthSummary {
  income: number;
  expenses: number;
  saved: number;
  debtPaid: number;
  /** What is left after expenses, savings and debt payments. */
  balance: number;
  byCategory: { categoryId: string | undefined; total: number }[];
}

export function summarizeMonth(txs: Transaction[]): MonthSummary {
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
        break;
      case 'transfer':
        break;
    }
  }
  const byCategory = [...cats.entries()]
    .map(([categoryId, total]) => ({ categoryId, total }))
    .sort((a, b) => b.total - a.total);
  return { income, expenses, saved, debtPaid, balance: income - expenses - saved - debtPaid, byCategory };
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
