import React from 'react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

// The base Switch already uses a vivid emerald ON-state + glow that
// reads clearly on every theme — light, dark, or branded. Keeping a
// thin wrapper around it so existing call-sites don't have to change.
export default function ThemedSwitch({ id, checked, onCheckedChange, className, ...props }) {
  return (
    <Switch
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      className={cn('transition-colors duration-200', className)}
      {...props}
    />
  );
}