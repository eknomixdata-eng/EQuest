import { localDB } from '../db/indexeddb.js';
import { postJournal, reverseJournalByRef } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, renderSelectWithAdd, printDocument, shareText } from '../app-utils.js';

export async function renderReceiptList(container) {
  const receipts = (await localDB.getAll('receipts')).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">Receipts</div><div class="page-subtitle">${receipts.length} receipt${receipts.length === 1 ? '' : 's'}</div></div>
      <button class="btn btn-teal" id="new-receipt">+ New Receipt</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Receipt #</th><th>Date</th><th>Customer</th><th>Mode</th><th class="num">Amount</th><th class="num">Advance</th><th>Narration</th><th style="width:90px"></th></tr></thead>
        <tbody>
          ${receipts.length ? receipts.map((r) => `<tr>
            <td>${r.receiptNo}</td><td>${fmtDate(r.date)}</td>
            <td><a class="link-deep" data-route-link="customer/${r.customerId}">${r.customerName}</a></td>
            <td>${r.paymentMode}</td><td class="num">${fmtMoney(r.amount)}</td>
            <td class="num">${fmtMoney(r.advanceAmount)}</td><td>${r.narration || ''}</td>
            <td><button class="btn btn-ghost btn-sm" data-print="${r.id}">🖨</button><button class="btn btn-ghost btn-sm" data-share="${r.id}">📤</button></td>
          </tr>`).join('') : `<tr><td colspan="8"><div class="empty-state"><div class="icon">🧾</div>No receipts recorded yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-receipt').addEventListener('click', () => renderReceiptForm(container));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printReceipt(b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); shareReceipt(b.dataset.share); }));
  bindDeepLinks(container);
}

export async function renderReceiptForm(container) {
  const customers = await localDB.getAll('customers');
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">New Receipt</div><div class="page-subtitle">Record money collected from a customer</div></div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row">
        <div class="field"><label>Customer</label><div id="customer-mount"></div></div>
        <div class="field"><label>Date</label><input id="f-date" type="date" value="${todayISO()}" /></div>
        <div class="field"><label>Payment Mode</label>
          <select id="f-mode">${['Cash','Bank','UPI','Card','Cheque'].map((m) => `<option>${m}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row cols-1">
        <div class="field"><label>Narration</label><input id="f-narration" placeholder="Optional note" /></div>
      </div>
    </div>
    <div class="card" id="invoice-alloc-card" style="margin-bottom:14px; display:none">
      <div class="section-title">Apply to Outstanding Invoices</div>
      <table class="data-table">
        <thead><tr><th>Invoice #</th><th>Date</th><th class="num">Balance</th><th class="num" style="width:140px">Apply Amount</th></tr></thead>
        <tbody id="alloc-body"></tbody>
      </table>
    </div>
    <div class="card">
      <div class="totals-panel" style="margin-top:0">
        <div class="totals-box">
          <div class="row"><span>Applied to Invoices</span><span class="num" id="t-applied">0.00</span></div>
          <div class="row"><span>Unallocated (Advance)</span><span class="num" id="t-advance">0.00</span></div>
          <div class="row grand"><span>Total Amount Received</span><span><input id="f-total" type="number" value="0" style="width:140px;text-align:right;font-weight:700" /></span></div>
        </div>
      </div>
    </div>
    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <button class="btn btn-primary" id="save-receipt">Save Receipt</button>
    </div>
  `;

  let openInvoices = [];
  const allocations = {}; // invoiceId -> amount

  await renderSelectWithAdd(container.querySelector('#customer-mount'), {
    id: 'f-customer',
    options: customers.map((c) => ({ id: c.id, name: c.name })),
    storeName: 'customers',
    placeholder: 'Select customer…',
    addLabel: 'Add New Customer',
    fields: [['name', 'Customer Name', 'text', true], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text']],
    onChange: (customerId) => loadInvoicesFor(customerId)
  });

  async function loadInvoicesFor(customerId) {
    const allocCard = container.querySelector('#invoice-alloc-card');
    const body = container.querySelector('#alloc-body');
    Object.keys(allocations).forEach((k) => delete allocations[k]);
    if (!customerId) { allocCard.style.display = 'none'; recalc(); return; }

    const invoices = await localDB.getAll('invoices');
    openInvoices = invoices.filter((i) => i.customerId === customerId && i.status !== 'Draft' && (i.grandTotal - i.amountReceived) > 0.005)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (!openInvoices.length) { allocCard.style.display = 'none'; recalc(); return; }
    allocCard.style.display = '';
    body.innerHTML = openInvoices.map((inv) => {
      const balance = round2(inv.grandTotal - inv.amountReceived);
      return `<tr data-id="${inv.id}"><td>${inv.invoiceNo}</td><td>${fmtDate(inv.date)}</td><td class="num">${fmtMoney(balance)}</td>
        <td><input class="alloc-input" type="number" value="0" max="${balance}" style="width:120px;text-align:right" /></td></tr>`;
    }).join('');
    body.querySelectorAll('tr').forEach((tr) => {
      const invId = tr.dataset.id;
      tr.querySelector('.alloc-input').addEventListener('input', (e) => {
        allocations[invId] = Number(e.target.value) || 0;
        recalc();
      });
    });
    recalc();
  }

  function recalc() {
    const applied = round2(Object.values(allocations).reduce((s, v) => s + v, 0));
    const total = Number(container.querySelector('#f-total').value) || 0;
    const advance = round2(Math.max(0, total - applied));
    container.querySelector('#t-applied').textContent = fmtMoney(applied);
    container.querySelector('#t-advance').textContent = fmtMoney(advance);
    return { applied, advance, total };
  }

  container.querySelector('#f-total').addEventListener('input', recalc);
  container.querySelector('#back-to-list').addEventListener('click', () => renderReceiptList(container));

  container.querySelector('#save-receipt').addEventListener('click', async () => {
    const customerId = container.querySelector('#customer-mount select')?.value;
    if (!customerId) { toast('Please select a customer', 'error'); return; }
    const customer = await localDB.get('customers', customerId);
    const { applied, advance, total } = recalc();
    if (total <= 0) { toast('Enter an amount received', 'error'); return; }
    if (applied > total + 0.005) { toast('Applied amount exceeds total received', 'error'); return; }

    const receiptNo = await nextNumber('Receipt');
    const receipt = await localDB.put('receipts', {
      receiptNo, date: container.querySelector('#f-date').value,
      customerId, customerName: customer.name,
      paymentMode: container.querySelector('#f-mode').value,
      narration: container.querySelector('#f-narration').value,
      amount: total, advanceAmount: advance,
      allocations: { ...allocations }
    });

    for (const [invId, amt] of Object.entries(allocations)) {
      if (amt <= 0) continue;
      const inv = await localDB.get('invoices', invId);
      inv.amountReceived = round2((inv.amountReceived || 0) + amt);
      await localDB.put('invoices', inv);
    }

    const [debtors, cash, bank] = await Promise.all([systemLedger('debtorsControl'), systemLedger('cash'), systemLedger('bank')]);
    const receiptLedger = receipt.paymentMode === 'Cash' ? cash : bank;
    if (debtors && receiptLedger) {
      await postJournal({
        date: receipt.date,
        narration: `Receipt ${receiptNo} — ${customer.name}`,
        voucherType: 'Receipt', refId: receipt.id,
        lines: [
          { ledgerId: receiptLedger.id, debit: total },
          { ledgerId: debtors.id, credit: total }
        ]
      });
    }

    toast(`Receipt ${receiptNo} saved`, 'success');
    renderReceiptList(container);
  });
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function printReceipt(receiptId) {
  const r = await localDB.get('receipts', receiptId);
  if (!r) return;
  await printDocument({
    docType: '💰 Payment Receipt',
    docNumber: r.receiptNo,
    date: r.date,
    meta: [['Received From', r.customerName], ['Payment Mode', r.paymentMode]],
    bodyHtml: `
      ${r.narration ? `<div style="margin-bottom:10px">📝 ${r.narration}</div>` : ''}
      <div class="totals">
        <div><span>Applied to Invoices</span><span>${fmtMoney(r.amount - r.advanceAmount)}</span></div>
        <div><span>Advance (Unapplied)</span><span>${fmtMoney(r.advanceAmount)}</span></div>
        <div><b>Total Received</b><b>${fmtMoney(r.amount)}</b></div>
      </div>`
  });
}

async function shareReceipt(receiptId) {
  const r = await localDB.get('receipts', receiptId);
  if (!r) return;
  await shareText(`Receipt ${r.receiptNo}`, `Receipt ${r.receiptNo}\nFrom: ${r.customerName}\nDate: ${fmtDate(r.date)}\nAmount: ${fmtMoney(r.amount)}\nMode: ${r.paymentMode}`);
}
