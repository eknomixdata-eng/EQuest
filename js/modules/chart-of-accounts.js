import { localDB } from '../db/indexeddb.js';
import { ledgerBalance, GROUP_NATURE } from '../core/accounting-engine.js';
import { TALLY_GROUPS, COST_NATURES } from '../core/seed-data.js';
import { fmtMoney, toast, bindDeepLinks } from '../app-utils.js';

const NATURES = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'];
const NATURE_ICON = { Asset: '🏢', Liability: '📉', Equity: '🧾', Income: '💰', Expense: '💸' };

export async function renderChartOfAccounts(container) {
  const ledgers = (await localDB.getAll('ledgers')).sort((a, b) => a.name.localeCompare(b.name));
  const balances = await Promise.all(ledgers.map((l) => ledgerBalance(l.id)));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">📒 Chart of Accounts</div>
        <div class="page-subtitle">${ledgers.length} ledgers · Tally-style group structure</div>
      </div>
      <button class="btn btn-primary" id="add-ledger">+ New Ledger</button>
    </div>
    ${NATURES.map((n) => renderNatureSection(n, ledgers, balances)).join('')}
    <div id="ledger-modal-root"></div>
  `;

  container.querySelector('#add-ledger').addEventListener('click', () => openLedgerModal(container));
  container.querySelectorAll('[data-edit-ledger]').forEach((btn) =>
    btn.addEventListener('click', () => openLedgerModal(container, btn.dataset.editLedger)));
  bindDeepLinks(container);
}

function renderNatureSection(nature, ledgers, balances) {
  const rows = ledgers.map((l, idx) => ({ l, bal: balances[idx] })).filter(({ l }) => l.group === nature);
  if (!rows.length) return '';
  const debitNature = GROUP_NATURE[nature];
  const byTallyGroup = new Map();
  rows.forEach((r) => {
    const tg = r.l.tallyGroup || 'Ungrouped';
    if (!byTallyGroup.has(tg)) byTallyGroup.set(tg, []);
    byTallyGroup.get(tg).push(r);
  });

  return `
    <div class="card" style="margin-bottom:14px">
      <div class="section-title">${NATURE_ICON[nature] || ''} ${nature}</div>
      ${[...byTallyGroup.entries()].map(([tallyGroup, group]) => `
        <div style="margin-bottom:10px">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--slate-500);margin:8px 0 4px">${tallyGroup}</div>
          <table class="data-table">
            <thead><tr><th>Ledger</th><th>Cost Nature</th><th class="num">Balance</th><th style="width:130px"></th></tr></thead>
            <tbody>
              ${group.map(({ l, bal }) => `
                <tr>
                  <td>${l.name} ${l.system ? `<span class="badge badge-slate">system</span>` : ''}</td>
                  <td>${l.costNature ? costNatureBadge(l.costNature) : '—'}</td>
                  <td class="num">${fmtMoney(debitNature === 'debit' ? bal.net : -bal.net)}</td>
                  <td>
                    <a class="btn btn-ghost btn-sm" data-route-link="report-gl/${l.id}">View</a>
                    <button class="btn btn-ghost btn-sm" data-edit-ledger="${l.id}">Edit</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`).join('')}
    </div>`;
}

function costNatureBadge(nature) {
  const cls = nature === 'Fixed' ? 'badge-blue' : nature === 'Variable' ? 'badge-amber' : 'badge-purple';
  const icon = nature === 'Fixed' ? '📌' : nature === 'Variable' ? '📊' : '🌗';
  return `<span class="badge ${cls}">${icon} ${nature}</span>`;
}

async function openLedgerModal(container, ledgerId) {
  const existing = ledgerId ? await localDB.get('ledgers', ledgerId) : null;
  const root = container.querySelector('#ledger-modal-root');
  const nature = existing?.group || 'Asset';
  const showCostNature = nature === 'Expense' || nature === 'Income';

  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <div class="modal-header">
          <strong>${existing ? 'Edit Ledger' : 'New Ledger'}</strong>
          <button class="btn btn-ghost btn-sm" id="close-modal">✕</button>
        </div>
        <div class="modal-body">
          <div class="form-row cols-2">
            <div class="field" style="grid-column:1/-1"><label>Ledger Name</label><input id="f-name" value="${existing?.name || ''}" /></div>
            <div class="field"><label>Group (Nature)</label>
              <select id="f-group">${NATURES.map((g) => `<option ${nature === g ? 'selected' : ''}>${g}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Under (Tally Group)</label>
              <select id="f-tally-group">${TALLY_GROUPS[nature].map((tg) => `<option ${existing?.tallyGroup === tg ? 'selected' : ''}>${tg}</option>`).join('')}</select>
            </div>
            <div class="field" id="cost-nature-field" style="grid-column:1/-1; ${showCostNature ? '' : 'display:none'}">
              <label>Nature of Cost <span style="font-weight:400;color:var(--slate-500)">(optional — used by P&L "By Cost Nature" view)</span></label>
              <select id="f-cost-nature">
                <option value="">— Not classified —</option>
                ${COST_NATURES.map((cn) => `<option ${existing?.costNature === cn ? 'selected' : ''}>${cn}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          ${existing && !existing.system ? '<button class="btn btn-danger" id="delete-ledger">Delete</button>' : ''}
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="save-ledger">Save</button>
        </div>
      </div>
    </div>`;

  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });

  root.querySelector('#f-group').addEventListener('change', (e) => {
    const newNature = e.target.value;
    root.querySelector('#f-tally-group').innerHTML = TALLY_GROUPS[newNature].map((tg) => `<option>${tg}</option>`).join('');
    root.querySelector('#cost-nature-field').style.display = (newNature === 'Expense' || newNature === 'Income') ? '' : 'none';
  });

  root.querySelector('#save-ledger').addEventListener('click', async () => {
    const name = root.querySelector('#f-name').value.trim();
    if (!name) { toast('Ledger name is required', 'error'); return; }
    await localDB.put('ledgers', {
      id: existing?.id, name,
      group: root.querySelector('#f-group').value,
      tallyGroup: root.querySelector('#f-tally-group').value,
      costNature: root.querySelector('#f-cost-nature')?.value || null,
      system: existing?.system, contra: existing?.contra
    });
    toast('Ledger saved', 'success');
    close();
    renderChartOfAccounts(container);
  });

  const delBtn = root.querySelector('#delete-ledger');
  if (delBtn) delBtn.addEventListener('click', async () => {
    const bal = await ledgerBalance(existing.id);
    if (bal.debit !== 0 || bal.credit !== 0) { toast('Cannot delete a ledger with posted transactions', 'error'); return; }
    await localDB.remove('ledgers', existing.id);
    toast('Ledger deleted', 'success');
    close();
    renderChartOfAccounts(container);
  });
}
