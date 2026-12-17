import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { glb } from './helpers/glb-fixture.mjs';

const appId = resolve('src/__signature-lighting-app.jsx');
const pageId = resolve('src/__signature-lighting-page.jsx');
const storeId = resolve('src/data/sceneStore.js');
const mappingId = resolve('src/data/__signature-lighting-mapping.js');
const source = await readFile('src/App.jsx', 'utf8');
const storeSource = await readFile('src/data/sceneStore.js', 'utf8');
const assets = [2, 3].map((count) => ({
  type: `rail-${count}`, label: `Rail LED ${count} Spots`, is_active: true, model_url: '/__lighting-rail.glb',
  dimensions: { size: [.9, .15, .3], packs: ['Signature', 'Confort', 'Prestige', 'Équipé'], mountType: 'wall', unitPrice: 99 },
}));
const archType = 'asset-arche-signature-2m-spot-test';
assets.push({
  type: archType, label: 'Arche Signature 2m + Spot 210', is_active: true,
  model_url: '/__lighting-rail.glb', dimensions: { size: [1.1, 3.64, 2.52], packs: ['Signature'] },
});
const furniture = [
  { type: 'placement-counter', label: "Comptoir d'accueil", size: [1.1, 1, .6] },
  { type: 'placement-chair', label: 'Chaise', size: [.45, .8, .45] },
];
assets.push(...furniture.map(({ type, label, size }) => ({ type, label, is_active: true,
  model_url: '/__lighting-rail.glb', dimensions: { size, sizeSource: 'manual', packs: ['Équipé'] } })));
const compressedScene = { id: 'compressed-placement', offer: 'Équipé', client_status: 'draft', dimensions: { width: 3, depth: 2 },
  layout: 'back', source_payload: {}, options: { ledRailsEnabled: false },
  items: furniture.map(({ type, label }, index) => ({ id: type, type, label, included: true, basePresetId: 'wider-preset',
    presetReferenceSize: { width: 6, depth: 3 }, x: 0, z: 0, y: 0, rotation: index * 90 })) };
const rule = { twoSpotType: 'rail-2', threeSpotType: 'rail-3' };
const row = { id: 'signature-lighting-test', offer: 'Signature', project_name: 'Test éclairage Signature',
  client_status: 'draft', dimensions: { width: 6, depth: 3 }, layout: 'back', scene_items: [],
  stand_presets: { base_config: { autoSpotsRule: rule } },
  source_payload: { baseItems: [], options: { ledRailsEnabled: false, autoSpotsRule: null } },
};
const presetArch = { item_uid: 'preset-included-arch', type: archType, x: 1, y: 0, z: 0, rotation: 0 };
const legacyEquipe = { ...row, offer: 'Équipé', project_name: 'Test éclairage Équipé',
  source_payload: { ...row.source_payload, options: { ledRailsEnabled: true, autoSpotsRule: { twoSpotType: 'rail-2', threeSpotType: '' } } },
};
const harness = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfiguratorApp, sceneAllAdminItems, assetToCatalogEntry } from '/src/__signature-lighting-app.jsx';
import { dbSceneToScene } from '/src/data/__signature-lighting-mapping.js';
const assets = ${JSON.stringify(assets)}, row = ${JSON.stringify(row)}, legacyEquipe = ${JSON.stringify(legacyEquipe)}, presetArch = ${JSON.stringify(presetArch)}, compressedScene = ${JSON.stringify(compressedScene)};
const catalog = assets.map(asset => assetToCatalogEntry(asset, assets));
window.lightingAdminItems = scene => sceneAllAdminItems(scene, catalog);
window.lightingLoaded = dbSceneToScene(row);
window.signatureWithoutArch = dbSceneToScene({ ...row, base_preset_id: 'back', layout: 'u' });
window.signatureFromPreset = dbSceneToScene({
  ...row, base_preset_id: 'back', layout: 'u', stand_presets: { ...row.stand_presets, stand_preset_items: [presetArch] },
});
localStorage.setItem('standing-config-intro:' + row.id, 'started');
localStorage.setItem('standing-config-tutorial:' + row.id, 'done');
localStorage.setItem('standing-config-intro:' + compressedScene.id, 'started');
localStorage.setItem('standing-config-tutorial:' + compressedScene.id, 'done');
function Test() {
  const [scene, setScene] = useState(window.lightingLoaded);
  const [revision, setRevision] = useState(0);
  return <><div style={{ position:'fixed', bottom:0, left:0, zIndex:9999 }}>
    <button onClick={() => { setScene(JSON.parse(JSON.stringify(window.savedLightingScene))); setRevision(n => n + 1); }}>Recharger test</button>
    <button onClick={() => { setScene({ ...window.lightingLoaded, options:{ledRailsEnabled:false,autoSpotsRule:null}, source_payload:row.source_payload }); setRevision(n => n + 1); }}>Ancienne scène directe</button>
    <button onClick={() => { window.savedLightingScene = null; setScene(compressedScene); setRevision(n => n + 1); }}>Scène réduite</button>
    <button onClick={() => { setScene(window.signatureFromPreset); setRevision(n => n + 1); }}>Arche incluse du pack</button>
    <button onClick={() => { window.savedLightingScene = null; setScene({ ...window.signatureFromPreset, dimensions: { width: 6, depth: 2.2 } }); setRevision(n => n + 1); }}>U peu profond</button>
    <button onClick={() => { window.savedLightingScene = null; setScene({ ...window.signatureFromPreset, layout: 'left' }); setRevision(n => n + 1); }}>Mur gauche ouvert</button>
    <button onClick={() => { window.savedLightingScene = null; setScene(window.signatureWithoutArch); setRevision(n => n + 1); }}>Signature sans arche</button>
    <button onClick={() => { window.savedLightingScene = null; setScene(dbSceneToScene(legacyEquipe)); setRevision(n => n + 1); }}>Ancien Équipé</button>
  </div><ConfiguratorApp key={revision} initialScene={scene} isAdminViewer /></>;
}
createRoot(document.getElementById('root')).render(<Test />);
`;
const rail = glb([{ size: [.9, .15, .3] }]);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'signature-lighting-regression',
  resolveId(id) {
    if (id === '/src/__signature-lighting-app.jsx') return appId;
    if (id === '/src/__signature-lighting-page.jsx') return pageId;
    if (id === '/src/data/__signature-lighting-mapping.js') return mappingId;
  },
  load(id) {
    if (id === appId) return source
      .replace("createRoot(document.getElementById('root')).render(<App />);", 'export { ConfiguratorApp, sceneAllAdminItems, assetToCatalogEntry };')
      .replace('  const estimatedTotal = scenePricing.total;', '  window.lightingState = { items: visibleSceneItems, pricing: scenePricing, overlaps: (a, b) => boxesOverlap(itemHardCollisionBox(a, 0), itemHardCollisionBox(b, 0)) };\n  const estimatedTotal = scenePricing.total;')
      .replace('  const [hoveredId, setHoveredId] = useState(null);', `
        useFrame(({scene}) => {
          const result = [];
          scene.traverse(node => {
            if (node.userData.itemId === 'preset-included-arch') {
              window.renderedArchDirection = node.localToWorld(new Vector3(0, 0, 1))
                .sub(node.localToWorld(new Vector3())).x;
              const carpet = node.children.find(child => child.geometry?.type === 'PlaneGeometry');
              window.renderedArchCarpetDepth = carpet?.geometry.parameters.height;
              window.renderedArchCarpetHeight = carpet?.position.y;
            }
            if (!node.userData.itemId?.startsWith('auto-spot-')) return;
            let model = false;
            node.traverse(child => { if (/Real.*fixture.*model/i.test(child.name)) model = true; });
            result.push({ id:node.userData.itemId, model });
          });
          window.renderedLighting = result;
        });
        const [hoveredId, setHoveredId] = useState(null);`);
    if (id === pageId) return harness;
    if (id === mappingId) return storeSource + '\nexport { dbSceneToScene };';
    if (id === storeId) return `export * from '/src/data/sceneStore.js?signature-lighting-original';
      export async function listObjectBank(){ return ${JSON.stringify(assets)}; }
      export async function saveScene(scene){ window.savedLightingScene=JSON.parse(JSON.stringify(scene)); return scene; }`;
  },
  configureServer(vite) { vite.middlewares.use((req, res, next) => {
    if (req.url === '/__signature-lighting__') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/src/__signature-lighting-page.jsx"></script>');
    } else if (req.url === '/__lighting-rail.glb') {
      res.setHeader('Content-Type', 'model/gltf-binary'); res.end(rail);
    } else next();
  }); },
}] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__signature-lighting__`);
  await page.waitForFunction(() => window.renderedLighting?.length === 2 && window.renderedLighting.every(item => item.model));
  const restored = await page.evaluate(() => ({
    loaded: window.lightingLoaded.source_payload.options,
    count: window.lightingState.items.filter(item => item.autoLedRail).length,
    adminCount: window.lightingAdminItems(window.lightingLoaded).filter(item => item.autoLedRail).length,
    billed: window.lightingState.pricing.lines.filter(line => line.type.startsWith('rail-')),
    baseItems: window.lightingLoaded.source_payload.baseItems,
  }));
  assert.equal(restored.loaded.ledRailsEnabled, true);
  assert.deepEqual(restored.loaded.autoSpotsRule, rule);
  assert.equal(restored.count, 2, '18 m2 receives two 3-spot rails');
  assert.equal(restored.adminCount, restored.count, 'The admin/BAT path sees the same lighting');
  assert.deepEqual(restored.billed, [], 'Automatic lighting does not consume the accessories allowance');
  assert.deepEqual(restored.baseItems, [], 'Do not bring back the old included furniture');
  await page.getByRole('button', { name: /^Spots LED/ }).click();
  await page.screenshot({ path: '/tmp/standing-signature-lighting.png' });
  await page.locator('.led-rail-remove-all').click();
  await page.waitForFunction(() => window.renderedLighting?.length === 0 && window.savedLightingScene?.options.ledRailsEnabled === false);
  await page.getByRole('button', { name: 'Recharger test', exact: true }).click();
  await page.waitForFunction(() => window.lightingState?.items.filter(item => item.autoLedRail).length === 0);
  await page.getByRole('button', { name: /^Spots LED/ }).click();
  await page.locator('.led-rail-restore').click();
  await page.waitForFunction(() => window.renderedLighting?.length === 2 && window.savedLightingScene?.options.ledRailsEnabled === true);
  await page.getByRole('button', { name: 'Ancienne scène directe' }).click();
  await page.waitForFunction(() => window.renderedLighting?.length === 2 && window.renderedLighting.every(item => item.model));
  await page.getByRole('button', { name: 'Ancien Équipé' }).click();
  await page.waitForFunction(() => window.lightingState?.items.filter(item => item.autoLedRail).map(item => item.type).join(',') === 'rail-2,rail-2,rail-2');
  await page.getByRole('button', { name: /^Spots LED/ }).click();
  const firstRail = page.locator('.led-rail-row').first();
  await firstRail.getByRole('radio', { name: '3', exact: true }).click();
  await page.waitForFunction(() => window.savedLightingScene?.options.ledRailPlan?.join(',') === '3,2,2');
  assert.equal(await firstRail.getByRole('radio', { name: '3', exact: true }).getAttribute('aria-checked'), 'true');
  const edited = await page.evaluate(() => ({
    scene: window.lightingState.items.filter(item => item.autoLedRail).map(item => item.type),
    bat: window.lightingAdminItems(window.savedLightingScene).filter(item => item.autoLedRail).map(item => item.type),
  }));
  assert.deepEqual(edited, { scene: ['rail-3', 'rail-2', 'rail-2'], bat: ['rail-3', 'rail-2', 'rail-2'] });
  await page.getByRole('button', { name: 'Arche incluse du pack' }).click();
  await page.waitForFunction(() => window.lightingState?.items.some(item => item.id === 'preset-included-arch' && item.included));
  await page.getByRole('button', { name: 'Arche', exact: true }).click();
  const wallSelector = page.locator('.signature-arch-wall-choice');
  await wallSelector.getByRole('button', { name: 'Gauche', exact: true }).click();
  await page.waitForFunction(() => window.savedLightingScene?.items.some(item => item.options?.signatureArchWall === 'left' && item.rotation === 90));
  const lateral = await page.evaluate(() => ({
    scene: window.lightingState.items.find(item => item.id === 'preset-included-arch'),
    bat: window.lightingAdminItems(window.savedLightingScene).find(item => item.id === 'preset-included-arch'),
  }));
  assert.ok(Math.abs(lateral.scene.x - (-3 + .06 + 2.52 / 2)) < .001);
  assert.equal(lateral.bat.x, lateral.scene.x);
  assert.equal(lateral.bat.rotation, 90);
  await page.waitForFunction(() => window.renderedArchDirection > .99);
  await wallSelector.getByRole('button', { name: 'Droite', exact: true }).click();
  await page.waitForFunction(() => window.savedLightingScene.items.some(item => item.options?.signatureArchWall === 'right' && item.rotation === -90));
  await page.waitForFunction(() => window.renderedArchDirection < -.99);
  await page.evaluate(() => { window.savedLightingScene.items.find(item => item.options?.signatureArchWall === 'right').rotation = 90; });
  await page.getByRole('button', { name: 'Recharger test', exact: true }).click();
  await page.waitForFunction(() => window.lightingState.items.some(item => item.options?.signatureArchWall === 'right' && item.rotation === -90));
  assert.equal(await page.evaluate(() => window.lightingAdminItems(window.savedLightingScene).find(item => item.options?.signatureArchWall === 'right').rotation), -90);
  await page.getByRole('button', { name: 'U peu profond' }).click();
  await page.getByRole('button', { name: 'Arche', exact: true }).click();
  assert.equal(await wallSelector.getByRole('button', { name: 'Fond', exact: true }).isDisabled(), true);
  for (const [label, side] of [['Gauche', 'left'], ['Droite', 'right']]) {
    const button = wallSelector.getByRole('button', { name: label, exact: true });
    assert.equal(await button.isEnabled(), true);
    await button.click();
    await page.waitForFunction(side => window.lightingState.items.some(item => item.options?.signatureArchWall === side), side);
  }
  await page.getByRole('button', { name: 'Mur gauche ouvert' }).click();
  await page.getByRole('button', { name: 'Arche', exact: true }).click();
  await wallSelector.getByRole('button', { name: 'Gauche', exact: true }).click();
  await page.waitForFunction(() => window.lightingState.items.some(item => item.options?.signatureArchWall === 'left') && window.renderedArchCarpetDepth === 6.5);
  assert.equal(await page.evaluate(() => Math.abs(window.renderedArchCarpetHeight)), 0, "The arch carpet sits flush with furniture feet");
  await page.getByRole('button', { name: 'Signature sans arche' }).click();
  await page.waitForFunction(type => window.lightingState?.items.some(item => item.type === type)
    && window.savedLightingScene?.options.signaturePresetArchInitialized, archType);
  const automaticArch = await page.evaluate(type => ({
    scene: window.lightingState.items.filter(item => item.type === type).map(({ type, z, included }) => ({ type, z, included })),
    bat: window.lightingAdminItems(window.signatureWithoutArch).filter(item => item.type === type).map(({ type, z, included }) => ({ type, z, included })),
  }), archType);
  assert.equal(automaticArch.scene.length, 1, 'The included arch appears before using the step-2 controls');
  assert.equal(automaticArch.scene[0].included, true);
  assert.ok(Math.abs(automaticArch.scene[0].z - (-1.5 + .06 + 2.52 / 2)) < .001);
  assert.deepEqual(automaticArch.bat, automaticArch.scene);
  await page.getByRole('button', { name: 'Recharger test', exact: true }).click();
  await page.waitForFunction(type => window.lightingState?.items.filter(item => item.type === type
    && item.included && item.id === 'signature-initial-arch').length === 1, archType);
  await page.getByRole('button', { name: 'Scène réduite' }).click();
  await page.waitForFunction(() => window.savedLightingScene?.id === 'compressed-placement'
    && window.savedLightingScene.items.every(item => item.options?.presetPositionResolved));
  assert.equal(await page.evaluate(() => {
    const placed = window.lightingState.items.filter(item => item.type.startsWith('placement-'));
    return placed.length === 2 && !window.lightingState.overlaps(...placed);
  }), true, 'An included chair is relocated away from the included counter on a smaller stand');
  assert.deepEqual(errors, []);
  console.log('Signature and Équipé lighting: step 2, real 2/3-spot rails, legacy defaults, saving, automatic Signature arch and admin/BAT parity.');
} finally {
  await browser?.close();
  await server.close();
}
