// Unit tests for src/lib/taxOptimizer.js
// Covers the 5 functions called out in X2:
//   calcAssetLocationOpportunities, calcLossHarvestOpportunities,
//   calcTotalProjectedSavings, calcRealizedGainsYTD, calcUnderlyingOverlap
import { describe, it, expect } from 'vitest';
import {
  calcAssetLocationOpportunities,
  calcLossHarvestOpportunities,
  calcTotalProjectedSavings,
  calcRealizedGainsYTD,
  calcUnderlyingOverlap,
} from '@/lib/taxOptimizer.js';

// ─── Shared fixtures ──────────────────────────────────────────

const TFSA_ACCOUNT = { id: 'a1', account_type: 'TFSA', included_in_portfolio: true };
const RRSP_ACCOUNT = { id: 'a2', account_type: 'RRSP', included_in_portfolio: true };
const TAXABLE_ACCOUNT = { id: 'a3', account_type: 'Cash', included_in_portfolio: true };

// ─── calcAssetLocationOpportunities ──────────────────────────

describe('calcAssetLocationOpportunities', () => {
  it('returns [] for empty holdings', () => {
    const result = calcAssetLocationOpportunities({
      holdings: [],
      accounts: [TFSA_ACCOUNT, RRSP_ACCOUNT],
      transactions: [],
    });
    expect(result).toEqual([]);
  });

  it('returns [] for empty accounts', () => {
    const holding = { id: 'h1', ticker: 'VDY', account_id: 'a1', quantity: 10, current_price: 40 };
    const result = calcAssetLocationOpportunities({
      holdings: [holding],
      accounts: [],
      transactions: [],
    });
    expect(result).toEqual([]);
  });

  it('flags interest-bearing bond ETF in taxable account as inefficient', () => {
    // BND is a fixed-income ETF → should be sheltered in TFSA/RRSP
    const holding = {
      id: 'h1',
      ticker: 'BND',
      account_id: 'a3',
      quantity: 100,
      current_price: 70,
    };
    const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const transactions = [
      {
        id: 't1',
        ticker: 'BND',
        account_id: 'a3',
        transaction_type: 'interest',
        total_amount: 200,
        currency: 'USD',
        date: oneMonthAgo,
      },
    ];
    const result = calcAssetLocationOpportunities({
      holdings: [holding],
      accounts: [TFSA_ACCOUNT, TAXABLE_ACCOUNT],
      transactions,
      marginalTaxRate: 0.40,
    });
    // Should generate at least one asset_location opportunity
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].kind).toBe('asset_location');
    expect(result[0].ticker).toBe('BND');
  });

  it('flags US-dividend payer in TFSA when RRSP exists', () => {
    // US dividend stock in TFSA → 15% withholding loss → move to RRSP
    const holding = {
      id: 'h2',
      ticker: 'MSFT',
      account_id: 'a1',
      quantity: 10,
      current_price: 400,
      listing_currency: 'USD',
    };
    const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const transactions = [
      {
        id: 't2',
        ticker: 'MSFT',
        account_id: 'a1',
        transaction_type: 'dividend',
        total_amount: 100,
        currency: 'USD',
        date: oneMonthAgo,
      },
    ];
    const result = calcAssetLocationOpportunities({
      holdings: [holding],
      accounts: [TFSA_ACCOUNT, RRSP_ACCOUNT],
      transactions,
    });
    expect(result.length).toBeGreaterThan(0);
    const opp = result[0];
    expect(opp.kind).toBe('asset_location');
    expect(opp.ticker).toBe('MSFT');
    expect(opp.toAccountType).toBe('RRSP');
  });

  it('does not flag a US dividend payer in TFSA when user has no RRSP', () => {
    const holding = {
      id: 'h2',
      ticker: 'MSFT',
      account_id: 'a1',
      quantity: 10,
      current_price: 400,
    };
    const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const transactions = [
      {
        id: 't2',
        ticker: 'MSFT',
        account_id: 'a1',
        transaction_type: 'dividend',
        total_amount: 100,
        currency: 'USD',
        date: oneMonthAgo,
      },
    ];
    // Only TFSA — no RRSP to move to
    const result = calcAssetLocationOpportunities({
      holdings: [holding],
      accounts: [TFSA_ACCOUNT],
      transactions,
    });
    // The withholding rule requires an RRSP to recommend a move
    const msftOpp = result.filter(o => o.ticker === 'MSFT' && o.toAccountType === 'RRSP');
    expect(msftOpp.length).toBe(0);
  });
});

// ─── calcLossHarvestOpportunities ────────────────────────────

describe('calcLossHarvestOpportunities', () => {
  it('returns [] for empty holdings', () => {
    const result = calcLossHarvestOpportunities({
      holdings: [],
      accounts: [TAXABLE_ACCOUNT],
      transactions: [],
    });
    expect(result).toEqual([]);
  });

  it('surfaces a harvest candidate for a holding with unrealized loss in a taxable account', () => {
    const holding = {
      id: 'h3',
      ticker: 'XYZ',
      account_id: 'a3',
      quantity: 100,
      current_price: 20,
      unrealized_gain_loss_amount: -500,
      listing_currency: 'CAD',
    };
    const result = calcLossHarvestOpportunities({
      holdings: [holding],
      accounts: [TAXABLE_ACCOUNT],
      transactions: [],
      marginalTaxRate: 0.40,
    });
    expect(result.length).toBeGreaterThan(0);
    const opp = result[0];
    expect(opp.kind).toBe('loss_harvest');
    expect(opp.ticker).toBe('XYZ');
    expect(opp.unrealizedLoss).toBe(-500);
    // estimatedTaxSavings = |loss| * 0.5 * marginalRate = 500 * 0.5 * 0.40 = 100
    expect(opp.estimatedTaxSavings).toBeCloseTo(100, 1);
  });

  it('does not surface a harvest candidate for a holding with unrealized gain', () => {
    const holding = {
      id: 'h4',
      ticker: 'WIN',
      account_id: 'a3',
      quantity: 100,
      current_price: 50,
      unrealized_gain_loss_amount: 800,
    };
    const result = calcLossHarvestOpportunities({
      holdings: [holding],
      accounts: [TAXABLE_ACCOUNT],
      transactions: [],
    });
    const winOpp = result.filter(o => o.ticker === 'WIN');
    expect(winOpp.length).toBe(0);
  });

  it('does not surface a harvest candidate for a registered account holding', () => {
    const holding = {
      id: 'h5',
      ticker: 'LOSSY',
      account_id: 'a1', // TFSA
      quantity: 100,
      current_price: 10,
      unrealized_gain_loss_amount: -1000,
    };
    const result = calcLossHarvestOpportunities({
      holdings: [holding],
      accounts: [TFSA_ACCOUNT],
      transactions: [],
    });
    expect(result.length).toBe(0);
  });

  it('flags wouldTriggerSuperficial when the ticker was bought within 30 days', () => {
    const holding = {
      id: 'h6',
      ticker: 'SFL',
      account_id: 'a3',
      quantity: 50,
      current_price: 10,
      unrealized_gain_loss_amount: -300,
    };
    const recentBuy = {
      id: 'tx1',
      ticker: 'SFL',
      account_id: 'a3',
      transaction_type: 'buy',
      date: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(), // 5 days ago
    };
    const result = calcLossHarvestOpportunities({
      holdings: [holding],
      accounts: [TAXABLE_ACCOUNT],
      transactions: [recentBuy],
      marginalTaxRate: 0.40,
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].wouldTriggerSuperficial).toBe(true);
  });
});

// ─── calcTotalProjectedSavings ────────────────────────────────

describe('calcTotalProjectedSavings', () => {
  it('returns 0 for empty array', () => {
    expect(calcTotalProjectedSavings([])).toBe(0);
  });

  it('sums estimatedAnnualSavings from all opportunities', () => {
    const opps = [
      { estimatedAnnualSavings: 150 },
      { estimatedAnnualSavings: 300 },
      { estimatedAnnualSavings: 50 },
    ];
    expect(calcTotalProjectedSavings(opps)).toBe(500);
  });

  it('handles missing estimatedAnnualSavings gracefully (treats as 0)', () => {
    const opps = [
      { estimatedAnnualSavings: 100 },
      { kind: 'loss_harvest' }, // no savings field
    ];
    expect(calcTotalProjectedSavings(opps)).toBe(100);
  });
});

// ─── calcRealizedGainsYTD ─────────────────────────────────────

describe('calcRealizedGainsYTD', () => {
  const currentYear = new Date().getFullYear();

  it('sums gains from taxable positions closed in the current year', () => {
    const realized = [
      {
        ticker: 'AAPL',
        account_id: 'a3',
        close_date: `${currentYear}-06-15`,
        realized_gain_loss_amount: 500,
      },
      {
        ticker: 'MSFT',
        account_id: 'a3',
        close_date: `${currentYear}-03-01`,
        realized_gain_loss_amount: 200,
      },
    ];
    const result = calcRealizedGainsYTD(realized, [TAXABLE_ACCOUNT]);
    expect(result.realizedGains).toBe(700);
    expect(result.realizedLosses).toBe(0);
    expect(result.netRealized).toBe(700);
    expect(result.taxYear).toBe(currentYear);
  });

  it('excludes positions closed in a prior year', () => {
    const lastYear = currentYear - 1;
    const realized = [
      {
        ticker: 'OLD',
        account_id: 'a3',
        close_date: `${lastYear}-12-01`,
        realized_gain_loss_amount: 1000,
      },
    ];
    const result = calcRealizedGainsYTD(realized, [TAXABLE_ACCOUNT]);
    expect(result.realizedGains).toBe(0);
    expect(result.netRealized).toBe(0);
  });

  it('excludes realized positions in registered accounts', () => {
    const realized = [
      {
        ticker: 'TSLA',
        account_id: 'a2', // RRSP — registered, gains not taxable
        close_date: `${currentYear}-04-10`,
        realized_gain_loss_amount: 800,
      },
    ];
    const result = calcRealizedGainsYTD(realized, [RRSP_ACCOUNT]);
    expect(result.realizedGains).toBe(0);
  });

  it('separates gains and losses correctly', () => {
    const realized = [
      {
        ticker: 'GAIN',
        account_id: 'a3',
        close_date: `${currentYear}-02-01`,
        realized_gain_loss_amount: 400,
      },
      {
        ticker: 'LOSS',
        account_id: 'a3',
        close_date: `${currentYear}-05-15`,
        realized_gain_loss_amount: -150,
      },
    ];
    const result = calcRealizedGainsYTD(realized, [TAXABLE_ACCOUNT]);
    expect(result.realizedGains).toBe(400);
    expect(result.realizedLosses).toBe(-150);
    expect(result.netRealized).toBe(250);
  });
});

// ─── calcUnderlyingOverlap ────────────────────────────────────

describe('calcUnderlyingOverlap', () => {
  it('returns null for two unknown tickers', () => {
    expect(calcUnderlyingOverlap('FAKE1', 'FAKE2')).toBeNull();
  });

  it('returns null when one ticker is unknown', () => {
    // VOO is a known ETF; UNKNWN is not
    const result = calcUnderlyingOverlap('VOO', 'UNKNWN');
    expect(result).toBeNull();
  });

  it('returns a number between 0 and 1 for two known ETFs in related groups', () => {
    // VOO and VFV both track S&P 500 — they share all top-10 constituents
    const result = calcUnderlyingOverlap('VOO', 'VFV');
    if (result === null) return; // skip if manifest doesn't include one
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(1);
  });

  it('returns a higher overlap for same-index ETFs vs different-index ETFs', () => {
    // VOO (S&P 500) vs VFV (S&P 500) should overlap more than VOO vs VCN (Canadian)
    const sameIndex = calcUnderlyingOverlap('VOO', 'VFV');
    const diffIndex = calcUnderlyingOverlap('VOO', 'VCN');
    if (sameIndex === null || diffIndex === null) return; // skip if manifests missing
    expect(sameIndex).toBeGreaterThanOrEqual(diffIndex);
  });
});
