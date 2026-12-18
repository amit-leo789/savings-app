import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting, newId, setSetting } from '../lib/db';
import { longDate } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { downloadBackup, exportExcel, restoreBackup } from '../lib/backup';
import { stopRecurring, updateRecurring } from '../lib/ops';
import type { Category, CategoryGroup, Recurring } from '../lib/types';
import { guessIcon } from '../lib/importer';
import { useDebtAsExpense } from '../lib/useSettings';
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
  const importedCount = useLiveQuery(() => db.transactions.filter((t) => t.source === 'import').count(), []) ?? 0;
  const debtAsExpense = useDebtAsExpense();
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
        <h2>חישובים</h2>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            checked={debtAsExpense}
            onChange={(e) => setSetting('debtAsExpense', e.target.checked)}
            style={{ width: 20, height: 20, flexShrink: 0, marginTop: 2 }}
          />
          <span>
            <b>לספור תשלומי חובות כהוצאה</b>
            <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
              כשזה מסומן, כל תשלום חוב נכנס לסך ההוצאות בעמוד הראשי ובסיכום, ומופיע ב"לאן הלך הכסף" כ"תשלומי חובות".
            </span>
          </span>
        </label>
      </div>

      <div className="card">
        <h2>ייבוא וייצוא</h2>
        <div className="btn-row" style={{ flexDirection: 'column' }}>
          <button className="btn secondary" onClick={onImport}>📥 ייבוא אקסל מהבנק / מהאשראי</button>
          <button className="btn secondary" onClick={() => exportExcel()}>📤 ייצוא הכל לאקסל</button>
        </div>
        {importedCount > 0 && (
          <div className="mt">
            <ConfirmButton
              label={`🗑 מחיקת כל ${importedCount} התנועות שיובאו מקובץ`}
              confirmLabel="בטוח? רק תנועות שיובאו יימחקו, מה שהכנסת ידנית נשאר"
              onConfirm={async () => {
                const ids = await db.transactions.filter((t) => t.source === 'import').primaryKeys();
                await db.transactions.bulkDelete(ids);
                setMsg(`נמחקו ${ids.length} תנועות שיובאו. אפשר לייבא מחדש.`);
              }}
            />
          </div>
        )}
      </div>

      <div className="card">
        <h2>
          גיבוי
          <small>{lastBackup ? `אחרון: ${longDate(lastBackup)}` : 'עוד לא גיבית'}</small>
        </h2>
        <p className="small muted">
          הנתונים שמורים רק בטלפון שלך. כדאי לגבות פעם בשבוע לקובץ (למשל ל-iCloud Drive), ואם תחליף טלפון פשוט תשחזר ממנו.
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
  const groups = useLiveQuery(() => db.groups.orderBy('order').toArray(), []) ?? [];
  const [kind, setKind] = useState<Category['kind']>('expense');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [editingGroup, setEditingGroup] = useState<CategoryGroup | 'new' | null>(null);
  const [bulk, setBulk] = useState(false);
  const list = categories.filter((c) => c.kind === kind);
  const kindGroups = groups.filter((g) => g.kind === kind);
  const groupById = new Map(groups.map((g) => [g.id, g]));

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
  if (editingGroup) {
    return <GroupEditor group={editingGroup === 'new' ? undefined : editingGroup} kind={kind} onClose={() => setEditingGroup(null)} />;
  }
  if (bulk) return <BulkCategories kind={kind} onClose={() => setBulk(false)} />;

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

      <div className="card" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
        <h2>
          קטגוריות מסכמות
          <button className="link-btn" onClick={() => setEditingGroup('new')}>
            + חדשה
          </button>
        </h2>
        {kindGroups.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>
            מאחדות כמה קטגוריות תחת שם אחד. למשל "חשבונות" = חשמל + מים + ארנונה. ככה בסיכום רואים גם את הכללי וגם את הפירוט.
          </p>
        ) : (
          <ul className="list">
            {kindGroups.map((g) => {
              const inside = list.filter((c) => c.groupId === g.id);
              return (
                <li key={g.id}>
                  <button className="row" onClick={() => setEditingGroup(g)}>
                    <span className="ico" style={{ background: '#fff' }}>{g.icon}</span>
                    <span className="main">
                      <div className="title">{g.name}</div>
                      <div className="sub">{inside.length ? inside.map((c) => c.name).join(' · ') : 'ריקה, לחץ כדי לבחור קטגוריות'}</div>
                    </span>
                    <span className="muted">‹</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ul className="list">
        {list.map((c, i) => (
          <li key={c.id} style={{ display: 'flex', alignItems: 'center' }}>
            <button className="row" onClick={() => setEditing(c)}>
              <span className="ico">{c.icon}</span>
              <span className="main">
                <div className="title">{c.name}</div>
                {c.groupId && groupById.get(c.groupId) && (
                  <div className="sub">
                    <span className="tag">{groupById.get(c.groupId)!.icon} {groupById.get(c.groupId)!.name}</span>
                  </div>
                )}
              </span>
            </button>
            <button className="link-btn" aria-label="למעלה" disabled={i === 0} onClick={() => move(c, -1)}>▲</button>
            <button className="link-btn" aria-label="למטה" disabled={i === list.length - 1} onClick={() => move(c, 1)}>▼</button>
          </li>
        ))}
      </ul>
      <div className="btn-row mt">
        <button className="btn" onClick={() => setEditing('new')}>
          + קטגוריה חדשה
        </button>
        <button className="btn secondary" onClick={() => setBulk(true)}>
          + כמה בבת אחת
        </button>
      </div>
    </Sheet>
  );
}

function GroupEditor({ group, kind, onClose }: { group?: CategoryGroup; kind: Category['kind']; onClose: () => void }) {
  const categories = useLiveQuery(() => db.categories.where('kind').equals(kind).sortBy('order'), [kind]) ?? [];
  const groups = useLiveQuery(() => db.groups.toArray(), []) ?? [];
  const [name, setName] = useState(group?.name ?? '');
  const [icon, setIcon] = useState(group?.icon ?? '🗂️');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  // Until the user touches a checkbox, the selection is whatever is in the group now.
  const selected = picked ?? new Set(categories.filter((c) => group && c.groupId === group.id).map((c) => c.id));

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function save() {
    if (!name.trim()) return;
    const id = group?.id ?? newId();
    await db.transaction('rw', db.groups, db.categories, async () => {
      if (group) await db.groups.update(id, { name: name.trim(), icon });
      else {
        const last = await db.groups.orderBy('order').last();
        await db.groups.add({ id, name: name.trim(), icon, kind, order: (last?.order ?? 0) + 1 });
      }
      for (const c of categories) {
        if (selected.has(c.id) && c.groupId !== id) await db.categories.update(c.id, { groupId: id });
        if (!selected.has(c.id) && c.groupId === id) await db.categories.update(c.id, { groupId: undefined });
      }
    });
    onClose();
  }

  return (
    <Sheet title={group ? 'עריכת קטגוריה מסכמת' : 'קטגוריה מסכמת חדשה'} onClose={onClose}>
      <Field label="שם">
        <input className="input" value={name} placeholder="למשל: חשבונות" autoFocus={!group} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="אילו קטגוריות נכנסות לכאן">
        {categories.length === 0 && <p className="small muted">אין עדיין קטגוריות.</p>}
        <ul className="list">
          {categories.map((c) => {
            const other = c.groupId && c.groupId !== group?.id ? groupById.get(c.groupId) : undefined;
            return (
              <li key={c.id}>
                <label className="row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} style={{ width: 20, height: 20 }} />
                  <span className="ico">{c.icon}</span>
                  <span className="main">
                    <div className="title">{c.name}</div>
                    {other && <div className="sub">כרגע ב{other.name}, סימון יעביר אותה לכאן</div>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </Field>
      <Field label="אייקון">
        <IconPicker value={icon} onChange={setIcon} />
      </Field>
      <button className="btn" onClick={save} disabled={!name.trim()}>
        שמור
      </button>
      {group && (
        <div className="mt">
          <ConfirmButton
            label="מחק את הקטגוריה המסכמת"
            confirmLabel="בטוח? הקטגוריות שבתוכה יישארו, רק לא מקובצות"
            onConfirm={async () => {
              await db.transaction('rw', db.groups, db.categories, async () => {
                await db.categories.where('groupId').equals(group.id).modify({ groupId: undefined });
                await db.groups.delete(group.id);
              });
              onClose();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}

/** Adds many categories at once: one per line, an emoji at the start is used as the icon. */
function BulkCategories({ kind, onClose }: { kind: Category['kind']; onClose: () => void }) {
  const groups = useLiveQuery(() => db.groups.where('kind').equals(kind).sortBy('order'), [kind]) ?? [];
  const [text, setText] = useState('');
  const [groupId, setGroupId] = useState('');
  const [msg, setMsg] = useState('');

  async function save() {
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const existing = await db.categories.where('kind').equals(kind).toArray();
    const names = new Set(existing.map((c) => c.name));
    let order = Math.max(0, ...existing.map((c) => c.order)) + 1;
    let added = 0;
    for (const line of lines) {
      const m = line.match(/^(\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*)\s*(.+)$/u);
      const icon = m ? m[1] : guessIcon(line);
      const name = (m ? m[2] : line).trim();
      if (!name || names.has(name)) continue;
      await db.categories.add({ id: newId(), name, icon, kind, order: order++, groupId: groupId || undefined });
      names.add(name);
      added++;
    }
    setMsg(added ? `נוספו ${added} קטגוריות ✓` : 'לא נוספו קטגוריות (אולי כולן כבר קיימות)');
    if (added) setText('');
  }

  return (
    <Sheet title="כמה קטגוריות בבת אחת" onClose={onClose}>
      <p className="small muted">שורה לכל קטגוריה. אפשר לשים אימוג׳י בהתחלה, למשל "💡 חשמל".</p>
      <textarea className="input" rows={8} value={text} placeholder={'💡 חשמל\n💧 מים\n🏛️ ארנונה'} onChange={(e) => setText(e.target.value)} />
      {groups.length > 0 && (
        <Field label="להכניס לקטגוריה מסכמת (לא חובה)">
          <select className="input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">בלי</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.icon} {g.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <button className="btn mt" onClick={save} disabled={!text.trim()}>
        הוסף
      </button>
      {msg && <p className="small center">{msg}</p>}
    </Sheet>
  );
}

function CategoryEditor({ category, kind, onClose }: { category?: Category; kind: Category['kind']; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? '📦');
  const [groupId, setGroupId] = useState(category?.groupId ?? '');
  const groups = useLiveQuery(() => db.groups.where('kind').equals(category?.kind ?? kind).sortBy('order'), [kind]) ?? [];
  const used = useLiveQuery(() => (category ? db.transactions.where('categoryId').equals(category.id).count() : 0), [category?.id]) ?? 0;

  async function save() {
    if (!name.trim()) return;
    if (category) await db.categories.update(category.id, { name: name.trim(), icon, groupId: groupId || undefined });
    else {
      const last = await db.categories.orderBy('order').last();
      await db.categories.add({ id: newId(), name: name.trim(), icon, kind, order: (last?.order ?? 0) + 1, groupId: groupId || undefined });
    }
    onClose();
  }

  return (
    <Sheet title={category ? 'עריכת קטגוריה' : 'קטגוריה חדשה'} onClose={onClose}>
      <Field label="שם">
        <input className="input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </Field>
      {groups.length > 0 && (
        <Field label="קטגוריה מסכמת">
          <select className="input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">בלי</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.icon} {g.name}
              </option>
            ))}
          </select>
        </Field>
      )}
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
