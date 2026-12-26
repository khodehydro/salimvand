'use client';

import { useEffect, useState } from 'react';
import { UiIcon } from './UiIcon';

const STORAGE_KEY = 'salimvand.theme';

/** Reads the saved skin; null when storage is unavailable or holds no choice. */
function readStoredTheme(): 'light' | 'dark' | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'dark' || stored === 'light' ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(next: 'light' | 'dark') {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* Storage blocked: the choice still applies for this visit. */
  }
}

/**
 * Theme switch for the public site. The initial value comes from the inline
 * bootstrap script in `layout.tsx` so the first paint already has the right
 * `data-theme` attribute (no flash of the wrong skin).
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    // Light is the store default; only an explicit choice switches the skin.
    // Storage can be blocked (in-app browsers, strict privacy modes). A throw
    // here would unmount the whole page, so fall back to the default instead.
    setTheme(readStoredTheme() ?? 'light');
  }, []);

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    writeStoredTheme(next);
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={theme === 'dark' ? 'پوستهٔ روشن' : 'پوستهٔ تاریک'}
    >
      <UiIcon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
    </button>
  );
}
