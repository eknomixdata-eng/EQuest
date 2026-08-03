import { localDB } from './db/indexeddb.js';
import { seedIfEmpty } from './core/seed-data.js';
import { initSyncListeners, syncAvailable, onSyncStatus } from './db/sync.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderChartOfAccounts } from './modules/chart-of-accounts.js';
import { renderMaster } from './modules/masters.js';
import { renderSalesInvoiceList, renderInvoiceForm } from './modules/sales-invoice.js';
import { renderPurchaseList, renderPurchaseForm } from './modules/purchase.js';
import { renderQuotationList, renderQuotationForm } from './modules/quotation.js';
import { renderReceiptList, renderReceiptForm } from './modules/receipt.js';
import { renderPaymentList, renderPaymentForm } from './modules/payment.js';
import { renderExpenseIncomeList, renderExpenseIncomeForm } from './modules/expense-income.js';
import { renderJournalList, renderJournalForm } from './modules/journal.js';
import { renderReport } from './modules/reports.js';
import { renderPartyDetail } from './modules/customer-detail.js';
import { renderDataManagement } from './modules/data-management.js';
import { renderSettings, runAutoBackupCheck } from './modules/settings.js';
import { loadDemoData } from './core/demo-data.js';
import { renderUsersRoles, seedDefaultUsersIfEmpty, getCurrentUser, canSeeRoute } from './modules/users-roles.js';
import { renderEmployeeMaster, renderSalaryProcessing } from './modules/payroll.js';
import { renderRecurringList, runDueRecurring } from './modules/recurring.js';

const NAV = [
  { group: 'Overview', items: [
    { key: 'dashboard', label: 'Dashboard', icon: '◆' }
  ]},
  { group: 'Sales', items: [
    { key: 'sales-invoice', label: 'Sales Invoices', icon: '🧾' },
    { key: 'quotation', label: 'Quotations', icon: '📝' },
    { key: 'receipt', label: 'Receipts', icon: '💰' },
    { key: 'customers', label: 'Customers', icon: '👤' }
  ]},
  { group: 'Purchase', items: [
    { key: 'purchase', label: 'Bill Entry', icon: '📥' },
    { key: 'payment', label: 'Payments', icon: '💳' },
    { key: 'suppliers', label: 'Suppliers', icon: '🏭' }
  ]},
  { group: 'Accounts', items: [
    { key: 'expense', label: 'Expenses', icon: '💸' },
    { key: 'income', label: 'Income', icon: '💹' },
    { key: 'journal', label: 'Journal Entries', icon: '📔' },
    { key: 'recurring', label: 'Recurring Entries', icon: '🔁' }
  ]},
  { group: 'Payroll', items: [
    { key: 'payroll-employees', label: 'Employee Master', icon: '🧑‍💼' },
    { key: 'payroll-processing', label: 'Salary Processing', icon: '💼' }
  ]},
  { group: 'Inventory', items: [
    { key: 'items', label: 'Items', icon: '📦' }
  ]},
  { group: 'Masters', items: [
    { key: 'chart-of-accounts', label: 'Chart of Accounts', icon: '📒' },
    { key: 'cost-centres', label: 'Cost Centres', icon: '🏷️' },
    { key: 'jobs', label: 'Jobs', icon: '🧩' },
    { key: 'salesmen', label: 'Salesmen', icon: '🧍' }
  ]},
  { group: 'Financial Statements', items: [
    { key: 'report-trial-balance', label: 'Trial Balance', icon: '⚖️' },
    { key: 'report-pl', label: 'Profit & Loss', icon: '📈' },
    { key: 'report-bs', label: 'Balance Sheet', icon: '🏛️' },
    { key: 'report-cash-flow', label: 'Cash Flow Statement', icon: '💧' },
    { key: 'report-ratio', label: 'Ratio Analysis', icon: '📐' }
  ]},
  { group: 'Registers', items: [
    { key: 'report-sales-register', label: 'Sales Register', icon: '📋' },
    { key: 'report-purchase-register', label: 'Purchase Register', icon: '📋' },
    { key: 'report-receipt-register', label: 'Receipt Register', icon: '📋' },
    { key: 'report-payment-register', label: 'Payment Register', icon: '📋' },
    { key: 'report-journal-register', label: 'Journal Register', icon: '📋' },
    { key: 'report-expense-register', label: 'Expense Register', icon: '📋' },
    { key: 'report-income-register', label: 'Income Register', icon: '📋' },
    { key: 'report-payroll-register', label: 'Payroll Register', icon: '📋' },
    { key: 'report-day-book', label: 'Day Book', icon: '📅' },
    { key: 'report-voucher-register', label: 'Voucher Register', icon: '🗂️' }
  ]},
  { group: 'Analysis', items: [
    { key: 'report-gl', label: 'General Ledger', icon: '📚' },
    { key: 'report-cash-book', label: 'Cash Book', icon: '💵' },
    { key: 'report-bank-book', label: 'Bank Book', icon: '🏦' },
    { key: 'report-receivables', label: 'Receivables Ageing', icon: '⏳' },
    { key: 'report-payables', label: 'Payables Ageing', icon: '📤' },
    { key: 'report-statement', label: 'Statement of Accounts', icon: '📜' },
    { key: 'report-user-log', label: 'User Activity Log', icon: '🕵️' },
    { key: 'report-advances', label: 'Customer Advances', icon: '🎁' }
  ]},
  { group: 'Settings', items: [
    { key: 'settings', label: 'Company & Settings', icon: '⚙️' },
    { key: 'users-roles', label: 'Users & Roles', icon: '👥' },
    { key: 'data-management', label: 'Demo Data', icon: '🧪' }
  ]}
];

const ROUTES = {
  'dashboard': (el) => renderDashboard(el),
  'sales-invoice': (el, param) => param ? renderInvoiceForm(el, param) : renderSalesInvoiceList(el),
  'purchase': (el, param) => param ? renderPurchaseForm(el, param) : renderPurchaseList(el),
  'quotation': (el, param) => param ? renderQuotationForm(el, param) : renderQuotationList(el),
  'receipt': (el) => renderReceiptList(el),
  'payment': (el) => renderPaymentList(el),
  'expense': (el, param) => param ? renderExpenseIncomeForm(el, 'expense', param) : renderExpenseIncomeList(el, 'expense'),
  'income': (el, param) => param ? renderExpenseIncomeForm(el, 'income', param) : renderExpenseIncomeList(el, 'income'),
  'journal': (el) => renderJournalList(el),
  'recurring': (el) => renderRecurringList(el),
  'payroll-employees': (el) => renderEmployeeMaster(el),
  'payroll-processing': (el) => renderSalaryProcessing(el),
  'customers': (el) => renderMaster(el, 'customers'),
  'suppliers': (el) => renderMaster(el, 'suppliers'),
  'items': (el) => renderMaster(el, 'items'),
  'customer': (el, param) => renderPartyDetail(el, 'customer', param),
  'supplier': (el, param) => renderPartyDetail(el, 'supplier', param),
  'chart-of-accounts': (el) => renderChartOfAccounts(el),
  'cost-centres': (el) => renderMaster(el, 'costCentres'),
  'jobs': (el) => renderMaster(el, 'jobs'),
  'salesmen': (el) => renderMaster(el, 'salesmen'),
  'report-trial-balance': (el) => renderReport(el, 'trialBalance'),
  'report-pl': (el) => renderReport(el, 'profitAndLoss'),
  'report-bs': (el) => renderReport(el, 'balanceSheet'),
  'report-cash-flow': (el) => renderReport(el, 'cashFlow'),
  'report-ratio': (el) => renderReport(el, 'ratioAnalysis'),
  'report-gl': (el, param) => renderReport(el, 'generalLedger', param),
  'report-day-book': (el) => renderReport(el, 'dayBook'),
  'report-voucher-register': (el) => renderReport(el, 'voucherRegister'),
  'report-cash-book': (el) => renderReport(el, 'cashBook'),
  'report-bank-book': (el) => renderReport(el, 'bankBook'),
  'report-sales-register': (el) => renderReport(el, 'salesRegister'),
  'report-purchase-register': (el) => renderReport(el, 'purchaseRegister'),
  'report-receipt-register': (el) => renderReport(el, 'receiptRegister'),
  'report-payment-register': (el) => renderReport(el, 'paymentRegister'),
  'report-journal-register': (el) => renderReport(el, 'journalRegister'),
  'report-expense-register': (el) => renderReport(el, 'expenseRegister'),
  'report-income-register': (el) => renderReport(el, 'incomeRegister'),
  'report-payroll-register': (el) => renderReport(el, 'payrollRegister'),
  'report-receivables': (el) => renderReport(el, 'receivables'),
  'report-payables': (el) => renderReport(el, 'payables'),
  'report-statement': (el) => renderReport(el, 'statementSelector'),
  'report-user-log': (el) => renderReport(el, 'userLog'),
  'report-advances': (el) => renderReport(el, 'advances'),
  'settings': (el, param) => renderSettings(el, param),
  'users-roles': (el) => renderUsersRoles(el),
  'data-management': (el) => renderDataManagement(el)
};

const COLLAPSED_BY_DEFAULT = ['Financial Statements', 'Registers', 'Analysis'];

function buildShell(currentUser, company) {
  const role = currentUser?.role || 'Super Admin';
  const initials = (currentUser?.name || 'Super Admin').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const logoDataUrl = company?.logoDataUrl || '';
  const companyName = company?.name || 'My Company Pvt Ltd';

  document.getElementById('app').innerHTML = `
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        ${logoDataUrl ? `<img src="${logoDataUrl}" style="width:34px;height:34px;border-radius:7px;object-fit:contain;background:#fff;flex-shrink:0" />` : `<div class="brand-mark">EX</div>`}
        <div>
          <div class="brand-name">Eknomix ERP Lite</div>
          <div class="brand-sub">${companyName}</div>
        </div>
      </div>
      <nav>
        ${NAV.map((g) => {
          const visibleItems = g.items.filter((it) => canSeeRoute(role, it.key));
          if (!visibleItems.length) return '';
          return `
          <div class="nav-group ${COLLAPSED_BY_DEFAULT.includes(g.group) ? 'collapsed' : ''}" data-group="${g.group}">
            <div class="nav-group-label">${g.group}<span class="nav-group-chevron">▾</span></div>
            ${visibleItems.map((it) => `<a class="nav-item" data-route="${it.key}"><span class="nav-icon">${it.icon}</span>${it.label}</a>`).join('')}
          </div>`;
        }).join('')}
      </nav>
    </aside>
    <header class="topbar">
      <div class="brand-mini"><button class="btn btn-ghost btn-sm" id="menu-toggle">☰</button> Eknomix ERP</div>
      <div class="search">🔎 <input placeholder="Search invoices, customers, items…" id="global-search" /></div>
      <div class="topbar-right">
        <span class="status-pill" id="sync-status">● Local only</span>
        <div class="user-chip" data-route="users-roles"><div class="avatar">${initials}</div> ${currentUser?.name || 'Super Admin'} <span class="badge badge-slate" style="margin-left:4px">${role}</span></div>
      </div>
    </header>
    <main class="main" id="main-view"></main>
  `;

  document.getElementById('menu-toggle')?.addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  document.querySelectorAll('.nav-group-label').forEach((label) => {
    label.addEventListener('click', () => {
      label.closest('.nav-group').classList.toggle('collapsed');
    });
  });

  document.querySelectorAll('[data-route]').forEach((a) => {
    a.addEventListener('click', () => { location.hash = a.dataset.route; });
  });
}

function setActiveNav(routeKey) {
  document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === routeKey));
  const activeLink = document.querySelector(`[data-route="${routeKey}"]`);
  const parentGroup = activeLink?.closest('.nav-group');
  if (parentGroup) parentGroup.classList.remove('collapsed');
}

async function router() {
  const raw = (location.hash || '#dashboard').slice(1);
  const slashIdx = raw.indexOf('/');
  const routeKey = slashIdx === -1 ? raw : raw.slice(0, slashIdx);
  const param = slashIdx === -1 ? undefined : raw.slice(slashIdx + 1);

  const view = document.getElementById('main-view');
  setActiveNav(routeKey);
  document.getElementById('sidebar')?.classList.remove('open');
  const fn = ROUTES[routeKey] || ROUTES['dashboard'];
  view.innerHTML = `<div class="empty-state">Loading…</div>`;
  try {
    await fn(view, param);
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="card"><strong>Something went wrong loading this page.</strong><div style="margin-top:8px;color:var(--slate-500)">${err.message}</div></div>`;
  }
}

function updateSyncPill() {
  const pill = document.getElementById('sync-status');
  if (!pill) return;
  if (syncAvailable()) { pill.textContent = '● Syncing'; pill.classList.remove('offline'); }
  else { pill.textContent = navigator.onLine ? '● Local only' : '● Offline'; pill.classList.add('offline'); }
}

function showFatalError(err) {
  document.getElementById('app').innerHTML = `
    <div class="empty-state" style="max-width:560px;margin:60px auto;text-align:left">
      <div class="icon">⚠️</div>
      <strong style="display:block;margin-bottom:8px;color:var(--ink-900)">Eknomix ERP couldn't start</strong>
      <div style="margin-bottom:10px">${err && err.message ? err.message : 'Unknown error.'}</div>
      <div style="font-size:12px;color:var(--slate-500)">
        If you opened this file directly (double-click / <code>file://</code>), try instead serving it from a local server, e.g.
        <code>python3 -m http.server 8080</code> or <code>npx serve</code>, then open the printed <code>http://localhost</code> link.
        Open the browser DevTools Console (F12) for full error details.
      </div>
    </div>`;
}

function showStorageFallbackBanner() {
  if (document.getElementById('storage-fallback-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'storage-fallback-banner';
  banner.style.cssText = 'background:var(--amber-tint);color:var(--amber);padding:8px 16px;font-size:12.5px;text-align:center;font-weight:600;';
  banner.textContent = '⚠ Running in memory-only mode — data will not be saved after you close or reload this page. Serve this app via http/https (not file://) for full offline storage.';
  document.body.prepend(banner);
}

async function boot() {
  window.addEventListener('eknomix-storage-fallback', showStorageFallbackBanner);
  try {
    buildShell({ name: 'Loading…', role: 'Super Admin' }, null);
    const freshInstall = await seedIfEmpty();
    if (freshInstall) await loadDemoData().catch((e) => console.warn('Demo data auto-load skipped:', e));
    await seedDefaultUsersIfEmpty();
    const currentUser = await getCurrentUser();
    const company = await localDB.get('companies', 'default-company');
    localDB.setCurrentUserContext(currentUser);

    buildShell(currentUser, company);
    if (localDB.storageBackend() === 'memory') showStorageFallbackBanner();
    router();

    runDueRecurring().then((count) => {
      if (count > 0) {
        const banner = document.createElement('div');
        banner.style.cssText = 'background:var(--accent-tint);color:var(--accent-dark);padding:8px 16px;font-size:12.5px;text-align:center;font-weight:600;';
        banner.textContent = `🔁 ${count} recurring ${count === 1 ? 'entry' : 'entries'} generated automatically for due dates.`;
        document.body.prepend(banner);
        setTimeout(() => banner.remove(), 8000);
      }
    }).catch((e) => console.warn('Recurring entry generation skipped:', e));

    runAutoBackupCheck().then((didBackup) => {
      if (didBackup) {
        const banner = document.createElement('div');
        banner.style.cssText = 'background:var(--accent-tint);color:var(--accent-dark);padding:8px 16px;font-size:12.5px;text-align:center;font-weight:600;';
        banner.textContent = '💾 Auto backup downloaded.';
        document.body.prepend(banner);
        setTimeout(() => banner.remove(), 6000);
      }
    }).catch((e) => console.warn('Auto backup check skipped:', e));
    window.addEventListener('hashchange', router);
    window.addEventListener('eknomix-user-switched', async () => {
      const user = await getCurrentUser();
      const co = await localDB.get('companies', 'default-company');
      localDB.setCurrentUserContext(user);
      buildShell(user, co);
      router();
    });
    window.addEventListener('eknomix-company-updated', async () => {
      const user = await getCurrentUser();
      const co = await localDB.get('companies', 'default-company');
      buildShell(user, co);
      router();
    });

    initSyncListeners();
    onSyncStatus((status) => {
      const pill = document.getElementById('sync-status');
      if (!pill) return;
      if (status.state === 'syncing') { pill.textContent = '● Syncing…'; pill.classList.remove('offline'); }
      else if (status.state === 'online') { pill.textContent = '● Synced'; pill.classList.remove('offline'); }
      else { pill.textContent = navigator.onLine ? '● Local only' : '● Offline'; pill.classList.add('offline'); }
    });
    updateSyncPill();
    window.addEventListener('online', updateSyncPill);
    window.addEventListener('offline', updateSyncPill);

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./service-worker.js').catch((e) => console.warn('SW registration failed', e));
    }
  } catch (err) {
    console.error('Boot failed:', err);
    showFatalError(err);
  }
}

boot();
