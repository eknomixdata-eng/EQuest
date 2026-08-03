// ---------------------------------------------------------------------
// Users & Roles
// ---------------------------------------------------------------------
// IMPORTANT: this is a UI-level role simulation for organizing menus and
// demonstrating a permission model. It runs entirely client-side against
// IndexedDB, so it cannot be a real security boundary — anyone with
// DevTools access can bypass it. Genuine access control requires the
// Firebase Authentication + Firestore Security Rules layer described in
// the README's roadmap. Treat this as "who sees what menu," not "who can
// actually do what" until that backend ships.
import { localDB } from '../db/indexeddb.js';
import { toast } from '../app-utils.js';

export const ROLES = ['Super Admin', 'Admin', 'Accountant', 'Sales', 'Purchase', 'Payroll', 'Manager', 'Viewer'];

// Which top-level nav route keys each role can see. Roles not listed here
// default to "everything" (Super Admin / Admin). Keys map to app.js ROUTES.
export const ROLE_NAV_ALLOW = {
  'Accountant': ['dashboard', 'sales-invoice', 'purchase', 'receipt', 'payment', 'expense', 'income', 'journal', 'recurring',
    'customers', 'suppliers', 'items', 'chart-of-accounts', 'cost-centres', 'jobs', 'salesmen',
    'report-trial-balance', 'report-pl', 'report-bs', 'report-cash-flow', 'report-ratio', 'report-gl', 'report-day-book',
    'report-voucher-register', 'report-cash-book', 'report-bank-book', 'report-sales-register',
    'report-purchase-register', 'report-receipt-register', 'report-payment-register', 'report-journal-register',
    'report-expense-register', 'report-income-register', 'report-payroll-register', 'report-receivables',
    'report-payables', 'report-advances', 'report-statement', 'report-user-log'],
  'Sales': ['dashboard', 'sales-invoice', 'quotation', 'receipt', 'customers', 'items',
    'report-sales-register', 'report-receivables', 'report-advances', 'report-statement'],
  'Purchase': ['dashboard', 'purchase', 'payment', 'suppliers', 'items',
    'report-purchase-register', 'report-payables', 'report-statement'],
  'Payroll': ['dashboard', 'payroll-employees', 'payroll-processing', 'report-payroll-register'],
  'Manager': ['dashboard', 'report-trial-balance', 'report-pl', 'report-bs', 'report-cash-flow', 'report-ratio', 'report-gl',
    'report-day-book', 'report-voucher-register', 'report-cash-book', 'report-bank-book', 'report-sales-register',
    'report-purchase-register', 'report-receipt-register', 'report-payment-register', 'report-journal-register',
    'report-expense-register', 'report-income-register', 'report-payroll-register', 'report-receivables',
    'report-payables', 'report-advances', 'report-statement', 'report-user-log'],
  'Viewer': ['dashboard', 'report-trial-balance', 'report-pl', 'report-bs', 'report-cash-flow', 'report-ratio',
    'report-receivables', 'report-payables']
};

export function canSeeRoute(role, routeKey) {
  const allow = ROLE_NAV_ALLOW[role];
  return !allow || allow.includes(routeKey); // undefined allow-list = full access (Super Admin / Admin)
}

export async function getCurrentUser() {
  const rec = await localDB.get('settings', 'current-user');
  if (rec && rec.value) return rec.value;
  const users = await localDB.getAll('employees');
  const superAdmin = users.find((u) => u.role === 'Super Admin');
  return superAdmin ? { id: superAdmin.id, name: superAdmin.name, role: superAdmin.role } : { id: null, name: 'Super Admin', role: 'Super Admin' };
}

export async function setCurrentUser(user) {
  await localDB.put('settings', { id: 'current-user', value: user }, { noSync: true });
}

export async function seedDefaultUsersIfEmpty() {
  const existing = await localDB.getAll('employees');
  if (existing.some((u) => u.isSystemUser)) return;
  await localDB.put('employees', { id: 'user-super-admin', name: 'Super Admin', email: 'admin@eknomix.example', role: 'Super Admin', isSystemUser: true }, { noSync: true });
}

export async function renderUsersRoles(container) {
  const users = (await localDB.getAll('employees')).filter((u) => ROLES.includes(u.role));
  const current = await getCurrentUser();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">👥 Users &amp; Roles</div>
        <div class="page-subtitle">Menu-level role simulation — not a security boundary. See note below.</div>
      </div>
      <button class="btn btn-primary" id="add-user">+ Add User</button>
    </div>

    <div class="card" style="margin-bottom:16px; border-left: 4px solid var(--amber)">
      <div style="font-size:13px;color:var(--slate-500)">
        ⚠️ This app runs fully offline in your browser with no server-side authentication.
        Roles here control <b>which menu items appear</b> for whichever user is switched in below —
        they demonstrate the permission model from the spec, but anyone with browser DevTools can still
        reach any page directly. Real enforcement needs the Firebase Authentication + Firestore Security
        Rules layer noted in the README roadmap.
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="section-title">🔀 Switch Active User (for testing role-based menus)</div>
      <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
        <div class="field" style="min-width:220px">
          <label>Active User</label>
          <select id="switch-user">
            ${users.map((u) => `<option value="${u.id}" ${current.id === u.id ? 'selected' : ''}>${u.name} — ${u.role}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-teal" id="apply-switch">Switch</button>
      </div>
    </div>

    <div class="card">
      <div class="section-title">All Users</div>
      <table class="data-table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th style="width:130px"></th></tr></thead>
        <tbody>
          ${users.map((u) => `<tr>
            <td>${u.name} ${u.isSystemUser ? '<span class="badge badge-slate">system</span>' : ''}</td>
            <td>${u.email || '—'}</td>
            <td><span class="badge badge-blue">${u.role}</span></td>
            <td>
              <button class="btn btn-ghost btn-sm" data-edit="${u.id}">✏️</button>
              ${!u.isSystemUser ? `<button class="btn btn-ghost btn-sm" data-delete="${u.id}">🗑</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div id="user-modal-root"></div>
  `;

  container.querySelector('#add-user').addEventListener('click', () => openUserModal(container));
  container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openUserModal(container, b.dataset.edit)));
  container.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Remove this user?')) return;
    await localDB.remove('employees', b.dataset.delete);
    toast('User removed', 'success');
    renderUsersRoles(container);
  }));

  container.querySelector('#apply-switch').addEventListener('click', async () => {
    const userId = container.querySelector('#switch-user').value;
    const user = users.find((u) => u.id === userId);
    if (!user) return;
    await setCurrentUser({ id: user.id, name: user.name, role: user.role });
    toast(`Switched to ${user.name} (${user.role}) — reloading menu…`, 'success');
    window.dispatchEvent(new CustomEvent('eknomix-user-switched'));
    renderUsersRoles(container);
  });
}

async function openUserModal(container, id) {
  const existing = id ? await localDB.get('employees', id) : null;
  const root = container.querySelector('#user-modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <div class="modal-header"><strong>${existing ? 'Edit User' : 'New User'}</strong><button class="btn btn-ghost btn-sm" id="close-modal">✕</button></div>
        <div class="modal-body">
          <div class="form-row cols-2">
            <div class="field"><label>Name</label><input id="f-name" value="${existing?.name || ''}" /></div>
            <div class="field"><label>Email</label><input id="f-email" value="${existing?.email || ''}" /></div>
          </div>
          <div class="form-row cols-1">
            <div class="field"><label>Role</label>
              <select id="f-role">${ROLES.map((r) => `<option ${existing?.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="save-user">Save</button>
        </div>
      </div>
    </div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });
  root.querySelector('#save-user').addEventListener('click', async () => {
    const name = root.querySelector('#f-name').value.trim();
    if (!name) { toast('Name is required', 'error'); return; }
    await localDB.put('employees', {
      id: existing?.id, name, email: root.querySelector('#f-email').value,
      role: root.querySelector('#f-role').value, isSystemUser: existing?.isSystemUser || false
    });
    toast('User saved', 'success');
    close();
    renderUsersRoles(container);
  });
}
