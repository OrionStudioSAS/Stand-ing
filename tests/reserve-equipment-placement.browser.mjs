import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// Client feedback: the electrical box collision toggle had no effect, the waste bin
// blocked the reserve, and the water fountain / coffee machine must fit in the reserve.
const source = await readFile('src/App.jsx', 'utf8');
const groups = JSON.parse(await readFile('tests/fixtures/reserve-structure-catalog.json', 'utf8'));
const frame = { minX: -.5, maxX: .5, minZ: .058895, maxZ: .118895 };
const reserveAssets = groups.map(([type, label, placement, children]) => ({
  type, label, is_active: true,
  dimensions: {
    isGroup: true, isReserve: true, packs: ['Confort', 'Prestige', 'Signature', 'Équipé'],
    placementRule: { id: placement, locked: true },
    children: children.map(([name, x, z, rotation, size, door], index) => ({
      id: type + '-' + index, type: door ? 'door-v2' : name.toLowerCase(), x, z, rotation,
      label: name === 'Bloc' ? 'Bloc 3 Etageres' : name,
      dimensions: { size, ...(door ? { depthLocked6cm: true, wallCoverFrameBounds: frame } : {}) },
    })),
  },
}));
const appId = resolve('src/__reserve-equipment-placement.jsx');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'reserve-equipment-placement',
  resolveId(id) { if (id === '/src/__reserve-equipment-placement.jsx') return appId; },
  load(id) {
    if (id === appId) return source.replace("createRoot(document.getElementById('root')).render(<App />);",
      'export { assetToCatalogEntry, makeAutomaticReserveItems, placeIncludedBinInReserve, collidesWithScene, placeItemInReserve, itemInsideReserve, hydrateSceneItemFromCatalog, blockedReserveFridgeDrop, canDragSceneItem, updateManualSceneItemWithCollision };');
  },
  configureServer(vite) {
    vite.middlewares.use('/__reserve-equipment-placement__', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Reserve equipment regression</title>');
    });
  },
}] });

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reserve-equipment-placement__`);
  const runs = await page.evaluate(async (reserveAssets) => {
    const api = await import('/src/__reserve-equipment-placement.jsx');
    const box = (collisionEnabled) => ({ type: 'coffret electrique', label: 'Coffret Electrique', is_active: true, model_url: '/box.glb',
      dimensions: { size: [.62, .66, .51], ...(collisionEnabled ? {} : { collisionEnabled: false }) } });
    const fountain = { id: 'fountain', type: 'asset-fontaine-a-eau', label: 'Fontaine à eau', modelUrl: '/f.glb', x: 0, z: 1.2, rotation: 0, dimensions: { size: [.32, 1.1, .34] } };
    const coffee = { id: 'coffee', type: 'asset-machine-a-cafe', label: 'Machine à café', modelUrl: '/c.glb', x: -1, z: 1.2, rotation: 0, dimensions: { size: [.5, .25, .32] } };
    const bin = { id: 'bin', type: 'asset-corbeille', label: 'Corbeille', included: true, movementLocked: true, dimensions: { size: [.28, .45, .28], movementLocked: true }, modelUrl: '/b.glb', x: 2, z: 1 };
    const width = 6, depth = 4;
    const run = (collisionEnabled, typeLabel) => {
      const assets = [...reserveAssets, box(collisionEnabled)];
      const catalog = assets.map(asset => api.assetToCatalogEntry(asset, assets));
      const entry = catalog.find(candidate => candidate.label === typeLabel);
      const rule = { id: 'medium', includedType: entry.type, includedLabel: entry.label };
      const [reserve] = api.makeAutomaticReserveItems(rule, '', catalog, width, depth, 'back', 'Équipé');
      const [parkedBin] = api.placeIncludedBinInReserve([bin], [reserve], width, depth);
      const scene = [reserve, parkedBin];
      const placedFountain = api.placeItemInReserve(fountain, scene, width, depth);
      const placedCoffee = api.placeItemInReserve(coffee, scene, width, depth);
      const fridge = (label, height) => ({ id: label, label, modelUrl: '/r.glb', x: 0, z: 1.5, rotation: 0, dimensions: { size: [.55, height, .6] } });
      const fridge220 = api.placeItemInReserve(fridge('Frigo 220L', 1.5), scene, width, depth);
      const fridge140 = api.placeItemInReserve(fridge('Frigo 140L', .85), scene, width, depth);
      const [movedBin] = api.updateManualSceneItemWithCollision([parkedBin], bin.id, { x: 0, z: 1.5 }, [reserve], width, depth, 'back');
      const [reopenedBin] = api.placeIncludedBinInReserve([movedBin], [reserve], width, depth);
      const chairOnBin = { id: 'chair', label: 'Chaise', modelUrl: '/ch.glb', x: parkedBin.x, z: parkedBin.z, dimensions: { size: [.4, .8, .4] } };
      return {
        fountainInside: Boolean(placedFountain && api.itemInsideReserve(placedFountain, [reserve])),
        fountainFree: Boolean(placedFountain && !api.collidesWithScene(placedFountain, scene, 'fountain', width, depth)),
        coffeeOnShelf: Boolean(placedCoffee?.surfaceHostId?.startsWith(`reserve-shelf:${reserve.id}:`) && placedCoffee.y === 1.8),
        fountainStartsOutside: !api.itemInsideReserve(fountain, [reserve]),
        binBlocks: api.collidesWithScene(chairOnBin, [parkedBin], 'chair', width, depth),
        fridge220: Boolean(fridge220), fridge140: Boolean(fridge140),
        fridgeDragBlocked: api.blockedReserveFridgeDrop(fridge('Frigo 220L', 1.5), parkedBin, scene),
        fridgeOutsideNotBlocked: !api.blockedReserveFridgeDrop(fridge('Frigo 220L', 1.5), { x: 0, z: 1.5 }, scene),
        smallFridgeNotBlocked: !api.blockedReserveFridgeDrop(fridge('Frigo 140L', .85), parkedBin, scene),
        binMovable: api.canDragSceneItem(parkedBin),
        binStaysOutside: !api.itemInsideReserve(reopenedBin, [reserve]) && reopenedBin.z === 1.5,

        savedBox: api.hydrateSceneItemFromCatalog({ id: 'saved-box', type: 'coffret electrique', collisionEnabled: true, x: 0, z: 0 }, catalog).collisionEnabled,
      };
    };
    return Object.fromEntries(['Réserve 1m2 centre arrière', 'Réserve 1m2 arrière droite', 'Réserve 2m² arrière droite'].flatMap((label) => [
      [`${label} / box collision`, run(true, label)],
      [`${label} / box no collision`, run(false, label)],
    ]));
  }, reserveAssets);
  for (const [name, result] of Object.entries(runs)) {
    const boxDisabled = name.endsWith('no collision');
    assert.equal(result.fountainStartsOutside, true, name);
    assert.equal(result.binBlocks, false, `${name}: the waste bin never blocks`);
    assert.equal(result.coffeeOnShelf, true, `${name}: coffee machine on a reserve shelf`);
    assert.equal(result.fridge220, !name.includes('1m2'), `${name}: 220 L fridge never goes in a 1 m² reserve`);
    assert.equal(result.fridgeDragBlocked, name.includes('1m2'), `${name}: rejected drag targets the 1 m² room only`);
    assert.equal(result.fridgeOutsideNotBlocked && result.smallFridgeNotBlocked, true, name);
    assert.equal(result.binMovable && result.binStaysOutside, true, `${name}: the bin can be moved out and stays out`);
    if (boxDisabled) {
      assert.equal(result.fridge140, true, `${name}: 140 L fridge fits under the shelves`);
      assert.equal(result.fountainInside, true, `${name}: fountain fits once the electrical box collision is off`);
      assert.equal(result.fountainFree, true, name);
      assert.equal(result.savedBox, false, `${name}: back-office toggle reaches saved scenes`);
    }
  }
  console.log(JSON.stringify(runs, null, 1));
  console.log('Reserve equipment placement OK');
} finally {
  await browser?.close();
  await server.close();
}
