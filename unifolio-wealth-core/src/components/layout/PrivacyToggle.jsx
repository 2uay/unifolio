import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { usePrivacy } from '@/lib/PrivacyContext.jsx';
import { cn } from '@/lib/utils';

export default function PrivacyToggle({ collapsed = false }) {
  const { privacyMode, togglePrivacy } = usePrivacy();

  return (
    <button
      onClick={togglePrivacy}
      title={privacyMode ? 'Privacy on — click to reveal' : 'Hide sensitive values'}
      data-active={privacyMode ? 'true' : 'false'}
      className={cn(
        'glass-button flex items-center justify-center rounded-lg transition-all duration-150',
        privacyMode ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
        collapsed ? 'p-2 w-full' : 'p-1.5'
      )}
    >
      {privacyMode
        ? <EyeOff className="w-3.5 h-3.5" />
        : <Eye className="w-3.5 h-3.5" />
      }
    </button>
  );
}