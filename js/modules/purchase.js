import { localDB } from '../db/indexeddb.js';
import { postJournal, reverseJournalByRef } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, renderSelectWithAdd, printDocument, shareText } from '../app-utils.js';

export async function renderPurchaseList(container) {
  const purchases = (await localDB.getAll('purchases')).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">Purchase Bills</div>
        <div class="page-subtitle">${purchases.length} bill${purchases.length === 1 ? '' : 's'}</div>
      </div>
      <button class="btn btn-blue" id="new-purchase">+ New Bill Entry</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Bill #</th><th>Date</th><th>Supplier</th><th>Type</th><th class="num">Grand Total</th><th class="num">Balance</th><th>Status</th><th style="width:110px"></th></tr></thead>
        <tbody>
          ${purchases.length ? purchases.map(purchaseRowHtml).join('') : `<tr><td colspan="8"><div class="empty-state"><div class="icon">📥</div>No purchase bills yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-purchase').addEventListener('click', () => renderPurchaseForm(container));
  container.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); renderPurchaseForm(container, b.dataset.open); }));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printPurchase(b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); sharePurchase(b.dataset.share); }));
  bindDeepLinks(container);
}

function purchaseRowHtml(p) {
  const balance = (p.grandTotal || 0) - (p.amountPaid || 0);
  const badge = p.status === 'Draft' ? 'badge-slate' : balance <= 0.005 ? 'badge-green' : 'badge-amber';
  return `<tr class="clickable-row" data-open="${p.id}">
    <td>${p.billNo}</td><td>${fmtDate(p.date)}</td>
    <td><a class="link-deep" data-route-link="supplier/${p.supplierId}">${p.supplierName}</a></td>
    <td>${p.isReturn ? '<span class="badge badge-red">Return</span>' : '<span class="badge badge-slate">Bill</span>'}</td>
    <td class="num">${fmtMoney(p.grandTotal)}</td><td class="num">${fmtMoney(balance)}</td>
    <td><span class="badge ${badge}">${p.status}</span></td>
    <td>
      <button class="btn btn-ghost btn-sm" data-open="${p.id}">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" data-print="${p.id}">🖨</button>
      <button class="btn btn-ghost btn-sm" data-share="${p.id}">📤</button>
    </td>
  </tr>`;
}

export async function renderPurchaseForm(container, purchaseId) {
  const existing = purchaseId ? await localDB.get('purchases', purchaseId) : null;
  const [suppliers, items, costCentres, jobs] = await Promise.all([
    localDB.getAll('suppliers'), localDB.getAll('items'), localDB.getAll('costCentres'), localDB.getAll('jobs')
  ]);

  const lines = existing ? structuredClone(existing.lines) : [blankLine()];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">${existing ? 'Edit Bill ' + existing.billNo : 'New Purchase Bill Entry'}</div>
        <div class="page-subtitle">${existing ? existing.status : 'Draft until saved'}</div>
      </div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="form-row">
        <div class="field"><label>Supplier</label><div id="supplier-mount"></div></div>
        <div class="field"><label>Bill Date</label><input id="f-date" type="date" value="${existing?.date || todayISO()}" /></div>
        <div class="field"><label>Supplier Bill Ref #</label><input id="f-ref" value="${existing?.supplierRef || ''}" placeholder="Supplier's own invoice number" /></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Cost Centre</label>
          <select id="f-cost-centre"><option value="">—</option>${costCentres.map((c) => `<option value="${c.id}" ${existing?.costCentreId === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Job</label>
          <select id="f-job"><option value="">—</option>${jobs.map((j) => `<option value="${j.id}" ${existing?.jobId === j.id ? 'selected' : ''}>${j.name}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Transaction Type</label>
          <select id="f-type">
            ${['Local Purchase', 'Import', 'Interstate', 'Intrastate'].map((t) => `<option ${existing?.transactionType === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row cols-2">
        <div class="field"><label>Payment Mode</label>
          <select id="f-payment-mode">${['Credit','Cash','Bank','UPI','Card','Cheque'].map((m) => `<option ${existing?.paymentMode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </div>
        <div class="field" style="display:flex;align-items:flex-end;gap:8px">
          <label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;color:var(--ink-900)">
            <input type="checkbox" id="f-is-return" ${existing?.isReturn ? 'checked' : ''} style="width:auto" /> This is a Purchase Return
          </label>
        </div>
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

    <div class="grid grid-2">
      <div class="card">
        <div class="section-title">Payment Made</div>
        <div class="form-row cols-2">
          <div class="field"><label>Amount Paid</label><input id="f-paid" type="number" value="${existing?.amountPaid || 0}" /></div>
          <div class="field"><label>Status</label>
            <select id="f-status">${['Draft','Confirmed','Paid'].map((s) => `<option ${existing ? (existing.status === s ? 'selected' : '') : (s === 'Confirmed' ? 'selected' : '')}>${s}</option>`).join('')}</select>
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

  await renderSelectWithAdd(container.querySelector('#supplier-mount'), {
    id: 'f-supplier',
    options: suppliers.map((s) => ({ id: s.id, name: s.name })),
    selected: existing?.supplierId,
    storeName: 'suppliers',
    placeholder: 'Select supplier…',
    addLabel: 'Add New Supplier',
    fields: [['name', 'Supplier Name', 'text', true], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text'], ['gstin', 'GST/VAT Number', 'text']]
  });

  const lineBody = container.querySelector('#line-body');
  const itemOptions = items.map((it) => `<option value="${it.id}" data-rate="${it.costPrice || 0}" data-tax="${it.defaultTaxPct || 0}">${it.name}</option>`).join('');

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
        lines[idx].itemId = opt.value;
        lines[idx].itemName = opt.textContent;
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
    const addDiscount = Number(container.querySelector('#f-add-discount').value) || 0;
    const freight = Number(container.querySelector('#f-freight').value) || 0;
    const grand = round2(subtotal + taxTotal - addDiscount + freight);
    container.querySelector('#t-subtotal').textContent = fmtMoney(subtotal);
    container.querySelector('#t-tax').textContent = fmtMoney(taxTotal);
    container.querySelector('#t-grand').textContent = fmtMoney(grand);
    return { subtotal, taxTotal, addDiscount, freight, grand };
  }
  renderLines(); recalcTotals();

  container.querySelector('#add-line').addEventListener('click', () => { lines.push(blankLine()); renderLines(); recalcTotals(); });
  container.querySelector('#f-add-discount').addEventListener('input', recalcTotals);
  container.querySelector('#f-freight').addEventListener('input', recalcTotals);
  container.querySelector('#back-to-list').addEventListener('click', () => renderPurchaseList(container));
  container.querySelector('#save-draft').addEventListener('click', () => savePurchase('Draft'));
  container.querySelector('#save-post').addEventListener('click', () => savePurchase(container.querySelector('#f-status').value || 'Confirmed'));

  async function savePurchase(status) {
    const supplierSelect = container.querySelector('#supplier-mount select');
    const supplierId = supplierSelect?.value;
    if (!supplierId) { toast('Please select a supplier', 'error'); return; }
    if (!lines.some((l) => l.itemId)) { toast('Add at least one item', 'error'); return; }

    const supplier = await localDB.get('suppliers', supplierId);
    const totals = recalcTotals();
    const billNo = existing?.billNo || await nextNumber('Purchase');

    const record = {
      id: existing?.id, billNo,
      date: container.querySelector('#f-date').value,
      supplierRef: container.querySelector('#f-ref').value,
      supplierId, supplierName: supplier.name,
      costCentreId: container.querySelector('#f-cost-centre').value || null,
      jobId: container.querySelector('#f-job').value || null,
      transactionType: container.querySelector('#f-type').value,
      paymentMode: container.querySelector('#f-payment-mode').value,
      isReturn: container.querySelector('#f-is-return').checked,
      lines: lines.filter((l) => l.itemId),
      subtotal: round2(totals.subtotal), additionalDiscount: round2(totals.addDiscount),
      freight: round2(totals.freight), taxTotal: round2(totals.taxTotal), grandTotal: round2(totals.grand),
      amountPaid: Number(container.querySelector('#f-paid').value) || 0,
      status
    };

    await localDB.put('purchases', record);
    await reverseJournalByRef(record.id).catch(() => null);
    if (status !== 'Draft') {
      await postPurchaseToLedger(record);
      await adjustInventoryForPurchase(record);
    }
    toast(`Bill ${billNo} saved${status !== 'Draft' ? ' and posted' : ''}`, 'success');
    renderPurchaseList(container);
  }
}

export async function postPurchaseToLedger(p) {
  const [creditors, purchasesL, inputTax, cash, bank, freightL, purchaseDiscount] = await Promise.all([
    systemLedger('creditorsControl'), systemLedger('purchases'), systemLedger('inputTax'),
    systemLedger('cash'), systemLedger('bank'), systemLedger('freight'), systemLedger('purchaseDiscount')
  ]);
  if (!creditors || !purchasesL) throw new Error('Chart of Accounts is missing Purchases or Accounts Payable ledger.');

  const payLedger = p.paymentMode === 'Cash' ? cash : ['Bank', 'UPI', 'Card', 'Cheque'].includes(p.paymentMode) ? bank : null;
  const paid = p.amountPaid || 0;
  const onCredit = round2(p.grandTotal - paid);
  const flip = p.isReturn; // Purchase Return flips the normal debit/credit sides

  const lines = [];
  lines.push({ ledgerId: purchasesL.id, [flip ? 'credit' : 'debit']: p.subtotal, costCentreId: p.costCentreId, jobId: p.jobId });
  if (p.taxTotal > 0 && inputTax) lines.push({ ledgerId: inputTax.id, [flip ? 'credit' : 'debit']: p.taxTotal });
  if (p.freight > 0 && freightL) lines.push({ ledgerId: freightL.id, [flip ? 'credit' : 'debit']: p.freight });
  if (p.additionalDiscount > 0 && purchaseDiscount) lines.push({ ledgerId: purchaseDiscount.id, [flip ? 'debit' : 'credit']: p.additionalDiscount });

  if (paid > 0 && payLedger) lines.push({ ledgerId: payLedger.id, [flip ? 'debit' : 'credit']: paid });
  if (onCredit > 0.005) lines.push({ ledgerId: creditors.id, [flip ? 'debit' : 'credit']: onCredit });

  await postJournal({
    date: p.date,
    narration: `${p.isReturn ? 'Purchase Return' : 'Purchase Bill'} ${p.billNo} — ${p.supplierName}`,
    voucherType: 'Purchase', refId: p.id, lines
  });
}

export async function adjustInventoryForPurchase(p) {
  for (const l of p.lines) {
    const item = await localDB.get('items', l.itemId);
    if (!item) continue;
    const already = item.__lastPurchaseQty?.[p.id] || 0;
    const sign = p.isReturn ? -1 : 1;
    const delta = sign * (l.qty - already);
    item.openingStock = round2((item.openingStock || 0) + delta);
    item.__lastPurchaseQty = { ...(item.__lastPurchaseQty || {}), [p.id]: l.qty };
    await localDB.put('items', item);
  }
}

function blankLine() { return { itemId: '', itemName: '', qty: 1, rate: 0, discountPct: 0, taxPct: 0 }; }
function lineBase(l) { const gross = (l.qty || 0) * (l.rate || 0); return round2(gross - gross * (l.discountPct || 0) / 100); }
function lineTax(l) { return round2(lineBase(l) * (l.taxPct || 0) / 100); }
function lineAmount(l) { return round2(lineBase(l) + lineTax(l)); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function printPurchase(purchaseId) {
  const p = await localDB.get('purchases', purchaseId);
  if (!p) return;
  const hasTax = p.taxTotal > 0;
  const hasFreight = p.freight > 0;
  await printDocument({
    docType: p.isReturn ? '↩️ Purchase Return' : '📥 Purchase Bill',
    docNumber: p.billNo,
    date: p.date,
    meta: [['Supplier', p.supplierName], ...(p.supplierRef ? [['Supplier Ref', p.supplierRef]] : []), ['Status', p.status]],
    bodyHtml: `
      <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Disc %</th>${hasTax ? '<th>Tax %</th>' : ''}<th class="num">Amount</th></tr></thead>
      <tbody>${p.lines.map((l) => `<tr><td>${l.itemName}</td><td>${l.qty}</td><td>${fmtMoney(l.rate)}</td><td>${l.discountPct}%</td>${hasTax ? `<td>${l.taxPct}%</td>` : ''}<td class="num">${fmtMoney(lineAmount(l))}</td></tr>`).join('')}</tbody></table>
      <div class="totals">
        <div><span>Subtotal</span><span>${fmtMoney(p.subtotal)}</span></div>
        ${hasFreight ? `<div><span>Freight</span><span>${fmtMoney(p.freight)}</span></div>` : ''}
        ${hasTax ? `<div><span>Tax</span><span>${fmtMoney(p.taxTotal)}</span></div>` : ''}
        <div><b>Grand Total</b><b>${fmtMoney(p.grandTotal)}</b></div>
        <div><span>Paid</span><span>${fmtMoney(p.amountPaid)}</span></div>
        <div><b>Balance Due</b><b>${fmtMoney(p.grandTotal - p.amountPaid)}</b></div>
      </div>`
  });
}

async function sharePurchase(purchaseId) {
  const p = await localDB.get('purchases', purchaseId);
  if (!p) return;
  const text = `${p.isReturn ? 'Purchase Return' : 'Purchase Bill'} ${p.billNo}\nSupplier: ${p.supplierName}\nDate: ${fmtDate(p.date)}\nGrand Total: ${fmtMoney(p.grandTotal)}\nBalance Due: ${fmtMoney(p.grandTotal - p.amountPaid)}`;
  await shareText(`Bill ${p.billNo}`, text);
}
