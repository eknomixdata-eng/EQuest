// ---------------------------------------------------------------------
// First-run seed data — default Chart of Accounts, tax settings, demo masters
// ---------------------------------------------------------------------
// The group structure below mirrors Tally's standard Chart of Accounts:
// each ledger has a fundamental accounting `group` (Asset/Liability/Equity/
// Income/Expense — this is what the double-entry engine uses for debit/
// credit convention) plus a `tallyGroup` sub-classification (Sundry
// Debtors, Duties & Taxes, Direct Expenses, etc.) that matches what a
// Tally user would recognize, and an `isDirect` flag distinguishing
// Trading-Account items (Direct Income/Expenses, feed Gross Profit) from
// P&L-Account items (Indirect Income/Expenses, feed Net Profit).
import { localDB } from '../db/indexeddb.js';

export const TALLY_GROUPS = {
  Asset: [
    'Cash-in-hand', 'Bank Accounts', 'Sundry Debtors', 'Stock-in-hand',
    'Deposits (Asset)', 'Loans & Advances (Asset)', 'Fixed Assets', 'Investments',
    'Current Assets', 'Misc. Expenses (Asset)'
  ],
  Liability: [
    'Sundry Creditors', 'Duties & Taxes', 'Provisions',
    'Secured Loans', 'Unsecured Loans', 'Bank OD A/c', 'Current Liabilities'
  ],
  Equity: ['Capital Account', 'Reserves & Surplus'],
  Income: ['Sales Accounts', 'Direct Income', 'Indirect Income'],
  Expense: ['Purchase Accounts', 'Direct Expenses', 'Indirect Expenses']
};

const DIRECT_TALLY_GROUPS = new Set(['Sales Accounts', 'Direct Income', 'Purchase Accounts', 'Direct Expenses']);
export function isDirectTallyGroup(tallyGroup) { return DIRECT_TALLY_GROUPS.has(tallyGroup); }

export const COST_NATURES = ['Fixed', 'Variable', 'Semi-Variable'];

const DEFAULT_LEDGERS = [
  // Assets
  { name: 'Cash in Hand',        group: 'Asset', tallyGroup: 'Cash-in-hand', system: 'cash' },
  { name: 'Petty Cash',          group: 'Asset', tallyGroup: 'Cash-in-hand', system: 'pettyCash' },
  { name: 'Bank Account',        group: 'Asset', tallyGroup: 'Bank Accounts', system: 'bank' },
  { name: 'Accounts Receivable', group: 'Asset', tallyGroup: 'Sundry Debtors', system: 'debtorsControl' },
  { name: 'Inventory',           group: 'Asset', tallyGroup: 'Stock-in-hand', system: 'inventory' },
  { name: 'Input Tax Credit',    group: 'Asset', tallyGroup: 'Current Assets', system: 'inputTax' },
  { name: 'Fixed Assets',        group: 'Asset', tallyGroup: 'Fixed Assets' },
  // Liabilities
  { name: 'Accounts Payable',    group: 'Liability', tallyGroup: 'Sundry Creditors', system: 'creditorsControl' },
  { name: 'Output Tax Payable',  group: 'Liability', tallyGroup: 'Duties & Taxes', system: 'outputTax' },
  { name: 'TDS Payable',         group: 'Liability', tallyGroup: 'Duties & Taxes', system: 'tdsPayable' },
  { name: 'Salary Payable',      group: 'Liability', tallyGroup: 'Current Liabilities', system: 'salaryPayable' },
  // Equity
  { name: "Owner's Capital",     group: 'Equity', tallyGroup: 'Capital Account' },
  { name: 'Retained Earnings',   group: 'Equity', tallyGroup: 'Reserves & Surplus' },
  // Income
  { name: 'Sales',               group: 'Income', tallyGroup: 'Sales Accounts', system: 'sales' },
  { name: 'Sales Discount Given',group: 'Income', tallyGroup: 'Sales Accounts', system: 'salesDiscount', contra: true },
  { name: 'Other Income',        group: 'Income', tallyGroup: 'Indirect Income' },
  // Expense
  { name: 'Purchases',           group: 'Expense', tallyGroup: 'Purchase Accounts', system: 'purchases', costNature: 'Variable' },
  { name: 'Purchase Discount Received', group: 'Expense', tallyGroup: 'Purchase Accounts', system: 'purchaseDiscount', contra: true },
  { name: 'Freight & Forwarding',group: 'Expense', tallyGroup: 'Direct Expenses', system: 'freight', costNature: 'Variable' },
  { name: 'Salary & Wages',      group: 'Expense', tallyGroup: 'Indirect Expenses', system: 'salary', costNature: 'Fixed' },
  { name: 'Rent Expense',        group: 'Expense', tallyGroup: 'Indirect Expenses', costNature: 'Fixed' },
  { name: 'Round Off',           group: 'Expense', tallyGroup: 'Indirect Expenses', system: 'roundOff' },
  { name: 'General Expenses',    group: 'Expense', tallyGroup: 'Indirect Expenses', costNature: 'Variable' },
  { name: 'Electricity & Utilities', group: 'Expense', tallyGroup: 'Indirect Expenses', costNature: 'Semi-Variable' }
];

export async function seedIfEmpty() {
  const existing = await localDB.getAll('ledgers');
  if (existing.length > 0) return false;

  for (const l of DEFAULT_LEDGERS) {
    await localDB.put('ledgers', l, { noSync: true });
  }

  await localDB.put('companies', {
    id: 'default-company',
    name: 'My Company Pvt Ltd',
    address: '', phone: '', email: '', gstin: '',
    financialYearStartMonth: 4 // April
  }, { noSync: true });

  await localDB.put('settings', {
    id: 'tax-config',
    mode: 'NOT_APPLICABLE', // NOT_APPLICABLE | GST | VAT | SALES_TAX | CUSTOM
    companyState: ''
  }, { noSync: true });

  await localDB.put('settings', { id: 'active-company', companyId: 'default-company' }, { noSync: true });

  await localDB.logAudit('SEED_DEFAULTS', { ledgerCount: DEFAULT_LEDGERS.length });
  return true;
}

/** Convenience lookup used by modules that need e.g. "the Sales ledger". */
export async function systemLedger(systemKey) {
  const ledgers = await localDB.getAll('ledgers');
  return ledgers.find((l) => l.system === systemKey) || null;
}
