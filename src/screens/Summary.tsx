import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { averageOfActiveMonths, daysCounted, DEBT_CATEGORY_ID, expectedTotals, happened, projectExpenses, savingsRate, summarizeMonth, totalsByGroup, type MonthSummary } from '../lib/calc';
import { useDebtAsExpense } from '../lib/useSettings';
import { daysInMonth, endOfMonth, monthLabel, shiftMonth } from '../lib/dates';
import { useToday } from '../lib/useToday';
import { formatMoney } from '../lib/money';
import { Empty, ExpectedLine, MonthNav, Segmented } from '../components/ui';

const SHORT_MONTHS = ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יונ', 'יול', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'];

export function Summary({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const first = shiftMonth(month, -5);
  const now = useToday();
  const allTxs = useLiveQuery(() => db.transactions.where('date').between(`${shiftMonth(month, -6)}-01`, endOfMonth(month), true, true).toArray(), [month]) ?? [];
  const txs = happened(allTxs, now);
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
  const debtAsExpense = useDebtAsExpense();
  // Debt payments show as their own row when they count as expenses.
  const allCats = [...categories, { id: DEBT_CATEGORY_ID, name: 'תשלומי חובות', icon: '💳', kind: 'expense' as const, order: 9999 }];
  const catById = new Map(allCats.map((c) => [c.id, c]));

  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(first, i));
  const byMonth = new Map<string, MonthSummary>(months.map((m) => [m, summarizeMonth(txs.filter((t) => t.date.startsWith(m)), { debtAsExpense })]));
  const cur = byMonth.get(month)!;
  const prev = byMonth.get(shiftMonth(month, -1))!;
  const prevByCat = new Map(prev.byCategory.map((c) => [c.categoryId, c.total]));
  const maxCat = Math.max(1, ...cur.byCategory.map((c) => c.total));
  const macro = totalsByGroup(cur.byCategory, allCats, groups);
  const maxMacro = Math.max(1, ...macro.map((g) => g.total));
  const maxCol = Math.max(1, ...months.map((m) => Math.max(byMonth.get(m)!.income, byMonth.get(m)!.expenses)));
  const hasAny = cur.income || cur.expenses || cur.saved || cur.debtPaid;
  const expected = expectedTotals(allTxs.filter((t) => t.date.startsWith(month)), now);
  const avg = averageOfActiveMonths(
    Array.from({ length: 6 }, (_, i) => summarizeMonth(txs.filter((t) => t.date.startsWith(shiftMonth(month, -6 + i))), { debtAsExpense })),
  );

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
          <span>📉 תשלומי חובות{debtAsExpense && cur.debtPaid ? <span className="small muted"> (כלול בהוצאות)</span> : null}</span>
          <b>{formatMoney(cur.debtPaid)}</b>
        </div>
        <div className="kv" style={{ fontSize: 17 }}>
          <span>
            <b>נשאר</b>
          </span>
          <b className={cur.balance < 0 ? 'neg' : 'pos'}>{formatMoney(cur.balance)}</b>
        </div>
        <ExpectedLine {...expected} />
        {prev.expenses > 0 && cur.expenses > 0 && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {cur.expenses > prev.expenses
              ? `הוצאת ${formatMoney(cur.expenses - prev.expenses)} יותר מהחודש הקודם.`
              : `הוצאת ${formatMoney(prev.expenses - cur.expenses)} פחות מהחודש הקודם. 👏`}
          </p>
        )}
      </div>

      {hasAny ? <Compare month={month} now={now} projected={projectExpenses(allTxs, month, now, { debtAsExpense })} cur={cur} prev={prev} avg={avg} /> : null}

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

const pct = (v: number) => `${Math.round(v)}%`;
const shekelsOnly = (agorot: number) => formatMoney(Math.round(agorot / 100) * 100);

/** This month against last month and the average of the 6 months before it, plus daily spend and savings rate. */
function Compare({
  month,
  now,
  projected,
  cur,
  prev,
  avg,
}: {
  month: string;
  now: string;
  projected: number;
  cur: MonthSummary;
  prev: MonthSummary;
  avg: { expenses: number; rate: number | null; months: number };
}) {
  const [y, m] = month.split('-').map(Number);
  const allDays = daysInMonth(y, m);
  const days = daysCounted(month, now);
  const prevDays = daysCounted(shiftMonth(month, -1), now);
  const partial = days > 0 && days < allDays;
  const perDay = days ? cur.expenses / days : 0;
  const prevPerDay = prevDays ? prev.expenses / prevDays : 0;
  const rate = savingsRate(cur);
  const prevName = monthLabel(shiftMonth(month, -1)).split(' ')[0];
  const avgName = avg.months === 6 ? 'ממוצע חצי השנה הקודמת' : `ממוצע ${avg.months === 1 ? 'החודש' : `${avg.months} החודשים`} הקודמ${avg.months === 1 ? '' : 'ים'}`;

  const rows = [
    { key: 'cur', name: partial ? `החודש (עד היום, ${days} ימים)` : monthLabel(month).split(' ')[0], value: cur.expenses, ghost: partial ? projected : 0, on: true },
    { key: 'prev', name: prevName, value: prev.expenses, ghost: 0, on: false },
    ...(avg.months ? [{ key: 'avg', name: avgName, value: avg.expenses, ghost: 0, on: false }] : []),
  ];
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.ghost)));
  const vsAvg = avg.months && avg.expenses ? ((partial ? projected : cur.expenses) / avg.expenses - 1) * 100 : null;

  return (
    <div className="card">
      <h2>השוואת הוצאות</h2>
      <div role="img" aria-label={rows.map((r) => `${r.name}: ${formatMoney(r.value)}`).join(', ')}>
        {rows.map((r) => (
          <div key={r.key} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14 }}>
              <span className={r.on ? '' : 'muted'}>{r.on ? <b>{r.name}</b> : r.name}</span>
              <b className="ltr">{shekelsOnly(r.value)}</b>
            </div>
            <div className="cmp-track">
              {r.ghost > r.value && <i className="ghost" style={{ width: `${(r.ghost / max) * 100}%` }} />}
              <i className={r.on ? 'on' : ''} style={{ width: `${(r.value / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      {partial && (
        <p className="small muted" style={{ marginTop: -4 }}>
          <span className="cmp-key" /> בקצב הזה: כ-{shekelsOnly(projected)} עד סוף החודש
        </p>
      )}
      {vsAvg !== null && Math.abs(vsAvg) >= 1 && (
        <p className="small" style={{ marginBottom: 12 }}>
          {partial ? 'בקצב הנוכחי ' : ''}
          {vsAvg > 0 ? (
            <>
              <b className="neg">{pct(vsAvg)} יותר</b> מהממוצע שלך.
            </>
          ) : (
            <>
              <b className="pos">{pct(-vsAvg)} פחות</b> מהממוצע שלך. 👏
            </>
          )}
        </p>
      )}

      <div className="stat-row">
        <div className="stat">
          <div className="stat-label">ממוצע הוצאה ליום</div>
          <div className="stat-value ltr">{days ? shekelsOnly(perDay) : '—'}</div>
          {prevPerDay > 0 && days > 0 && (
            <div className="stat-delta">
              ב{prevName}: {shekelsOnly(prevPerDay)}
            </div>
          )}
        </div>
        <div className="stat">
          <div className="stat-label">שיעור חיסכון</div>
          <div className={`stat-value ltr ${rate !== null && rate < 0 ? 'neg' : ''}`}>{rate === null ? '—' : pct(rate)}</div>
          <div className="stat-delta">
            {rate === null ? 'אין הכנסות החודש' : avg.rate !== null ? `ממוצע: ${pct(avg.rate)}` : 'מה שנשאר מההכנסות'}
          </div>
        </div>
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>
        שיעור חיסכון = כמה אחוז מההכנסות לא הלך להוצאות.
      </p>
    </div>
  );
}
