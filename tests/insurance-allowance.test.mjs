import { isSiaePackLabel, isSiaeViscomShopType } from '../src/siaeStandOptions.js';
import { furnitureInsuranceLine, furnitureCharges } from '../src/manualOrderLines.js';
import { includedCounterPowerItems } from '../src/includedCounterPower.js';
import { wallCoverPackTariff, wallCoverQuote } from '../src/wallCoverPricing.js';
import { signatureArchSizeSupplementLines } from '../src/signatureArchVariants.js';
import { signatureFootprintSupplementLine } from '../src/signatureFootprint.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { scenePackBenefits, packAllowanceBreakdown, packAllowanceLineType, withPackAllowance } from '../supabase/functions/_shared/packBenefits.js';
import { manualOrderRowsToPricingLines, replaceManualOrderPricingLines, mergeManualOrderPricing } from '../src/manualOrderLines.js';

const source = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const money = (value) => Math.round(Number(value) * 100) / 100;

function pricingApi() {
  const api = vm.createContext({
    furnitureCharges, furnitureInsuranceLine, isSiaePackLabel, isSiaeViscomShopType,
    ledExtraSpotsLine: () => null, normalizeIncludedItemQuota: () => ({}), includedCounterPowerItems, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine,
    scenePackBenefits, packAllowanceBreakdown, packAllowanceLineType, withPackAllowance,
    manualOrderRowsToPricingLines, replaceManualOrderPricingLines, roundCurrency: money,
    isSignatureScene: (scene) => scene.offer === 'Signature',
    sceneBaseItems: () => [], sceneHasBaseItems: () => false, isIncludedSceneItem: () => false,
    baseItemsToCountMap: () => new Map(), mergeBaseUsageRows: () => [], automaticBaseUsageRows: () => [],
    findCatalogEntry: (catalog, type) => catalog.find((entry) => entry.type === type),
    cartItemBasePrice: (_item, entry) => entry.price, textureSlotColorSupplement: () => 0,
    pricingLineLabelForItems: (_items, entry) => entry.label, itemOptionLines: () => [],
    uniqueTextValues: (values) => [...new Set(values)], itemReferenceWithOptions: () => '', assetReference: () => '',
    assetUnitPrice: (entry) => Number(entry?.price || 0),
    counterVariantUpgradeOptionLine: () => null, counterColorOptionLine: () => null, counterLogoOptionLine: () => null,
    globalSharedOptionLines: () => [], wallCoverIncludedLinearMeters: () => 0,
    sceneAdminCatalog: (assets) => assets, sceneAllAdminItems: (scene) => scene.items,
    sceneOfferLabel: (scene) => scene.offer, enrichPurchaseOrderLinesWithFallback: (lines) => lines,
    purchaseOrderHeaderInfo: () => ({}), purchaseOrderBaseLabel: (label) => label, purchaseOrderDisplayLabel: (label) => label,
  });
  vm.runInContext(source.slice(source.indexOf('const revisedFurniture ='), source.indexOf('function cartItemBasePrice(')), api);
  for (const name of ['normalizeTextValue', 'configuredMarketCategory', 'isFurnitureInsuranceEligible', 'itemsInInclusionOrder', 'countSceneItems',
    'manualPurchaseOrderLines', 'calculateScenePricing', 'scenePurchaseOrder', 'normalizePurchaseOrderLines']) {
    const offset = source.indexOf(`function ${name}(`);
    assert.ok(offset >= 0, name);
    vm.runInContext(source.slice(offset, source.indexOf('\n}\n', offset) + 2), api);
  }
  return api;
}

test('Signature top logos cost 97 EUR once for both heads, including different artwork, and use the allowance', () => {
  const api = pricingApi();
  const scene = { offer: 'Signature', dimensions: { width: 4, depth: 3 } };
  const catalog = [{ type: 'head', label: 'Tête de cloison', price: 0 }];
  const head = (side, visual) => ({ id: side, type: 'head', autoPartitionHead: true, options: { textureSlotValues: { 'signature-head-top-28': visual } } });
  for (const items of [[head('left', { imageUrl: '/a.png' })], [head('left', { imageUrl: '/a.png' }), head('right', { imageUrl: '/b.png' })]]) {
    const pricing = api.calculateScenePricing({ catalog, items, scene });
    const lines = pricing.lines.filter((line) => line.type === 'signature-head-top-logo');
    assert.equal(lines.length, 1); assert.equal(lines[0].quantity, 1); assert.equal(lines[0].total, 97);
    assert.equal(pricing.allowanceApplied, 97); assert.equal(pricing.total, 0);
  }
  for (const items of [[], [head('left', {})], [head('left', { imageUrl: '/a.png', visualEnabled: false })]]) {
    assert.equal(api.calculateScenePricing({ catalog, items, scene }).lines.some((line) => line.type === 'signature-head-top-logo'), false);
  }
  assert.equal(api.calculateScenePricing({ catalog, items: [head('left', { imageUrl: '/a.png' })], scene: { ...scene, offer: 'Équipé' } }).lines.some((line) => line.type === 'signature-head-top-logo'), false);
});

test('Signature insures the reception desk, high table and every stool, but not multimedia', () => {
  const api = pricingApi();
  const catalog = [
    { type: 'counter', label: 'Comptoir accueil', price: 473 },
    { type: 'stool', label: 'Tabouret haut', price: 77.25, dimensions: { category: 'Mobilier' } },
    { type: 'bistro', label: 'Mange-debout', price: 104 },
    { type: 'tv', label: 'TV sur pied', price: 700, dimensions: { category: 'Multimédia' } },
    { type: 'reserve-3m', label: 'Réserve 3 m²', price: 650, dimensions: { category: 'Mobilier' } },
  ];
  const scene = { offer: 'Signature', dimensions: { width: 5, depth: 4 } };
  const items = [{ type: 'counter' }, { type: 'stool' }, { type: 'stool' }, { type: 'bistro' }, { type: 'tv' }, { type: 'reserve-3m' }];
  const pricing = api.calculateScenePricing({ catalog, scene, items });
  assert.equal(pricing.furnitureInsuranceBase, 731.5);
  assert.equal(pricing.insuranceLine.total, 84.74);
  assert.equal(api.furnitureInsuranceLine(500.25).total, 84.74);
});

test('Signature covers furniture insurance before charging only the combined excess', () => {
  const api = pricingApi();
  for (const [price, total, remaining] of [[700, 0, 3.26], [703.26, 0, 0], [750, 46.74, 0]]) {
    const catalog = [{ type: 'counter', label: 'Comptoir accueil AMCO', price }];
    const scene = { offer: 'Signature', dimensions: { width: 5, depth: 4 }, items: [{ id: 'desk', type: 'counter' }] };
    const pricing = api.calculateScenePricing({ catalog, items: scene.items, scene });
    assert.equal(pricing.allowanceAmount, 800);
    assert.equal(pricing.furnitureInsuranceBase, price);
    assert.equal(pricing.insuranceLine.total, 84.74);
    assert.equal(pricing.grossTotal, money(price + 84.74 + 12));
    assert.equal(pricing.allowanceApplied, Math.min(800, money(price + 84.74 + 12)));
    assert.equal(pricing.allowanceRemaining, remaining);
    assert.equal(pricing.accessoriesSupplement, total);
    assert.equal(pricing.total, total);
    assert.equal(money(pricing.lines.reduce((sum, line) => sum + line.total, 0)), total);
    scene.source_payload = { pricing: JSON.parse(JSON.stringify(pricing)) };
    assert.equal(api.calculateScenePricing({ catalog, items: scene.items, scene }).total, total);
    const order = api.scenePurchaseOrder(scene, catalog);
    assert.equal(order.total, total);
    assert.equal(order.lines.filter((line) => line.type === 'mandatory-furniture-insurance').length, 1);
    assert.equal(order.lines.find((line) => line.type === packAllowanceLineType).total, -pricing.allowanceApplied);
  }
});

test('non-allowance packs and the furniture insurance eligibility and tariff remain unchanged', () => {
  const api = pricingApi();
  const scene = { offer: 'Confort', dimensions: { width: 5, depth: 4 } };
  const catalog = [{ type: 'counter', label: 'Comptoir accueil AMCO', price: 700 }, { type: 'tv', label: 'TV', price: 700 }];
  const insured = api.calculateScenePricing({ catalog, scene, items: [{ type: 'counter' }] });
  assert.equal(insured.insuranceLine.total, 84.74);
  assert.equal(insured.total, 796.74);
  assert.equal(insured.allowanceApplied, 0);
  const other = api.calculateScenePricing({ catalog, scene: { ...scene, offer: 'Signature' }, items: [{ type: 'tv' }] });
  assert.equal(other.insuranceLine, null);
  assert.equal(other.allowanceApplied, 700);
  assert.equal(other.allowanceRemaining, 100);
});

test('old saved BDC discounts are recalculated including insurance without duplicating it', () => {
  const api = pricingApi();
  const scene = { offer: 'Signature', dimensions: { width: 5, depth: 4 }, items: [], source_payload: { pricing: { lines: [
    { type: 'counter', label: 'Comptoir accueil AMCO', quantity: 1, unitPrice: 700, total: 700 },
    { type: 'mandatory-furniture-insurance', label: 'Assurance mobilier', quantity: 1, unitPrice: 84.74, total: 84.74, mandatory: true },
    { type: packAllowanceLineType, label: 'Forfait accessoires offert', quantity: 1, unitPrice: -700, total: -700 },
  ] } } };
  const order = api.scenePurchaseOrder(scene);
  assert.equal(order.total, 0);
  assert.equal(order.lines.length, 4);
  assert.equal(order.lines.find((line) => line.type === packAllowanceLineType).total, -796.74);
});

test('editing admin manual lines includes existing insurance in saved allowance usage and totals', () => {
  const benefits = scenePackBenefits({ offer: 'Signature', dimensions: { width: 5, depth: 4 } });
  const pricing = { lines: [
    { type: 'counter', total: 700 }, { type: 'mandatory-furniture-insurance', total: 84.74, insuranceBase: 700 },
    { type: packAllowanceLineType, total: -700 },
  ] };
  const rows = [{ id: 'service', label: 'Service', quantity: 1, unitPrice: 50 }];
  const updated = mergeManualOrderPricing(pricing, rows, benefits);
  assert.equal(updated.grossTotal, 846.74);
  assert.equal(updated.allowanceApplied, 800);
  assert.equal(updated.total, 46.74);
  assert.deepEqual(mergeManualOrderPricing(updated, rows, benefits), updated);
  const removed = mergeManualOrderPricing(updated, [], benefits);
  assert.equal(removed.total, 0);
  assert.equal(removed.allowanceApplied, 796.74);
  assert.equal(removed.allowanceRemaining, 3.26);
  assert.equal(removed.lines.filter((line) => line.type === 'mandatory-furniture-insurance').length, 1);
});

test('optional countertop power uses the catalog price once and disappears when deselected', () => {
  const api = pricingApi();
  const catalog = [{ type: 'desk', label: 'Comptoir accueil', price: 473 }, { type: 'triplette', label: 'Triplette', price: 57 }];
  const desk = { id: 'desk-1', type: 'desk', label: 'Comptoir accueil', options: { counterPowerEnabled: true } };
  const price = (item) => api.calculateScenePricing({ catalog, items: [item], scene: { offer: 'Confort' }, salonLabel: 'Confort' });
  const selected = price(desk);
  const line = selected.lines.find((line) => line.type === 'counter-power-desk-1');
  assert.equal(line.total, 57);
  assert.equal(line.optionForItemId, desk.id);
  const unselected = price({ ...desk, options: { counterPowerEnabled: false } });
  assert.equal(Math.round((selected.itemsTotal - unselected.itemsTotal) * 100) / 100, 57);
  assert.equal(unselected.lines.some((line) => line.type === 'counter-power-desk-1'), false);
  assert.equal(price({ ...desk, included: true }).lines.some((line) => line.type.startsWith('counter-power-')), false);
});

test('SIAE: white furniture saved at the previous tariffs is corrected before insurance', () => {
  const api = pricingApi();
  const catalog = [
    { type: 'asset-tabouret-about-a-stool-blanc-mufl18o0', label: 'Tabouret Bois/Blanc', price: 75 },
    { type: 'asset-mange-debout-icare-blanc-mufknchd', label: 'Mange-debout pied acier et plateau blanc', price: 83 },
  ];
  const lines = catalog.map(({ type }, i) => ({ type, label: 'Ancien nom', quantity: 1, unitPrice: [96,119][i], total: [96,119][i] }));
  const scene = { offer: 'Équipé', items: catalog, source_payload: { pricing: { lines } } };
  const order = api.scenePurchaseOrder(scene, catalog);
  assert.equal(order.total, 201.22);
  assert.equal(order.lines[0].reference, catalog[0].label);
  assert.equal(order.lines[1].label, catalog[1].label);
  assert.equal(order.lines[2].total, 31.22);
  assert.equal(order.lines[3].total, 12);
});
