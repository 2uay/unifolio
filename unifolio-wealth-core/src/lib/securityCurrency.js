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
//   .TO / .NE / .NEO / .V / .CN / .TSX / .CSE / .AQ → CAD
//   anything else                                    → USD
//
// SCOPE: US + Canadian listings only (the app's target audience is
// Canadian/US retail investors). Non-NA assets are out of scope —
// they'll be tagged USD, which is wrong but acceptable; do not extend
// this map until the user explicitly wants non-NA coverage.
// ============================================================

const CA_SUFFIXES = ['.TO', '.NEO', '.NE', '.V', '.CN', '.TSX', '.CSE', '.AQ'];

export function getSecurityCurrency(holdingOrTicker) {
  const t = String(
    typeof holdingOrTicker === 'string'
      ? holdingOrTicker
      : holdingOrTicker?.ticker || holdingOrTicker?.display_ticker || ''
  ).toUpperCase().trim();
  if (!t) return 'USD';
  // Longest-suffix-first match so `.NEO` beats `.NE`, `.TSX` beats `.T`.
  for (const suf of CA_SUFFIXES) {
    if (t.endsWith(suf)) return 'CAD';
  }
  return 'USD';
}
