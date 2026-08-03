import { localDB } from '../db/indexeddb.js';
import { getConfig, saveNumberingConfig, VOUCHER_TYPES } from '../core/numbering.js';
import { toast } from '../app-utils.js';

const SYSTEM_LEDGER_LABELS = {
  cash: 'Cash', bank: 'Bank', pettyCash: 'Petty Cash',
  debtorsControl: 'Accounts Receivable (Debtors)', creditorsControl: 'Accounts Payable (Creditors)',
  sales: 'Sales', purchases: 'Purchases', salesDiscount: 'Sales Discount Given', purchaseDiscount: 'Purchase Discount Received',
  inputTax: 'Input Tax Credit', outputTax: 'Output Tax Payable', freight: 'Freight & Forwarding',
  salary: 'Salary & Wages', roundOff: 'Round Off', tdsPayable: 'TDS Payable', salaryPayable: 'Salary Payable'
};

const TABS = [
  { key: 'company', label: 'Company' },
  { key: 'numbering', label: 'Numbering' },
  { key: 'accounting', label: 'Accounting Defaults' },
  { key: 'tax', label: 'Tax Configuration' },
  { key: 'backup', label: 'Backup & Restore' }
];

export async function renderSettings(container, tabParam) {
  const activeTab = TABS.some((t) => t.key === tabParam) ? tabParam : 'company';

  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">Settings</div><div class="page-subtitle">Company profile, numbering, accounting defaults, tax, and backup</div></div>
    </div>
    <div class="tag-filter" id="settings-tabs" style="margin-bottom:16px">
      ${TABS.map((t) => `<button data-tab="${t.key}" class="${t.key === activeTab ? 'active' : ''}">${t.label}</button>`).join('')}
    </div>
    <div id="settings-body"></div>
  `;

  container.querySelectorAll('#settings-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => { location.hash = `settings/${btn.dataset.tab}`; });
  });

  const body = container.querySelector('#settings-body');
  const renderers = { company: renderCompanyTab, numbering: renderNumberingTab, accounting: renderAccountingTab, tax: renderTaxTab, backup: renderBackupTab };
  await renderers[activeTab](body);
}

async function renderCompanyTab(body) {
  const company = (await localDB.get('companies', 'default-company')) || { id: 'default-company' };
  let logoDataUrl = company.logoDataUrl || '';
  let sealDataUrl = company.sealDataUrl || '';
  body.innerHTML = `
    <div class="card" style="max-width:640px">
      <div class="section-title">🏢 Company Profile</div>
      <div class="form-row cols-2">
        <div class="field">
          <label>Company Logo</label>
          <div style="display:flex;align-items:center;gap:14px">
            <div id="logo-preview" style="width:70px;height:70px;border:1px dashed var(--slate-300);border-radius:8px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--paper)">
              ${logoDataUrl ? `<img src="${logoDataUrl}" style="max-width:100%;max-height:100%;object-fit:contain" />` : '<span style="font-size:22px">🖼️</span>'}
            </div>
            <div>
              <input type="file" id="f-logo" accept="image/*" />
              ${logoDataUrl ? '<button class="btn btn-ghost btn-sm" id="remove-logo" style="margin-top:6px">Remove</button>' : ''}
            </div>
          </div>
        </div>
        <div class="field">
          <label>Company Seal / Stamp</label>
          <div style="display:flex;align-items:center;gap:14px">
            <div id="seal-preview" style="width:70px;height:70px;border:1px dashed var(--slate-300);border-radius:8px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--paper)">
              ${sealDataUrl ? `<img src="${sealDataUrl}" style="max-width:100%;max-height:100%;object-fit:contain" />` : '<span style="font-size:22px">🔏</span>'}
            </div>
            <div>
              <input type="file" id="f-seal" accept="image/*" />
              ${sealDataUrl ? '<button class="btn btn-ghost btn-sm" id="remove-seal" style="margin-top:6px">Remove</button>' : ''}
            </div>
          </div>
        </div>
        <div style="font-size:11px;color:var(--slate-500);grid-column:1/-1;margin-top:-6px">Both appear on invoices, quotations, bills, and printed reports</div>
        <div class="field"><label>Company Name</label><input id="f-name" value="${company.name || ''}" /></div>
        <div class="field"><label>Phone</label><input id="f-phone" value="${company.phone || ''}" /></div>
        <div class="field"><label>Email</label><input id="f-email" value="${company.email || ''}" /></div>
        <div class="field"><label>Website</label><input id="f-website" value="${company.website || ''}" /></div>
      </div>
      <div class="form-row cols-1">
        <div class="field"><label>Address</label><textarea id="f-address" rows="2">${company.address || ''}</textarea></div>
      </div>
      <div class="section-title" style="margin-top:8px">✍️ Authorised Signatory</div>
      <div class="form-row cols-2">
        <div class="field"><label>Signatory Name</label><input id="f-signatory-name" value="${company.signatoryName || ''}" placeholder="e.g. Jane Smith" /></div>
        <div class="field"><label>Designation</label><input id="f-signatory-designation" value="${company.signatoryDesignation || ''}" placeholder="e.g. Finance Director" /></div>
      </div>
      <div class="form-row cols-2">
        <div class="field"><label>Financial Year Starts</label>
          <select id="f-fy-start">
            ${['January','February','March','April','May','June','July','August','September','October','November','December']
              .map((m, i) => `<option value="${i + 1}" ${company.financialYearStartMonth === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
      </div>
      <button class="btn btn-primary" id="save-company">💾 Save Company Profile</button>
    </div>`;

  body.querySelector('#f-logo').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      logoDataUrl = reader.result;
      body.querySelector('#logo-preview').innerHTML = `<img src="${logoDataUrl}" style="max-width:100%;max-height:100%;object-fit:contain" />`;
    };
    reader.readAsDataURL(file);
  });
  body.querySelector('#remove-logo')?.addEventListener('click', () => {
    logoDataUrl = '';
    body.querySelector('#logo-preview').innerHTML = '<span style="font-size:22px">🖼️</span>';
  });
  body.querySelector('#f-seal').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      sealDataUrl = reader.result;
      body.querySelector('#seal-preview').innerHTML = `<img src="${sealDataUrl}" style="max-width:100%;max-height:100%;object-fit:contain" />`;
    };
    reader.readAsDataURL(file);
  });
  body.querySelector('#remove-seal')?.addEventListener('click', () => {
    sealDataUrl = '';
    body.querySelector('#seal-preview').innerHTML = '<span style="font-size:22px">🔏</span>';
  });

  body.querySelector('#save-company').addEventListener('click', async () => {
    await localDB.put('companies', {
      id: 'default-company',
      name: body.querySelector('#f-name').value,
      phone: body.querySelector('#f-phone').value,
      email: body.querySelector('#f-email').value,
      website: body.querySelector('#f-website').value,
      address: body.querySelector('#f-address').value,
      financialYearStartMonth: Number(body.querySelector('#f-fy-start').value),
      signatoryName: body.querySelector('#f-signatory-name').value,
      signatoryDesignation: body.querySelector('#f-signatory-designation').value,
      logoDataUrl,
      sealDataUrl
    });
    toast('Company profile saved', 'success');
    window.dispatchEvent(new CustomEvent('eknomix-company-updated'));
  });
}

async function renderNumberingTab(body) {
  const configs = await Promise.all(VOUCHER_TYPES.map((vt) => getConfig(vt)));
  body.innerHTML = `
    <div class="card">
      <div class="section-title">Document Numbering</div>
      <table class="data-table">
        <thead><tr><th>Voucher Type</th><th>Prefix</th><th>Suffix</th><th>Starting Number</th><th>Padding</th><th>Reset on Financial Year</th><th style="width:70px"></th></tr></thead>
        <tbody>
          ${VOUCHER_TYPES.map((vt, i) => {
            const c = configs[i];
            return `<tr data-vt="${vt}">
              <td>${vt}</td>
              <td><input class="n-prefix" value="${c.prefix || ''}" style="width:80px" /></td>
              <td><input class="n-suffix" value="${c.suffix || ''}" style="width:80px" /></td>
              <td><input class="n-start" type="number" value="${c.start || 1}" style="width:80px" /></td>
              <td><input class="n-padding" type="number" value="${c.padding || 4}" style="width:60px" /></td>
              <td><input class="n-reset" type="checkbox" ${c.resetOnFY ? 'checked' : ''} style="width:auto" /></td>
              <td><button class="btn btn-ghost btn-sm n-save">Save</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;

  body.querySelectorAll('tr[data-vt]').forEach((tr) => {
    tr.querySelector('.n-save').addEventListener('click', async () => {
      const vt = tr.dataset.vt;
      await saveNumberingConfig(vt, {
        prefix: tr.querySelector('.n-prefix').value,
        suffix: tr.querySelector('.n-suffix').value,
        start: Number(tr.querySelector('.n-start').value) || 1,
        padding: Number(tr.querySelector('.n-padding').value) || 4,
        resetOnFY: tr.querySelector('.n-reset').checked
      });
      toast(`Numbering for ${vt} saved`, 'success');
    });
  });
}

async function renderAccountingTab(body) {
  const ledgers = await localDB.getAll('ledgers');
  body.innerHTML = `
    <div class="card">
      <div class="section-title">Default Ledger Mapping</div>
      <div class="page-subtitle" style="margin-bottom:14px">These map each accounting role to a real ledger. Sales Invoices, Purchases, Expenses, Receipts and Payments all post through these — rename or reassign them here without touching any transaction logic.</div>
      <table class="data-table">
        <thead><tr><th>Role</th><th>Assigned Ledger</th></tr></thead>
        <tbody>
          ${Object.entries(SYSTEM_LEDGER_LABELS).map(([key, label]) => {
            const current = ledgers.find((l) => l.system === key);
            return `<tr data-key="${key}">
              <td>${label}</td>
              <td><select class="role-ledger">
                <option value="">— none —</option>
                ${ledgers.map((l) => `<option value="${l.id}" ${current?.id === l.id ? 'selected' : ''}>${l.name}</option>`).join('')}
              </select></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
      <button class="btn btn-primary" id="save-mapping" style="margin-top:14px">Save Ledger Mapping</button>
    </div>`;

  body.querySelector('#save-mapping').addEventListener('click', async () => {
    const rows = body.querySelectorAll('tr[data-key]');
    for (const row of rows) {
      const key = row.dataset.key;
      const chosenLedgerId = row.querySelector('.role-ledger').value;
      // Clear this system tag from whichever ledger currently holds it, then assign to the chosen one.
      const prevHolder = ledgers.find((l) => l.system === key);
      if (prevHolder && prevHolder.id !== chosenLedgerId) {
        prevHolder.system = null;
        await localDB.put('ledgers', prevHolder);
      }
      if (chosenLedgerId) {
        const target = await localDB.get('ledgers', chosenLedgerId);
        target.system = key;
        await localDB.put('ledgers', target);
      }
    }
    toast('Ledger mapping saved', 'success');
  });
}

async function renderTaxTab(body) {
  const taxConfig = (await localDB.get('settings', 'tax-config')) || { id: 'tax-config', mode: 'NOT_APPLICABLE', companyState: '' };
  body.innerHTML = `
    <div class="card" style="max-width:560px">
      <div class="section-title">Tax Configuration</div>
      <div class="form-row cols-1">
        <div class="field"><label>Tax Mode</label>
          <select id="f-tax-mode">
            ${['NOT_APPLICABLE', 'GST', 'VAT', 'SALES_TAX', 'CUSTOM'].map((m) => `<option value="${m}" ${taxConfig.mode === m ? 'selected' : ''}>${m.replace('_', ' ')}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Company State / Region (for CGST/SGST vs IGST determination)</label>
          <input id="f-company-state" value="${taxConfig.companyState || ''}" placeholder="e.g. Maharashtra, California, Doha" />
        </div>
      </div>
      <div class="page-subtitle" style="margin-bottom:14px">
        When Tax Mode is "Not Applicable", invoice tax fields remain available but are treated as optional overrides only —
        no tax is assumed by default. Setting GST/VAT/Sales Tax here is informational for now; per-line tax % on each
        invoice and bill is what actually posts to Output/Input Tax.
      </div>
      <button class="btn btn-primary" id="save-tax">Save Tax Configuration</button>
    </div>`;

  body.querySelector('#save-tax').addEventListener('click', async () => {
    await localDB.put('settings', {
      id: 'tax-config',
      mode: body.querySelector('#f-tax-mode').value,
      companyState: body.querySelector('#f-company-state').value
    });
    toast('Tax configuration saved', 'success');
  });
}

const BACKUP_STORES = ['companies','ledgers','customers','suppliers','items','costCentres','jobs','salesmen',
  'invoices','quotations','purchases','receipts','payments','expenses','incomes','journals','journalLines',
  'employees','payrollEmployees','payslips','recurringTemplates','counters','settings'];

function isBackupDue(lastBackupAt, frequency) {
  if (!lastBackupAt) return true;
  const last = new Date(lastBackupAt);
  const now = new Date();
  const daysSince = (now - last) / 86400000;
  if (frequency === 'Daily') return daysSince >= 1;
  if (frequency === 'Weekly') return daysSince >= 7;
  if (frequency === 'Monthly') return daysSince >= 30;
  return false;
}

/** Called once at boot. Silently triggers a backup download if auto-backup is enabled and overdue. */
export async function runAutoBackupCheck() {
  const autoBackup = await localDB.get('settings', 'auto-backup');
  if (!autoBackup || !autoBackup.enabled) return false;
  if (!isBackupDue(autoBackup.lastBackupAt, autoBackup.frequency)) return false;

  const dump = {};
  for (const s of BACKUP_STORES) dump[s] = await localDB.getAll(s);
  const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  const company = (await localDB.get('companies', 'default-company')) || {};
  const safeName = (company.name || 'eknomix').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const filename = `${safeName}-backup-${new Date().toISOString().slice(0, 10)}.json`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);

  await localDB.put('settings', { ...autoBackup, lastBackupAt: new Date().toISOString() }, { noSync: true });
  return true;
}

async function renderBackupTab(body) {
  const autoBackup = (await localDB.get('settings', 'auto-backup')) || { id: 'auto-backup', enabled: false, frequency: 'Weekly', lastBackupAt: null };
  const fsApiSupported = 'showDirectoryPicker' in window;

  body.innerHTML = `
    <div class="grid grid-2" style="margin-bottom:16px">
      <div class="card">
        <div class="section-title">⬇ Export Backup</div>
        <p style="color:var(--slate-500);font-size:13px;margin:0 0 14px">Downloads every record in this browser's local database as a single JSON file you can store safely or move to another device.</p>
        <button class="btn btn-primary" id="export-backup">⬇ Download Backup (.json)</button>
      </div>
      <div class="card">
        <div class="section-title">⬆ Restore Backup</div>
        <p style="color:var(--slate-500);font-size:13px;margin:0 0 14px">Restores data from a previously exported .json file. Existing records with matching IDs will be overwritten.</p>
        <input type="file" id="import-file" accept="application/json" style="margin-bottom:10px" />
        <br/><button class="btn btn-danger" id="import-backup">⬆ Restore From File</button>
      </div>
    </div>

    <div class="card">
      <div class="section-title">🔄 Auto Backup</div>
      <p style="color:var(--slate-500);font-size:13px;margin:0 0 14px">
        When enabled, a fresh backup downloads automatically the first time you open the app after the chosen interval has passed.
        ${fsApiSupported
          ? 'Your browser supports saving straight to a folder you pick, so files land there instead of the Downloads folder.'
          : 'This browser will use a normal file download each time (folder auto-save needs Chrome or Edge).'}
      </p>
      <div class="form-row cols-2">
        <div class="field">
          <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="f-auto-enabled" ${autoBackup.enabled ? 'checked' : ''} style="width:auto" /> Enable Auto Backup</label>
        </div>
        <div class="field"><label>Frequency</label>
          <select id="f-auto-frequency">${['Daily', 'Weekly', 'Monthly'].map((f) => `<option ${autoBackup.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
        </div>
      </div>
      <div style="font-size:12.5px;color:var(--slate-500);margin-bottom:12px">
        Last backup: <b>${autoBackup.lastBackupAt ? new Date(autoBackup.lastBackupAt).toLocaleString() : 'Never'}</b>
        ${autoBackup.folderName ? ` · Saving to folder: <b>📁 ${autoBackup.folderName}</b>` : ''}
      </div>
      ${fsApiSupported ? `<button class="btn btn-teal" id="pick-folder" style="margin-right:8px">📁 Choose Backup Folder</button>` : ''}
      <button class="btn btn-primary" id="save-auto-backup">💾 Save Auto Backup Settings</button>
    </div>`;

  const STORES = ['companies','ledgers','customers','suppliers','items','costCentres','jobs','salesmen',
    'invoices','quotations','purchases','receipts','payments','expenses','incomes','journals','journalLines',
    'employees','payrollEmployees','payslips','recurringTemplates','counters','settings'];

  async function buildBackupBlob() {
    const dump = {};
    for (const s of STORES) dump[s] = await localDB.getAll(s);
    return new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  }

  async function backupFilename() {
    const company = (await localDB.get('companies', 'default-company')) || {};
    const safeName = (company.name || 'eknomix').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    return `${safeName}-backup-${new Date().toISOString().slice(0, 10)}.json`;
  }

  body.querySelector('#export-backup').addEventListener('click', async () => {
    const blob = await buildBackupBlob();
    const filename = await backupFilename();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast('Backup downloaded', 'success');
  });

  body.querySelector('#import-backup').addEventListener('click', async () => {
    const file = body.querySelector('#import-file').files[0];
    if (!file) { toast('Choose a backup file first', 'error'); return; }
    try {
      const text = await file.text();
      const dump = JSON.parse(text);
      for (const storeName of Object.keys(dump)) {
        if (!STORES.includes(storeName)) continue;
        for (const record of dump[storeName]) {
          await localDB.put(storeName, record, { noSync: true });
        }
      }
      toast('Backup restored — reload the page to see all changes', 'success');
    } catch (err) {
      toast('Restore failed: ' + err.message, 'error');
    }
  });

  let pickedDirHandle = null;
  body.querySelector('#pick-folder')?.addEventListener('click', async () => {
    try {
      pickedDirHandle = await window.showDirectoryPicker();
      await localDB.put('settings', { ...autoBackup, id: 'auto-backup', folderName: pickedDirHandle.name });
      toast(`Backup folder set to "${pickedDirHandle.name}"`, 'success');
      renderBackupTab(body);
    } catch (e) {
      if (e.name !== 'AbortError') toast('Could not access that folder: ' + e.message, 'error');
    }
  });

  body.querySelector('#save-auto-backup').addEventListener('click', async () => {
    await localDB.put('settings', {
      id: 'auto-backup',
      enabled: body.querySelector('#f-auto-enabled').checked,
      frequency: body.querySelector('#f-auto-frequency').value,
      lastBackupAt: autoBackup.lastBackupAt,
      folderName: autoBackup.folderName || null
    });
    toast('Auto backup settings saved', 'success');
  });
}
