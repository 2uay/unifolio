// Lightweight access layer over the localStorage notes that StockNotes
// writes to. Other components (Holdings rows, Watchlist) read from here
// to render a "has-note" indicator without coupling to StockNotes' UI.
//
// Storage shape: { [ticker]: 'note text' }

const STORAGE_KEY = 'unifolio_stock_notes';
const CHANGE_EVENT = 'unifolio:stock-notes-changed';

function loadAll() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
}

export function getNote(ticker) {
  if (!ticker) return '';
  const all = loadAll();
  return (all[ticker] || '').trim();
}

export function hasNote(ticker) {
  return getNote(ticker).length > 0;
}

export function setNote(ticker, value) {
  if (!ticker) return;
  const all = loadAll();
  const trimmed = (value || '').trim();
  if (trimmed) all[ticker] = trimmed;
  else delete all[ticker];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { ticker } }));
  } catch { /* quota or disabled localStorage — silent */ }
}

export const NOTES_CHANGE_EVENT = CHANGE_EVENT;
