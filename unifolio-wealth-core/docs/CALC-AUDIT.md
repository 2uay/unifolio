# Calculation-Engine Correctness Audit (T03)

Audit of every Unifolio calculation engine against `docs/HOLDINGS_MATH.md` and
against each engine's own stated logic. Scope: `transactionEngine.js`,
`stackingEngine.js`, `etfEquivalenceMap.js`, the holdings-enrichment path
(`PortfolioDataContext.jsx` / `enrichHoldingsWithMarketData`), `taxEngine.js`,
the ETF X-Ray engine (`etfOverlapEngine.js`), plus the supporting engines that
feed them.

Two clear, isolated bugs were fixed directly (see "Fixed" below). Everything
else is reported here because the fix is either ambiguous, requires a signature
change, or risks double-counting — i.e. it is not safe to change blind.

---

## Fixed directly in this branch

### F1. Transfer-in cost-basis FX used the wrong date — `transactionEngine.js`
`fx_to_base` for a transfer-in lot was always computed for the transfer (landing)
date. When the lot is priced from a linked source buy, its `date` is set to the
original buy date (`linkedDate`), but the FX rate stayed on the transfer date.
`cost_basis_base` (which sums `qty × price × fx_to_base`) therefore translated
linked-transfer lots at the wrong-date rate. HOLDINGS_MATH.md §13 requires
path-dependent figures to use the event-date rate. Fix: recompute `fx_to_base`
for the lot's actual acquisition date.

### F2. Transfer-in lots excluded from `total_return_pct` denominator — `transactionEngine.js`
`buyCostBase` (the denominator for `total_return_pct`, HOLDINGS_MATH.md §9) was
only accumulated in the `TX_BUY` branch. A position acquired entirely via
transfer-in had `buyCostBase = 0`, so `total_return_pct` reported 0% even with
real gains/losses. HOLDINGS_MATH.md §15 explicitly treats transfer-ins as
fictional buys carrying cost basis. Fix: add transferred-in lot cost to
`buyCostBase`.

---

## Reported — not changed (ambiguous / risky / needs broader change)

### R1. Sell commission may be double-counted — `transactionEngine.js` (HIGH)
**Location:** `buildHoldingsFromTransactions`, the `TX_SELL` branch (≈ lines 189-205).
**Issue:** Realized P/L is `consumed × (proceedsPerShare − lot.price)` where
`proceedsPerShare = |totalCash| / |qty|`, followed by `realizedNative -= fees`.
Whether this is correct depends entirely on what `total_amount` holds:
- Sample data (`sampleData.js`): `total_amount` is the **gross** trade value
  (`price × qty`, fees in a separate field) — subtracting `fees` once is correct.
- Real IBKR imports (`importPersistence.js:431`): `total_amount = netAmount ||
  grossAmount`, and `netAmount` is IBKR `NetCash`, which is **already net of
  commission**. The engine then subtracts `fees` again → the sell commission is
  counted twice in realized P/L.
**Why it's wrong:** The two data paths feed the same engine with different
sign/fee conventions for the same field. HOLDINGS_MATH.md §2 states that for
*buys* `totalCash` "already includes the commission", which implies the field is
the broker net-cash figure — consistent with the import path but inconsistent
with the sample data and with the explicit `realizedNative -= fees` line.
**Suggested fix:** Make the field convention explicit. Either (a) normalize all
transactions so `total_amount` is always the gross trade value and keep
`realizedNative -= fees`, or (b) make the engine detect/accept a net figure and
drop the separate `-= fees`. Verify against the IBKR FIFO worked example in
HOLDINGS_MATH.md §7 (`RealizedTotal = 379.93`). Do not change without a fixture
test for both data sources.

### R2. `total_return` / `total_return_base` omit the fees term — `transactionEngine.js` (MEDIUM)
**Location:** `buildHoldingsFromTransactions` (≈ lines 299-300).
**Issue:** The engine computes
`totalReturnNative = unrealizedPnl + realizedNative + dividendsNative` and
`totalReturnBase = unrealized*fx + realized*fx + dividendsBase`.
HOLDINGS_MATH.md §9 specifies `total_return = unrealized + realized + dividends
− fees` (and the base variant subtracts `fees × fx`).
**Why it's wrong (and why it's not a blind fix):** The engine drops the `− fees`
term entirely, so standalone fees — most importantly dividend withholding tax,
which is booked under `TX_FEE` and is reflected nowhere else — never reduce total
return. But naively subtracting the whole `feesNative` would *double-count* buy
commissions (already inside `cost_basis` → `unrealized_pnl`) and sell commissions
(already subtracted from `realizedNative`). The doc formula and the doc's own
description of commission flow (§2, §15) contradict each other.
**Suggested fix:** Track standalone fees (the `TX_FEE` bucket: withholding tax,
platform/FX fees) separately from trade commissions, and subtract only the
standalone bucket from total return. This makes net dividend / total return
correct without double-counting. Decide alongside R1.

### R3. `taxEngine.calcCapitalGainsByYear` sums gains across currencies — `taxEngine.js` (HIGH)
**Location:** `calcCapitalGainsByYear` — `byYear[year].taxableGain` and `.sheltered`.
**Issue:** `realized_gain_loss_amount` is summed straight across USD and CAD
positions (e.g. realized gains on `AAPL` USD and `XIU.TO` CAD added with no
conversion). The annual capital-gains total and `taxableInclusion` (×0.5) are
therefore a meaningless mix of currencies.
**Why it's wrong:** Violates CLAUDE.md ("NEVER sum values across currencies
without FX conversion") and HOLDINGS_MATH.md §13. Canadian capital-gains tax is
computed in CAD, including the FX gain/loss on the foreign currency itself.
**Suggested fix:** Pass a converter (or per-event FX rates) into `calcTaxSummary`
/ `calcCapitalGainsByYear` and convert each position's realized G/L to CAD on its
`close_date` before summing. Strictly, Canadian rules require ACB and proceeds to
be converted at their respective transaction-date rates (the FX movement is part
of the gain) — a same-date conversion of the net G/L is an approximation; flag
it as such if adopted.

### R4. `taxEngine.calcDividendsByYear` sums dividend income across currencies — `taxEngine.js` (HIGH)
**Location:** `calcDividendsByYear` — `byYear[year].total`, `.taxable`, `.sheltered`.
**Issue:** `t.total_amount` is summed across USD and CAD dividend/interest
transactions with no conversion. `dividendIncome` reported on the Tax page mixes
currencies.
**Suggested fix:** Same as R3 — accept a converter and convert each dividend on
its transaction date to the reporting currency (CAD). The `transactionEngine`
already does the right thing for `dividends_base` (per-event FX); `taxEngine`
should reuse that pattern.

### R5. `exportT5008CSV` has no field escaping — `taxEngine.js` (MEDIUM, data integrity)
**Location:** `exportT5008CSV`.
**Issue:** Row values (notably security names) are `.join(',')`-ed with no
quoting/escaping. A security name or note containing a comma, quote, or newline
shifts or corrupts every subsequent column in the generated T5008 CSV. There is
no shared CSV-escape helper in the repo.
**Why it's not fixed here:** It is an export-format defect, not a calculation,
and a proper fix should introduce a shared escaper used by `exportEngine.js` too.
**Suggested fix:** Add a `csvField(v)` helper (wrap in double quotes and double
embedded quotes when the value contains `, " \n \r`) and apply it to every cell.

### R6. `stackHoldings` aggregates across currencies without conversion — `stackingEngine.js` (MEDIUM)
**Location:** `stackHoldings` — `totalMarketValue`, `totalCostBasis`,
`totalUnrealizedAmt`, `totalRealizedGain`, `totalDailyPnl`.
**Issue:** Holdings are grouped by `asset_id || security_key || ticker || name`
(lowercased). `security_key` embeds currency so same-key rows are usually
same-currency, but the `ticker` / `name` fallback can group the *same symbol held
in different currencies* (e.g. a US listing and a CAD-quoted line, or the same
ETF on two exchanges) into one row whose financials are summed with no FX
conversion. The companion `stackCDRGroups` explicitly converts before
aggregating; `stackHoldings` does not.
**Why it's not fixed here:** `stackHoldings` has no `convert` parameter today;
adding one and threading a display currency is a cross-cutting change. In the
common case (same ticker, same currency) the result is correct, so this is a
latent bug rather than an always-wrong one.
**Suggested fix:** Either restrict the grouping key so it always includes
currency (drop the bare-`ticker`/`name` fallback, or append `currency` to it), or
give `stackHoldings` a `convert` + `displayCurrency` like `stackCDRGroups` and
convert each child before summing.

### R7. Realized-position FIFO silently drops every ticker containing a "." — `csvParser.js` (HIGH)
**Location:** `buildRealizedPositionsFromTrades` — the input filter
`t.ticker && !String(t.ticker).includes('.') && ['Buy','Sell'].includes(t.type)`.
**Issue:** Excluding any ticker with a `.` removes **all** Canadian-listed
securities (`.TO`, `.NE`, `.V`, `.CN`) and US dual-class tickers (`BRK.B`,
`BF.B`) from FIFO realized-P/L reconstruction. For a product whose premise is
Canadian cross-border investing, Canadian holdings never get realized gains
computed by this path.
**Why it's not fixed here:** The filter is undocumented. It may be a deliberate
guard against FX pairs (`USD.CAD`) or option symbols leaking into the equity
FIFO. Removing it blindly could pull non-equity rows into realized positions.
**Suggested fix:** Replace the broad `.`-exclusion with a precise one — exclude
only FX-pair symbols (`/^[A-Z]{3}\.[A-Z]{3}$/`) and option/derivative asset
classes, while keeping `.TO` / `.NE` / `BRK.B` style equity tickers. Confirm
against the IBKR sample's Canadian rows.

### R8. `unifiedAssetEngine` daily-P/L % uses today's value as denominator — `unifiedAssetEngine.js` (LOW)
**Location:** `calculateUnifiedPortfolioMetrics` —
`totalDailyPnlPercent = totalDailyPnl / portfolioValue * 100`.
**Issue:** HOLDINGS_MATH.md §10 defines daily % as `daily_pnl /
(value_yesterday)`. `portfolioEngine.js` and `stackingEngine.js` correctly use
`value − daily_pnl` (yesterday) as the denominator; `unifiedAssetEngine` divides
by today's `portfolioValue`. The two surfaces report slightly different daily %.
**Suggested fix:** Use `portfolioValue - totalDailyPnl` as the denominator for
consistency with the documented formula and the other engines.

### R9. ETF X-Ray (`etfOverlapEngine`) aggregates direct + ETF exposure without FX — `etfOverlapEngine.js` (LOW-MEDIUM)
**Location:** `calcTrueExposure` / `buildEtfXRay`.
**Issue:** Each holding's value is converted to the display currency via
`convert(...)` before dividing by `portfolioTotal`, which is correct. However the
ETF look-through weights in `etfHoldings.js` are USD-index weights applied to a
display-currency market value; mixing a CAD-quoted ETF (e.g. `VFV.TO`) with
USD-listed underlyings is internally consistent only because everything is
reduced to a percentage of the (display-currency) portfolio total. This is
acceptable for the overlap *percentage* view but `buildEtfXRay`'s
`indirectValue = mv * weight` is a display-currency dollar figure derived from a
USD-weighted table — fine as an estimate, but it should be labelled approximate.
**Why it's not fixed here:** It is an inherent limitation of a static weight
table, not a formula error; `etfHoldings.js` already documents the weights as
"approximate ... for illustrative overlap detection".
**Suggested fix:** No code change required; ensure the UI labels X-Ray dollar
figures as estimates. Listed for completeness.

### R10. `enrichHoldingsWithMarketData` daily-P/L % denominator is cost basis — `PortfolioDataContext.jsx` (MEDIUM)
**Location:** `enrichHoldingsWithMarketData` —
`daily_pnl_percent: safeDivide(dailyPnl, costBasis) * 100`.
**Issue:** Daily P/L % is computed as `dailyPnl / costBasis`. HOLDINGS_MATH.md
§10 defines it as `daily_pnl / (q × price_yesterday)` — i.e. relative to
*yesterday's market value*, not cost basis. Using cost basis makes the daily %
wrong for any position whose price has moved materially from cost (a +100%
winner shows roughly half its true daily %). `portfolioEngine.js` computes this
correctly (`daily_pnl_amount / (qty × prevClose)`).
**Why it's not fixed here:** The function has `previousClose` in scope, so a fix
is mechanically simple (`prevDayValue = qty × previousClose`), but this is the
default production load path and the field is consumed widely; changing it
shifts a visible number on every holding and should ship with explicit
sign-off / a screenshot diff rather than as a silent audit edit.
**Suggested fix:** `daily_pnl_percent = safeDivide(dailyPnl, qty * previousClose)
* 100`.

### R11. `chartEngine` MACD signal line is computed over null→0 padded data — `chartEngine.js` (LOW)
**Location:** `MACD()` — `EMA(macd.map((m,i) => ({ close: m || 0 })), signalPeriod)`.
**Issue:** The MACD line is `null` for the first `slowPeriod − 1` bars. Mapping
`null → 0` and then running `EMA` seeds the signal line's SMA warmup from a run
of zeros, biasing the first ~`signalPeriod` signal/histogram values toward 0.
**Why it's not fixed here:** It is a technical-indicator display detail (not
money math) and the chart already operates on synthetic OHLC for demo symbols.
**Suggested fix:** Compute the signal EMA only over the defined (non-null) tail
of the MACD series and re-index the result, or seed the EMA at the first
non-null MACD bar.

### R12. `alignBenchmarkSeriesToDates` back-fills pre-history with the first close — `benchmarks.js` (LOW)
**Location:** `alignBenchmarkSeriesToDates`.
**Issue:** `last` is initialised to `sorted[0]`, so for any chart date earlier
than the benchmark series' first datapoint the function returns `sorted[0].close`
— effectively using a *future* price for past dates. A benchmark comparison that
starts before the benchmark's own data window shows a flat line at the first
available price instead of `null`.
**Suggested fix:** Initialise `last = null` and only forward-fill once the first
datapoint at/after a date has been seen; return `close: null` for dates before
the series begins (the chart already handles `null`).

### R13. Dead ETF look-through key `'XIC.TO'` — `etfHoldings.js` (LOW, dead code)
**Location:** `ETF_HOLDINGS['XIC.TO']`.
**Issue:** Lookups go through `normalizeTicker`, which strips the `.TO` suffix,
so `XIC.TO` is always normalised to `XIC` before lookup. The `'XIC.TO'` key can
never be matched; the `'XIC'` key (identical data) is the only one ever used.
Harmless today because the data is duplicated, but it will silently diverge if
one copy is updated and the other is not.
**Suggested fix:** Delete the redundant `'XIC.TO'` key (keep `'XIC'`).

---

## Engines reviewed and found correct

- `transactionEngine.js` — FIFO buy/sell/transfer consumption, split handling
  (`qty × ratio`, `price / ratio`, cost basis invariant), `resolveFx` 14-day
  walk-back with inverse-pair fallback, and quantity/cost/avg aggregation all
  match HOLDINGS_MATH.md §1-§7, §14-§15. (Caveats R1, R2 above.)
- `etfEquivalenceMap.js` — group lookup table and O(1) uppercase index are
  correct; no numeric computation.
- `exchangeRates.js` — `convertCurrency` (`amount / fromRate` to CAD, then
  `× toRate`) is consistent with the documented "1 CAD = x currency" rate table;
  `fetchLiveRates` stores `RATES.USD = cadToUsd`, consistent with that table.
- `portfolioEngine.js` — `calcPortfolioTotals`, `calcAccountSummary`,
  allocation %s, and `calcMonthlyReturns` are arithmetically correct (operates
  on single-currency sample data; not a multi-currency path).
- `healthScore.js`, `heatmapEngine.js` — scoring/colour logic, no money-math
  errors (note: health-score per-ticker/sector sums use native `lastPrice × qty`
  against a base-currency `totalValue`; acceptable for a heuristic score, listed
  here for visibility rather than as a defect).
- `debtEngine.js`, `appraisalEngine.js`, `globalSimulationEngine.js`,
  `incomeClassifier.js` — utilization/remaining-months, net-value, simulation,
  and classification logic are correct for their stated purpose.

---

*Generated by the T03 calculation-engine correctness audit.*
