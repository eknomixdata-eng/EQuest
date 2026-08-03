import { localDB } from '../db/indexeddb.js';
import { ledgerBalance } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { isDemoDataLoaded, loadDemoData } from '../core/demo-data.js';
import { fmtMoney, fmtDate, todayISO, periodRange, toast, bindDeepLinks } from '../app-utils.js';

export async function renderDashboard(container) {
  const period = container.dataset.period || 'This Month';
  const { from, to } = periodRange(period);

  const invoices = await localDB.getAll('invoices');
  const demoLoaded = await isDemoDataLoaded();

  if (invoices.length === 0 && !demoLoaded) {
    renderEmptyState(container);
    return;
  }

  const [cashL, bankL, pettyL] = await Promise.all([
    systemLedger('cash'), systemLedger('bank'), systemLedger('pettyCash')
  ]);
  const [cashBal, bankBal, pettyBal] = await Promise.all([
    cashL ? ledgerBalance(cashL.id) : { net: 0 },
    bankL ? ledgerBalance(bankL.id) : { net: 0 },
    pettyL ? ledgerBalance(pettyL.id) : { net: 0 }
  ]);
  const totalFund = (cashBal.net || 0) + (bankBal.net || 0) + (pettyBal.net || 0);

  const inPeriod = invoices.filter((i) => i.date >= from && i.date <= to && i.status !== 'Draft');
  const salesThisMonth = inPeriod.reduce((s, i) => s + (i.grandTotal || 0), 0);
  const salesYTD = invoices.filter((i) => i.status !== 'Draft').reduce((s, i) => s + (i.grandTotal || 0), 0);

  const customers = await localDB.getAll('customers');
  const receivables = await computeReceivables(invoices, customers);
  const totalReceivables = receivables.reduce((s, r) => s + r.balance, 0);
  const ageing = ageBuckets(receivables);

  const receipts = await localDB.getAll('receipts');
  const totalAdvances = round2(receipts.reduce((s, r) => s + (r.advanceAmount || 0), 0));
  const advanceCustomerCount = new Set(receipts.filter((r) => (r.advanceAmount || 0) > 0.005).map((r) => r.customerId)).size;

  const purchases = await localDB.getAll('purchases');
  const suppliers = await localDB.getAll('suppliers');
  const payables = computePayables(purchases, suppliers);
  const totalPayables = payables.reduce((s, r) => s + r.balance, 0);
  const payablesAgeing = ageBuckets(payables);
  const netAvailableFund = round2(totalFund + totalReceivables - totalPayables);

  const topCustomers = Object.values(
    inPeriod.reduce((acc, i) => {
      acc[i.customerId] = acc[i.customerId] || { id: i.customerId, name: i.customerName, total: 0 };
      acc[i.customerId].total += i.grandTotal || 0;
      return acc;
    }, {})
  ).sort((a, b) => b.total - a.total).slice(0, 5);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">✨ Dashboard</div>
        <div class="page-subtitle">${fmtDate(from)} – ${fmtDate(to)} ${demoLoaded ? '<span class="badge badge-slate">🧪 demo data active</span>' : ''}</div>
      </div>
      <div class="tag-filter" id="period-filter">
        ${['Today','This Week','This Month','This Year','Custom'].map((p) =>
          `<button data-period="${p}" class="${p === period ? 'active' : ''}">${p}</button>`).join('')}
      </div>
    </div>

    <div class="card hero-fund-card" style="margin-bottom:16px">
      <div class="hero-fund-label">💎 Net Available Fund <span class="hero-fund-sub">(Cash + Bank + Petty, adjusted for what's owed to/by you)</span></div>
      <div class="hero-fund-value">${fmtMoney(netAvailableFund)}</div>
      <div class="hero-fund-breakdown">
        <div class="hero-chip"><span>💰 Fund on Hand</span><b>${fmtMoney(totalFund)}</b></div>
        <div class="hero-chip plus"><span>➕ Receivables</span><b>${fmtMoney(totalReceivables)}</b></div>
        <div class="hero-chip minus"><span>➖ Payables</span><b>${fmtMoney(totalPayables)}</b></div>
      </div>
    </div>

    <div class="grid grid-4" style="margin-bottom:16px">
      <div class="card kpi-card kpi-gold fund-combo-card">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <div class="kpi-label">💰 Total Available Fund</div>
        </div>
        <div class="kpi-value" style="font-size:26px">${fmtMoney(totalFund)}</div>
        <div class="fund-combo-breakdown" style="margin-top:10px">
          <div class="fund-chip clickable-row" data-route-link="${cashL ? `report-gl/${cashL.id}` : 'report-trial-balance'}">
            <div class="fc-label">💵 Cash</div><div class="fc-value">${fmtMoney(cashBal.net)}</div>
          </div>
          <div class="fund-chip clickable-row" data-route-link="${bankL ? `report-gl/${bankL.id}` : 'report-trial-balance'}">
            <div class="fc-label">🏦 Bank</div><div class="fc-value">${fmtMoney(bankBal.net)}</div>
          </div>
          <div class="fund-chip clickable-row" data-route-link="${pettyL ? `report-gl/${pettyL.id}` : 'report-trial-balance'}">
            <div class="fc-label">👛 Petty Cash</div><div class="fc-value">${fmtMoney(pettyBal.net)}</div>
          </div>
        </div>
      </div>
      ${kpi('Sales — ' + period, salesThisMonth, 'teal', 'report-sales-register', '📈')}
      ${kpi('Total Receivables', totalReceivables, totalReceivables > 0 ? 'amber' : 'teal', 'report-receivables', '⏳')}
      ${kpi('Total Payables', totalPayables, totalPayables > 0 ? 'red' : 'teal', 'report-payables', '📤')}
    </div>

    <div class="grid grid-3" style="margin-bottom:16px">
      ${kpi('Customer Advances Not Invoiced', totalAdvances, totalAdvances > 0 ? 'purple' : 'teal', 'report-advances', '🎁', false, advanceCustomerCount ? `${advanceCustomerCount} customer${advanceCustomerCount === 1 ? '' : 's'}` : null)}
    </div>

    <div class="grid grid-2" style="margin-bottom:16px">
      <div class="card">
        <div class="section-title">📊 Receivables Ageing</div>
        <table class="data-table">
          <thead><tr><th>Bucket</th><th class="num">Amount</th></tr></thead>
          <tbody>
            <tr class="clickable-row" data-route-link="report-receivables"><td><span class="badge badge-green">🟢 0–30 days</span></td><td class="num">${fmtMoney(ageing.b0_30)}</td></tr>
            <tr class="clickable-row" data-route-link="report-receivables"><td><span class="badge badge-amber">🟡 31–60 days</span></td><td class="num">${fmtMoney(ageing.b31_60)}</td></tr>
            <tr class="clickable-row" data-route-link="report-receivables"><td><span class="badge badge-amber">🟠 61–90 days</span></td><td class="num">${fmtMoney(ageing.b61_90)}</td></tr>
            <tr class="clickable-row" data-route-link="report-receivables"><td><span class="badge badge-red">🔴 Above 90 days</span></td><td class="num">${fmtMoney(ageing.b90plus)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="card">
        <div class="section-title">📤 Payables Ageing</div>
        <table class="data-table">
          <thead><tr><th>Bucket</th><th class="num">Amount</th></tr></thead>
          <tbody>
            <tr class="clickable-row" data-route-link="report-payables"><td><span class="badge badge-green">🟢 0–30 days</span></td><td class="num">${fmtMoney(payablesAgeing.b0_30)}</td></tr>
            <tr class="clickable-row" data-route-link="report-payables"><td><span class="badge badge-amber">🟡 31–60 days</span></td><td class="num">${fmtMoney(payablesAgeing.b31_60)}</td></tr>
            <tr class="clickable-row" data-route-link="report-payables"><td><span class="badge badge-amber">🟠 61–90 days</span></td><td class="num">${fmtMoney(payablesAgeing.b61_90)}</td></tr>
            <tr class="clickable-row" data-route-link="report-payables"><td><span class="badge badge-red">🔴 Above 90 days</span></td><td class="num">${fmtMoney(payablesAgeing.b90plus)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">🏆 Top Customers (${period})</div>
        ${topCustomers.length ? `<table class="data-table">
          <thead><tr><th>Customer</th><th class="num">Sales</th></tr></thead>
          <tbody>${topCustomers.map((c) => `<tr class="clickable-row" data-route-link="customer/${c.id}"><td>${c.name}</td><td class="num">${fmtMoney(c.total)}</td></tr>`).join('')}</tbody>
        </table>` : `<div class="empty-state"><div class="icon">📊</div>No sales recorded in this period yet.</div>`}
      </div>
      <div class="card">
        <div class="section-title">⚡ Quick Actions</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <a class="btn btn-primary" data-route-link="sales-invoice">🧾 New Invoice</a>
          <a class="btn btn-purple" data-route-link="quotation">📝 New Quotation</a>
          <a class="btn btn-teal" data-route-link="receipt">💰 New Receipt</a>
          <a class="btn btn-blue" data-route-link="purchase">📥 New Bill</a>
          <a class="btn btn-amber" data-route-link="payment">💳 New Payment</a>
          <a class="btn btn-rose" data-route-link="expense">💸 New Expense</a>
        </div>
      </div>
    </div>
  `;

  bindDeepLinks(container);
  container.querySelectorAll('#period-filter button').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.dataset.period = btn.dataset.period;
      renderDashboard(container);
    });
  });
}

function renderEmptyState(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">Dashboard</div><div class="page-subtitle">Nothing here yet</div></div>
    </div>
    <div class="card" style="text-align:center;padding:60px 30px">
      <div style="font-size:38px;margin-bottom:10px">✨</div>
      <div style="font-size:17px;font-weight:700;margin-bottom:8px">This looks empty</div>
      <div style="color:var(--slate-500);max-width:420px;margin:0 auto 20px">
        Load a realistic sample business — customers, items, and posted invoices — to see the Dashboard,
        reports, and drill-downs come alive. Fully removable anytime from Settings → Demo Data.
      </div>
      <button class="btn btn-primary" id="cta-load-demo">+ Load Demo Data</button>
    </div>`;
  container.querySelector('#cta-load-demo').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Loading…';
    try {
      await loadDemoData();
      toast('Demo data loaded', 'success');
      renderDashboard(container);
    } catch (err) {
      toast('Failed to load demo data: ' + err.message, 'error');
    }
  });
}

function kpi(label, value, color, routeLink, icon, big, sublabel) {
  const positive = (value || 0) >= 0;
  const linkAttr = routeLink ? `data-route-link="${routeLink}"` : '';
  return `
    <div class="card kpi-card kpi-${color} ${routeLink ? 'clickable-row' : ''}" ${linkAttr}>
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div class="kpi-label">${icon} ${label}</div>
      </div>
      <div class="kpi-value" style="${big ? 'font-size:28px' : ''}">${fmtMoney(value)}</div>
      <div class="kpi-delta ${positive ? 'up' : 'down'}">${sublabel ? '● ' + sublabel : (positive ? '● Healthy' : '● Negative')}</div>
    </div>`;
}

async function computeReceivables(invoices, customers) {
  const byCustomer = new Map();
  invoices.filter((i) => i.status !== 'Draft').forEach((i) => {
    const balance = (i.grandTotal || 0) - (i.amountReceived || 0);
    if (balance <= 0.005) return;
    const list = byCustomer.get(i.customerId) || [];
    list.push({ invoiceId: i.id, invoiceNo: i.invoiceNo, date: i.date, balance });
    byCustomer.set(i.customerId, list);
  });
  const rows = [];
  byCustomer.forEach((list, customerId) => {
    const cust = customers.find((c) => c.id === customerId);
    list.forEach((l) => rows.push({ ...l, customerId, customerName: cust ? cust.name : 'Unknown' }));
  });
  return rows;
}

function computePayables(purchases, suppliers) {
  const bySupplier = new Map();
  purchases.filter((p) => p.status !== 'Draft' && !p.isReturn).forEach((p) => {
    const balance = (p.grandTotal || 0) - (p.amountPaid || 0);
    if (balance <= 0.005) return;
    const list = bySupplier.get(p.supplierId) || [];
    list.push({ billId: p.id, billNo: p.billNo, date: p.date, balance });
    bySupplier.set(p.supplierId, list);
  });
  const rows = [];
  bySupplier.forEach((list, supplierId) => {
    const supp = suppliers.find((s) => s.id === supplierId);
    list.forEach((l) => rows.push({ ...l, supplierId, supplierName: supp ? supp.name : 'Unknown' }));
  });
  return rows;
}

function ageBuckets(rows) {
  const today = new Date(todayISO());
  const buckets = { b0_30: 0, b31_60: 0, b61_90: 0, b90plus: 0 };
  rows.forEach((r) => {
    const days = Math.floor((today - new Date(r.date)) / 86400000);
    if (days <= 30) buckets.b0_30 += r.balance;
    else if (days <= 60) buckets.b31_60 += r.balance;
    else if (days <= 90) buckets.b61_90 += r.balance;
    else buckets.b90plus += r.balance;
  });
  return buckets;
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
