import { localDB } from '../db/indexeddb.js';
import { nextNumber } from '../core/numbering.js';
import { postInvoiceToLedger, adjustInventory } from './sales-invoice.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, renderSelectWithAdd, printDocument, shareText } from '../app-utils.js';

export async function renderQuotationList(container) {
  const quotations = (await localDB.getAll('quotations')).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">Sales Quotations</div><div class="page-subtitle">${quotations.length} quotation${quotations.length === 1 ? '' : 's'}</div></div>
      <button class="btn btn-purple" id="new-quotation">+ New Quotation</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Quotation #</th><th>Date</th><th>Customer</th><th class="num">Grand Total</th><th>Status</th><th>Valid Until</th><th style="width:200px"></th></tr></thead>
        <tbody>
          ${quotations.length ? quotations.map(quotationRowHtml).join('') : `<tr><td colspan="7"><div class="empty-state"><div class="icon">📝</div>No quotations yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-quotation').addEventListener('click', () => renderQuotationForm(container));
  container.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); renderQuotationForm(container, b.dataset.open); }));
  container.querySelectorAll('[data-convert]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); convertToInvoice(container, b.dataset.convert); }));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printQuotation(b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); shareQuotation(b.dataset.share); }));
  bindDeepLinks(container);
}

function quotationRowHtml(q) {
  const statusBadge = { Draft: 'badge-slate', Sent: 'badge-blue', Accepted: 'badge-green', Rejected: 'badge-red', Expired: 'badge-amber', Converted: 'badge-green', Closed: 'badge-slate' }[q.status] || 'badge-slate';
  return `<tr class="clickable-row" data-open="${q.id}">
    <td>${q.quotationNo}</td><td>${fmtDate(q.date)}</td>
    <td><a class="link-deep" data-route-link="customer/${q.customerId}">${q.customerName}</a></td>
    <td class="num">${fmtMoney(q.grandTotal)}</td>
    <td><span class="badge ${statusBadge}">${q.status}</span></td>
    <td>${q.validUntil ? fmtDate(q.validUntil) : '—'}</td>
    <td>
      <button class="btn btn-ghost btn-sm" data-open="${q.id}">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" data-print="${q.id}">🖨</button>
      <button class="btn btn-ghost btn-sm" data-share="${q.id}">📤</button>
      ${q.status !== 'Converted' ? `<button class="btn btn-primary btn-sm" data-convert="${q.id}">➡️ Convert to Invoice</button>` : `<span class="badge badge-slate">✅ Converted</span>`}
    </td>
  </tr>`;
}

export async function renderQuotationForm(container, quotationId) {
  const existing = quotationId ? await localDB.get('quotations', quotationId) : null;
  const [customers, items, salesmen, costCentres, jobs] = await Promise.all([
    localDB.getAll('customers'), localDB.getAll('items'), localDB.getAll('salesmen'), localDB.getAll('costCentres'), localDB.getAll('jobs')
  ]);
  const lines = existing ? structuredClone(existing.lines) : [blankLine()];

  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">${existing ? 'Edit Quotation ' + existing.quotationNo : 'New Sales Quotation'}</div></div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row">
        <div class="field"><label>Customer</label><div id="customer-mount"></div></div>
        <div class="field"><label>Quotation Date</label><input id="f-date" type="date" value="${existing?.date || todayISO()}" /></div>
        <div class="field"><label>Valid Until</label><input id="f-valid" type="date" value="${existing?.validUntil || ''}" /></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Salesman</label><select id="f-salesman"><option value="">—</option>${salesmen.map((s) => `<option value="${s.id}" ${existing?.salesmanId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>
        <div class="field"><label>Cost Centre</label><select id="f-cost-centre"><option value="">—</option>${costCentres.map((c) => `<option value="${c.id}" ${existing?.costCentreId === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div>
        <div class="field"><label>Job</label><select id="f-job"><option value="">—</option>${jobs.map((j) => `<option value="${j.id}" ${existing?.jobId === j.id ? 'selected' : ''}>${j.name}</option>`).join('')}</select></div>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="section-title">Items</div>
      <div class="item-table-wrap">
        <table class="data-table item-table">
          <thead><tr><th style="min-width:180px">Item</th><th>Qty</th><th>Rate</th><th>Disc %</th><th>Tax %</th><th class="num">Amount</th><th></th></tr></thead>
          <tbody id="line-body"></tbody>
        </table>
      </div>
      <button class="btn btn-ghost btn-sm" id="add-line" style="margin-top:8px">+ Add Item</button>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="form-row cols-1">
        <div class="field"><label>Terms &amp; Conditions</label><textarea id="f-terms" rows="2">${existing?.terms || ''}</textarea></div>
        <div class="field"><label>Notes</label><textarea id="f-notes" rows="2">${existing?.notes || ''}</textarea></div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="field"><label>Status</label>
          <select id="f-status">${['Draft','Sent','Accepted','Rejected','Expired','Closed'].map((s) => `<option ${existing?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </div>
      </div>
      <div class="card">
        <div class="totals-panel" style="margin-top:0">
          <div class="totals-box">
            <div class="row"><span>Subtotal</span><span class="num" id="t-subtotal">0.00</span></div>
            <div class="row"><span>Freight</span><span><input id="f-freight" type="number" value="${existing?.freight || 0}" style="width:90px;text-align:right" /></span></div>
            <div class="row"><span>Tax Total</span><span class="num" id="t-tax">0.00</span></div>
            <div class="row grand"><span>Grand Total</span><span class="num" id="t-grand">0.00</span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <button class="btn btn-primary" id="save-quotation">Save Quotation</button>
    </div>
  `;

  await renderSelectWithAdd(container.querySelector('#customer-mount'), {
    id: 'f-customer',
    options: customers.map((c) => ({ id: c.id, name: c.name })),
    selected: existing?.customerId,
    storeName: 'customers',
    placeholder: 'Select customer…',
    addLabel: 'Add New Customer',
    fields: [['name', 'Customer Name', 'text', true], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text']]
  });

  const lineBody = container.querySelector('#line-body');
  const itemOptions = items.map((it) => `<option value="${it.id}" data-rate="${it.sellingPrice || 0}" data-tax="${it.defaultTaxPct || 0}">${it.name}</option>`).join('');

  function renderLines() {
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

    lineBody.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.idx);
      tr.querySelector('.l-item').addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        lines[idx].itemId = opt.value; lines[idx].itemName = opt.textContent;
        if (opt.dataset.rate) lines[idx].rate = Number(opt.dataset.rate);
        if (opt.dataset.tax) lines[idx].taxPct = Number(opt.dataset.tax);
        renderLines(); recalcTotals();
      });
      tr.querySelector('.l-qty').addEventListener('input', (e) => { lines[idx].qty = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-rate').addEventListener('input', (e) => { lines[idx].rate = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-disc').addEventListener('input', (e) => { lines[idx].discountPct = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-tax').addEventListener('input', (e) => { lines[idx].taxPct = Number(e.target.value) || 0; recalcRow(tr, idx); });
      tr.querySelector('.l-remove').addEventListener('click', () => { lines.splice(idx, 1); if (!lines.length) lines.push(blankLine()); renderLines(); recalcTotals(); });
    });
  }
  function recalcRow(tr, idx) { tr.querySelector('.l-amount').textContent = fmtMoney(lineAmount(lines[idx])); recalcTotals(); }
  function recalcTotals() {
    const subtotal = lines.reduce((s, l) => s + lineBase(l), 0);
    const taxTotal = lines.reduce((s, l) => s + lineTax(l), 0);
    const freight = Number(container.querySelector('#f-freight').value) || 0;
    const grand = round2(subtotal + taxTotal + freight);
    container.querySelector('#t-subtotal').textContent = fmtMoney(subtotal);
    container.querySelector('#t-tax').textContent = fmtMoney(taxTotal);
    container.querySelector('#t-grand').textContent = fmtMoney(grand);
    return { subtotal, taxTotal, freight, grand };
  }
  renderLines(); recalcTotals();

  container.querySelector('#add-line').addEventListener('click', () => { lines.push(blankLine()); renderLines(); recalcTotals(); });
  container.querySelector('#f-freight').addEventListener('input', recalcTotals);
  container.querySelector('#back-to-list').addEventListener('click', () => renderQuotationList(container));

  container.querySelector('#save-quotation').addEventListener('click', async () => {
    const customerId = container.querySelector('#customer-mount select')?.value;
    if (!customerId) { toast('Please select a customer', 'error'); return; }
    if (!lines.some((l) => l.itemId)) { toast('Add at least one item', 'error'); return; }

    const customer = customers.find((c) => c.id === customerId) || await localDB.get('customers', customerId);
    const totals = recalcTotals();
    const quotationNo = existing?.quotationNo || await nextNumber('Quotation');

    await localDB.put('quotations', {
      id: existing?.id, quotationNo,
      date: container.querySelector('#f-date').value,
      validUntil: container.querySelector('#f-valid').value,
      customerId, customerName: customer.name,
      salesmanId: container.querySelector('#f-salesman').value || null,
      costCentreId: container.querySelector('#f-cost-centre').value || null,
      jobId: container.querySelector('#f-job').value || null,
      lines: lines.filter((l) => l.itemId),
      subtotal: round2(totals.subtotal), freight: round2(totals.freight), taxTotal: round2(totals.taxTotal), grandTotal: round2(totals.grand),
      terms: container.querySelector('#f-terms').value, notes: container.querySelector('#f-notes').value,
      status: container.querySelector('#f-status').value
    });

    toast(`Quotation ${quotationNo} saved`, 'success');
    renderQuotationList(container);
  });
}

async function convertToInvoice(container, quotationId) {
  const q = await localDB.get('quotations', quotationId);
  if (!q) return;
  if (!confirm(`Convert ${q.quotationNo} into a Sales Invoice?`)) return;

  const invoiceNo = await nextNumber('SalesInvoice');
  const invoice = await localDB.put('invoices', {
    invoiceNo, date: todayISO(),
    customerId: q.customerId, customerName: q.customerName,
    costCentreId: q.costCentreId, salesmanId: q.salesmanId, jobId: q.jobId,
    paymentMode: 'Credit',
    lines: q.lines, subtotal: q.subtotal, additionalDiscount: 0, freight: q.freight, taxTotal: q.taxTotal, grandTotal: q.grandTotal,
    amountReceived: 0, status: 'Confirmed', convertedFromQuotationId: q.id
  });

  await postInvoiceToLedger(invoice);
  await adjustInventory(invoice);

  q.status = 'Converted';
  q.convertedToInvoiceId = invoice.id;
  await localDB.put('quotations', q);

  toast(`Converted to invoice ${invoiceNo}`, 'success');
  renderQuotationList(container);
}

function blankLine() { return { itemId: '', itemName: '', qty: 1, rate: 0, discountPct: 0, taxPct: 0 }; }
function lineBase(l) { const gross = (l.qty || 0) * (l.rate || 0); return round2(gross - gross * (l.discountPct || 0) / 100); }
function lineTax(l) { return round2(lineBase(l) * (l.taxPct || 0) / 100); }
function lineAmount(l) { return round2(lineBase(l) + lineTax(l)); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function printQuotation(quotationId) {
  const q = await localDB.get('quotations', quotationId);
  if (!q) return;
  const hasTax = q.taxTotal > 0;
  const hasFreight = q.freight > 0;
  await printDocument({
    docType: '📝 Sales Quotation',
    docNumber: q.quotationNo,
    date: q.date,
    meta: [['Customer', q.customerName], ['Valid Until', q.validUntil ? fmtDate(q.validUntil) : '—'], ['Status', q.status]],
    bodyHtml: `
      <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Disc %</th>${hasTax ? '<th>Tax %</th>' : ''}<th class="num">Amount</th></tr></thead>
      <tbody>${q.lines.map((l) => `<tr><td>${l.itemName}</td><td>${l.qty}</td><td>${fmtMoney(l.rate)}</td><td>${l.discountPct}%</td>${hasTax ? `<td>${l.taxPct}%</td>` : ''}<td class="num">${fmtMoney(lineAmount(l))}</td></tr>`).join('')}</tbody></table>
      <div class="totals">
        <div><span>Subtotal</span><span>${fmtMoney(q.subtotal)}</span></div>
        ${hasFreight ? `<div><span>Freight</span><span>${fmtMoney(q.freight)}</span></div>` : ''}
        ${hasTax ? `<div><span>Tax</span><span>${fmtMoney(q.taxTotal)}</span></div>` : ''}
        <div><b>Grand Total</b><b>${fmtMoney(q.grandTotal)}</b></div>
      </div>
      ${q.terms ? `<div style="margin-top:16px"><b>📋 Terms & Conditions:</b><br/>${q.terms}</div>` : ''}
      ${q.notes ? `<div style="margin-top:10px"><b>📌 Notes:</b><br/>${q.notes}</div>` : ''}`
  });
}

async function shareQuotation(quotationId) {
  const q = await localDB.get('quotations', quotationId);
  if (!q) return;
  const text = `Quotation ${q.quotationNo}\nCustomer: ${q.customerName}\nDate: ${fmtDate(q.date)}\nGrand Total: ${fmtMoney(q.grandTotal)}${q.validUntil ? `\nValid Until: ${fmtDate(q.validUntil)}` : ''}`;
  await shareText(`Quotation ${q.quotationNo}`, text);
}
