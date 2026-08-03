// ---------------------------------------------------------------------
// Document numbering — configurable per voucher type (Settings > Numbering)
// ---------------------------------------------------------------------
import { localDB } from '../db/indexeddb.js';

const DEFAULTS = {
  SalesInvoice: { prefix: 'INV-', suffix: '', start: 1, resetOnFY: true, padding: 4 },
  Quotation:    { prefix: 'QTN-', suffix: '', start: 1, resetOnFY: true, padding: 4 },
  Purchase:     { prefix: 'PUR-', suffix: '', start: 1, resetOnFY: true, padding: 4 },
  Receipt:      { prefix: 'RCT-', suffix: '', start: 1, resetOnFY: true, padding: 4 },
  Payment:      { prefix: 'PAY-', suffix: '', start: 1, resetOnFY: true, padding: 4 },
  Journal:      { prefix: 'JV-',  suffix: '', start: 1, resetOnFY: true, padding: 4 }
};

function currentFYLabel(date = new Date()) {
  // Assumes an Apr–Mar financial year by default; adjust in Settings if needed.
  const y = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

export const VOUCHER_TYPES = Object.keys(DEFAULTS);

export async function getConfig(voucherType) {
  const settings = await localDB.get('settings', `numbering:${voucherType}`);
  return settings || { id: `numbering:${voucherType}`, ...DEFAULTS[voucherType] };
}

export async function saveNumberingConfig(voucherType, config) {
  return localDB.put('settings', { id: `numbering:${voucherType}`, ...config });
}

/** Returns the next formatted document number and atomically bumps the counter. */
export async function nextNumber(voucherType, opts = {}) {
  const config = await getConfig(voucherType);
  const fy = config.resetOnFY ? currentFYLabel() : 'ALL';
  const counterId = `counter:${voucherType}:${fy}`;
  const counter = (await localDB.get('counters', counterId)) || { id: counterId, value: config.start - 1 };

  if (opts.manual && opts.manualNumber) {
    return String(opts.manualNumber);
  }

  counter.value += 1;
  await localDB.put('counters', counter, { noSync: true });

  const num = String(counter.value).padStart(config.padding || 4, '0');
  return `${config.prefix || ''}${fy && config.resetOnFY ? fy + '-' : ''}${num}${config.suffix || ''}`;
}
