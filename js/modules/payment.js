import { localDB } from '../db/indexeddb.js';
import { postJournal } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, renderSelectWithAdd, printDocument, shareText } from '../app-utils.js';

export async function renderPaymentList(container) {
  const payments = (await localDB.getAll('payments')).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">Payments</div><div class="page-subtitle">${payments.length} payment${payments.length === 1 ? '' : 's'}</div></div>
      <button class="btn btn-amber" id="new-payment">+ New Payment</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Payment #</th><th>Date</th><th>Supplier</th><th>Mode</th><th class="num">Amount</th><th class="num">Advance</th><th>Narration</th><th style="width:90px"></th></tr></thead>
        <tbody>
          ${payments.length ? payments.map((p) => `<tr>
            <td>${p.paymentNo}</td><td>${fmtDate(p.date)}</td>
            <td><a class="link-deep" data-route-link="supplier/${p.supplierId}">${p.supplierName}</a></td>
            <td>${p.paymentMode}</td><td class="num">${fmtMoney(p.amount)}</td>
            <td class="num">${fmtMoney(p.advanceAmount)}</td><td>${p.narration || ''}</td>
            <td><button class="btn btn-ghost btn-sm" data-print="${p.id}">🖨</button><button class="btn btn-ghost btn-sm" data-share="${p.id}">📤</button></td>
          </tr>`).join('') : `<tr><td colspan="8"><div class="empty-state"><div class="icon">💳</div>No payments recorded yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-payment').addEventListener('click', () => renderPaymentForm(container));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printPayment(b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); sharePayment(b.dataset.share); }));
  bindDeepLinks(container);
}

export async function renderPaymentForm(container) {
  const suppliers = await localDB.getAll('suppliers');
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">New Payment</div><div class="page-subtitle">Record money paid to a supplier</div></div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row">
        <div class="field"><label>Supplier</label><div id="supplier-mount"></div></div>
        <div class="field"><label>Date</label><input id="f-date" type="date" value="${todayISO()}" /></div>
        <div class="field"><label>Payment Mode</label>
          <select id="f-mode">${['Cash','Bank','UPI','Card','Cheque'].map((m) => `<option>${m}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row cols-1">
        <div class="field"><label>Narration</label><input id="f-narration" placeholder="Optional note" /></div>
      </div>
    </div>
    <div class="card" id="bill-alloc-card" style="margin-bottom:14px; display:none">
      <div class="section-title">Apply to Outstanding Bills</div>
      <table class="data-table">
        <thead><tr><th>Bill #</th><th>Date</th><th class="num">Balance</th><th class="num" style="width:140px">Apply Amount</th></tr></thead>
        <tbody id="alloc-body"></tbody>
      </table>
    </div>
    <div class="card">
      <div class="totals-panel" style="margin-top:0">
        <div class="totals-box">
          <div class="row"><span>Applied to Bills</span><span class="num" id="t-applied">0.00</span></div>
          <div class="row"><span>Unallocated (Advance)</span><span class="num" id="t-advance">0.00</span></div>
          <div class="row grand"><span>Total Amount Paid</span><span><input id="f-total" type="number" value="0" style="width:140px;text-align:right;font-weight:700" /></span></div>
        </div>
      </div>
    </div>
    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <button class="btn btn-primary" id="save-payment">Save Payment</button>
    </div>
  `;

  let openBills = [];
  const allocations = {};

  await renderSelectWithAdd(container.querySelector('#supplier-mount'), {
    id: 'f-supplier',
    options: suppliers.map((s) => ({ id: s.id, name: s.name })),
    storeName: 'suppliers',
    placeholder: 'Select supplier…',
    addLabel: 'Add New Supplier',
    fields: [['name', 'Supplier Name', 'text', true], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text']],
    onChange: (supplierId) => loadBillsFor(supplierId)
  });

  async function loadBillsFor(supplierId) {
    const allocCard = container.querySelector('#bill-alloc-card');
    const body = container.querySelector('#alloc-body');
    Object.keys(allocations).forEach((k) => delete allocations[k]);
    if (!supplierId) { allocCard.style.display = 'none'; recalc(); return; }

    const purchases = await localDB.getAll('purchases');
    openBills = purchases.filter((p) => p.supplierId === supplierId && p.status !== 'Draft' && !p.isReturn && (p.grandTotal - p.amountPaid) > 0.005)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (!openBills.length) { allocCard.style.display = 'none'; recalc(); return; }
    allocCard.style.display = '';
    body.innerHTML = openBills.map((bill) => {
      const balance = round2(bill.grandTotal - bill.amountPaid);
      return `<tr data-id="${bill.id}"><td>${bill.billNo}</td><td>${fmtDate(bill.date)}</td><td class="num">${fmtMoney(balance)}</td>
        <td><input class="alloc-input" type="number" value="0" max="${balance}" style="width:120px;text-align:right" /></td></tr>`;
    }).join('');
    body.querySelectorAll('tr').forEach((tr) => {
      const billId = tr.dataset.id;
      tr.querySelector('.alloc-input').addEventListener('input', (e) => {
        allocations[billId] = Number(e.target.value) || 0;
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
  container.querySelector('#back-to-list').addEventListener('click', () => renderPaymentList(container));

  container.querySelector('#save-payment').addEventListener('click', async () => {
    const supplierId = container.querySelector('#supplier-mount select')?.value;
    if (!supplierId) { toast('Please select a supplier', 'error'); return; }
    const supplier = await localDB.get('suppliers', supplierId);
    const { applied, advance, total } = recalc();
    if (total <= 0) { toast('Enter an amount paid', 'error'); return; }
    if (applied > total + 0.005) { toast('Applied amount exceeds total paid', 'error'); return; }

    const paymentNo = await nextNumber('Payment');
    const payment = await localDB.put('payments', {
      paymentNo, date: container.querySelector('#f-date').value,
      supplierId, supplierName: supplier.name,
      paymentMode: container.querySelector('#f-mode').value,
      narration: container.querySelector('#f-narration').value,
      amount: total, advanceAmount: advance,
      allocations: { ...allocations }
    });

    for (const [billId, amt] of Object.entries(allocations)) {
      if (amt <= 0) continue;
      const bill = await localDB.get('purchases', billId);
      bill.amountPaid = round2((bill.amountPaid || 0) + amt);
      await localDB.put('purchases', bill);
    }

    const [creditors, cash, bank] = await Promise.all([systemLedger('creditorsControl'), systemLedger('cash'), systemLedger('bank')]);
    const payLedger = payment.paymentMode === 'Cash' ? cash : bank;
    if (creditors && payLedger) {
      await postJournal({
        date: payment.date,
        narration: `Payment ${paymentNo} — ${supplier.name}`,
        voucherType: 'Payment', refId: payment.id,
        lines: [
          { ledgerId: creditors.id, debit: total },
          { ledgerId: payLedger.id, credit: total }
        ]
      });
    }

    toast(`Payment ${paymentNo} saved`, 'success');
    renderPaymentList(container);
  });
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function printPayment(paymentId) {
  const p = await localDB.get('payments', paymentId);
  if (!p) return;
  await printDocument({
    docType: '💳 Payment Voucher',
    docNumber: p.paymentNo,
    date: p.date,
    meta: [['Paid To', p.supplierName], ['Payment Mode', p.paymentMode]],
    bodyHtml: `
      ${p.narration ? `<div style="margin-bottom:10px">📝 ${p.narration}</div>` : ''}
      <div class="totals">
        <div><span>Applied to Bills</span><span>${fmtMoney(p.amount - p.advanceAmount)}</span></div>
        <div><span>Advance (Unapplied)</span><span>${fmtMoney(p.advanceAmount)}</span></div>
        <div><b>Total Paid</b><b>${fmtMoney(p.amount)}</b></div>
      </div>`
  });
}

async function sharePayment(paymentId) {
  const p = await localDB.get('payments', paymentId);
  if (!p) return;
  await shareText(`Payment ${p.paymentNo}`, `Payment ${p.paymentNo}\nTo: ${p.supplierName}\nDate: ${fmtDate(p.date)}\nAmount: ${fmtMoney(p.amount)}\nMode: ${p.paymentMode}`);
}
