import { electricalWallClearance, electricalClearanceRect, applyElectricalClearance } from '../src/electricalClearance.js';
import { isSignatureLedArch } from '../src/signatureArchVariants.js';
import { groupStructuralAsset } from '../src/groupPlacement.js';
import { normalizeBatElectricalPicto, normalizeBatElectricalPictos, electricalPictoPoint } from '../src/batElectricalPicto.js';
import { includedCounterPowerItems } from '../src/includedCounterPower.js';
import { technicalRiggingPowerEnd, technicalSignRigging } from '../src/technicalRigging.js';
import { layoutTechnicalDimensions, nearestRiggingAnchors, technicalEdgeDimensions } from '../src/technicalDimensionLayout.js';
import { signatureHeadTopArtworkSlotId } from '../src/signatureHeadInformation.js';
import { sceneHeadCountry } from '../src/equippedHeadInformation.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { normalizeImageFraming } from '../src/imageFraming.js';
import { technicalA3 } from '../src/technicalPrintLayout.js';
import { layoutTechnicalVisuals, technicalFrontPage } from '../src/technicalVisualLayout.js';
import { Euler, Vector3 } from 'three';
import { scenePackBenefits, sceneLightingOptions } from '../supabase/functions/_shared/packBenefits.js';
import { normalizeHexColor, recoloredImageCacheKey, recolorImageUrl, sampleImageColor } from '../src/imageColorReplacement.js';
import { sceneFloorDepth, standWallThickness } from '../src/standFloorGeometry.js';
import { woodFinishLabel } from '../src/finishLabels.js';

const source = readFileSync(new URL('../src/technicalExport.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, '');

function runtime() {
  const text = [];
  const images = [];
  const rectangles = [];
  const outlines = [];
  const points = [];
  const ctx = new Proxy({
    fillText(value, x, y) { text.push({ value, x, y }); },
    drawImage(...args) { images.push(args); },
    fillRect(x, y, width, height) { rectangles.push({ x, y, width, height, color: ctx.fillStyle }); },
    strokeRect(x, y, width, height) { outlines.push({ x, y, width, height }); },
    moveTo(x, y) { points.push([x, y]); },
    lineTo(x, y) { points.push([x, y]); },
    measureText(value) { return { width: String(value).length * 8 }; },
  }, { get(target, key) { return key in target ? target[key] : () => {}; } });
  const canvas = { getContext: () => ctx, toDataURL: () => 'data:image/png;base64,aGVhZA==' };
  const api = vm.createContext({ revisedFurniture: {}, technicalA3, technicalFrontPage, layoutTechnicalVisuals, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, includedCounterPowerItems, electricalPictoPoint, groupStructuralAsset, isSignatureLedArch, normalizeBatElectricalPicto, normalizeBatElectricalPictos, document: { createElement: () => canvas }, console, normalizeImageFraming, scenePackBenefits, normalizeHexColor, recoloredImageCacheKey, recolorImageUrl, sampleImageColor, technicalRiggingPowerEnd, technicalSignRigging, signatureHeadTopArtworkSlotId });
  Object.assign(api, { sceneFloorDepth, wallThicknessMeters: standWallThickness, woodFinishLabel,
    layoutTechnicalDimensions, nearestRiggingAnchors, technicalEdgeDimensions });
  vm.runInContext(source, api);
  return { api, canvas, text, images, rectangles, outlines, points, ctx };
}

const imageUrl = 'https://storage.example/scene-options/counter-preview.jpg';
const counter = (id, options = {}) => ({ id, type: 'counter', label: 'Comptoir accueil', x: 0, z: 0, dimensions: { width: 1, depth: 0.5 }, options: { binary3Enabled: true, binary3ImageUrl: imageUrl, ...options } });

test('AMCO uses billed furniture quantities, not the pictograms or included pack items', () => {
  const { api } = runtime();
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  for (const name of ['technicalBillableFurniture', 'isFurnitureInsuranceEligible', 'configuredMarketCategory']) {
    const start = appSource.indexOf(`function ${name}(`);
    vm.runInContext(appSource.slice(start, appSource.indexOf('\n}\n', start) + 2), api);
  }
  const furnitureCategory = { category: 'Mobilier' };
  const items = [
    { type: 'chair', label: 'Chaise', dimensions: furnitureCategory },
    { type: 'table', label: 'Table', dimensions: furnitureCategory },
    { type: 'high-table', label: 'Mange-debout', dimensions: furnitureCategory },
    { type: 'included', label: 'Fauteuil inclus', dimensions: furnitureCategory },
    { type: 'sign', label: 'Enseigne', dimensions: { category: 'Signalétique' } },
    { type: 'arch', label: 'Arche', dimensions: furnitureCategory },
  ];
  const bill = (type, quantity, total) => ({ type, quantity, total });
  const billed = [bill('chair', 4, 288), bill('table', 1, 93), bill('high-table', 2, 130),
    bill('included', 1, 0), bill('sign', 1, 90), bill('arch', 1, 300),
    bill('mandatory-furniture-insurance', 1, 31.22), bill('pack-allowance', 1, -100)];
  let recalculated = false;
  Object.assign(api, {
    isHiddenIncludedCounterItem: () => false, isHiddenPrestigeBaseItem: () => false, isPrestigeScene: () => false,
    normalizeTextValue: (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
    shopCartItemVisible: () => true,
    findCatalogEntry: (catalog, type) => catalog.find(entry => entry.type === type),
    purchaseOrderDisplayLabel: label => label,
    sceneOfferLabel: () => 'Confort',
    calculateScenePricing: () => { recalculated = true; return { lines: billed }; },
  });
  const expected = [
    { label: 'Chaise', quantity: 4 }, { label: 'Table', quantity: 1 }, { label: 'Mange-debout', quantity: 2 },
  ];
  const from = (scene) => JSON.parse(JSON.stringify(api.technicalBillableFurniture(scene, items, items)));
  assert.deepEqual(from({ source_payload: { pricing: { lines: billed } } }), expected);
  assert.deepEqual(from({ source_payload: { pricing: { lines: [] } } }), []);
  assert.equal(recalculated, false);
  assert.deepEqual(from({}), expected);
  assert.equal(recalculated, true);
});

test('reserve electrical filtering follows the room geometry and the mounted face', () => {
  const { api } = runtime();
  const floor = { reserveFootprints: [{ x: 0, z: 0, width: 2, depth: 1, rotation: 90 }] };
  const inside = (item) => api.technicalItemInReserve(item, floor, 6, 4);
  assert.equal(inside({ x: .1, z: .9 }), true);
  assert.equal(inside({ x: .9, z: .1 }), false);
  assert.equal(inside({ x: .1, z: .9, ceilingMounted: true }), false);
  const mounted = { type: 'screen', x: 0, wall: 'object-wall:reserve', modelSize: [1, .6, .08],
    wallSurface: { orientation: 'z', centerAxis: 0, normalAxis: .5, length: 1 } };
  assert.equal(inside({ ...mounted, wallSide: -1 }), true);
  assert.equal(inside({ ...mounted, wallSide: 1 }), false);
});

test('the BAT displays the Bois label for legacy Nebraska oak selections', () => {
  const { api } = runtime();
  const item = counter('oak', { binary2ColorName: 'H3331 Chêne Nebraska naturel ST10' });
  assert.ok(api.technicalItemOptionLines(item).includes('Couleur : Bois'));
});

test('the BAT receives included and selected countertop power strips without duplicates', () => {
  const { api } = runtime();
  const catalog = [{ type: 'triplette', label: 'Triplette', modelSize: [.23, .05, .13], dimensions: { category: 'Électricité' } }];
  const base = { ...counter('included'), included: true };
  const optional = counter('optional', { counterPowerEnabled: true });
  const items = [base, optional, counter('without-strip')];
  const plan = api.technicalItemsForPlan(items, 6, 3, catalog);
  assert.equal(plan.filter(item => item.autoCounterPower).length, 2);
  assert.ok(plan.some(item => item.id === 'counter-power-optional' && item.surfaceHostId === 'optional'));
  assert.equal(api.technicalItemsForPlan([...items, ...includedCounterPowerItems(items, catalog)], 6, 3, catalog)
    .filter(item => item.autoCounterPower).length, 2);
});

test('the BAT prints the aisle code on the requested edge without duplicating the label', () => {
  for (const [side, expected] of [
    ['top', [400, 175]], ['bottom', [400, 582]], ['left', [74, 350]], ['right', [733, 350]],
  ]) {
    const { api, ctx, text } = runtime();
    let translated = [0, 0];
    ctx.translate = (x, y) => { translated = [x, y]; };
    api.drawPlanAisle(ctx, 100, 200, 600, 300, 20, { aisleSide: side, aisleNumber: 'ALLÉE 07B' });
    assert.equal(text.length, 1);
    assert.equal(text[0].value, 'Allée 07B');
    assert.deepEqual([text[0].x + translated[0], text[0].y + translated[1]], expected);
  }
  const { api, ctx, text } = runtime();
  api.drawPlanAisle(ctx, 100, 200, 600, 300, 20, { aisleSide: null, aisleNumber: '07B' });
  assert.deepEqual(text, [{ value: 'Allée', x: 400, y: 582 }]);
  text.length = 0;
  api.drawPlanAisle(ctx, 100, 200, 600, 300, 20, { aisleSide: 'bottom', aisleNumber: 'P' }, technicalFrontPage.gallery.y - 24);
  assert.deepEqual(text, [{ value: 'Allée P', x: 400, y: 816 }], 'The print aisle label clears object badges and stays above artwork previews');
});

test('Signature BAT footprint follows the arch color and stand depth instead of the generic square', () => {
  const { api, ctx, rectangles } = runtime();
  const arch = { id: 'arch', type: 'arche-signature', label: 'Arche Signature', x: -.7, z: -.8, modelSize: [1.1, 3, 2], options: { signatureArchColorHex: '#2255aa' } };
  const floor = api.technicalFloorContext([arch], [], 4);
  assert.equal(floor.signature, true);
  assert.equal(floor.footprints[0].width, 1.1);
  assert.equal(floor.footprints[0].depth, 4.5);
  assert.ok(Math.abs(floor.footprints[0].z - .25) < 1e-9, 'The strip stays aligned with the stand, independently from the arch depth');
  const transforms = [];
  ctx.translate = (...point) => transforms.push(point);
  api.drawCarpetFootprint(ctx, 100, 200, 600, 400, 'back', 100, floor);
  assert.equal(rectangles.length, 1);
  assert.equal(rectangles[0].color, '#d1dbed', 'The arch footprint remains blue but prints as a light tint');
  assert.ok(Math.abs(rectangles[0].width - 110) < 1e-9);
  assert.equal(rectangles[0].height, 450);
  assert.deepEqual(transforms[0], [330, 425]);
});

test('Signature without an arch and disabled generic footprints never draw the square', () => {
  const { api, ctx, rectangles } = runtime();
  for (const floor of [{ signature: true, footprints: [] }, { footprintEnabled: false }]) {
    api.drawCarpetFootprint(ctx, 0, 0, 600, 400, 'back', 100, floor);
  }
  assert.equal(rectangles.length, 0);
  api.drawCarpetFootprint(ctx, 0, 0, 600, 400, 'back', 100);
  assert.equal(rectangles.length, 1, 'Confort, Prestige and Equipe retain their existing footprint');
  assert.equal(rectangles[0].width, 100);
  assert.equal(rectangles[0].height, 100);
  const sourceFloor = { signature: true, footprints: [{ width: 1.4, depth: 4.5, x: .3, z: .25, rotation: 0, color: '#445566' }] };
  assert.equal(api.technicalFloorContext([{ sourceOptions: { carpetFootprintEnabled: false }, sourceFloor }], [], 4).footprints, sourceFloor.footprints, 'Exact 3D group bounds take priority over flattened BAT children');
});

test('BAT paints a subtle tint for saved carpet and footprint colors', () => {
  const { api, ctx, rectangles } = runtime();
  const marker = {
    sourceOptions: { carpetColorHex: '#d00000', defaultColorOptions: { carpetColorHex: '#000', carpetFootprintColorHex: '#0044ad' } },
    sourceFloor: { signature: false, footprintEnabled: true },
  };
  const input = { width: 6, depth: 4, layout: 'back', items: [marker], catalog: [] };
  api.renderTechnicalPlanCanvas(input);
  assert.ok(rectangles.some(rect => rect.color === '#f8dbdb'), 'Selected red on the floor takes precedence over the pack default');
  assert.ok(rectangles.some(rect => rect.color === '#c9d8ee'), 'The footprint has a separate color and tint');
});

test('BAT furniture and SVG pictos turn in the same direction as the 3D scene', () => {
  const { api, ctx } = runtime();
  const image = { width: 100, height: 50 };
  for (const degrees of [0, 45, 90, -90, 180, 270]) {
    const expected = new Vector3(1, 0, 0).applyEuler(new Euler(0, degrees * Math.PI / 180, 0));
    for (const draw of [
      () => api.drawRotatedObject(ctx, 0, 0, 100, 50, degrees, '#fff', '1'),
      () => api.drawRotatedPictoObject(ctx, 0, 0, 100, 50, degrees, image, '1'),
      () => api.drawCeilingObject(ctx, 0, 0, 100, 50, degrees, image, '#fff', '1'),
    ]) {
      const angles = [];
      ctx.rotate = (angle) => angles.push(angle);
      draw();
      assert.equal(angles.length, 1);
      assert.ok(Math.abs(Math.cos(angles[0]) - expected.x) < 1e-10);
      assert.ok(Math.abs(Math.sin(angles[0]) - expected.z) < 1e-10);
    }
  }
});

test('the BAT compensates native reception-desk orientation without losing scene rotation', () => {
  const { api, ctx } = runtime();
  const variants = [
    'asset-banque-accueil-bois-1m-signa-mr48wzmt',
    'asset-banque-accueil-bois-1-5m-signa-mr48wom9',
    'asset-banque-accueil-bois-2m-signa-mr48x5w9',
    'asset-banque-accueil-blanc-0-5m-signa-mvghqhov',
  ];
  const entries = [...variants, 'asset-comptoir-standard'].map((type) => ({ type, label: 'Comptoir accueil', dimensions: { batPictoUrl: '/counter.svg' } }));
  const group = { type: 'group-reception', dimensions: { isVariantGroup: true, variantAssets: entries } };
  const catalog = [...entries, group];
  const drawn = [];
  const image = { width: 200, height: 100 };
  api.drawRotatedPictoObject = (_ctx, x, y, _w, _h, rotation) => drawn.push({ x, y, rotation });
  for (const rotation of [0, 90, 180, 270]) {
    const items = [
      ...entries.map((entry, index) => ({ ...entry, id: `counter-${index}`, x: 0, z: .5, rotation })),
      { id: 'variant', type: group.type, x: 0, z: .5, rotation, options: { variantAssetType: variants[1] } },
    ];
    drawn.length = 0;
    api.drawPlan(ctx, 6, 4, 'back', items, catalog, new Map([['/counter.svg', image]]));
    assert.deepEqual(drawn.map((entry) => entry.rotation), [rotation + 180, rotation + 180, rotation + 180, rotation + 180, rotation, rotation + 180]);
    assert.ok(drawn.every((entry) => entry.x === drawn[0].x && entry.y === drawn[0].y));
  }
});

test('the BAT draws nominal rigging spans and exact offsets', () => {
  const { api, ctx, text } = runtime();
  const base = { id: 'sign', x: .5, z: .25, dimensions: { ceilingMounted: true }, modelSize: [2, 5.8, 2] };
  const hex = { ...base, type: 'asset-enseigne-haute-hexagonale-smcl-1500x1300mm-ht-mqqg851n' };
  const square1 = { ...base, label: 'Enseigne haute 1 m' };
  const square2 = { ...base, type: 'asset-enseigne-haute-aluminium-2000x2000x1000mm-ht-mrbwze9h', rotation: 90 };
  const rotated = technicalSignRigging({ ...hex, rotation: 90 });
  assert.deepEqual(rotated.points.map(({ x, z }) => [Math.round(x * 1000), Math.round(z * 1000)]), [[500, 600], [500, -100]]);
  assert.equal(technicalSignRigging({ ...hex, options: { prestigeHidden: true } }), null);
  for (const [item, labels] of [
    [hex, ['2150', '1750', '700']],
    [square1, ['2500', '1250', '1000']],
    [square2, ['1500', '750', '2000', '2000']],
  ]) {
    text.length = 0;
    api.drawPlan(ctx, 6, 4, 'back', [item], []);
    assert.deepEqual(text.slice(-1 - labels.length, -1).map(({ value }) => value), labels);
  }
  text.length = 0;
  api.drawPlan(ctx, 6, 4, 'back', [hex], [], new Map(), [], [], true, { items: { sign: { hidden: true } } });
  assert.ok(!text.some(({ value }) => value === '700'));
});

test('the sign power symbol follows the end nearest the reserve, including rotated signs', () => {
  const sign = { label: 'Enseigne haute 2 m', x: 0, z: 0 };
  const left = { x: -2, z: -1, width: 1, depth: 2 };
  const right = { ...left, x: 2, rotation: 90 };
  const { points } = technicalSignRigging(sign);
  assert.equal(technicalRiggingPowerEnd(points, [left]), 0);
  assert.equal(technicalRiggingPowerEnd(points, [right]), 1);
  const turned = technicalSignRigging({ ...sign, rotation: 90 });
  assert.equal(technicalRiggingPowerEnd(turned.points, [left]), 1);
  assert.equal(technicalRiggingPowerEnd(turned.points), 1);
});

test('a saved Signature top logo replaces only its own automatic head text on the BAT', () => {
  const { api } = runtime();
  const logo = 'https://storage.example/top-logo.png';
  const left = { id: 'head-left', label: 'Tête de cloison Signature Gauche', options: { headMainImageUrl: imageUrl } };
  const right = { id: 'head-right', label: 'Tête de cloison Signature Droite' };
  const marker = {
    sourceOptions: { partitionHeadVisuals: { left: { textureSlotValues: { [signatureHeadTopArtworkSlotId]: { imageUrl: logo } } } } },
    sourceHeadInformation: [{ itemId: left.id, side: 'left', imageUrl: '/auto-left.png' }, { itemId: right.id, side: 'right', imageUrl: '/auto-right.png' }],
  };
  const visuals = api.technicalPlanVisuals([left, right, marker]);
  const layout = layoutTechnicalVisuals(visuals);
  assert.equal(layout.slots[0].primary.imageUrl, imageUrl);
  assert.equal(layout.slots[1].primary.imageUrl, logo);
  assert.equal(layout.slots[1].primary.format, '500 × 350 mm');
  assert.deepEqual(layout.slots[1].visuals.map(({ imageUrl }) => imageUrl), [logo, '/auto-right.png']);
  assert.equal(api.technicalPlanVisuals([marker]).find(visual => visual.role === 'head-text').imageUrl, logo, 'Older scene-level storage is also supported');
});

test('BAT SVG pictograms keep their transparent background and the PNG is A3-ready', () => {
  const { api, canvas, ctx, rectangles } = runtime();
  const image = { width: 100, height: 50 };
  api.drawRotatedPictoObject(ctx, 0, 0, 100, 50, 0, image, '1');
  api.drawCeilingObject(ctx, 0, 0, 100, 50, 0, image, '#fff', '2');
  for (const wall of ['back', 'left', 'right']) api.drawWallItemTop(ctx, { type: 'screen', wall, x: 0 }, 4, 3, 100, 8, (x) => x * 100, (z) => z * 100, '3', { width: 1, depth: 0.2 }, 'TV', image);
  for (const orientation of ['x', 'z']) api.drawObjectWallItemTop(ctx, { x: 0, wallSurface: { orientation, normalAxis: 0, centerAxis: 0, length: 2 } }, 100, (x) => x * 100, (z) => z * 100, '4', 100, 20, 'TV', image);
  assert.equal(rectangles.length, 0);

  api.renderTechnicalPlanCanvas({ width: 4, depth: 3, layout: 'u', items: [], catalog: [] });
  assert.equal(canvas.width, 4950);
  assert.ok(canvas.height >= 3410);
});

test('variant BAT pictograms use one SVG template per variant and a cache entry per selected color', () => {
  const { api } = runtime();
  const templateUrl = 'https://storage.example/object-assets/bar-160.svg';
  const catalog = [{
    type: 'bar-group',
    dimensions: {
      isVariantGroup: true,
      variantMeta: {
        'bar-160': {
          batPictoUrl: templateUrl,
          batPictoPath: 'bar-160.svg',
          batPictoReplaceColor: '#ff18ff',
        },
      },
    },
  }];
  const descriptor = (targetColor) => api.technicalSvgPictoDescriptor({
    type: 'bar-160',
    options: { variantGroupType: 'bar-group', variantColorTargetHex: targetColor },
  }, {}, catalog);

  assert.equal(descriptor('#cc0000').sourceColor, '#ff18ff');
  assert.equal(descriptor('#cc0000').targetColor, '#cc0000');
  assert.notEqual(descriptor('#cc0000').key, descriptor('#0055aa').key);
});

test('asset SVG pictograms follow object colors from finishes, texture slots and variants', () => {
  const { api } = runtime();
  const entry = { type: 'chair', color: '#112233', dimensions: { batPictoUrl: '/chair.svg', batPictoPath: 'chair.svg', batPictoReplaceColor: '#FF18FF' } };
  for (const [options, expected] of [
    [{ binary2Color: '#1a2b3c' }, '#1a2b3c'],
    [{ textureSlotValues: { fabric: { color: '#aabbcc' } } }, '#aabbcc'],
    [{ variantColorSelections: { fabric: { hex: '#334455' } } }, '#334455'],
    [{ variantColorTargetHex: '#ffeedd', binary2Color: '#111111' }, '#ffeedd'],
    [{}, '#112233'],
  ]) {
    const descriptor = api.technicalSvgPictoDescriptor({ type: 'chair', options }, entry);
    assert.equal(descriptor.sourceColor, '#ff18ff');
    assert.equal(descriptor.targetColor, expected);
    assert.equal(descriptor.key, recoloredImageCacheKey('/chair.svg', '#ff18ff', expected));
  }
});

test('pictogram color rules never leak to another SVG override or recolor unconfigured assets', () => {
  const { api } = runtime();
  const entry = { dimensions: { batPictoUrl: '/chair.svg', batPictoPath: 'chair.svg', batPictoReplaceColor: '#ff18ff' } };
  const item = { options: { variantBatPictoUrl: '/other.svg', variantBatPictoPath: 'other.svg', variantColorTargetHex: '#aabbcc' } };
  assert.equal(api.technicalSvgPictoDescriptor(item, entry).sourceColor, '');
  assert.equal(api.technicalSvgPictoDescriptor(item, entry).key, '/other.svg');
  assert.equal(api.technicalSvgPictoDescriptor({ color: '#aabbcc' }, { dimensions: { batPictoUrl: '/original.svg' } }).key, '/original.svg');
  const group = { type: 'chairs', dimensions: { variantMeta: { chair: { ...entry.dimensions, batPictoReplaceColor: '' } } } };
  assert.equal(api.technicalSvgPictoDescriptor({ type: 'chair', options: { variantGroupType: 'chairs', binary2Color: '#aabbcc' } }, entry, [group]).sourceColor, '');
});

test('reception BAT pictos use each live finish rather than a cached grey modal selection', () => {
  const { api } = runtime();
  const entry = { type: 'asset-banque-accueil-1m', label: 'Comptoir accueil', dimensions: { batPictoUrl: '/counter.svg', batPictoReplaceColor: '#ff00ff' } };
  const keys = new Set();
  for (const color of ['#0057a8', '#f0dc0a']) {
    const descriptor = api.technicalSvgPictoDescriptor({ ...entry,
      dimensions: { ...entry.dimensions, batPictoReplaceColor: '' },
      options: { binary2Color: color, variantColorTargetHex: '#cccccc', variantColorSelections: { finish: { hex: '#cccccc' } } },
    }, entry, [entry]);
    assert.equal(descriptor.sourceColor, '#ff00ff', 'Current admin configuration supersedes the saved asset snapshot');
    assert.equal(descriptor.targetColor, color);
    keys.add(descriptor.key);
  }
  assert.equal(keys.size, 2);
  const textured = api.technicalSvgPictoDescriptor({ ...entry, dimensions: { ...entry.dimensions, textureSlots: [{ id: 'finish', kind: 'color', targetName: 'Binary_2' }] }, options: {
    textureSlotValues: { finish: { color: '#1122cc' } }, binary2Color: '#cccccc',
  } }, entry);
  assert.equal(textured.targetColor, '#1122cc', 'Match the material priority used by the 3D renderer');
});

test('image-based melamine finishes do not use their imported grey placeholder as the BAT color', () => {
  const { api } = runtime();
  const entry = { type: 'asset-banque-accueil-1m', label: 'Comptoir accueil bois 1m', dimensions: { batPictoUrl: '/counter.svg', batPictoReplaceColor: '#ff00ff' } };
  const blue = api.technicalSvgPictoDescriptor({ ...entry, options: {
    binary2Color: '#b8b8b8', binary2ColorImage: '/blue-delft.jpeg', variantColorTargetHex: '#b8b8b8',
    variantColorSelections: { finish: { hex: '#b8b8b8', image: '/blue-delft.jpeg' } },
  } }, entry);
  assert.equal(blue.targetImageUrl, '/blue-delft.jpeg');
  const yellow = api.technicalSvgPictoDescriptor({ ...entry, options: { binary2Color: '#b8b8b8', binary2ColorImage: '/yellow.jpeg' } }, entry);
  assert.notEqual(blue.key, yellow.key, 'Imported swatches can all share the same placeholder HEX');
  const disabled = api.technicalSvgPictoDescriptor({ ...entry, options: { binary2ColorImage: '/blue.jpeg' } }, { ...entry, dimensions: { ...entry.dimensions, batPictoReplaceColor: '' } });
  assert.equal(disabled.targetImageUrl, '');
});

test('native wood counters ignore unapplied modal colors and orphaned texture slot values', () => {
  const { api } = runtime();
  const entry = { type: 'asset-banque-accueil-1m', label: 'Comptoir accueil bois 1m', dimensions: { batPictoUrl: '/counter.svg', batPictoReplaceColor: '#ff00ff' } };
  const item = { ...entry, options: {
    variantColorTargetHex: '#b8b8b8', variantColorSelections: { finish: { name: 'Brun taupe', hex: '#b8b8b8' } },
    textureSlotValues: { removed: { color: '#b8b8b8' } },
  } };
  assert.equal(api.technicalSvgPictoDescriptor(item, entry).targetColor, '#c49b63');
  assert.equal(api.technicalSvgPictoDescriptor({ ...item, label: 'Comptoir accueil blanc 0.5m' }, entry).targetColor, '#ffffff');
});

test('the counter picker also refreshes the stored thumbnail and BAT target color', () => {
  const { api } = runtime();
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const start = appSource.indexOf('function counterFinishPatch(');
  const end = appSource.indexOf('\n}\n', start) + 2;
  api.counterWhiteFinish = () => ({ id: 'white' });
  vm.runInContext(appSource.slice(start, end), api);
  assert.equal(api.counterFinishPatch({ id: 'blue', hex: '#0057a8' }).variantColorTargetHex, '#0057a8');
  assert.equal(api.counterFinishPatch({ mode: 'wood' }).variantColorTargetHex, '');
});

test('reserve wall and door pictos fill their exact footprint without shrinking their length', () => {
  const { api, ctx, images } = runtime();
  // Actual Illustrator wall: aspect ratio 284.17/18.1 differs from the 1000/60 mm panel.
  const image = { width: 284.17, height: 18.1 };
  api.drawRotatedPictoObject(ctx, 0, 0, 1000, 60, 90, image, '1', true);
  assert.deepEqual(images[0].slice(1), [-500, -30, 1000, 60]);
  api.drawRotatedPictoObject(ctx, 0, 0, 1000, 60, 90, image, '1');
  assert.ok(images[1][3] < 950, 'The furniture contain mode previously left a gap between touching wall panels');
  for (const rotation of [0, 90, 33]) {
    const group = { id: 'reserve', type: 'reserve', isGroup: true, x: 1.234, z: -.456, rotation,
      children: [0, 1].map((index) => ({ type: 'cloison', x: .06 + index, z: .06, modelSize: [1, 2.5, .06] })),
    };
    const [left, right] = api.flattenTechnicalItems([group], []);
    assert.ok(Math.abs(Math.hypot(right.x - left.x, right.z - left.z) - 1) < 1e-12);
  }
});

test('legacy color rules on a variant still apply to its inherited SVG template', () => {
  const { api } = runtime();
  const entry = { type: 'chair', dimensions: { batPictoUrl: '/chair.svg', batPictoPath: 'chair.svg' } };
  const group = { type: 'chairs', dimensions: { variantMeta: { chair: { batPictoReplaceColor: '#ff18ff' } } } };
  const item = { type: 'chair', options: { variantGroupType: 'chairs', variantColorTargetHex: '#334455' } };
  assert.equal(api.technicalSvgPictoDescriptor(item, entry, [group]).sourceColor, '#ff18ff');
  assert.equal(api.technicalSvgPictoDescriptor({ ...item, options: { ...item.options, variantBatPictoUrl: '/different.svg' } }, entry, [group]).sourceColor, '');
});

test('coffee-machine group instances use the pictogram of the selected physical variant', () => {
  const { api } = runtime();
  const coffee = { type: 'coffee-100', dimensions: { batPictoUrl: '/coffee-100.svg', batPictoPath: 'coffee-100.svg' } };
  const large = { type: 'coffee-300', dimensions: { batPictoUrl: '/coffee-300.svg', batPictoPath: 'coffee-300.svg' } };
  const group = { type: 'coffee-group', dimensions: { isVariantGroup: true, variantAssets: [coffee, large] } };
  for (const options of [{ variantAssetType: large.type }, { variantGroupType: group.type, variantAssetType: large.type }]) {
    const descriptor = api.technicalSvgPictoDescriptor({ type: group.type, options }, group, [group]);
    assert.equal(descriptor.url, '/coffee-300.svg', 'The selected variant can be nested in the group catalogue');
  }
  assert.equal(api.technicalSvgPictoDescriptor({ type: group.type }, group, [group]).url, '/coffee-100.svg');
  assert.equal(api.technicalSvgPictoDescriptor({ type: 'old-coffee', options: { variantAssetType: large.type } }, {}, [large]).url, '/coffee-300.svg');
  const override = { type: group.type, options: { variantAssetType: large.type, variantBatPictoUrl: '/override.svg' } };
  assert.equal(api.technicalSvgPictoDescriptor(override, group, [group]).url, '/override.svg');
});

test('number badges do not cover small power-supply and narrow coffee pictograms', () => {
  const { api, ctx } = runtime();
  for (const [w, h, imageW, imageH] of [[22, 22, 100, 100], [95, 60, 25.79, 86.69]]) {
    for (const rotation of [0, 45, 90, 180, 270]) {
      const circles = [];
      ctx.arc = (x, y, radius) => circles.push({ x, y, radius });
      api.drawRotatedPictoObject(ctx, 200, 300, w, h, rotation, { width: imageW, height: imageH }, '1');
      const scale = Math.min(w / imageW, h / imageH);
      const angle = rotation * Math.PI / 180;
      const bottom = 300 + (Math.abs(Math.sin(angle)) * imageW + Math.abs(Math.cos(angle)) * imageH) * scale / 2;
      assert.equal(circles.length, 1);
      assert.ok(circles[0].y - circles[0].radius >= bottom + 5, 'The badge stays below the rotated pictogram, away from its top/right dimensions');
    }
  }
});

test('rotated group child positions and orientations match Three parent transforms', () => {
  const { api } = runtime();
  for (const degrees of [0, 45, 90, -90, 180, 270]) {
    const group = { id: 'group', isGroup: true, x: 2, z: -1, rotation: degrees,
      children: [{ id: 'desk', type: 'counter', x: 0.8, z: -0.4, rotation: 30 }] };
    const [child] = api.flattenTechnicalItems([group], []);
    const expected = new Vector3(0.8, 0, -0.4).applyEuler(new Euler(0, degrees * Math.PI / 180, 0));
    assert.ok(Math.abs(child.x - (group.x + expected.x)) < 1e-10);
    assert.ok(Math.abs(child.z - (group.z + expected.z)) < 1e-10);
    assert.equal(child.rotation, degrees + 30);
  }
});

test('electrical BAT overlays survive group flattening and use position-specific cache keys', () => {
  const { api } = runtime();
  const dimensions = { batPictoUrl: '/base.svg', batElectricalPictoUrl: '/electric.svg', batElectricalPictoX: .75, batElectricalPictoY: .3, batElectricalPictoSize: .2 };
  const [child] = api.flattenTechnicalItems([{ id: 'group', type: 'group', isGroup: true, dimensions,
    children: [{ id: 'coffee', type: 'coffee' }] }], []);
  const descriptor = api.technicalSvgPictoDescriptor(child, {}, []);
  assert.equal(descriptor.electrical.url, '/electric.svg');
  assert.equal(descriptor.electrical.x, .75);
  const other = api.technicalSvgPictoDescriptor({ ...child, options: { ...child.options, batElectricalPictoX: .25 } }, {}, []);
  assert.notEqual(other.key, descriptor.key);
});

test('all electrical overlays survive flattening and clearing the list overrides stale scene metadata', () => {
  const { api } = runtime();
  const icons = [{ url: '/a.svg', x: .25, y: -.5, size: .2 }, { url: '/b.svg', x: .75, y: 1.5, size: .3 }];
  const dimensions = { batPictoUrl: '/base.svg', batElectricalPictos: icons };
  const [child] = api.flattenTechnicalItems([{ id: 'group', type: 'group', isGroup: true, dimensions, children: [{ id: 'tv', type: 'tv' }] }], []);
  const descriptor = api.technicalSvgPictoDescriptor(child, {}, []);
  assert.equal(descriptor.electricalPictos.length, 2);
  assert.equal(descriptor.electricalPictos[1].y, 1.5);
  const edited = api.technicalSvgPictoDescriptor({ ...child, options: { ...child.options, batElectricalPictos: [icons[0], { ...icons[1], x: 1.5 }] } }, {}, []);
  assert.notEqual(edited.key, descriptor.key, 'Changing any overlay invalidates the BAT cache');
  const cleared = api.technicalSvgPictoDescriptor({ ...child, options: { ...child.options, batElectricalPictos: [], batElectricalPictoUrl: '/old.svg' } }, {}, []);
  assert.equal(cleared.electricalPictos.length, 0);
  const [emptyChild] = api.flattenTechnicalItems([{ id: 'group', type: 'group', isGroup: true, dimensions: { ...dimensions, batElectricalPictos: [] }, children: [{ ...child, options: { batElectricalPictoUrl: '/old.svg' } }] }], []);
  assert.equal(api.technicalSvgPictoDescriptor(emptyChild, {}, []).electricalPictos.length, 0);
});

test('each counter has its own visual and numbered placement, even with the same image', () => {
  const { api } = runtime();
  const visuals = api.technicalPlanVisuals([counter('base'), counter('extra')], [], 4, 3);
  assert.equal(visuals.length, 2);
  assert.equal(visuals[0].reference, 'S1');
  assert.match(visuals[1].placement, /Objet n° 2/);
  assert.equal(visuals[1].imageUrl, imageUrl);
  assert.equal(api.technicalPlanVisuals([counter('off', { binary3Enabled: false })]).length, 0);
});

test('wall and reserve cover previews retain the exact surface location', () => {
  const { api } = runtime();
  const position = [-1.2, 1.25, -0.8];
  const visuals = api.technicalPlanVisuals([{ sourceOptions: {}, sourceVisualSurfaces: [{ label: 'Cloison réserve', position, width: 2, height: 2.5, previewUrl: imageUrl }] }]);
  assert.equal(visuals.length, 1);
  assert.deepEqual(visuals[0].position, position);
  assert.match(visuals[0].placement, /Cloison réserve/);
  assert.equal(visuals[0].format, '2000 × 2500 mm', 'Legacy surfaces without visibleWidth still export');
  assert.equal(visuals[0].imageUrl, imageUrl);
});

test('the admin/email marker exports printable dimensions and preview URLs, not 3D or HD dimensions', () => {
  const { api } = runtime();
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  api.sceneOfferLabel = (scene) => scene.offer || '';
  api.assetReference = (entry, pack) => entry.dimensions?.packPricing?.[pack.toLowerCase()]?.reference || '';
  api.technicalPartitionHeadInformation = () => [];
  api.sceneConstraintsFromPayload = () => [];
  api.isSignatureScene = (scene) => scene.offer === 'Signature';
  api.isSignatureArchItem = (item) => item.options?.signatureBaseKey === 'arche';
  for (const name of ['withTechnicalOptionsMarker', 'wallCoverPreviewsFromCovers', 'wallCoverPreviewForSurface', 'wallCoverEnabledForSurface']) {
    const start = appSource.indexOf(`function ${name}(`);
    const end = appSource.indexOf('\n}\n', start) + 2;
    vm.runInContext(appSource.slice(start, end), api);
  }
  api.wallCoverSurfaceOptions = () => [
    ...[1, 2, 3].map(size => ({ id: `reserve-${size}`, sourceWall: 'reserve', label: 'Cloison réserve', position: [1, 1.25, -1], width: size - .04, visibleWidth: size, height: 2.5 })),
    { id: 'left', label: 'Cloison gauche', width: 1.942, visibleWidth: 1.94, height: 2.5 },
    { id: 'right', label: 'Cloison droite' },
  ];
  const items = api.withTechnicalOptionsMarker([], { offer: 'Confort', source_payload: { options: { wallCovers: { reserve: { enabled: true, previewUrl: imageUrl, previewName: 'Logo.jpg', originalUrl: 'https://storage.example/original-hd.pdf', visualPending: true }, left: { enabled: true }, right: { enabled: false } } } } }, [{ type: 'counter', dimensions: { packPricing: { confort: { reference: 'SMCL-COMPT01' } } } }]);
  assert.equal(items[0].sourceVisualSurfaces.length, 4);
  assert.equal(items[0].sourceVisualSurfaces[1].width, 1.96, 'Render geometry stays intact');
  assert.equal(items[0].sourceProductReferences.counter, 'SMCL-COMPT01');
  const visuals = api.technicalPlanVisuals(items);
  assert.deepEqual(Array.from(visuals, (visual) => visual.format), ['1000 × 2500 mm', '2000 × 2500 mm', '3000 × 2500 mm', '1940 × 2500 mm']);
  assert.equal(visuals[0].imageUrl, imageUrl);
  assert.match(visuals[0].status, /Visuel manquant/);
  assert.match(visuals[0].placement, /Cloison réserve/);
});

test('image loading includes surface and head previews and only fetches each URL once', async () => {
  const { api } = runtime();
  const loaded = [];
  api.loadCanvasImage = async (url) => { loaded.push(url); return { width: 10, height: 10 }; };
  const headUrl = 'https://storage.example/head-preview.jpg';
  const images = await api.loadTechnicalPictoImages([counter('base'), counter('extra'), { sourceOptions: { partitionHeadVisuals: { right: { headMainImageUrl: headUrl } } }, sourceVisualSurfaces: [{ previewUrl: imageUrl }] }]);
  assert.equal(images.size, 2);
  assert.deepEqual(loaded, [imageUrl, headUrl]);
});

test('side wall visual markers use wall coordinates rather than the floor coordinates', () => {
  const { api } = runtime();
  const visuals = api.technicalPlanVisuals([{ ...counter('poster'), type: 'poster', wall: 'right', x: 0.7, z: 99, options: { posterImageUrl: imageUrl } }], [], 6, 4);
  assert.equal(visuals[0].position[0], 3);
  assert.equal(visuals[0].position[2], 0.7);
});

test('a head on the stand without artwork is pending, while a stand without heads has no artwork slot', () => {
  const { api } = runtime();
  const head = { id: 'head', label: 'Tête de cloison Signature gauche' };
  const hidden = { ...head, options: { partitionHeadHidden: true } };
  const slot = (items) => layoutTechnicalVisuals(api.technicalPlanVisuals(items)).slots[0];
  assert.equal(slot([head]).primary.status, 'Visuel en attente');
  assert.equal(slot([head]).primary.imageUrl, '');
  assert.equal(slot([hidden]).primary, null);
  assert.equal(slot([]).primary, null);
  const items = api.flattenTechnicalItems([{ ...head, isGroup: true, children: [{ id: 'a', label: 'Panneau' }, { id: 'b', label: 'Cadre' }] }], []);
  assert.equal(slot(items).visuals.length, 1, 'A head assembled from several objects only gets one pending card');
});

test('saved head visuals are exported without duplication, and removed heads are ignored', () => {
  const { api } = runtime();
  const options = { partitionHeadVisuals: { right: { headMainImageUrl: imageUrl }, left: { visualPending: true } }, partitionHeadLeftEnabled: false };
  const marker = { sourceOptions: options };
  assert.equal(api.technicalPlanVisuals([marker]).length, 1);
  const head = { id: 'head', type: 'head', label: 'Tête de cloison droite', options: options.partitionHeadVisuals.right };
  assert.equal(api.technicalPlanVisuals([head, marker]).length, 1);
});

test('both head artworks are exported separately and saved uploads replace stale pending artwork', () => {
  const { api } = runtime();
  const heads = ['left', 'right'].map((side) => ({ id: side, type: 'head', label: 'Support', options: { partitionHeadSide: side, visualPending: true }, x: side === 'left' ? -2 : 2, z: 1.5 }));
  const marker = { sourceOptions: { partitionHeadVisuals: { left: { headMainImageUrl: imageUrl, visualPending: false }, right: { headMainImageUrl: imageUrl, visualPending: false } } } };
  const visuals = api.technicalPlanVisuals([...heads, marker]);
  assert.equal(visuals.length, 2);
  assert.match(visuals[0].label, /gauche/);
  assert.match(visuals[1].label, /droite/);
  assert.equal(visuals[0].position[0], -2);
  assert.equal(visuals[1].position[0], 2);
  assert.ok(visuals.every((visual) => visual.imageUrl === imageUrl && visual.status.startsWith('Visuel fourni')));
});

test('the product recap shows the selected product reference or its salon/catalog reference', () => {
  const { api } = runtime();
  const entry = { type: 'counter', dimensions: { reference: 'GENERIC' } };
  assert.equal(api.technicalObjectRow(counter('a', { baseObjectReference: 'VARIANT-1M' }), entry, [], 0, { counter: 'SMCL-1M' }).lines[0], 'Référence : VARIANT-1M');
  assert.equal(api.technicalObjectRow(counter('b'), entry, [], 0, { counter: 'SMCL-1M' }).lines[0], 'Référence : SMCL-1M');
  assert.equal(api.technicalObjectRow(counter('c'), entry).lines[0], 'Référence : GENERIC');
});

test('group artwork survives flattening and is associated with one child only', () => {
  const { api } = runtime();
  const items = api.technicalItemsForPlan([null, { id: 'group', type: 'group', label: 'Enseigne haute', isGroup: true, options: { headMainImageUrl: imageUrl }, children: [{ id: 'a', type: 'part' }, { id: 'b', type: 'part' }] }], 4, 3, []);
  const visuals = api.technicalPlanVisuals(items);
  assert.equal(visuals.length, 1);
  assert.equal(visuals[0].imageUrl, imageUrl);
  assert.match(visuals[0].placement, /Enseigne haute/);
});

test('a long BAT includes all gallery images below the details without clipping', () => {
  const { api, canvas, text, images } = runtime();
  const items = Array.from({ length: 24 }, (_, index) => counter(String(index), { variantLabel: '1,5 m', technician: true, fileCheck: true, binary2ColorName: 'Rouge', variantBatDescription: 'Description\nAvec plusieurs\nLignes' }));
  api.renderTechnicalPlanCanvas({ width: 4, depth: 3, layout: 'u', items, catalog: [], pictoImages: new Map([[imageUrl, { width: 100, height: 80 }]]) });
  assert.ok(text.some(({ value }) => value === 'SIGNALETIQUE / VISUELS'));
  assert.ok(text.some(({ value, y }) => value.startsWith('S24 -') && y > 1040));
  assert.equal(images.length, 24);
  assert.ok(text.every(({ y }) => y < canvas.height - 34));
  assert.ok(images.every(([, , y, , height]) => y + height < canvas.height - 34));
});

test('stand reinforcement is centered on the TV and replaces, rather than extends, the wall', () => {
  const { api } = runtime();
  const panels = api.wallPanelSegments(api.wallDescriptor('back', 4, 3, [{ type: 'screen', wall: 'back', x: 0 }]));
  assert.equal(panels.length, 5);
  assert.equal(panels[2].kind, 'reinforcement');
  assert.equal(panels.reduce((sum, panel) => sum + panel.mm, 0), 4000);
  const last = api.reinforcementPanelForAxis(2.3, 0, 2.4);
  assert.equal(last.start, 1.4);
  assert.equal(last.end, 2.4);
  assert.equal(api.screenReinforcements('back', 4, 3, [{ type: 'tv-on-stand', label: 'TV sur pied', x: 0 }], 4).length, 0);
});

test('the 3m wall and TV at 1.25m produce the requested quarter-meter panel sequence', () => {
  const { api } = runtime();
  const panels = api.wallPanelSegments(api.wallDescriptor('back', 3, 3, [{ type: 'screen', wall: 'back', x: -.25 }]));
  assert.deepEqual(Array.from(panels, panel => [panel.mm, panel.kind]), [[250, 'standard'], [500, 'standard'], [1000, 'reinforcement'], [1000, 'standard'], [250, 'standard']]);
  assert.equal(api.reinforcementPanelForAxis(1.25, 0, 3).start, .75);
});

test('side-wall TV reinforcements do not create 60mm and 190mm cuts on a 3m wall', () => {
  const { api } = runtime();
  for (const side of ['left', 'right']) for (const x of [0, .25, -.75]) {
    const tv = { id: 'tv', type: 'screen', isWallItem: true, wall: side, x };
    const before = JSON.stringify(tv);
    const descriptor = api.wallDescriptor(side, 4, 3, [tv]);
    const panels = api.wallPanelSegments(descriptor);
    assert.ok(panels.every(panel => [250, 500, 750, 1000].includes(panel.mm)));
    assert.equal(panels.reduce((sum, panel) => sum + panel.mm, 0), 3000);
    const center = api.screenAxisOffset(tv, side, 4, 3);
    assert.ok(descriptor.reinforcements.some(panel => panel.start <= center && panel.end >= center));
    assert.equal(JSON.stringify(tv), before);
  }
});

test('quarter-meter walls use only stock panels for arbitrary TV positions, including overlapping reinforcements', () => {
  const { api } = runtime();
  for (const length of [1, 1.25, 2, 3, 4.75, 5.25]) for (const x of [-length / 2, -.37, 0, .13, .75, length / 2]) {
    const items = [{ type: 'screen', wall: 'back', x }, { type: 'screen', wall: 'back', x: x + .3 }];
    const panels = api.wallPanelSegments(api.wallDescriptor('back', length, 3, items));
    assert.ok(panels.every(panel => [250, 500, 750, 1000].includes(panel.mm)), JSON.stringify({ length, x, panels }));
    assert.equal(panels.reduce((sum, panel) => sum + panel.mm, 0), length * 1000);
  }
});

test('only non-modular wall dimensions retain a single necessary custom cut', () => {
  const { api } = runtime();
  for (const length of [2.19, 3.06, 3.19, 4.13]) for (const axis of [0, .2, 1.1, length - .05]) {
    const items = [{ type: 'screen', wall: 'back', x: axis - length / 2 }, { type: 'screen', wall: 'back', x: length / 2 - .1 }];
    const panels = api.wallPanelSegments(api.wallDescriptor('back', length, 3, items));
    assert.equal(panels.reduce((sum, panel) => sum + panel.mm, 0), Math.round(length * 1000));
    const custom = panels.filter(panel => ![250, 500, 750, 1000].includes(panel.mm));
    assert.equal(custom.length, 1, JSON.stringify({ length, axis, panels }));
    assert.equal(custom[0].mm, Math.round(length * 1000) % 250);
  }
});

test('BAT dimension labels round to 5cm without altering physical panel sizes', () => {
  const { api } = runtime();
  for (const [meters, label] of [[1.54, '1550'], [.481, '500'], [.06, '50'], [1.274, '1250']]) assert.equal(api.dimensionMm(meters), label);
  assert.equal(api.mm(.06), '60');
  assert.equal(api.splitWallPanels(1.54)[1].mm, 540);
});

test('electrical cotations reach the two closest orthogonal stand boundaries', () => {
  const { api } = runtime();
  const point = { x: 25, y: 175 };
  const [horizontal, vertical] = technicalEdgeDimensions({ x: point, y: point }, { minX: 0, maxX: 300, minY: 0, maxY: 200 }, 100,
    { format: api.dimensionMm, offset: 32 });
  assert.deepEqual(horizontal.a, { x: 0, y: 175 });
  assert.deepEqual(vertical.a, { x: 25, y: 200 });
  assert.equal(horizontal.label, '250');
  assert.equal(vertical.label, '250');
});

test('wall-mounted electrical symbols stay visible without cotations; floor cotations are plain and transparent', () => {
  const { api, ctx, text, rectangles } = runtime();
  for (const wall of ['back', 'left', 'right', 'object-wall:reserve']) {
    for (const item of [{ label:'Spot LED', isWallItem:true,wall },{type:'screen',wall},{label:'Tête de cloison Signature',wall}]) assert.equal(api.electricalDimensionAllowed(item),false);
  }
  assert.equal(api.electricalDimensionAllowed({label:'Alimentation électrique',x:0,z:0}),true);
  const render = (point) => {
    const bounds = { minX: 0, maxX: 300, minY: 0, maxY: 200 };
    const dimensions = technicalEdgeDimensions({ x: point, y: point }, bounds, 100,
      { format: api.dimensionMm, offset: 32, role: 'electrical-dimension', color: 'red' });
    layoutTechnicalDimensions(dimensions, bounds, { minX: -80, maxX: 380, minY: -80, maxY: 280 })
      .forEach(dimension => api.drawPositionedTechnicalDimension(ctx, dimension));
  };
  render({ x: 25, y: 175 });
  assert.deepEqual(text.map(row=>row.value),['250','250']);
  assert.equal(rectangles.length,0,'Dimension text has no white backdrop');
  text.length=0;
  render({ x: 0, y: 70 });
  assert.equal(text.length,1,'A zero-length dimension is not printed');
});

test('wide spot pictograms anchor to every wall face instead of floating within their physical bounding box', () => {
  const { api, ctx } = runtime();
  const images = [];
  api.drawRotatedContainedImage = (_ctx, _image, x, y, width, height, angle) => images.push({ x, y, width, height, angle });
  const image = { width: 100, height: 20 };
  for (const orientation of ['x', 'z']) for (const side of [-1, 1]) {
    const width = orientation === 'x' ? 80 : 24, height = orientation === 'x' ? 24 : 80;
    api.drawWallAttachedPicto(ctx, image, 10, 20, width, height, orientation === 'x' ? (side > 0 ? 0 : Math.PI) : (side > 0 ? -Math.PI/2 : Math.PI/2), orientation, side);
    const drawn = images.at(-1);
    const edge = orientation === 'x' ? drawn.y + (side < 0 ? drawn.height : 0) : drawn.x + (side < 0 ? drawn.width : 0);
    const expected = orientation === 'x' ? 20 + (side < 0 ? height : 0) : 10 + (side < 0 ? width : 0);
    assert.ok(Math.abs(edge - expected) < 1e-9);
  }
});

test('TV pictograms touch the selected wall, independently of electric overlays', () => {
  const { api, ctx } = runtime();
  const images = [];
  api.drawRotatedContainedImage = (_ctx, _image, x, y, w, h, angle) => images.push({ x, y, w, h, angle });
  const faces = (image, normal) => {
    // The wide screen is along the bottom of the SVG, away from the bracket.
    const front = [-Math.sin(image.angle), Math.cos(image.angle)];
    assert.ok(front[0] * normal[0] + front[1] * normal[1] > .999);
  };
  const draw = (item, picto) => api.drawWallItemTop(ctx, item, 6, 4, 100, 8, (x) => x * 100, (z) => z * 100, '1', { width: .97, depth: .08 }, 'TV', picto);
  const svg = { width: 262, height: 26 };
  const electricity = { batElectricalPictos: [{ url: '/electric.svg', x: .5, y: -2, size: .2 }] };
  for (const wall of ['back', 'left', 'right']) {
    const tv = { type: 'asset-tv-43', label: 'TV 43"', wall, x: 1.25, modelUrl: '/tv.glb', isWallItem: true };
    const frame = draw(tv, null);
    assert.deepEqual(draw({ ...tv, dimensions: electricity }, svg), frame);
    const image = images.at(-1);
    assert.equal(frame.width, 97);
    assert.equal(frame.height, 8);
    const connector = electricalPictoPoint(frame, electricity.batElectricalPictos[0]);
    if (wall === 'back') assert.equal(image.y, -192);
    if (wall === 'left') assert.equal(image.x, -292);
    if (wall === 'right') assert.equal(image.x + image.w, 292);
    assert.equal(frame.angle, image.angle);
    faces(image, wall === 'back' ? [0, 1] : wall === 'left' ? [1, 0] : [-1, 0]);
    assert.ok(Math.hypot(connector.x - frame.x, connector.y - frame.y) > frame.height / 2);
  }
  for (const orientation of ['x', 'z']) for (const wallSide of [-1, 1]) {
    draw({ type: 'screen', wall: 'object-wall:reserve', x: 0, wallSide, wallSurface: { orientation, normalAxis: 0, centerAxis: 0, length: 2 } }, svg);
    const image = images.at(-1);
    const [start, length] = orientation === 'x' ? [image.y, image.h] : [image.x, image.w];
    assert.ok(Math.abs(start + (wallSide < 0 ? length : 0) - wallSide * 3) < 1e-9);
    faces(image, orientation === 'x' ? [0, wallSide] : [wallSide, 0]);
  }
});

test('the plan omits furniture size callouts while retaining electrical and stand dimensions', () => {
  const { api, ctx, text } = runtime();
  api.drawPlan(ctx, 6, 4, 'back', [
    { ...counter('counter'), x: 0, z: 0, modelSize: [1.35, 1, .65] },
    { id: 'power', type: 'electric', x: 2, z: 1, dimensions: { category: 'Électricité' } },
  ], []);
  const labels = text.map(({ value }) => value);
  assert.ok(labels.includes('6000') && labels.includes('4000'));
  assert.ok(labels.includes('1000'));
  assert.ok(!labels.includes('1350') && !labels.includes('650'));
});

test('reserve TV reinforcement stays on the selected lateral face and does not affect stand walls', () => {
  const { api, ctx, rectangles } = runtime();
  const tv = { type: 'screen', x: -1.455, wall: 'object-wall:auto-reserve-medium:merged-1-0', wallSurface: { orientation: 'z', centerAxis: -0.99, normalAxis: -0.02, length: 1.9 } };
  api.drawObjectWallReinforcements(ctx, [tv], 100, 6, (x) => x * 100, (z) => z * 100);
  assert.equal(rectangles.length, 1);
  assert.equal(rectangles[0].x, -5);
  assert.ok(Math.abs(rectangles[0].y + 194) < 0.000001);
  assert.equal(rectangles[0].width, 6);
  assert.equal(rectangles[0].height, 100);
  assert.equal(api.screenReinforcements('back', 6, 4, [tv], 6).length, 0);
  assert.equal(api.screenReinforcements('right', 6, 4, [tv], 4).length, 0);
});

test('a missing reserve surface cannot create reinforcement at the scene origin', () => {
  const { api, ctx, rectangles } = runtime();
  api.drawObjectWallReinforcements(ctx, [{ type: 'screen', wall: 'object-wall:reserve', wallSurface: { orientation: 'x', length: 2 } }], 100, 6, (x) => x, (z) => z);
  assert.equal(rectangles.length, 0);
});

test('the BAT uses the moved reserve and refreshes the TV surface from its current walls', () => {
  const { api } = runtime();
  api.resolveSurfaceAttachments = (items) => items;
  api.sceneLightingOptions = sceneLightingOptions;
  api.resolveSpotWallAttachments = (items) => items;
  api.resolveHorizontalLedWallPlacements = (items) => items;
  api.resolveSignatureLedArchPlacements = (items) => items;
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  for (const name of ['sceneAllAdminItems', 'resolveTechnicalWallSurfaces', 'isObjectWallId', 'serializeObjectWallSurface', 'safeObjectWallSide', 'protectedObjectOutsideSide']) {
    const start = appSource.indexOf(`function ${name}(`);
    const end = appSource.indexOf('\n}\n', start) + 2;
    vm.runInContext(appSource.slice(start, end), api);
  }
  Object.assign(api, {
    sceneAdminItems: (scene) => scene.items,
    sceneOfferLabel: (scene) => scene.offer || '',
    isPrestigeScene: () => false,
    isSpotWallItem: () => false,
    isCeilingMountedItem: () => false,
    isLockedPlacementRule: () => false,
    isSignatureScene: () => false, reserveRuleBands: [], signatureReserveRuleBands: [],
    sceneReserveRules: () => [], activeReserveRule: () => ({}), reserveRuleBandsForPack: () => [], makeSiaeViscomItem: () => null,
    reserveRuleWithPackChoices: (rule) => rule,
    configuredReserveOptionType: (_rule, type) => type || '',
    scenePartitionHeadRules: () => [], activePartitionHeadRule: () => null,
    partitionHeadEnabledSides: () => ({}), hasOwn: (value, key) => Object.hasOwn(value, key),
    ledRailCatalogEntries: () => [], makeAutomaticPartitionHeadItems: () => [],
    makeAutomaticReserveItems: () => [{ id: 'auto-reserve-medium', x: 0 }],
    makeAutomaticMeterCoverItems: () => [], withoutRedundantMeterCovers: (items) => items,
    fitGeneratedPresetFurniture: (items) => items, placeIncludedBinInReserve: (items) => items,
    applyReserveItemOverride: (item, overrides) => ({ ...item, x: overrides[item.id]?.x ?? item.x }),
    objectWallSurfaces: (items) => [{ id: 'object-wall:auto-reserve-medium:merged-1-0', orientation: 'z', centerAxis: -0.99, normalAxis: items.find((item) => item.id === 'auto-reserve-medium').x - 0.5, length: 1.9, protectedBounds: { minX: -0.05, maxX: 1.01 } }],
  });
  const tv = { id: 'tv', type: 'screen', x: -1.455, wall: 'object-wall:auto-reserve-medium:merged-1-0', wallSurface: { orientation: 'z', centerAxis: -0.99, normalAxis: -0.5, length: 1.9 }, wallSide: -1 };
  const items = api.sceneAllAdminItems({ dimensions: { width: 6, depth: 4 }, layout: 'u', items: [tv], options: { ledRailsEnabled: false, reserveItemOverrides: { 'auto-reserve-medium': { x: 0.48 } } } });
  assert.equal(items.find((item) => item.id === 'auto-reserve-medium').x, 0.48);
  assert.ok(Math.abs(items[0].wallSurface.normalAxis + 0.02) < 0.000001);
  assert.equal(items[0].wall, tv.wall);
  assert.equal(items[0].wallSide, -1);
  assert.equal(items[0].x, tv.x);
  assert.equal(tv.wallSurface.normalAxis, -0.5);
});

test('wall breakdown labels and long summaries have separate rows, within the sidebar width', () => {
  const { api, ctx, text } = runtime();
  const tvs = [-2.4, -0.4, 1.6].map((x) => ({ type: 'screen', wall: 'back', x }));
  const rows = api.technicalWallBreakdownRows(ctx, 348, 6, 4, 'u', tvs);
  assert.ok(rows[0].lines.length > 1);
  api.drawWallBreakdown(ctx, 48, 522, 348, 6, 4, 'u', tvs);
  const label = text.find(({ value }) => value.startsWith('Fond '));
  const summary = text.find(({ value }) => value.includes('renfort TV'));
  assert.ok(summary.y > label.y);
  assert.equal(summary.x, label.x);
  assert.ok(rows.every((row) => row.lines.every((line) => ctx.measureText(line).width <= 320)));
  const nextWall = text.find(({ value }) => value.startsWith('Gauche '));
  assert.ok(nextWall.y > label.y + 20 + (rows[0].lines.length - 1) * 18);
});

test('head information uses the scene renderer even with no uploaded image, including sector colour and stand/hall', () => {
  const { api, text, rectangles } = runtime();
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const names = ['technicalPartitionHeadInformation', 'isPartitionHeadItem', 'isSmclPartitionHeadItem', 'normalizedItemText', 'smclPartitionHeadSide', 'createPartitionHeadInfoTexture', 'createSmclPartitionHeadInfoTexture', 'smclCanvasFont', 'drawSmclLeftHeadInfo', 'drawSmclRightHeadInfo', 'normalizeSmclAisleCode', 'normalizeSmclStandNumber', 'normalizeSmclHallNumber', 'smclStandCode', 'drawSmclSalonMark', 'drawSmclPartnerMarks', 'smclSectorColor', 'fitCanvasText'];
  for (const name of names) {
    const start = appSource.indexOf(`function ${name}(`);
    const end = appSource.indexOf('\n}\n', start) + 2;
    vm.runInContext(appSource.slice(start, end), api);
  }
  let disposed = 0;
  Object.assign(api, {
    sceneHeadCountry,
    CanvasTexture: class { constructor(image) { this.image = image; } dispose() { disposed += 1; } },
    prepareDynamicTexture: (texture) => texture,
    normalizeLookupText: (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
    mondayColumnTextByTitle: () => '', savedContactDetail: () => '',
    sceneExhibitorCompanyName: (scene) => scene.project_name,
    sceneStandNumber: (scene) => scene.source_payload.stand_number,
    sceneAisleNumber: (scene) => scene.source_payload.aisle_number,
    sceneHallLabel: (scene) => scene.source_payload.hall,
    sceneSectorLabel: (scene) => scene.source_payload.sector,
  });
  const heads = ['left', 'right'].map((side) => ({ id: side, type: 'head-smcl', label: `Tête de cloison SMCL ${side === 'left' ? 'gauche' : 'droite'}`, x: side === 'left' ? -2 : 2, z: 1.5, options: { partitionHeadSide: side } }));
  heads[0] = { ...heads[0], type: 'group', label: 'Support gauche', isGroup: true, children: [{ type: 'head-smcl', label: 'Tête de cloison SMCL gauche' }] };
  const scene = { project_name: 'Société test', source_payload: { options: { partitionHeadCompany: 'Nom personnalisé' }, stand_number: '25', aisle_number: 'A', hall: '6', sector: 'Sécurité prévention protection' } };
  const information = api.technicalPartitionHeadInformation(heads, scene);
  assert.equal(information.length, 2);
  assert.equal(disposed, 4);
  assert.ok(text.some(({ value }) => value === 'NOM PERSONNALISÉ'));
  assert.ok(text.some(({ value }) => value === 'A25'));
  assert.ok(text.some(({ value }) => value === 'PAVILLON 6'));
  assert.ok(rectangles.some(({ color }) => color === '#E20519'));
  const visuals = api.technicalPlanVisuals([...heads, { sourceOptions: {}, sourceHeadInformation: information }]);
  assert.equal(visuals.filter(visual => visual.role === 'head-visual' && visual.status === 'Visuel en attente').length, 2);
  const textVisuals = visuals.filter(visual => visual.role === 'head-text');
  assert.equal(textVisuals.length, 2);
  assert.match(textVisuals[0].label, /Habillage.*gauche/);
  assert.match(textVisuals[1].label, /Habillage.*droite/);
  assert.ok(textVisuals.every((visual) => visual.imageUrl.startsWith('data:image/png;')));
});

test('a pole is drawn at its back-left corner offset with its actual dimensions and both diagonals', () => {
  const { api, ctx, outlines, points } = runtime();
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  for (const name of ['parseSceneConstraintValues', 'parseCombinedConstraintValue', 'parseNumberParts', 'clamp', 'sceneConstraintsFromPayload', 'normalizeSceneConstraint', 'dedupeSceneConstraints']) {
    const start = appSource.indexOf(`function ${name}(`);
    const end = appSource.indexOf('\n}\n', start) + 2;
    vm.runInContext(appSource.slice(start, end), api);
  }
  const pole = api.parseSceneConstraintValues('700 X 500 (900 - 400)', '', 4, 3, 'Poteau 1', { forceMillimeters: true });
  const savedPole = { width: 0.7, depth: 0.5, fromLeft: 0.9, fromBack: 0.4 };
  const saved = api.sceneConstraintsFromPayload({ constraints: [savedPole, savedPole] }, 4, 3);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].x, pole.x);
  assert.equal(saved[0].z, pole.z);
  api.drawTechnicalConstraints(ctx, [pole], 100, (x) => x * 100, (z) => z * 100);
  assert.equal(outlines.length, 1);
  assert.ok(Math.abs(outlines[0].x + 110) < 0.000001);
  assert.ok(Math.abs(outlines[0].y + 110) < 0.000001);
  assert.equal(outlines[0].width, 70);
  assert.equal(outlines[0].height, 50);
  assert.equal(points.length, 4);
  assert.ok(Math.abs(points[1][0] + 40) < 0.000001);
  assert.ok(Math.abs(points[1][1] + 60) < 0.000001);
  assert.deepEqual(points[2], [points[1][0], points[0][1]]);
  assert.deepEqual(points[3], [points[0][0], points[1][1]]);
});

test('the BAT renders all saved poles from its marker without counting them as furniture', () => {
  const { api, outlines, text } = runtime();
  const poles = [{ label: 'Poteau 1', width: 0.8, depth: 0.3, x: -0.6, z: -0.85 }, { label: 'Poteau 2', width: 0.5, depth: 0.5, x: 1, z: 0.3 }];
  api.renderTechnicalPlanCanvas({ width: 4, depth: 3, layout: 'back', items: [{ sourceOptions: {}, sourceConstraints: poles }], catalog: [] });
  assert.ok(text.some(({ value }) => value === 'Poteau 1'));
  assert.ok(text.some(({ value }) => value === 'Poteau 2'));
  const scale = Math.min(1260 / 5.1, 760 / 4.1);
  assert.equal(outlines.filter((rect) => Math.abs(rect.width - 0.8 * scale) < 0.000001 && Math.abs(rect.height - 0.3 * scale) < 0.000001).length, 1);
  assert.equal(api.technicalTableSections([{ sourceOptions: {}, sourceConstraints: poles }], []).some((section) => section.id === 'amco'), false);
  const { api: emptyApi, ctx, outlines: emptyOutlines } = runtime();
  emptyApi.drawTechnicalConstraints(ctx, [], 100, (x) => x, (z) => z);
  emptyApi.drawTechnicalConstraints(ctx, [{ width: 0, depth: 1, x: 0, z: 0 }], 100, (x) => x, (z) => z);
  assert.equal(emptyOutlines.length, 0);
});

test('BAT keeps a reserve-mounted LED assembly on its object wall, without flattening it onto native scene walls', () => {
  const { api, ctx, rectangles } = runtime();
  for (const orientation of ['x', 'z']) {
    const surface = { orientation, centerAxis: 0.8, normalAxis: -0.6, length: 2 };
    const rail = { id: 'rail', type: 'rail-led', label: 'Rail LED 3 spots', isGroup: true, autoLedRail: true,
      wall: 'object-wall:reserve:front', wallSide: 1, wallSurface: surface, x: 0.8,
      groupSize: [0.9, 0.15, 0.3], children: [{ id: 'child', type: 'spot', wall: 'back', isWallItem: true, x: 0.2 }] };
    const items = api.technicalItemsForPlan([rail], 5, 4, []);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'rail');
    assert.equal(items[0].wall, rail.wall);
    assert.equal(items[0].wallSurface.normalAxis, -0.6);
    const dims = api.itemDimensions(items[0], {});
    assert.equal(dims.width, 0.9);
    assert.equal(dims.depth, 0.3);
    rectangles.length = 0;
    api.drawWallItemTop(ctx, items[0], 5, 4, 100, 8, (x) => x * 100, (z) => z * 100, '1', dims, 'RAIL');
    assert.equal(rectangles.length, 1);
    if (orientation === 'x') assert.equal(rectangles[0].y, -57);
    else assert.equal(rectangles[0].x, -57);
  }
});

test('reserve shelf BAT pictos keep their left-hand correction but not on right-hand reserves', () => {
  const { api } = runtime();
  const entry = { type: 'shelf', label: 'Bloc 3 Étagères + Multiprise', dimensions: { batPictoUrl: '/shelf.svg' } };
  const shelf = { type: 'shelf', groupId: 'reserve-1', groupLabel: 'Réserve 2 m² arrière gauche', rotation: 90 };
  assert.equal(api.technicalSvgPictoDescriptor(shelf, entry).rotationOffset, 180);
  assert.equal(api.technicalSvgPictoDescriptor({ ...shelf, groupLabel: 'Réserve arrière droite' }, entry).rotationOffset, 0);
  assert.equal(api.technicalSvgPictoDescriptor({ ...shelf, groupLabel: 'Réserve', groupPlacement: 'back-right' }, entry).rotationOffset, 0);
});

test('SIAE reserve artwork goes in slot 4, not the extra artwork gallery', () => {
  const { api } = runtime();
  const item = { type: 'viscom', id: 'viscom', autoSiaeViscom: true, options: { posterImageUrl: imageUrl } };
  const layout = layoutTechnicalVisuals(api.technicalPlanVisuals([item]));
  assert.equal(layout.slots[3].title, 'VISCOM réserve');
  assert.equal(layout.slots[3].primary.imageUrl, imageUrl);
  assert.equal(layout.extra.length, 0);
  assert.equal(layoutTechnicalVisuals([], { salon: 'SIAE 2027' }).slots[3].title, 'VISCOM réserve');
});
