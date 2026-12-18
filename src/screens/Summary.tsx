import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { summarizeMonth, totalsByGroup, type MonthSummary } from '../lib/calc';
import { endOfMonth, monthLabel, shiftMonth } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { Empty, MonthNav, Segmented } from '../components/ui';

const SHORT_MONTHS = ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יונ', 'יול', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'];

export function Summary({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const first = shiftMonth(month, -5);
  const txs = useLiveQuery(() => db.transactions.where('date').between(`${first}-01`, endOfMonth(month), true, true).toArray(), [month]) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const groups = useLiveQuery(() => db.groups.toArray(), []) ?? [];
  const [view, setView] = useState<'macro' | 'micro'>('macro');
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const catById = new Map(categories.map((c) => [c.id, c]));

  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(first, i));
  const byMonth = new Map<string, MonthSummary>(months.map((m) => [m, summarizeMonth(txs.filter((t) => t.date.startsWith(m)))]));
  const cur = byMonth.get(month)!;
  const prev = byMonth.get(shiftMonth(month, -1))!;
  const prevByCat = new Map(prev.byCategory.map((c) => [c.categoryId, c.total]));
  const maxCat = Math.max(1, ...cur.byCategory.map((c) => c.total));
  const macro = totalsByGroup(cur.byCategory, categories, groups);
  const maxMacro = Math.max(1, ...macro.map((g) => g.total));
  const maxCol = Math.max(1, ...months.map((m) => Math.max(byMonth.get(m)!.income, byMonth.get(m)!.expenses)));
  const hasAny = cur.income || cur.expenses || cur.saved || cur.debtPaid;

  return (
    <>
      <div className="topbar">
        <h1>סיכום חודשי</h1>
      </div>
      <MonthNav label={monthLabel(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />

      <div className="card">
        <div className="kv">
          <span>💵 הכנסות</span>
          <b className="pos">{formatMoney(cur.income)}</b>
        </div>
        <div className="kv">
          <span>🧾 הוצאות</span>
          <b>{formatMoney(cur.expenses)}</b>
        </div>
        <div className="kv">
          <span>🏦 הפקדות לחיסכון</span>
          <b>{formatMoney(cur.saved)}</b>
        </div>
        <div className="kv">
          <span>📉 תשלומי חובות</span>
          <b>{formatMoney(cur.debtPaid)}</b>
        </div>
        <div className="kv" style={{ fontSize: 17 }}>
          <span>
            <b>נשאר</b>
          </span>
          <b className={cur.balance < 0 ? 'neg' : 'pos'}>{formatMoney(cur.balance)}</b>
        </div>
        {prev.expenses > 0 && cur.expenses > 0 && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {cur.expenses > prev.expenses
              ? `הוצאת ${formatMoney(cur.expenses - prev.expenses)} יותר מהחודש הקודם.`
              : `הוצאת ${formatMoney(prev.expenses - cur.expenses)} פחות מהחודש הקודם. 👏`}
          </p>
        )}
      </div>

      <div className="card">
        <h2>לאן הלך הכסף</h2>
        {groups.length > 0 && hasAny && cur.byCategory.length > 0 && (
          <div className="field">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'macro', label: 'כללי (מסכמות)' },
                { value: 'micro', label: 'מפורט' },
              ]}
            />
          </div>
        )}
        {!hasAny ? (
          <Empty icon="📊">אין נתונים לחודש הזה.</Empty>
        ) : cur.byCategory.length === 0 ? (
          <p className="small muted">אין הוצאות החודש.</p>
        ) : view === 'macro' && groups.length > 0 ? (
          macro.map((g) => {
            const isGroup = !!g.group;
            const open = openGroups.has(g.key);
            const before = g.children.reduce((sum, ch) => sum + (prevByCat.get(ch.categoryId) ?? 0), 0);
            return (
              <div key={g.key} style={{ marginBottom: 12 }}>
                <CategoryBar
                  icon={g.group?.icon ?? g.category?.icon ?? '❔'}
                  name={g.group?.name ?? g.category?.name ?? 'ללא קטגוריה'}
                  total={g.total}
                  pct={cur.expenses ? Math.round((g.total / cur.expenses) * 100) : 0}
                  width={(g.total / maxMacro) * 100}
                  before={before}
                  onClick={isGroup ? () => toggleGroup(g.key) : undefined}
                  open={isGroup ? open : undefined}
                />
                {isGroup && open && (
                  <div style={{ borderInlineStart: '3px solid var(--line)', paddingInlineStart: 10, marginTop: 8 }}>
                    {g.children
                      .slice()
                      .sort((a, b) => b.total - a.total)
                      .map((ch) => {
                        const c = ch.categoryId ? catById.get(ch.categoryId) : undefined;
                        return (
                          <div key={ch.categoryId ?? 'none'} style={{ marginBottom: 8 }}>
                            <CategoryBar
                              icon={c?.icon ?? '❔'}
                              name={c?.name ?? 'ללא קטגוריה'}
                              total={ch.total}
                              pct={g.total ? Math.round((ch.total / g.total) * 100) : 0}
                              width={(ch.total / g.total) * 100}
                              before={prevByCat.get(ch.categoryId) ?? 0}
                              small
                            />
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          cur.byCategory.map(({ categoryId, total }) => {
            const c = categoryId ? catById.get(categoryId) : undefined;
            return (
              <div key={categoryId ?? 'none'} style={{ marginBottom: 12 }}>
                <CategoryBar
                  icon={c?.icon ?? '❔'}
                  name={c?.name ?? 'ללא קטגוריה'}
                  total={total}
                  pct={cur.expenses ? Math.round((total / cur.expenses) * 100) : 0}
                  width={(total / maxCat) * 100}
                  before={prevByCat.get(categoryId) ?? 0}
                />
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <h2>חצי שנה אחרונה</h2>
        <div className="cols">
          {months.map((m) => {
            const s = byMonth.get(m)!;
            return (
              <div className="col" key={m}>
                <div className="pair">
                  <i style={{ height: `${(s.income / maxCol) * 100}%`, background: 'var(--income)' }} title={`הכנסות ${formatMoney(s.income)}`} />
                  <i style={{ height: `${(s.expenses / maxCol) * 100}%`, background: 'var(--expense)' }} title={`הוצאות ${formatMoney(s.expenses)}`} />
                </div>
                <span style={{ fontWeight: m === month ? 800 : 400 }}>{SHORT_MONTHS[Number(m.slice(5)) - 1]}</span>
              </div>
            );
          })}
        </div>
        <div className="legend">
          <span>
            <i style={{ background: 'var(--income)' }} />
            הכנסות
          </span>
          <span>
            <i style={{ background: 'var(--expense)' }} />
            הוצאות
          </span>
        </div>
      </div>
    </>
  );
}

function CategoryBar({
  icon,
  name,
  total,
  pct,
  width,
  before,
  small,
  onClick,
  open,
}: {
  icon: string;
  name: string;
  total: number;
  pct: number;
  width: number;
  before: number;
  small?: boolean;
  onClick?: () => void;
  open?: boolean;
}) {
  const body = (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: small ? 14 : undefined }}>
        <span>
          {icon} {small ? name : <b>{name}</b>} <span className="muted small">{pct}%</span>
          {open !== undefined && <span className="muted small"> {open ? '▲' : '▼'}</span>}
        </span>
        <b className="ltr">{formatMoney(total)}</b>
      </div>
      <div className="bar" style={small ? { height: 6 } : undefined}>
        <i style={{ width: `${width}%`, background: small ? 'var(--saving)' : undefined }} />
      </div>
      {before > 0 && (
        <div className="small muted">
          בחודש הקודם: {formatMoney(before)}
          {total > before * 1.2 && <span className="neg"> ▲</span>}
        </div>
      )}
    </>
  );
  if (!onClick) return body;
  return (
    <button type="button" onClick={onClick} style={{ all: 'unset', display: 'block', width: '100%', cursor: 'pointer' }}>
      {body}
    </button>
  );
}
