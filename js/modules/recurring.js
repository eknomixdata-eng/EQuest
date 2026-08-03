// ---------------------------------------------------------------------
// Recurring Entries
// ---------------------------------------------------------------------
// Supports Expense and Income templates (rent, subscriptions, interest
// income, etc.) that generate real posted vouchers on a schedule. Since
// this app has no background server, "automatic" means: every time the
// app is opened, any template whose next due date has arrived generates
// its entry immediately (runDueRecurring, called once at boot). A manual
// "Generate Now" button is also available on each template for on-demand use.
import { localDB } from '../db/indexeddb.js';
import { postJournal } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast } from '../app-utils.js';

const FREQUENCIES = ['Weekly', 'Monthly', 'Quarterly', 'Yearly'];

function advanceDate(dateStr, frequency) {
  const d = new Date(dateStr);
  if (frequency === 'Weekly') d.setDate(d.getDate() + 7);
  else if (frequency === 'Monthly') d.setMonth(d.getMonth() + 1);
  else if (frequency === 'Quarterly') d.setMonth(d.getMonth() + 3);
  else if (frequency === 'Yearly') d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

/** Generates the actual expense/income voucher + journal posting for one template occurrence. */
async function generateFromTemplate(tpl, occurrenceDate) {
  const store = tpl.type === 'expense' ? 'expenses' : 'incomes';
  const voucherNo = await nextNumber('Journal');
  const record = await localDB.put(store, {
    voucherNo, date: occurrenceDate, paymentMode: tpl.paymentMode,
    narration: `${tpl.narration || tpl.title} (recurring)`,
    lines: [{ ledgerId: tpl.ledgerId, ledgerName: tpl.ledgerName, costCentreId: tpl.costCentreId, jobId: tpl.jobId, salesmanId: tpl.salesmanId, amount: tpl.amount }],
    total: tpl.amount, recurringTemplateId: tpl.id
  });

  const [cash, bank] = await Promise.all([systemLedger('cash'), systemLedger('bank')]);
  const cashBankLedger = tpl.paymentMode === 'Cash' ? cash : bank;
  if (cashBankLedger) {
    const lines = [{ ledgerId: tpl.ledgerId, [tpl.type === 'expense' ? 'debit' : 'credit']: tpl.amount, costCentreId: tpl.costCentreId, jobId: tpl.jobId, salesmanId: tpl.salesmanId }];
    lines.push({ ledgerId: cashBankLedger.id, [tpl.type === 'expense' ? 'credit' : 'debit']: tpl.amount });
    await postJournal({
      date: occurrenceDate,
      narration: `${tpl.type === 'expense' ? 'Expense' : 'Income'} ${voucherNo} — ${tpl.title} (recurring)`,
      voucherType: tpl.type === 'expense' ? 'Expense' : 'Income',
      refId: record.id, lines
    });
  }
  return record;
}

/** Runs at boot: generates every occurrence that's now due, advancing each template's next due date. Returns how many were created. */
export async function runDueRecurring() {
  const templates = (await localDB.getAll('recurringTemplates')).filter((t) => t.active);
  const today = todayISO();
  let generated = 0;
  for (const tpl of templates) {
    let guard = 0; // safety valve in case a template's due date is far in the past
    while (tpl.nextDueDate <= today && guard < 24) {
      await generateFromTemplate(tpl, tpl.nextDueDate);
      tpl.lastGeneratedDate = tpl.nextDueDate;
      tpl.nextDueDate = advanceDate(tpl.nextDueDate, tpl.frequency);
      generated++;
      guard++;
    }
    await localDB.put('recurringTemplates', tpl, { noSync: true });
  }
  return generated;
}

export async function renderRecurringList(container) {
  const templates = (await localDB.getAll('recurringTemplates')).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">🔁 Recurring Entries</div><div class="page-subtitle">${templates.length} template${templates.length === 1 ? '' : 's'} — auto-generate each time the app opens on or after their due date</div></div>
      <button class="btn btn-navy" id="new-template">+ New Recurring Entry</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Title</th><th>Type</th><th>Ledger</th><th class="num">Amount</th><th>Frequency</th><th>Next Due</th><th>Status</th><th style="width:170px"></th></tr></thead>
        <tbody>
          ${templates.length ? templates.map((t) => `<tr>
            <td>${t.title}</td>
            <td><span class="badge ${t.type === 'expense' ? 'badge-amber' : 'badge-green'}">${t.type === 'expense' ? '💸 Expense' : '💹 Income'}</span></td>
            <td>${t.ledgerName}</td><td class="num">${fmtMoney(t.amount)}</td>
            <td>${t.frequency}</td><td>${fmtDate(t.nextDueDate)}</td>
            <td><span class="badge ${t.active ? 'badge-green' : 'badge-slate'}">${t.active ? '▶️ Active' : '⏸ Paused'}</span></td>
            <td>
              <button class="btn btn-ghost btn-sm" data-edit="${t.id}">✏️</button>
              <button class="btn btn-ghost btn-sm" data-toggle="${t.id}">${t.active ? '⏸' : '▶️'}</button>
              <button class="btn btn-ghost btn-sm" data-generate="${t.id}">⚡ Now</button>
              <button class="btn btn-ghost btn-sm" data-delete="${t.id}">🗑</button>
            </td>
          </tr>`).join('') : `<tr><td colspan="8"><div class="empty-state"><div class="icon">🔁</div>No recurring entries yet — set up rent, subscriptions, or recurring income here.</div></td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="recurring-modal-root"></div>
  `;

  container.querySelector('#new-template').addEventListener('click', () => openTemplateModal(container));
  container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openTemplateModal(container, b.dataset.edit)));
  container.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    const tpl = await localDB.get('recurringTemplates', b.dataset.toggle);
    tpl.active = !tpl.active;
    await localDB.put('recurringTemplates', tpl);
    toast(tpl.active ? 'Resumed' : 'Paused', 'success');
    renderRecurringList(container);
  }));
  container.querySelectorAll('[data-generate]').forEach((b) => b.addEventListener('click', async () => {
    const tpl = await localDB.get('recurringTemplates', b.dataset.generate);
    await generateFromTemplate(tpl, todayISO());
    toast(`Generated ${tpl.title} for today`, 'success');
    renderRecurringList(container);
  }));
  container.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this recurring template? Already-generated entries are not affected.')) return;
    await localDB.remove('recurringTemplates', b.dataset.delete);
    toast('Deleted', 'success');
    renderRecurringList(container);
  }));
}

async function openTemplateModal(container, id) {
  const existing = id ? await localDB.get('recurringTemplates', id) : null;
  const ledgers = await localDB.getAll('ledgers');
  const root = container.querySelector('#recurring-modal-root');
  const type = existing?.type || 'expense';

  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <div class="modal-header"><strong>${existing ? 'Edit' : 'New'} Recurring Entry</strong><button class="btn btn-ghost btn-sm" id="close-modal">✕</button></div>
        <div class="modal-body">
          <div class="form-row cols-2">
            <div class="field"><label>Title</label><input id="f-title" value="${existing?.title || ''}" placeholder="e.g. Office Rent" /></div>
            <div class="field"><label>Type</label>
              <select id="f-type">
                <option value="expense" ${type === 'expense' ? 'selected' : ''}>💸 Expense</option>
                <option value="income" ${type === 'income' ? 'selected' : ''}>💹 Income</option>
              </select>
            </div>
            <div class="field" style="grid-column:1/-1"><label>Ledger</label>
              <select id="f-ledger">${ledgers.filter((l) => l.group === (type === 'expense' ? 'Expense' : 'Income')).map((l) => `<option value="${l.id}" ${existing?.ledgerId === l.id ? 'selected' : ''}>${l.name}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Amount</label><input id="f-amount" type="number" value="${existing?.amount || ''}" /></div>
            <div class="field"><label>Payment Mode</label>
              <select id="f-mode">${['Cash','Bank'].map((m) => `<option ${existing?.paymentMode === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Frequency</label>
              <select id="f-frequency">${FREQUENCIES.map((f) => `<option ${existing?.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Next Due Date</label><input id="f-next-due" type="date" value="${existing?.nextDueDate || todayISO()}" /></div>
            <div class="field" style="grid-column:1/-1"><label>Narration</label><input id="f-narration" value="${existing?.narration || ''}" /></div>
          </div>
        </div>
        <div class="modal-footer">
          ${existing ? '<button class="btn btn-danger" id="delete-tpl">Delete</button>' : ''}
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="save-tpl">Save</button>
        </div>
      </div>
    </div>`;

  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });

  root.querySelector('#f-type').addEventListener('change', (e) => {
    const newType = e.target.value;
    const ledgerSelect = root.querySelector('#f-ledger');
    ledgerSelect.innerHTML = ledgers.filter((l) => l.group === (newType === 'expense' ? 'Expense' : 'Income')).map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
  });

  root.querySelector('#save-tpl').addEventListener('click', async () => {
    const title = root.querySelector('#f-title').value.trim();
    const amount = Number(root.querySelector('#f-amount').value) || 0;
    if (!title || amount <= 0) { toast('Title and a positive amount are required', 'error'); return; }
    const ledgerSelect = root.querySelector('#f-ledger');
    const ledgerId = ledgerSelect.value;
    const ledgerName = ledgerSelect.selectedOptions[0]?.textContent || '';
    await localDB.put('recurringTemplates', {
      id: existing?.id, title, type: root.querySelector('#f-type').value,
      ledgerId, ledgerName, amount, paymentMode: root.querySelector('#f-mode').value,
      frequency: root.querySelector('#f-frequency').value, nextDueDate: root.querySelector('#f-next-due').value,
      narration: root.querySelector('#f-narration').value,
      active: existing?.active !== undefined ? existing.active : true,
      costCentreId: existing?.costCentreId || null, jobId: existing?.jobId || null, salesmanId: existing?.salesmanId || null
    });
    toast('Recurring entry saved', 'success');
    close();
    renderRecurringList(container);
  });

  root.querySelector('#delete-tpl')?.addEventListener('click', async () => {
    await localDB.remove('recurringTemplates', existing.id);
    toast('Deleted', 'success');
    close();
    renderRecurringList(container);
  });
}
