import { useLiveQuery } from 'dexie-react-hooks';
import { getSetting } from './db';

/** Whether debt payments count as expenses in totals and summaries (off by default). */
export function useDebtAsExpense(): boolean {
  return useLiveQuery(() => getSetting('debtAsExpense', false), []) ?? false;
}
