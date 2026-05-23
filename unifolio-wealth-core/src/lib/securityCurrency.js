// ============================================================
// Derive a security's TRUE native currency from its ticker.
//
// The stored `holding.currency` field is unreliable — legacy csvParser
// code falls back to `account.currency || 'CAD'` for the security
// currency, so a USD stock held in a CAD account ends up tagged
// `currency: 'CAD'`. Every downstream FX conversion that trusted that
// field was a no-op, producing the symptom: avg price shows the USD
// number but the column header says CAD.
//
// The ticker is the authoritative signal:
//   .TO / .NE / .V / .CN  → Canadian listing → CAD
//   anything else         → US listing       → USD
//
// This handles the 99% case the app targets (Canadian investors holding
// US + Canadian equities). Non-NA listings are not yet a concern; when
// they become one, extend this map rather than re-trusting h.currency.
// ============================================================

const CA_SUFFIXES = ['.TO', '.NE', '.V', '.CN', '.TSX', '.CSE', '.AQ'];

export function getSecurityCurrency(holdingOrTicker) {
  const t = String(
    typeof holdingOrTicker === 'string'
      ? holdingOrTicker
      : holdingOrTicker?.ticker || holdingOrTicker?.display_ticker || ''
  ).toUpperCase();
  if (!t) return 'USD';
  for (const suf of CA_SUFFIXES) {
    if (t.endsWith(suf)) return 'CAD';
  }
  return 'USD';
}
