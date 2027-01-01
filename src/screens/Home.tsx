import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { expectedTotals, happened, summarizeMonth } from '../lib/calc';
import { useDebtAsExpense } from '../lib/useSettings';
import { useToday } from '../lib/useToday';
import { endOfMonth, longDate, monthLabel, shiftMonth } from '../lib/dates';
import { formatMoney } from '../lib/money';
import type { Transaction } from '../lib/types';
import { TransactionForm } from '../components/TransactionForm';
import { TxRow } from '../components/TxRow';
import { Empty, ExpectedLine, MonthNav } from '../components/ui';

export function Home({ month, setMonth, onImport }: { month: string; setMonth: (m: string) => void; onImport: () => void }) {
  const [editing, setEditing] = useState<Transaction | 'new' | null>(null);
  const [filter, setFilter] = useState('');

  const txs =
    useLiveQuery(
      () => db.transactions.where('date').between(`${month}-01`, endOfMonth(month), true, true).reverse().sortBy('date'),
      [month],
    ) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const savings = useLiveQuery(() => db.savings.toArray(), []) ?? [];
  const debts = useLiveQuery(() => db.debts.toArray(), []) ?? [];

  const catById = new Map(categories.map((c) => [c.id, c]));
  const savById = new Map(savings.map((s) => [s.id, `${s.type} ${s.provider}`]));
  const debtById = new Map(debts.map((d) => [d.id, d.name]));
  const debtAsExpense = useDebtAsExpense();
  const now = useToday();
  const s = summarizeMonth(happened(txs, now), { debtAsExpense });
  const expected = expectedTotals(txs, now);

  const q = filter.trim();
  const shown = q
    ? txs.filter((t) => t.description.includes(q) || (t.categoryId && catById.get(t.categoryId)?.name.includes(q)) || t.note?.includes(q))
    : txs;

  const byDay = new Map<string, Transaction[]>();
  for (const t of shown) {
    const list = byDay.get(t.date) ?? [];
    list.push(t);
    byDay.set(t.date, list);
  }

  return (
    <>
      <div className="topbar">
        <h1>הכסף שלי</h1>
        <button className="icon-btn" aria-label="ייבוא מאקסל" title="ייבוא מאקסל" onClick={onImport}>
          📥
        </button>
      </div>
      <MonthNav label={monthLabel(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />

      <div className="card hero">
        <div className="label">נשאר החודש</div>
        <div className="big ltr" style={{ textAlign: 'right' }}>{formatMoney(s.balance)}</div>
        <ExpectedLine {...expected} />
        <div className="hero-grid">
          <div>
            <span>הכנסות</span>
            <b className="ltr">{formatMoney(s.income)}</b>
          </div>
          <div>
            <span>הוצאות</span>
            <b className="ltr">{formatMoney(s.expenses)}</b>
          </div>
          <div>
            <span>{debtAsExpense ? 'חיסכון' : 'חיסכון וחובות'}</span>
            <b className="ltr">{formatMoney(debtAsExpense ? s.saved : s.saved + s.debtPaid)}</b>
          </div>
        </div>
      </div>

      <div className="card">
        {txs.length > 6 && (
          <input className="input" placeholder="🔍 חיפוש" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginBottom: 4 }} />
        )}
        {txs.length === 0 ? (
          <Empty icon="🧾">
            אין עדיין תנועות ב{monthLabel(month)}.
            <br />
            לחץ על <b>+</b> כדי להוסיף, או על 📥 כדי לייבא קובץ מהבנק.
          </Empty>
        ) : (
          [...byDay.entries()].map(([day, list]) => (
            <div key={day}>
              <div className="day-head">{longDate(day)}</div>
              <ul className="list">
                {list.map((t) => (
                  <TxRow
                    key={t.id}
                    tx={t}
                    category={t.categoryId ? catById.get(t.categoryId) : undefined}
                    savingsLabel={t.savingsId ? savById.get(t.savingsId) : undefined}
                    debtLabel={t.debtId ? debtById.get(t.debtId) : undefined}
                    onClick={() => setEditing(t)}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      <button className="fab" aria-label="הוסף תנועה" onClick={() => setEditing('new')}>
        +
      </button>
      {editing && <TransactionForm existing={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
