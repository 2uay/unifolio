import React, { useEffect, useState } from 'react';
import { StickyNote } from 'lucide-react';
import { getNote, NOTES_CHANGE_EVENT } from '@/lib/stockNotesStore';
import { cn } from '@/lib/utils';

// Older notes were saved as plain text + the occasional
// `![alt](data:image/...)` markdown-style image. The Notes page now
// writes HTML directly, but we still want the hover preview to render
// embedded images for legacy notes. This converts plain/markdown
// content into HTML the tooltip can show inline.
function noteToHtml(raw) {
  if (!raw) return '';
  if (/<(p|div|br|img|h\d|ul|ol|li|strong|em|b|i|a)[\s>]/i.test(raw)) return raw;
  const withImgs = raw.replace(
    /!\[([^\]]*)\]\((data:image\/[^)]+)\)/g,
    (_, alt, src) => `<p><img src="${src}" alt="${alt}"/></p>`,
  );
  const paragraphs = withImgs
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  return paragraphs || `<p>${withImgs.replace(/\n/g, '<br/>')}</p>`;
}

// Tiny icon shown next to a ticker when the user has saved notes for
// that stock. Hovering reveals a small rendered preview of the note —
// images included — in a floating tooltip. Renders nothing when no
// note exists.
export default function NoteIndicator({ ticker, className }) {
  const [note, setNoteLocal] = useState(() => getNote(ticker));
  const [hover, setHover] = useState(false);

  useEffect(() => {
    setNoteLocal(getNote(ticker));
    const onChange = (e) => {
      if (!e?.detail?.ticker || e.detail.ticker === ticker) {
        setNoteLocal(getNote(ticker));
      }
    };
    window.addEventListener(NOTES_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(NOTES_CHANGE_EVENT, onChange);
  }, [ticker]);

  if (!note) return null;

  const html = noteToHtml(note);

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      tabIndex={0}
      aria-label={`Note for ${ticker}`}
    >
      <StickyNote className="w-3 h-3 text-amber-400/80 hover:text-amber-300 transition-colors cursor-help" />
      {hover && (
        <div
          role="tooltip"
          className="note-preview-tooltip absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 max-w-sm w-max min-w-[240px] rounded-lg border border-border bg-card px-3 py-2.5 shadow-2xl pointer-events-none"
        >
          <span className="block text-[9px] uppercase tracking-wider text-amber-400/80 mb-1.5">Note · {ticker}</span>
          <div
            className="note-preview-body text-[11px] leading-relaxed text-foreground max-h-72 overflow-hidden"
            // The HTML here is user-owned content from their own
            // localStorage — they're only exposing themselves, and
            // anything that gets in there would already imply a much
            // larger compromise. The render is read-only, no script
            // execution surface.
            dangerouslySetInnerHTML={{ __html: html }}
          />
          <style>{`
            .note-preview-body p { margin: 0 0 0.4em; }
            .note-preview-body p:last-child { margin-bottom: 0; }
            .note-preview-body img {
              max-width: 100%;
              max-height: 160px;
              height: auto;
              border-radius: 6px;
              border: 1px solid hsl(var(--border) / 0.5);
              margin: 0.3em 0;
              object-fit: contain;
              display: block;
            }
            .note-preview-body ul, .note-preview-body ol { padding-left: 1.2em; margin: 0 0 0.4em; }
            .note-preview-body a { color: hsl(var(--primary)); text-decoration: underline; }
            .note-preview-body h1, .note-preview-body h2, .note-preview-body h3 { font-weight: 600; margin: 0.4em 0 0.2em; }
          `}</style>
        </div>
      )}
    </span>
  );
}
