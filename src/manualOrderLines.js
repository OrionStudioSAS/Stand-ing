import { packAllowanceBreakdown, packAllowanceLineType, withPackAllowance } from '../supabase/functions/_shared/packBenefits.js';

export const manualOrderCategories = [
  ['personalization', 'Sol et cloisons / Personnalisation'],
  ['furniture', 'Mobilier'],
  ['multimedia', 'Multim\u00e9dia'],
  ['signage', 'Signal\u00e9tique / Enseignes'],
  ['electricity', '\u00c9lectricit\u00e9'],
];

export function normalizeManualOrderCategory(value = '') {
  const key = String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/personal|structure|sol|cloison|finition/.test(key)) return 'personalization';
  if (/multimedia/.test(key)) return 'multimedia';
  if (/signage|signal|enseigne/.test(key)) return 'signage';
  if (/electric/.test(key)) return 'electricity';
  if (/furniture|mobilier/.test(key)) return 'furniture';
  return '';
}

const money = (value) => Math.round(Number(value) * 100) / 100;

const furnitureInsuranceRows = [
  { min: 0, max: 75, price: 15.61 },
  { min: 76, max: 220, price: 31.22 },
  { min: 221, max: 500, price: 60.21 },
  { min: 501, max: 1000, price: 84.74 },
  { min: 1001, max: 2200, price: 169.49 },
  { min: 2201, max: 3800, price: 313.33 },
  { min: 3801, max: 5300, price: 441.56 },
  { min: 5301, max: 7000, price: 564.22 },
  { min: 7001, max: Infinity, price: 1200 },
];

export function furnitureInsuranceLine(amount = 0) {
  const safeAmount = Math.max(0, Number(amount || 0));
  if (safeAmount <= 0) return null;
  const row = furnitureInsuranceRows.find((entry) => safeAmount <= entry.max) || furnitureInsuranceRows[furnitureInsuranceRows.length - 1];
  const rangeLabel = row.max === Infinity
    ? '+ 7001 €'
    : `${row.min.toLocaleString('fr-FR')} → ${row.max.toLocaleString('fr-FR')} €`;
  return {
    type: 'mandatory-furniture-insurance',
    label: 'Assurance mobilier obligatoire', rangeLabel,
    quantity: 1,
    unitPrice: row.price,
    total: row.price,
    reference: 'ASSURANCE-MOBILIER',
    mandatory: true,
    insuranceBase: safeAmount,
  };
}

export function furnitureCharges(base, legacyInsurance = null) {
  const insurance = furnitureInsuranceLine(money(base)) || legacyInsurance;
  return insurance ? [insurance, {
    type: 'mandatory-management-fee', label: 'Frais de gestion', reference: 'GESTION',
    quantity: 1, unitPrice: 12, total: 12, mandatory: true,
  }] : [];
}

export function manualOrderRowsToPricingLines(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(Boolean).map((row, index) => ({
    type: `admin-manual-${row.id || index}`,
    label: String(row.label || '').trim(),
    reference: String(row.reference || '').trim(),
    category: normalizeManualOrderCategory(row.category) || 'furniture',
    assetType: String(row.assetType || ''),
    thumbnailUrl: String(row.thumbnailUrl || ''),
    quantity: Number(row.quantity),
    unitPrice: Number(row.unitPrice),
    total: money(Number(row.quantity) * Number(row.unitPrice)),
  })).filter((line) => line.label && Number.isFinite(line.quantity) && line.quantity > 0
    && Number.isFinite(line.unitPrice) && line.unitPrice >= 0 && Number.isFinite(line.total));
}

export function replaceManualOrderPricingLines(lines = [], rows = []) {
  // Saved pricing may already contain these rows: the admin list is authoritative.
  return [...lines.filter((line) => !String(line.type || '').startsWith('admin-manual-')), ...manualOrderRowsToPricingLines(rows)];
}

export function mergeManualOrderPricing(pricing = {}, rows = [], benefits = {}) {
  const previous = pricing.lines || [];
  const previousInsurance = previous.find((line) => line.type === 'mandatory-furniture-insurance');
  const manualBase = (lines) => lines.reduce((sum, line) => sum + (line.type?.startsWith('admin-manual-') && line.category === 'furniture' ? line.total : 0), 0);
  const updated = replaceManualOrderPricingLines(previous, rows);
  const base = Math.max(0, (previousInsurance?.insuranceBase || 0) - manualBase(previous)) + manualBase(updated);
  const charges = furnitureCharges(base, previousInsurance?.insuranceBase ? null : previousInsurance);
  const lines = withPackAllowance([...updated.filter((line) => !['mandatory-furniture-insurance', 'mandatory-management-fee'].includes(line.type)), ...charges], benefits);
  const eligibleTotal = lines.reduce((sum, line) => sum + (line.type === packAllowanceLineType ? 0 : Number(line.total || 0)), 0);
  const allowance = packAllowanceBreakdown(eligibleTotal, benefits);
  const itemsTotal = money(lines.reduce((sum, line) => sum + Number(line.total || 0), 0));
  const basePrice = Number(pricing.basePrice || 0);
  return { ...pricing, ...allowance, insuranceLine: charges[0] || null, lines, itemsTotal, total: money(basePrice + itemsTotal), grossTotal: money(basePrice + itemsTotal + allowance.allowanceApplied) };
}
