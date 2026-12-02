import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// The reserve slides along the back wall: away from a stand wall (or in a corner the stand leaves open) its open
// side is closed by a partition; the position is saved, reloaded and rebuilt for the BAT.
const root = new URL('../', import.meta.url).pathname;
const source = await readFile(`${root}src/App.jsx`, 'utf8');
const packs = ['Signature'];
const wall = { type: 'wall-fixture', label: 'Cloison 1x2.5m', is_active: true, model_url: '/__wall.obj', dimensions: { size: [1, 2.5, 0.06], packs: [] } };
const doorLeft = { type: 'door-trad-gauche-poignee-gauche', label: 'Porte Trad Gauche 1000x2500mm Ht + Poignée Gauche', is_active: true, model_url: '/__door.obj', dimensions: { size: [1, 2.5, 0.25], packs: [] } };
const doorRight = { type: 'door-trad-droite-poignee-gauche', label: 'Porte Trad Droite 1000x2500mm Ht + Poignée Gauche', is_active: true, model_url: '/__door.obj', dimensions: { size: [1, 2.5, 0.25], packs: [] } };
const child = (id, asset, x, z, rotation) => ({ id, type: asset.type, label: asset.label, modelUrl: asset.model_url, modelSize: asset.dimensions.size, dimensions: asset.dimensions, x, z, rotation });
// Same layouts as the catalogue "Réserve 2m² arrière gauche / droite": two partitions on the aisle side, the door on the inner side.
const leftGroup = { type: 'reserve-2m2-left-fixture', label: 'Réserve 2m² arrière gauche', is_active: true, dimensions: { isGroup: true, isReserve: true, packs, placementRule: { id: 'back-left', locked: true },
  children: [child('wall1', wall, 0, 0, 0), child('wall2', wall, -1, 0, 0), child('door', doorLeft, 0.56, -0.528, -90)] } };
const rightGroup = { type: 'reserve-2m2-right-fixture', label: 'Réserve 2m² arrière droite', is_active: true, dimensions: { isGroup: true, isReserve: true, packs, placementRule: { id: 'back-right', locked: true },
  children: [child('wall1', wall, 1, 0, 0), child('wall2', wall, 0, 0, 0), child('door', doorRight, -0.56, -0.53, -90)] } };
const assets = [wall, doorLeft, doorRight, leftGroup, rightGroup];
// L stand closed on the left: before, the reserve could only stay in the left corner.
const scene = { id: 'reserve-position', client_name: 'Test réserve', offer: 'Signature', event_name: 'Test', dimensions: { width: 6, depth: 4 }, layout: 'left', items: [], options: {},
  source_payload: { reserveRules: { 'signature-2m2': { includedType: leftGroup.type, includedLabel: leftGroup.label, options: [] } } } };
const objBox = (width, height, depth) => {
  const x = width / 2, z = depth / 2;
  return `o Fixture\nv ${-x} 0 ${-z}\nv ${x} 0 ${-z}\nv ${x} ${height} ${-z}\nv ${-x} ${height} ${-z}\nv ${-x} 0 ${z}\nv ${x} 0 ${z}\nv ${x} ${height} ${z}\nv ${-x} ${height} ${z}\nf 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 4 3 7 8\nf 1 4 8 5\nf 2 6 7 3\n`;
};
const harness = `import React from 'react';import{createRoot}from'react-dom/client';import{ConfiguratorApp,sceneAllAdminItems}from'/src/__reserve-position-app.jsx';
window.positionBatItems=sceneAllAdminItems;
const params=new URLSearchParams(location.search);
const saved=params.get('reload')?JSON.parse(sessionStorage.getItem('position-scene')||'null'):null;const scene=saved||${JSON.stringify(scene)};
localStorage.setItem('standing-config-intro:'+scene.id,'started');localStorage.setItem('standing-config-tutorial:'+scene.id,'done');
createRoot(document.getElementById('root')).render(<ConfiguratorApp initialScene={scene} isAdminViewer={false} />);`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'reserve-position-test',
  resolveId(id) { if (id === '/src/__reserve-position-app.jsx') return `${root}src/__reserve-position-app.jsx`; if (id === '/src/__reserve-position-page.jsx') return `${root}src/__reserve-position-page.jsx`; },
  load(id) {
    if (id === `${root}src/__reserve-position-app.jsx`) return source.replace("createRoot(document.getElementById('root')).render(<App />);", 'export {ConfiguratorApp,sceneAllAdminItems};')
      .replace('  const estimatedTotal = scenePricing.total;', '  window.positionItems=visibleSceneItems;window.positionCatalog=availableCatalog;\n  const estimatedTotal = scenePricing.total;');
    if (id === `${root}src/__reserve-position-page.jsx`) return harness;
    if (id === `${root}src/data/sceneStore.js`) return `export * from '/src/data/sceneStore.js?original-reserve-position';export async function listObjectBank(){return ${JSON.stringify(assets)}};export async function saveScene(scene){window.savedScene=JSON.parse(JSON.stringify(scene));sessionStorage.setItem('position-scene',JSON.stringify(scene));return scene;}`;
  },
  configureServer(vite) { vite.middlewares.use((req, res, next) => {
    const objects = { '/__wall.obj': objBox(1, 2.5, 0.06), '/__door.obj': objBox(1, 2.5, 0.25) };
    if (objects[req.url]) { res.setHeader('Content-Type', 'text/plain'); return res.end(objects[req.url]); }
    if (!req.url.startsWith('/__reserve-position-test__')) return next();
    res.setHeader('Content-Type', 'text/html'); res.end('<div id="root"></div><script type="module" src="/src/__reserve-position-page.jsx"></script>');
  }); },
}] });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const base = `http://127.0.0.1:${server.httpServer.address().port}/__reserve-position-test__`;
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  const reserveState = () => page.evaluate(async () => {
    const geometry = await import('/src/reserveConfigurator.js');
    const reserve = window.positionItems.find((item) => item.autoReserve);
    const bounds = geometry.reserveStructureBounds(reserve.children);
    return {
      type: reserve.type, x: reserve.x, minX: reserve.x + bounds.minX, maxX: reserve.x + bounds.maxX,
      sides: geometry.reserveInterior(reserve.children).sides,
      added: reserve.children.filter((child) => child.generatedPartition).map((child) => child.generatedPartition),
    };
  });
  const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.02, `${message}: ${actual} ≠ ${expected}`);
  const openEditor = async () => {
    await page.getByRole('button', { name: /^Emplacement/ }).click();
    await page.locator('.rsv-position').waitFor();
  };

  await page.goto(base);
  await page.evaluate(() => sessionStorage.clear());
  await page.waitForFunction(() => window.positionItems?.some((item) => item.autoReserve));
  let state = await reserveState();
  assert.deepEqual(state.added, [], 'In its corner the reserve leans on the left wall');
  near(state.minX, -2.94, 'Against the left wall');

  await page.getByRole('button', { name: /^Réserve/ }).first().click();
  await openEditor();
  const position = page.locator('.rsv-position');
  assert.equal(await position.getByRole('button', { name: 'Coller à gauche' }).getAttribute('aria-pressed'), 'true');
  assert.match(await position.locator('.rsv-section-value').innerText(), /^Contre le mur gauche$/);
  assert.equal(await page.getByRole('button', { name: /^Coin arrière droit/ }).isDisabled(), false, 'The right corner is offered although the stand has no right wall');
  await position.getByRole('button', { name: 'Centrer' }).click();
  await position.getByText('Cloison de 1,00 m ajoutée côté gauche pour fermer la réserve.').waitFor();
  assert.match(await position.locator('.rsv-section-value').innerText(), /^Centrée$/);
  assert.equal(await position.locator('.rsv-position-gap').count(), 2, 'Both gaps shown on the wall track');
  await position.getByRole('button', { name: 'Décaler de 10 cm vers la gauche' }).click();
  assert.match(await position.locator('.rsv-section-value').innerText(), /^À 1,87 m du mur gauche$/);
  // The door is on the right side: against the right edge it could not be opened.
  await position.getByRole('button', { name: 'Coller à droite' }).click();
  await page.getByText('La porte de la réserve donnerait sur le bord droit du stand : laissez au moins 80 cm devant.').waitFor();
  assert.match(await position.locator('.rsv-section-value').innerText(), /^À 1,87 m du mur gauche$/, 'Refused: the reserve stays where it was');
  await page.getByRole('button', { name: 'Valider', exact: true }).click();

  await page.waitForFunction(() => window.positionItems.find((item) => item.autoReserve)?.children.some((child) => child.generatedPartition));
  state = await reserveState();
  assert.deepEqual(state.added, ['left']);
  assert.equal(state.sides.left, true);
  near(state.minX, -2.94 + 1.87, 'Moved along the back wall');
  await page.waitForFunction(() => Object.values(window.savedScene?.options?.reserveItemOverrides || {}).some((entry) => Number.isFinite(entry?.x)));
  const bat = await page.evaluate(() => window.positionBatItems(window.savedScene, window.positionCatalog).find((item) => item.autoReserve));
  assert.deepEqual(bat.children.filter((entry) => entry.generatedPartition).map((entry) => entry.generatedPartition), ['left'], 'The BAT shows the added partition');
  near(bat.x, state.x, 'The BAT shows the reserve where it was moved');

  await page.goto(`${base}?reload=1`);
  await page.waitForFunction(() => window.positionItems?.some((item) => item.autoReserve));
  state = await reserveState();
  assert.deepEqual(state.added, ['left'], 'Kept after reloading the scene');
  near(state.minX, -2.94 + 1.87, 'Same place after reloading');

  // Right corner of an L stand open on the right: the reserve closes that side itself.
  await page.getByRole('button', { name: /^Réserve/ }).first().click();
  await openEditor();
  await page.getByRole('button', { name: /^Coin arrière droit/ }).click();
  await position.getByText('Cloison de 1,00 m ajoutée côté droit pour fermer la réserve.').waitFor();
  await position.getByText(/Côté droit ouvert : la réserve en ferme 1,\d\d m sur 4,00 m \(maximum 2,00 m\)\.$/).waitFor();
  await page.getByRole('button', { name: 'Valider', exact: true }).click();
  await page.waitForFunction((type) => window.positionItems.find((item) => item.autoReserve)?.type === type, rightGroup.type);
  state = await reserveState();
  assert.deepEqual(state.added, ['right']);
  near(state.maxX, 3, 'Flush with the open right edge');
  await page.waitForFunction(() => !Object.values(window.savedScene?.options?.reserveItemOverrides || {}).some((entry) => Number.isFinite(entry?.x)));
  assert.deepEqual(errors, []);
  console.log('Reserve position: slides along the back wall, partition added on the open side, door passage and open-side rules, saved, reloaded and rebuilt for the BAT OK');
} finally {
  await browser?.close();
  await server.close();
}
