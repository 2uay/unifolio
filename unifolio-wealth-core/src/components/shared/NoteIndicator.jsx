import React, { useEffect, useState } from 'react';
import { StickyNote } from 'lucide-react';
import { getNote, NOTES_CHANGE_EVENT } from '@/lib/stockNotesStore';
import { cn } from '@/lib/utils';

// Tiny icon shown next to a ticker when the user has saved notes for
// that stock. Hovering reveals the note content in a floating tooltip.
// Renders nothing when no note exists — caller never has to gate it.
export default function NoteIndicator({ ticker, className }) {
  const [note, setLocalNote] = useState(() => getNote(ticker));
  const [hover, setHover] = useState(false);

  useEffect(() => {
    setLocalNote(getNote(ticker));
    const onChange = (e) => {
      if (!e?.detail?.ticker || e.detail.ticker === ticker) {
        setLocalNote(getNote(ticker));
      }
    };
    window.addEventListener(NOTES_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(NOTES_CHANGE_EVENT, onChange);
  }, [ticker]);

  if (!note) return null;

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      tabIndex={0}
      aria-label={`Note: ${note}`}
    >
      <StickyNote className="w-3 h-3 text-amber-400/80 hover:text-amber-300 transition-colors cursor-help" />
      {hover && (
        <span
          role="tooltip"
          className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 max-w-xs w-max min-w-[180px] rounded-lg border border-border bg-card px-3 py-2 text-[11px] leading-relaxed text-foreground shadow-2xl whitespace-pre-wrap pointer-events-none"
        >
          <span className="block text-[9px] uppercase tracking-wider text-amber-400/80 mb-1">Note</span>
          {note}
        </span>
      )}
    </span>
  );
}
