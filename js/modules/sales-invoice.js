import { localDB } from '../db/indexeddb.js';
import { postJournal, reverseJournalByRef } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, uid, bindDeepLinks, renderSelectWithAdd, printDocument, shareText } from '../app-utils.js';

export async function renderSalesInvoiceList(container) {
  const invoices = (await localDB.getAll('invoices')).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">Sales Invoices</div>
        <div class="page-subtitle">${invoices.length} invoice${invoices.length === 1 ? '' : 's'}</div>
      </div>
      <button class="btn btn-primary" id="new-invoice">+ New Invoice</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Invoice #</th><th>Date</th><th>Customer</th><th class="num">Grand Total</th><th class="num">Balance</th><th>Status</th><th style="width:130px"></th></tr></thead>
        <tbody>
          ${invoices.length ? invoices.map(rowHtml).join('') : `<tr><td colspan="7"><div class="empty-state"><div class="icon">🧾</div>No invoices yet. Create your first one.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-invoice').addEventListener('click', () => renderInvoiceForm(container));
  container.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); renderInvoiceForm(container, b.dataset.open); }));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printInvoice(b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); shareInvoice(b.dataset.share); }));
  bindDeepLinks(container);
}

function rowHtml(inv) {
  const balance = (inv.grandTotal || 0) - (inv.amountReceived || 0);
  const badge = inv.status === 'Draft' ? 'badge-slate' : balance <= 0.005 ? 'badge-green' : 'badge-amber';
  return `<tr class="clickable-row" data-open="${inv.id}">
    <td>${inv.invoiceNo}</td><td>${fmtDate(inv.date)}</td>
    <td><a class="link-deep" data-route-link="customer/${inv.customerId}">${inv.customerName}</a></td>
    <td class="num">${fmtMoney(inv.grandTotal)}</td><td class="num">${fmtMoney(balance)}</td>
    <td><span class="badge ${badge}">${inv.status}</span></td>
    <td>
      <button class="btn btn-ghost btn-sm" data-open="${inv.id}">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" data-print="${inv.id}">🖨 Print</button>
      <button class="btn btn-ghost btn-sm" data-share="${inv.id}">📤 Share</button>
    </td>
  </tr>`;
}

export async function renderInvoiceForm(container, invoiceId) {
  const existing = invoiceId ? await localDB.get('invoices', invoiceId) : null;
  const [customers, items, costCentres, salesmen, jobs, allLedgers] = await Promise.all([
    localDB.getAll('customers'), localDB.getAll('items'), localDB.getAll('costCentres'),
    localDB.getAll('salesmen'), localDB.getAll('jobs'), localDB.getAll('ledgers')
  ]);
  const incomeLedgers = allLedgers.filter((l) => l.group === 'Income');
  let invoiceType = existing?.invoiceType || 'goods';

  const lines = existing ? structuredClone(existing.lines) : [blankLine()];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">${existing ? 'Edit Invoice ' + existing.invoiceNo : 'New Sales Invoice'}</div>
        <div class="page-subtitle">${existing ? existing.status : 'Draft until saved'}</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn" id="back-to-list">← Back</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="tag-filter no-print" id="invoice-type-toggle" style="margin-bottom:14px">
        <button data-type="goods" class="${invoiceType === 'goods' ? 'active' : ''}">📦 Goods Invoice</button>
        <button data-type="service" class="${invoiceType === 'service' ? 'active' : ''}">🛎️ Service Invoice</button>
      </div>
      <div class="form-row">
        <div class="field"><label>Customer</label>
          <div id="customer-mount"></div>
        </div>
        <div class="field"><label>Invoice Date</label><input id="f-date" type="date" value="${existing?.date || todayISO()}" /></div>
        <div class="field"><label>Job Number</label>
          <select id="f-job"><option value="">—</option>${jobs.map((j) => `<option value="${j.id}" ${existing?.jobId === j.id ? 'selected' : ''}>${j.name}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="field"><label>Cost Centre</label>
          <select id="f-cost-centre"><option value="">—</option>${costCentres.map((c) => `<option value="${c.id}" ${existing?.costCentreId === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Salesman</label>
          <select id="f-salesman"><option value="">—</option>${salesmen.map((s) => `<option value="${s.id}" ${existing?.salesmanId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Payment Mode</label>
          <select id="f-payment-mode">
            ${['Credit','Cash','Bank','UPI','Card','Cheque'].map((m) => `<option ${existing?.paymentMode === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="section-title" id="lines-section-title">Items</div>
      <div class="item-table-wrap">
        <table class="data-table item-table">
          <thead><tr id="line-table-head">
            <th style="min-width:180px">Item</th><th>Qty</th><th>Rate</th><th>Disc %</th><th>Tax %</th><th class="num">Amount</th><th></th>
          </tr></thead>
          <tbody id="line-body"></tbody>
        </table>
      </div>
      <button class="btn btn-ghost btn-sm" id="add-line" style="margin-top:8px">+ Add Line</button>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">Payment Received</div>
        <div class="form-row cols-2">
          <div class="field"><label>Advance / Amount Received</label><input id="f-received" type="number" value="${existing?.amountReceived || 0}" /></div>
          <div class="field"><label>Status</label>
            <select id="f-status">
              ${['Draft','Confirmed','Paid'].map((s) => `<option ${existing ? (existing.status === s ? 'selected' : '') : (s === 'Confirmed' ? 'selected' : '')}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="totals-panel" style="margin-top:0">
          <div class="totals-box">
            <div class="row"><span>Subtotal</span><span class="num" id="t-subtotal">0.00</span></div>
            <div class="row"><span>Additional Discount</span><span><input id="f-add-discount" type="number" value="${existing?.additionalDiscount || 0}" style="width:90px;text-align:right" /></span></div>
            <div class="row"><span>Freight</span><span><input id="f-freight" type="number" value="${existing?.freight || 0}" style="width:90px;text-align:right" /></span></div>
            <div class="row"><span>Tax Total</span><span class="num" id="t-tax">0.00</span></div>
            <div class="row grand"><span>Grand Total</span><span class="num" id="t-grand">0.00</span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <div style="display:flex;gap:8px">
        <button class="btn" id="save-draft">Save as Draft</button>
        <button class="btn btn-primary" id="save-post">Save &amp; Post</button>
      </div>
    </div>
  `;

  await renderSelectWithAdd(container.querySelector('#customer-mount'), {
    id: 'f-customer',
    options: customers.map((c) => ({ id: c.id, name: c.name })),
    selected: existing?.customerId,
    storeName: 'customers',
    placeholder: 'Select customer…',
    addLabel: 'Add New Customer',
    fields: [['name', 'Customer Name', 'text', true], ['contactPerson', 'Contact Person', 'text'], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text'], ['gstin', 'GST/VAT Number', 'text'], ['creditLimit', 'Credit Limit', 'number']]
  });

  const lineBody = container.querySelector('#line-body');
  const itemOptions = items.map((it) => `<option value="${it.id}" data-rate="${it.sellingPrice || 0}" data-tax="${it.defaultTaxPct || 0}">${it.name}</option>`).join('');
  const ledgerOptions = incomeLedgers.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');

  function updateLinesChrome() {
    container.querySelector('#lines-section-title').textContent = invoiceType === 'service' ? 'Services' : 'Items';
    container.querySelector('#add-line').textContent = invoiceType === 'service' ? '+ Add Service' : '+ Add Item';
    container.querySelector('#line-table-head').innerHTML = invoiceType === 'service'
      ? `<th style="min-width:160px">Service / Income Ledger</th><th style="min-width:140px">Description</th><th>Qty</th><th>Rate</th><th>Tax %</th><th class="num">Amount</th><th></th>`
      : `<th style="min-width:180px">Item</th><th>Qty</th><th>Rate</th><th>Disc %</th><th>Tax %</th><th class="num">Amount</th><th></th>`;
  }

  function renderLines() {
    if (invoiceType === 'service') {
      lineBody.innerHTML = lines.map((l, idx) => `
        <tr data-idx="${idx}">
          <td><select class="l-item"><option value="">Select…</option>${ledgerOptions.replace(`value="${l.itemId}"`, `value="${l.itemId}" selected`)}</select></td>
          <td><input class="l-desc" value="${l.description || ''}" placeholder="Optional detail" /></td>
          <td><input class="l-qty" type="number" value="${l.qty}" style="width:60px" /></td>
          <td><input class="l-rate" type="number" value="${l.rate}" style="width:90px" /></td>
          <td><input class="l-tax" type="number" value="${l.taxPct}" style="width:70px" /></td>
          <td class="num l-amount">${fmtMoney(lineAmount(l))}</td>
          <td><button class="btn btn-ghost btn-sm l-remove">✕</button></td>
        </tr>`).join('');
    } else {
      lineBody.innerHTML = lines.map((l, idx) => `
        <tr data-idx="${idx}">
          <td><select class="l-item"><option value="">Select…</option>${itemOptions.replace(`value="${l.itemId}"`, `value="${l.itemId}" selected`)}</select></td>
          <td><input class="l-qty" type="number" value="${l.qty}" style="width:70px" /></td>
          <td><input class="l-rate" type="number" value="${l.rate}" style="width:90px" /></td>
          <td><input class="l-disc" type="number" value="${l.discountPct}" style="width:70px" /></td>
          <td><input class="l-tax" type="number" value="${l.taxPct}" style="width:70px" /></td>
          <td class="num l-amount">${fmtMoney(lineAmount(l))}</td>
          <td><button class="btn btn-ghost btn-sm l-remove">✕</button></td>
        </tr>`).join('');
    }

    lineBody.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.idx);
      tr.querySelector('.l-item').addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        lines[idx].itemId = opt.value;
        lines[idx].itemName = opt.textContent;
        if (invoiceType === 'goods') {
          if (opt.dataset.rate) lines[idx].rate = Number(opt.dataset.rate);
          if (opt.dataset.tax) lines[idx].taxPct = Number(opt.dataset.tax);
        }
        renderLines(); recalcTotals();
      });
      tr.querySelector('.l-desc')?.addEventListener('input', (e) => { lines[idx].description = e.target.value; });
      tr.querySelector('.l-qty').addEventListener('input', (e) => { lines[idx].qty = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-rate').addEventListener('input', (e) => { lines[idx].rate = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-disc')?.addEventListener('input', (e) => { lines[idx].discountPct = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-tax').addEventListener('input', (e) => { lines[idx].taxPct = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-remove').addEventListener('click', () => { lines.splice(idx, 1); if (!lines.length) lines.push(blankLine()); renderLines(); recalcTotals(); });
    });
  }

  function recalcRow(tr, idx) {
    tr.querySelector('.l-amount').textContent = fmtMoney(lineAmount(lines[idx]));
    recalcTotals();
  }

  function recalcTotals() {
    const subtotal = lines.reduce((s, l) => s + lineBase(l), 0);
    const taxTotal = lines.reduce((s, l) => s + lineTax(l), 0);
    const addDiscount = Number(container.querySelector('#f-add-discount').value) || 0;
    const freight = Number(container.querySelector('#f-freight').value) || 0;
    const grand = round2(subtotal + taxTotal - addDiscount + freight);
    container.querySelector('#t-subtotal').textContent = fmtMoney(subtotal);
    container.querySelector('#t-tax').textContent = fmtMoney(taxTotal);
    container.querySelector('#t-grand').textContent = fmtMoney(grand);
    return { subtotal, taxTotal, addDiscount, freight, grand };
  }

  updateLinesChrome();
  renderLines(); recalcTotals();

  container.querySelectorAll('#invoice-type-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.type === invoiceType) return;
      invoiceType = btn.dataset.type;
      container.querySelectorAll('#invoice-type-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
      lines.length = 0;
      lines.push(blankLine());
      updateLinesChrome();
      renderLines(); recalcTotals();
    });
  });

  container.querySelector('#add-line').addEventListener('click', () => { lines.push(blankLine()); renderLines(); recalcTotals(); });
  container.querySelector('#f-add-discount').addEventListener('input', recalcTotals);
  container.querySelector('#f-freight').addEventListener('input', recalcTotals);
  container.querySelector('#back-to-list').addEventListener('click', () => renderSalesInvoiceList(container));

  container.querySelector('#save-draft').addEventListener('click', () => saveInvoice('Draft'));
  container.querySelector('#save-post').addEventListener('click', () => saveInvoice(container.querySelector('#f-status').value || 'Confirmed'));

  async function saveInvoice(status) {
    const customerSel = container.querySelector('#customer-mount select');
    const customerId = customerSel?.value;
    if (!customerId) { toast('Please select a customer', 'error'); return; }
    if (!lines.some((l) => l.itemId)) { toast(invoiceType === 'service' ? 'Add at least one service' : 'Add at least one item', 'error'); return; }

    const customer = customers.find((c) => c.id === customerId);
    const totals = recalcTotals();
    const invoiceNo = existing?.invoiceNo || await nextNumber('SalesInvoice');

    const record = {
      id: existing?.id,
      invoiceNo,
      invoiceType,
      date: container.querySelector('#f-date').value,
      customerId, customerName: customer.name,
      costCentreId: container.querySelector('#f-cost-centre').value || null,
      salesmanId: container.querySelector('#f-salesman').value || null,
      jobId: container.querySelector('#f-job').value || null,
      paymentMode: container.querySelector('#f-payment-mode').value,
      lines: lines.filter((l) => l.itemId),
      subtotal: round2(totals.subtotal),
      additionalDiscount: round2(totals.addDiscount),
      freight: round2(totals.freight),
      taxTotal: round2(totals.taxTotal),
      grandTotal: round2(totals.grand),
      amountReceived: Number(container.querySelector('#f-received').value) || 0,
      status
    };

    await localDB.put('invoices', record);

    // Reverse any prior posting for this invoice before re-posting (handles edits).
    await reverseJournalByRef(record.id).catch(() => null);

    if (status !== 'Draft') {
      await postInvoiceToLedger(record);
      if (invoiceType === 'goods') await adjustInventory(record);
    }

    toast(`Invoice ${invoiceNo} saved${status !== 'Draft' ? ' and posted' : ''}`, 'success');
    renderSalesInvoiceList(container);
  }
}

export async function postInvoiceToLedger(inv) {
  const [debtors, sales, outputTax, cash, bank, roundOff, discountLedger] = await Promise.all([
    systemLedger('debtorsControl'), systemLedger('sales'), systemLedger('outputTax'),
    systemLedger('cash'), systemLedger('bank'), systemLedger('roundOff'), systemLedger('salesDiscount')
  ]);
  if (!debtors) throw new Error('Chart of Accounts is missing the Accounts Receivable ledger.');
  if (inv.invoiceType !== 'service' && !sales) throw new Error('Chart of Accounts is missing the Sales ledger.');

  const receiptLedger = inv.paymentMode === 'Cash' ? cash : inv.paymentMode === 'Bank' || inv.paymentMode === 'UPI' || inv.paymentMode === 'Card' || inv.paymentMode === 'Cheque' ? bank : null;
  const received = inv.amountReceived || 0;
  const onCredit = round2(inv.grandTotal - received);

  const lines = [];
  // Debit side: cash/bank for what's received now, debtors for the balance outstanding.
  if (received > 0 && receiptLedger) lines.push({ ledgerId: receiptLedger.id, debit: received, costCentreId: inv.costCentreId, jobId: inv.jobId, salesmanId: inv.salesmanId });
  if (onCredit > 0.005) lines.push({ ledgerId: debtors.id, debit: onCredit, costCentreId: inv.costCentreId, jobId: inv.jobId, salesmanId: inv.salesmanId });

  // Credit side: for goods invoices, one lump Sales credit; for service invoices, each line's own income ledger.
  if (inv.invoiceType === 'service') {
    const byLedger = new Map();
    inv.lines.forEach((l) => {
      const base = lineBase(l);
      byLedger.set(l.itemId, (byLedger.get(l.itemId) || 0) + base);
    });
    byLedger.forEach((amount, ledgerId) => {
      lines.push({ ledgerId, credit: round2(amount), costCentreId: inv.costCentreId, jobId: inv.jobId, salesmanId: inv.salesmanId });
    });
  } else {
    lines.push({ ledgerId: sales.id, credit: inv.subtotal, costCentreId: inv.costCentreId, jobId: inv.jobId, salesmanId: inv.salesmanId });
  }
  if (inv.taxTotal > 0 && outputTax) lines.push({ ledgerId: outputTax.id, credit: inv.taxTotal });
  if (inv.additionalDiscount > 0 && discountLedger) lines.push({ ledgerId: discountLedger.id, debit: inv.additionalDiscount });

  await postJournal({
    date: inv.date,
    narration: `${inv.invoiceType === 'service' ? 'Service Invoice' : 'Sales Invoice'} ${inv.invoiceNo} — ${inv.customerName}`,
    voucherType: 'SalesInvoice',
    refId: inv.id,
    lines
  });
}

export async function adjustInventory(inv) {
  for (const l of inv.lines) {
    const item = await localDB.get('items', l.itemId);
    if (!item) continue;
    const already = item.__lastPostedQty?.[inv.id] || 0;
    const delta = l.qty - already;
    item.openingStock = round2((item.openingStock || 0) - delta);
    item.__lastPostedQty = { ...(item.__lastPostedQty || {}), [inv.id]: l.qty };
    await localDB.put('items', item);
  }
}

function blankLine() { return { itemId: '', itemName: '', qty: 1, rate: 0, discountPct: 0, taxPct: 0 }; }
function lineBase(l) { const gross = (l.qty || 0) * (l.rate || 0); return round2(gross - gross * (l.discountPct || 0) / 100); }
function lineTax(l) { return round2(lineBase(l) * (l.taxPct || 0) / 100); }
function lineAmount(l) { return round2(lineBase(l) + lineTax(l)); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function shareInvoice(invoiceId) {
  const inv = await localDB.get('invoices', invoiceId);
  if (!inv) return;
  const balance = inv.grandTotal - inv.amountReceived;
  const text = `Invoice ${inv.invoiceNo}\nCustomer: ${inv.customerName}\nDate: ${fmtDate(inv.date)}\nGrand Total: ${fmtMoney(inv.grandTotal)}\nBalance Due: ${fmtMoney(balance)}`;
  await shareText(`Invoice ${inv.invoiceNo}`, text);
}

async function printInvoice(invoiceId) {
  const inv = await localDB.get('invoices', invoiceId);
  if (!inv) return;
  const balance = inv.grandTotal - inv.amountReceived;
  const hasTax = inv.taxTotal > 0;
  const hasDiscount = inv.additionalDiscount > 0;
  const hasFreight = inv.freight > 0;
  const isService = inv.invoiceType === 'service';

  await printDocument({
    docType: isService ? '🛎️ Service Invoice' : '🧾 Tax Invoice',
    docNumber: inv.invoiceNo,
    date: inv.date,
    meta: [['Customer', inv.customerName], ['Status', inv.status]],
    bodyHtml: `
      <table><thead><tr>
        <th>${isService ? 'Service' : 'Item'}</th>${isService ? '<th>Description</th>' : ''}<th>Qty</th><th>Rate</th>${!isService ? '<th>Disc %</th>' : ''}${hasTax ? '<th>Tax %</th>' : ''}<th class="num">Amount</th>
      </tr></thead>
      <tbody>${inv.lines.map((l) => `<tr><td>${l.itemName}</td>${isService ? `<td>${l.description || ''}</td>` : ''}<td>${l.qty}</td><td>${fmtMoney(l.rate)}</td>${!isService ? `<td>${l.discountPct}%</td>` : ''}${hasTax ? `<td>${l.taxPct}%</td>` : ''}<td class="num">${fmtMoney(lineAmount(l))}</td></tr>`).join('')}</tbody></table>
      <div class="totals">
        <div><span>Subtotal</span><span>${fmtMoney(inv.subtotal)}</span></div>
        ${hasDiscount ? `<div><span>Discount</span><span>${fmtMoney(inv.additionalDiscount)}</span></div>` : ''}
        ${hasFreight ? `<div><span>Freight</span><span>${fmtMoney(inv.freight)}</span></div>` : ''}
        ${hasTax ? `<div><span>Tax</span><span>${fmtMoney(inv.taxTotal)}</span></div>` : ''}
        <div><b>Grand Total</b><b>${fmtMoney(inv.grandTotal)}</b></div>
        <div><span>Received</span><span>${fmtMoney(inv.amountReceived)}</span></div>
        <div><b>Balance Due</b><b>${fmtMoney(balance)}</b></div>
      </div>
      <div style="text-align:right;margin-top:10px">
        <span class="status-pill-print ${balance > 0.005 ? 'due' : 'paid'}">${balance > 0.005 ? '⏳ PAYMENT DUE' : '✅ PAID IN FULL'}</span>
      </div>`
  });
}
