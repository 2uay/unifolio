// ============================================================
// Unifolio Tax Engine
// Computes capital gains, dividend income, ACB, superficial
// losses, and FX adjustments from realized positions + transactions.
// Focused on Canadian tax context (T5008, ACB, superficial loss rule).
// ============================================================

function getYear(dateStr) {
  if (!dateStr) return null;
  return new Date(dateStr).getFullYear();
}

function daysBetween(d1, d2) {
  return Math.abs(new Date(d1) - new Date(d2)) / (1000 * 60 * 60 * 24);
}

const REGISTERED_ACCOUNT_TYPES = ['TFSA', 'RRSP', 'FHSA', 'LIRA'];

// ─── FX HELPER ────────────────────────────────────────────────
// Canadian tax is computed in the reporting (base) currency. Capital gains,
// the 50% taxable inclusion, and dividend income MUST all be summed in a
// single currency — never mix USD and CAD amounts (CLAUDE.md, HOLDINGS_MATH.md
// §13). Callers pass an `fx` converter so each event is translated before it
// is added to an annual total.
//
// `fx` is `(amount, fromCurrency, date) => amountInBaseCurrency`. The optional
// `date` lets a date-aware converter use the event-date rate for these
// path-dependent figures (HOLDINGS_MATH.md §13); a flat converter that ignores
// `date` (e.g. CurrencyContext's `convert`, which uses today's rate) is an
// accepted approximation and still correct to first order. When no converter
// is supplied the amount is returned unchanged — same-currency portfolios are
// unaffected and the function stays backward compatible.

const IDENTITY_FX = (amount) => amount;

function normalizeFxOptions(opts) {
  // Accept either a bare converter function or an { fx, baseCurrency } object.
  if (typeof opts === 'function') return { fx: opts, baseCurrency: 'CAD' };
  const { fx, baseCurrency = 'CAD' } = opts || {};
  return { fx: typeof fx === 'function' ? fx : IDENTITY_FX, baseCurrency };
}

function toBase(fx, amount, fromCurrency, date) {
  const n = amount ?? 0;
  if (!Number.isFinite(n) || n === 0) return 0;
  const converted = fx(n, fromCurrency || 'CAD', date);
  return Number.isFinite(converted) ? converted : n;
}

// ─── CAPITAL GAINS ────────────────────────────────────────────

/**
 * Annual realized capital gains/losses, summed in the reporting currency.
 *
 * @param {Array}  realizedPositions  Closed positions (each has `currency`,
 *                                    `close_date`, `realized_gain_loss_amount`).
 * @param {Array}  accounts           Account records (for registered detection).
 * @param {Object|Function} [fxOptions]  `{ fx, baseCurrency }` or a bare `fx`
 *                                    converter `(amount, from, date) => base`.
 *                                    Omit for legacy single-currency behavior.
 */
export function calcCapitalGainsByYear(realizedPositions, accounts, fxOptions) {
  const { fx, baseCurrency } = normalizeFxOptions(fxOptions);
  const accountMap = {};
  (accounts || []).forEach(a => { accountMap[a.id] = a; });

  const byYear = {};

  (realizedPositions || []).forEach(pos => {
    const year = getYear(pos.close_date);
    if (!year) return;

    const acc = accountMap[pos.account_id];
    const accountType = acc?.account_type ?? acc?.type ?? '';
    const isRegistered = REGISTERED_ACCOUNT_TYPES.includes(accountType);

    if (!byYear[year]) byYear[year] = { year, gains: [], losses: [], dividends: [], taxableGain: 0, sheltered: 0, baseCurrency };

    const currency = pos.currency ?? 'USD';
    const gl = pos.realized_gain_loss_amount ?? (pos.total_sale_value - pos.total_cost_basis);
    const glNative = gl ?? 0;
    // Translate the realized G/L to the reporting currency on the close date
    // before it touches any annual total. Each position keeps its native
    // figures so the per-row detail table can still show native values.
    const glBase = toBase(fx, glNative, currency, pos.close_date);
    const entry = {
      id: pos.id,
      ticker: pos.ticker,
      name: pos.name,
      quantity: pos.quantity,
      openDate: pos.open_date,
      closeDate: pos.close_date,
      costBasis: pos.total_cost_basis ?? 0,
      proceeds: pos.total_sale_value ?? 0,
      costBasisBase: toBase(fx, pos.total_cost_basis ?? 0, currency, pos.close_date),
      proceedsBase: toBase(fx, pos.total_sale_value ?? 0, currency, pos.close_date),
      realizedGL: glNative,
      realizedGLBase: glBase,
      currency,
      baseCurrency,
      accountType,
      isRegistered,
      holdingDays: pos.holding_period_days ?? (pos.open_date && pos.close_date ? daysBetween(pos.open_date, pos.close_date) : null),
      superficialLoss: false,
    };

    if (isRegistered) {
      byYear[year].sheltered += Math.abs(glBase);
    } else if (glBase >= 0) {
      byYear[year].gains.push(entry);
      byYear[year].taxableGain += glBase;
    } else {
      byYear[year].losses.push(entry);
      byYear[year].taxableGain += glBase;
    }
  });

  return byYear;
}

// ─── DIVIDEND INCOME ──────────────────────────────────────────

/**
 * Annual dividend/interest income, summed in the reporting currency.
 *
 * @param {Array}  transactions  Transaction records (each has `currency`, `date`).
 * @param {Array}  accounts      Account records (for registered detection).
 * @param {Object|Function} [fxOptions]  `{ fx, baseCurrency }` or a bare `fx`
 *                                converter. Omit for legacy single-currency
 *                                behavior.
 */
export function calcDividendsByYear(transactions, accounts, fxOptions) {
  const { fx, baseCurrency } = normalizeFxOptions(fxOptions);

  const accountMap = {};
  (accounts || []).forEach(a => { accountMap[a.id] = a; });

  const byYear = {};

  (transactions || []).filter(t => t.transaction_type === 'Dividend' || t.transaction_type === 'Interest').forEach(t => {
    const year = getYear(t.date);
    if (!year) return;

    const acc = accountMap[t.account_id];
    const accountType = acc?.account_type ?? '';
    const isRegistered = REGISTERED_ACCOUNT_TYPES.includes(accountType);

    if (!byYear[year]) byYear[year] = { year, entries: [], total: 0, taxable: 0, sheltered: 0, baseCurrency };

    const currency = t.currency ?? 'USD';
    const amount = t.total_amount ?? 0;
    // Convert each dividend on its transaction date before adding to any total
    // (HOLDINGS_MATH.md §8 — dividends use the event-date rate).
    const amountBase = toBase(fx, amount, currency, t.date);
    byYear[year].entries.push({
      date: t.date,
      ticker: t.ticker || '',
      type: t.transaction_type,
      amount,
      amountBase,
      currency,
      baseCurrency,
      accountType,
      isRegistered,
      notes: t.notes ?? '',
    });
    byYear[year].total += amountBase;
    if (isRegistered) byYear[year].sheltered += amountBase;
    else byYear[year].taxable += amountBase;
  });

  return byYear;
}

// ─── SUPERFICIAL LOSS DETECTION ───────────────────────────────

export function detectSuperficialLosses(realizedPositions, transactions) {
  const warnings = [];

  const sellTxns = (transactions || []).filter(t => t.transaction_type === 'Sell' && t.ticker);
  const buyTxns = (transactions || []).filter(t => t.transaction_type === 'Buy' && t.ticker);

  // Also use realized positions as sell events
  const sellEvents = [
    ...sellTxns.map(t => ({ ticker: t.ticker?.toUpperCase(), date: t.date, type: 'transaction' })),
    ...(realizedPositions || []).filter(r => (r.realized_gain_loss_amount ?? 0) < 0).map(r => ({ ticker: r.ticker?.toUpperCase(), date: r.close_date, type: 'realized', gl: r.realized_gain_loss_amount })),
  ];

  sellEvents.forEach(sell => {
    if (!sell.date || !sell.ticker) return;

    // Check if there was a buy of the same ticker within 30 days before or after
    const nearbyBuys = buyTxns.filter(buy =>
      buy.ticker?.toUpperCase() === sell.ticker &&
      daysBetween(sell.date, buy.date) <= 30
    );

    if (nearbyBuys.length > 0) {
      // Check if the sell was a loss
      const realizedLoss = realizedPositions?.find(r =>
        r.ticker?.toUpperCase() === sell.ticker &&
        r.close_date === sell.date &&
        (r.realized_gain_loss_amount ?? 0) < 0
      );

      if (realizedLoss) {
        warnings.push({
          ticker: sell.ticker,
          sellDate: sell.date,
          lossAmount: realizedLoss.realized_gain_loss_amount,
          nearbyBuys: nearbyBuys.map(b => ({ date: b.date, quantity: b.quantity, price: b.price })),
          message: `Sold ${sell.ticker} at a loss on ${sell.date}. Repurchased within 30 days — this may be a superficial loss under Canadian tax rules (ACB adjusted, loss deferred).`,
        });
      }
    }
  });

  return warnings;
}

// ─── ACB PER TICKER ───────────────────────────────────────────

export function calcACBByTicker(holdings, transactions) {
  const acbMap = {};

  // Seed from purchase_history in holdings
  (holdings || []).forEach(h => {
    const ticker = h.ticker?.toUpperCase();
    if (!ticker) return;
    if (!acbMap[ticker]) acbMap[ticker] = { ticker, lots: [], totalShares: 0, totalCost: 0, acb: 0 };

    (h.purchase_history || []).forEach(lot => {
      const qty = lot.qty ?? lot.quantity ?? 0;
      const price = lot.price ?? 0;
      acbMap[ticker].lots.push({ date: lot.date, qty, price, totalCost: qty * price });
      acbMap[ticker].totalShares += qty;
      acbMap[ticker].totalCost += qty * price;
    });
  });

  // Layer in buy transactions not covered by purchase_history
  (transactions || []).filter(t => t.transaction_type === 'Buy' && t.ticker).forEach(t => {
    const ticker = t.ticker.toUpperCase();
    if (!acbMap[ticker]) acbMap[ticker] = { ticker, lots: [], totalShares: 0, totalCost: 0, acb: 0 };
    // Only add if this transaction isn't already reflected in purchase_history (simple heuristic: check quantity)
    const qty = t.quantity ?? 0;
    const cost = t.total_amount ?? (qty * (t.price ?? 0));
    // Add only if not already counted (simplified — a real implementation would reconcile by date)
    if (!acbMap[ticker].lots.find(l => l.date === t.date && Math.abs(l.qty - qty) < 0.01)) {
      acbMap[ticker].lots.push({ date: t.date, qty, price: t.price ?? 0, totalCost: cost });
      acbMap[ticker].totalShares += qty;
      acbMap[ticker].totalCost += cost;
    }
  });

  // Compute ACB per share
  Object.values(acbMap).forEach(entry => {
    entry.acb = entry.totalShares > 0 ? entry.totalCost / entry.totalShares : 0;
    entry.lots = entry.lots.sort((a, b) => new Date(a.date) - new Date(b.date));
  });

  return acbMap;
}

// ─── ANNUAL SUMMARY ───────────────────────────────────────────

/**
 * Per-year tax summary. All money figures are expressed in the reporting
 * (base) currency once an `fxOptions` converter is supplied — capital gains,
 * the 50% taxable inclusion, and dividend income are no longer a meaningless
 * mix of USD and CAD.
 *
 * @param {Array}  realizedPositions
 * @param {Array}  transactions
 * @param {Array}  accounts
 * @param {Object|Function} [fxOptions]  `{ fx, baseCurrency }` or a bare `fx`
 *                                converter `(amount, from, date) => base`.
 */
export function calcTaxSummary(realizedPositions, transactions, accounts, fxOptions) {
  const { fx, baseCurrency } = normalizeFxOptions(fxOptions);
  const fxOpts = { fx, baseCurrency };

  const gainsByYear = calcCapitalGainsByYear(realizedPositions, accounts, fxOpts);
  const dividendsByYear = calcDividendsByYear(transactions, accounts, fxOpts);
  const superficialWarnings = detectSuperficialLosses(realizedPositions, transactions);

  // Get union of all years
  const years = [...new Set([...Object.keys(gainsByYear), ...Object.keys(dividendsByYear)])].map(Number).sort((a, b) => b - a);

  return years.map(year => {
    const gains = gainsByYear[year] || { gains: [], losses: [], taxableGain: 0, sheltered: 0 };
    const divs = dividendsByYear[year] || { entries: [], taxable: 0, sheltered: 0 };
    const netTaxableGain = gains.taxableGain;
    const taxableInclusion = netTaxableGain > 0 ? netTaxableGain * 0.5 : 0; // Canada: 50% inclusion rate

    return {
      year,
      baseCurrency,
      netTaxableGain,
      taxableInclusion,
      taxableGains: gains.gains,
      taxableLosses: gains.losses,
      shelteredAmount: gains.sheltered,
      dividendIncome: divs.taxable,
      dividendSheltered: divs.sheltered,
      dividendEntries: divs.entries,
      superficialWarnings: superficialWarnings.filter(w => getYear(w.sellDate) === year),
    };
  });
}

// ─── CSV EXPORT ───────────────────────────────────────────────

// Quote a CSV cell when it contains a comma, double-quote, or newline so that
// security names / notes with embedded commas cannot shift subsequent columns.
export function csvField(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportT5008CSV(realizedPositions, accounts) {
  const accountMap = {};
  (accounts || []).forEach(a => { accountMap[a.id] = a; });

  const lines = [
    'Box 20 (Proceeds),Box 21 (Cost),Box 30 (Gain/Loss),Security,Quantity,Currency,Account Type,Settlement Date',
    ...(realizedPositions || []).map(pos => {
      const acc = accountMap[pos.account_id];
      const accountType = acc?.account_type ?? '';
      return [
        pos.total_sale_value ?? '',
        pos.total_cost_basis ?? '',
        pos.realized_gain_loss_amount ?? '',
        pos.ticker ?? '',
        pos.quantity ?? '',
        pos.currency ?? '',
        accountType,
        pos.close_date ?? '',
      ].map(csvField).join(',');
    }),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `unifolio-t5008-${new Date().getFullYear()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
