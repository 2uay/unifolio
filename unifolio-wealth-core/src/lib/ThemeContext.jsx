// @ts-nocheck
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { applyTheme, applyThemePaletteVariables, getChartColors, generateMonochromeTheme, getRandomTheme, themes } from './themes';
import { supabase } from '@/lib/supabaseClient';

const ThemeContext = createContext(null);

// The single default theme. Guests and non-Pro users always get this — it is
// the only theme available without Pro. Pro/Lifetime users can pick any theme.
const DEFAULT_THEME = 'liquidglass';
// Legacy default ids that may still live in old localStorage / Supabase rows.
// They are treated as "no real preference" so users aren't stuck on a stale
// default after we switched to Liquid Glass.
const LEGACY_DEFAULT_THEME = 'redblackwhiteaccent';
const PREVIOUS_DEFAULT_THEME = 'royalpurple';
const LS_KEY = 'unifolio_default_theme';
const LS_MONO_KEY = 'unifolio_mono_color';

function persistDefaultTheme() {
  localStorage.setItem(LS_KEY, DEFAULT_THEME);
  localStorage.removeItem(LS_MONO_KEY);
}

async function saveToSupabase(userId, themeId, monoColor) {
  if (!userId) return;
  await supabase.from('user_profiles').upsert({
    user_id: userId,
    theme_id: themeId,
    updated_at: new Date().toISOString(),
    ...(monoColor ? { custom_monochrome_color: monoColor } : {}),
  });
}

export function ThemeProvider({ children }) {
  const [selectedTheme, setSelectedTheme] = useState(DEFAULT_THEME);
  const [chartColors, setChartColors] = useState(getChartColors(DEFAULT_THEME));
  const [isLoading, setIsLoading] = useState(true);
  const [customMonochromeColor, setCustomMonochromeColor] = useState('#3b82f6');
  const committedThemeRef = useRef(DEFAULT_THEME);
  const committedMonoColorRef = useRef('#3b82f6');
  const livingRafRef = useRef(null);
  // Tracks whether the current user may use non-default themes. Updated once
  // auth resolves; consulted by changeTheme/setRandomTheme so a non-Pro user
  // can never land on (or be saved onto) a non-default theme.
  const isProRef = useRef(false);

  const applyCustomMonochrome = (hexColor) => {
    const monoTheme = generateMonochromeTheme(hexColor);
    const root = document.documentElement;
    Object.entries(monoTheme.colors).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });
    applyThemePaletteVariables(monoTheme, 'custom-monochrome');
    root.style.setProperty('--logo-hue-base', '0deg');
  };

  const applyById = (themeId, monoColor, { commit = true } = {}) => {
    if (themeId === 'custom-monochrome' && monoColor) {
      applyCustomMonochrome(monoColor);
      setChartColors(generateMonochromeTheme(monoColor).chartColors);
      if (commit) {
        setSelectedTheme('custom-monochrome');
        setCustomMonochromeColor(monoColor);
        committedThemeRef.current = 'custom-monochrome';
        committedMonoColorRef.current = monoColor;
      }
    } else if (themeId && themeId !== 'custom-monochrome') {
      setChartColors(getChartColors(themeId));
      applyTheme(themeId);
      if (commit) {
        setSelectedTheme(themeId);
        committedThemeRef.current = themeId;
      }
    }
  };

  useEffect(() => {
    // Step 1: first paint always uses the Liquid Glass default. Pro users with
    // a real saved preference get it re-applied below once auth resolves.
    // Guests and non-Pro users always stay on the default — never random.
    const storedTheme = localStorage.getItem(LS_KEY);
    if (storedTheme === LEGACY_DEFAULT_THEME || storedTheme === PREVIOUS_DEFAULT_THEME) {
      persistDefaultTheme();
    }
    applyById(DEFAULT_THEME);

    // Step 2: subscribe to auth state — load Supabase preference on sign-in
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        try {
          const { data } = await supabase
            .from('user_profiles')
            .select('theme_id, custom_monochrome_color, plan')
            .eq('user_id', session.user.id)
            .single();

          // Plan resolution prefers user_profiles.plan (admin override path)
          // over auth.users.app_metadata.plan, so an admin can grant
          // Lifetime/Pro via a simple SQL update on user_profiles.
          const profilePlan = data?.plan;
          const metaPlan = session.user.app_metadata?.plan;
          const plan = profilePlan && profilePlan !== 'free' ? profilePlan : metaPlan;
          const isLifetime = plan === 'lifetime';
          const isPro = plan === 'pro' || isLifetime;
          isProRef.current = isPro;
          const savedTheme = data?.theme_id;
          const monoColor = data?.custom_monochrome_color || null;

          if (!isPro) {
            // Non-Pro users only ever get the default theme. Themes are a Pro
            // feature — no saved preference can override this.
            applyById(DEFAULT_THEME);
            localStorage.setItem(LS_KEY, DEFAULT_THEME);
          } else {
            // System-default ids count as "no real preference" so a Pro user
            // who saved a default long ago isn't stuck on it.
            const systemDefaults = new Set([DEFAULT_THEME, LEGACY_DEFAULT_THEME, PREVIOUS_DEFAULT_THEME, 'malachite']);
            // Reject a saved Lifetime-only theme if the user isn't on a
            // Lifetime plan any more (downgrade case).
            const savedThemeMeta = savedTheme ? themes[savedTheme] : null;
            const lifetimeBlocked = Boolean(savedThemeMeta?.lifetime) && !isLifetime;
            const hasRealUserChoice = Boolean(savedTheme) && !systemDefaults.has(savedTheme) && !lifetimeBlocked;

            if (hasRealUserChoice) {
              // Pro user with an explicit theme — honour it
              applyById(savedTheme, monoColor);
              localStorage.setItem(LS_KEY, savedTheme);
              if (monoColor) localStorage.setItem(LS_MONO_KEY, monoColor);
            } else {
              // Pro user with no real saved theme → the Pro signature theme
              applyById('unifoliopro');
              localStorage.setItem(LS_KEY, 'unifoliopro');
            }
          }
        } catch { /* silent — keep current theme */ }
      } else {
        // Guests/demo users always get the Liquid Glass default.
        isProRef.current = false;
        applyById(DEFAULT_THEME);
      }
      setIsLoading(false);
    });

    // Also do a one-shot getUser in case onAuthStateChange doesn't fire
    // (e.g. session already exists from a previous tab)
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) setIsLoading(false);
      // If user exists, onAuthStateChange will have fired or will fire with INITIAL_SESSION
    });

    return () => subscription.unsubscribe();
  }, []);

  // Rainbow hue cycling: shift hues over time. Runs ONLY for themes explicitly
  // flagged `rainbowCycle` — the genuine rainbow/spectrum themes. The Liquid
  // Glass default and every other theme stay perfectly still.
  useEffect(() => {
    if (livingRafRef.current) {
      cancelAnimationFrame(livingRafRef.current);
      livingRafRef.current = null;
    }
    const theme = themes[selectedTheme];
    if (!theme?.rainbowCycle || !theme?.living) return;

    const { primaryBaseHue, shiftSpeed, saturation, lightness, chartHueOffsets, chartSat, chartLight, ringOffset = 20, accentOffset, oscillateRange } = theme.living;
    const root = document.documentElement;
    const isPro = !!theme.pro;
    let startTime = null;

    const tick = (now) => {
      if (!startTime) startTime = now;
      const elapsed = (now - startTime) / 1000;

      let hue, ringHue, accentHue;
      if (oscillateRange !== undefined) {
        // Bounded oscillation — stays within color family, each channel at a different phase
        hue = ((primaryBaseHue + Math.sin(elapsed * shiftSpeed) * oscillateRange) + 360) % 360;
        ringHue = ((primaryBaseHue + ringOffset + Math.sin(elapsed * shiftSpeed * 1.27 + 0.8) * oscillateRange * 0.8) + 360) % 360;
        if (accentOffset !== undefined) {
          accentHue = ((primaryBaseHue + accentOffset + Math.sin(elapsed * shiftSpeed * 0.93 + 1.6) * oscillateRange * 0.9) + 360) % 360;
        }
      } else {
        hue = (primaryBaseHue + elapsed * shiftSpeed) % 360;
        ringHue = (hue + ringOffset) % 360;
        if (accentOffset !== undefined) accentHue = (hue + accentOffset) % 360;
      }

      root.style.setProperty('--primary', `${hue.toFixed(1)} ${saturation}% ${lightness}%`);
      root.style.setProperty('--ring', `${ringHue.toFixed(1)} ${saturation}% ${lightness}%`);
      if (accentHue !== undefined) {
        root.style.setProperty('--wave-color-2', `${accentHue.toFixed(1)} ${saturation}% ${lightness}%`);
      }

      if (chartHueOffsets) {
        chartHueOffsets.forEach((offset, i) => {
          let ch;
          if (oscillateRange !== undefined) {
            ch = ((primaryBaseHue + offset + Math.sin(elapsed * shiftSpeed * 0.7 + i * 0.5) * oscillateRange * 0.4) + 360) % 360;
          } else {
            ch = (hue + offset) % 360;
          }
          root.style.setProperty(`--chart-${i + 1}`, `${ch.toFixed(1)} ${chartSat}% ${chartLight}%`);
        });
      }

      // Pro themes: all logo dots animate as a single unified color (the primary hue)
      if (isPro) {
        const dotColor = `hsl(${hue.toFixed(1)} ${saturation}% ${lightness}%)`;
        for (let d = 1; d <= 12; d++) root.style.setProperty(`--logo-dot-${d}`, dotColor);
      }

      livingRafRef.current = requestAnimationFrame(tick);
    };
    livingRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (livingRafRef.current) cancelAnimationFrame(livingRafRef.current);
      livingRafRef.current = null;
    };
  }, [selectedTheme]);

  // changeTheme: apply immediately + persist to localStorage + save to Supabase.
  // Themes are a Pro feature — a non-Pro user can only ever be on the default,
  // so any attempt to switch off it is coerced back to DEFAULT_THEME.
  const changeTheme = async (themeId, customColor = null) => {
    const effectiveId = isProRef.current ? themeId : DEFAULT_THEME;
    const color = effectiveId === 'custom-monochrome' ? (customColor || customMonochromeColor) : null;

    applyById(effectiveId, color);
    localStorage.setItem(LS_KEY, effectiveId);
    sessionStorage.setItem('unifolio_guest_theme', effectiveId);
    if (color != null) localStorage.setItem(LS_MONO_KEY, color);
    else localStorage.removeItem(LS_MONO_KEY);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) await saveToSupabase(user.id, effectiveId, color);
    } catch { /* silent */ }
  };

  const resetToDefaultTheme = () => {
    persistDefaultTheme();
    applyById(DEFAULT_THEME);
  };

  // Pick a fresh random theme right now and apply it. Random theming is a Pro
  // feature — non-Pro users always get the Liquid Glass default instead.
  const setRandomTheme = ({ excludePro = false } = {}) => {
    if (!isProRef.current) {
      applyById(DEFAULT_THEME);
      return DEFAULT_THEME;
    }
    const pick = getRandomTheme({ excludeId: selectedTheme, excludePro });
    applyById(pick);
    return pick;
  };

  const previewTheme = (themeId, customColor = null) => {
    const color = themeId === 'custom-monochrome' ? (customColor || customMonochromeColor) : null;
    applyById(themeId, color, { commit: false });
  };

  const clearThemePreview = () => {
    const committedTheme = committedThemeRef.current || selectedTheme || DEFAULT_THEME;
    const committedMonoColor = committedMonoColorRef.current || customMonochromeColor;
    applyById(committedTheme, committedMonoColor, { commit: false });
  };

  return (
    <ThemeContext.Provider value={{
      selectedTheme,
      changeTheme,
      previewTheme,
      clearThemePreview,
      resetToDefaultTheme,
      setRandomTheme,
      defaultTheme: DEFAULT_THEME,
      chartColors,
      isLoading,
      customMonochromeColor,
      setCustomMonochromeColor: (color) => changeTheme('custom-monochrome', color),
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
