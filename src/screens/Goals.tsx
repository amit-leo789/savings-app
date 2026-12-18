import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../lib/db';
import { goalTotal } from '../lib/calc';
import { longDate, today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import type { Goal } from '../lib/types';
import { ConfirmButton, Empty, Field, IconPicker, MoneyInput, Segmented, Sheet } from '../components/ui';

export function Goals() {
  const goals = useLiveQuery(() => db.goals.toArray().then((g) => g.sort((a, b) => a.createdAt - b.createdAt)), []) ?? [];
  const entries = useLiveQuery(() => db.goalEntries.toArray(), []) ?? [];
  const [open, setOpen] = useState<Goal | 'new' | null>(null);

  const total = goals.reduce((s, g) => s + goalTotal(g.id, entries), 0);

  return (
    <>
      <div className="topbar">
        <h1>יעדים</h1>
        <button className="icon-btn" aria-label="יעד חדש" onClick={() => setOpen('new')}>
          ＋
        </button>
      </div>
      <p className="small muted" style={{ margin: '-6px 4px 12px' }}>
        מחברת נפרדת: מה ששמת בצד לכל יעד. לא משפיע על שום חישוב אחר באפליקציה.
      </p>

      {goals.length === 0 ? (
        <div className="card">
          <Empty icon="🎯">
            עוד אין יעדים.
            <br />
            למשל: "טיול ליפן", "דירה", "רכב חדש".
            <div className="mt">
              <button className="btn small" onClick={() => setOpen('new')}>
                + יעד ראשון
              </button>
            </div>
          </Empty>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="kv">
              <span>סה"כ בכל היעדים</span>
              <b>{formatMoney(total)}</b>
            </div>
          </div>
          {goals.map((g) => {
            const sum = goalTotal(g.id, entries);
            const pct = g.target ? Math.min(100, Math.round((sum / g.target) * 100)) : null;
            return (
              <button key={g.id} className="card row" style={{ display: 'flex', borderBottom: 0 }} onClick={() => setOpen(g)}>
                <span className="ico">{g.icon}</span>
                <span className="main">
                  <div className="title">{g.name}</div>
                  {pct != null ? (
                    <>
                      <div className="bar">
                        <i style={{ width: `${pct}%`, background: 'var(--gold)' }} />
                      </div>
                      <div className="sub">
                        {pct}% מתוך {formatMoney(g.target!)}
                      </div>
                    </>
                  ) : (
                    <div className="sub">בלי סכום יעד</div>
                  )}
                </span>
                <b className="ltr">{formatMoney(sum)}</b>
              </button>
            );
          })}
        </>
      )}

      {open && <GoalSheet goal={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function GoalSheet({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const entries = useLiveQuery(() => (goal ? db.goalEntries.where('goalId').equals(goal.id).reverse().sortBy('date') : []), [goal?.id]) ?? [];
  const [name, setName] = useState(goal?.name ?? '');
  const [icon, setIcon] = useState(goal?.icon ?? '🎯');
  const [target, setTarget] = useState<number | null>(goal?.target ?? null);
  const [amount, setAmount] = useState<number | null>(null);
  const [dir, setDir] = useState<'in' | 'out'>('in');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const sum = entries.reduce((s, e) => s + e.amount, 0);

  async function saveGoal() {
    if (!name.trim()) return;
    if (goal) await db.goals.update(goal.id, { name: name.trim(), icon, target: target ?? undefined });
    else await db.goals.add({ id: newId(), name: name.trim(), icon, target: target ?? undefined, createdAt: Date.now() });
    onClose();
  }

  return (
    <Sheet title={goal ? `${goal.icon} ${goal.name}` : 'יעד חדש'} onClose={onClose}>
      {goal && (
        <>
          <div className="card hero">
            <div className="label">נאסף עד עכשיו</div>
            <div className="big ltr" style={{ textAlign: 'right', marginBottom: 0 }}>{formatMoney(sum)}</div>
            {goal.target ? <div className="label">חסר עוד {formatMoney(Math.max(0, goal.target - sum))}</div> : null}
          </div>
          <div className="field">
            <Segmented
              value={dir}
              onChange={setDir}
              options={[
                { value: 'in', label: 'שמתי בצד' },
                { value: 'out', label: 'הוצאתי מזה' },
              ]}
            />
          </div>
          <div className="row2">
            <MoneyInput value={amount} onChange={setAmount} placeholder="סכום" />
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <input className="input mt" value={note} placeholder="הערה (לא חובה)" onChange={(e) => setNote(e.target.value)} />
          <button
            className="btn mt"
            disabled={!amount}
            onClick={async () => {
              if (!amount) return;
              await db.goalEntries.add({ id: newId(), goalId: goal.id, date, amount: dir === 'in' ? amount : -amount, note: note.trim() || undefined });
              setAmount(null);
              setNote('');
            }}
          >
            הוסף
          </button>

          <h2 className="mt" style={{ fontSize: 16 }}>היסטוריה</h2>
          {entries.length === 0 ? (
            <p className="small muted">עוד לא שמת כסף ליעד הזה.</p>
          ) : (
            entries.map((e) => (
              <div className="kv" key={e.id}>
                <span>
                  {longDate(e.date)} <span className="muted small">{e.note}</span>
                </span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <b className={e.amount < 0 ? 'neg' : 'pos'}>{formatMoney(e.amount)}</b>
                  <button className="link-btn" aria-label="מחק" onClick={() => db.goalEntries.delete(e.id)}>
                    🗑
                  </button>
                </span>
              </div>
            ))
          )}
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '18px 0' }} />
        </>
      )}

      <Field label="שם היעד">
        <input className="input" value={name} placeholder="טיול ליפן" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="סכום יעד (₪, לא חובה)">
        <MoneyInput value={target} onChange={setTarget} />
      </Field>
      <Field label="אייקון">
        <IconPicker value={icon} onChange={setIcon} />
      </Field>
      <button className={`btn ${goal ? 'secondary' : ''}`} onClick={saveGoal} disabled={!name.trim()}>
        {goal ? 'שמור שינויים ביעד' : 'צור יעד'}
      </button>
      {goal && (
        <div className="mt">
          <ConfirmButton
            label="מחק יעד"
            onConfirm={async () => {
              await db.goalEntries.where('goalId').equals(goal.id).delete();
              await db.goals.delete(goal.id);
              onClose();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
