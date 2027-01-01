import { useSyncExternalStore } from 'react';
import { today } from './dates';

function subscribe(onChange: () => void): () => void {
  // The app can stay open in the background for days, so look again when it returns and once a minute.
  document.addEventListener('visibilitychange', onChange);
  const timer = setInterval(onChange, 60_000);
  return () => {
    document.removeEventListener('visibilitychange', onChange);
    clearInterval(timer);
  };
}

/** Today's date; the screen redraws when the day changes. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, today);
}
