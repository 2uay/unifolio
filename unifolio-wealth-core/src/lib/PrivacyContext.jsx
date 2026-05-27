import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';

const LS_KEY = 'unifolio_privacy_mode';
const PrivacyContext = createContext(null);

export function PrivacyProvider({ children }) {
  const [privacyMode, setPrivacyMode] = useState(() => localStorage.getItem(LS_KEY) === 'true');

  // Load from Supabase once auth is ready — overrides the localStorage fast-path
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!session?.user) return;
      try {
        const { data } = await supabase
          .from('user_profiles')
          .select('privacy_mode_preference')
          .eq('user_id', session.user.id)
          .single();
        if (data && typeof data.privacy_mode_preference === 'boolean') {
          setPrivacyMode(data.privacy_mode_preference);
          localStorage.setItem(LS_KEY, String(data.privacy_mode_preference));
        }
      } catch { /* stay with localStorage value */ }
    });
    return () => subscription.unsubscribe();
  }, []);

  const togglePrivacy = async () => {
    const newValue = !privacyMode;
    setPrivacyMode(newValue);
    localStorage.setItem(LS_KEY, String(newValue));
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('user_profiles').upsert({
          user_id: user.id,
          privacy_mode_preference: newValue,
          updated_at: new Date().toISOString(),
        });
      }
    } catch { /* silent — localStorage already updated */ }
  };

  const mask = (value, placeholder = '••••••') => privacyMode ? placeholder : value;

  return (
    <PrivacyContext.Provider value={{ privacyMode, togglePrivacy, mask }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  const ctx = useContext(PrivacyContext);
  if (!ctx) throw new Error('usePrivacy must be used within a PrivacyProvider');
  return ctx;
}
