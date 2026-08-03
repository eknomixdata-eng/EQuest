import { localDB } from '../db/indexeddb.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, printDocument, downloadCsv } from '../app-utils.js';

export async function renderPartyDetail(container, type, id) {
  const storeName = type === 'customer' ? 'customers' : 'suppliers';
  const party = await localDB.get(storeName, id);
  if (!party) {
    container.innerHTML = `<div class="empty-state"><div class="icon">❓</div>Not found.<br/><a data-route-link="${type === 'customer' ? 'customers' : 'suppliers'}" class="link-deep">← Back to list</a></div>`;
    bindDeepLinks(container);
    return;
  }

  const soa = await buildStatementOfAccount(type, id);
  const posted = soa.filter((r) => r.kind === 'invoice' || r.kind === 'bill');
  const totalBilled = posted.reduce((s, r) => s + r.debit, 0);
  const totalReceived = soa.filter((r) => r.kind === 'receipt' || r.kind === 'payment').reduce((s, r) => s + r.credit, 0);
  const outstanding = soa.length ? soa[soa.length - 1].balance : 0;
  const today = new Date(todayISO());
  const overdue = posted.filter((r) => r.openBalance > 0.005 && Math.floor((today - new Date(r.date)) / 86400000) > 30);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <a data-route-link="${type === 'customer' ? 'customers' : 'suppliers'}" class="link-deep" style="font-size:12px">← Back to ${type === 'customer' ? 'Customers' : 'Suppliers'}</a>
        <div class="page-title" style="margin-top:4px">${party.name} ${party.demo ? '<span class="badge badge-slate">demo</span>' : ''}</div>
        <div class="page-subtitle">${party.contactPerson || ''} ${party.mobile ? '· ' + party.mobile : ''} ${party.email ? '· ' + party.email : ''}</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-teal" id="print-soa">🖨 Print Statement</button>
        <button class="btn btn-blue" id="download-soa">⬇ Download CSV</button>
        <button class="btn btn-primary" id="edit-party">Edit Details</button>
      </div>
    </div>

    <div class="grid grid-4" style="margin-bottom:16px">
      <div class="card party-kpi party-kpi-blue">
        <div class="kpi-label">${type === 'customer' ? 'Total Billed' : 'Total Purchased'}</div>
        <div class="kpi-value">${fmtMoney(totalBilled)}</div>
      </div>
      <div class="card party-kpi party-kpi-teal">
        <div class="kpi-label">${type === 'customer' ? 'Total Received' : 'Total Paid'}</div>
        <div class="kpi-value">${fmtMoney(totalReceived)}</div>
      </div>
      <div class="card party-kpi ${outstanding > 0.005 ? 'party-kpi-amber' : 'party-kpi-teal'}">
        <div class="kpi-label">Outstanding Balance</div>
        <div class="kpi-value">${fmtMoney(outstanding)}</div>
      </div>
      <div class="card party-kpi ${overdue.length ? 'party-kpi-red' : 'party-kpi-teal'}">
        <div class="kpi-label">Overdue (30+ days)</div>
        <div class="kpi-value">${overdue.length}</div>
      </div>
    </div>

    <div class="grid grid-2" style="margin-bottom:16px">
      <div class="card">
        <div class="section-title">Contact &amp; Terms</div>
        <table class="data-table"><tbody>
          <tr><td>Address</td><td>${party.address || '—'}</td></tr>
          <tr><td>GST/VAT Number</td><td>${party.gstin || '—'}</td></tr>
          <tr><td>Credit Limit</td><td class="num">${fmtMoney(party.creditLimit)}</td></tr>
          <tr><td>Payment Terms</td><td>${party.paymentTerms || '—'}</td></tr>
        </tbody></table>
      </div>
      <div class="card">
        <div class="section-title">Credit Limit Utilisation</div>
        ${renderCreditBar(outstanding, party.creditLimit)}
      </div>
    </div>

    <div class="card">
      <div class="section-title">📜 Statement of Account</div>
      <table class="data-table">
        <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead>
        <tbody>
          ${soa.length ? soa.map((r) => `
            <tr class="${r.routeLink ? 'clickable-row' : ''}" ${r.routeLink ? `data-route-link="${r.routeLink}"` : ''}>
              <td>${fmtDate(r.date)}</td><td><span class="badge ${r.badgeClass}">${r.label}</span></td><td>${r.reference}</td>
              <td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td>
              <td class="num">${fmtMoney(r.balance)}</td>
            </tr>`).join('') : `<tr><td colspan="6"><div class="empty-state">No transactions yet for this ${type}.</div></td></tr>`}
        </tbody>
        ${soa.length ? `<tfoot><tr style="font-weight:700"><td colspan="5">Closing Balance</td><td class="num">${fmtMoney(outstanding)}</td></tr></tfoot>` : ''}
      </table>
    </div>
  `;

  bindDeepLinks(container);
  container.querySelector('#edit-party').addEventListener('click', () => {
    location.hash = type === 'customer' ? 'customers' : 'suppliers';
    toast(`Find ${party.name} in the list and click Edit`, 'info');
  });
  container.querySelector('#download-soa').addEventListener('click', () => {
    downloadCsv(`statement-${party.name}`, ['Date', 'Type', 'Reference', 'Debit', 'Credit', 'Balance'],
      soa.map((r) => [r.date, r.label, r.reference, r.debit || '', r.credit || '', r.balance]));
  });
  container.querySelector('#print-soa').addEventListener('click', async () => {
    await printDocument({
      docType: `📜 Statement of Account`,
      date: todayISO(),
      meta: [[type === 'customer' ? 'Customer' : 'Supplier', party.name], ['Closing Balance', fmtMoney(outstanding)]],
      bodyHtml: `
        <table><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead>
        <tbody>${soa.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${r.label}</td><td>${r.reference}</td><td class="num">${r.debit ? fmtMoney(r.debit) : ''}</td><td class="num">${r.credit ? fmtMoney(r.credit) : ''}</td><td class="num">${fmtMoney(r.balance)}</td></tr>`).join('') || '<tr><td colspan="6">No transactions.</td></tr>'}</tbody></table>
        <div class="totals"><div><b>Closing Balance</b><b>${fmtMoney(outstanding)}</b></div></div>`
    });
  });
}

/** Builds a chronological Statement of Account with running balance for a customer or supplier. */
async function buildStatementOfAccount(type, id) {
  const rows = [];
  if (type === 'customer') {
    const invoices = (await localDB.getAll('invoices')).filter((i) => i.customerId === id && i.status !== 'Draft');
    invoices.forEach((i) => rows.push({
      date: i.date, kind: 'invoice', label: '🧾 Invoice', reference: i.invoiceNo,
      debit: i.grandTotal, credit: 0, openBalance: i.grandTotal - i.amountReceived,
      routeLink: `sales-invoice/${i.id}`, sortKey: i.date + '1'
    }));
    const receipts = (await localDB.getAll('receipts')).filter((r) => r.customerId === id);
    receipts.forEach((r) => rows.push({
      date: r.date, kind: 'receipt', label: '💰 Receipt', reference: r.receiptNo,
      debit: 0, credit: r.amount, openBalance: 0, routeLink: null, sortKey: r.date + '2'
    }));
  } else {
    const bills = (await localDB.getAll('purchases')).filter((p) => p.supplierId === id && p.status !== 'Draft' && !p.isReturn);
    bills.forEach((p) => rows.push({
      date: p.date, kind: 'bill', label: '📥 Bill', reference: p.billNo,
      debit: p.grandTotal, credit: 0, openBalance: p.grandTotal - p.amountPaid,
      routeLink: `purchase/${p.id}`, sortKey: p.date + '1'
    }));
    const payments = (await localDB.getAll('payments')).filter((p) => p.supplierId === id);
    payments.forEach((p) => rows.push({
      date: p.date, kind: 'payment', label: '💳 Payment', reference: p.paymentNo,
      debit: 0, credit: p.amount, openBalance: 0, routeLink: null, sortKey: p.date + '2'
    }));
  }

  rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  let running = 0;
  rows.forEach((r) => {
    running = round2(running + (r.debit || 0) - (r.credit || 0));
    r.balance = running;
    r.badgeClass = r.kind === 'invoice' || r.kind === 'bill' ? 'badge-blue' : 'badge-green';
  });
  return rows;
}

function renderCreditBar(outstanding, limit) {
  if (!limit || limit <= 0) return `<div class="empty-state" style="padding:20px 0">No credit limit set.</div>`;
  const pct = Math.min(100, Math.round((outstanding / limit) * 100));
  const color = pct >= 90 ? 'var(--red)' : pct >= 60 ? 'var(--amber)' : 'var(--accent)';
  return `
    <div style="font-size:13px;margin-bottom:8px">${fmtMoney(outstanding)} of ${fmtMoney(limit)} used (${pct}%)</div>
    <div style="background:var(--slate-100);border-radius:999px;height:10px;overflow:hidden">
      <div style="width:${pct}%;background:${color};height:100%;border-radius:999px"></div>
    </div>`;
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
