import { localDB } from '../db/indexeddb.js';
import { postJournal } from '../core/accounting-engine.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, bindDeepLinks, parseCsv, downloadCsv } from '../app-utils.js';

export async function renderJournalList(container) {
  const journals = (await localDB.getAll('journals')).filter((j) => j.voucherType === 'Journal').sort((a, b) => b.date.localeCompare(a.date));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">📔 Journal Entries</div><div class="page-subtitle">${journals.length} entr${journals.length === 1 ? 'y' : 'ies'}</div></div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-teal" id="bulk-upload">⬆ Bulk Upload CSV</button>
        <button class="btn btn-navy" id="new-journal">+ New Journal Entry</button>
      </div>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Date</th><th>Narration</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${journals.length ? journals.map((j) => `<tr class="clickable-row" data-route-link="report-gl"><td>${fmtDate(j.date)}</td><td>${j.narration}</td><td class="num">${fmtMoney(j.totalDebit)}</td></tr>`).join('') : `<tr><td colspan="3"><div class="empty-state"><div class="icon">📔</div>No manual journal entries yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="bulk-modal-root"></div>
  `;
  container.querySelector('#new-journal').addEventListener('click', () => renderJournalForm(container));
  container.querySelector('#bulk-upload').addEventListener('click', () => openBulkUploadModal(container));
  bindDeepLinks(container);
}

async function openBulkUploadModal(container) {
  const root = container.querySelector('#bulk-modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal" style="max-width:560px">
        <div class="modal-header"><strong>⬆ Bulk Upload Journal Entries</strong><button class="btn btn-ghost btn-sm" id="close-modal">✕</button></div>
        <div class="modal-body">
          <p style="font-size:13px;color:var(--slate-500);margin:0 0 12px">
            Upload a CSV with columns: <code>Date, Voucher Type, Debit Ledger, Credit Ledger, Amount, Narration, Cost Centre, Salesman, Job</code>.
            Each row posts one balanced entry (two-line: one debit, one credit). Ledger/Cost Centre/Salesman/Job names must match existing records exactly (case-insensitive) —
            leave Cost Centre/Salesman/Job blank if not applicable. <b>Voucher Type</b> is optional and defaults to <code>Journal</code> if left blank (e.g. use <code>Expense</code> or <code>Income</code> to tag the entry's purpose in reports).
            Dates should be YYYY-MM-DD.
          </p>
          <button class="btn btn-ghost btn-sm" id="download-template" style="margin-bottom:12px">⬇ Download CSV Template</button>
          <input type="file" id="bulk-file" accept=".csv" style="margin-bottom:12px" />
          <div id="bulk-preview"></div>
        </div>
        <div class="modal-footer">
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="run-upload" disabled>Upload &amp; Post</button>
        </div>
      </div>
    </div>`;

  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });

  root.querySelector('#download-template').addEventListener('click', () => {
    downloadCsv('journal-bulk-upload-template',
      ['Date', 'Voucher Type', 'Debit Ledger', 'Credit Ledger', 'Amount', 'Narration', 'Cost Centre', 'Salesman', 'Job'],
      [['2026-01-15', 'Expense', 'Rent Expense', 'Bank Account', '1200', 'January office rent', 'Head Office', '', ''],
       ['2026-01-20', 'Journal', 'General Expenses', 'Cash in Hand', '85', 'Courier charges', 'Warehouse', '', '']]);
  });

  let parsedRows = [];
  const [ledgers, costCentres, salesmen, jobs] = await Promise.all([
    localDB.getAll('ledgers'), localDB.getAll('costCentres'), localDB.getAll('salesmen'), localDB.getAll('jobs')
  ]);
  const ledgerByName = new Map(ledgers.map((l) => [l.name.toLowerCase(), l]));
  const ccByName = new Map(costCentres.map((c) => [c.name.toLowerCase(), c]));
  const smByName = new Map(salesmen.map((s) => [s.name.toLowerCase(), s]));
  const jobByName = new Map(jobs.map((j) => [j.name.toLowerCase(), j]));

  function resolveRow(r) {
    const debitL = ledgerByName.get((r['Debit Ledger'] || '').toLowerCase());
    const creditL = ledgerByName.get((r['Credit Ledger'] || '').toLowerCase());
    const amount = Number(r['Amount']);
    const cc = r['Cost Centre'] ? ccByName.get(r['Cost Centre'].toLowerCase()) : null;
    const sm = r['Salesman'] ? smByName.get(r['Salesman'].toLowerCase()) : null;
    const job = r['Job'] ? jobByName.get(r['Job'].toLowerCase()) : null;
    const ccOk = !r['Cost Centre'] || !!cc;
    const smOk = !r['Salesman'] || !!sm;
    const jobOk = !r['Job'] || !!job;
    const ok = debitL && creditL && amount > 0 && r['Date'] && ccOk && smOk && jobOk;
    return { debitL, creditL, amount, cc, sm, job, ccOk, smOk, jobOk, ok, voucherType: r['Voucher Type']?.trim() || 'Journal' };
  }

  root.querySelector('#bulk-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    parsedRows = parseCsv(text);
    const preview = root.querySelector('#bulk-preview');
    let validCount = 0;
    const rowsHtml = parsedRows.slice(0, 50).map((r) => {
      const res = resolveRow(r);
      if (res.ok) validCount++;
      return `<tr>
        <td>${r['Date'] || ''}</td><td>${r['Voucher Type'] || 'Journal'}</td>
        <td>${res.debitL ? '✅' : '❌'} ${r['Debit Ledger'] || ''}</td>
        <td>${res.creditL ? '✅' : '❌'} ${r['Credit Ledger'] || ''}</td><td class="num">${r['Amount'] || ''}</td>
        <td>${r['Narration'] || ''}</td>
        <td>${res.ccOk ? '✅' : '❌'} ${r['Cost Centre'] || ''}</td>
        <td>${res.smOk ? '✅' : '❌'} ${r['Salesman'] || ''}</td>
        <td>${res.jobOk ? '✅' : '❌'} ${r['Job'] || ''}</td>
      </tr>`;
    }).join('');
    preview.innerHTML = `
      <div class="badge ${validCount === parsedRows.length ? 'badge-green' : 'badge-amber'}" style="margin-bottom:8px">
        ${validCount} of ${parsedRows.length} rows look valid ${validCount < parsedRows.length ? '(rows with any ❌ will be skipped)' : ''}
      </div>
      <div class="item-table-wrap" style="max-height:260px;overflow-y:auto">
        <table class="data-table"><thead><tr><th>Date</th><th>Type</th><th>Debit Ledger</th><th>Credit Ledger</th><th class="num">Amount</th><th>Narration</th><th>Cost Centre</th><th>Salesman</th><th>Job</th></tr></thead>
        <tbody>${rowsHtml}</tbody></table>
      </div>`;
    root.querySelector('#run-upload').disabled = validCount === 0;
  });

  root.querySelector('#run-upload').addEventListener('click', async () => {
    let posted = 0, skipped = 0;
    for (const r of parsedRows) {
      const res = resolveRow(r);
      if (!res.ok) { skipped++; continue; }
      try {
        await postJournal({
          date: r['Date'], narration: r['Narration'] || 'Bulk uploaded entry',
          voucherType: res.voucherType,
          lines: [
            { ledgerId: res.debitL.id, debit: res.amount, costCentreId: res.cc?.id, salesmanId: res.sm?.id, jobId: res.job?.id },
            { ledgerId: res.creditL.id, credit: res.amount, costCentreId: res.cc?.id, salesmanId: res.sm?.id, jobId: res.job?.id }
          ]
        });
        posted++;
      } catch (err) { skipped++; }
    }
    toast(`Uploaded: ${posted} posted, ${skipped} skipped`, posted > 0 ? 'success' : 'error');
    close();
    renderJournalList(container);
  });
}

export async function renderJournalForm(container) {
  const [ledgers, costCentres, jobs, salesmen] = await Promise.all([
    localDB.getAll('ledgers'), localDB.getAll('costCentres'), localDB.getAll('jobs'), localDB.getAll('salesmen')
  ]);
  let lines = [blankJournalLine(), blankJournalLine()];

  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">New Journal Entry</div><div class="page-subtitle">Debits must equal credits before you can save</div></div>
      <button class="btn" id="back-to-list">← Back</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="form-row cols-2">
        <div class="field"><label>Date</label><input id="f-date" type="date" value="${todayISO()}" /></div>
        <div class="field"><label>Narration</label><input id="f-narration" placeholder="e.g. Depreciation for the month" /></div>
      </div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="item-table-wrap">
        <table class="data-table item-table">
          <thead><tr><th style="min-width:180px">Ledger</th><th>Cost Centre</th><th>Job</th><th>Salesman</th><th class="num">Debit</th><th class="num">Credit</th><th></th></tr></thead>
          <tbody id="line-body"></tbody>
        </table>
      </div>
      <button class="btn btn-ghost btn-sm" id="add-line" style="margin-top:8px">+ Add Line</button>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:flex-end;gap:24px;font-family:var(--font-mono);font-size:14px">
        <div>Total Debit: <strong id="t-debit">0.00</strong></div>
        <div>Total Credit: <strong id="t-credit">0.00</strong></div>
        <div id="t-diff-badge"></div>
      </div>
    </div>
    <div class="page-header no-print" style="margin-top:16px">
      <div></div>
      <button class="btn btn-primary" id="save-journal">Post Journal</button>
    </div>
  `;

  const ledgerOptions = ledgers.map((l) => `<option value="${l.id}">${l.name} (${l.group})</option>`).join('');
  const ccOptions = costCentres.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  const jobOptions = jobs.map((j) => `<option value="${j.id}">${j.name}</option>`).join('');
  const smOptions = salesmen.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  const lineBody = container.querySelector('#line-body');

  function renderLines() {
    lineBody.innerHTML = lines.map((l, idx) => `
      <tr data-idx="${idx}">
        <td><select class="l-ledger"><option value="">Select…</option>${ledgerOptions.replace(`value="${l.ledgerId}"`, `value="${l.ledgerId}" selected`)}</select></td>
        <td><select class="l-cc"><option value="">—</option>${ccOptions.replace(`value="${l.costCentreId}"`, `value="${l.costCentreId}" selected`)}</select></td>
        <td><select class="l-job"><option value="">—</option>${jobOptions.replace(`value="${l.jobId}"`, `value="${l.jobId}" selected`)}</select></td>
        <td><select class="l-sm"><option value="">—</option>${smOptions.replace(`value="${l.salesmanId}"`, `value="${l.salesmanId}" selected`)}</select></td>
        <td><input class="l-debit" type="number" value="${l.debit || ''}" style="width:100px;text-align:right" /></td>
        <td><input class="l-credit" type="number" value="${l.credit || ''}" style="width:100px;text-align:right" /></td>
        <td><button class="btn btn-ghost btn-sm l-remove">✕</button></td>
      </tr>`).join('');

    lineBody.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.idx);
      tr.querySelector('.l-ledger').addEventListener('change', (e) => { lines[idx].ledgerId = e.target.value; });
      tr.querySelector('.l-cc').addEventListener('change', (e) => { lines[idx].costCentreId = e.target.value || null; });
      tr.querySelector('.l-job').addEventListener('change', (e) => { lines[idx].jobId = e.target.value || null; });
      tr.querySelector('.l-sm').addEventListener('change', (e) => { lines[idx].salesmanId = e.target.value || null; });
      tr.querySelector('.l-debit').addEventListener('input', (e) => { lines[idx].debit = Number(e.target.value) || 0; if (lines[idx].debit) lines[idx].credit = 0; recalc(); });
      tr.querySelector('.l-credit').addEventListener('input', (e) => { lines[idx].credit = Number(e.target.value) || 0; if (lines[idx].credit) lines[idx].debit = 0; recalc(); });
      tr.querySelector('.l-remove').addEventListener('click', () => { lines.splice(idx, 1); if (lines.length < 2) lines.push(blankJournalLine()); renderLines(); recalc(); });
    });
  }

  function recalc() {
    const totalDebit = round2(lines.reduce((s, l) => s + (l.debit || 0), 0));
    const totalCredit = round2(lines.reduce((s, l) => s + (l.credit || 0), 0));
    container.querySelector('#t-debit').textContent = fmtMoney(totalDebit);
    container.querySelector('#t-credit').textContent = fmtMoney(totalCredit);
    const badge = container.querySelector('#t-diff-badge');
    const balanced = Math.abs(totalDebit - totalCredit) < 0.005 && totalDebit > 0;
    badge.innerHTML = balanced ? `<span class="badge badge-green">Balanced ✓</span>` : `<span class="badge badge-amber">Out of balance by ${fmtMoney(totalDebit - totalCredit)}</span>`;
    return { totalDebit, totalCredit, balanced };
  }
  renderLines(); recalc();

  container.querySelector('#add-line').addEventListener('click', () => { lines.push(blankJournalLine()); renderLines(); recalc(); });
  container.querySelector('#back-to-list').addEventListener('click', () => renderJournalList(container));

  container.querySelector('#save-journal').addEventListener('click', async () => {
    const { totalDebit, totalCredit, balanced } = recalc();
    if (!balanced) { toast('Debits must equal credits before posting', 'error'); return; }
    const usableLines = lines.filter((l) => l.ledgerId && (l.debit > 0 || l.credit > 0));
    if (usableLines.length < 2) { toast('Add at least two ledger lines', 'error'); return; }

    await nextNumber('Journal'); // reserved for future journal register numbering display
    await postJournal({
      date: container.querySelector('#f-date').value,
      narration: container.querySelector('#f-narration').value || 'Manual journal entry',
      voucherType: 'Journal',
      lines: usableLines.map((l) => ({ ledgerId: l.ledgerId, debit: l.debit, credit: l.credit, costCentreId: l.costCentreId, jobId: l.jobId, salesmanId: l.salesmanId }))
    });

    toast('Journal entry posted', 'success');
    renderJournalList(container);
  });
}

function blankJournalLine() { return { ledgerId: '', debit: 0, credit: 0, costCentreId: null, jobId: null, salesmanId: null }; }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
