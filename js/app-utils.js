// ---------------------------------------------------------------------
// Shared helpers: formatting, dates, toasts, small DOM utilities
// ---------------------------------------------------------------------
import { localDB } from './db/indexeddb.js';

export function fmtMoney(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  return sign + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Returns {from, to} ISO date strings for a named period label. */
export function periodRange(label, customFrom, customTo) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const iso = (dt) => dt.toISOString().slice(0, 10);
  switch (label) {
    case 'Today': return { from: iso(new Date(y, m, d)), to: iso(new Date(y, m, d)) };
    case 'Yesterday': { const yst = new Date(y, m, d - 1); return { from: iso(yst), to: iso(yst) }; }
    case 'This Week': { const day = now.getDay() || 7; return { from: iso(new Date(y, m, d - day + 1)), to: iso(now) }; }
    case 'This Month': return { from: iso(new Date(y, m, 1)), to: iso(now) };
    case 'This Year': return { from: iso(new Date(y, 0, 1)), to: iso(now) };
    case 'Financial Year': { const fy = m >= 3 ? y : y - 1; return { from: iso(new Date(fy, 3, 1)), to: iso(now) }; }
    case 'Custom': return { from: customFrom || iso(new Date(y, m, 1)), to: customTo || iso(now) };
    default: return { from: iso(new Date(y, m, 1)), to: iso(now) };
  }
}

let toastRoot = null;
export function toast(message, type = 'info') {
  if (!toastRoot) {
    toastRoot = document.createElement('div');
    toastRoot.className = 'toast-stack';
    document.body.appendChild(toastRoot);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  });
  (Array.isArray(children) ? children : [children]).forEach((c) => {
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return node;
}

export function uid(prefix = 'r') {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Fetches the saved company profile (name/address/contact/logo) for use in print headers. */
export async function getCompanyBranding() {
  const c = (await localDB.get('companies', 'default-company')) || {};
  return {
    name: c.name || 'My Company',
    address: c.address || '',
    phone: c.phone || '',
    email: c.email || '',
    website: c.website || '',
    logoDataUrl: c.logoDataUrl || '',
    sealDataUrl: c.sealDataUrl || '',
    signatoryName: c.signatoryName || '',
    signatoryDesignation: c.signatoryDesignation || ''
  };
}

/**
 * Opens a clean, branded printable window for any voucher or report.
 * @param {Object} opts
 * @param {string} opts.docType - e.g. "Tax Invoice", "Purchase Bill", "Sales Register"
 * @param {string} [opts.docNumber]
 * @param {string} [opts.date]
 * @param {Array<[string,string]>} [opts.meta] - extra label/value pairs (party name, status, etc.)
 * @param {string} opts.bodyHtml - the document-specific content (items table, totals, report rows)
 * @param {boolean} [opts.showSignature] - show the seal/authorised-signatory block (default true)
 */
export async function printDocument(opts) {
  const brand = await getCompanyBranding();
  const win = window.open('', '_blank');
  const printedAt = new Date().toLocaleString();
  const showSignature = opts.showSignature !== false && (brand.sealDataUrl || brand.signatoryName);
  win.document.write(`
    <html><head><title>${brand.name} — ${opts.docType}${opts.docNumber ? ' ' + opts.docNumber : ''}</title>
    <style>
      * { box-sizing: border-box; }
      body{font-family:'Segoe UI',Arial,sans-serif;padding:0;color:#0F1B2D;background:#EDF1F5}
      .page{max-width:800px;margin:24px auto;background:#fff;padding:34px 38px;box-shadow:0 1px 4px rgba(15,27,45,0.12)}
      .doc-header{display:flex;align-items:flex-start;justify-content:space-between;border-bottom:3px solid #0F7A6C;padding-bottom:16px;margin-bottom:18px}
      .doc-header .brand{display:flex;align-items:center;gap:12px}
      .doc-header img{max-height:56px;max-width:140px;object-fit:contain}
      .doc-header .brand-text h1{margin:0;font-size:19px;color:#0F1B2D;letter-spacing:-0.01em}
      .doc-header .brand-text .contact{font-size:11.5px;color:#5B6B82;margin-top:4px;line-height:1.6}
      .doc-header .doc-title{text-align:right}
      .doc-header .doc-title h2{margin:0;font-size:18px;color:#0F7A6C;letter-spacing:0.01em}
      .doc-header .doc-title .meta{font-size:12px;color:#5B6B82;margin-top:5px;line-height:1.5}
      .meta-strip{background:#F7F9FB;border-radius:6px;padding:10px 14px;margin-bottom:14px;font-size:13px}
      table{width:100%;border-collapse:collapse;margin-top:6px}
      th,td{border:1px solid #E2E8F0;padding:8px 10px;font-size:13px;text-align:left}
      thead th{background:#0F1B2D;color:#fff;font-weight:600;font-size:11.5px;text-transform:uppercase;letter-spacing:0.03em;border-color:#0F1B2D}
      tbody tr:nth-child(even){background:#F7F9FB}
      .status-pill-print{display:inline-block;padding:4px 12px;border-radius:999px;font-size:11.5px;font-weight:700;letter-spacing:0.02em}
      .status-pill-print.due{background:#FAE1DF;color:#B3261E}
      .status-pill-print.paid{background:#DCF4EF;color:#0B5C51}
      .num{text-align:right;font-variant-numeric:tabular-nums}
      .totals{width:300px;margin-left:auto;margin-top:16px;border-top:2px solid #0F1B2D;padding-top:8px}
      .totals div{display:flex;justify-content:space-between;padding:4px 0;font-size:13px}
      .totals b{color:#0F7A6C;font-size:15px}
      .signature-block{display:flex;justify-content:space-between;align-items:flex-end;margin-top:56px;padding-top:14px}
      .signature-seal{display:flex;align-items:center}
      .signature-seal img{max-height:80px;max-width:80px;object-fit:contain;opacity:0.9}
      .signature-authorised{text-align:center;min-width:180px}
      .signature-authorised .sig-line{border-top:1px solid #94A3B8;margin-bottom:6px;padding-top:6px}
      .signature-authorised .sig-name{font-weight:700;font-size:13px;color:#0F1B2D}
      .signature-authorised .sig-role{font-size:11px;color:#5B6B82}
      .print-footer{margin-top:26px;padding-top:10px;border-top:1px solid #E2E8F0;font-size:10.5px;color:#94A3B8;display:flex;justify-content:space-between}
      @media print { body{background:#fff} .page{box-shadow:none;margin:0;max-width:none} }
    </style></head><body><div class="page">
    <div class="doc-header">
      <div class="brand">
        ${brand.logoDataUrl ? `<img src="${brand.logoDataUrl}" />` : ''}
        <div class="brand-text">
          <h1>🏢 ${brand.name}</h1>
          <div class="contact">
            ${brand.address ? `📍 ${brand.address}<br/>` : ''}
            ${brand.phone ? `📞 ${brand.phone} &nbsp; ` : ''}${brand.email ? `✉️ ${brand.email} &nbsp; ` : ''}${brand.website ? `🌐 ${brand.website}` : ''}
          </div>
        </div>
      </div>
      <div class="doc-title">
        <h2>${opts.docType}</h2>
        <div class="meta">
          ${opts.docNumber ? `#${opts.docNumber}<br/>` : ''}
          ${opts.date ? fmtDate(opts.date) : ''}
        </div>
      </div>
    </div>
    ${(opts.meta || []).length ? `<div class="meta-strip">${opts.meta.map(([k, v]) => `<b>${k}:</b> ${v} &nbsp;&nbsp; `).join('')}</div>` : ''}
    ${opts.bodyHtml}
    ${showSignature ? `
    <div class="signature-block">
      <div class="signature-seal">${brand.sealDataUrl ? `<img src="${brand.sealDataUrl}" />` : ''}</div>
      <div class="signature-authorised">
        <div class="sig-line">${brand.signatoryName ? `<div class="sig-name">${brand.signatoryName}</div>` : ''}</div>
        <div class="sig-role">${brand.signatoryDesignation || 'Authorised Signatory'}</div>
      </div>
    </div>` : ''}
    <div class="print-footer"><span>Generated by ${brand.name} via Eknomix ERP Lite</span><span>Printed ${printedAt}</span></div>
    </div>
    <script>window.print()<\/script>
    </body></html>`);
  win.document.close();
}

/** Parses CSV text into an array of row objects keyed by the header row. Handles quoted fields with commas. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else { field += c; }
    } else if (c === '"') { inQuotes = true; }
    else if (c === ',') { pushField(); }
    else if (c === '\n') { if (text[i - 1] !== '\r' || field !== '') pushRow(); }
    else if (c === '\r') { /* skip, \n handles the row break */ }
    else { field += c; }
  }
  if (field !== '' || row.length) pushRow();

  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== '')).map((r) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (r[i] || '').trim(); });
    return obj;
  });
}
export function downloadCsv(filename, headers, rows) {
  const escape = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : filename + '.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/** Shares a short text summary via the Web Share API (mobile/modern browsers), falling back to clipboard copy. */
export async function shareText(title, text) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; }
    catch (e) { if (e.name === 'AbortError') return; /* fall through to clipboard on other errors */ }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard — paste it anywhere to share', 'success');
  } catch (e) {
    toast('Sharing is not available in this browser', 'error');
  }
}

/**
 * Renders a filter bar card (date range + cost centre + salesman) above a report/register.
 * Calls onApply(filters) on load and whenever "Apply" is clicked.
 * @param {HTMLElement} container
 * @param {{costCentres:Array, salesmen:Array, showCostCentre?:boolean, showSalesman?:boolean}} opts
 * @param {Function} onApply - receives {from, to, costCentreId, salesmanId}
 */
export function renderFilterBar(container, opts, onApply) {
  const showCC = opts.showCostCentre !== false;
  const showSM = opts.showSalesman !== false;
  const root = document.createElement('div');
  root.className = 'card filter-bar';
  root.innerHTML = `
    <div class="filter-bar-row">
      <div class="field"><label>From</label><input type="date" class="fb-from" value="${opts.from || ''}" /></div>
      <div class="field"><label>To</label><input type="date" class="fb-to" value="${opts.to || ''}" /></div>
      ${showCC ? `<div class="field"><label>Cost Centre</label><select class="fb-cc"><option value="">All</option>${(opts.costCentres || []).map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}</select></div>` : ''}
      ${showSM ? `<div class="field"><label>Salesman</label><select class="fb-sm"><option value="">All</option>${(opts.salesmen || []).map((s) => `<option value="${s.id}">${s.name}</option>`).join('')}</select></div>` : ''}
      <button class="btn btn-primary fb-apply">🔍 Apply Filters</button>
      <button class="btn btn-ghost fb-reset">Reset</button>
    </div>
  `;
  container.prepend(root);

  const getFilters = () => ({
    from: root.querySelector('.fb-from').value || null,
    to: root.querySelector('.fb-to').value || null,
    costCentreId: showCC ? (root.querySelector('.fb-cc').value || null) : null,
    salesmanId: showSM ? (root.querySelector('.fb-sm').value || null) : null
  });

  root.querySelector('.fb-apply').addEventListener('click', () => onApply(getFilters()));
  root.querySelector('.fb-reset').addEventListener('click', () => {
    root.querySelector('.fb-from').value = '';
    root.querySelector('.fb-to').value = '';
    if (showCC) root.querySelector('.fb-cc').value = '';
    if (showSM) root.querySelector('.fb-sm').value = '';
    onApply(getFilters());
  });

  return getFilters;
}

/** Wires up every [data-route-link] element in a container to navigate via the hash router.
 *  Call this once after setting innerHTML in any render function that includes deep links. */
export function bindDeepLinks(container) {
  container.querySelectorAll('[data-route-link]').forEach((node) => {
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      location.hash = node.dataset.routeLink;
    });
  });
}

/**
 * Renders a <select> whose last option is "+ Add New …". Picking it opens a small
 * inline modal built from `fields`, saves the record to `storeName` via localDB,
 * then re-renders the select with the new record selected. Used everywhere a form
 * needs a Customer/Supplier/Item/Ledger/Cost Centre/etc. picker so the person never
 * has to leave the form to create a missing master record.
 *
 * @param {HTMLElement} mountPoint - element whose innerHTML becomes the <select>
 * @param {Object} opts
 * @param {string} opts.id - id to give the rendered <select>
 * @param {Array<{id:string,name:string}>} opts.options - current choices
 * @param {string} [opts.selected] - id to preselect
 * @param {string} opts.storeName - localDB store to save new records into
 * @param {string} opts.addLabel - e.g. "Add New Customer"
 * @param {Array<[key,label,type,required]>} opts.fields - quick-add form fields
 * @param {Function} [opts.onChange] - called with the new value whenever selection changes (including after quick-add)
 */
export async function renderSelectWithAdd(mountPoint, opts) {
  let options = opts.options;

  function draw() {
    mountPoint.innerHTML = `
      <select id="${opts.id}">
        <option value="">${opts.placeholder || 'Select…'}</option>
        ${options.map((o) => `<option value="${o.id}" ${o.id === opts.selected ? 'selected' : ''}>${o.name}</option>`).join('')}
        <option value="__add_new__">+ ${opts.addLabel}</option>
      </select>
      <div class="quick-add-modal-root"></div>
    `;
    const select = mountPoint.querySelector(`#${opts.id}`);
    select.addEventListener('change', async (e) => {
      if (e.target.value === '__add_new__') {
        e.target.value = opts.selected || '';
        const created = await openQuickAddModal(mountPoint.querySelector('.quick-add-modal-root'), opts.addLabel, opts.fields);
        if (created) {
          const saved = await localDB.put(opts.storeName, created);
          options = [...options, { id: saved.id, name: saved.name }];
          opts.selected = saved.id;
          draw();
          if (opts.onChange) opts.onChange(saved.id, saved);
        }
        return;
      }
      opts.selected = e.target.value;
      if (opts.onChange) opts.onChange(e.target.value, null);
    });
  }
  draw();
  return () => mountPoint.querySelector(`#${opts.id}`);
}

function openQuickAddModal(root, title, fields) {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="modal-backdrop" id="qa-backdrop">
        <div class="modal" style="max-width:420px">
          <div class="modal-header"><strong>${title}</strong><button class="btn btn-ghost btn-sm" id="qa-close">✕</button></div>
          <div class="modal-body">
            ${fields.map(([key, label, type]) => `
              <div class="field" style="margin-bottom:10px">
                <label>${label}</label>
                <input id="qa-${key}" type="${type === 'number' ? 'number' : 'text'}" />
              </div>`).join('')}
          </div>
          <div class="modal-footer">
            <button class="btn" id="qa-cancel">Cancel</button>
            <button class="btn btn-primary" id="qa-save">Add</button>
          </div>
        </div>
      </div>`;
    const close = (result) => { root.innerHTML = ''; resolve(result); };
    root.querySelector('#qa-close').addEventListener('click', () => close(null));
    root.querySelector('#qa-cancel').addEventListener('click', () => close(null));
    root.querySelector('#qa-backdrop').addEventListener('click', (e) => { if (e.target.id === 'qa-backdrop') close(null); });
    root.querySelector('#qa-save').addEventListener('click', () => {
      const record = {};
      let valid = true;
      fields.forEach(([key, label, type, required]) => {
        const raw = root.querySelector(`#qa-${key}`).value;
        if (required && !raw.trim()) valid = false;
        record[key] = type === 'number' ? (raw === '' ? 0 : Number(raw)) : raw;
      });
      if (!valid) { toast('Please fill required fields', 'error'); return; }
      close(record);
    });
  });
}
