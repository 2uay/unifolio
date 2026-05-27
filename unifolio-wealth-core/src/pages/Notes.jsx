import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, StickyNote, Plus, Trash2, Image as ImageIcon, Save, Check } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { usePortfolioData } from '@/lib/PortfolioDataContext';
import { getNote, setNote, NOTES_CHANGE_EVENT } from '@/lib/stockNotesStore';

const STORAGE_KEY = 'unifolio_stock_notes';

function loadAllNotes() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
}

function snippet(text, n = 140) {
  const stripped = String(text || '').replace(/!\[.*?\]\(data:[^)]+\)/g, '[image]').trim();
  if (stripped.length <= n) return stripped;
  return stripped.slice(0, n).trimEnd() + '…';
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Inline-image markdown ![alt](data:image/...;base64,...) is rendered
// directly; everything else is treated as paragraph text. Keeps the
// renderer dependency-free.
function renderNote(text) {
  if (!text) return null;
  const parts = String(text).split(/(!\[[^\]]*\]\(data:image\/[^)]+\))/g);
  return parts.map((part, i) => {
    const m = part.match(/^!\[([^\]]*)\]\((data:image\/[^)]+)\)$/);
    if (m) {
      return (
        <img
          key={i}
          src={m[2]}
          alt={m[1] || ''}
          className="my-3 max-h-72 rounded-lg border border-border/40 object-contain"
        />
      );
    }
    if (!part.trim()) return null;
    return (
      <p key={i} className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">{part}</p>
    );
  });
}

export default function Notes() {
  const { holdings } = usePortfolioData();
  const [notes, setNotes] = useState(() => loadAllNotes());
  const [activeTicker, setActiveTicker] = useState(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  // Keep our local copy in sync with whatever else writes notes.
  useEffect(() => {
    const onChange = () => setNotes(loadAllNotes());
    window.addEventListener(NOTES_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(NOTES_CHANGE_EVENT, onChange);
  }, []);

  // Pick an initial active ticker — the most recently meaningful note,
  // or the first holding if no notes exist yet.
  useEffect(() => {
    if (activeTicker) return;
    const tickers = Object.keys(notes).filter(t => notes[t]?.trim().length > 0);
    if (tickers.length > 0) {
      setActiveTicker(tickers[0]);
      return;
    }
    const firstHolding = holdings?.find(h => h.ticker)?.ticker;
    if (firstHolding) setActiveTicker(firstHolding);
  }, [notes, holdings, activeTicker]);

  // Reset draft when the active ticker changes
  useEffect(() => {
    if (!activeTicker) { setDraft(''); setDirty(false); return; }
    setDraft(getNote(activeTicker));
    setDirty(false);
  }, [activeTicker]);

  // Tickers list = anything with a saved note + every holding ticker,
  // unioned. Notes-first; then holdings without notes; alphabetical
  // within each group.
  const tickerList = useMemo(() => {
    const noted = new Set(Object.keys(notes).filter(t => notes[t]?.trim().length > 0));
    const heldTickers = new Set((holdings || []).map(h => h.ticker).filter(Boolean));
    const withNotes = [...noted].sort();
    const heldOnly = [...heldTickers].filter(t => !noted.has(t)).sort();
    const all = [...withNotes, ...heldOnly];
    if (!search.trim()) return all;
    const q = search.trim().toLowerCase();
    return all.filter(t => t.toLowerCase().includes(q));
  }, [notes, holdings, search]);

  const activeHolding = useMemo(
    () => (holdings || []).find(h => h.ticker === activeTicker) || null,
    [holdings, activeTicker]
  );

  const handleSave = () => {
    if (!activeTicker) return;
    setNote(activeTicker, draft);
    setNotes(loadAllNotes());
    setDirty(false);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1500);
    toast.success('Note saved', { description: activeTicker });
  };

  const handleDelete = () => {
    if (!activeTicker) return;
    if (!window.confirm(`Delete note for ${activeTicker}?`)) return;
    setNote(activeTicker, '');
    setNotes(loadAllNotes());
    setDraft('');
    setDirty(false);
    toast.success('Note deleted', { description: activeTicker });
  };

  const handleAddImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Not an image file');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      toast.error('Image too large', { description: 'Please choose an image under 1.5 MB.' });
      e.target.value = '';
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      const insertion = `\n\n![${file.name}](${dataUrl})\n\n`;
      const ta = textareaRef.current;
      if (ta) {
        const start = ta.selectionStart ?? draft.length;
        const end = ta.selectionEnd ?? draft.length;
        const next = draft.slice(0, start) + insertion + draft.slice(end);
        setDraft(next);
        setDirty(true);
        // Move caret after the inserted image
        setTimeout(() => {
          ta.focus();
          const pos = start + insertion.length;
          ta.setSelectionRange(pos, pos);
        }, 0);
      } else {
        setDraft(d => d + insertion);
        setDirty(true);
      }
    } catch (err) {
      toast.error('Could not load image', { description: err?.message || 'Unknown error' });
    } finally {
      e.target.value = '';
    }
  };

  const handleNewNote = () => {
    const ticker = window.prompt('Ticker for the new note (e.g. AAPL):');
    if (!ticker) return;
    const upper = ticker.toUpperCase().trim();
    if (!upper) return;
    setActiveTicker(upper);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notes"
        description="Write, edit, and organize your research notes per stock — add images, links, and reasoning you want to remember."
      />

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4 min-h-[60vh]">
        {/* Sidebar — ticker list */}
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
              {Object.values(notes).filter(t => t?.trim().length > 0).length} note{Object.values(notes).filter(t => t?.trim().length > 0).length === 1 ? '' : 's'} ·
              {' '}{tickerList.length} ticker{tickerList.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex-1 overflow-y-auto">
            {tickerList.length === 0 ? (
              <p className="px-4 py-6 text-xs text-muted-foreground/60 italic text-center">No tickers match.</p>
            ) : (
              tickerList.map(ticker => {
                const noteText = notes[ticker] || '';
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
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-xs text-foreground">{ticker}</span>
                        {hasNote && <span className="text-[9px] text-muted-foreground/60">{noteText.length}c</span>}
                      </div>
                      <p className="text-[10px] text-muted-foreground/70 mt-0.5 line-clamp-2 leading-snug">
                        {hasNote ? snippet(noteText, 80) : 'No note yet'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Editor + preview */}
        <div className="bg-card rounded-xl border border-border/50 flex flex-col overflow-hidden">
          {!activeTicker ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center">
              <div className="space-y-2">
                <StickyNote className="w-8 h-8 text-muted-foreground/30 mx-auto" />
                <p className="text-sm text-muted-foreground">Select a ticker from the left to start a note.</p>
              </div>
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="px-4 py-3 border-b border-border/50 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-mono font-bold text-lg text-foreground">{activeTicker}</p>
                  {activeHolding?.name && (
                    <p className="text-xs text-muted-foreground truncate max-w-md">{activeHolding.name}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAddImage}
                  />
                  <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => fileInputRef.current?.click()}>
                    <ImageIcon className="w-3.5 h-3.5" /> Add image
                  </Button>
                  {(notes[activeTicker] || '').trim().length > 0 && (
                    <Button variant="ghost" size="sm" className="h-8 text-xs gap-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10" onClick={handleDelete}>
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </Button>
                  )}
                  <Button
                    variant={dirty ? 'default' : 'outline'}
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={handleSave}
                    disabled={!dirty}
                  >
                    {savedFlash ? <><Check className="w-3.5 h-3.5" /> Saved</> : <><Save className="w-3.5 h-3.5" /> Save</>}
                  </Button>
                </div>
              </div>

              {/* Editor + preview split */}
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 overflow-hidden">
                {/* Editor */}
                <div className="flex flex-col border-b lg:border-b-0 lg:border-r border-border/50">
                  <div className="px-3 py-2 border-b border-border/30 flex items-center justify-between">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Edit</p>
                    {dirty && <span className="text-[10px] text-amber-400">Unsaved</span>}
                  </div>
                  <textarea
                    ref={textareaRef}
                    value={draft}
                    onChange={e => { setDraft(e.target.value); setDirty(true); }}
                    onKeyDown={e => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
                        e.preventDefault();
                        handleSave();
                      }
                    }}
                    placeholder={`Write your notes on ${activeTicker} here…\n\nWhy you bought, your thesis, key risks, levels you care about. Add images with the button above.`}
                    className="flex-1 resize-none bg-transparent text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/50 p-4 outline-none font-mono"
                  />
                </div>

                {/* Preview */}
                <div className="flex flex-col">
                  <div className="px-3 py-2 border-b border-border/30">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Preview</p>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 space-y-2">
                    {draft.trim().length === 0 ? (
                      <p className="text-xs text-muted-foreground/40 italic">Nothing to preview yet.</p>
                    ) : (
                      renderNote(draft)
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
