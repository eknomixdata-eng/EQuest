// ---------------------------------------------------------------------
// Demo data — loads a realistic, fully-removable sample business
// ---------------------------------------------------------------------
// Every record this module creates is tagged `demo: true`. Removing demo
// data deletes exactly those records (plus the journal entries posted
// from demo invoices) and nothing the person entered themselves.
import { localDB } from '../db/indexeddb.js';
import { nextNumber } from './numbering.js';
import { postJournal } from './accounting-engine.js';
import { systemLedger } from './seed-data.js';
import { postInvoiceToLedger, adjustInventory } from '../modules/sales-invoice.js';
import { postPurchaseToLedger, adjustInventoryForPurchase } from '../modules/purchase.js';

const CUSTOMERS = [
  { id: 'demo-cust-acme', name: 'Acme Traders', contactPerson: 'Priya Nair', mobile: '+91 98200 11223', email: 'priya@acmetraders.example', address: 'Plot 14, Industrial Estate, Mumbai', gstin: '27AACCA1234F1Z5', creditLimit: 150000, paymentTerms: 'Net 30' },
  { id: 'demo-cust-bluehz', name: 'Blue Horizon Retail', contactPerson: 'Daniel Cho', mobile: '+1 415 555 0199', email: 'daniel@bluehorizon.example', address: '221 Market St, San Francisco, CA', gstin: '', creditLimit: 80000, paymentTerms: 'Net 15' },
  { id: 'demo-cust-coral', name: 'Coral Bay Distributors', contactPerson: 'Fatima Al-Sayed', mobile: '+974 5511 2233', email: 'fatima@coralbay.example', address: 'Al Wakrah Industrial Area, Qatar', gstin: '', creditLimit: 120000, paymentTerms: 'Net 30' },
  { id: 'demo-cust-desert', name: 'Desert Rose Textiles', contactPerson: 'Omar Farouk', mobile: '+971 50 123 4567', email: 'omar@desertrose.example', address: 'Al Quoz, Dubai', gstin: '', creditLimit: 60000, paymentTerms: 'Net 15' },
  { id: 'demo-cust-ever', name: 'Evergreen Foods', contactPerson: 'Grace Mwangi', mobile: '+254 700 112233', email: 'grace@evergreenfoods.example', address: 'Industrial Area, Nairobi', gstin: '', creditLimit: 45000, paymentTerms: 'Net 30' },
  { id: 'demo-cust-falcon', name: 'Falcon Logistics', contactPerson: 'Tom Bennett', mobile: '+44 20 7946 0958', email: 'tom@falconlogistics.example', address: '12 Dock Rd, Southampton', gstin: '', creditLimit: 95000, paymentTerms: 'Net 30' },
  { id: 'demo-cust-golden', name: 'Golden Gate Electronics', contactPerson: 'Wei Zhang', mobile: '+1 628 555 0134', email: 'wei@goldengate.example', address: '88 Bay Ave, San Francisco, CA', gstin: '', creditLimit: 70000, paymentTerms: 'Net 15' },
  { id: 'demo-cust-harbor', name: 'Harbor View Hospitality', contactPerson: 'Isabella Rossi', mobile: '+39 340 123 4567', email: 'isabella@harborview.example', address: 'Via del Porto 5, Genoa', gstin: '', creditLimit: 55000, paymentTerms: 'Net 15' }
];

const SUPPLIERS = [
  { id: 'demo-supp-silver', name: 'Silver Line Suppliers', contactPerson: 'Ravi Kumar', mobile: '+91 98111 22334', email: 'ravi@silverline.example', address: 'Sector 18, Gurugram', gstin: '06AABCS1234F1Z1', creditLimit: 200000, paymentTerms: 'Net 45' },
  { id: 'demo-supp-metro', name: 'Metro Wholesale', contactPerson: 'Linda Park', mobile: '+1 212 555 0142', email: 'linda@metrowholesale.example', address: '5th Ave, New York, NY', gstin: '', creditLimit: 150000, paymentTerms: 'Net 30' },
  { id: 'demo-supp-prime', name: 'Prime Materials Co.', contactPerson: 'Ahmed Yousef', mobile: '+974 5522 3344', email: 'ahmed@primematerials.example', address: 'Salwa Road, Doha', gstin: '', creditLimit: 180000, paymentTerms: 'Net 45' },
  { id: 'demo-supp-nova', name: 'Nova Packaging', contactPerson: 'Elena Petrova', mobile: '+7 495 123 4567', email: 'elena@novapackaging.example', address: 'Tverskaya St, Moscow', gstin: '', creditLimit: 90000, paymentTerms: 'Net 30' },
  { id: 'demo-supp-titan', name: 'Titan Hardware', contactPerson: 'Marcus Webb', mobile: '+61 2 9876 5432', email: 'marcus@titanhardware.example', address: 'George St, Sydney', gstin: '', creditLimit: 110000, paymentTerms: 'Net 30' }
];

const ITEMS = [
  { id: 'demo-item-chair', code: 'FUR-001', name: 'Ergonomic Office Chair', unit: 'Nos', costPrice: 90, sellingPrice: 149, hsnCode: '9401', defaultTaxPct: 12, openingStock: 40, minStock: 10 },
  { id: 'demo-item-standd', name: 'Adjustable Laptop Stand', code: 'ACC-002', unit: 'Nos', costPrice: 18, sellingPrice: 34, hsnCode: '8473', defaultTaxPct: 18, openingStock: 65, minStock: 15 },
  { id: 'demo-item-mouse', name: 'Wireless Mouse', code: 'ACC-003', unit: 'Nos', costPrice: 9, sellingPrice: 19, hsnCode: '8471', defaultTaxPct: 18, openingStock: 120, minStock: 25 },
  { id: 'demo-item-paper', name: 'A4 Paper Ream', code: 'STA-004', unit: 'Ream', costPrice: 3, sellingPrice: 6.5, hsnCode: '4802', defaultTaxPct: 5, openingStock: 300, minStock: 50 },
  { id: 'demo-item-lamp', name: 'LED Desk Lamp', code: 'FUR-005', unit: 'Nos', costPrice: 14, sellingPrice: 27, hsnCode: '9405', defaultTaxPct: 12, openingStock: 55, minStock: 10 },
  { id: 'demo-item-cabinet', name: 'Steel Filing Cabinet', code: 'FUR-006', unit: 'Nos', costPrice: 120, sellingPrice: 210, hsnCode: '9403', defaultTaxPct: 18, openingStock: 18, minStock: 5 },
  { id: 'demo-item-board', name: 'Magnetic Whiteboard 4x3', code: 'STA-007', unit: 'Nos', costPrice: 32, sellingPrice: 58, hsnCode: '9610', defaultTaxPct: 12, openingStock: 22, minStock: 6 },
  { id: 'demo-item-ink', name: 'Ink Cartridge (Black)', code: 'STA-008', unit: 'Nos', costPrice: 11, sellingPrice: 22, hsnCode: '8443', defaultTaxPct: 18, openingStock: 90, minStock: 20 },
  { id: 'demo-item-hub', name: 'USB-C Hub 7-in-1', code: 'ACC-009', unit: 'Nos', costPrice: 16, sellingPrice: 32, hsnCode: '8471', defaultTaxPct: 18, openingStock: 48, minStock: 12 },
  { id: 'demo-item-keyboard', name: 'Ergonomic Keyboard', code: 'ACC-010', unit: 'Nos', costPrice: 26, sellingPrice: 48, hsnCode: '8471', defaultTaxPct: 18, openingStock: 40, minStock: 10 }
];

const COST_CENTRES = [
  { id: 'demo-cc-ho', name: 'Head Office', description: 'Corporate overheads and admin' },
  { id: 'demo-cc-wh', name: 'Warehouse', description: 'Fulfilment and logistics' },
  { id: 'demo-cc-retail', name: 'Retail Outlet', description: 'Front-of-store operations' }
];

const JOBS = [
  { id: 'demo-job-web', name: 'Website Revamp', description: 'Q2 digital storefront refresh' },
  { id: 'demo-job-fitout', name: 'Office Fitout', description: 'New branch furniture rollout' },
  { id: 'demo-job-campaign', name: 'Q3 Marketing Campaign', description: 'Seasonal promotional push' }
];

const SALESMEN = [
  { id: 'demo-sales-aisha', name: 'Aisha Khan', mobile: '+974 5533 4455', email: 'aisha@eknomix.example' },
  { id: 'demo-sales-rahul', name: 'Rahul Mehta', mobile: '+91 98220 33445', email: 'rahul@eknomix.example' },
  { id: 'demo-sales-sofia', name: 'Sofia Torres', mobile: '+1 305 555 0176', email: 'sofia@eknomix.example' },
  { id: 'demo-sales-james', name: 'James Park', mobile: '+44 7700 900123', email: 'james@eknomix.example' }
];

// [daysAgo, customerId, salesmanId, costCentreId, jobId|null, paymentMode, receivedFraction, status, lines]
// lines: [itemId, qty]
const INVOICE_PLAN = [
  [8,  'demo-cust-acme',   'demo-sales-aisha', 'demo-cc-ho',     null,               'Credit', 0,    'Confirmed', [['demo-item-chair', 4], ['demo-item-lamp', 4]]],
  [15, 'demo-cust-bluehz', 'demo-sales-rahul', 'demo-cc-retail', null,               'Bank',   0.5,  'Confirmed', [['demo-item-mouse', 20], ['demo-item-keyboard', 10]]],
  [22, 'demo-cust-golden', 'demo-sales-sofia', 'demo-cc-retail', 'demo-job-web',     'Credit', 0,    'Confirmed', [['demo-item-hub', 15], ['demo-item-standd', 8]]],

  [35, 'demo-cust-coral',  'demo-sales-james', 'demo-cc-wh',     null,               'Bank',   0.4,  'Confirmed', [['demo-item-cabinet', 6], ['demo-item-board', 4]]],
  [45, 'demo-cust-desert', 'demo-sales-aisha', 'demo-cc-ho',     'demo-job-fitout',  'Credit', 0,    'Confirmed', [['demo-item-chair', 10], ['demo-item-cabinet', 3]]],
  [58, 'demo-cust-harbor', 'demo-sales-rahul', 'demo-cc-retail', null,               'Cash',   0.6,  'Confirmed', [['demo-item-lamp', 12], ['demo-item-paper', 40]]],

  [65, 'demo-cust-ever',   'demo-sales-sofia', 'demo-cc-wh',     null,               'Credit', 0,    'Confirmed', [['demo-item-paper', 80], ['demo-item-ink', 15]]],
  [75, 'demo-cust-falcon', 'demo-sales-james', 'demo-cc-ho',     'demo-job-campaign','Bank',   0.3,  'Confirmed', [['demo-item-board', 6], ['demo-item-mouse', 25]]],
  [88, 'demo-cust-acme',   'demo-sales-aisha', 'demo-cc-retail', null,               'Credit', 0,    'Confirmed', [['demo-item-keyboard', 14], ['demo-item-hub', 10]]],

  [100,'demo-cust-bluehz', 'demo-sales-rahul', 'demo-cc-wh',     null,               'Credit', 0,    'Confirmed', [['demo-item-ink', 30], ['demo-item-paper', 50]]],
  [120,'demo-cust-golden', 'demo-sales-sofia', 'demo-cc-ho',     null,               'Credit', 0,    'Confirmed', [['demo-item-standd', 18], ['demo-item-mouse', 30]]],
  [150,'demo-cust-coral',  'demo-sales-james', 'demo-cc-retail', 'demo-job-web',     'Credit', 0,    'Confirmed', [['demo-item-chair', 6], ['demo-item-lamp', 6]]],

  [2,  'demo-cust-desert', 'demo-sales-aisha', 'demo-cc-ho',     null,               'Cash',   1,    'Paid',      [['demo-item-cabinet', 4], ['demo-item-board', 2]]],
  [4,  'demo-cust-harbor', 'demo-sales-rahul', 'demo-cc-retail', null,               'UPI',    1,    'Paid',      [['demo-item-keyboard', 20], ['demo-item-hub', 12]]],
  [6,  'demo-cust-ever',   'demo-sales-sofia', 'demo-cc-wh',     null,               'Card',   1,    'Paid',      [['demo-item-paper', 60], ['demo-item-ink', 10]]],
  [1,  'demo-cust-falcon', 'demo-sales-james', 'demo-cc-ho',     'demo-job-campaign','Cash',   1,    'Paid',      [['demo-item-mouse', 18], ['demo-item-standd', 6]]],

  [3,  'demo-cust-acme',   'demo-sales-aisha', 'demo-cc-ho',     null,               'Credit', 0,    'Draft',     [['demo-item-chair', 2]]]
];

function demoRound2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function demoLineBase(qty, rate, discountPct) { const g = qty * rate; return demoRound2(g - g * discountPct / 100); }
function demoLineTax(base, taxPct) { return demoRound2(base * taxPct / 100); }

const ITEM_MAP = new Map(ITEMS.map((i) => [i.id, i]));

export async function isDemoDataLoaded() {
  const flag = await localDB.get('settings', 'demo-data-loaded');
  return !!flag?.value;
}

export async function loadDemoData() {
  if (await isDemoDataLoaded()) return { alreadyLoaded: true };

  for (const c of CUSTOMERS) await localDB.put('customers', { ...c, demo: true }, { noSync: true });
  for (const s of SUPPLIERS) await localDB.put('suppliers', { ...s, demo: true }, { noSync: true });
  for (const it of ITEMS) await localDB.put('items', { ...it, demo: true }, { noSync: true });
  for (const cc of COST_CENTRES) await localDB.put('costCentres', { ...cc, demo: true }, { noSync: true });
  for (const j of JOBS) await localDB.put('jobs', { ...j, demo: true }, { noSync: true });
  for (const sm of SALESMEN) await localDB.put('salesmen', { ...sm, demo: true }, { noSync: true });

  const custMap = new Map(CUSTOMERS.map((c) => [c.id, c.name]));
  const today = new Date();

  for (const [daysAgo, customerId, salesmanId, costCentreId, jobId, paymentMode, receivedFraction, status, linePlan] of INVOICE_PLAN) {
    const date = new Date(today);
    date.setDate(date.getDate() - daysAgo);
    const dateISO = date.toISOString().slice(0, 10);

    const lines = linePlan.map(([itemId, qty]) => {
      const item = ITEM_MAP.get(itemId);
      return { itemId, itemName: item.name, qty, rate: item.sellingPrice, discountPct: 0, taxPct: item.defaultTaxPct };
    });
    const subtotal = round2(lines.reduce((s, l) => s + demoLineBase(l.qty, l.rate, l.discountPct), 0));
    const taxTotal = round2(lines.reduce((s, l) => s + demoLineTax(demoLineBase(l.qty, l.rate, l.discountPct), l.taxPct), 0));
    const grandTotal = round2(subtotal + taxTotal);
    const amountReceived = round2(grandTotal * receivedFraction);

    const invoiceNo = await nextNumber('SalesInvoice');
    const invoice = await localDB.put('invoices', {
      invoiceNo, date: dateISO,
      customerId, customerName: custMap.get(customerId),
      costCentreId, salesmanId, jobId,
      paymentMode, lines, subtotal, additionalDiscount: 0, freight: 0, taxTotal, grandTotal,
      amountReceived, status, demo: true
    }, { noSync: true });

    if (status !== 'Draft') {
      await postInvoiceToLedger(invoice);
      await adjustInventory(invoice);
    }
  }

  await seedDemoPurchases(today);
  await seedDemoQuotations(custMap, today);
  await seedDemoReceiptAndPayment(custMap, today);
  await seedDemoExpenseIncome(today);
  await seedDemoJournal(today);

  await localDB.put('settings', { id: 'demo-data-loaded', value: true }, { noSync: true });
  await localDB.logAudit('LOAD_DEMO_DATA', { customers: CUSTOMERS.length, invoices: INVOICE_PLAN.length });
  return { alreadyLoaded: false, invoiceCount: INVOICE_PLAN.length, customerCount: CUSTOMERS.length };
}

const SUPP_MAP_NAME = new Map(SUPPLIERS.map((s) => [s.id, s.name]));

async function seedDemoPurchases(today) {
  const plan = [
    [12, 'demo-supp-silver', 'Bank', 0.6, 'Confirmed', [['demo-item-chair', 10], ['demo-item-cabinet', 4]]],
    [40, 'demo-supp-prime', 'Credit', 0, 'Confirmed', [['demo-item-paper', 100], ['demo-item-ink', 20]]],
    [70, 'demo-supp-titan', 'Credit', 0, 'Confirmed', [['demo-item-board', 8]]],
    [3, 'demo-supp-metro', 'Cash', 1, 'Paid', [['demo-item-mouse', 30], ['demo-item-keyboard', 15]]]
  ];
  for (const [daysAgo, supplierId, paymentMode, paidFraction, status, linePlan] of plan) {
    const date = new Date(today); date.setDate(date.getDate() - daysAgo);
    const lines = linePlan.map(([itemId, qty]) => {
      const item = ITEM_MAP.get(itemId);
      return { itemId, itemName: item.name, qty, rate: item.costPrice, discountPct: 0, taxPct: item.defaultTaxPct };
    });
    const subtotal = round2(lines.reduce((s, l) => s + demoLineBase(l.qty, l.rate, l.discountPct), 0));
    const taxTotal = round2(lines.reduce((s, l) => s + demoLineTax(demoLineBase(l.qty, l.rate, l.discountPct), l.taxPct), 0));
    const grandTotal = round2(subtotal + taxTotal);
    const billNo = await nextNumber('Purchase');
    const purchase = await localDB.put('purchases', {
      billNo, date: date.toISOString().slice(0, 10), supplierId, supplierName: SUPP_MAP_NAME.get(supplierId),
      supplierRef: '', costCentreId: null, jobId: null, transactionType: 'Local Purchase', paymentMode, isReturn: false,
      lines, subtotal, additionalDiscount: 0, freight: 0, taxTotal, grandTotal,
      amountPaid: round2(grandTotal * paidFraction), status, demo: true
    }, { noSync: true });
    await postPurchaseToLedger(purchase);
    await adjustInventoryForPurchase(purchase);
  }
}

async function seedDemoQuotations(custMap, today) {
  const plan = [
    [5, 'demo-cust-golden', 'Sent', [['demo-item-hub', 12], ['demo-item-standd', 6]]],
    [18, 'demo-cust-harbor', 'Accepted', [['demo-item-chair', 8]]]
  ];
  for (const [daysAgo, customerId, status, linePlan] of plan) {
    const date = new Date(today); date.setDate(date.getDate() - daysAgo);
    const lines = linePlan.map(([itemId, qty]) => {
      const item = ITEM_MAP.get(itemId);
      return { itemId, itemName: item.name, qty, rate: item.sellingPrice, discountPct: 0, taxPct: item.defaultTaxPct };
    });
    const subtotal = round2(lines.reduce((s, l) => s + demoLineBase(l.qty, l.rate, l.discountPct), 0));
    const taxTotal = round2(lines.reduce((s, l) => s + demoLineTax(demoLineBase(l.qty, l.rate, l.discountPct), l.taxPct), 0));
    const grandTotal = round2(subtotal + taxTotal);
    const validUntil = new Date(date); validUntil.setDate(validUntil.getDate() + 30);
    const quotationNo = await nextNumber('Quotation');
    await localDB.put('quotations', {
      quotationNo, date: date.toISOString().slice(0, 10), validUntil: validUntil.toISOString().slice(0, 10),
      customerId, customerName: custMap.get(customerId), salesmanId: null, costCentreId: null, jobId: null,
      lines, subtotal, freight: 0, taxTotal, grandTotal,
      terms: 'Payment due within 15 days of invoice.', notes: '', status, demo: true
    }, { noSync: true });
  }
}

async function seedDemoReceiptAndPayment(custMap, today) {
  const [debtors, creditors, cash, bank] = await Promise.all([
    systemLedger('debtorsControl'), systemLedger('creditorsControl'), systemLedger('cash'), systemLedger('bank')
  ]);

  const receiptDate = new Date(today); receiptDate.setDate(receiptDate.getDate() - 9);
  const receiptNo = await nextNumber('Receipt');
  const receipt = await localDB.put('receipts', {
    receiptNo, date: receiptDate.toISOString().slice(0, 10),
    customerId: 'demo-cust-golden', customerName: custMap.get('demo-cust-golden'),
    paymentMode: 'Bank', narration: 'Advance ahead of next order', amount: 1500, advanceAmount: 1500,
    allocations: {}, demo: true
  }, { noSync: true });
  if (debtors && bank) {
    await postJournal({
      date: receipt.date, narration: `Receipt ${receiptNo} — ${receipt.customerName}`,
      voucherType: 'Receipt', refId: receipt.id,
      lines: [{ ledgerId: bank.id, debit: 1500 }, { ledgerId: debtors.id, credit: 1500 }]
    });
  }

  const paymentDate = new Date(today); paymentDate.setDate(paymentDate.getDate() - 6);
  const paymentNo = await nextNumber('Payment');
  const payment = await localDB.put('payments', {
    paymentNo, date: paymentDate.toISOString().slice(0, 10),
    supplierId: 'demo-supp-prime', supplierName: SUPP_MAP_NAME.get('demo-supp-prime'),
    paymentMode: 'Bank', narration: 'Advance against upcoming stock order', amount: 800, advanceAmount: 800,
    allocations: {}, demo: true
  }, { noSync: true });
  if (creditors && bank) {
    await postJournal({
      date: payment.date, narration: `Payment ${paymentNo} — ${payment.supplierName}`,
      voucherType: 'Payment', refId: payment.id,
      lines: [{ ledgerId: creditors.id, debit: 800 }, { ledgerId: bank.id, credit: 800 }]
    });
  }
}

async function seedDemoExpenseIncome(today) {
  const [rentL, genExpL, otherIncomeL, cash, bank] = await Promise.all([
    (await localDB.getAll('ledgers')).find((l) => l.name === 'Rent Expense'),
    (await localDB.getAll('ledgers')).find((l) => l.name === 'General Expenses'),
    (await localDB.getAll('ledgers')).find((l) => l.name === 'Other Income'),
    systemLedger('cash'), systemLedger('bank')
  ]);

  if (rentL && bank) {
    const date = new Date(today); date.setDate(date.getDate() - 15);
    const voucherNo = await nextNumber('Journal');
    const expense = await localDB.put('expenses', {
      voucherNo, date: date.toISOString().slice(0, 10), paymentMode: 'Bank', narration: 'Monthly office rent',
      lines: [{ ledgerId: rentL.id, ledgerName: rentL.name, costCentreId: 'demo-cc-ho', jobId: null, salesmanId: null, amount: 1200 }],
      total: 1200, demo: true
    }, { noSync: true });
    await postJournal({
      date: expense.date, narration: `Expense ${voucherNo} — Monthly office rent`, voucherType: 'Expense', refId: expense.id,
      lines: [{ ledgerId: rentL.id, debit: 1200, costCentreId: 'demo-cc-ho' }, { ledgerId: bank.id, credit: 1200 }]
    });
  }
  if (genExpL && cash) {
    const date = new Date(today); date.setDate(date.getDate() - 4);
    const voucherNo = await nextNumber('Journal');
    const expense = await localDB.put('expenses', {
      voucherNo, date: date.toISOString().slice(0, 10), paymentMode: 'Cash', narration: 'Courier & delivery charges',
      lines: [{ ledgerId: genExpL.id, ledgerName: genExpL.name, costCentreId: 'demo-cc-wh', jobId: null, salesmanId: null, amount: 85 }],
      total: 85, demo: true
    }, { noSync: true });
    await postJournal({
      date: expense.date, narration: `Expense ${voucherNo} — Courier & delivery charges`, voucherType: 'Expense', refId: expense.id,
      lines: [{ ledgerId: genExpL.id, debit: 85, costCentreId: 'demo-cc-wh' }, { ledgerId: cash.id, credit: 85 }]
    });
  }
  if (otherIncomeL && bank) {
    const date = new Date(today); date.setDate(date.getDate() - 20);
    const voucherNo = await nextNumber('Journal');
    const income = await localDB.put('incomes', {
      voucherNo, date: date.toISOString().slice(0, 10), paymentMode: 'Bank', narration: 'Scrap material sale',
      lines: [{ ledgerId: otherIncomeL.id, ledgerName: otherIncomeL.name, costCentreId: 'demo-cc-wh', jobId: null, salesmanId: null, amount: 220 }],
      total: 220, demo: true
    }, { noSync: true });
    await postJournal({
      date: income.date, narration: `Income ${voucherNo} — Scrap material sale`, voucherType: 'Income', refId: income.id,
      lines: [{ ledgerId: bank.id, debit: 220 }, { ledgerId: otherIncomeL.id, credit: 220, costCentreId: 'demo-cc-wh' }]
    });
  }
}

async function seedDemoJournal(today) {
  const ledgers = await localDB.getAll('ledgers');
  const fixedAssets = ledgers.find((l) => l.name === 'Fixed Assets');
  const capital = ledgers.find((l) => l.name === "Owner's Capital");
  if (!fixedAssets || !capital) return;
  const date = new Date(today); date.setDate(date.getDate() - 25);
  const journal = await postJournal({
    date: date.toISOString().slice(0, 10),
    narration: 'Owner contributed office equipment as capital',
    voucherType: 'Journal',
    lines: [{ ledgerId: fixedAssets.id, debit: 2000 }, { ledgerId: capital.id, credit: 2000 }]
  });
  await localDB.put('journals', { ...journal, demo: true }, { noSync: true });
}

export async function removeDemoData() {
  const demoStores = ['customers', 'suppliers', 'items', 'costCentres', 'jobs', 'salesmen',
    'invoices', 'purchases', 'quotations', 'receipts', 'payments', 'expenses', 'incomes'];

  // Collect every id of a demo-tagged voucher — journal lines posted with refId
  // matching any of these get cleaned up along with the voucher itself.
  const demoVoucherIds = new Set();
  for (const storeName of demoStores) {
    const rows = await localDB.getAll(storeName);
    rows.filter((r) => r.demo).forEach((r) => demoVoucherIds.add(r.id));
  }

  const allJournals = await localDB.getAll('journals');
  const demoJournalIds = new Set(
    allJournals.filter((j) => j.demo || demoVoucherIds.has(j.refId)).map((j) => j.id)
  );

  const allLines = await localDB.getAll('journalLines');
  for (const line of allLines) {
    if (demoJournalIds.has(line.journalId) || demoVoucherIds.has(line.refId)) {
      await localDB.remove('journalLines', line.id, { noSync: true });
    }
  }
  for (const j of allJournals) {
    if (demoJournalIds.has(j.id)) await localDB.remove('journals', j.id, { noSync: true });
  }

  let removedCount = 0;
  for (const storeName of demoStores) {
    const rows = await localDB.getAll(storeName);
    for (const r of rows) {
      if (r.demo) { await localDB.remove(storeName, r.id, { noSync: true }); removedCount++; }
    }
  }

  await localDB.put('settings', { id: 'demo-data-loaded', value: false }, { noSync: true });
  await localDB.logAudit('REMOVE_DEMO_DATA', { removedCount });
  return { removedCount };
}
