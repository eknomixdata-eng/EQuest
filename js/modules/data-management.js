import { loadDemoData, removeDemoData, isDemoDataLoaded } from '../core/demo-data.js';
import { toast } from '../app-utils.js';

export async function renderDataManagement(container) {
  const loaded = await isDemoDataLoaded();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">Demo Data</div>
        <div class="page-subtitle">Explore Eknomix with a realistic sample business, then wipe it clean whenever you're ready for real data.</div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card demo-card demo-card-load">
        <div class="section-title">Load Demo Data</div>
        <p style="color:var(--slate-500);font-size:13px;margin:0 0 14px">
          Adds 8 customers, 5 suppliers, 10 items, cost centres, jobs, salesmen, and 17 sales invoices
          spread across the last 5 months — including overdue, part-paid, and fully paid examples —
          so every report and the dashboard have something real to show.
        </p>
        <button class="btn btn-primary" id="btn-load" ${loaded ? 'disabled' : ''}>
          ${loaded ? '✓ Demo Data Already Loaded' : '+ Load Demo Data'}
        </button>
      </div>

      <div class="card demo-card demo-card-remove">
        <div class="section-title">Remove Demo Data</div>
        <p style="color:var(--slate-500);font-size:13px;margin:0 0 14px">
          Deletes every demo customer, supplier, item, and invoice — along with the ledger postings they created —
          so your Chart of Accounts and reports go back to zero. Anything you entered yourself is left untouched.
        </p>
        <button class="btn btn-danger" id="btn-remove" ${loaded ? '' : 'disabled'}>
          ${loaded ? '🗑 Remove Demo Data' : 'No Demo Data to Remove'}
        </button>
      </div>
    </div>
  `;

  container.querySelector('#btn-load')?.addEventListener('click', async (e) => {
    const btn = e.target;
    btn.disabled = true;
    btn.textContent = 'Loading…';
    try {
      const result = await loadDemoData();
      if (result.alreadyLoaded) {
        toast('Demo data was already loaded', 'info');
      } else {
        toast(`Loaded ${result.customerCount} customers and ${result.invoiceCount} invoices`, 'success');
      }
      renderDataManagement(container);
    } catch (err) {
      toast('Failed to load demo data: ' + err.message, 'error');
      btn.disabled = false;
      btn.textContent = '+ Load Demo Data';
    }
  });

  container.querySelector('#btn-remove')?.addEventListener('click', async (e) => {
    if (!confirm('Remove all demo data? This cannot be undone.')) return;
    const btn = e.target;
    btn.disabled = true;
    btn.textContent = 'Removing…';
    try {
      const result = await removeDemoData();
      toast(`Removed ${result.removedCount} demo records`, 'success');
      renderDataManagement(container);
    } catch (err) {
      toast('Failed to remove demo data: ' + err.message, 'error');
      btn.disabled = false;
      btn.textContent = '🗑 Remove Demo Data';
    }
  });
}
