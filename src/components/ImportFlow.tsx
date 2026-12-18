import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../lib/db';
import { DEFAULT_CATEGORIES } from '../lib/defaults';
import { longDate } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { guessIcon, parseRows, parseTextTable, pickSheet, readSpreadsheet, rulePattern, type ColumnMapping, type FileKind, type ImportRow, type Row, type Sheet as TableSheet } from '../lib/importer';
import type { Transaction } from '../lib/types';
import { Field, Segmented, Sheet } from './ui';

type Step = 'pick' | 'map' | 'review' | 'done';

export function ImportFlow({ onClose }: { onClose: () => void }) {
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? [];
  const [kind, setKind] = useState<FileKind>('card');
  const [step, setStep] = useState<Step>('pick');
  const [rows, setRows] = useState<Row[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [items, setItems] = useState<ImportRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  /** "kind|name" of the categories that came from the file, when the file has its own categories. */
  const [fileCategories, setFileCategories] = useState<string[]>([]);
  const [onlyFileCategories, setOnlyFileCategories] = useState(false);
  const [removedCats, setRemovedCats] = useState(0);

  const [pasted, setPasted] = useState('');

  async function onFile(file: File) {
    await load(() => readSpreadsheet(file));
  }

  async function onPaste(text: string) {
    if (!text.trim()) return setError('לא הודבק כלום. העתק את הטקסט ונסה שוב.');
    await load(() => parseTextTable(text));
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      setPasted(text);
      await onPaste(text);
    } catch {
      setError('לא הצלחתי לקרוא מההעתקה. לחץ לחיצה ארוכה בתיבה למטה ובחר "הדבק".');
    }
  }

  async function load(read: () => Promise<TableSheet[]>) {
    setError('');
    setBusy(true);
    try {
      const sheets = await read();
      const { index, mapping: m } = pickSheet(sheets);
      setRows(sheets[index].rows);
      if (m) {
        setMapping(m);
        await buildPreview(sheets[index].rows, m);
      } else {
        setMapping({ headerRow: 0, date: 0, description: 1, amount: 2 });
        setStep('map');
      }
    } catch (e) {
      setError(`לא הצלחתי לקרוא את זה: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function buildPreview(r: Row[], m: ColumnMapping) {
    const rules = await db.rules.toArray();
    const keys = new Set((await db.transactions.where('importKey').above('').keys()) as string[]);
    const parsed = parseRows(r, m, kind, rules, keys);
    if (!parsed.length) {
      setError('לא נמצאו שורות עם תאריך וסכום. בדוק שבחרת את העמודות הנכונות.');
      setStep('map');
      return;
    }
    const names = [
      ...new Set(parsed.filter((p) => p.categoryName && p.type !== 'transfer').map((p) => `${p.type === 'income' ? 'income' : 'expense'}|${p.categoryName}`)),
    ];
    if (names.length) await applyFileCategories(parsed);
    setFileCategories(names);
    setItems(parsed);
    setStep('review');
  }

  /** Uses the file's own categories: matches them by name and creates the ones that are missing. */
  async function applyFileCategories(rows: ImportRow[]) {
    const existing = await db.categories.toArray();
    // Names match even when spaces, quotes or dashes differ ("הוצאות אופניים" = "הוצאות-אופניים").
    const key = (name: string, k: string) => `${k}|${name.replace(/[\s"'׳״\-–]/g, '')}`;
    const byKey = new Map(existing.map((c) => [key(c.name, c.kind), c.id]));
    let order = Math.max(0, ...existing.map((c) => c.order)) + 1;
    for (const row of rows) {
      if (!row.categoryName || row.type === 'transfer') continue;
      const k = row.type === 'income' ? 'income' : 'expense';
      let id = byKey.get(key(row.categoryName, k));
      if (!id) {
        id = newId();
        await db.categories.add({ id, name: row.categoryName, icon: guessIcon(row.categoryName), kind: k, order: order++ });
        byKey.set(key(row.categoryName, k), id);
      }
      row.categoryId = id;
    }
  }

  function update(i: number, patch: Partial<ImportRow>) {
    setItems((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], ...patch };
      // Choosing a category also fills it in for other rows of the same business that have none yet.
      if (patch.categoryId) {
        const pattern = rulePattern(next[i].description);
        next.forEach((row, j) => {
          if (j !== i && !row.categoryId && row.type === next[i].type && rulePattern(row.description) === pattern) {
            next[j] = { ...row, categoryId: patch.categoryId };
          }
        });
      }
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      await saveRows();
    } catch (e) {
      setError(`השמירה נכשלה: ${(e as Error)?.message || String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function saveRows() {
    const chosen = items.filter((r) => r.include);
    const now = Date.now();
    const txs: Transaction[] = chosen.map((r, i) => ({
      id: newId(),
      date: r.date,
      amount: r.amount,
      type: r.type,
      categoryId: r.type === 'transfer' ? undefined : r.categoryId,
      description: r.description,
      note: r.note,
      source: 'import',
      importKey: r.importKey,
      createdAt: now + i,
    }));
    const rules = await db.rules.toArray();
    const byPattern = new Map(rules.map((r) => [r.pattern, r]));
    const ruleUpdates = new Map<string, string>();
    for (const r of chosen) {
      if (!r.categoryId || r.type === 'transfer') continue;
      const pattern = rulePattern(r.description);
      if (pattern.length < 2) continue;
      if (byPattern.get(pattern)?.categoryId !== r.categoryId) ruleUpdates.set(pattern, r.categoryId);
    }
    await db.transaction('rw', db.transactions, db.rules, async () => {
      await db.transactions.bulkAdd(txs);
      for (const [pattern, categoryId] of ruleUpdates) {
        const existing = byPattern.get(pattern);
        if (existing) await db.rules.update(existing.id, { categoryId });
        else await db.rules.add({ id: newId(), pattern, categoryId });
      }
    });
    if (fileCategories.length && onlyFileCategories) {
      // Remove only the app's starter categories that nobody uses. Categories the user made are never touched.
      const keep = new Set(fileCategories);
      const starter = new Set(DEFAULT_CATEGORIES.map((c) => `${c.kind}|${c.name}`));
      const all = await db.categories.toArray();
      let removed = 0;
      for (const c of all) {
        const k = `${c.kind}|${c.name}`;
        if (keep.has(k) || !starter.has(k)) continue;
        const used = (await db.transactions.where('categoryId').equals(c.id).count()) + (await db.recurring.filter((r) => r.categoryId === c.id).count());
        if (used === 0) {
          await db.categories.delete(c.id);
          removed++;
        }
      }
      setRemovedCats(removed);
    }
    setSaved(txs.length);
    setStep('done');
  }

  const included = items.filter((r) => r.include);
  const dupes = items.filter((r) => r.duplicate).length;
  const uncategorized = included.filter((r) => r.type !== 'transfer' && !r.categoryId).length;
  const header = mapping ? (rows[mapping.headerRow] ?? []) : [];
  const colOptions = header.map((h, i) => ({ i, label: `${i + 1}: ${String(h ?? '').slice(0, 24) || '(ריק)'}` }));

  return (
    <Sheet title="ייבוא נתונים" onClose={onClose}>
      {step === 'pick' && (
        <>
          <Field label="איזה קובץ זה?">
            <Segmented
              value={kind}
              onChange={setKind}
              options={[
                { value: 'card', label: 'פירוט אשראי (ישראכרט)' },
                { value: 'bank', label: 'עו"ש (פועלים)' },
              ]}
            />
          </Field>
          <p className="small muted">
            {kind === 'card'
              ? 'באתר או באפליקציה של ישראכרט: פירוט עסקאות, בחר חודש, ואז ייצוא לאקסל. שמור את הקובץ ב"קבצים" ובחר אותו כאן.'
              : 'באתר של בנק הפועלים: עובר ושב, בחר תקופה, ואז ייצוא לאקסל. החיוב החודשי של ישראכרט יסומן לבד כהעברה, כדי שההוצאות לא ייספרו פעמיים.'}
          </p>
          <label className="btn" style={{ display: 'block', textAlign: 'center' }}>
            {busy ? 'קורא...' : 'בחר קובץ'}
            <input
              type="file"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) onFile(f);
              }}
            />
          </label>

          <div className="card mt" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
            <h2>או: הדבקת טקסט</h2>
            <p className="small muted">העתקת טבלה (למשל CSV מאתר אחר)? הדבק אותה כאן.</p>
            <button className="btn secondary" style={{ background: "#fff", border: "1px solid var(--line)" }} disabled={busy} onClick={pasteFromClipboard}>
              📋 הדבק ממה שהעתקתי
            </button>
            <textarea
              className="input mt"
              rows={4}
              dir="auto"
              placeholder="או לחיצה ארוכה כאן ← הדבק"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              style={{ fontSize: 13 }}
            />
            {pasted.trim() && (
              <button className="btn mt" disabled={busy} onClick={() => onPaste(pasted)}>
                {busy ? 'קורא...' : 'המשך'}
              </button>
            )}
          </div>
          {error && <p className="neg small">{error}</p>}
        </>
      )}

      {step === 'map' && mapping && (
        <>
          <p className="small">לא זיהיתי את העמודות לבד. עזור לי פעם אחת:</p>
          <Field label="באיזו שורה נמצאות הכותרות?">
            <select className="input" value={mapping.headerRow} onChange={(e) => setMapping({ ...mapping, headerRow: Number(e.target.value) })}>
              {rows.slice(0, 40).map((r, i) => (
                <option key={i} value={i}>
                  {i + 1}: {r.filter((c) => c != null && c !== '').map(String).join(' | ').slice(0, 60) || '(שורה ריקה)'}
                </option>
              ))}
            </select>
          </Field>
          <div className="row2">
            <Field label="עמודת תאריך">
              <select className="input" value={mapping.date} onChange={(e) => setMapping({ ...mapping, date: Number(e.target.value) })}>
                {colOptions.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="עמודת תיאור">
              <select className="input" value={mapping.description} onChange={(e) => setMapping({ ...mapping, description: Number(e.target.value) })}>
                {colOptions.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="עמודת סכום">
            <select
              className="input"
              value={mapping.amount ?? ''}
              onChange={(e) => setMapping({ ...mapping, amount: Number(e.target.value), debit: undefined, credit: undefined })}
            >
              {colOptions.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
            </select>
          </Field>
          {error && <p className="neg small">{error}</p>}
          <button
            className="btn"
            onClick={() => {
              setError('');
              buildPreview(rows, mapping);
            }}
          >
            המשך
          </button>
        </>
      )}

      {step === 'review' && (
        <>
          <p className="small">
            נמצאו <b>{items.length}</b> שורות{dupes ? `, ${dupes} מהן כבר קיימות ולא יתווספו שוב` : ''}. בדוק קטגוריות ולחץ שמור.
            {uncategorized > 0 && <span className="muted"> ({uncategorized} בלי קטגוריה)</span>}
          </p>
          {fileCategories.length > 0 && (
            <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
              <input type="checkbox" checked={onlyFileCategories} onChange={(e) => setOnlyFileCategories(e.target.checked)} style={{ width: 18, height: 18 }} />
              <span>
                למחוק את קטגוריות ההתחלה של האפליקציה שלא בשימוש (כמו "סופר", "דיור"). קטגוריות שיצרת בעצמך לא יימחקו.
              </span>
            </label>
          )}
          <div>
            {items.map((r, i) => {
              const cats = categories.filter((c) => c.kind === (r.type === 'income' ? 'income' : 'expense'));
              return (
                <div key={r.importKey} className={`import-row ${r.include ? '' : 'off'}`}>
                  <input type="checkbox" checked={r.include} onChange={(e) => update(i, { include: e.target.checked })} aria-label="לכלול" />
                  <div>
                    <div className="ir-top">
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.description}</span>
                      <span className={`ltr ${r.direction === 'in' ? 'pos' : ''}`}>
                        {r.direction === 'in' ? '+' : '-'}
                        {formatMoney(r.amount)}
                      </span>
                    </div>
                    <div className="small muted">
                      {longDate(r.date)}
                      {r.duplicate && <span className="tag" style={{ marginInlineStart: 6 }}>כבר קיים</span>}
                    </div>
                    <div className="ir-controls">
                      <select
                        className="input"
                        value={r.type}
                        onChange={(e) => update(i, { type: e.target.value as ImportRow['type'], categoryId: undefined })}
                      >
                        <option value="expense">הוצאה</option>
                        <option value="income">הכנסה</option>
                        <option value="transfer">העברה (לא נספר)</option>
                      </select>
                      {r.type !== 'transfer' ? (
                        <select className="input" value={r.categoryId ?? ''} onChange={(e) => update(i, { categoryId: e.target.value || undefined })}>
                          <option value="">קטגוריה...</option>
                          {cats.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.icon} {c.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ position: 'sticky', bottom: 0, background: '#fff', paddingTop: 10 }}>
            {error && <p className="neg small">{error}</p>}
            <button className="btn" disabled={busy || included.length === 0} onClick={save}>
              {busy ? 'שומר...' : included.length === 0 ? 'הכל כבר נמצא באפליקציה' : `שמור ${included.length} תנועות`}
            </button>
          </div>
        </>
      )}

      {step === 'done' && (
        <div className="empty">
          <span className="e-ico">✅</span>
          נוספו {saved} תנועות.
          {removedCats > 0 && (
            <>
              <br />
              הוסרו {removedCats} קטגוריות התחלה ריקות.
            </>
          )}
          <br />
          בפעם הבאה האפליקציה תזכור את הקטגוריות שבחרת.
          <div className="mt">
            <button className="btn" onClick={onClose}>
              סגור
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
