import { localDB } from '../db/indexeddb.js';
import { postJournal } from '../core/accounting-engine.js';
import { systemLedger } from '../core/seed-data.js';
import { nextNumber } from '../core/numbering.js';
import { fmtMoney, fmtDate, todayISO, toast, printDocument } from '../app-utils.js';

// ---------------------------- Employee Master ----------------------------
export async function renderEmployeeMaster(container) {
  const employees = (await localDB.getAll('payrollEmployees')).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">🧑‍💼 Employee Master</div><div class="page-subtitle">${employees.length} employee${employees.length === 1 ? '' : 's'}</div></div>
      <button class="btn btn-navy" id="add-employee">+ Add Employee</button>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Name</th><th>Designation</th><th>Bank</th><th class="num">Basic</th><th class="num">Gross</th><th>Status</th><th style="width:100px"></th></tr></thead>
        <tbody>
          ${employees.length ? employees.map((e) => `<tr>
            <td>${e.name}</td><td>${e.designation || '—'}</td><td>${e.bankName || '—'}</td>
            <td class="num">${fmtMoney(e.basicSalary)}</td>
            <td class="num">${fmtMoney((e.basicSalary || 0) + (e.hra || 0) + (e.allowances || 0))}</td>
            <td><span class="badge ${e.active !== false ? 'badge-green' : 'badge-slate'}">${e.active !== false ? '✅ Active' : '⏸ Inactive'}</span></td>
            <td><button class="btn btn-ghost btn-sm" data-edit="${e.id}">✏️</button></td>
          </tr>`).join('') : `<tr><td colspan="7"><div class="empty-state"><div class="icon">🧑‍💼</div>No employees yet. Add your team to start running payroll.</div></td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="emp-modal-root"></div>
  `;
  container.querySelector('#add-employee').addEventListener('click', () => openEmployeeModal(container));
  container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openEmployeeModal(container, b.dataset.edit)));
}

async function openEmployeeModal(container, id) {
  const existing = id ? await localDB.get('payrollEmployees', id) : null;
  const root = container.querySelector('#emp-modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <div class="modal-header"><strong>${existing ? 'Edit Employee' : 'New Employee'}</strong><button class="btn btn-ghost btn-sm" id="close-modal">✕</button></div>
        <div class="modal-body">
          <div class="form-row cols-2">
            <div class="field"><label>Full Name</label><input id="f-name" value="${existing?.name || ''}" /></div>
            <div class="field"><label>Designation</label><input id="f-designation" value="${existing?.designation || ''}" /></div>
            <div class="field"><label>Joining Date</label><input id="f-joining" type="date" value="${existing?.joiningDate || todayISO()}" /></div>
            <div class="field"><label>Mobile</label><input id="f-mobile" value="${existing?.mobile || ''}" /></div>
            <div class="field"><label>Bank Name</label><input id="f-bank-name" value="${existing?.bankName || ''}" /></div>
            <div class="field"><label>Bank Account #</label><input id="f-bank-acc" value="${existing?.bankAccount || ''}" /></div>
            <div class="field"><label>Basic Salary</label><input id="f-basic" type="number" value="${existing?.basicSalary || 0}" /></div>
            <div class="field"><label>HRA</label><input id="f-hra" type="number" value="${existing?.hra || 0}" /></div>
            <div class="field"><label>Other Allowances</label><input id="f-allowances" type="number" value="${existing?.allowances || 0}" /></div>
            <div class="field"><label>Standard Deductions</label><input id="f-deductions" type="number" value="${existing?.deductions || 0}" /></div>
            <div class="field" style="grid-column:1/-1"><label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="f-active" ${existing?.active !== false ? 'checked' : ''} style="width:auto" /> Active</label></div>
          </div>
        </div>
        <div class="modal-footer">
          ${existing ? '<button class="btn btn-danger" id="delete-emp">Delete</button>' : ''}
          <button class="btn" id="cancel-modal">Cancel</button>
          <button class="btn btn-primary" id="save-emp">Save</button>
        </div>
      </div>
    </div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('#close-modal').addEventListener('click', close);
  root.querySelector('#cancel-modal').addEventListener('click', close);
  root.querySelector('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') close(); });
  root.querySelector('#save-emp').addEventListener('click', async () => {
    const name = root.querySelector('#f-name').value.trim();
    if (!name) { toast('Name is required', 'error'); return; }
    await localDB.put('payrollEmployees', {
      id: existing?.id, name,
      designation: root.querySelector('#f-designation').value,
      joiningDate: root.querySelector('#f-joining').value,
      mobile: root.querySelector('#f-mobile').value,
      bankName: root.querySelector('#f-bank-name').value,
      bankAccount: root.querySelector('#f-bank-acc').value,
      basicSalary: Number(root.querySelector('#f-basic').value) || 0,
      hra: Number(root.querySelector('#f-hra').value) || 0,
      allowances: Number(root.querySelector('#f-allowances').value) || 0,
      deductions: Number(root.querySelector('#f-deductions').value) || 0,
      active: root.querySelector('#f-active').checked
    });
    toast('Employee saved', 'success');
    close();
    renderEmployeeMaster(container);
  });
  root.querySelector('#delete-emp')?.addEventListener('click', async () => {
    await localDB.remove('payrollEmployees', existing.id);
    toast('Employee removed', 'success');
    close();
    renderEmployeeMaster(container);
  });
}

// ---------------------------- Salary Processing ----------------------------
function currentPeriod() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export async function renderSalaryProcessing(container) {
  const period = container.dataset.period || currentPeriod();
  const [employees, allPayslips] = await Promise.all([localDB.getAll('payrollEmployees'), localDB.getAll('payslips')]);
  const activeEmployees = employees.filter((e) => e.active !== false);
  const payslips = allPayslips.filter((p) => p.period === period);
  const alreadyProcessed = payslips.length > 0;

  const totalGross = payslips.reduce((s, p) => s + p.gross, 0);
  const totalNet = payslips.reduce((s, p) => s + p.net, 0);
  const totalDeductions = payslips.reduce((s, p) => s + p.deductions, 0);
  const paidCount = payslips.filter((p) => p.status === 'Paid').length;
  const workingDays = container.dataset.workingDays || 30;

  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">💼 Salary Processing</div><div class="page-subtitle">${activeEmployees.length} active employee${activeEmployees.length === 1 ? '' : 's'}</div></div>
      <div style="display:flex;gap:8px;align-items:center">
        <input type="month" id="period-picker" value="${period}" />
      </div>
    </div>

    ${payslips.length ? `
    <div class="grid report-kpis" style="margin-bottom:16px">
      <div class="card report-kpi rk-blue"><div class="kpi-label">💰 Gross Pay</div><div class="kpi-value" style="font-size:20px">${fmtMoney(totalGross)}</div></div>
      <div class="card report-kpi rk-amber"><div class="kpi-label">➖ Deductions</div><div class="kpi-value" style="font-size:20px">${fmtMoney(totalDeductions)}</div></div>
      <div class="card report-kpi rk-teal"><div class="kpi-label">✅ Net Pay</div><div class="kpi-value" style="font-size:20px">${fmtMoney(totalNet)}</div></div>
      <div class="card report-kpi rk-purple"><div class="kpi-label">🏦 Paid</div><div class="kpi-value" style="font-size:20px">${paidCount} / ${payslips.length}</div></div>
    </div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>Employee</th><th class="num">Basic</th><th class="num">HRA</th><th class="num">Allowances</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net Pay</th><th>Status</th><th style="width:130px"></th></tr></thead>
        <tbody>
          ${payslips.map((p) => `<tr>
            <td>${p.employeeName}</td><td class="num">${fmtMoney(p.basic)}</td><td class="num">${fmtMoney(p.hra)}</td>
            <td class="num">${fmtMoney(p.allowances)}</td><td class="num">${fmtMoney(p.gross)}</td>
            <td class="num">${fmtMoney(p.deductions)}</td><td class="num">${fmtMoney(p.net)}</td>
            <td><span class="badge ${p.status === 'Paid' ? 'badge-green' : 'badge-amber'}">${p.status === 'Paid' ? '✅ Paid' : '⏳ Pending'}</span></td>
            <td>
              <button class="btn btn-ghost btn-sm" data-print="${p.id}">🖨</button>
              ${p.status !== 'Paid' ? `<button class="btn btn-teal btn-sm" data-pay="${p.id}">💵 Pay</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody>
        <tfoot><tr style="font-weight:700"><td colspan="4">Total</td><td class="num">${fmtMoney(totalGross)}</td><td class="num">${fmtMoney(totalDeductions)}</td><td class="num">${fmtMoney(totalNet)}</td><td colspan="2"></td></tr></tfoot>
      </table>
    </div>` : activeEmployees.length ? `
    <div class="card" style="margin-bottom:14px">
      <div class="section-title">📅 Attendance &amp; Adjustments for ${period}</div>
      <div class="page-subtitle" style="margin-bottom:12px">Set the working days for this period, then adjust attendance or add one-off additions/deductions per employee before running payroll. Pay is prorated by Days Present ÷ Working Days.</div>
      <div class="form-row cols-2" style="margin-bottom:6px">
        <div class="field"><label>Total Working Days This Period</label><input type="number" id="f-working-days" value="${workingDays}" style="max-width:140px" /></div>
      </div>
      <div class="item-table-wrap">
        <table class="data-table item-table">
          <thead><tr><th>Employee</th><th style="width:110px">Days Present</th><th style="width:130px">Extra Addition</th><th style="width:130px">Extra Deduction</th><th>Note</th></tr></thead>
          <tbody id="attendance-body">
            ${activeEmployees.map((e) => `<tr data-emp="${e.id}">
              <td>${e.name}</td>
              <td><input class="a-days" type="number" value="${workingDays}" style="width:80px" /></td>
              <td><input class="a-addition" type="number" value="0" style="width:100px" /></td>
              <td><input class="a-deduction" type="number" value="0" style="width:100px" /></td>
              <td><input class="a-note" placeholder="e.g. bonus, LWP" /></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <button class="btn btn-navy" id="run-payroll" style="margin-top:12px">⚙️ Run Payroll for ${period}</button>
    </div>` : `
    <div class="card"><div class="empty-state"><div class="icon">📅</div>Add employees in Employee Master first.</div></div>`}
  `;

  container.querySelector('#period-picker').addEventListener('change', (e) => {
    container.dataset.period = e.target.value;
    renderSalaryProcessing(container);
  });

  container.querySelector('#f-working-days')?.addEventListener('input', (e) => {
    container.dataset.workingDays = e.target.value;
  });

  container.querySelector('#run-payroll')?.addEventListener('click', async () => {
    const wDays = Number(container.querySelector('#f-working-days').value) || 30;
    const adjustments = {};
    container.querySelectorAll('#attendance-body tr').forEach((tr) => {
      adjustments[tr.dataset.emp] = {
        daysPresent: Number(tr.querySelector('.a-days').value) || 0,
        extraAddition: Number(tr.querySelector('.a-addition').value) || 0,
        extraDeduction: Number(tr.querySelector('.a-deduction').value) || 0,
        note: tr.querySelector('.a-note').value
      };
    });
    await runPayrollForPeriod(period, activeEmployees, wDays, adjustments);
    toast(`Payroll processed for ${period}`, 'success');
    renderSalaryProcessing(container);
  });

  container.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', async () => {
    await paySlip(b.dataset.pay);
    toast('Marked as paid', 'success');
    renderSalaryProcessing(container);
  }));
  container.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => printPayslip(b.dataset.print)));
}

async function runPayrollForPeriod(period, employees, workingDays = 30, adjustments = {}) {
  const [salaryExpenseL, salaryPayableL] = await Promise.all([systemLedger('salary'), systemLedger('salaryPayable')]);
  if (!salaryExpenseL || !salaryPayableL) throw new Error('Salary & Wages or Salary Payable ledger missing from Chart of Accounts.');

  let totalGross = 0, totalNet = 0, totalDeductions = 0;
  const generated = [];
  for (const emp of employees) {
    const adj = adjustments[emp.id] || { daysPresent: workingDays, extraAddition: 0, extraDeduction: 0, note: '' };
    const attendanceFraction = workingDays > 0 ? Math.min(1, adj.daysPresent / workingDays) : 1;
    const basic = round2((emp.basicSalary || 0) * attendanceFraction);
    const hra = round2((emp.hra || 0) * attendanceFraction);
    const allowances = round2((emp.allowances || 0) * attendanceFraction) + (adj.extraAddition || 0);
    const deductions = (emp.deductions || 0) + (adj.extraDeduction || 0);
    const gross = round2(basic + hra + allowances);
    const net = Math.max(0, round2(gross - deductions));

    const payslipNo = await nextNumber('Journal');
    const slip = await localDB.put('payslips', {
      payslipNo, period, employeeId: emp.id, employeeName: emp.name,
      basic, hra, allowances, deductions, gross, net, status: 'Pending', date: todayISO(),
      daysPresent: adj.daysPresent, workingDays, note: adj.note || ''
    });
    generated.push(slip);
    totalGross += gross; totalNet += net; totalDeductions += deductions;
  }

  const lines = [{ ledgerId: salaryExpenseL.id, debit: totalGross }, { ledgerId: salaryPayableL.id, credit: totalNet }];
  if (totalDeductions > 0) {
    const tdsL = await systemLedger('tdsPayable');
    if (tdsL) lines.push({ ledgerId: tdsL.id, credit: totalDeductions });
    else lines.push({ ledgerId: salaryPayableL.id, credit: totalDeductions }); // fallback if TDS ledger unavailable
  }
  await postJournal({
    date: todayISO(), narration: `Salary processed for ${period}`,
    voucherType: 'Journal', lines
  });
  return generated;
}

async function paySlip(payslipId) {
  const slip = await localDB.get('payslips', payslipId);
  if (!slip || slip.status === 'Paid') return;
  const [salaryPayableL, bank] = await Promise.all([systemLedger('salaryPayable'), systemLedger('bank')]);
  if (salaryPayableL && bank) {
    await postJournal({
      date: todayISO(), narration: `Salary payment — ${slip.employeeName} (${slip.period})`,
      voucherType: 'Payment', refId: slip.id,
      lines: [{ ledgerId: salaryPayableL.id, debit: slip.net }, { ledgerId: bank.id, credit: slip.net }]
    });
  }
  slip.status = 'Paid';
  slip.paidDate = todayISO();
  await localDB.put('payslips', slip);
}

async function printPayslip(payslipId) {
  const slip = await localDB.get('payslips', payslipId);
  if (!slip) return;
  await printDocument({
    docType: '💼 Salary Payslip',
    docNumber: slip.payslipNo,
    date: slip.date,
    meta: [['Employee', slip.employeeName], ['Period', slip.period], ['Status', slip.status],
      ...(slip.daysPresent !== undefined ? [['Attendance', `${slip.daysPresent} / ${slip.workingDays} days`]] : []),
      ...(slip.note ? [['Note', slip.note]] : [])],
    bodyHtml: `
      <table><thead><tr><th>Earnings</th><th class="num">Amount</th></tr></thead>
      <tbody>
        <tr><td>Basic Salary</td><td class="num">${fmtMoney(slip.basic)}</td></tr>
        <tr><td>HRA</td><td class="num">${fmtMoney(slip.hra)}</td></tr>
        <tr><td>Other Allowances</td><td class="num">${fmtMoney(slip.allowances)}</td></tr>
      </tbody></table>
      <div class="totals">
        <div><span>Gross Pay</span><span>${fmtMoney(slip.gross)}</span></div>
        <div><span>Deductions</span><span>${fmtMoney(slip.deductions)}</span></div>
        <div><b>Net Pay</b><b>${fmtMoney(slip.net)}</b></div>
      </div>`
  });
}
