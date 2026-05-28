import { describe, it, expect } from 'vitest';
import {
  exportHoldingsCSV,
  exportTransactionsCSV,
  exportRealizedGainsCSV,
} from '@/lib/exportEngine.js';

// ─── helpers ──────────────────────────────────────────────────

function captureCSV(fn, ...args) {
  let captured = '';
  const origBlob = global.Blob;
  const origURL = global.URL;
  const origDocument = global.document;

  global.Blob = class {
    constructor([text]) { captured = text; }
  };
  global.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} };
  global.document = {
    createElement: () => ({ href: '', download: '', click() {} }),
    body: { appendChild() {}, removeChild() {} },
  };

  fn(...args);

  global.Blob = origBlob;
  global.URL = origURL;
  global.document = origDocument;

  return captured.split('\n');
}

function parseCSVRow(row) {
  const fields = [];
  let inQuotes = false;
  let field = '';
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (inQuotes) {
      if (ch === '"' && row[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { field += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { fields.push(field); field = ''; }
      else { field += ch; }
    }
  }
  fields.push(field);
  return fields;
}

// ─── exportHoldingsCSV ────────────────────────────────────────

describe('exportHoldingsCSV', () => {
  const EXPECTED_HEADERS = [
    'Ticker', 'Name', 'Asset Class', 'Quantity', 'Avg Price', 'Current Price',
    'Market Value', 'Cost Basis', 'Unrealized Gain', 'Unrealized %',
    'Daily P&L', 'Realized Gain', '% Portfolio', 'Currency',
    'Account', 'Account Type', 'Institution', 'Sector', 'Country', 'Exchange',
  ];

  it('produces correct 20 column headers in order', () => {
    const lines = captureCSV(exportHoldingsCSV, [], [], []);
    const headers = parseCSVRow(lines[0]);
    expect(headers).toEqual(EXPECTED_HEADERS);
  });

  it('maps holding fields correctly', () => {
    const holding = {
      ticker: 'AAPL',
      name: 'Apple Inc.',
      asset_class: 'Equity',
      position: 10,
      average_price: 150,
      lastPrice: 180,
      currency: 'USD',
      account_id: 'acc1',
      dailyPnl: 5.5,
      realized_gain_loss_amount: 100,
      _portfolioWeight: 0.25,
      sector: 'Tech',
      country: 'US',
      exchange: 'NASDAQ',
    };
    const accounts = [{ id: 'acc1', account_name: 'TFSA', account_type: 'TFSA', institution_id: 'inst1' }];
    const institutions = [{ id: 'inst1', name: 'TD Bank' }];

    const lines = captureCSV(exportHoldingsCSV, [holding], accounts, institutions);
    const row = parseCSVRow(lines[1]);

    expect(row[0]).toBe('AAPL');           // Ticker
    expect(row[1]).toBe('Apple Inc.');     // Name
    expect(row[2]).toBe('Equity');         // Asset Class
    expect(row[3]).toBe('10');             // Quantity
    expect(row[4]).toBe('150.0000');       // Avg Price
    expect(row[5]).toBe('180.0000');       // Current Price
    expect(row[6]).toBe('1800.00');        // Market Value (180 * 10)
    expect(row[7]).toBe('1500.00');        // Cost Basis (150 * 10)
    expect(row[8]).toBe('300.00');         // Unrealized Gain (1800 - 1500)
    expect(row[9]).toBe('20.00%');         // Unrealized % (300/1500*100)
    expect(row[10]).toBe('5.50');          // Daily P&L
    expect(row[11]).toBe('100.00');        // Realized Gain
    expect(row[12]).toBe('25.00%');        // % Portfolio (0.25 * 100)
    expect(row[13]).toBe('USD');           // Currency
    expect(row[14]).toBe('TFSA');          // Account name
    expect(row[15]).toBe('TFSA');          // Account Type
    expect(row[16]).toBe('TD Bank');       // Institution
    expect(row[17]).toBe('Tech');          // Sector
    expect(row[18]).toBe('US');            // Country
    expect(row[19]).toBe('NASDAQ');        // Exchange
  });

  it('handles null/missing account without crashing', () => {
    const holding = { ticker: 'XYZ', position: 5, average_price: 10, lastPrice: 12, account_id: 'missing' };
    const lines = captureCSV(exportHoldingsCSV, [holding], [], []);
    const row = parseCSVRow(lines[1]);
    expect(row[14]).toBe('');  // Account name: empty string, not crash
    expect(row[15]).toBe('');  // Account Type: empty
    expect(row[16]).toBe('');  // Institution: empty
  });

  it('handles empty holdings array without throwing', () => {
    const lines = captureCSV(exportHoldingsCSV, [], [], []);
    expect(lines).toHaveLength(1); // header only
    expect(parseCSVRow(lines[0])).toHaveLength(20);
  });

  it('uses quantity alias when position is absent', () => {
    const holding = { ticker: 'VTI', quantity: 7, average_price: 200, lastPrice: 210 };
    const lines = captureCSV(exportHoldingsCSV, [holding], [], []);
    const row = parseCSVRow(lines[1]);
    expect(row[3]).toBe('7'); // Quantity
  });

  it('leaves Unrealized % and % Portfolio blank when cost basis is zero', () => {
    const holding = { ticker: 'ZZZ', position: 5, average_price: 0, lastPrice: 10, _portfolioWeight: null };
    const lines = captureCSV(exportHoldingsCSV, [holding], [], []);
    const row = parseCSVRow(lines[1]);
    expect(row[9]).toBe('');   // Unrealized %
    expect(row[12]).toBe('');  // % Portfolio
  });
});

// ─── exportTransactionsCSV ────────────────────────────────────

describe('exportTransactionsCSV', () => {
  const EXPECTED_HEADERS = [
    'Date', 'Type', 'Ticker', 'Asset Name', 'Quantity', 'Price',
    'Gross Amount', 'Fees', 'Net Amount', 'Currency',
    'Account', 'Account Type', 'Notes',
  ];

  it('produces correct 13 column headers in order', () => {
    const lines = captureCSV(exportTransactionsCSV, [], []);
    const headers = parseCSVRow(lines[0]);
    expect(headers).toEqual(EXPECTED_HEADERS);
  });

  it('maps transaction fields correctly', () => {
    const tx = {
      date: '2025-03-15',
      transaction_type: 'Buy',
      ticker: 'SHOP',
      asset_name: 'Shopify Inc.',
      quantity: 5,
      price: 80,
      total_amount: 400,
      fees: 9.99,
      net_amount: 390.01,
      currency: 'CAD',
      account_id: 'acc2',
      notes: 'Market order',
    };
    const accounts = [{ id: 'acc2', account_name: 'RRSP', account_type: 'RRSP' }];

    const lines = captureCSV(exportTransactionsCSV, [tx], accounts);
    const row = parseCSVRow(lines[1]);

    expect(row[0]).toBe('2025-03-15');    // Date
    expect(row[1]).toBe('Buy');           // Type
    expect(row[2]).toBe('SHOP');          // Ticker
    expect(row[3]).toBe('Shopify Inc.');  // Asset Name
    expect(row[4]).toBe('5');             // Quantity
    expect(row[5]).toBe('80');            // Price
    expect(row[6]).toBe('400');           // Gross Amount
    expect(row[7]).toBe('9.99');          // Fees
    expect(row[8]).toBe('390.01');        // Net Amount
    expect(row[9]).toBe('CAD');           // Currency
    expect(row[10]).toBe('RRSP');         // Account
    expect(row[11]).toBe('RRSP');         // Account Type
    expect(row[12]).toBe('Market order'); // Notes
  });

  it('handles empty transactions array without throwing', () => {
    const lines = captureCSV(exportTransactionsCSV, [], []);
    expect(lines).toHaveLength(1);
    expect(parseCSVRow(lines[0])).toHaveLength(13);
  });

  it('falls back to type alias when transaction_type absent', () => {
    const tx = { date: '2025-01-01', type: 'Sell', ticker: 'TD', quantity: 3, price: 90 };
    const lines = captureCSV(exportTransactionsCSV, [tx], []);
    const row = parseCSVRow(lines[1]);
    expect(row[1]).toBe('Sell');
  });

  it('uses total_amount as net_amount when net_amount absent', () => {
    const tx = { date: '2025-01-02', transaction_type: 'Buy', ticker: 'BCE', total_amount: 500 };
    const lines = captureCSV(exportTransactionsCSV, [tx], []);
    const row = parseCSVRow(lines[1]);
    expect(row[8]).toBe('500'); // Net Amount falls back to total_amount
  });
});

// ─── exportRealizedGainsCSV ───────────────────────────────────

describe('exportRealizedGainsCSV', () => {
  const EXPECTED_HEADERS = [
    'Ticker', 'Asset Name', 'Open Date', 'Close Date', 'Quantity',
    'Avg Cost', 'Close Price', 'Cost Basis', 'Proceeds',
    'Realized Gain/Loss', 'Realized %', 'Currency', 'Account',
  ];

  it('produces correct 13 column headers in order', () => {
    const lines = captureCSV(exportRealizedGainsCSV, []);
    const headers = parseCSVRow(lines[0]);
    expect(headers).toEqual(EXPECTED_HEADERS);
  });

  it('computes realized gain/loss as (close_price × qty) − (avg_cost × qty)', () => {
    const position = {
      ticker: 'NVDA',
      name: 'NVIDIA',
      open_date: '2024-01-10',
      close_date: '2024-12-20',
      quantity: 10,
      avg_cost: 100,
      close_price: 150,
      currency: 'USD',
      account: 'Cash',
    };

    const lines = captureCSV(exportRealizedGainsCSV, [position]);
    const row = parseCSVRow(lines[1]);

    // Cost basis = 100 * 10 = 1000; proceeds = 150 * 10 = 1500; gain = 500
    expect(row[7]).toBe('1000.00');  // Cost Basis
    expect(row[8]).toBe('1500.00');  // Proceeds
    expect(row[9]).toBe('500.00');   // Realized Gain/Loss
  });

  it('formats realized % with a % suffix', () => {
    const position = {
      ticker: 'MSFT', quantity: 5, avg_cost: 200, close_price: 240, currency: 'USD',
    };
    const lines = captureCSV(exportRealizedGainsCSV, [position]);
    const row = parseCSVRow(lines[1]);
    // gain = (240-200)*5 = 200; cb = 200*5 = 1000; pct = 200/1000*100 = 20.00%
    expect(row[10]).toBe('20.00%');
  });

  it('leaves Realized % blank when avg_cost is zero', () => {
    const position = { ticker: 'ZRO', quantity: 10, avg_cost: 0, close_price: 50 };
    const lines = captureCSV(exportRealizedGainsCSV, [position]);
    const row = parseCSVRow(lines[1]);
    expect(row[10]).toBe(''); // glPct blank when cb === 0
  });

  it('computes a loss correctly (negative gain)', () => {
    const position = {
      ticker: 'GME', quantity: 20, avg_cost: 50, close_price: 30, currency: 'USD',
    };
    const lines = captureCSV(exportRealizedGainsCSV, [position]);
    const row = parseCSVRow(lines[1]);
    // cb = 1000, proceeds = 600, gl = -400
    expect(row[9]).toBe('-400.00');
    expect(row[10]).toBe('-40.00%');
  });

  it('supports camelCase field aliases (avgCost, closePrice, openDate, closeDate)', () => {
    const position = {
      ticker: 'VFV', name: 'Vanguard S&P 500', openDate: '2024-02-01', closeDate: '2024-11-15',
      quantity: 8, avgCost: 80, closePrice: 100, currency: 'CAD', account: 'TFSA',
    };
    const lines = captureCSV(exportRealizedGainsCSV, [position]);
    const row = parseCSVRow(lines[1]);
    expect(row[2]).toBe('2024-02-01');  // Open Date via openDate alias
    expect(row[3]).toBe('2024-11-15');  // Close Date via closeDate alias
    expect(row[9]).toBe('160.00');      // gl = (100-80)*8
  });

  it('handles empty input without throwing', () => {
    const lines = captureCSV(exportRealizedGainsCSV, []);
    expect(lines).toHaveLength(1);
    expect(parseCSVRow(lines[0])).toHaveLength(13);
  });
});
