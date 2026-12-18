import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../lib/db';
import { today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { addInstallments, addTransaction, deleteGroup, deleteTransaction, generateRecurring, updateTransaction } from '../lib/ops';
import type { Category, CategoryGroup, Transaction, TxType } from '../lib/types';
import { ConfirmButton, Field, MoneyInput, Segmented, Sheet } from './ui';

type Repeat = 'once' | 'installments' | 'monthly' | 'yearly';
type FormType = Exclude<TxType, 'transfer'> | 'transfer';

const TYPE_OPTIONS: { value: FormType; label: string }[] = [
  { value: 'expense', label: 'הוצאה' },
  { value: 'income', label: 'הכנסה' },
  { value: 'saving', label: 'לחיסכון' },
  { value: 'debt', label: 'תשלום חוב' },
];

export function TransactionForm({ existing, onClose }: { existing?: Transaction; onClose: () => void }) {
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? [];
  const savings = useLiveQuery(() => db.savings.toArray(), []) ?? [];
  const debts = useLiveQuery(() => db.debts.filter((d) => !d.closed).toArray(), []) ?? [];

  const [type, setType] = useState<FormType>(existing?.type ?? 'expense');
  const [amount, setAmount] = useState<number | null>(existing?.amount ?? null);
  const [description, setDescription] = useState(existing?.description ?? '');
  const [categoryId, setCategoryId] = useState<string | undefined>(existing?.categoryId);
  const [date, setDate] = useState(existing?.date ?? today());
  const [note, setNote] = useState(existing?.note ?? '');
  const [savingsId, setSavingsId] = useState(existing?.savingsId ?? '');
  const [debtId, setDebtId] = useState(existing?.debtId ?? '');
  const [repeat, setRepeat] = useState<Repeat>('once');
  const [payments, setPayments] = useState(3);
  const [error, setError] = useState('');

  const kind = type === 'income' ? 'income' : 'expense';
  const visibleCats = categories.filter((c) => c.kind === kind);
  const groups = useLiveQuery(() => db.groups.orderBy('order').toArray(), []) ?? [];
  const kindGroups = groups.filter((g) => g.kind === kind);
  const groupIds = new Set(kindGroups.map((g) => g.id));
  const catSections: { key: string; group?: CategoryGroup; cats: Category[] }[] = [
    { key: 'ungrouped', cats: visibleCats.filter((c) => !c.groupId || !groupIds.has(c.groupId)) },
    ...kindGroups.map((g) => ({ key: g.id, group: g, cats: visibleCats.filter((c) => c.groupId === g.id) })),
  ].filter((section) => section.cats.length > 0);
  const needsCategory = type === 'expense' || type === 'income';

  async function save() {
    if (!amount) return setError('צריך להכניס סכום');
    if (type === 'saving' && !savingsId) return setError('בחר לאיזה חיסכון');
    if (type === 'debt' && !debtId) return setError('בחר איזה חוב');
    const cat = needsCategory ? categories.find((c) => c.id === categoryId) : undefined;
    const desc =
      description.trim() ||
      cat?.name ||
      (type === 'saving' ? `הפקדה ל${savings.find((s) => s.id === savingsId)?.type ?? 'חיסכון'}` : '') ||
      (type === 'debt' ? `תשלום ${debts.find((d) => d.id === debtId)?.name ?? 'חוב'}` : '') ||
      'ללא תיאור';
    const base = {
      date,
      type,
      description: desc,
      note: note.trim() || undefined,
      categoryId: needsCategory ? categoryId : undefined,
      savingsId: type === 'saving' ? savingsId : undefined,
      debtId: type === 'debt' ? debtId : undefined,
    };

    if (existing) {
      await updateTransaction({ ...existing, ...base, amount });
    } else if (repeat === 'installments') {
      await addInstallments(base, amount, payments);
    } else if (repeat === 'monthly' || repeat === 'yearly') {
      if (type === 'transfer') return;
      await db.recurring.add({
        id: newId(),
        description: desc,
        amount,
        type,
        categoryId: base.categoryId,
        savingsId: base.savingsId,
        debtId: base.debtId,
        frequency: repeat,
        startDate: date,
        active: true,
      });
      await generateRecurring();
    } else {
      await addTransaction({ ...base, amount, source: 'manual' });
    }
    onClose();
  }

  const typeOptions = existing?.type === 'transfer' ? [...TYPE_OPTIONS, { value: 'transfer' as const, label: 'העברה' }] : TYPE_OPTIONS;

  return (
    <Sheet title={existing ? 'עריכת תנועה' : 'תנועה חדשה'} onClose={onClose}>
      <div className="field">
        <Segmented value={type} options={typeOptions} onChange={(v) => { setType(v); setCategoryId(undefined); setError(''); }} />
      </div>
      {type === 'transfer' && (
        <p className="small muted">העברה לא נספרת בהוצאות או בהכנסות. למשל: החיוב החודשי של כרטיס האשראי בעו"ש, כי ההוצאות עצמן כבר מופיעות מפירוט הכרטיס.</p>
      )}

      <Field label={repeat === 'installments' && !existing ? 'סכום העסקה כולו (₪)' : 'סכום (₪)'}>
        <MoneyInput value={amount} onChange={(v) => { setAmount(v); setError(''); }} big autoFocus={!existing} />
        {repeat === 'installments' && amount ? (
          <div className="small muted center mt">{payments} תשלומים של כ-{formatMoney(Math.floor(amount / payments))}</div>
        ) : null}
      </Field>

      {needsCategory && (
        <Field label="קטגוריה">
          {catSections.map((section) => (
            <div key={section.key} style={{ marginBottom: section.group ? 10 : 6 }}>
              {section.group && (
                <div className="small muted" style={{ margin: '4px 2px' }}>
                  {section.group.icon} {section.group.name}
                </div>
              )}
              <div className="chips">
                {section.cats.map((c) => (
                  <button key={c.id} type="button" className={`chip ${c.id === categoryId ? 'on' : ''}`} onClick={() => setCategoryId(c.id)}>
                    <span className="ci">{c.icon}</span>
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Field>
      )}

      {type === 'saving' && (
        <Field label="לאיזה חיסכון">
          {savings.length ? (
            <select className="input" value={savingsId} onChange={(e) => setSavingsId(e.target.value)}>
              <option value="">בחר...</option>
              {savings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.type} · {s.provider}
                  {s.name ? ` · ${s.name}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <p className="small muted">עדיין אין חסכונות. צור אחד במסך "תיקים" ואז חזור לכאן.</p>
          )}
        </Field>
      )}

      {type === 'debt' && (
        <Field label="איזה חוב">
          {debts.length ? (
            <select className="input" value={debtId} onChange={(e) => setDebtId(e.target.value)}>
              <option value="">בחר...</option>
              {debts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="small muted">עדיין אין חובות. הוסף חוב במסך "תיקים" ואז חזור לכאן.</p>
          )}
        </Field>
      )}

      <div className="row2">
        <Field label="תיאור">
          <input className="input" value={description} placeholder="למשל: שופרסל" onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={repeat === 'installments' ? 'תאריך תשלום ראשון' : repeat === 'once' ? 'תאריך' : 'מתחיל מ-'}>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      {!existing && type !== 'transfer' && (
        <Field label="חוזר?">
          <Segmented
            value={repeat}
            onChange={setRepeat}
            options={[
              { value: 'once', label: 'פעם אחת' },
              ...(type === 'expense' ? [{ value: 'installments' as Repeat, label: 'תשלומים' }] : []),
              { value: 'monthly', label: 'כל חודש' },
              { value: 'yearly', label: 'כל שנה' },
            ]}
          />
          {repeat === 'installments' && (
            <div className="row2 mt">
              <span className="field-label" style={{ alignSelf: 'center' }}>מספר תשלומים</span>
              <select className="input" value={payments} onChange={(e) => setPayments(Number(e.target.value))}>
                {Array.from({ length: 35 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          )}
          {(repeat === 'monthly' || repeat === 'yearly') && (
            <p className="small muted">
              יתווסף לבד {repeat === 'monthly' ? 'כל חודש' : 'כל שנה'} באותו תאריך. אפשר לעצור או לשנות סכום בהגדרות ← הוצאות קבועות.
            </p>
          )}
        </Field>
      )}

      {existing?.installment && (
        <p className="small muted">
          תשלום {existing.installment.index} מתוך {existing.installment.total}
        </p>
      )}
      {existing?.recurringId && <p className="small muted">זו תנועה קבועה. כדי לשנות את כל החודשים הבאים, היכנס להגדרות ← הוצאות קבועות.</p>}

      <Field label="הערה (לא חובה)">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      {error && <p className="neg small">{error}</p>}
      <button className="btn" onClick={save}>
        שמור
      </button>

      {existing && (
        <div className="btn-row">
          <ConfirmButton label="מחק" onConfirm={async () => { await deleteTransaction(existing.id); onClose(); }} />
          {existing.groupId && (
            <ConfirmButton label="מחק את כל התשלומים" onConfirm={async () => { await deleteGroup(existing.groupId!); onClose(); }} />
          )}
        </div>
      )}
    </Sheet>
  );
}
