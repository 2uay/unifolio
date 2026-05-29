import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { cn } from '@/lib/utils';

export default function PrivacyToggle({ collapsed = false }) {
  const { privacyMode, togglePrivacy } = usePrivacy();

  const label = privacyMode ? 'Privacy on — click to reveal' : 'Hide sensitive values';
  return (
    <button
      onClick={togglePrivacy}
      title={label}
      aria-label={label}
      aria-pressed={privacyMode}
      data-active={privacyMode ? 'true' : 'false'}
      className={cn(
        'glass-button flex items-center justify-center rounded-lg transition-all duration-150',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        privacyMode ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
        collapsed ? 'p-2 w-full' : 'p-1.5'
      )}
    >
      {privacyMode
        ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
        : <Eye className="w-3.5 h-3.5" aria-hidden="true" />
      }
    </button>
  );
}