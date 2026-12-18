export type TxType = 'expense' | 'income' | 'saving' | 'debt' | 'transfer';

export interface Category {
  id: string;
  name: string;
  icon: string;
  kind: 'expense' | 'income';
  order: number;
  /** The summary category ("קטגוריה מסכמת") this category belongs to, if any. */
  groupId?: string;
}

/** A summary category that holds several categories, e.g. "חשבונות" = חשמל + מים + ארנונה. */
export interface CategoryGroup {
  id: string;
  name: string;
  icon: string;
  kind: 'expense' | 'income';
  order: number;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number; // agorot, always positive
  type: TxType;
  categoryId?: string;
  description: string;
  note?: string;
  source: 'manual' | 'recurring' | 'installment' | 'import';
  /** Set for type "saving": the savings item the money went to. */
  savingsId?: string;
  /** Set for type "debt": the debt this payment reduces. */
  debtId?: string;
  recurringId?: string;
  /** Installment purchases: all payments share a group id. */
  groupId?: string;
  installment?: { index: number; total: number };
  /** Used to skip rows that were already imported. */
  importKey?: string;
  createdAt: number;
}

export type Frequency = 'monthly' | 'yearly';

export interface Recurring {
  id: string;
  description: string;
  amount: number;
  type: 'expense' | 'income' | 'saving' | 'debt';
  categoryId?: string;
  savingsId?: string;
  debtId?: string;
  frequency: Frequency;
  startDate: string;
  endDate?: string;
  /** The last date for which a transaction was created. */
  lastGenerated?: string;
  active: boolean;
}

export interface SavingsItem {
  id: string;
  type: string; // קרן השתלמות, פנסיה...
  provider: string; // investment house name
  name?: string;
  /** Optional value the user typed in by hand, with the date it was true. */
  manualValue?: number;
  manualValueDate?: string;
  notes?: string;
  createdAt: number;
}

/** Money put into (positive) or taken out of (negative) a savings item. */
export interface SavingsMove {
  id: string;
  savingsId: string;
  date: string;
  amount: number;
  note?: string;
  /** When the move came from a main-screen transaction. */
  transactionId?: string;
}

export interface Debt {
  id: string;
  name: string;
  /** "owe" = I owe someone; "owed" = someone owes me. */
  direction: 'owe' | 'owed';
  counterparty?: string;
  originalAmount: number;
  startDate: string;
  monthlyPayment?: number;
  interestRate?: number;
  endDate?: string;
  /** Optional balance the user typed in from the bank/lender, with its date. */
  manualBalance?: number;
  manualBalanceDate?: string;
  notes?: string;
  closed?: boolean;
  createdAt: number;
}

export interface DebtPayment {
  id: string;
  debtId: string;
  date: string;
  amount: number;
  note?: string;
  transactionId?: string;
}

export interface Goal {
  id: string;
  name: string;
  icon: string;
  target?: number;
  createdAt: number;
}

export interface GoalEntry {
  id: string;
  goalId: string;
  date: string;
  amount: number; // positive = put in, negative = took out
  note?: string;
}

/** Learned "merchant text → category" rules for imports. */
export interface CategoryRule {
  id: string;
  pattern: string;
  categoryId: string;
}

export interface Setting {
  key: string;
  value: unknown;
}
