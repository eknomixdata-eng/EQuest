# Eknomix ERP Lite

Offline-first accounting, inventory, sales, purchase, and payroll ERP — installable as a Progressive Web App on Windows, macOS, Linux, Android, and iOS.

This is **Phase 1** of the full spec: the architecture, offline data layer, double-entry accounting engine, and the first end-to-end module chain (Dashboard → Chart of Accounts → Customers/Suppliers/Items → Sales Invoice → Reports). Every later module (Purchase, Receipts/Payments, Journal, Payroll, Quotations, Tax engine, MIS) plugs into this same foundation without changes to the core.

## What actually works right now

- **Runs fully offline, no Firebase required.** Open `index.html` and the app boots against IndexedDB. Fill in `js/firebase-config.js` later to turn on cloud sync — everything keeps working either way.
- **Installable PWA**: manifest + service worker cache the full app shell; add-to-home-screen works on desktop Chrome/Edge and Android; iOS Safari supports "Add to Home Screen" (push notifications are limited on iOS by Apple's own PWA restrictions).
- **Double-entry accounting engine** (`js/core/accounting-engine.js`): every voucher posts balanced debit/credit lines; Trial Balance, P&L, and Balance Sheet are all *derived* from those lines, so they can never go out of sync with the transactions.
- **Sales Invoice**, with live tax/discount calculation per line, automatic posting to Debtors/Sales/Output Tax/Cash-Bank, inventory deduction, and browser print-to-PDF.
- **Masters**: Customers, Suppliers, Items, Cost Centres, Jobs, Salesmen — full CRUD.
- **Reports**: Trial Balance, Profit & Loss, Balance Sheet, General Ledger (per account, with running balance), Sales Register.
- **Dashboard**: Fund Position (Cash/Bank/Petty Cash), period-filtered sales KPIs, receivables ageing, top customers.

## What's stubbed / next in the build order

Following the spec's own "module by module" process, the next slices are:
1. Purchase (mirrors Sales Invoice), Purchase Return, Supplier Payments
2. Receipt & Payment vouchers (multi-invoice settlement, partial payment)
3. Journal entries (manual + CSV/Excel import)
4. Tax Configuration screen (GST/VAT/Sales Tax/Custom, CGST/SGST/IGST auto-determination by state)
5. Sales Quotation (+ Convert to Invoice)
6. Payroll (employee master, salary structure, payslip, payroll posting)
7. Numbering settings UI (the engine in `js/core/numbering.js` is ready; needs a Settings screen)
8. MIS dashboards, ratio analysis, ageing/GST registers
9. Firebase Auth + Firestore security rules, role-based permissions
10. Backup/restore to Google Drive/Sheets

## Folder structure

```
eknomix-erp/
├── index.html                 # App shell entry point
├── manifest.json              # PWA manifest
├── service-worker.js          # Offline cache, background sync, push
├── css/styles.css             # Design system (tokens, layout, components)
├── js/
│   ├── app.js                 # Sidebar nav + hash router + sync status pill
│   ├── app-utils.js           # Formatting, date ranges, toasts
│   ├── firebase-config.js     # Firebase keys + lazy SDK loader (optional)
│   ├── db/
│   │   ├── indexeddb.js       # THE data layer — all modules read/write here only
│   │   └── sync.js            # Drains local writes into Firestore when online
│   ├── core/
│   │   ├── accounting-engine.js  # postJournal, Trial Balance, P&L, Balance Sheet, General Ledger
│   │   ├── numbering.js          # Configurable document numbering per voucher type
│   │   └── seed-data.js          # Default Chart of Accounts on first run
│   └── modules/
│       ├── dashboard.js
│       ├── chart-of-accounts.js
│       ├── masters.js             # Customers/Suppliers/Items/CostCentres/Jobs/Salesmen
│       ├── sales-invoice.js
│       └── reports.js
└── assets/icons/               # PWA icons (placeholders — swap for your logo)
```

## Architecture notes

**Offline-first, not offline-fallback.** `indexeddb.js` is the only place any module touches storage. A write lands in IndexedDB immediately and is queued in a `syncQueue` store; `sync.js` drains that queue into Firestore whenever the browser is online *and* `firebase-config.js` has real keys. If Firebase is never configured, the app is a fully functional local ERP — nothing blocks on network.

**Everything derives from the ledger.** No module writes a "balance" field anywhere. `postJournal()` is the only way money moves, and every report (Trial Balance, P&L, Balance Sheet, General Ledger) recomputes from `journalLines` on demand. This is what a real double-entry system guarantees: the books can't drift out of balance, because there's nothing to drift — the report *is* the sum of the postings.

**Numbering, ledgers, and tax are all data, not code.** Chart of Accounts is editable; the Sales Invoice module looks up the "Sales" or "Accounts Receivable" ledger by a `system` tag rather than a hardcoded ID, so a business can rename or restructure its Chart of Accounts without breaking postings.

## Setup

1. **Run locally with zero configuration**: any static file server works, e.g.
   ```bash
   npx serve eknomix-erp
   # or
   python3 -m http.server 8080 --directory eknomix-erp
   ```
   Open the printed URL. Service workers require `https://` or `localhost` — both `serve` and `python -m http.server` on `localhost` satisfy this.

2. **(Optional) Connect Firebase** for multi-device sync:
   - Create a project at https://console.firebase.google.com
   - Enable **Authentication**, **Firestore**, and **Storage**
   - Project settings → General → "Your apps" → Web app → copy the config object
   - Paste those values into `js/firebase-config.js`
   - Deploy the Firestore security rules (Phase 2 deliverable — see "What's stubbed" above; until role-based rules ship, keep the project in test mode or lock it to your own UID)

## Deployment

**GitHub Pages**
```bash
git init && git add . && git commit -m "Eknomix ERP Lite"
git branch -M main
git remote add origin <your-repo-url>
git push -u origin main
# Repo Settings → Pages → Deploy from branch → main → / (root)
```

**Firebase Hosting**
```bash
npm install -g firebase-tools
firebase login
firebase init hosting   # public directory: this folder, single-page app: No
firebase deploy
```

Either way, `manifest.json` + `service-worker.js` must be served from the site root (not a subfolder) for install prompts to appear correctly.

## User manual (quick start)

1. Open the app — Dashboard loads with an empty Chart of Accounts pre-seeded (Cash, Bank, Accounts Receivable/Payable, Sales, Purchases, etc.).
2. Go to **Customers** and **Items** and add a few records.
3. Go to **Sales Invoices → + New Invoice**, pick a customer, add item lines (rate/tax auto-fill from the item master, both editable), set payment mode, and **Save & Post**.
4. Check **Reports → Trial Balance** — it will show the invoice's effect immediately (Debtors or Cash/Bank debited, Sales and Output Tax credited).
5. Check **Dashboard** — Fund Position and Sales KPIs update from the same posting.

## Administrator notes

- Default Chart of Accounts lives in `js/core/seed-data.js` — edit `DEFAULT_LEDGERS` before first run to match your business, or edit ledgers afterward from **Chart of Accounts** (system ledgers can be renamed but not deleted while they have postings).
- Financial year default is April–March (`js/core/numbering.js`, `currentFYLabel`) — change the month offset there if your fiscal year differs.
- All data lives in the browser's IndexedDB (`eknomix-erp` database). Clearing site data / browser storage will erase local records that haven't synced to Firestore — enable Firebase sync before relying on this for production data.
