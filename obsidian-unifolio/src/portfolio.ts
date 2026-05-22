// Parses a Unifolio JSON backup (Settings → Full JSON Backup) into vault notes:
// a dated snapshot, a holdings table, and a transactions log.

import { App } from "obsidian";
import type { UnifolioSettings } from "./settings";
import { ensureFile, portfolioDir, today } from "./scaffold";

interface RawBackup {
  accounts?: unknown;
  holdings?: unknown;
  transactions?: unknown;
  institutions?: unknown;
  data?: RawBackup;
}

type Row = Record<string, unknown>;

function num(v: unknown): number {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return Number.isFinite(n) ? (n as number) : 0;
}

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function pick<T>(row: Row, ...keys: string[]): T | undefined {
  for (const k of keys) {
    if (row[k] != null) return row[k] as T;
  }
  return undefined;
}

function asArray(v: unknown): Row[] {
  return Array.isArray(v) ? (v as Row[]) : [];
}

function money(n: number): string {
  return n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Markdown table-cell escape. */
function cell(v: unknown): string {
  return str(v).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

interface Parsed {
  accounts: Row[];
  holdings: Row[];
  transactions: Row[];
  institutions: Row[];
}

export function parseBackup(text: string): Parsed {
  let json: RawBackup;
  try {
    json = JSON.parse(text) as RawBackup;
  } catch {
    throw new Error("That is not valid JSON. Paste the file from Unifolio → Settings → Full JSON Backup.");
  }
  const src = json.data && typeof json.data === "object" ? json.data : json;
  const parsed: Parsed = {
    accounts: asArray(src.accounts),
    holdings: asArray(src.holdings),
    transactions: asArray(src.transactions),
    institutions: asArray(src.institutions),
  };
  if (!parsed.holdings.length && !parsed.accounts.length && !parsed.transactions.length) {
    throw new Error("No accounts, holdings or transactions found in that JSON.");
  }
  return parsed;
}

interface HoldingView {
  ticker: string;
  name: string;
  account: string;
  accountType: string;
  qty: number;
  avg: number;
  price: number;
  marketValue: number;
  costBasis: number;
  unrealized: number;
  sector: string;
  currency: string;
}

function viewHoldings(parsed: Parsed, baseCurrency: string): HoldingView[] {
  const accountById = new Map<string, Row>();
  parsed.accounts.forEach((a) => {
    const id = pick<string>(a, "id", "account_id");
    if (id != null) accountById.set(String(id), a);
  });

  return parsed.holdings.map((h) => {
    const acc = accountById.get(String(pick(h, "account_id", "accountId") ?? ""));
    const qty = num(pick(h, "position", "quantity"));
    const price = num(pick(h, "lastPrice", "current_price", "currentPrice"));
    const avg = num(pick(h, "average_price", "avgPrice", "avg_price"));
    const marketValue = num(pick(h, "market_value", "marketValue")) || price * qty;
    const costBasis = num(pick(h, "cost_basis", "costBasis")) || avg * qty;
    return {
      ticker: str(pick(h, "ticker", "symbol")),
      name: str(pick(h, "name", "asset_name")),
      account: str(acc ? pick(acc, "account_name", "name") : "") || "Unassigned",
      accountType: str(acc ? pick(acc, "account_type") : "") || "Other",
      qty,
      avg,
      price,
      marketValue,
      costBasis,
      unrealized: marketValue - costBasis,
      sector: str(pick(h, "sector")) || "Unclassified",
      currency:
        str(pick(h, "currency")) ||
        str(acc ? pick(acc, "currency") : "") ||
        baseCurrency,
    };
  });
}

function groupSum(rows: HoldingView[], key: (h: HoldingView) => string): [string, number][] {
  const map = new Map<string, number>();
  rows.forEach((h) => map.set(key(h), (map.get(key(h)) ?? 0) + h.marketValue));
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function renderSnapshot(parsed: Parsed, holdings: HoldingView[], settings: UnifolioSettings): string {
  const byCurrency = groupSum(holdings, (h) => h.currency);
  const totalCost = holdings.reduce((s, h) => s + h.costBasis, 0);
  const totalUnreal = holdings.reduce((s, h) => s + h.unrealized, 0);

  const lines: string[] = [
    "---",
    "type: unifolio-portfolio-snapshot",
    `date: ${today()}`,
    `holdings: ${holdings.length}`,
    `accounts: ${parsed.accounts.length}`,
    "tags: [unifolio, unifolio/portfolio]",
    "---",
    "",
    `# 📊 Portfolio Snapshot — ${today()}`,
    "",
    "> Imported from a Unifolio JSON backup. Values are shown per currency as exported (no FX conversion).",
    "",
    "## Totals",
    "",
    "| Metric | Value |",
    "|---|---|",
    ...byCurrency.map(([cur, val]) => `| Market value (${cur}) | ${money(val)} |`),
    `| Cost basis | ${money(totalCost)} |`,
    `| Unrealized P&L | ${money(totalUnreal)} |`,
    `| Holdings | ${holdings.length} |`,
    `| Accounts | ${parsed.accounts.length} |`,
    "",
    "## By account type",
    "",
    "| Account type | Market value |",
    "|---|---|",
    ...groupSum(holdings, (h) => h.accountType).map(([k, v]) => `| ${cell(k)} | ${money(v)} |`),
    "",
    "## By sector",
    "",
    "| Sector | Market value |",
    "|---|---|",
    ...groupSum(holdings, (h) => h.sector)
      .slice(0, 10)
      .map(([k, v]) => `| ${cell(k)} | ${money(v)} |`),
    "",
    "## Top holdings",
    "",
    "| Ticker | Name | Account | Market value | Unrealized |",
    "|---|---|---|--:|--:|",
    ...[...holdings]
      .sort((a, b) => b.marketValue - a.marketValue)
      .slice(0, 15)
      .map(
        (h) =>
          `| ${cell(h.ticker)} | ${cell(h.name)} | ${cell(h.accountType)} | ${money(
            h.marketValue,
          )} | ${money(h.unrealized)} |`,
      ),
    "",
    `_See [[Holdings]] and [[Transactions]] for the full detail. Base currency: ${settings.baseCurrency}._`,
    "",
  ];
  return lines.join("\n");
}

function renderHoldings(holdings: HoldingView[]): string {
  return [
    "---",
    "type: unifolio-holdings",
    `date: ${today()}`,
    "tags: [unifolio, unifolio/portfolio]",
    "---",
    "",
    `# 📒 Holdings — ${today()}`,
    "",
    "| Ticker | Name | Account | Qty | Avg | Price | Market value | Unrealized | Cur |",
    "|---|---|---|--:|--:|--:|--:|--:|---|",
    ...[...holdings]
      .sort((a, b) => b.marketValue - a.marketValue)
      .map(
        (h) =>
          `| ${cell(h.ticker)} | ${cell(h.name)} | ${cell(h.account)} | ${h.qty} | ${money(
            h.avg,
          )} | ${money(h.price)} | ${money(h.marketValue)} | ${money(h.unrealized)} | ${cell(
            h.currency,
          )} |`,
      ),
    "",
  ].join("\n");
}

function renderTransactions(parsed: Parsed): string {
  const accountById = new Map<string, Row>();
  parsed.accounts.forEach((a) => {
    const id = pick<string>(a, "id", "account_id");
    if (id != null) accountById.set(String(id), a);
  });

  const rows = [...parsed.transactions]
    .sort((a, b) => str(pick(b, "date")).localeCompare(str(pick(a, "date"))))
    .slice(0, 500)
    .map((t) => {
      const acc = accountById.get(String(pick(t, "account_id", "accountId") ?? ""));
      return `| ${cell(pick(t, "date"))} | ${cell(pick(t, "transaction_type", "type"))} | ${cell(
        pick(t, "ticker"),
      )} | ${cell(pick(t, "quantity"))} | ${cell(pick(t, "price"))} | ${cell(
        pick(t, "total_amount", "gross_amount", "net_amount"),
      )} | ${cell(pick(t, "fees"))} | ${cell(acc ? pick(acc, "account_name", "name") : "")} |`;
    });

  return [
    "---",
    "type: unifolio-transactions",
    `date: ${today()}`,
    "tags: [unifolio, unifolio/portfolio]",
    "---",
    "",
    `# 🧾 Transactions — ${today()}`,
    "",
    parsed.transactions.length > 500 ? "_Showing the 500 most recent transactions._\n" : "",
    "| Date | Type | Ticker | Qty | Price | Amount | Fees | Account |",
    "|---|---|---|--:|--:|--:|--:|---|",
    ...rows,
    "",
  ].join("\n");
}

export interface ImportResult {
  snapshotPath: string;
  holdings: number;
  transactions: number;
  accounts: number;
}

export async function importPortfolio(
  app: App,
  settings: UnifolioSettings,
  text: string,
): Promise<ImportResult> {
  const parsed = parseBackup(text);
  const holdings = viewHoldings(parsed, settings.baseCurrency);
  const dir = portfolioDir(settings.rootFolder);

  const snapshotPath = `${dir}/Snapshot ${today()}.md`;
  await ensureFile(app, snapshotPath, renderSnapshot(parsed, holdings, settings), true);
  await ensureFile(app, `${dir}/Holdings.md`, renderHoldings(holdings), true);
  await ensureFile(app, `${dir}/Transactions.md`, renderTransactions(parsed), true);

  return {
    snapshotPath,
    holdings: holdings.length,
    transactions: parsed.transactions.length,
    accounts: parsed.accounts.length,
  };
}
