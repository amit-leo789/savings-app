import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting } from './lib/db';
import { ensureSeeded, generateRecurring, linkStandaloneDebtPayments } from './lib/ops';
import { monthKey, today } from './lib/dates';
import { downloadBackup } from './lib/backup';
import { Home } from './screens/Home';
import { Folders } from './screens/Folders';
import { Goals } from './screens/Goals';
import { Summary } from './screens/Summary';
import { Settings } from './screens/Settings';
import { ImportFlow } from './components/ImportFlow';

type Tab = 'home' | 'folders' | 'goals' | 'summary' | 'settings';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'ראשי', icon: '🏠' },
  { id: 'folders', label: 'תיקים', icon: '💼' },
  { id: 'goals', label: 'יעדים', icon: '🎯' },
  { id: 'summary', label: 'סיכום', icon: '📊' },
  { id: 'settings', label: 'הגדרות', icon: '⚙️' },
];

const BACKUP_EVERY_DAYS = 7;

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [month, setMonth] = useState(monthKey(today()));
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    (async () => {
      await ensureSeeded();
      await linkStandaloneDebtPayments();
      await generateRecurring();
      if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
      setReady(true);
    })();
    // Catch up recurring items when the app comes back to the foreground on a new day.
    const onVisible = () => document.visibilityState === 'visible' && generateRecurring();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const backupDue = useLiveQuery(async () => {
    if ((await db.transactions.count()) === 0) return false;
    const since = (await getSetting<string | null>('lastBackup', null)) ?? (await getSetting<string | null>('firstUse', null));
    if (!since) return true;
    return (Date.now() - new Date(since).getTime()) / 86400000 >= BACKUP_EVERY_DAYS;
  }, []);
  const neverBackedUp = useLiveQuery(async () => !(await getSetting<string | null>('lastBackup', null)), []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  if (!ready) return <div className="app" />;

  return (
    <>
      <main className="app">
        {backupDue && (
          <div className="banner">
            <span style={{ flex: 1 }}>💾 {neverBackedUp ? 'עוד לא גיבית את הנתונים.' : 'עבר שבוע מהגיבוי האחרון.'} שווה לגבות, זה לוקח שנייה.</span>
            <button className="btn small" onClick={() => downloadBackup()}>
              גבה
            </button>
          </div>
        )}
        {tab === 'home' && <Home month={month} setMonth={setMonth} onImport={() => setImporting(true)} />}
        {tab === 'folders' && <Folders />}
        {tab === 'goals' && <Goals />}
        {tab === 'summary' && <Summary month={month} setMonth={setMonth} />}
        {tab === 'settings' && <Settings onImport={() => setImporting(true)} />}
      </main>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              <span className="ti">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      {importing && <ImportFlow onClose={() => setImporting(false)} />}
    </>
  );
}
