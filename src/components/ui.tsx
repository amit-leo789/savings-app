import { useEffect, useState, type ReactNode } from 'react';
import { formatMoney, parseMoney } from '../lib/money';
import { ICON_CHOICES } from '../lib/defaults';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{title}</h3>
          <button className="icon-btn" aria-label="סגור" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

/** Amount input in shekels; reports agorot (or null while empty/invalid). */
export function MoneyInput({
  value,
  onChange,
  big,
  placeholder = '0',
  autoFocus,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  big?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(value != null ? String(value / 100) : '');
  useEffect(() => {
    const parsed = parseMoney(text);
    if (parsed !== value) setText(value != null ? String(value / 100) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={`input ${big ? 'amount-input' : 'ltr'}`}
      inputMode="decimal"
      placeholder={placeholder}
      value={text}
      autoFocus={autoFocus}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,-]/g, '');
        setText(t);
        const v = parseMoney(t);
        onChange(v != null && v >= 0 ? v : null);
      }}
    />
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Money({ value, className = '', sign }: { value: number; className?: string; sign?: '+' | '-' }) {
  return (
    <span className={`ltr ${className}`}>
      {sign === '-' && value ? '-' : sign === '+' && value ? '+' : ''}
      {formatMoney(value)}
    </span>
  );
}

export function Empty({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className="empty">
      <span className="e-ico">{icon}</span>
      {children}
    </div>
  );
}

export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="icon-grid">
      {ICON_CHOICES.map((i) => (
        <button key={i} type="button" className={i === value ? 'on' : ''} onClick={() => onChange(i)}>
          {i}
        </button>
      ))}
    </div>
  );
}

/** A delete button that asks "בטוח?" on the first tap instead of a browser dialog. */
export function ConfirmButton({ label, confirmLabel = 'בטוח? לחץ שוב למחיקה', onConfirm }: { label: string; confirmLabel?: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className="btn danger" onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  );
}

export function MonthNav({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  // In RTL the "previous" arrow sits on the right.
  return (
    <div className="month-nav">
      <button aria-label="חודש קודם" onClick={onPrev}>
        ›
      </button>
      <strong>{label}</strong>
      <button aria-label="חודש הבא" onClick={onNext}>
        ‹
      </button>
    </div>
  );
}

/** Small line under a month's total: what is dated later this month and not counted yet. */
export function ExpectedLine({ out, in: income }: { out: number; in: number }) {
  if (!out && !income) return null;
  return (
    <div className="expected">
      {out > 0 && (
        <span>
          עוד צפוי לרדת החודש: <b className="ltr">{formatMoney(out)}</b>
        </span>
      )}
      {income > 0 && (
        <span>
          עוד צפוי להיכנס: <b className="ltr">{formatMoney(income)}</b>
        </span>
      )}
    </div>
  );
}
