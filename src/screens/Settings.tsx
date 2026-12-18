import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting, newId } from '../lib/db';
import { longDate } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { downloadBackup, exportExcel, restoreBackup } from '../lib/backup';
import { stopRecurring, updateRecurring } from '../lib/ops';
import type { Category, Recurring } from '../lib/types';
import { ConfirmButton, Field, IconPicker, MoneyInput, Segmented, Sheet } from '../components/ui';

type Panel = 'categories' | 'recurring' | 'rules' | null;

export function Settings({ onImport }: { onImport: () => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const lastBackup = useLiveQuery(() => getSetting<string | null>('lastBackup', null), []);
  const counts = useLiveQuery(async () => ({
    categories: await db.categories.count(),
    recurring: await db.recurring.filter((r) => r.active).count(),
    rules: await db.rules.count(),
  }), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  return (
    <>
      <div className="topbar">
        <h1>הגדרות</h1>
      </div>

      <div className="card">
        <ul className="list">
          <MenuRow icon="🏷️" title="הקטגוריות שלי" sub={`${counts?.categories ?? 0} קטגוריות, הכל ניתן לשינוי`} onClick={() => setPanel('categories')} />
          <MenuRow icon="🔁" title="הוצאות והכנסות קבועות" sub={`${counts?.recurring ?? 0} פעילות`} onClick={() => setPanel('recurring')} />
          <MenuRow icon="🧠" title="סיווג אוטומטי" sub={`${counts?.rules ?? 0} חוקים שהאפליקציה למדה מהייבוא`} onClick={() => setPanel('rules')} />
        </ul>
      </div>

      <div className="card">
        <h2>ייבוא וייצוא</h2>
        <div className="btn-row" style={{ flexDirection: 'column' }}>
          <button className="btn secondary" onClick={onImport}>📥 ייבוא אקסל מהבנק / מהאשראי</button>
          <button className="btn secondary" onClick={() => exportExcel()}>📤 ייצוא הכל לאקסל</button>
        </div>
      </div>

      <div className="card">
        <h2>
          גיבוי
          <small>{lastBackup ? `אחרון: ${longDate(lastBackup)}` : 'עוד לא גיבית'}</small>
        </h2>
        <p className="small muted">
          הנתונים שמורים רק באייפון שלך. כדאי לגבות פעם בשבוע לקובץ (למשל ל-iCloud Drive), ואם תחליף טלפון פשוט תשחזר ממנו.
        </p>
        <div className="btn-row">
          <button className="btn" onClick={() => downloadBackup()}>💾 גבה עכשיו</button>
          <button className="btn secondary" onClick={() => fileRef.current?.click()}>♻️ שחזר מגיבוי</button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              await restoreBackup(JSON.parse(await file.text()));
              setMsg('השחזור הצליח ✓');
            } catch (err) {
              setMsg(`השחזור נכשל: ${(err as Error).message}`);
            }
          }}
        />
        {msg && <p className="small">{msg}</p>}
      </div>

      {panel === 'categories' && <CategoriesSheet onClose={() => setPanel(null)} />}
      {panel === 'recurring' && <RecurringSheet onClose={() => setPanel(null)} />}
      {panel === 'rules' && <RulesSheet onClose={() => setPanel(null)} />}
    </>
  );
}

function MenuRow({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <li>
      <button className="row" onClick={onClick}>
        <span className="ico">{icon}</span>
        <span className="main">
          <div className="title">{title}</div>
          <div className="sub">{sub}</div>
        </span>
        <span className="muted">‹</span>
      </button>
    </li>
  );
}

function CategoriesSheet({ onClose }: { onClose: () => void }) {
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? [];
  const [kind, setKind] = useState<Category['kind']>('expense');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const list = categories.filter((c) => c.kind === kind);

  async function move(c: Category, delta: number) {
    const idx = list.findIndex((x) => x.id === c.id);
    const other = list[idx + delta];
    if (!other) return;
    await db.transaction('rw', db.categories, async () => {
      await db.categories.update(c.id, { order: other.order });
      await db.categories.update(other.id, { order: c.order });
    });
  }

  if (editing) {
    return <CategoryEditor category={editing === 'new' ? undefined : editing} kind={kind} onClose={() => setEditing(null)} />;
  }

  return (
    <Sheet title="הקטגוריות שלי" onClose={onClose}>
      <div className="field">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'expense', label: 'הוצאות' },
            { value: 'income', label: 'הכנסות' },
          ]}
        />
      </div>
      <ul className="list">
        {list.map((c, i) => (
          <li key={c.id} style={{ display: 'flex', alignItems: 'center' }}>
            <button className="row" onClick={() => setEditing(c)}>
              <span className="ico">{c.icon}</span>
              <span className="main">
                <div className="title">{c.name}</div>
              </span>
            </button>
            <button className="link-btn" aria-label="למעלה" disabled={i === 0} onClick={() => move(c, -1)}>▲</button>
            <button className="link-btn" aria-label="למטה" disabled={i === list.length - 1} onClick={() => move(c, 1)}>▼</button>
          </li>
        ))}
      </ul>
      <button className="btn mt" onClick={() => setEditing('new')}>
        + קטגוריה חדשה
      </button>
    </Sheet>
  );
}

function CategoryEditor({ category, kind, onClose }: { category?: Category; kind: Category['kind']; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? '📦');
  const used = useLiveQuery(() => (category ? db.transactions.where('categoryId').equals(category.id).count() : 0), [category?.id]) ?? 0;

  async function save() {
    if (!name.trim()) return;
    if (category) await db.categories.update(category.id, { name: name.trim(), icon });
    else {
      const last = await db.categories.orderBy('order').last();
      await db.categories.add({ id: newId(), name: name.trim(), icon, kind, order: (last?.order ?? 0) + 1 });
    }
    onClose();
  }

  return (
    <Sheet title={category ? 'עריכת קטגוריה' : 'קטגוריה חדשה'} onClose={onClose}>
      <Field label="שם">
        <input className="input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="אייקון">
        <IconPicker value={icon} onChange={setIcon} />
      </Field>
      <button className="btn" onClick={save} disabled={!name.trim()}>
        שמור
      </button>
      {category && (
        <div className="mt">
          <ConfirmButton
            label="מחק קטגוריה"
            confirmLabel={used ? `יש ${used} תנועות בקטגוריה. הן יישארו בלי קטגוריה. למחוק?` : 'בטוח? לחץ שוב'}
            onConfirm={async () => {
              await db.transaction('rw', [db.categories, db.transactions, db.rules, db.recurring], async () => {
                await db.transactions.where('categoryId').equals(category.id).modify({ categoryId: undefined });
                await db.recurring.filter((r) => r.categoryId === category.id).modify({ categoryId: undefined });
                await db.rules.filter((r) => r.categoryId === category.id).delete();
                await db.categories.delete(category.id);
              });
              onClose();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}

const TYPE_NAMES: Record<Recurring['type'], string> = { expense: 'הוצאה', income: 'הכנסה', saving: 'לחיסכון', debt: 'תשלום חוב' };

function RecurringSheet({ onClose }: { onClose: () => void }) {
  const items = useLiveQuery(() => db.recurring.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const catById = new Map(categories.map((c) => [c.id, c]));
  const [editing, setEditing] = useState<Recurring | null>(null);
  const active = items.filter((r) => r.active);
  const stopped = items.filter((r) => !r.active);
  const monthlyTotal = active
    .filter((r) => r.type === 'expense')
    .reduce((s, r) => s + (r.frequency === 'monthly' ? r.amount : Math.round(r.amount / 12)), 0);

  if (editing) return <RecurringEditor item={editing} onClose={() => setEditing(null)} />;

  return (
    <Sheet title="קבועות" onClose={onClose}>
      <p className="small muted">
        כדי להוסיף קבועה: לחץ + במסך הראשי ובחר "כל חודש" או "כל שנה". ההוצאות הקבועות שלך עולות בערך {formatMoney(monthlyTotal)} בחודש.
      </p>
      {active.length === 0 && <p className="muted">אין עדיין קבועות.</p>}
      <ul className="list">
        {[...active, ...stopped].map((r) => (
          <li key={r.id}>
            <button className="row" onClick={() => setEditing(r)} style={{ opacity: r.active ? 1 : 0.5 }}>
              <span className="ico">{r.categoryId ? catById.get(r.categoryId)?.icon : '🔁'}</span>
              <span className="main">
                <div className="title">{r.description}</div>
                <div className="sub">
                  {TYPE_NAMES[r.type]} · {r.frequency === 'monthly' ? `כל חודש ב-${Number(r.startDate.slice(8))}` : `כל שנה ב-${Number(r.startDate.slice(8))}.${Number(r.startDate.slice(5, 7))}`}
                  {!r.active && <span className="tag">הופסק</span>}
                </div>
              </span>
              <b className="ltr">{formatMoney(r.amount)}</b>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function RecurringEditor({ item, onClose }: { item: Recurring; onClose: () => void }) {
  const [amount, setAmount] = useState<number | null>(item.amount);
  const [description, setDescription] = useState(item.description);
  return (
    <Sheet title={item.description} onClose={onClose}>
      <Field label="סכום (₪)">
        <MoneyInput value={amount} onChange={setAmount} big />
      </Field>
      <Field label="תיאור">
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <p className="small muted">שינוי חל מהיום והלאה. תנועות מהעבר לא ישתנו.</p>
      {item.active ? (
        <>
          <button
            className="btn"
            disabled={!amount}
            onClick={async () => {
              if (!amount) return;
              await updateRecurring({ ...item, amount, description: description.trim() || item.description });
              onClose();
            }}
          >
            שמור
          </button>
          <div className="mt">
            <ConfirmButton label="הפסק את הקבועה" confirmLabel="בטוח? היא לא תתווסף יותר" onConfirm={async () => { await stopRecurring(item.id); onClose(); }} />
          </div>
        </>
      ) : (
        <>
          <p className="small muted">הופסקה ב-{item.endDate ? longDate(item.endDate) : ''}.</p>
          <ConfirmButton label="מחק מהרשימה" onConfirm={async () => { await db.recurring.delete(item.id); onClose(); }} />
        </>
      )}
    </Sheet>
  );
}

function RulesSheet({ onClose }: { onClose: () => void }) {
  const rules = useLiveQuery(() => db.rules.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const catById = new Map(categories.map((c) => [c.id, c]));
  return (
    <Sheet title="סיווג אוטומטי" onClose={onClose}>
      <p className="small muted">
        כשאתה מייבא קובץ ובוחר קטגוריה לבית עסק, האפליקציה זוכרת את זה ובפעם הבאה מסווגת לבד. כאן אפשר למחוק חוק שגוי.
      </p>
      {rules.length === 0 && <p className="muted">עוד אין חוקים. הם ייווצרו לבד בייבוא הראשון.</p>}
      {rules.map((r) => {
        const c = catById.get(r.categoryId);
        return (
          <div className="kv" key={r.id}>
            <span>
              "{r.pattern}" ← {c ? `${c.icon} ${c.name}` : 'קטגוריה שנמחקה'}
            </span>
            <button className="link-btn" aria-label="מחק" onClick={() => db.rules.delete(r.id)}>
              🗑
            </button>
          </div>
        );
      })}
    </Sheet>
  );
}
