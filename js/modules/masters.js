import { localDB } from '../db/indexeddb.js';
import { fmtMoney, toast, bindDeepLinks } from '../app-utils.js';

const DRILLABLE = { customers: 'customer', suppliers: 'supplier' };

// Field schema per master type — drives both the table columns and the form.
const SCHEMAS = {
  customers: {
    title: 'Customers', store: 'customers',
    columns: [['name', 'Name'], ['mobile', 'Mobile'], ['gstin', 'GST/VAT No.'], ['creditLimit', 'Credit Limit', 'num'], ['paymentTerms', 'Terms']],
    fields: [
      ['name', 'Customer Name', 'text', true], ['contactPerson', 'Contact Person', 'text'],
      ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text'],
      ['address', 'Address', 'textarea'], ['gstin', 'GST/VAT Number', 'text'],
      ['creditLimit', 'Credit Limit', 'number'], ['paymentTerms', 'Payment Terms', 'text']
    ]
  },
  suppliers: {
    title: 'Suppliers', store: 'suppliers',
    columns: [['name', 'Name'], ['mobile', 'Mobile'], ['gstin', 'GST/VAT No.'], ['creditLimit', 'Credit Limit', 'num'], ['paymentTerms', 'Terms']],
    fields: [
      ['name', 'Supplier Name', 'text', true], ['contactPerson', 'Contact Person', 'text'],
      ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text'],
      ['address', 'Address', 'textarea'], ['gstin', 'GST/VAT Number', 'text'],
      ['creditLimit', 'Credit Limit', 'number'], ['paymentTerms', 'Payment Terms', 'text']
    ]
  },
  items: {
    title: 'Items', store: 'items',
    columns: [['code', 'Code'], ['name', 'Name'], ['unit', 'Unit'], ['sellingPrice', 'Selling Price', 'num'], ['openingStock', 'Stock', 'num']],
    fields: [
      ['code', 'Item Code', 'text', true], ['name', 'Item Name', 'text', true],
      ['description', 'Description', 'textarea'], ['unit', 'Unit', 'text'],
      ['costPrice', 'Cost Price', 'number'], ['sellingPrice', 'Selling Price', 'number'],
      ['hsnCode', 'HSN/SAC Code', 'text'], ['defaultTaxPct', 'Default Tax %', 'number'],
      ['openingStock', 'Opening Stock', 'number'], ['minStock', 'Minimum Stock', 'number']
    ]
  },
  costCentres: {
    title: 'Cost Centres', store: 'costCentres',
    columns: [['name', 'Name'], ['description', 'Description']],
    fields: [['name', 'Cost Centre Name', 'text', true], ['description', 'Description', 'text']]
  },
  jobs: {
    title: 'Jobs', store: 'jobs',
    columns: [['name', 'Name'], ['description', 'Description']],
    fields: [['name', 'Job Name', 'text', true], ['description', 'Description', 'text']]
  },
  salesmen: {
    title: 'Salesmen', store: 'salesmen',
    columns: [['name', 'Name'], ['mobile', 'Mobile'], ['email', 'Email']],
    fields: [['name', 'Salesman Name', 'text', true], ['mobile', 'Mobile', 'text'], ['email', 'Email', 'text']]
  }
};

export async function renderMaster(container, masterKey) {
  const schema = SCHEMAS[masterKey];
  const rows = (await localDB.getAll(schema.store)).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const drillType = DRILLABLE[masterKey];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">${schema.title}</div>
        <div class="page-subtitle">${rows.length} record${rows.length === 1 ? '' : 's'}</div>
      </div>
      <div style="display:flex; gap:8px;">
        <input id="quick-search" placeholder="Search ${schema.title.toLowerCase()}…" style="padding:8px 12px;border:1px solid var(--slate-100);border-radius:6px;min-width:220px" />
        <button class="btn btn-primary" id="add-record">+ New</button>
      </div>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr>${schema.columns.map(([, label]) => `<th>${label}</th>`).join('')}<th style="width:${drillType ? 130 : 70}px"></th></tr></thead>
        <tbody id="rows-body">
          ${rows.length ? rows.map((r) => renderRow(r, schema, drillType)).join('') : `<tr><td colspan="${schema.columns.length + 1}"><div class="empty-state"><div class="icon">🗂️</div>No ${schema.title.toLowerCase()} yet. Click "+ New" to add one.</div></td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="master-modal-root"></div>
  `;

  container.querySelector('#add-record').addEventListener('click', () => openMasterModal(container, masterKey));
  container.querySelectorAll('[data-edit]').forEach((btn) =>
    btn.addEventListener('click', () => openMasterModal(container, masterKey, btn.dataset.edit)));
  bindDeepLinks(container);

  container.querySelector('#quick-search').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
    container.querySelector('#rows-body').innerHTML = filtered.length
      ? filtered.map((r) => renderRow(r, schema, drillType)).join('')
      : `<tr><td colspan="${schema.columns.length + 1}"><div class="empty-state">No matches.</div></td></tr>`;
    container.querySelectorAll('[data-edit]').forEach((btn) =>
      btn.addEventListener('click', () => openMasterModal(container, masterKey, btn.dataset.edit)));
    bindDeepLinks(container);
  });
}

function renderRow(r, schema, drillType) {
  return `<tr>
    ${schema.columns.map(([key, , type]) => `<td class="${type === 'num' ? 'num' : ''}">${type === 'num' ? fmtMoney(r[key]) : (r[key] ?? '')}</td>`).join('')}
    <td>
      ${drillType ? `<a class="btn btn-ghost btn-sm" data-route-link="${drillType}/${r.id}">View</a>` : ''}
      <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
    </td>
  </tr>`;
}

async function openMasterModal(container, masterKey, id) {
  const schema = SCHEMAS[masterKey];
  const existing = id ? await localDB.get(schema.store, id) : null;
  const root = container.querySelector('#master-modal-root');

  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <div class="modal-header"><strong>${existing ? 'Edit' : 'New'} ${schema.title.slice(0, -1)}</strong><button class="btn btn-ghost btn-sm" id="close-modal">✕</button></div>
        <div class="modal-body">
          <div class="form-row cols-2">
            ${schema.fields.map(([key, label, type]) => `
              <div class="field" style="${type === 'textarea' ? 'grid-column:1/-1' : ''}">
                <label>${label}</label>
                ${type === 'textarea'
                  ? `<textarea id="f-${key}" rows="2">${existing?.[key] ?? ''}</textarea>`
                  : `<input id="f-${key}" type="${type === 'number' ? 'number' : 'text'}" value="${existing?.[key] ?? ''}" />`}
              </div>`).join('')}
          </div>
        </div>
        <div class="modal-footer">
          ${existing ? '<button class="btn btn-danger" id="delete-record">Delete</button>' : ''}
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="save-record">Save</button>
        </div>
      </div>
    </div>`;

  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });

  root.querySelector('#save-record').addEventListener('click', async () => {
    const record = { id: existing?.id, demo: existing?.demo };
    let valid = true;
    schema.fields.forEach(([key, label, type, required]) => {
      const raw = root.querySelector(`#f-${key}`).value;
      if (required && !raw.trim()) valid = false;
      record[key] = type === 'number' ? (raw === '' ? 0 : Number(raw)) : raw;
    });
    if (!valid) { toast('Please fill required fields', 'error'); return; }
    await localDB.put(schema.store, record);
    toast(`${schema.title.slice(0, -1)} saved`, 'success');
    close();
    renderMaster(container, masterKey);
  });

  const delBtn = root.querySelector('#delete-record');
  if (delBtn) delBtn.addEventListener('click', async () => {
    await localDB.remove(schema.store, existing.id);
    toast(`${schema.title.slice(0, -1)} deleted`, 'success');
    close();
    renderMaster(container, masterKey);
  });
}
