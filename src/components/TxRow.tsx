import type { Category, Transaction } from '../lib/types';
import { Money } from './ui';
import { useToday } from '../lib/useToday';

const TYPE_ICON: Record<string, string> = { saving: '🏦', debt: '📉', transfer: '🔁' };

export function TxRow({
  tx,
  category,
  savingsLabel,
  debtLabel,
  onClick,
}: {
  tx: Transaction;
  category?: Category;
  savingsLabel?: string;
  debtLabel?: string;
  onClick: () => void;
}) {
  const now = useToday();
  const icon = category?.icon ?? TYPE_ICON[tx.type] ?? (tx.type === 'income' ? '💵' : '❔');
  const sign = tx.type === 'income' ? '+' : tx.type === 'transfer' ? undefined : '-';
  return (
    <li>
      <button className="row" onClick={onClick}>
        <span className="ico">{icon}</span>
        <span className="main">
          <div className="title">{tx.description}</div>
          <div className="sub">
            {tx.type === 'saving' && <span className="tag blue">חיסכון{savingsLabel ? `: ${savingsLabel}` : ''}</span>}
            {tx.type === 'debt' && <span className="tag orange">חוב{debtLabel ? `: ${debtLabel}` : ''}</span>}
            {tx.type === 'transfer' && <span className="tag">העברה, לא נספר</span>}
            {(tx.type === 'expense' || tx.type === 'income') && <span>{category?.name ?? 'ללא קטגוריה'}</span>}
            {tx.installment && <span className="tag">תשלום {tx.installment.index}/{tx.installment.total}</span>}
            {tx.source === 'recurring' && <span className="tag">קבוע</span>}
            {tx.date > now && <span className="tag future">צפוי</span>}
          </div>
        </span>
        <Money value={tx.amount} sign={sign} className={`amt ${tx.type}`} />
      </button>
    </li>
  );
}
