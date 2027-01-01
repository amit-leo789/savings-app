import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting, newId, setSetting } from '../lib/db';
import { debtRemaining, happened, netWorth, savingsDeposited, savingsValue } from '../lib/calc';
import { longDate, today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { PROVIDERS, SAVINGS_TYPES } from '../lib/defaults';
import { addTransaction, deleteTransaction } from '../lib/ops';
import { useToday } from '../lib/useToday';
import type { Debt, SavingsItem } from '../lib/types';
import { ConfirmButton, Empty, Field, Money, MoneyInput, Segmented, Sheet } from '../components/ui';

interface Checking {
  amount: number;
  date: string;
}

export function Folders() {
  const savings = useLiveQuery(() => db.savings.toArray(), []) ?? [];
  const now = useToday();
  const moves = happened(useLiveQuery(() => db.savingsMoves.toArray(), []) ?? [], now);
  const debts = useLiveQuery(() => db.debts.toArray(), []) ?? [];
  const payments = happened(useLiveQuery(() => db.debtPayments.toArray(), []) ?? [], now);
  const checking = useLiveQuery(() => getSetting<Checking | null>('checking', null), []);

  const [groupBy, setGroupBy] = useState<'type' | 'provider'>('type');
  const [openSaving, setOpenSaving] = useState<SavingsItem | 'new' | null>(null);
  const [openDebt, setOpenDebt] = useState<Debt | 'new' | null>(null);
  const [editChecking, setEditChecking] = useState(false);

  const nw = netWorth(checking?.amount ?? 0, savings, moves, debts, payments);

  const groups = new Map<string, SavingsItem[]>();
  for (const s of savings) {
    const key = groupBy === 'type' ? s.type : s.provider;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const sortedGroups = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'he'));

  const openDebts = debts.filter((d) => !d.closed);
  const closedDebts = debts.filter((d) => d.closed);

  return (
    <>
      <div className="topbar">
        <h1>תיקים</h1>
      </div>

      <div className="card hero">
        <div className="label">החסכונות וההשקעות שלי</div>
        <div className="big ltr" style={{ textAlign: 'right' }}>{formatMoney(nw.savings)}</div>
        <div className="hero-grid">
          <div>
            <span>עו"ש</span>
            <b className="ltr">{formatMoney(nw.checking)}</b>
          </div>
          <div>
            <span>חובות שנשארו</span>
            <b className="ltr">{formatMoney(nw.owe)}</b>
          </div>
          {nw.owed > 0 && (
            <div>
              <span>חייבים לי</span>
              <b className="ltr">{formatMoney(nw.owed)}</b>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <h2>
          🏦 עו"ש
          <button className="link-btn" onClick={() => setEditChecking(true)}>
            עדכן יתרה
          </button>
        </h2>
        {checking ? (
          <div className="kv">
            <span className="muted">יתרה נכון ל-{longDate(checking.date)}</span>
            <b>{formatMoney(checking.amount)}</b>
          </div>
        ) : (
          <p className="small muted">הכנס את היתרה שלך בבנק (אפשר גם במינוס) כדי לראות כאן כמה יש לך בעו"ש.</p>
        )}
      </div>

      <div className="card">
        <h2>
          📈 השקעות וחסכונות
          <button className="link-btn" onClick={() => setOpenSaving('new')}>
            + הוסף
          </button>
        </h2>
        {savings.length > 0 && (
          <Segmented
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { value: 'type', label: 'לפי סוג' },
              { value: 'provider', label: 'לפי בית השקעות' },
            ]}
          />
        )}
        {savings.length === 0 ? (
          <Empty icon="🌱">
            עוד אין חסכונות.
            <br />
            הוסף קרן השתלמות, פנסיה, תיק מניות וכו'.
          </Empty>
        ) : (
          sortedGroups.map(([group, items]) => (
            <div key={group}>
              <div className="group-head">
                {group}
                <span>{formatMoney(items.reduce((s, i) => s + savingsValue(i, moves), 0))}</span>
              </div>
              <ul className="list">
                {items.map((i) => (
                  <li key={i.id}>
                    <button className="row" onClick={() => setOpenSaving(i)}>
                      <span className="main">
                        <div className="title">
                          {groupBy === 'type' ? i.provider : i.type}
                          {i.name ? ` · ${i.name}` : ''}
                        </div>
                        <div className="sub">
                          הופקד {formatMoney(savingsDeposited(i, moves))}
                          {i.manualValueDate && <span className="tag">שווי עודכן {longDate(i.manualValueDate)}</span>}
                        </div>
                      </span>
                      <Money value={savingsValue(i, moves)} className="amt saving" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>
          📉 חובות
          <button className="link-btn" onClick={() => setOpenDebt('new')}>
            + הוסף
          </button>
        </h2>
        {debts.length === 0 ? (
          <Empty icon="✅">אין חובות רשומים. הלוואה, משכנתא, או כסף שמישהו חייב לך, הכל נכנס לכאן.</Empty>
        ) : (
          <ul className="list">
            {[...openDebts, ...closedDebts].map((d) => {
              const remaining = debtRemaining(d, payments);
              const paidPct = d.originalAmount ? Math.min(100, Math.round(((d.originalAmount - remaining) / d.originalAmount) * 100)) : 0;
              return (
                <li key={d.id}>
                  <button className="row" onClick={() => setOpenDebt(d)} style={{ opacity: d.closed ? 0.5 : 1 }}>
                    <span className="main">
                      <div className="title">{d.name}</div>
                      <div className="sub">
                        <span className={`tag ${d.direction === 'owe' ? 'orange' : 'blue'}`}>{d.direction === 'owe' ? 'אני חייב' : 'חייבים לי'}</span>
                        {d.counterparty && <span>{d.counterparty}</span>}
                        {d.closed && <span className="tag">סגור</span>}
                      </div>
                      <div className="bar">
                        <i style={{ width: `${paidPct}%`, background: d.direction === 'owe' ? 'var(--debt)' : 'var(--saving)' }} />
                      </div>
                      <div className="sub">שולם {paidPct}%</div>
                    </span>
                    <Money value={remaining} className="amt debt" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {openSaving && <SavingsSheet item={openSaving === 'new' ? undefined : openSaving} onClose={() => setOpenSaving(null)} />}
      {openDebt && <DebtSheet debt={openDebt === 'new' ? undefined : openDebt} onClose={() => setOpenDebt(null)} />}
      {editChecking && <CheckingSheet current={checking ?? null} onClose={() => setEditChecking(false)} />}
    </>
  );
}

function CheckingSheet({ current, onClose }: { current: Checking | null; onClose: () => void }) {
  const [amount, setAmount] = useState<number | null>(current ? Math.abs(current.amount) : null);
  const [minus, setMinus] = useState(current ? current.amount < 0 : false);
  return (
    <Sheet title='יתרת עו"ש' onClose={onClose}>
      <Field label="כמה יש בחשבון עכשיו (₪)">
        <MoneyInput value={amount} onChange={setAmount} big autoFocus />
      </Field>
      <div className="field">
        <Segmented
          value={minus ? 'minus' : 'plus'}
          onChange={(v) => setMinus(v === 'minus')}
          options={[
            { value: 'plus', label: 'בפלוס' },
            { value: 'minus', label: 'במינוס' },
          ]}
        />
      </div>
      <button
        className="btn"
        onClick={async () => {
          await setSetting('checking', { amount: (minus ? -1 : 1) * (amount ?? 0), date: today() });
          onClose();
        }}
      >
        שמור
      </button>
    </Sheet>
  );
}

function SavingsSheet({ item, onClose }: { item?: SavingsItem; onClose: () => void }) {
  const moves = useLiveQuery(() => (item ? db.savingsMoves.where('savingsId').equals(item.id).reverse().sortBy('date') : []), [item?.id]) ?? [];
  const [type, setType] = useState(item?.type ?? '');
  const [provider, setProvider] = useState(item?.provider ?? '');
  const [name, setName] = useState(item?.name ?? '');
  const [initial, setInitial] = useState<number | null>(null);
  const [value, setValue] = useState<number | null>(item?.manualValue ?? null);
  const [moveAmount, setMoveAmount] = useState<number | null>(null);
  const [moveDir, setMoveDir] = useState<'in' | 'out'>('in');
  const [moveDate, setMoveDate] = useState(today());
  const [error, setError] = useState('');

  async function saveItem() {
    if (!type.trim() || !provider.trim()) return setError('צריך סוג ובית השקעות');
    if (item) {
      await db.savings.update(item.id, { type: type.trim(), provider: provider.trim(), name: name.trim() || undefined });
      onClose();
    } else {
      const id = newId();
      await db.savings.add({ id, type: type.trim(), provider: provider.trim(), name: name.trim() || undefined, createdAt: Date.now() });
      if (initial) await db.savingsMoves.add({ id: newId(), savingsId: id, date: today(), amount: initial, note: 'סכום פתיחה' });
      onClose();
    }
  }

  return (
    <Sheet title={item ? `${item.type} · ${item.provider}` : 'חיסכון חדש'} onClose={onClose}>
      <datalist id="sav-types">
        {SAVINGS_TYPES.map((t) => <option key={t} value={t} />)}
      </datalist>
      <datalist id="providers">
        {PROVIDERS.map((t) => <option key={t} value={t} />)}
      </datalist>
      <div className="row2">
        <Field label="סוג">
          <input className="input" list="sav-types" value={type} placeholder="קרן השתלמות" onChange={(e) => setType(e.target.value)} />
        </Field>
        <Field label="בית השקעות / חברה">
          <input className="input" list="providers" value={provider} placeholder="שם החברה" onChange={(e) => setProvider(e.target.value)} />
        </Field>
      </div>
      <Field label="שם או מסלול (לא חובה)">
        <input className="input" value={name} placeholder='למשל: מסלול S&P 500' onChange={(e) => setName(e.target.value)} />
      </Field>
      {!item && (
        <Field label="כמה יש בו היום (₪, לא חובה)">
          <MoneyInput value={initial} onChange={setInitial} />
        </Field>
      )}
      {error && <p className="neg small">{error}</p>}
      <button className="btn" onClick={saveItem}>
        {item ? 'שמור שינויים' : 'צור חיסכון'}
      </button>

      {item && (
        <>
          <div className="card mt" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
            <h2>הפקדה או משיכה</h2>
            <div className="field">
              <Segmented
                value={moveDir}
                onChange={setMoveDir}
                options={[
                  { value: 'in', label: 'הפקדה' },
                  { value: 'out', label: 'משיכה' },
                ]}
              />
            </div>
            <div className="row2">
              <MoneyInput value={moveAmount} onChange={setMoveAmount} placeholder="סכום" />
              <input className="input" type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} />
            </div>
            <p className="small muted">הפקדה מהעו"ש? עדיף להוסיף אותה מהמסך הראשי כ"לחיסכון", ככה היא תופיע גם בסיכום החודשי. כאן מוסיפים הפקדות שלא עוברות בעו"ש, כמו הפקדה מהמשכורת.</p>
            <button
              className="btn secondary"
              disabled={!moveAmount}
              onClick={async () => {
                if (!moveAmount) return;
                await db.savingsMoves.add({ id: newId(), savingsId: item.id, date: moveDate, amount: moveDir === 'in' ? moveAmount : -moveAmount });
                setMoveAmount(null);
              }}
            >
              הוסף
            </button>
          </div>

          <div className="card" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
            <h2>
              שווי עדכני (ידני, לא חובה)
              {item.manualValueDate && <small>עודכן {longDate(item.manualValueDate)}</small>}
            </h2>
            <p className="small muted">אם תרצה, הכנס את השווי מהדוח של הקרן. אם לא תכניס, השווי הוא פשוט סך כל ההפקדות.</p>
            <div className="btn-row">
              <MoneyInput value={value} onChange={setValue} placeholder="שווי היום" />
              <button
                className="btn small"
                onClick={async () => {
                  await db.savings.update(item.id, value != null ? { manualValue: value, manualValueDate: today() } : { manualValue: undefined, manualValueDate: undefined });
                }}
              >
                {value != null ? 'עדכן' : 'נקה'}
              </button>
            </div>
          </div>

          <h2 className="mt" style={{ fontSize: 16 }}>היסטוריה</h2>
          {moves.length === 0 ? (
            <p className="small muted">אין הפקדות עדיין.</p>
          ) : (
            moves.map((m) => (
              <div className="kv" key={m.id}>
                <span>
                  {longDate(m.date)} <span className="muted small">{m.note}</span>
                </span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <b className={m.amount < 0 ? 'neg' : ''}>{formatMoney(m.amount)}</b>
                  {!m.transactionId && (
                    <button className="link-btn" aria-label="מחק" onClick={() => db.savingsMoves.delete(m.id)}>
                      🗑
                    </button>
                  )}
                </span>
              </div>
            ))
          )}

          <div className="mt">
            <ConfirmButton
              label="מחק את החיסכון"
              confirmLabel="בטוח? כל ההיסטוריה שלו תימחק"
              onConfirm={async () => {
                await db.transaction('rw', [db.savings, db.savingsMoves, db.transactions, db.recurring], async () => {
                  await db.savingsMoves.where('savingsId').equals(item.id).delete();
                  await db.recurring.filter((r) => r.savingsId === item.id).modify({ active: false });
                  await db.transactions.where('savingsId').equals(item.id).modify({ type: 'transfer', savingsId: undefined });
                  await db.savings.delete(item.id);
                });
                onClose();
              }}
            />
          </div>
        </>
      )}
    </Sheet>
  );
}

function DebtSheet({ debt, onClose }: { debt?: Debt; onClose: () => void }) {
  const payments = useLiveQuery(() => (debt ? db.debtPayments.where('debtId').equals(debt.id).reverse().sortBy('date') : []), [debt?.id]) ?? [];
  const [name, setName] = useState(debt?.name ?? '');
  const [direction, setDirection] = useState<Debt['direction']>(debt?.direction ?? 'owe');
  const [counterparty, setCounterparty] = useState(debt?.counterparty ?? '');
  const [original, setOriginal] = useState<number | null>(debt?.originalAmount ?? null);
  const [startDate, setStartDate] = useState(debt?.startDate ?? today());
  const [monthly, setMonthly] = useState<number | null>(debt?.monthlyPayment ?? null);
  const [rate, setRate] = useState(debt?.interestRate != null ? String(debt.interestRate) : '');
  const [endDate, setEndDate] = useState(debt?.endDate ?? '');
  const [balance, setBalance] = useState<number | null>(debt?.manualBalance ?? null);
  const [payAmount, setPayAmount] = useState<number | null>(null);
  const [payDate, setPayDate] = useState(today());
  const [error, setError] = useState('');

  async function save() {
    if (!name.trim() || !original) return setError('צריך שם וסכום');
    const data = {
      name: name.trim(),
      direction,
      counterparty: counterparty.trim() || undefined,
      originalAmount: original,
      startDate,
      monthlyPayment: monthly ?? undefined,
      interestRate: rate ? Number(rate) : undefined,
      endDate: endDate || undefined,
    };
    if (debt) await db.debts.update(debt.id, data);
    else await db.debts.add({ ...data, id: newId(), createdAt: Date.now() });
    onClose();
  }

  return (
    <Sheet title={debt ? debt.name : 'חוב חדש'} onClose={onClose}>
      <div className="field">
        <Segmented
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'owe', label: 'אני חייב' },
            { value: 'owed', label: 'חייבים לי' },
          ]}
        />
      </div>
      <div className="row2">
        <Field label="שם">
          <input className="input" value={name} placeholder="הלוואה לרכב" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={direction === 'owe' ? 'למי' : 'מי'}>
          <input className="input" value={counterparty} placeholder="בנק / אדם" onChange={(e) => setCounterparty(e.target.value)} />
        </Field>
      </div>
      <div className="row2">
        <Field label="סכום מקורי (₪)">
          <MoneyInput value={original} onChange={setOriginal} />
        </Field>
        <Field label="תאריך התחלה">
          <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
      </div>
      <div className="row2">
        <Field label="החזר חודשי (₪)">
          <MoneyInput value={monthly} onChange={setMonthly} placeholder="לא חובה" />
        </Field>
        <Field label="ריבית שנתית %">
          <input className="input ltr" inputMode="decimal" value={rate} placeholder="לא חובה" onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      </div>
      <Field label="תאריך סיום (לא חובה)">
        <input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      </Field>
      {error && <p className="neg small">{error}</p>}
      <button className="btn" onClick={save}>
        {debt ? 'שמור שינויים' : 'הוסף חוב'}
      </button>

      {debt && (
        <>
          <div className="card mt" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
            <h2>רישום תשלום</h2>
            <div className="row2">
              <MoneyInput value={payAmount} onChange={setPayAmount} placeholder="סכום" />
              <input className="input" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </div>
            <p className="small muted">
              {debt.direction === 'owe'
                ? 'התשלום נכנס גם לתנועות של החודש ולסיכום. לתשלום קבוע: במסך הראשי ← + ← "תשלום חוב" ← "כל חודש".'
                : 'כסף שהחזירו לך. הוא מוריד מהחוב אבל לא נספר כהכנסה.'}
            </p>
            <button
              className="btn secondary"
              disabled={!payAmount}
              onClick={async () => {
                if (!payAmount) return;
                if (debt.direction === 'owe') {
                  await addTransaction({ date: payDate, amount: payAmount, type: 'debt', debtId: debt.id, description: `תשלום ${debt.name}`, source: 'manual' });
                } else {
                  await db.debtPayments.add({ id: newId(), debtId: debt.id, date: payDate, amount: payAmount });
                }
                setPayAmount(null);
              }}
            >
              הוסף תשלום
            </button>
          </div>

          <div className="card" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
            <h2>
              יתרה לפי הבנק (לא חובה)
              {debt.manualBalanceDate && <small>עודכן {longDate(debt.manualBalanceDate)}</small>}
            </h2>
            <p className="small muted">בגלל ריבית, היתרה האמיתית יכולה להיות שונה. אם תכניס כאן את היתרה מהבנק, היא תשמש לחישוב.</p>
            <div className="btn-row">
              <MoneyInput value={balance} onChange={setBalance} placeholder="יתרה היום" />
              <button
                className="btn small"
                onClick={() =>
                  db.debts.update(debt.id, balance != null ? { manualBalance: balance, manualBalanceDate: today() } : { manualBalance: undefined, manualBalanceDate: undefined })
                }
              >
                {balance != null ? 'עדכן' : 'נקה'}
              </button>
            </div>
          </div>

          <h2 className="mt" style={{ fontSize: 16 }}>תשלומים</h2>
          {payments.length === 0 ? (
            <p className="small muted">אין תשלומים עדיין.</p>
          ) : (
            payments.map((p) => (
              <div className="kv" key={p.id}>
                <span>{longDate(p.date)}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <b>{formatMoney(p.amount)}</b>
                  <button
                    className="link-btn"
                    aria-label="מחק"
                    onClick={() => (p.transactionId ? deleteTransaction(p.transactionId) : db.debtPayments.delete(p.id))}
                  >
                    🗑
                  </button>
                </span>
              </div>
            ))
          )}

          <div className="btn-row mt">
            <button className="btn secondary" onClick={async () => { await db.debts.update(debt.id, { closed: !debt.closed }); onClose(); }}>
              {debt.closed ? 'פתח מחדש' : 'סמן כסגור'}
            </button>
            <ConfirmButton
              label="מחק"
              onConfirm={async () => {
                await db.transaction('rw', [db.debts, db.debtPayments, db.transactions, db.recurring], async () => {
                  await db.debtPayments.where('debtId').equals(debt.id).delete();
                  await db.recurring.filter((r) => r.debtId === debt.id).modify({ active: false });
                  await db.transactions.where('debtId').equals(debt.id).modify({ type: 'expense', debtId: undefined });
                  await db.debts.delete(debt.id);
                });
                onClose();
              }}
            />
          </div>
        </>
      )}
    </Sheet>
  );
}
