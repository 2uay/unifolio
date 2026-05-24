import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

// Low-movement mode — a global "turn off animations" switch for users on
// weak machines. When on, an html.low-motion class kills CSS animations and
// transitions app-wide, and the heavy JS/WebGL/canvas backgrounds (3D login
// scene, wave background, dot-ring wheel, custom cursor) skip their render
// loops entirely.
//
// This is a UI preference, not data — it is the user's own setting, stored
// under a clearly-named key and revealing nothing about their finances.

const MotionContext = createContext(null);

const LS_KEY = 'unifolio_low_motion';

function initialLowMotion() {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(LS_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch { /* ignore */ }
  // No explicit choice yet — honour the OS "reduce motion" accessibility setting.
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function MotionProvider({ children }) {
  const [lowMotion, setLowMotionState] = useState(initialLowMotion);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('low-motion', lowMotion);
    try { window.localStorage.setItem(LS_KEY, String(lowMotion)); } catch { /* ignore */ }
  }, [lowMotion]);

  const setLowMotion = useCallback((v) => {
    setLowMotionState(prev => (typeof v === 'function' ? v(prev) : !!v));
  }, []);
  const toggleLowMotion = useCallback(() => setLowMotionState(v => !v), []);

  return (
    <MotionContext.Provider value={{ lowMotion, setLowMotion, toggleLowMotion }}>
      {children}
    </MotionContext.Provider>
  );
}

// Safe even when no provider is mounted — returns a static no-op default so a
// stray consumer never crashes.
export function useMotion() {
  const ctx = useContext(MotionContext);
  if (!ctx) return { lowMotion: false, setLowMotion: () => {}, toggleLowMotion: () => {} };
  return ctx;
}
