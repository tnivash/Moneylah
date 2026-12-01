import { useEffect, useRef } from 'react';
import { AppState, Settings, TurboModuleRegistry, type TurboModule } from 'react-native';
import { router, usePathname, useRootNavigationState } from 'expo-router';

const KEY = 'shortcutAddTransaction';
/** Older requests are ignored, so a missed one can't open the form much later. */
const MAX_AGE_SECONDS = 60;
/** The shortcut can run just after the app comes forward, so look again a few times. */
const RECHECKS_MS = [0, 400, 1200, 2500, 5000];
/** A late change notification can repeat a value that was already cleared, so remember it. */
let lastHandled = 0;

interface SettingsManager extends TurboModule {
  getConstants(): { settings: Record<string, unknown> };
}
const native = TurboModuleRegistry.get<SettingsManager>('SettingsManager');

/** Settings.get keeps a copy made at launch and relies on a change event; this asks iOS for the current value. */
function requestedAt(): number {
  try {
    const value = native?.getConstants().settings[KEY];
    if (value !== undefined) return Number(value) || 0;
  } catch {
    // Fall back to the copy kept by Settings.
  }
  return Number(Settings.get(KEY) ?? 0) || 0;
}

/** Opens a new transaction when the "Add Transaction" shortcut (for example Back Tap) has run. */
export function ShortcutHandler() {
  const ready = !!useRootNavigationState()?.key;
  const pathname = usePathname();
  const where = useRef(pathname);
  where.current = pathname;

  useEffect(() => {
    if (!ready) return;
    const handle = () => {
      const requested = requestedAt();
      if (!requested || requested === lastHandled) return;
      lastHandled = requested;
      Settings.set({ [KEY]: 0 });
      if (Date.now() / 1000 - requested < MAX_AGE_SECONDS && where.current !== '/txn') router.push('/txn');
    };
    let timers: ReturnType<typeof setTimeout>[] = [];
    const lookAgain = () => {
      timers.forEach(clearTimeout);
      timers = RECHECKS_MS.map((ms) => setTimeout(handle, ms));
    };
    lookAgain();
    const watch = Settings.watchKeys(KEY, handle);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') lookAgain(); });
    return () => {
      timers.forEach(clearTimeout);
      Settings.clearWatch(watch);
      sub.remove();
    };
  }, [ready]);

  return null;
}
