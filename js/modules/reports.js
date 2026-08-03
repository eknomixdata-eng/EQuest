import { localDB } from '../db/indexeddb.js';
import { trialBalance, profitAndLoss, balanceSheet, generalLedger, ledgerBalance, GROUP_NATURE } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { fmtMoney, fmtDate, todayISO, bindDeepLinks, renderFilterBar, getCompanyBranding, downloadCsv } from '../app-utils.js';

export async function renderReport(container, reportKey, param) {
  const renderers = {
    trialBalance: renderTrialBalance,
    profitAndLoss: renderProfitAndLoss,
    balanceSheet: renderBalanceSheet,
    cashFlow: renderCashFlowStatement,
    generalLedger: (el) => renderGeneralLedgerPicker(el, param),
    salesRegister: renderSalesRegister,
    purchaseRegister: renderPurchaseRegister,
    receiptRegister: renderReceiptRegister,
    paymentRegister: renderPaymentRegister,
    journalRegister: renderJournalRegister,
    expenseRegister: () => renderExpenseIncomeRegister(container, 'expense'),
    incomeRegister: () => renderExpenseIncomeRegister(container, 'income'),
    cashBook: () => renderCashBankBook(container, 'cash'),
    bankBook: () => renderCashBankBook(container, 'bank'),
    dayBook: renderDayBook,
    voucherRegister: renderVoucherRegister,
    receivables: renderReceivables,
    payables: renderPayables,
    advances: renderAdvances,
    payrollRegister: renderPayrollRegister,
    statementSelector: renderStatementSelector,
    userLog: renderUserLog,
    ratioAnalysis: renderRatioAnalysis
  };
  const fn = renderers[reportKey] || renderTrialBalance;
  await fn(container);
}

async function reportHeader(title, subtitle, icon) {
  const brand = await getCompanyBranding();
  const today = fmtDate(todayISO());
  document.title = `${brand.name} — ${title} — ${today}`;
  return `
    <div class="print-only-header">
      <div class="print-only-brand">
        ${brand.logoDataUrl ? `<img src="${brand.logoDataUrl}" />` : ''}
        <div>
          <div class="print-only-name">🏢 ${brand.name}</div>
          <div class="print-only-contact">${[brand.address, brand.phone, brand.email, brand.website].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <div class="print-only-title">${icon || ''} ${title}<div class="print-only-date">Generated ${today}</div></div>
    </div>
    <div class="page-header">
      <div><div class="page-title">${icon ? icon + ' ' : ''}${title}</div><div class="page-subtitle">${subtitle}</div></div>
      <button class="btn no-print" onclick="window.print()">🖨 Print / Export PDF</button>
    </div>`;
}

/** Renders a row of colorful summary KPI cards above a register/report.
 *  cards: [{label, value, color: 'teal'|'blue'|'purple'|'amber'|'red'|'slate', icon, isCount}] */
function reportKpis(cards) {
  return `<div class="grid grid-4 report-kpis">
    ${cards.map((c) => `
      <div class="card report-kpi rk-${c.color || 'slate'}">
        <div class="kpi-label">${c.icon || ''} ${c.label}</div>
        <div class="kpi-value" style="font-size:20px">${c.isCount ? c.value : fmtMoney(c.value)}</div>
      </div>`).join('')}
  </div>`;
}

async function renderTrialBalance(container, grouped = true) {
  const tb = await trialBalance({});
  const ledgers = await localDB.getAll('ledgers');
  const ledgerById = new Map(ledgers.map((l) => [l.id, l]));

  container.innerHTML = `
    ${await reportHeader('Trial Balance', `As of ${fmtDate(todayISO())}`, '⚖️')}
    <div class="tag-filter no-print" id="tb-group-toggle" style="margin-bottom:14px">
      <button data-grouped="1" class="${grouped ? 'active' : ''}">📂 Grouped by Tally Group</button>
      <button data-grouped="0" class="${!grouped ? 'active' : ''}">📄 Flat List (Ungrouped)</button>
    </div>
    ${reportKpis([
      { label: 'Total Debit', value: tb.totalDebit, color: 'blue', icon: '⬅️' },
      { label: 'Total Credit', value: tb.totalCredit, color: 'purple', icon: '➡️' },
      { label: 'Ledgers with Activity', value: tb.rows.length, color: 'slate', icon: '📒', isCount: true },
      { label: 'Status', value: Math.abs(tb.totalDebit - tb.totalCredit) > 0.01 ? '⚠️ Out of Balance' : '✅ Balanced', color: Math.abs(tb.totalDebit - tb.totalCredit) > 0.01 ? 'red' : 'teal', icon: '', isCount: true }
    ])}
    ${grouped ? renderGroupedTrialBalance(tb, ledgerById) : `
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Ledger</th><th>Group</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
        <tbody>
          ${tb.rows.map((r) => `<tr class="clickable-row" data-route-link="report-gl/${r.ledgerId}"><td>${r.name}</td><td><span class="badge badge-slate">${r.group}</span></td><td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr style="font-weight:700;border-top:2px solid var(--ink-900)"><td colspan="2">Total</td><td class="num">${fmtMoney(tb.totalDebit)}</td><td class="num">${fmtMoney(tb.totalCredit)}</td></tr></tfoot>
      </table>
    </div>`}
    ${Math.abs(tb.totalDebit - tb.totalCredit) > 0.01 ? `<div class="badge badge-red" style="margin-top:10px">Out of balance by ${fmtMoney(tb.totalDebit - tb.totalCredit)}</div>` : `<div class="badge badge-green" style="margin-top:10px">Books balance ✓</div>`}`;

  container.querySelectorAll('#tb-group-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => renderTrialBalance(container, btn.dataset.grouped === '1'));
  });
  container.querySelectorAll('.tg-toggle').forEach((btn) => {
    btn.addEventListener('click', () => btn.closest('.tg-section').classList.toggle('collapsed'));
  });
  bindDeepLinks(container);
}

function renderGroupedTrialBalance(tb, ledgerById) {
  const byGroup = new Map();
  tb.rows.forEach((r) => {
    const l = ledgerById.get(r.ledgerId);
    const key = `${r.group} — ${l?.tallyGroup || 'Ungrouped'}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(r);
  });
  return `<div class="card">
    ${[...byGroup.entries()].map(([groupKey, rows]) => {
      const subDebit = rows.reduce((s, r) => s + r.debit, 0);
      const subCredit = rows.reduce((s, r) => s + r.credit, 0);
      return `
      <div class="tg-section" style="margin-bottom:10px">
        <div class="tg-toggle" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;padding:8px 10px;background:var(--paper);border-radius:6px;font-weight:700;font-size:12.5px">
          <span>📂 ${groupKey} <span class="tg-chevron" style="font-size:10px;margin-left:4px">▾</span></span>
          <span class="mono">Dr ${fmtMoney(subDebit)} &nbsp; Cr ${fmtMoney(subCredit)}</span>
        </div>
        <table class="data-table tg-body">
          <tbody>
            ${rows.map((r) => `<tr class="clickable-row" data-route-link="report-gl/${r.ledgerId}"><td>${r.name}</td><td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    }).join('')}
    <div style="display:flex;justify-content:space-between;font-weight:700;padding:10px;border-top:2px solid var(--ink-900)">
      <span>Total</span><span class="mono">Dr ${fmtMoney(tb.totalDebit)} &nbsp; Cr ${fmtMoney(tb.totalCredit)}</span>
    </div>
  </div>`;
}

async function renderProfitAndLoss(container, view = 'standard') {
  const pl = await profitAndLoss({});
  const ledgers = await localDB.getAll('ledgers');
  const ledgerById = new Map(ledgers.map((l) => [l.id, l]));

  const byNature = { Fixed: 0, Variable: 0, 'Semi-Variable': 0, Unclassified: 0 };
  pl.expense.forEach((r) => {
    const l = ledgerById.get(r.ledgerId);
    const nat = l?.costNature || 'Unclassified';
    byNature[nat] = (byNature[nat] || 0) + r.amount;
  });

  container.innerHTML = `
    ${await reportHeader('Profit & Loss Account', `Financial Year to Date`, '📈')}
    <div class="tag-filter no-print" id="pl-view-toggle" style="margin-bottom:14px">
      <button data-view="standard" class="${view === 'standard' ? 'active' : ''}">📊 Standard</button>
      <button data-view="cost-nature" class="${view === 'cost-nature' ? 'active' : ''}">🌗 By Cost Nature</button>
    </div>
    ${reportKpis([
      { label: 'Total Income', value: pl.totalIncome, color: 'teal', icon: '💰' },
      { label: 'Total Expense', value: pl.totalExpense, color: 'amber', icon: '💸' },
      { label: 'Net Profit', value: pl.netProfit, color: pl.netProfit >= 0 ? 'teal' : 'red', icon: pl.netProfit >= 0 ? '📈' : '📉' },
      { label: 'Margin', value: pl.totalIncome ? (Math.round((pl.netProfit / pl.totalIncome) * 1000) / 10) + '%' : '—', color: 'purple', icon: '📐', isCount: true }
    ])}
    ${view === 'cost-nature' ? `
    <div class="grid grid-2" style="margin-bottom:14px">
      <div class="card">
        <div class="section-title">📌 Fixed Costs</div>
        <div class="kpi-value" style="font-size:22px">${fmtMoney(byNature.Fixed)}</div>
        <div class="page-subtitle">Rent, salaries, and other costs that don't scale with activity</div>
      </div>
      <div class="card">
        <div class="section-title">📊 Variable Costs</div>
        <div class="kpi-value" style="font-size:22px">${fmtMoney(byNature.Variable)}</div>
        <div class="page-subtitle">Purchases, freight, and other costs that scale with volume</div>
      </div>
      <div class="card">
        <div class="section-title">🌗 Semi-Variable Costs</div>
        <div class="kpi-value" style="font-size:22px">${fmtMoney(byNature['Semi-Variable'])}</div>
        <div class="page-subtitle">Utilities and mixed costs with both fixed and variable components</div>
      </div>
      <div class="card">
        <div class="section-title">❓ Unclassified</div>
        <div class="kpi-value" style="font-size:22px">${fmtMoney(byNature.Unclassified)}</div>
        <div class="page-subtitle">Tag these in Chart of Accounts → Edit Ledger → Nature of Cost</div>
      </div>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Expense Ledger</th><th>Cost Nature</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${pl.expense.map((r) => {
            const l = ledgerById.get(r.ledgerId);
            const nat = l?.costNature;
            const badge = nat === 'Fixed' ? 'badge-blue' : nat === 'Variable' ? 'badge-amber' : nat === 'Semi-Variable' ? 'badge-purple' : 'badge-slate';
            return `<tr><td>${r.name}</td><td><span class="badge ${badge}">${nat || 'Unclassified'}</span></td><td class="num">${fmtMoney(r.amount)}</td></tr>`;
          }).join('') || '<tr><td colspan="3">—</td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="2">Total Expense</td><td class="num">${fmtMoney(pl.totalExpense)}</td></tr></tfoot>
      </table>
    </div>` : `
    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">💰 Income</div>
        <table class="data-table"><tbody>
          ${pl.income.map((r) => `<tr><td>${r.name}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('') || '<tr><td>—</td><td></td></tr>'}
        </tbody><tfoot><tr style="font-weight:700"><td>Total Income</td><td class="num">${fmtMoney(pl.totalIncome)}</td></tr></tfoot></table>
      </div>
      <div class="card">
        <div class="section-title">💸 Expense</div>
        <table class="data-table"><tbody>
          ${pl.expense.map((r) => `<tr><td>${r.name}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('') || '<tr><td>—</td><td></td></tr>'}
        </tbody><tfoot><tr style="font-weight:700"><td>Total Expense</td><td class="num">${fmtMoney(pl.totalExpense)}</td></tr></tfoot></table>
      </div>
    </div>`}
    <div class="card" style="margin-top:14px">
      <div class="kpi-label">Net Profit / (Loss)</div>
      <div class="kpi-value" style="color:${pl.netProfit >= 0 ? 'var(--accent-dark)' : 'var(--red)'}">${fmtMoney(pl.netProfit)}</div>
    </div>`;

  container.querySelectorAll('#pl-view-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => renderProfitAndLoss(container, btn.dataset.view));
  });
}

async function renderBalanceSheet(container) {
  const bs = await balanceSheet(todayISO());
  container.innerHTML = `
    ${await reportHeader('Balance Sheet', `As of ${fmtDate(todayISO())}`, '🏛️')}
    ${reportKpis([
      { label: 'Total Assets', value: bs.totalAssets, color: 'blue', icon: '🏢' },
      { label: 'Total Liabilities', value: bs.totalLiabilities, color: 'amber', icon: '📉' },
      { label: 'Total Equity', value: bs.totalEquity, color: 'purple', icon: '🧾' },
      { label: 'Retained Earnings', value: bs.retainedEarnings, color: bs.retainedEarnings >= 0 ? 'teal' : 'red', icon: '💹' }
    ])}
    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">🏢 Assets</div>
        <table class="data-table"><tbody>${bs.assets.map((r) => `<tr><td>${r.name}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('') || '<tr><td>—</td><td></td></tr>'}</tbody>
        <tfoot><tr style="font-weight:700"><td>Total Assets</td><td class="num">${fmtMoney(bs.totalAssets)}</td></tr></tfoot></table>
      </div>
      <div class="card">
        <div class="section-title">Liabilities</div>
        <table class="data-table"><tbody>${bs.liabilities.map((r) => `<tr><td>${r.name}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('') || '<tr><td>—</td><td></td></tr>'}</tbody>
        <tfoot><tr style="font-weight:700"><td>Total Liabilities</td><td class="num">${fmtMoney(bs.totalLiabilities)}</td></tr></tfoot></table>
        <div class="section-title" style="margin-top:14px">Equity</div>
        <table class="data-table"><tbody>
          ${bs.equity.map((r) => `<tr><td>${r.name}</td><td class="num">${fmtMoney(r.amount)}</td></tr>`).join('')}
          <tr><td>Retained Earnings (current)</td><td class="num">${fmtMoney(bs.retainedEarnings)}</td></tr>
        </tbody><tfoot><tr style="font-weight:700"><td>Total Equity</td><td class="num">${fmtMoney(bs.totalEquity)}</td></tr></tfoot></table>
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      ${Math.abs(bs.totalAssets - (bs.totalLiabilities + bs.totalEquity)) < 0.01
        ? `<span class="badge badge-green">Balance Sheet ties out ✓ (Assets = Liabilities + Equity)</span>`
        : `<span class="badge badge-red">Out of balance by ${fmtMoney(bs.totalAssets - (bs.totalLiabilities + bs.totalEquity))}</span>`}
    </div>`;
}

async function renderGeneralLedgerPicker(container, preselectLedgerId) {
  const ledgers = (await localDB.getAll('ledgers')).sort((a, b) => a.name.localeCompare(b.name));
  container.innerHTML = `
    ${await reportHeader('General Ledger', 'Select an account to view its statement', '📚')}
    <div class="card" style="margin-bottom:14px">
      <select id="gl-picker" style="width:100%;max-width:360px;padding:8px">
        <option value="">Select ledger…</option>
        ${ledgers.map((l) => `<option value="${l.id}" ${l.id === preselectLedgerId ? 'selected' : ''}>${l.name} (${l.group})</option>`).join('')}
      </select>
    </div>
    <div id="gl-result"></div>
  `;

  async function loadLedger(ledgerId) {
    const result = container.querySelector('#gl-result');
    if (!ledgerId) { result.innerHTML = ''; return; }
    const gl = await generalLedger(ledgerId);
    result.innerHTML = `
      <div class="card">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Voucher</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead>
          <tbody>
            ${gl.rows.map((r) => `<tr class="${r.voucherType === 'SalesInvoice' ? 'clickable-row' : ''}" ${r.voucherType === 'SalesInvoice' ? `data-route-link="sales-invoice/${r.refId}"` : ''}><td>${fmtDate(r.date)}</td><td>${r.voucherType}</td><td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td><td class="num">${fmtMoney(r.runningBalance)}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty-state">No transactions posted yet.</div></td></tr>'}
          </tbody>
          <tfoot><tr style="font-weight:700"><td colspan="4">Closing Balance</td><td class="num">${fmtMoney(gl.closingBalance)}</td></tr></tfoot>
        </table>
      </div>`;
    bindDeepLinks(container);
  }

  container.querySelector('#gl-picker').addEventListener('change', (e) => loadLedger(e.target.value));
  if (preselectLedgerId) loadLedger(preselectLedgerId);
}

async function renderSalesRegister(container, filters = {}) {
  const [allInvoices, costCentres, salesmen] = await Promise.all([
    localDB.getAll('invoices'), localDB.getAll('costCentres'), localDB.getAll('salesmen')
  ]);
  let invoices = allInvoices.filter((i) => i.status !== 'Draft');
  invoices = applyFilters(invoices, filters);
  invoices.sort((a, b) => b.date.localeCompare(a.date));

  const totalSales = invoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalTax = invoices.reduce((s, i) => s + i.taxTotal, 0);
  const totalReceived = invoices.reduce((s, i) => s + i.amountReceived, 0);
  const totalOutstanding = totalSales - totalReceived;

  container.innerHTML = `
    ${await reportHeader('Sales Register', `${invoices.length} invoices`, '📋')}
    <div class="no-print" style="margin-bottom:12px"><button class="btn btn-teal" id="csv-download">⬇ Download CSV</button></div>
    ${reportKpis([
      { label: 'Total Sales', value: totalSales, color: 'teal', icon: '💰' },
      { label: 'Total Tax', value: totalTax, color: 'blue', icon: '🧾' },
      { label: 'Received', value: totalReceived, color: 'purple', icon: '✅' },
      { label: 'Outstanding', value: totalOutstanding, color: totalOutstanding > 0 ? 'amber' : 'teal', icon: '⏳' }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Invoice #</th><th>Date</th><th>Customer</th><th class="num">Taxable Value</th><th class="num">Tax</th><th class="num">Grand Total</th><th class="num">Received</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${invoices.map((i) => `<tr class="clickable-row" data-route-link="sales-invoice/${i.id}">
            <td>${i.invoiceNo}</td><td>${fmtDate(i.date)}</td><td>${i.customerName}</td>
            <td class="num">${fmtMoney(i.subtotal)}</td><td class="num">${fmtMoney(i.taxTotal)}</td>
            <td class="num">${fmtMoney(i.grandTotal)}</td><td class="num">${fmtMoney(i.amountReceived)}</td>
            <td class="num">${fmtMoney(i.grandTotal - i.amountReceived)}</td></tr>`).join('') || '<tr><td colspan="8"><div class="empty-state">No invoices match these filters.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="5">Total</td><td class="num">${fmtMoney(totalSales)}</td><td colspan="2"></td></tr></tfoot>
      </table>
    </div>`;

  container.querySelector('#csv-download').addEventListener('click', () => {
    downloadCsv('sales-register', ['Invoice #', 'Date', 'Customer', 'Taxable Value', 'Tax', 'Grand Total', 'Received', 'Balance'],
      invoices.map((i) => [i.invoiceNo, i.date, i.customerName, i.subtotal, i.taxTotal, i.grandTotal, i.amountReceived, i.grandTotal - i.amountReceived]));
  });
  renderFilterBar(container, { ...filters, costCentres, salesmen }, (f) => renderSalesRegister(container, f));
  bindDeepLinks(container);
}

async function renderReceivables(container) {
  const [invoices, customers] = await Promise.all([localDB.getAll('invoices'), localDB.getAll('customers')]);
  const custMap = new Map(customers.map((c) => [c.id, c.name]));
  const today = new Date(todayISO());
  const rows = invoices
    .filter((i) => i.status !== 'Draft' && (i.grandTotal - i.amountReceived) > 0.005)
    .map((i) => {
      const balance = i.grandTotal - i.amountReceived;
      const days = Math.floor((today - new Date(i.date)) / 86400000);
      const bucket = days <= 30 ? '0–30 days' : days <= 60 ? '31–60 days' : days <= 90 ? '61–90 days' : 'Above 90 days';
      const bucketClass = days <= 30 ? 'badge-green' : days <= 60 ? 'badge-amber' : 'badge-red';
      return { ...i, balance, days, bucket, bucketClass };
    })
    .sort((a, b) => b.days - a.days);
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const b0_30 = rows.filter((r) => r.days <= 30).reduce((s, r) => s + r.balance, 0);
  const b31_90 = rows.filter((r) => r.days > 30 && r.days <= 90).reduce((s, r) => s + r.balance, 0);
  const b90plus = rows.filter((r) => r.days > 90).reduce((s, r) => s + r.balance, 0);

  container.innerHTML = `
    ${await reportHeader('Receivables Ageing', `${rows.length} open invoice${rows.length === 1 ? '' : 's'} · ${fmtMoney(total)} outstanding`, '⏳')}
    <div class="no-print" style="margin-bottom:12px"><button class="btn btn-teal" id="csv-download">⬇ Download CSV</button></div>
    ${reportKpis([
      { label: 'Total Outstanding', value: total, color: 'amber', icon: '💰' },
      { label: '0–30 days', value: b0_30, color: 'teal', icon: '🟢' },
      { label: '31–90 days', value: b31_90, color: 'amber', icon: '🟡' },
      { label: 'Above 90 days', value: b90plus, color: 'red', icon: '🔴' }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Invoice #</th><th>Date</th><th>Customer</th><th>Days Outstanding</th><th>Bucket</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr class="clickable-row" data-route-link="sales-invoice/${r.id}">
            <td>${r.invoiceNo}</td><td>${fmtDate(r.date)}</td><td><a class="link-deep" data-route-link="customer/${r.customerId}">${custMap.get(r.customerId) || r.customerName}</a></td>
            <td>${r.days} days</td><td><span class="badge ${r.bucketClass}">${r.bucket}</span></td>
            <td class="num">${fmtMoney(r.balance)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty-state"><div class="icon">✅</div>Nothing outstanding — all invoices are settled.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="5">Total Outstanding</td><td class="num">${fmtMoney(total)}</td></tr></tfoot>
      </table>
    </div>`;
  container.querySelector('#csv-download').addEventListener('click', () => {
    downloadCsv('receivables-ageing', ['Invoice #', 'Date', 'Customer', 'Days Outstanding', 'Bucket', 'Balance'],
      rows.map((r) => [r.invoiceNo, r.date, custMap.get(r.customerId) || r.customerName, r.days, r.bucket, r.balance]));
  });
  bindDeepLinks(container);
}

async function renderPurchaseRegister(container, filters = {}) {
  const [allPurchases, costCentres] = await Promise.all([localDB.getAll('purchases'), localDB.getAll('costCentres')]);
  let purchases = allPurchases.filter((p) => p.status !== 'Draft');
  purchases = applyFilters(purchases, filters);
  purchases.sort((a, b) => b.date.localeCompare(a.date));

  const total = purchases.reduce((s, p) => s + p.grandTotal, 0);
  const totalTax = purchases.reduce((s, p) => s + p.taxTotal, 0);
  const totalPaid = purchases.reduce((s, p) => s + p.amountPaid, 0);
  const returnsCount = purchases.filter((p) => p.isReturn).length;

  container.innerHTML = `
    ${await reportHeader('Purchase Register', `${purchases.length} bills`, '📥')}
    <div class="no-print" style="margin-bottom:12px"><button class="btn btn-teal" id="csv-download">⬇ Download CSV</button></div>
    ${reportKpis([
      { label: 'Total Purchases', value: total, color: 'blue', icon: '📦' },
      { label: 'Total Tax', value: totalTax, color: 'purple', icon: '🧾' },
      { label: 'Paid', value: totalPaid, color: 'teal', icon: '✅' },
      { label: 'Purchase Returns', value: returnsCount, color: 'red', icon: '↩️', isCount: true }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Bill #</th><th>Date</th><th>Supplier</th><th>Type</th><th class="num">Taxable Value</th><th class="num">Tax</th><th class="num">Grand Total</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${purchases.map((p) => `<tr class="clickable-row" data-route-link="purchase/${p.id}">
            <td>${p.billNo}</td><td>${fmtDate(p.date)}</td><td>${p.supplierName}</td>
            <td>${p.isReturn ? '<span class="badge badge-red">↩️ Return</span>' : '📄 Bill'}</td>
            <td class="num">${fmtMoney(p.subtotal)}</td><td class="num">${fmtMoney(p.taxTotal)}</td>
            <td class="num">${fmtMoney(p.grandTotal)}</td><td class="num">${fmtMoney(p.amountPaid)}</td>
            <td class="num">${fmtMoney(p.grandTotal - p.amountPaid)}</td></tr>`).join('') || '<tr><td colspan="9"><div class="empty-state">No bills match these filters.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="6">Total</td><td class="num">${fmtMoney(total)}</td><td colspan="2"></td></tr></tfoot>
      </table>
    </div>`;
  container.querySelector('#csv-download').addEventListener('click', () => {
    downloadCsv('purchase-register', ['Bill #', 'Date', 'Supplier', 'Type', 'Taxable Value', 'Tax', 'Grand Total', 'Paid', 'Balance'],
      purchases.map((p) => [p.billNo, p.date, p.supplierName, p.isReturn ? 'Return' : 'Bill', p.subtotal, p.taxTotal, p.grandTotal, p.amountPaid, p.grandTotal - p.amountPaid]));
  });

  renderFilterBar(container, { ...filters, costCentres, showSalesman: false }, (f) => renderPurchaseRegister(container, f));
  bindDeepLinks(container);
}

async function renderReceiptRegister(container, filters = {}) {
  let receipts = await localDB.getAll('receipts');
  receipts = applyFilters(receipts, filters);
  receipts.sort((a, b) => b.date.localeCompare(a.date));

  const total = receipts.reduce((s, r) => s + r.amount, 0);
  const totalAdvance = receipts.reduce((s, r) => s + r.advanceAmount, 0);
  const byMode = receipts.reduce((acc, r) => { acc[r.paymentMode] = (acc[r.paymentMode] || 0) + r.amount; return acc; }, {});
  const topMode = Object.entries(byMode).sort((a, b) => b[1] - a[1])[0];

  container.innerHTML = `
    ${await reportHeader('Receipt Register', `${receipts.length} receipts`, '💰')}
    ${reportKpis([
      { label: 'Total Collected', value: total, color: 'teal', icon: '💵' },
      { label: 'Advance (Unapplied)', value: totalAdvance, color: 'purple', icon: '🎁' },
      { label: 'Top Mode', value: topMode ? `${topMode[0]}` : '—', color: 'blue', icon: '💳', isCount: true },
      { label: 'Receipts Count', value: receipts.length, color: 'slate', icon: '#️⃣', isCount: true }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Receipt #</th><th>Date</th><th>Customer</th><th>Mode</th><th class="num">Amount</th><th class="num">Advance</th><th>Narration</th></tr></thead>
        <tbody>
          ${receipts.map((r) => `<tr><td>${r.receiptNo}</td><td>${fmtDate(r.date)}</td><td>${r.customerName}</td><td>${r.paymentMode}</td><td class="num">${fmtMoney(r.amount)}</td><td class="num">${fmtMoney(r.advanceAmount)}</td><td>${r.narration || ''}</td></tr>`).join('') || '<tr><td colspan="7"><div class="empty-state">No receipts match these filters.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="4">Total</td><td class="num">${fmtMoney(total)}</td><td colspan="2"></td></tr></tfoot>
      </table>
    </div>`;

  renderFilterBar(container, { ...filters, showCostCentre: false, showSalesman: false }, (f) => renderReceiptRegister(container, f));
}

async function renderPaymentRegister(container, filters = {}) {
  let payments = await localDB.getAll('payments');
  payments = applyFilters(payments, filters);
  payments.sort((a, b) => b.date.localeCompare(a.date));

  const total = payments.reduce((s, p) => s + p.amount, 0);
  const totalAdvance = payments.reduce((s, p) => s + p.advanceAmount, 0);

  container.innerHTML = `
    ${await reportHeader('Payment Register', `${payments.length} payments`, '💳')}
    ${reportKpis([
      { label: 'Total Paid', value: total, color: 'blue', icon: '💵' },
      { label: 'Advance (Unapplied)', value: totalAdvance, color: 'purple', icon: '🎁' },
      { label: 'Payments Count', value: payments.length, color: 'slate', icon: '#️⃣', isCount: true },
      { label: 'Avg Payment', value: payments.length ? total / payments.length : 0, color: 'teal', icon: '📊' }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Payment #</th><th>Date</th><th>Supplier</th><th>Mode</th><th class="num">Amount</th><th class="num">Advance</th><th>Narration</th></tr></thead>
        <tbody>
          ${payments.map((p) => `<tr><td>${p.paymentNo}</td><td>${fmtDate(p.date)}</td><td>${p.supplierName}</td><td>${p.paymentMode}</td><td class="num">${fmtMoney(p.amount)}</td><td class="num">${fmtMoney(p.advanceAmount)}</td><td>${p.narration || ''}</td></tr>`).join('') || '<tr><td colspan="7"><div class="empty-state">No payments match these filters.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="4">Total</td><td class="num">${fmtMoney(total)}</td><td colspan="2"></td></tr></tfoot>
      </table>
    </div>`;

  renderFilterBar(container, { ...filters, showCostCentre: false, showSalesman: false }, (f) => renderPaymentRegister(container, f));
}

async function renderJournalRegister(container) {
  const journals = (await localDB.getAll('journals')).filter((j) => j.voucherType === 'Journal').sort((a, b) => b.date.localeCompare(a.date));
  const allLines = await localDB.getAll('journalLines');
  const ledgers = await localDB.getAll('ledgers');
  const ledgerName = (id) => ledgers.find((l) => l.id === id)?.name || '—';
  container.innerHTML = `
    ${await reportHeader('Journal Register', `${journals.length} manual journal entries`, '📔')}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Date</th><th>Debit Ledger(s)</th><th>Credit Ledger(s)</th><th class="num">Amount</th><th>Narration</th></tr></thead>
        <tbody>
          ${journals.map((j) => {
            const lines = allLines.filter((l) => l.journalId === j.id);
            const debits = lines.filter((l) => l.debit > 0).map((l) => ledgerName(l.ledgerId)).join(', ');
            const credits = lines.filter((l) => l.credit > 0).map((l) => ledgerName(l.ledgerId)).join(', ');
            return `<tr><td>${fmtDate(j.date)}</td><td>${debits}</td><td>${credits}</td><td class="num">${fmtMoney(j.totalDebit)}</td><td>${j.narration}</td></tr>`;
          }).join('') || '<tr><td colspan="5"><div class="empty-state">No manual journal entries yet.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;
}

async function renderExpenseIncomeRegister(container, type, filters = {}) {
  const store = type === 'expense' ? 'expenses' : 'incomes';
  const [allRows, costCentres, salesmen] = await Promise.all([localDB.getAll(store), localDB.getAll('costCentres'), localDB.getAll('salesmen')]);
  let rows = applyLineFilters(allRows, filters);
  rows.sort((a, b) => b.date.localeCompare(a.date));

  const total = rows.reduce((s, r) => s + r.total, 0);
  const avg = rows.length ? total / rows.length : 0;
  const icon = type === 'expense' ? '💸' : '💹';

  container.innerHTML = `
    ${await reportHeader(type === 'expense' ? 'Expense Register' : 'Income Register', `${rows.length} entries`, icon)}
    ${reportKpis([
      { label: 'Total ' + (type === 'expense' ? 'Expenses' : 'Income'), value: total, color: type === 'expense' ? 'amber' : 'teal', icon },
      { label: 'Entries', value: rows.length, color: 'slate', icon: '#️⃣', isCount: true },
      { label: 'Average Voucher', value: avg, color: 'blue', icon: '📊' }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Voucher #</th><th>Date</th><th>Ledger(s)</th><th>Mode</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td>${r.voucherNo}</td><td>${fmtDate(r.date)}</td><td>${r.lines.map((l) => l.ledgerName).join(', ')}</td><td>${r.paymentMode}</td><td class="num">${fmtMoney(r.total)}</td></tr>`).join('') || `<tr><td colspan="5"><div class="empty-state">No entries match these filters.</div></td></tr>`}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="4">Total</td><td class="num">${fmtMoney(total)}</td></tr></tfoot>
      </table>
    </div>`;

  renderFilterBar(container, { ...filters, costCentres, salesmen }, (f) => renderExpenseIncomeRegister(container, type, f));
}

async function renderCashBankBook(container, which) {
  const ledger = await systemLedger(which === 'cash' ? 'cash' : 'bank');
  if (!ledger) { container.innerHTML = `${await reportHeader(which === 'cash' ? 'Cash Book' : 'Bank Book', '')}<div class="card"><div class="empty-state">No ${which} ledger configured. Set one in Settings → Accounting Defaults.</div></div>`; return; }
  const gl = await generalLedger(ledger.id);
  const receipts = gl.rows.filter((r) => r.debit > 0).reduce((s, r) => s + r.debit, 0);
  const payments = gl.rows.filter((r) => r.credit > 0).reduce((s, r) => s + r.credit, 0);
  container.innerHTML = `
    ${await reportHeader(which === 'cash' ? 'Cash Book' : 'Bank Book', ledger.name, which === 'cash' ? '💵' : '🏦')}
    <div class="grid grid-4" style="margin-bottom:16px">
      <div class="card"><div class="kpi-label">Opening Balance</div><div class="kpi-value">${fmtMoney(0)}</div></div>
      <div class="card"><div class="kpi-label">Total Receipts</div><div class="kpi-value">${fmtMoney(receipts)}</div></div>
      <div class="card"><div class="kpi-label">Total Payments</div><div class="kpi-value">${fmtMoney(payments)}</div></div>
      <div class="card"><div class="kpi-label">Closing Balance</div><div class="kpi-value">${fmtMoney(gl.closingBalance)}</div></div>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Date</th><th>Voucher</th><th class="num">Receipt (Dr)</th><th class="num">Payment (Cr)</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${gl.rows.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${r.voucherType}</td><td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td><td class="num">${fmtMoney(r.runningBalance)}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty-state">No transactions yet.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;
}

async function renderDayBook(container) {
  const date = todayISO();
  const [journals, allLines, ledgers] = await Promise.all([localDB.getAll('journals'), localDB.getAll('journalLines'), localDB.getAll('ledgers')]);
  const ledgerName = (id) => ledgers.find((l) => l.id === id)?.name || '—';
  const todays = journals.filter((j) => j.date === date).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  container.innerHTML = `
    ${await reportHeader('Day Book', `Vouchers entered on ${fmtDate(date)}`, '📅')}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Voucher Type</th><th>Debit Ledger(s)</th><th>Credit Ledger(s)</th><th class="num">Amount</th><th>Narration</th></tr></thead>
        <tbody>
          ${todays.map((j) => {
            const lines = allLines.filter((l) => l.journalId === j.id);
            const debits = lines.filter((l) => l.debit > 0).map((l) => ledgerName(l.ledgerId)).join(', ');
            const credits = lines.filter((l) => l.credit > 0).map((l) => ledgerName(l.ledgerId)).join(', ');
            return `<tr><td><span class="badge badge-slate">${j.voucherType}</span></td><td>${debits}</td><td>${credits}</td><td class="num">${fmtMoney(j.totalDebit)}</td><td>${j.narration}</td></tr>`;
          }).join('') || '<tr><td colspan="5"><div class="empty-state">No vouchers posted today yet.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;
}

async function renderVoucherRegister(container) {
  const journals = (await localDB.getAll('journals')).sort((a, b) => b.date.localeCompare(a.date));
  const byType = journals.reduce((acc, j) => { acc[j.voucherType] = (acc[j.voucherType] || 0) + 1; return acc; }, {});
  container.innerHTML = `
    ${await reportHeader('Voucher Register', `${journals.length} vouchers across all types`, '🗂️')}
    <div class="grid grid-4" style="margin-bottom:16px">
      ${Object.entries(byType).map(([type, count]) => `<div class="card"><div class="kpi-label">${type}</div><div class="kpi-value">${count}</div></div>`).join('')}
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Date</th><th>Voucher Type</th><th class="num">Amount</th><th>Narration</th></tr></thead>
        <tbody>
          ${journals.map((j) => `<tr><td>${fmtDate(j.date)}</td><td><span class="badge badge-slate">${j.voucherType}</span></td><td class="num">${fmtMoney(j.totalDebit)}</td><td>${j.narration}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty-state">No vouchers posted yet.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;
}

async function renderRatioAnalysis(container) {
  const tb = await trialBalance({});
  const ledgers = await localDB.getAll('ledgers');
  const byId = new Map(ledgers.map((l) => [l.id, l]));
  const pl = await profitAndLoss({});
  const bs = await balanceSheet(todayISO());

  const sumWhere = (pred) => tb.rows.filter((r) => { const l = byId.get(r.ledgerId); return l && pred(l); }).reduce((s, r) => s + (r.debit - r.credit), 0);
  const currentAssetHints = ['cash', 'bank', 'pettyCash', 'debtorsControl', 'inventory', 'inputTax'];
  const currentLiabilityHints = ['creditorsControl', 'outputTax', 'tdsPayable', 'salaryPayable'];

  const currentAssets = tb.rows.filter((r) => { const l = byId.get(r.ledgerId); return l?.group === 'Asset' && currentAssetHints.includes(l.system); }).reduce((s, r) => s + r.debit, 0);
  const quickAssets = tb.rows.filter((r) => { const l = byId.get(r.ledgerId); return l?.group === 'Asset' && currentAssetHints.includes(l.system) && l.system !== 'inventory'; }).reduce((s, r) => s + r.debit, 0);
  const cashOnly = tb.rows.filter((r) => { const l = byId.get(r.ledgerId); return ['cash', 'bank', 'pettyCash'].includes(l?.system); }).reduce((s, r) => s + r.debit, 0);
  const currentLiabilities = tb.rows.filter((r) => { const l = byId.get(r.ledgerId); return l?.group === 'Liability' && currentLiabilityHints.includes(l.system); }).reduce((s, r) => s + r.credit, 0);

  const currentRatio = currentLiabilities ? currentAssets / currentLiabilities : null;
  const quickRatio = currentLiabilities ? quickAssets / currentLiabilities : null;
  const cashRatio = currentLiabilities ? cashOnly / currentLiabilities : null;

  const grossProfitPct = pl.totalIncome ? (pl.netProfit / pl.totalIncome) * 100 : null;
  const netProfitPct = pl.totalIncome ? (pl.netProfit / pl.totalIncome) * 100 : null;
  const roa = bs.totalAssets ? (pl.netProfit / bs.totalAssets) * 100 : null;
  const roe = bs.totalEquity ? (pl.netProfit / bs.totalEquity) * 100 : null;

  const debtorsBal = tb.rows.find((r) => byId.get(r.ledgerId)?.system === 'debtorsControl');
  const creditorsBal = tb.rows.find((r) => byId.get(r.ledgerId)?.system === 'creditorsControl');
  const receivableTurnover = debtorsBal?.debit ? pl.totalIncome / debtorsBal.debit : null;
  const payableTurnover = creditorsBal?.credit ? pl.totalExpense / creditorsBal.credit : null;
  const assetTurnover = bs.totalAssets ? pl.totalIncome / bs.totalAssets : null;

  const debtToEquity = bs.totalEquity ? bs.totalLiabilities / bs.totalEquity : null;
  const debtRatio = bs.totalAssets ? bs.totalLiabilities / bs.totalAssets : null;

  const ratioRow = (label, value, suffix) => `<tr><td>${label}</td><td class="num">${value === null ? '—' : (Math.round(value * 100) / 100) + (suffix || '')}</td></tr>`;

  container.innerHTML = `
    ${await reportHeader('Ratio Analysis', 'Computed live from the current Trial Balance and P&L', '📐')}
    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">Liquidity Ratios</div>
        <table class="data-table"><tbody>
          ${ratioRow('Current Ratio', currentRatio)}
          ${ratioRow('Quick Ratio', quickRatio)}
          ${ratioRow('Cash Ratio', cashRatio)}
        </tbody></table>
      </div>
      <div class="card">
        <div class="section-title">Profitability Ratios</div>
        <table class="data-table"><tbody>
          ${ratioRow('Gross Profit Ratio', grossProfitPct, '%')}
          ${ratioRow('Net Profit Ratio', netProfitPct, '%')}
          ${ratioRow('Return on Assets (ROA)', roa, '%')}
          ${ratioRow('Return on Equity (ROE)', roe, '%')}
        </tbody></table>
      </div>
      <div class="card">
        <div class="section-title">Efficiency Ratios</div>
        <table class="data-table"><tbody>
          ${ratioRow('Receivable Turnover', receivableTurnover)}
          ${ratioRow('Payable Turnover', payableTurnover)}
          ${ratioRow('Asset Turnover', assetTurnover)}
        </tbody></table>
      </div>
      <div class="card">
        <div class="section-title">Solvency Ratios</div>
        <table class="data-table"><tbody>
          ${ratioRow('Debt to Equity Ratio', debtToEquity)}
          ${ratioRow('Debt Ratio', debtRatio)}
        </tbody></table>
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="page-subtitle">Ratios show "—" when the underlying ledger has a zero balance (e.g. no liabilities posted yet) — that's a divide-by-zero guard, not a bug.</div>
    </div>`;
}

/** Filters records that carry top-level date/costCentreId/salesmanId fields (invoices, purchases). */
function applyFilters(records, filters) {
  return records.filter((r) => {
    if (filters.from && r.date < filters.from) return false;
    if (filters.to && r.date > filters.to) return false;
    if (filters.costCentreId && r.costCentreId !== filters.costCentreId) return false;
    if (filters.salesmanId && r.salesmanId !== filters.salesmanId) return false;
    return true;
  });
}

/** Filters records whose cost centre/salesman live on per-line items (expense/income/journal). */
function applyLineFilters(records, filters) {
  return records.filter((r) => {
    if (filters.from && r.date < filters.from) return false;
    if (filters.to && r.date > filters.to) return false;
    if (filters.costCentreId && !r.lines?.some((l) => l.costCentreId === filters.costCentreId)) return false;
    if (filters.salesmanId && !r.lines?.some((l) => l.salesmanId === filters.salesmanId)) return false;
    return true;
  });
}

async function renderAdvances(container) {
  const receipts = (await localDB.getAll('receipts')).filter((r) => (r.advanceAmount || 0) > 0.005).sort((a, b) => b.date.localeCompare(a.date));
  const total = receipts.reduce((s, r) => s + r.advanceAmount, 0);
  const byCustomer = new Map();
  receipts.forEach((r) => {
    const cur = byCustomer.get(r.customerId) || { name: r.customerName, total: 0, count: 0 };
    cur.total += r.advanceAmount; cur.count += 1;
    byCustomer.set(r.customerId, cur);
  });

  container.innerHTML = `
    ${await reportHeader('Customer Advances Not Invoiced', `${receipts.length} receipt${receipts.length === 1 ? '' : 's'} with an unapplied balance`, '🎁')}
    ${reportKpis([
      { label: 'Total Advance Held', value: total, color: 'purple', icon: '🎁' },
      { label: 'Customers with Advance', value: byCustomer.size, color: 'blue', icon: '👥', isCount: true },
      { label: 'Receipts Involved', value: receipts.length, color: 'slate', icon: '#️⃣', isCount: true }
    ])}
    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">By Customer</div>
        <table class="data-table">
          <thead><tr><th>Customer</th><th class="num">Advance Held</th></tr></thead>
          <tbody>
            ${[...byCustomer.entries()].sort((a, b) => b[1].total - a[1].total).map(([id, v]) => `<tr class="clickable-row" data-route-link="customer/${id}"><td>${v.name}</td><td class="num">${fmtMoney(v.total)}</td></tr>`).join('') || '<tr><td colspan="2"><div class="empty-state">No unapplied advances right now.</div></td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="card">
        <div class="section-title">Receipts With Advance</div>
        <table class="data-table">
          <thead><tr><th>Receipt #</th><th>Date</th><th>Customer</th><th class="num">Advance</th></tr></thead>
          <tbody>
            ${receipts.map((r) => `<tr><td>${r.receiptNo}</td><td>${fmtDate(r.date)}</td><td>${r.customerName}</td><td class="num">${fmtMoney(r.advanceAmount)}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty-state">None yet.</div></td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  bindDeepLinks(container);
}

async function renderPayables(container) {
  const [purchases, suppliers] = await Promise.all([localDB.getAll('purchases'), localDB.getAll('suppliers')]);
  const custMap = new Map(suppliers.map((s) => [s.id, s.name]));
  const today = new Date(todayISO());
  const rows = purchases
    .filter((p) => p.status !== 'Draft' && !p.isReturn && (p.grandTotal - p.amountPaid) > 0.005)
    .map((p) => {
      const balance = p.grandTotal - p.amountPaid;
      const days = Math.floor((today - new Date(p.date)) / 86400000);
      const bucket = days <= 30 ? '0–30 days' : days <= 60 ? '31–60 days' : days <= 90 ? '61–90 days' : 'Above 90 days';
      const bucketClass = days <= 30 ? 'badge-green' : days <= 60 ? 'badge-amber' : 'badge-red';
      return { ...p, balance, days, bucket, bucketClass };
    })
    .sort((a, b) => b.days - a.days);
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const b0_30 = rows.filter((r) => r.days <= 30).reduce((s, r) => s + r.balance, 0);
  const b31_90 = rows.filter((r) => r.days > 30 && r.days <= 90).reduce((s, r) => s + r.balance, 0);
  const b90plus = rows.filter((r) => r.days > 90).reduce((s, r) => s + r.balance, 0);

  container.innerHTML = `
    ${await reportHeader('Payables Ageing', `${rows.length} open bill${rows.length === 1 ? '' : 's'} · ${fmtMoney(total)} outstanding`, '📤')}
    <div class="no-print" style="margin-bottom:12px"><button class="btn btn-teal" id="csv-download">⬇ Download CSV</button></div>
    ${reportKpis([
      { label: 'Total Payable', value: total, color: 'amber', icon: '💰' },
      { label: '0–30 days', value: b0_30, color: 'teal', icon: '🟢' },
      { label: '31–90 days', value: b31_90, color: 'amber', icon: '🟡' },
      { label: 'Above 90 days', value: b90plus, color: 'red', icon: '🔴' }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Bill #</th><th>Date</th><th>Supplier</th><th>Days Outstanding</th><th>Bucket</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr class="clickable-row" data-route-link="purchase/${r.id}">
            <td>${r.billNo}</td><td>${fmtDate(r.date)}</td><td><a class="link-deep" data-route-link="supplier/${r.supplierId}">${custMap.get(r.supplierId) || r.supplierName}</a></td>
            <td>${r.days} days</td><td><span class="badge ${r.bucketClass}">${r.bucket}</span></td>
            <td class="num">${fmtMoney(r.balance)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty-state"><div class="icon">✅</div>Nothing owed — all bills are settled.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="5">Total Outstanding</td><td class="num">${fmtMoney(total)}</td></tr></tfoot>
      </table>
    </div>`;
  container.querySelector('#csv-download').addEventListener('click', () => {
    downloadCsv('payables-ageing', ['Bill #', 'Date', 'Supplier', 'Days Outstanding', 'Bucket', 'Balance'],
      rows.map((r) => [r.billNo, r.date, custMap.get(r.supplierId) || r.supplierName, r.days, r.bucket, r.balance]));
  });
  bindDeepLinks(container);
}

async function renderPayrollRegister(container) {
  const payslips = (await localDB.getAll('payslips')).sort((a, b) => b.period.localeCompare(a.period));
  const totalGross = payslips.reduce((s, p) => s + p.gross, 0);
  const totalNet = payslips.reduce((s, p) => s + p.net, 0);
  const totalDeductions = payslips.reduce((s, p) => s + p.deductions, 0);
  const pendingCount = payslips.filter((p) => p.status !== 'Paid').length;

  container.innerHTML = `
    ${await reportHeader('Payroll Register', `${payslips.length} payslip${payslips.length === 1 ? '' : 's'} across all periods`, '💼')}
    ${reportKpis([
      { label: 'Gross Pay (All Time)', value: totalGross, color: 'blue', icon: '💰' },
      { label: 'Deductions', value: totalDeductions, color: 'amber', icon: '➖' },
      { label: 'Net Pay', value: totalNet, color: 'teal', icon: '✅' },
      { label: 'Pending Payment', value: pendingCount, color: pendingCount > 0 ? 'red' : 'teal', icon: '⏳', isCount: true }
    ])}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Period</th><th>Employee</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net Pay</th><th>Status</th></tr></thead>
        <tbody>
          ${payslips.map((p) => `<tr><td>${p.period}</td><td>${p.employeeName}</td><td class="num">${fmtMoney(p.gross)}</td><td class="num">${fmtMoney(p.deductions)}</td><td class="num">${fmtMoney(p.net)}</td><td><span class="badge ${p.status === 'Paid' ? 'badge-green' : 'badge-amber'}">${p.status}</span></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty-state"><div class="icon">💼</div>No payroll runs yet.</div></td></tr>'}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="2">Total</td><td class="num">${fmtMoney(totalGross)}</td><td class="num">${fmtMoney(totalDeductions)}</td><td class="num">${fmtMoney(totalNet)}</td><td></td></tr></tfoot>
      </table>
    </div>`;
}

async function renderStatementSelector(container) {
  const [customers, suppliers] = await Promise.all([localDB.getAll('customers'), localDB.getAll('suppliers')]);
  container.innerHTML = `
    ${await reportHeader('Statement of Accounts', 'Pick a party to view their full ledger-style statement with running balance', '📜')}
    <div class="card" style="max-width:520px">
      <div class="form-row cols-2">
        <div class="field"><label>Party Type</label>
          <select id="f-party-type">
            <option value="customer">👤 Customer</option>
            <option value="supplier">🏭 Supplier</option>
          </select>
        </div>
        <div class="field"><label>Party</label><select id="f-party"></select></div>
      </div>
      <button class="btn btn-primary" id="view-statement">📜 View Statement of Account</button>
    </div>`;

  function populateParties() {
    const type = container.querySelector('#f-party-type').value;
    const list = type === 'customer' ? customers : suppliers;
    container.querySelector('#f-party').innerHTML = list.length
      ? list.sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${p.id}">${p.name}</option>`).join('')
      : `<option value="">No ${type}s yet</option>`;
  }
  populateParties();
  container.querySelector('#f-party-type').addEventListener('change', populateParties);
  container.querySelector('#view-statement').addEventListener('click', () => {
    const type = container.querySelector('#f-party-type').value;
    const partyId = container.querySelector('#f-party').value;
    if (!partyId) { return; }
    location.hash = `${type}/${partyId}`;
  });
}

async function renderUserLog(container, filterUser = '') {
  const [journals, users] = await Promise.all([localDB.getAll('journals'), localDB.getAll('employees')]);
  let rows = journals.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  if (filterUser) rows = rows.filter((j) => j.createdBy === filterUser);

  const byUser = new Map();
  journals.forEach((j) => {
    const u = j.createdBy || 'Unknown';
    byUser.set(u, (byUser.get(u) || 0) + 1);
  });

  container.innerHTML = `
    ${await reportHeader('User Activity Log', `${rows.length} voucher${rows.length === 1 ? '' : 's'} tracked`, '🕵️')}
    <div class="card no-print" style="margin-bottom:14px">
      <div class="form-row cols-2">
        <div class="field"><label>Filter by User</label>
          <select id="f-user-filter">
            <option value="">All Users</option>
            ${[...byUser.keys()].sort().map((u) => `<option value="${u}" ${filterUser === u ? 'selected' : ''}>${u} (${byUser.get(u)})</option>`).join('')}
          </select>
        </div>
      </div>
    </div>
    ${reportKpis(
      [...byUser.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([u, count], i) => ({
        label: u, value: count, isCount: true,
        color: ['blue', 'teal', 'purple', 'amber'][i] || 'slate', icon: '👤'
      }))
    )}
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Date Posted</th><th>Voucher Type</th><th>Narration</th><th class="num">Amount</th><th>Created By</th><th>Last Updated By</th></tr></thead>
        <tbody>
          ${rows.map((j) => `<tr>
            <td>${j.createdAt ? new Date(j.createdAt).toLocaleString() : fmtDate(j.date)}</td>
            <td><span class="badge badge-slate">${j.voucherType}</span></td>
            <td>${j.narration}</td><td class="num">${fmtMoney(j.totalDebit)}</td>
            <td>${j.createdBy || '—'}</td><td>${j.updatedBy || '—'}</td>
          </tr>`).join('') || '<tr><td colspan="6"><div class="empty-state">No activity recorded yet.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;

  container.querySelector('#f-user-filter').addEventListener('change', (e) => renderUserLog(container, e.target.value));
}

async function computeFYStart() {
  const company = await localDB.get('companies', 'default-company');
  const startMonth = (company?.financialYearStartMonth || 4) - 1; // 0-indexed
  const now = new Date();
  const fyYear = now.getMonth() >= startMonth ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(fyYear, startMonth, 1).toISOString().slice(0, 10);
}

/** Nature-aware net balance for a single system-tagged ledger as of a date (positive = normal-side balance). */
async function sysLedgerBalanceAsOf(systemKey, asOfDate) {
  const l = await systemLedger(systemKey);
  if (!l) return 0;
  const bal = await ledgerBalance(l.id, { to: asOfDate });
  const nature = GROUP_NATURE[l.group] || 'debit';
  return round2(nature === 'debit' ? bal.net : -bal.net);
}

/** Nature-aware net balance summed across every ledger under given Tally group names, as of a date. */
async function tallyGroupBalanceAsOf(ledgers, tallyGroupNames, asOfDate) {
  const matching = ledgers.filter((l) => tallyGroupNames.includes(l.tallyGroup));
  let total = 0;
  for (const l of matching) {
    const bal = await ledgerBalance(l.id, { to: asOfDate });
    const nature = GROUP_NATURE[l.group] || 'debit';
    total += nature === 'debit' ? bal.net : -bal.net;
  }
  return round2(total);
}

async function renderCashFlowStatement(container, filters = {}) {
  const fyStart = await computeFYStart();
  const from = filters.from || fyStart;
  const to = filters.to || todayISO();
  const openDate = new Date(from);
  openDate.setDate(openDate.getDate() - 1);
  const openDateStr = openDate.toISOString().slice(0, 10);

  const [ledgers, cashL, bankL] = await Promise.all([localDB.getAll('ledgers'), systemLedger('cash'), systemLedger('bank')]);
  const pl = await profitAndLoss({ from, to });
  const netProfit = pl.netProfit;

  const debtorsOpen = await sysLedgerBalanceAsOf('debtorsControl', openDateStr);
  const debtorsClose = await sysLedgerBalanceAsOf('debtorsControl', to);
  const creditorsOpen = await sysLedgerBalanceAsOf('creditorsControl', openDateStr);
  const creditorsClose = await sysLedgerBalanceAsOf('creditorsControl', to);
  const inventoryOpen = await sysLedgerBalanceAsOf('inventory', openDateStr);
  const inventoryClose = await sysLedgerBalanceAsOf('inventory', to);

  const fixedAssetsOpen = await tallyGroupBalanceAsOf(ledgers, ['Fixed Assets'], openDateStr);
  const fixedAssetsClose = await tallyGroupBalanceAsOf(ledgers, ['Fixed Assets'], to);
  const capitalOpen = await tallyGroupBalanceAsOf(ledgers, ['Capital Account', 'Reserves & Surplus'], openDateStr);
  const capitalClose = await tallyGroupBalanceAsOf(ledgers, ['Capital Account', 'Reserves & Surplus'], to);
  const loansOpen = await tallyGroupBalanceAsOf(ledgers, ['Secured Loans', 'Unsecured Loans', 'Bank OD A/c'], openDateStr);
  const loansClose = await tallyGroupBalanceAsOf(ledgers, ['Secured Loans', 'Unsecured Loans', 'Bank OD A/c'], to);

  const changeDebtors = round2(debtorsOpen - debtorsClose);
  const changeCreditors = round2(creditorsClose - creditorsOpen);
  const changeInventory = round2(inventoryOpen - inventoryClose);
  const operatingCash = round2(netProfit + changeDebtors + changeCreditors + changeInventory);

  const investingCash = round2(-(fixedAssetsClose - fixedAssetsOpen));
  const financingCash = round2((capitalClose - capitalOpen) + (loansClose - loansOpen));
  const netChange = round2(operatingCash + investingCash + financingCash);

  const cashBankOpen = round2(
    (cashL ? (await ledgerBalance(cashL.id, { to: openDateStr })).net : 0) +
    (bankL ? (await ledgerBalance(bankL.id, { to: openDateStr })).net : 0)
  );
  const cashBankClose = round2(
    (cashL ? (await ledgerBalance(cashL.id, { to })).net : 0) +
    (bankL ? (await ledgerBalance(bankL.id, { to })).net : 0)
  );
  const ties = Math.abs((cashBankOpen + netChange) - cashBankClose) < 0.01;

  container.innerHTML = `
    ${await reportHeader('Cash Flow Statement', `${fmtDate(from)} – ${fmtDate(to)} · Indirect Method`, '💧')}
    ${reportKpis([
      { label: 'Operating Activities', value: operatingCash, color: operatingCash >= 0 ? 'teal' : 'red', icon: '⚙️' },
      { label: 'Investing Activities', value: investingCash, color: investingCash >= 0 ? 'teal' : 'amber', icon: '🏗️' },
      { label: 'Financing Activities', value: financingCash, color: financingCash >= 0 ? 'teal' : 'amber', icon: '🏦' },
      { label: 'Net Change in Cash', value: netChange, color: netChange >= 0 ? 'teal' : 'red', icon: netChange >= 0 ? '📈' : '📉' }
    ])}
    <div class="card">
      <table class="data-table">
        <tbody>
          <tr style="font-weight:700;background:var(--paper)"><td colspan="2">⚙️ Cash Flow from Operating Activities</td></tr>
          <tr><td>Net Profit for the Period</td><td class="num">${fmtMoney(netProfit)}</td></tr>
          <tr><td>${changeDebtors >= 0 ? 'Decrease' : 'Increase'} in Receivables</td><td class="num">${fmtMoney(changeDebtors)}</td></tr>
          <tr><td>${changeCreditors >= 0 ? 'Increase' : 'Decrease'} in Payables</td><td class="num">${fmtMoney(changeCreditors)}</td></tr>
          <tr><td>${changeInventory >= 0 ? 'Decrease' : 'Increase'} in Inventory</td><td class="num">${fmtMoney(changeInventory)}</td></tr>
          <tr style="font-weight:700"><td>Net Cash from Operating Activities</td><td class="num">${fmtMoney(operatingCash)}</td></tr>

          <tr style="font-weight:700;background:var(--paper)"><td colspan="2">🏗️ Cash Flow from Investing Activities</td></tr>
          <tr><td>Net ${fixedAssetsClose >= fixedAssetsOpen ? 'Purchase' : 'Disposal'} of Fixed Assets</td><td class="num">${fmtMoney(investingCash)}</td></tr>
          <tr style="font-weight:700"><td>Net Cash from Investing Activities</td><td class="num">${fmtMoney(investingCash)}</td></tr>

          <tr style="font-weight:700;background:var(--paper)"><td colspan="2">🏦 Cash Flow from Financing Activities</td></tr>
          <tr><td>Net Change in Capital &amp; Reserves</td><td class="num">${fmtMoney(round2(capitalClose - capitalOpen))}</td></tr>
          <tr><td>Net Change in Loans</td><td class="num">${fmtMoney(round2(loansClose - loansOpen))}</td></tr>
          <tr style="font-weight:700"><td>Net Cash from Financing Activities</td><td class="num">${fmtMoney(financingCash)}</td></tr>

          <tr style="font-weight:700;border-top:2px solid var(--ink-900)"><td>Net Increase / (Decrease) in Cash</td><td class="num">${fmtMoney(netChange)}</td></tr>
          <tr><td>Opening Cash &amp; Bank Balance</td><td class="num">${fmtMoney(cashBankOpen)}</td></tr>
          <tr style="font-weight:700"><td>Closing Cash &amp; Bank Balance (computed)</td><td class="num">${fmtMoney(round2(cashBankOpen + netChange))}</td></tr>
        </tbody>
      </table>
      <div class="badge ${ties ? 'badge-green' : 'badge-amber'}" style="margin-top:12px">
        ${ties ? '✅ Ties out to actual Cash + Bank ledger balance' : `⚠️ Computed closing (${fmtMoney(round2(cashBankOpen + netChange))}) vs actual ledger balance (${fmtMoney(cashBankClose)}) — differences can arise from cash transactions not yet categorized under Debtors/Creditors/Fixed Assets/Capital/Loans.`}
      </div>
    </div>`;

  renderFilterBar(container, { from, to, showCostCentre: false, showSalesman: false }, (f) => renderCashFlowStatement(container, f));
}
