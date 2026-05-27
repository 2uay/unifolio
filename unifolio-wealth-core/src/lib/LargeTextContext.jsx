import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

// Large-text mode — an accessibility toggle for users who have trouble
// reading the default text size (older users, low-vision). When on, an
// html.large-text class scales up the root font size which propagates to
// every `text-xs`, `text-sm`, etc. defined in rem units (Tailwind's default).
//
// Setting is per-device (localStorage). Honours the OS "prefers-reduced-data"
// signal as a hint: we DON'T auto-enable from any media query because the
// trade-off (denser tables become harder to scan in large mode) is the
// user's call.

const LargeTextContext = createContext(null);

const LS_KEY = 'unifolio_large_text';

function initialLargeText() {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(LS_KEY);
    return stored === 'true';
  } catch { return false; }
}

export function LargeTextProvider({ children }) {
  const [largeText, setLargeTextState] = useState(initialLargeText);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('large-text', largeText);
    try { window.localStorage.setItem(LS_KEY, String(largeText)); } catch { /* ignore */ }
  }, [largeText]);

  const setLargeText = useCallback((v) => {
    setLargeTextState(Boolean(v));
  }, []);
  const toggleLargeText = useCallback(() => {
    setLargeTextState(prev => !prev);
  }, []);

  return (
    <LargeTextContext.Provider value={{ largeText, setLargeText, toggleLargeText }}>
      {children}
    </LargeTextContext.Provider>
  );
}

export function useLargeText() {
  const ctx = useContext(LargeTextContext);
  if (!ctx) throw new Error('useLargeText must be used within a LargeTextProvider');
  return ctx;
}
