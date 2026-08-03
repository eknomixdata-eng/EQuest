import { localDB } from '../db/indexeddb.js';
import { postJournal, reverseJournalByRef } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, printDocument, shareText } from '../app-utils.js';

const CONFIG = {
  expense: { store: 'expenses', title: 'Expenses', ledgerGroup: 'Expense', voucherType: 'Expense', numberType: 'Journal', icon: '💸' },
  income:  { store: 'incomes',  title: 'Income',   ledgerGroup: 'Income',  voucherType: 'Income',  numberType: 'Journal', icon: '💹' }
};

export async function renderExpenseIncomeList(container, type) {
  const cfg = CONFIG[type];
  const rows = (await localDB.getAll(cfg.store)).sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">${cfg.title}</div><div class="page-subtitle">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</div></div>
      <button class="btn ${type === 'expense' ? 'btn-rose' : 'btn-teal'}" id="new-entry">+ New ${type === 'expense' ? 'Expense' : 'Income'}</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Voucher #</th><th>Date</th><th>Ledger(s)</th><th class="num">Amount</th><th>Payment Mode</th><th style="width:110px"></th></tr></thead>
        <tbody>
          ${rows.length ? rows.map((r) => `<tr class="clickable-row" data-open="${r.id}">
            <td>${r.voucherNo}</td><td>${fmtDate(r.date)}</td>
            <td>${r.lines.map((l) => l.ledgerName).join(', ')}</td>
            <td class="num">${fmtMoney(r.total)}</td><td>${r.paymentMode}</td>
            <td>
              <button class="btn btn-ghost btn-sm" data-open="${r.id}">✏️</button>
              <button class="btn btn-ghost btn-sm" data-print="${r.id}">🖨</button>
              <button class="btn btn-ghost btn-sm" data-share="${r.id}">📤</button>
            </td>
          </tr>`).join('') : `<tr><td colspan="6"><div class="empty-state"><div class="icon">${cfg.icon}</div>No ${cfg.title.toLowerCase()} recorded yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector('#new-entry').addEventListener('click', () => renderExpenseIncomeForm(container, type));
  container.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); renderExpenseIncomeForm(container, type, b.dataset.open); }));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); printEntry(type, b.dataset.print); }));
  container.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); shareEntry(type, b.dataset.share); }));
  bindDeepLinks(container);
}

export async function renderExpenseIncomeForm(container, type, id) {
  const cfg = CONFIG[type];
  const existing = id ? await localDB.get(cfg.store, id) : null;
  const [ledgers, costCentres, jobs, salesmen] = await Promise.all([
    localDB.getAll('ledgers'), localDB.getAll('costCentres'), localDB.getAll('jobs'), localDB.getAll('salesmen')
  ]);
  const eligibleLedgers = ledgers.filter((l) => l.group === cfg.ledgerGroup);
  let lines = existing ? structuredClone(existing.lines) : [blankExpenseLine()];

  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">${existing ? 'Edit ' + existing.voucherNo : 'New ' + (type === 'expense' ? 'Expense' : 'Income')}</div></div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row cols-2">
        <div class="field"><label>Date</label><input id="f-date" type="date" value="${existing?.date || todayISO()}" /></div>
        <div class="field"><label>Payment Mode</label>
          <select id="f-mode">${['Cash','Bank','UPI','Card','Cheque'].map((m) => `<option ${existing?.paymentMode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </div>
      </div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="section-title">${cfg.title} Lines</div>
      <div class="item-table-wrap">
        <table class="data-table item-table">
          <thead><tr><th style="min-width:180px">${cfg.ledgerGroup} Ledger</th><th>Cost Centre</th><th>Job</th><th>Salesman</th><th class="num">Amount</th><th></th></tr></thead>
          <tbody id="line-body"></tbody>
        </table>
      </div>
      <button class="btn btn-ghost btn-sm" id="add-line" style="margin-top:8px">+ Add Line</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row cols-1">
        <div class="field"><label>Narration</label><input id="f-narration" value="${existing?.narration || ''}" placeholder="Optional note" /></div>
      </div>
    </div>
    <div class="totals-panel">
      <div class="totals-box"><div class="row grand"><span>Total</span><span class="num" id="t-total">0.00</span></div></div>
    </div>
    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <button class="btn btn-primary" id="save-entry">Save &amp; Post</button>
    </div>
  `;

  const ledgerOptions = eligibleLedgers.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
  const ccOptions = costCentres.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  const jobOptions = jobs.map((j) => `<option value="${j.id}">${j.name}</option>`).join('');
  const smOptions = salesmen.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  const lineBody = container.querySelector('#line-body');

  function renderLines() {
    lineBody.innerHTML = lines.map((l, idx) => `
      <tr data-idx="${idx}">
        <td><select class="l-ledger">${ledgerOptions.replace(`value="${l.ledgerId}"`, `value="${l.ledgerId}" selected`)}</select></td>
        <td><select class="l-cc"><option value="">—</option>${ccOptions.replace(`value="${l.costCentreId}"`, `value="${l.costCentreId}" selected`)}</select></td>
        <td><select class="l-job"><option value="">—</option>${jobOptions.replace(`value="${l.jobId}"`, `value="${l.jobId}" selected`)}</select></td>
        <td><select class="l-sm"><option value="">—</option>${smOptions.replace(`value="${l.salesmanId}"`, `value="${l.salesmanId}" selected`)}</select></td>
        <td><input class="l-amount" type="number" value="${l.amount}" style="width:110px;text-align:right" /></td>
        <td><button class="btn btn-ghost btn-sm l-remove">✕</button></td>
      </tr>`).join('');

    lineBody.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.idx);
      tr.querySelector('.l-ledger').addEventListener('change', (e) => { lines[idx].ledgerId = e.target.value; lines[idx].ledgerName = e.target.selectedOptions[0].textContent; });
      tr.querySelector('.l-cc').addEventListener('change', (e) => { lines[idx].costCentreId = e.target.value || null; });
      tr.querySelector('.l-job').addEventListener('change', (e) => { lines[idx].jobId = e.target.value || null; });
      tr.querySelector('.l-sm').addEventListener('change', (e) => { lines[idx].salesmanId = e.target.value || null; });
      tr.querySelector('.l-amount').addEventListener('input', (e) => { lines[idx].amount = Number(e.target.value) || 0; recalc(); });
      tr.querySelector('.l-remove').addEventListener('click', () => { lines.splice(idx, 1); if (!lines.length) lines.push(blankExpenseLine()); renderLines(); recalc(); });
      if (!lines[idx].ledgerId && tr.querySelector('.l-ledger').options.length) {
        lines[idx].ledgerId = tr.querySelector('.l-ledger').value;
        lines[idx].ledgerName = tr.querySelector('.l-ledger').selectedOptions[0]?.textContent;
      }
    });
  }
  function recalc() {
    const total = round2(lines.reduce((s, l) => s + (l.amount || 0), 0));
    container.querySelector('#t-total').textContent = fmtMoney(total);
    return total;
  }
  renderLines(); recalc();

  container.querySelector('#add-line').addEventListener('click', () => { lines.push(blankExpenseLine()); renderLines(); recalc(); });
  container.querySelector('#back-to-list').addEventListener('click', () => renderExpenseIncomeList(container, type));

  container.querySelector('#save-entry').addEventListener('click', async () => {
    if (!eligibleLedgers.length) { toast(`No ${cfg.ledgerGroup} ledgers found in Chart of Accounts`, 'error'); return; }
    const total = recalc();
    if (total <= 0) { toast('Enter at least one line amount', 'error'); return; }

    const voucherNo = existing?.voucherNo || await nextNumber(cfg.numberType);
    const record = {
      id: existing?.id, voucherNo,
      date: container.querySelector('#f-date').value,
      paymentMode: container.querySelector('#f-mode').value,
      narration: container.querySelector('#f-narration').value,
      lines: lines.filter((l) => l.ledgerId && l.amount > 0),
      total
    };
    await localDB.put(cfg.store, record);
    await reverseJournalByRef(record.id).catch(() => null);

    const [cash, bank] = await Promise.all([systemLedger('cash'), systemLedger('bank')]);
    const cashBankLedger = record.paymentMode === 'Cash' ? cash : bank;
    if (cashBankLedger) {
      const journalLines = record.lines.map((l) => ({
        ledgerId: l.ledgerId,
        [type === 'expense' ? 'debit' : 'credit']: l.amount,
        costCentreId: l.costCentreId, jobId: l.jobId, salesmanId: l.salesmanId
      }));
      journalLines.push({ ledgerId: cashBankLedger.id, [type === 'expense' ? 'credit' : 'debit']: total });
      await postJournal({
        date: record.date,
        narration: `${cfg.title} ${voucherNo}${record.narration ? ' — ' + record.narration : ''}`,
        voucherType: cfg.voucherType, refId: record.id, lines: journalLines
      });
    }

    toast(`${voucherNo} saved and posted`, 'success');
    renderExpenseIncomeList(container, type);
  });
}

function blankExpenseLine() { return { ledgerId: '', ledgerName: '', costCentreId: null, jobId: null, salesmanId: null, amount: 0 }; }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

async function printEntry(type, id) {
  const cfg = CONFIG[type];
  const r = await localDB.get(cfg.store, id);
  if (!r) return;
  await printDocument({
    docType: `${cfg.icon} ${cfg.title.slice(0, -1)} Voucher`,
    docNumber: r.voucherNo,
    date: r.date,
    meta: [['Payment Mode', r.paymentMode]],
    bodyHtml: `
      ${r.narration ? `<div style="margin-bottom:10px">📝 ${r.narration}</div>` : ''}
      <table><thead><tr><th>Ledger</th><th class="num">Amount</th></tr></thead>
      <tbody>${r.lines.map((l) => `<tr><td>${l.ledgerName}</td><td class="num">${fmtMoney(l.amount)}</td></tr>`).join('')}</tbody></table>
      <div class="totals"><div><b>Total</b><b>${fmtMoney(r.total)}</b></div></div>`
  });
}

async function shareEntry(type, id) {
  const cfg = CONFIG[type];
  const r = await localDB.get(cfg.store, id);
  if (!r) return;
  await shareText(`${cfg.title.slice(0, -1)} ${r.voucherNo}`, `${cfg.title.slice(0, -1)} ${r.voucherNo}\nDate: ${fmtDate(r.date)}\nAmount: ${fmtMoney(r.total)}\nLedgers: ${r.lines.map((l) => l.ledgerName).join(', ')}`);
}
