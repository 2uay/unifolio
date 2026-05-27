import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, StickyNote, Plus, Trash2, Image as ImageIcon, X, Check } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import { getNote, setNote, NOTES_CHANGE_EVENT } from '@/lib/stockNotesStore';

const STORAGE_KEY = 'unifolio_stock_notes';
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

function loadAllNotes() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Treat stored notes as HTML. Older notes were plain text + the
// occasional `![alt](data:image/...)` markdown — promote those to
// HTML on the fly so the editor renders them correctly without a
// one-time migration step.
function noteToHtml(raw) {
  if (!raw) return '';
  // If it already looks like HTML, pass through.
  if (/<(p|div|br|img|h\d|ul|ol|li|strong|em|b|i|a)[\s>]/i.test(raw)) return raw;
  // Promote markdown-style image embeds.
  const withImgs = raw.replace(
    /!\[([^\]]*)\]\((data:image\/[^)]+)\)/g,
    (_, alt, src) => `<p><img src="${src}" alt="${alt}" /></p>`,
  );
  // Turn double newlines into paragraphs.
  const paragraphs = withImgs
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  return paragraphs || `<p>${withImgs.replace(/\n/g, '<br/>')}</p>`;
}

function htmlToSnippet(html, n = 100) {
  if (!html) return '';
  const stripped = String(html)
    .replace(/<img[^>]*>/g, '🖼 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length <= n) return stripped;
  return stripped.slice(0, n).trimEnd() + '…';
}

function isImageFile(f) {
  return f && f.type && f.type.startsWith('image/');
}

export default function Notes() {
  const { holdings } = usePortfolioData();
  const [notesMap, setNotesMap] = useState(() => loadAllNotes());
  const [activeTicker, setActiveTicker] = useState(null);
  const [search, setSearch] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [zoomImage, setZoomImage] = useState(null); // src to render in modal
  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const saveTimerRef = useRef(null);

  // Pull external changes into our local copy (e.g., StockNotes
  // tab in a research popup edits the same store).
  useEffect(() => {
    const onChange = () => setNotesMap(loadAllNotes());
    window.addEventListener(NOTES_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(NOTES_CHANGE_EVENT, onChange);
  }, []);

  // Pick an initial active ticker — first with a note, else first holding.
  useEffect(() => {
    if (activeTicker) return;
    const tickers = Object.keys(notesMap).filter(t => notesMap[t]?.trim().length > 0);
    if (tickers.length > 0) { setActiveTicker(tickers[0]); return; }
    const firstHolding = holdings?.find(h => h.ticker)?.ticker;
    if (firstHolding) setActiveTicker(firstHolding);
  }, [notesMap, holdings, activeTicker]);

  // When the active ticker changes, swap the editor contents to
  // whatever is stored for that ticker. We write to innerHTML
  // directly because the editor is uncontrolled (contentEditable).
  useEffect(() => {
    if (!editorRef.current) return;
    const stored = activeTicker ? getNote(activeTicker) : '';
    editorRef.current.innerHTML = noteToHtml(stored);
    setDirty(false);
  }, [activeTicker]);

  const flushSave = useCallback(() => {
    if (!activeTicker || !editorRef.current) return;
    const html = editorRef.current.innerHTML;
    // contentEditable empty state is literally <br> — treat as empty.
    const cleaned = (html === '<br>' || html === '<br/>' || html === '<p><br></p>') ? '' : html;
    setNote(activeTicker, cleaned);
    setNotesMap(loadAllNotes());
    setDirty(false);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1200);
  }, [activeTicker]);

  // Auto-save on input, debounced so we don't thrash localStorage.
  const handleInput = () => {
    setDirty(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flushSave, 600);
  };

  // Save on blur — guarantees no edit is lost when the user
  // clicks away mid-typing.
  const handleBlur = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    flushSave();
  };

  // Insert one or more image files at the current selection. Works
  // for drag-drop, paste, and the toolbar file picker.
  const insertImages = useCallback(async (files) => {
    if (!editorRef.current) return;
    const images = Array.from(files).filter(isImageFile);
    if (images.length === 0) return;
    editorRef.current.focus();
    for (const file of images) {
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(`${file.name} is too large`, { description: 'Images must be under 1.5 MB.' });
        continue;
      }
      try {
        const dataUrl = await fileToDataUrl(file);
        // execCommand is deprecated but still the most reliable way to
        // insert at the current caret in a contentEditable across all
        // browsers without pulling in a heavy editor framework.
        const html = `<p><img src="${dataUrl}" alt="${file.name}" /></p><p><br/></p>`;
        document.execCommand('insertHTML', false, html);
      } catch (err) {
        toast.error('Could not insert image', { description: err?.message || 'Unknown error' });
      }
    }
    setDirty(true);
    flushSave();
  }, [flushSave]);

  // Drag-and-drop directly onto the editor surface.
  const handleDrop = (e) => {
    if (!e.dataTransfer?.files?.length) return;
    const files = Array.from(e.dataTransfer.files).filter(isImageFile);
    if (files.length === 0) return;
    e.preventDefault();
    insertImages(files);
  };
  const handleDragOver = (e) => {
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  };

  // Paste from clipboard (e.g., Cmd+V a screenshot).
  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const it of items) {
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (isImageFile(f)) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      insertImages(files);
    }
  };

  // Double-click an image to open the zoom modal.
  const handleEditorClick = (e) => {
    const target = e.target;
    if (target?.tagName === 'IMG' && e.detail === 2) {
      e.preventDefault();
      setZoomImage(target.getAttribute('src'));
    }
  };

  // Ctrl/Cmd-S → manual save shortcut.
  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      flushSave();
      toast.success('Note saved', { description: activeTicker });
    }
  };

  const handleNewNote = () => {
    const ticker = window.prompt('Ticker for the new note (e.g. AAPL):');
    if (!ticker) return;
    const upper = ticker.toUpperCase().trim();
    if (!upper) return;
    setActiveTicker(upper);
    setTimeout(() => editorRef.current?.focus(), 50);
  };

  const handleDelete = () => {
    if (!activeTicker) return;
    if (!window.confirm(`Delete note for ${activeTicker}?`)) return;
    setNote(activeTicker, '');
    setNotesMap(loadAllNotes());
    if (editorRef.current) editorRef.current.innerHTML = '';
    setDirty(false);
    toast.success('Note deleted', { description: activeTicker });
  };

  // Sidebar list — tickers with notes first, then held tickers.
  const tickerList = useMemo(() => {
    const noted = new Set(Object.keys(notesMap).filter(t => notesMap[t]?.trim().length > 0));
    const heldTickers = new Set((holdings || []).map(h => h.ticker).filter(Boolean));
    const withNotes = [...noted].sort();
    const heldOnly = [...heldTickers].filter(t => !noted.has(t)).sort();
    const all = [...withNotes, ...heldOnly];
    if (!search.trim()) return all;
    const q = search.trim().toLowerCase();
    return all.filter(t => t.toLowerCase().includes(q));
  }, [notesMap, holdings, search]);

  const activeHolding = useMemo(
    () => (holdings || []).find(h => h.ticker === activeTicker) || null,
    [holdings, activeTicker]
  );

  const noteCount = Object.values(notesMap).filter(t => t?.trim().length > 0).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notes"
        description="Write per-stock research notes — drag images straight in, double-click any image to zoom."
      />

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4 min-h-[70vh]">
        {/* Sidebar */}
        <div className="bg-card rounded-xl border border-border/50 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-border/50 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/60" />
                <Input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search ticker…"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Button variant="outline" size="sm" className="h-8 px-2 gap-1" onClick={handleNewNote} title="New note">
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground/70">
              {noteCount} note{noteCount === 1 ? '' : 's'} · {tickerList.length} ticker{tickerList.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex-1 overflow-y-auto">
            {tickerList.length === 0 ? (
              <p className="px-4 py-6 text-xs text-muted-foreground/60 italic text-center">No tickers match.</p>
            ) : (
              tickerList.map(ticker => {
                const noteText = notesMap[ticker] || '';
                const hasNote = noteText.trim().length > 0;
                const isActive = ticker === activeTicker;
                return (
                  <button
                    key={ticker}
                    onClick={() => setActiveTicker(ticker)}
                    className={cn(
                      'w-full flex items-start gap-2 px-3 py-2.5 text-left border-b border-border/30 transition-colors',
                      isActive ? 'bg-primary/10 border-l-2 border-l-primary' : 'hover:bg-secondary/40',
                    )}
                  >
                    <StickyNote className={cn(
                      'w-3.5 h-3.5 mt-0.5 flex-shrink-0',
                      hasNote ? 'text-amber-400/80' : 'text-muted-foreground/30',
                    )} />
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-bold text-xs text-foreground block">{ticker}</span>
                      <p className="text-[10px] text-muted-foreground/70 mt-0.5 line-clamp-2 leading-snug">
                        {hasNote ? htmlToSnippet(noteText, 80) : 'No note yet'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Editor */}
        <div className="bg-card rounded-xl border border-border/50 flex flex-col overflow-hidden">
          {!activeTicker ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center">
              <div className="space-y-2">
                <StickyNote className="w-8 h-8 text-muted-foreground/30 mx-auto" />
                <p className="text-sm text-muted-foreground">Select a ticker from the left to start writing.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-border/50 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-mono font-bold text-lg text-foreground">{activeTicker}</p>
                  {activeHolding?.name && (
                    <p className="text-xs text-muted-foreground truncate max-w-md">{activeHolding.name}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {dirty && <span className="text-[11px] text-amber-400">Saving…</span>}
                  {!dirty && savedFlash && (
                    <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> Saved
                    </span>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => { insertImages(e.target.files); e.target.value = ''; }}
                  />
                  <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => fileInputRef.current?.click()}>
                    <ImageIcon className="w-3.5 h-3.5" /> Add image
                  </Button>
                  {(notesMap[activeTicker] || '').trim().length > 0 && (
                    <Button variant="ghost" size="sm" className="h-8 text-xs gap-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10" onClick={handleDelete}>
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </Button>
                  )}
                </div>
              </div>

              {/* The editor surface — single area, drag images straight in.
                  contentEditable + execCommand is deliberately old-school
                  but reliable for image-insertion at the caret without
                  pulling in a 200KB rich-text framework. */}
              <div
                ref={editorRef}
                className="notes-editor flex-1 overflow-y-auto p-6 outline-none text-sm leading-relaxed text-foreground"
                contentEditable
                suppressContentEditableWarning
                spellCheck
                onInput={handleInput}
                onBlur={handleBlur}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onPaste={handlePaste}
                onClick={handleEditorClick}
                onKeyDown={handleKeyDown}
                data-placeholder={`Write your thoughts on ${activeTicker} here. Drag and drop images, or paste screenshots directly.`}
              />
            </>
          )}
        </div>
      </div>

      {/* Image zoom modal */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-sm flex items-center justify-center p-6 cursor-zoom-out"
          onClick={() => setZoomImage(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            onClick={(e) => { e.stopPropagation(); setZoomImage(null); }}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomImage}
            alt="Zoomed note image"
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl cursor-default"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Editor styling — paragraphs, images, placeholder. Scoped via
          .notes-editor so we don't bleed onto other contentEditable
          surfaces (e.g. inline edits elsewhere). */}
      <style>{`
        .notes-editor[data-placeholder]:empty::before {
          content: attr(data-placeholder);
          color: hsl(var(--muted-foreground) / 0.5);
          pointer-events: none;
        }
        .notes-editor p { margin: 0 0 0.85em; }
        .notes-editor img {
          max-width: 100%;
          max-height: 420px;
          height: auto;
          border-radius: 0.5rem;
          border: 1px solid hsl(var(--border) / 0.5);
          margin: 0.5em 0;
          cursor: zoom-in;
          object-fit: contain;
        }
        .notes-editor img:hover {
          outline: 2px solid hsl(var(--primary) / 0.45);
          outline-offset: 2px;
        }
        .notes-editor a { color: hsl(var(--primary)); text-decoration: underline; }
        .notes-editor ul, .notes-editor ol { padding-left: 1.5em; margin: 0 0 0.85em; }
        .notes-editor h1, .notes-editor h2, .notes-editor h3 { font-weight: 600; margin: 0.6em 0 0.3em; }
        .notes-editor h1 { font-size: 1.35em; }
        .notes-editor h2 { font-size: 1.15em; }
        .notes-editor h3 { font-size: 1.05em; }
      `}</style>
    </div>
  );
}
