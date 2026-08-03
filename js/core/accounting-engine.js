// ---------------------------------------------------------------------
// Accounting engine — double-entry posting, ledger balances, statements
// ---------------------------------------------------------------------
// Every voucher type (Sales Invoice, Purchase, Receipt, Payment, Journal,
// Payroll) ultimately calls postJournal() below. Nothing writes a balance
// directly — balances are always *derived* from journalLines, so Trial
// Balance always ties out by construction and everything is auditable.
import { localDB } from '../db/indexeddb.js';

// Normal balance side per ledger group — determines whether a positive
// balance is naturally a debit or a credit for display/statement purposes.
export const GROUP_NATURE = {
  Asset: 'debit', Liability: 'credit', Equity: 'credit',
  Income: 'credit', Expense: 'debit'
};

// Ledger group -> financial statement section, used by Trial Balance / P&L / BS.
export const GROUP_STATEMENT = {
  Asset: 'BalanceSheet', Liability: 'BalanceSheet', Equity: 'BalanceSheet',
  Income: 'ProfitAndLoss', Expense: 'ProfitAndLoss'
};

/**
 * Posts a balanced journal entry.
 * @param {Object} entry
 * @param {string} entry.date ISO date
 * @param {string} entry.narration
 * @param {string} entry.voucherType e.g. 'SalesInvoice' | 'Purchase' | 'Receipt' | 'Payment' | 'Journal'
 * @param {string} entry.refId id of the source document (invoice id, etc.)
 * @param {Array<{ledgerId:string, debit?:number, credit?:number, costCentreId?:string, jobId?:string, salesmanId?:string}>} entry.lines
 * @throws if debits !== credits (to the cent) or if any line references an unknown ledger.
 */
export async function postJournal(entry) {
  const debitTotal = round2(sum(entry.lines.map((l) => l.debit || 0)));
  const creditTotal = round2(sum(entry.lines.map((l) => l.credit || 0)));
  if (debitTotal !== creditTotal) {
    throw new Error(`Unbalanced entry: debit ${debitTotal} ≠ credit ${creditTotal}`);
  }
  if (debitTotal === 0) throw new Error('Journal entry has zero value.');

  const ledgers = await localDB.getAll('ledgers');
  const ledgerIds = new Set(ledgers.map((l) => l.id));
  entry.lines.forEach((l) => {
    if (!ledgerIds.has(l.ledgerId)) throw new Error(`Unknown ledger id in journal line: ${l.ledgerId}`);
  });

  const journal = await localDB.put('journals', {
    date: entry.date,
    narration: entry.narration || '',
    voucherType: entry.voucherType,
    refId: entry.refId || null,
    totalDebit: debitTotal,
    totalCredit: creditTotal
  });

  for (const line of entry.lines) {
    await localDB.put('journalLines', {
      journalId: journal.id,
      date: entry.date,
      ledgerId: line.ledgerId,
      debit: round2(line.debit || 0),
      credit: round2(line.credit || 0),
      costCentreId: line.costCentreId || null,
      jobId: line.jobId || null,
      salesmanId: line.salesmanId || null,
      voucherType: entry.voucherType,
      refId: entry.refId || null
    });
  }

  await localDB.logAudit('POST_JOURNAL', { journalId: journal.id, voucherType: entry.voucherType, refId: entry.refId, amount: debitTotal });
  return journal;
}

/** Reverses a previously posted journal (e.g. on invoice delete/cancel) by flipping debit/credit. */
export async function reverseJournalByRef(refId) {
  const lines = await localDB.getByIndex('journalLines', 'ledgerId', undefined).catch(() => []);
  const allLines = await localDB.getAll('journalLines');
  const toReverse = allLines.filter((l) => l.refId === refId);
  if (!toReverse.length) return null;
  const reversalLines = toReverse.map((l) => ({
    ledgerId: l.ledgerId, debit: l.credit, credit: l.debit,
    costCentreId: l.costCentreId, jobId: l.jobId, salesmanId: l.salesmanId
  }));
  return postJournal({
    date: new Date().toISOString().slice(0, 10),
    narration: `Reversal of ${toReverse[0].voucherType} ${refId}`,
    voucherType: 'Reversal',
    refId,
    lines: reversalLines
  });
}

/** Ledger balance as of an optional cutoff date (inclusive). Positive = natural-side balance. */
export async function ledgerBalance(ledgerId, opts = {}) {
  const lines = await localDB.getByIndex('journalLines', 'ledgerId', ledgerId);
  const filtered = filterByDateRange(lines, opts.from, opts.to);
  const debit = sum(filtered.map((l) => l.debit));
  const credit = sum(filtered.map((l) => l.credit));
  return { debit: round2(debit), credit: round2(credit), net: round2(debit - credit) };
}

/** Trial balance across all ledgers for a period. */
export async function trialBalance(opts = {}) {
  const ledgers = await localDB.getAll('ledgers');
  const allLines = await localDB.getAll('journalLines');
  const filtered = filterByDateRange(allLines, opts.from, opts.to);
  const byLedger = groupSum(filtered);

  const rows = ledgers.map((l) => {
    const agg = byLedger.get(l.id) || { debit: 0, credit: 0 };
    const net = round2(agg.debit - agg.credit); // raw debit-minus-credit, sign-agnostic to nature
    const nature = GROUP_NATURE[l.group] || 'debit';
    let debitCol = 0, creditCol = 0;
    if (nature === 'debit') {
      // Asset/Expense: a positive net (more debits) is the normal balance -> Debit column.
      if (net > 0) debitCol = net; else if (net < 0) creditCol = -net;
    } else {
      // Liability/Equity/Income: a positive credit-minus-debit is the normal balance -> Credit column.
      const creditNet = -net;
      if (creditNet > 0) creditCol = creditNet; else if (creditNet < 0) debitCol = -creditNet;
    }
    return { ledgerId: l.id, name: l.name, group: l.group, debit: round2(debitCol), credit: round2(creditCol) };
  }).filter((r) => r.debit !== 0 || r.credit !== 0);

  return {
    rows,
    totalDebit: round2(sum(rows.map((r) => r.debit))),
    totalCredit: round2(sum(rows.map((r) => r.credit)))
  };
}

/** Profit & Loss for a period: Income - Expense = Net Profit. */
export async function profitAndLoss(opts = {}) {
  const tb = await trialBalance(opts);
  const ledgers = await localDB.getAll('ledgers');
  const byId = new Map(ledgers.map((l) => [l.id, l]));
  const income = [], expense = [];
  tb.rows.forEach((r) => {
    const l = byId.get(r.ledgerId);
    if (!l) return;
    if (l.group === 'Income') income.push({ ...r, amount: r.credit - r.debit });
    if (l.group === 'Expense') expense.push({ ...r, amount: r.debit - r.credit });
  });
  const totalIncome = round2(sum(income.map((r) => r.amount)));
  const totalExpense = round2(sum(expense.map((r) => r.amount)));
  return { income, expense, totalIncome, totalExpense, netProfit: round2(totalIncome - totalExpense) };
}

/** Balance Sheet as at a date: Assets = Liabilities + Equity (+ retained P&L). */
export async function balanceSheet(asOnDate) {
  const tb = await trialBalance({ to: asOnDate });
  const pl = await profitAndLoss({ to: asOnDate });
  const ledgers = await localDB.getAll('ledgers');
  const byId = new Map(ledgers.map((l) => [l.id, l]));
  const assets = [], liabilities = [], equity = [];
  tb.rows.forEach((r) => {
    const l = byId.get(r.ledgerId);
    if (!l) return;
    const amount = l.group === 'Asset' ? r.debit - r.credit : r.credit - r.debit;
    if (l.group === 'Asset') assets.push({ ...r, amount });
    if (l.group === 'Liability') liabilities.push({ ...r, amount });
    if (l.group === 'Equity') equity.push({ ...r, amount });
  });
  const totalAssets = round2(sum(assets.map((r) => r.amount)));
  const totalLiabilities = round2(sum(liabilities.map((r) => r.amount)));
  const totalEquity = round2(sum(equity.map((r) => r.amount)) + pl.netProfit);
  return { assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, retainedEarnings: pl.netProfit };
}

/** General Ledger (statement) for one ledger account with running balance. */
export async function generalLedger(ledgerId, opts = {}) {
  const ledger = await localDB.get('ledgers', ledgerId);
  const lines = await localDB.getByIndex('journalLines', 'ledgerId', ledgerId);
  const filtered = filterByDateRange(lines, opts.from, opts.to).sort((a, b) => a.date.localeCompare(b.date));
  const nature = GROUP_NATURE[ledger?.group] || 'debit';
  let running = opts.openingBalance || 0;
  const rows = filtered.map((l) => {
    const delta = nature === 'debit' ? (l.debit - l.credit) : (l.credit - l.debit);
    running = round2(running + delta);
    return { ...l, runningBalance: running };
  });
  return { ledger, rows, closingBalance: running };
}

// ---------------------------- helpers ----------------------------
function sum(arr) { return arr.reduce((a, b) => a + (Number(b) || 0), 0); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function filterByDateRange(lines, from, to) {
  return lines.filter((l) => (!from || l.date >= from) && (!to || l.date <= to));
}
function groupSum(lines) {
  const map = new Map();
  lines.forEach((l) => {
    const agg = map.get(l.ledgerId) || { debit: 0, credit: 0 };
    agg.debit += Number(l.debit) || 0;
    agg.credit += Number(l.credit) || 0;
    map.set(l.ledgerId, agg);
  });
  return map;
}
