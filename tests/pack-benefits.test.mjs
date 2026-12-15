import { includedCounterPowerItems } from '../src/includedCounterPower.js';
import { electricalWallClearance, electricalClearanceRect, applyElectricalClearance } from '../src/electricalClearance.js';
import { wallCoverPackTariff, wallCoverQuote } from '../src/wallCoverPricing.js';
import { signatureArchSizeSupplementLines } from '../src/signatureArchVariants.js';
import { signatureFootprintSupplementLine } from '../src/signatureFootprint.js';
import { restoreMissingSignaturePresetArches } from '../supabase/functions/_shared/signaturePresetArches.js';
import assert from 'node:assert/strict';
import { manualOrderRowsToPricingLines } from '../src/manualOrderLines.js';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { normalizePackBenefits, scenePackBenefits, packAllowanceBreakdown, packAllowanceLineType, withPackAllowance, inheritCurrentPackBenefits, isSignaturePackScene, packBenefitsForScene, hasAutomaticPackLighting, sceneLightingOptions } from '../supabase/functions/_shared/packBenefits.js';

const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
function loadFunction(api, source, name) {
  let start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  vm.runInContext(source.slice(start, source.indexOf('\n}\n', start) + 2), api);
}

test('allowance is capped at spend and never refunded; included-item packs are unchanged', () => {
  for (const [total, applied, remaining, supplement] of [[0, 0, 1000, 0], [750, 750, 250, 0], [1000, 1000, 0, 0], [1250, 1000, 0, 250]]) {
    const result = packAllowanceBreakdown(total, { mode: 'allowance', allowanceAmount: 1000 });
    assert.equal(result.allowanceApplied, applied);
    assert.equal(result.allowanceRemaining, remaining);
    assert.equal(result.accessoriesSupplement, supplement);
  }
  assert.equal(packAllowanceBreakdown(1250, { allowanceAmount: 1000 }).accessoriesSupplement, 1250);
  assert.equal(packAllowanceBreakdown(10, { mode: 'allowance', allowanceAmount: 0 }).allowanceLine, null);
  assert.equal(normalizePackBenefits({ mode: 'allowance', allowanceAmount: -4 }).allowanceAmount, 0);
  assert.equal(normalizePackBenefits({ allowanceAmount: 'bad' }).allowanceAmount, 0);
  assert.equal(packAllowanceBreakdown(1000.01, { mode: 'allowance', allowanceAmount: 1000 }).accessoriesSupplement, 0.01);
});

test('an existing SITL scene inherits its current 1600 euro pack without Monday synchronization', () => {
  const old = { client_status: 'draft', source_payload: { options: { wallColor: 'red' }, pricing: { lines: [{ type: 'desk', total: 500 }] } },
    salon_offers: { metadata: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 } } } };
  const updated = inheritCurrentPackBenefits(old);
  assert.equal(scenePackBenefits(updated).allowanceAmount, 1600);
  assert.equal(packAllowanceBreakdown(500, scenePackBenefits(updated)).accessoriesSupplement, 0);
  assert.equal(packAllowanceBreakdown(500, scenePackBenefits(updated)).allowanceRemaining, 1100);
  assert.deepEqual(updated.source_payload.options, old.source_payload.options);
  assert.deepEqual(updated.source_payload.pricing.lines, old.source_payload.pricing.lines);
  assert.equal(old.source_payload.packBenefits, undefined);
  const confirmed = { ...old, client_status: 'configured', source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1000 } } };
  assert.equal(inheritCurrentPackBenefits(confirmed), confirmed);
  assert.equal(scenePackBenefits(confirmed).allowanceAmount, 1000);
  assert.equal(inheritCurrentPackBenefits({ client_status: 'draft' }).source_payload, undefined);
});

test('Signature allowance is always 40 euros per square meter, including existing and confirmed scenes', () => {
  for (const [width, depth, expected] of [[5, 5, 1000], [8, 5, 1600], [3.5, 7, 980]]) {
    for (const client_status of ['draft', 'configured']) {
      const scene = {
        offer: 'Signature', client_status, width_m: width, depth_m: depth,
        source_payload: {
          packBenefits: { mode: 'allowance', allowanceAmount: 1600 },
          baseItems: [{ type: 'desk', quantity: 1 }],
          pricing: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 } },
        },
      };
      assert.deepEqual(scenePackBenefits(scene), { mode: 'allowance', allowanceAmount: expected });
      const inherited = inheritCurrentPackBenefits(scene);
      assert.equal(inherited.source_payload.packBenefits.allowanceAmount, expected);
      assert.equal(inherited.source_payload.pricing.packBenefits.allowanceAmount, expected);
      assert.deepEqual(inherited.source_payload.baseItems, []);
      assert.equal(packAllowanceBreakdown(1200, scenePackBenefits(scene)).accessoriesSupplement, Math.max(0, 1200 - expected));
    }
  }
  assert.equal(scenePackBenefits({ offer: 'Signature', dimensions: { width: 4, depth: 6 } }).allowanceAmount, 960);
  assert.equal(scenePackBenefits({ offer: 'Signature', width_m: 0, depth_m: 6 }).allowanceAmount, 0);
  assert.equal(isSignaturePackScene({ salon: 'SIGNATURE 2027', offer: 'Confort' }), false);
  assert.equal(packBenefitsForScene({ offer: 'Confort', width_m: 8, depth_m: 5 }, { mode: 'allowance', allowanceAmount: 1600 }).allowanceAmount, 1600);
});

test('scene loading resolves pack benefits before automatic objects and preset defaults', () => {
  const store = readFileSync(new URL('../src/data/sceneStore.js', import.meta.url), 'utf8');
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, sceneLightingOptions, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, inheritCurrentPackBenefits, scenePackBenefits,
    dedupeIncludedReceptionDesks: (items) => items, restoreMissingSignaturePresetArches,
    fixedWallHeight: 2.5,
    normalizeSceneItem: (item) => item,
  });
  for (const name of ['dbSceneToScene', 'applyPresetDefaultColorOptions', 'mergePresetDefaultsIntoDraftOptions', 'presetIncludedItemQuota']) loadFunction(api, store, name);
  const result = api.dbSceneToScene({ client_status: 'draft', source_payload: {},
    salon_offers: { metadata: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 } } },
    stand_presets: { base_config: { autoSpotsRule: { rail3Type: 'rail' } } },
  });
  assert.equal(result.source_payload.packBenefits.allowanceAmount, 1600);
  assert.equal(result.source_payload.options.ledRailsEnabled, false);
  assert.equal(result.source_payload.options.autoSpotsRule, null);
  const signature = api.dbSceneToScene({
    offer: 'Signature', width_m: 5, depth_m: 4, client_status: 'configured',
    source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 }, pricing: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 } } },
    scene_items: [], stand_presets: { base_config: {} },
  });
  assert.equal(signature.source_payload.packBenefits.allowanceAmount, 800);
  assert.equal(signature.source_payload.pricing.packBenefits.allowanceAmount, 800);

  const arch = { item_uid: 'preset-arch', type: 'asset-arche-signature-2m-spot', x: .6, z: -1,
    config: { options: { signatureArchColorHex: '#abcdef' } } };
  const draft = { ...signature, offer: 'Signature', client_status: 'draft', dimensions: { width: 6, depth: 4 }, base_preset_id: 'back',
    scene_items: [{ item_uid: 'scene-table', type: 'table' }],
    stand_presets: { width_m: 3, depth_m: 3, stand_preset_items: [arch, { type: 'counter' }] } };
  const hydrated = api.dbSceneToScene(draft);
  assert.deepEqual(Array.from(hydrated.items, ({ id }) => id), ['scene-table', 'preset-arch']);
  const restored = hydrated.items[1];
  assert.equal(restored.x, 1.2);
  assert.equal(restored.z, -1.5);
  assert.equal(restored.included, true);
  assert.equal(restored.options.signatureArchColorHex, '#abcdef');
  assert.equal(hydrated.source_payload.options.signaturePresetArchInitialized, true);
  assert.equal(api.dbSceneToScene({ ...draft, client_status: 'configured' }).items.length, 1);
  assert.equal(api.dbSceneToScene({ ...draft, source_payload: hydrated.source_payload }).items.length, 1, 'Do not restore an arch after removal');
  const customized = { item_uid: 'my-arch', type: 'asset-mur-led-signature-3m' };
  assert.deepEqual(Array.from(api.dbSceneToScene({ ...draft, scene_items: [customized] }).items, ({ id }) => id), ['my-arch']);
});

test('objects, options and furniture insurance consume one allowance and recalculation is idempotent', () => {
  const lines = [
    { type: 'desk', total: 753 }, { type: 'logo', total: 279 }, { type: 'color', total: 79 },
    { type: 'electricity', total: 49 }, { type: 'wall-cover', total: 288 },
    { type: 'mandatory-furniture-insurance', total: 60.21 },
  ];
  const benefits = { mode: 'allowance', allowanceAmount: 1000 };
  const result = withPackAllowance(lines, benefits);
  assert.ok(Math.abs(result.reduce((sum, line) => sum + line.total, 0) - 508.21) < 1e-10);
  assert.deepEqual(withPackAllowance(result, benefits), result);
  const covered = withPackAllowance(lines, { mode: 'allowance', allowanceAmount: 5000 });
  assert.equal(covered.reduce((sum, line) => sum + line.total, 0), 0);
  assert.deepEqual(withPackAllowance(result, { mode: 'included-items' }), lines);
});

test('scene pricing deducts the allowance after objects, shared options, covers, floor, colours and insurance', () => {
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, normalizePackBenefits, scenePackBenefits, packAllowanceBreakdown, isSignatureScene: () => false,
    manualPurchaseOrderLines: (scene) => manualOrderRowsToPricingLines(scene?.source_payload?.manualPurchaseOrderLines),
    roundCurrency: (value) => Math.round(value * 100) / 100,
    normalizeBaseItemsForUi: (value) => value,
    baseItemsToCountMap: () => new Map(),
    mergeBaseUsageRows: (value) => value,
    automaticBaseUsageRows: () => [],
    findCatalogEntry: () => ({ label: 'TV', price: 600 }),
    cartItemBasePrice: () => 600,
    textureSlotColorSupplement: () => 0,
    isFurnitureInsuranceEligible: () => false,
    pricingLineLabelForItems: () => 'TV', itemOptionLines: () => [], uniqueTextValues: (value) => value,
    itemReferenceWithOptions: () => '', assetReference: () => '',
    counterVariantUpgradeOptionLine: () => null, counterColorOptionLine: () => null, counterLogoOptionLine: () => null,
    globalSharedOptionLines: () => [{ type: 'technician', total: 100 }],
    isIncludedColorSelection: () => false,
    formatNumber: String,
    wallCoverEnabledForSurface: () => true,
    roundLinearMeters: (value) => value,
    wallCoverUnitPrice: 288,
    furnitureInsuranceLine: () => ({ type: 'mandatory-furniture-insurance', total: 25 }),
  });
  for (const name of ['calculateScenePricing', 'sceneBaseItems', 'sceneHasBaseItems', 'isIncludedSceneItem', 'countSceneItems', 'mergeIncludedCountMaps', 'wallCoverIncludedLinearMeters']) loadFunction(api, appSource, name);
  const scene = { source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1000 }, baseItems: [{ type: 'tv', quantity: 1 }] } };
  const pricing = api.calculateScenePricing({ catalog: [], items: [{ id: 'tv', type: 'tv' }], scene,
    colorSelections: [{ usage: 'Moquette', color: { price: 10 }, quantityM2: 2 }],
    technicalFloor: { id: 'floor', price: 5, area: 10 }, wallCoverSurfaces: [{ width: 2 }],
  });
  assert.equal(pricing.grossTotal, 1371);
  assert.equal(pricing.total, 371);
  assert.equal(pricing.allowanceApplied, 1000);
  assert.equal(pricing.lines.reduce((sum, line) => sum + line.total, 0), pricing.total);
  assert.equal(pricing.baseItems.length, 0);
  assert.equal(pricing.billableCounts.get('tv'), 1);
  api.isSignatureScene = (current) => current.offer === 'Signature';
  const signature = api.calculateScenePricing({ catalog: [], items: [{ id: 'tv', type: 'tv', included: true }],
    scene: { offer: 'Signature', dimensions: { width: 5, depth: 5 }, source_payload: { baseItems: [] } },
  });
  assert.equal(signature.lines.find((line) => line.type === 'tv').total, 600);
  assert.equal(signature.allowanceAmount, 1000);
  assert.equal(signature.allowanceApplied, 725);
  assert.equal(signature.total, 0);
  const lighting = api.calculateScenePricing({ catalog: [], items: [
    { id: 'automatic', type: 'rail', included: true, autoLedRail: true },
    { id: 'shop', type: 'rail' },
  ], scene: { offer: 'Signature', dimensions: { width: 5, depth: 5 }, source_payload: { baseItems: [] } } });
  assert.equal(lighting.billableCounts.get('rail'), 1, 'Only a shop-added rail consumes the accessories allowance, not the automatic pack lighting');
  assert.equal(lighting.lines.find((line) => line.type === 'rail').quantity, 1);
});

test('BDC keeps the negative allowance, including fully covered orders, without accepting arbitrary negative prices', () => {
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, packAllowanceLineType,
    roundCurrency: (value) => Math.round(value * 100) / 100,
    findCatalogEntry: () => null, assetReference: () => '', uniqueTextValues: (value) => value,
    purchaseOrderBaseLabel: (value) => value, purchaseOrderDisplayLabel: (value) => value,
  });
  for (const name of ['normalizePurchaseOrderLines', 'purchaseOrderFromPricingLines']) loadFunction(api, appSource, name);
  for (const amount of [750, 1250]) {
    const lines = withPackAllowance([{ type: 'desk', label: 'Comptoir', quantity: 1, unitPrice: amount, total: amount }], { mode: 'allowance', allowanceAmount: 1000 });
    const order = api.purchaseOrderFromPricingLines(lines);
    assert.equal(order.total, Math.max(0, amount - 1000));
    assert.equal(order.lines.at(-1).type, packAllowanceLineType);
    assert.equal(order.lines.at(-1).total, -Math.min(amount, 1000));
  }
  assert.equal(api.normalizePurchaseOrderLines([{ type: 'invalid', quantity: 1, total: -100 }]).length, 0);
});

test('allowance scenes cannot regain automatic pack LEDs from preset defaults on reload', () => {
  const storeSource = readFileSync(new URL('../src/data/sceneStore.js', import.meta.url), 'utf8');
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, sceneLightingOptions, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, scenePackBenefits });
  for (const name of ['applyPresetDefaultColorOptions', 'mergePresetDefaultsIntoDraftOptions']) loadFunction(api, storeSource, name);
  const result = api.applyPresetDefaultColorOptions({ client_status: 'in_progress',
    source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1000 } },
    stand_presets: { base_config: { autoSpotsRule: { rail3Type: 'rail' } } },
  });
  assert.equal(result.options.ledRailsEnabled, false);
  assert.equal(result.options.autoSpotsRule, null);
});

test('Signature automatic lighting is independent from its accessories allowance and repairs legacy disabled scenes once', () => {
  const rule = { twoSpotType: 'rail-2', threeSpotType: 'rail-3' };
  const scene = { offer: 'Signature', dimensions: { width: 6, depth: 3 } };
  assert.equal(scenePackBenefits(scene).mode, 'allowance');
  assert.equal(hasAutomaticPackLighting(scene), true);
  const legacy = { ledRailsEnabled: false, autoSpotsRule: null, language: 'fr', ledRailOverrides: { spot: { x: 1 } } };
  const restored = sceneLightingOptions(scene, legacy, rule);
  assert.equal(restored.ledRailsEnabled, true);
  assert.equal(restored.autoSpotsRule, rule);
  assert.equal(restored.signatureLightingVersion, 1);
  assert.equal(restored.language, 'fr');
  assert.equal(restored.ledRailOverrides, legacy.ledRailOverrides);
  assert.equal(legacy.ledRailsEnabled, false, 'Loading must not mutate saved scene options');
  assert.deepEqual(sceneLightingOptions(scene, restored, rule), restored);
  assert.equal(sceneLightingOptions(scene, { ...restored, ledRailsEnabled: false }, rule).ledRailsEnabled, false, 'An explicit removal after restoration survives reload');
  const fallback = sceneLightingOptions(scene, legacy);
  assert.equal(fallback.ledRailsEnabled, true, 'Existing Signature scenes can use the catalog rails without a preset rule');
  assert.equal(sceneLightingOptions(scene, { ...fallback, ledRailsEnabled: false }).ledRailsEnabled, false);
  assert.equal(sceneLightingOptions(scene, { ledRailsEnabled: false, autoSpotsRule: rule }).ledRailsEnabled, false, 'Do not undo an existing intentional removal with its configured rule');
  const otherAllowance = { source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1000 } } };
  assert.equal(hasAutomaticPackLighting(otherAllowance), false);
  assert.equal(sceneLightingOptions(otherAllowance, { ledRailsEnabled: true, autoSpotsRule: rule }).ledRailsEnabled, false);
  for (const offer of ['Confort', 'Prestige', 'Équipé']) {
    assert.equal(hasAutomaticPackLighting({ offer }), true);
    assert.equal(sceneLightingOptions({ offer }, { ledRailsEnabled: false }, rule).ledRailsEnabled, false);
  }
});

test('Signature loading restores preset lighting on both draft and validated scenes without restoring included furniture', () => {
  const storeSource = readFileSync(new URL('../src/data/sceneStore.js', import.meta.url), 'utf8');
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, sceneLightingOptions, scenePackBenefits });
  for (const name of ['applyPresetDefaultColorOptions', 'mergePresetDefaultsIntoDraftOptions']) loadFunction(api, storeSource, name);
  const rule = { threeSpotType: 'rail-3' };
  for (const client_status of ['draft', 'configured', 'not_started']) {
    const row = { offer: 'Signature', client_status,
      source_payload: { baseItems: [], options: { ledRailsEnabled: false, autoSpotsRule: null } },
      stand_presets: { base_config: { autoSpotsRule: rule } },
    };
    const restored = api.applyPresetDefaultColorOptions(row);
    assert.equal(restored.options.ledRailsEnabled, true);
    assert.equal(restored.options.autoSpotsRule, rule);
    assert.deepEqual(restored.baseItems, []);
    const removed = api.applyPresetDefaultColorOptions({ ...row, source_payload: { ...restored, options: { ...restored.options, ledRailsEnabled: false } } });
    assert.equal(removed.options.ledRailsEnabled, false);
  }
});

test('allowance scenes inherit automatic reserve rules and charge the default reserve against the allowance', () => {
  const storeSource = readFileSync(new URL('../src/data/sceneStore.js', import.meta.url), 'utf8');
  const presetReserveRules = { small: { includedType: 'reserve-2m2', includedLabel: 'Réserve 2 m²', options: [] } };
  const storeApi = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, sceneLightingOptions, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, scenePackBenefits });
  for (const name of ['applyPresetDefaultColorOptions', 'mergePresetDefaultsIntoDraftOptions']) loadFunction(storeApi, storeSource, name);
  const sourcePayload = storeApi.applyPresetDefaultColorOptions({
    client_status: 'draft',
    source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 }, reserveRules: {} },
    stand_presets: { base_config: { reserveRules: presetReserveRules } },
  });
  assert.equal(sourcePayload.reserveRules.small.includedType, 'reserve-2m2');
  assert.equal(sourcePayload.pricing.reserveRules.small.includedType, 'reserve-2m2');

  const reserveRuleBands = [{ id: 'small', label: 'Petit stand', minArea: 0, maxArea: 20, includedLabel: 'Réserve' }];
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, scenePackBenefits, reserveRuleBandsForPack: () => reserveRuleBands, sceneOfferLabel: () => 'Confort' });
  for (const name of ['normalizeComplementaryOptions', 'normalizeReserveRules', 'sceneReserveRules']) loadFunction(api, appSource, name);
  const rules = api.sceneReserveRules({
    source_payload: { packBenefits: { mode: 'allowance', allowanceAmount: 1600 }, reserveRules: presetReserveRules },
  });
  assert.equal(rules.small.includedType, 'reserve-2m2');
  assert.equal(rules.small.chargeIncluded, true);

  const itemApi = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine,
    isSignaturePackLabel: () => false,
    reserveDoorColorForPack: () => '',
    normalizeComplementaryOptions: api.normalizeComplementaryOptions,
    findCatalogEntry: (_catalog, type) => ({ type, label: 'Réserve 2 m²', price: 450 }),
    reserveOptionPrice: (_option, entry) => entry.price,
    makeItem: (type) => ({ type, options: {} }),
    constrainItem: (item) => item,
  });
  loadFunction(itemApi, appSource, 'makeAutomaticReserveItems');
  const [reserve] = itemApi.makeAutomaticReserveItems(rules.small, '', [], 5, 4, 'back', 'SITL 2027', {});
  assert.equal(reserve.included, false);
  assert.equal(reserve.priceMode, 'billable');
  assert.equal(reserve.options.unitPrice, 450);
});

test('a full BDC still displays the allowance within its 15 template rows and retains the correct sum', () => {
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, packAllowanceLineType, roundCurrency: (value) => Math.round(value * 100) / 100 });
  loadFunction(api, appSource, 'purchaseOrderTemplateRows');
  const lines = withPackAllowance(Array.from({ length: 18 }, (_, index) => ({ type: `object-${index}`, total: 100 })), { mode: 'allowance', allowanceAmount: 1000 });
  const rows = api.purchaseOrderTemplateRows(lines);
  assert.equal(rows.length, 15);
  assert.equal(rows.at(-1).type, packAllowanceLineType);
  assert.equal(rows.reduce((sum, row) => sum + row.total, 0), 800);
});

test('the actual BDC template stores a negative allowance and net HT/VAT/TTC totals', async () => {
  const template = readFileSync(new URL('../public/templates/bon-commande-template.pdf', import.meta.url));
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, PDFDocument, StandardFonts, rgb, Blob, Uint8Array, console, packAllowanceLineType,
    roundCurrency: (value) => Math.round(value * 100) / 100,
    uniqueTextValues: (values) => [...new Set(values)],
    fetch: async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(template).buffer }),
  });
  for (const name of ['fillPurchaseOrderTemplate', 'purchaseOrderTemplateRows', 'purchaseOrderTemplateFieldMap', 'drawPurchaseOrderHeaderLine', 'setPdfFieldAny', 'moneyPdf', 'toPdfWinAnsi', 'truncatePdfText']) loadFunction(api, appSource, name);
  const lines = withPackAllowance([{ type: 'desk', label: 'Comptoir accueil', quantity: 1, unitPrice: 1250, total: 1250 }], { mode: 'allowance', allowanceAmount: 1000 });
  const blob = await api.fillPurchaseOrderTemplate({ lines, total: 250 });
  const document = await PDFDocument.load(await blob.arrayBuffer());
  const form = document.getForm();
  const fields = api.purchaseOrderTemplateFieldMap(form);
  assert.match(form.getTextField(fields.rows[1].description).getText(), /Forfait accessoires/);
  assert.equal(form.getTextField(fields.rows[1].total).getText(), '-1 000,00 €');
  assert.equal(form.getTextField(fields.total).getText(), '250,00 €');
  assert.equal(form.getTextField(fields.tva).getText(), '50,00 €');
  assert.equal(form.getTextField(fields.totalTtc).getText(), '300,00 €');
});

test('pack settings preserve unrelated metadata and clear base quotas only in allowance mode', async () => {
  const storeSource = readFileSync(new URL('../src/data/sceneStore.js', import.meta.url), 'utf8');
  const api = vm.createContext({ includedCounterPowerItems, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, wallCoverPackTariff, wallCoverQuote, signatureArchSizeSupplementLines, signatureFootprintSupplementLine, normalizePackBenefits, isSignaturePackScene, supabase: null });
  for (const name of ['saveSalonOfferBaseItems', 'normalizeBaseItems']) loadFunction(api, storeSource, name);
  const offer = { id: 'offer', metadata: { custom: 'keep' } };
  const result = await api.saveSalonOfferBaseItems(offer, [{ type: 'desk', quantity: 1 }], { mode: 'allowance', allowanceAmount: '1200' });
  assert.equal(result.metadata.custom, 'keep');
  assert.equal(result.metadata.baseItems.length, 0);
  assert.equal(result.metadata.packBenefits.allowanceAmount, 1200);
  const legacy = await api.saveSalonOfferBaseItems(offer, [{ type: 'desk', quantity: 1 }]);
  assert.equal(legacy.metadata.baseItems.length, 1);
  const signature = await api.saveSalonOfferBaseItems({ ...offer, name: 'Signature' }, [{ type: 'desk', quantity: 1 }], { mode: 'included-items', allowanceAmount: 1600 });
  assert.equal(signature.metadata.packBenefits.mode, 'allowance');
  assert.equal(signature.metadata.packBenefits.allowanceAmount, 0);
  assert.equal(signature.metadata.baseItems.length, 0);
});
