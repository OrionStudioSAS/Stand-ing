import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const source = await readFile('src/App.jsx', 'utf8');
const groups = JSON.parse(await readFile('tests/fixtures/reserve-structure-catalog.json', 'utf8'));
const frame = { minX: -.5, maxX: .5, minZ: .058895, maxZ: .118895 };
const assets = groups.map(([type, label, placement, children]) => ({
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
const appId = resolve('src/__reserve-corner-placement.jsx');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'reserve-corner-placement',
  resolveId(id) { if (id === '/src/__reserve-corner-placement.jsx') return appId; },
  load(id) {
    if (id === appId) return source.replace("createRoot(document.getElementById('root')).render(<App />);",
      'export { assetToCatalogEntry, makeAutomaticReserveItems, applyReserveItemOverride, reserveWallCoverBounds, sceneAllAdminItems, canDragSceneItem, placeIncludedBinInReserve, automaticReserveBackWallCandidate, resolveAutomaticReserveBackWallDrag, collidesWithScene, reserveShelfSupports, placeCountertopAccessory };');
  },
  configureServer(vite) {
    vite.middlewares.use('/__reserve-corner-placement__', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Reserve placement regression</title>');
    });
  },
}] });

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reserve-corner-placement__`);
  const runs = await page.evaluate(async (assets) => {
    const api = await import('/src/__reserve-corner-placement.jsx');
    const catalog = assets.map(asset => api.assetToCatalogEntry(asset, assets));
    const structure = item => api.reserveWallCoverBounds({
      ...item, children: item.children.filter(child => /Cloison|Porte/.test(child.label)),
    });
    const results = [];
    for (const entry of catalog) {
      const size = Number(entry.label.match(/([123])\s*m/)[1]);
      const side = entry.placementRule.id;
      const layouts = ['u', 'back', ...(side === 'back-center' ? ['left', 'right'] : [side.slice(5)])];
      for (const pack of ['Signature', 'Équipé', 'Confort', 'Prestige']) {
        const band = pack === 'Signature' ? `signature-${size}m2`
          : pack === 'Équipé' ? ['medium', 'large', 'extraLarge'][size - 1]
            : size === 3 ? 'large' : 'medium';
        const width = pack === 'Équipé' && size === 1 ? 6
          : (pack === 'Confort' || pack === 'Prestige') && size === 2 ? 6 : [5, 7, 9][size - 1];
        const depth = 4;
        const rule = { id: band, includedType: entry.type, includedLabel: entry.label };
        for (const layout of layouts) {
          const scene = { offer: pack, dimensions: { width, depth }, layout,
            options: { ledRailsEnabled: false, reserveItemOverrides: { [`auto-reserve-${band}`]: { x: .75 } } },
            source_payload: { reserveRules: { [band]: rule } },
          };
          const [preview] = api.makeAutomaticReserveItems(rule, '', catalog, width, depth, layout, pack);
          const edited = api.applyReserveItemOverride(preview, scene.options.reserveItemOverrides, width, depth, layout);
          const bat = api.sceneAllAdminItems(scene, catalog).find(item => item.autoReserve);
          const [withProtrudingEquipment] = api.makeAutomaticReserveItems(rule, '',
            catalog.map(candidate => candidate === entry ? { ...candidate, children: [...candidate.children, {
              type: 'electrical-box', label: 'Coffret Electrique', x: side === 'back-left' ? -1.5 : 1.5, z: -2,
              dimensions: { size: [.5, .6, .5] },
            }] } : candidate), width, depth, layout, pack);
          results.push({ size, pack, layout, width, side, type: entry.type, batType: bat?.type,
            preview: structure(preview), edited: structure(edited), bat: bat && structure(bat),
            withProtrudingEquipment: structure(withProtrudingEquipment), editedX: edited.x, previewX: preview.x, batX: bat?.x, draggable: api.canDragSceneItem(preview) });
        }
      }
    }
    return results;
  }, assets);
  const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: ${actual} / ${expected}`);
  for (const result of runs) {
    const { pack, layout, width, side, size, type, batType, preview, edited, bat, withProtrudingEquipment, previewX, editedX, batX, draggable } = result;
    const context = `${pack} / ${layout} / ${size} m² / ${side}`;
    assert.equal(batType, type, context);
    for (const bounds of [preview, edited, bat, withProtrudingEquipment]) {
      close(bounds.minZ, -1.94, context + ': rear wall');
      if (side === 'back-left') close(bounds.minX, -width / 2 + (layout === 'back' ? 0 : .06), context + ': left corner');
      if (side === 'back-right') close(bounds.maxX, width / 2 - (layout === 'back' ? 0 : .06), context + ': right corner');
    }
    assert.equal(draggable, side === 'back-center', context);
    close(batX, editedX, context + ': saved X matches BAT');
    if (side === 'back-center') close(editedX, .75, context + ': sliding central reserve');
    else close(editedX, previewX, context + ': stale position must not move this reserve');
  }
  const sliding = await page.evaluate(async (assets) => {
    const api = await import('/src/__reserve-corner-placement.jsx');
    const catalog = assets.map(asset => api.assetToCatalogEntry(asset, assets));
    return catalog.filter(entry => entry.placementRule.id === 'back-center').map((entry) => {
      const width = 8, depth = 4;
      const rule = { id: 'medium', includedType: entry.type, includedLabel: entry.label };
      const [reserve] = api.makeAutomaticReserveItems(rule, '', catalog, width, depth, 'back', 'Équipé');
      const bin = { id: 'bin', label: 'Corbeille', included: true, x: 2, z: 1, dimensions: { size: [.25, .4, .25] } };
      const [parked] = api.placeIncludedBinInReserve([bin], [reserve], width, depth);
      const delta = [.02, .04, .08, .12, .2, .3, -.02, -.04, -.08, -.12, -.2, -.3].find((dx) => {
        const pose = api.automaticReserveBackWallCandidate(reserve, { x: reserve.x + dx }, width, depth, 'back');
        return api.collidesWithScene(pose, [parked], reserve.id, width, depth);
      });
      const target = { x: reserve.x + delta };
      const moved = api.resolveAutomaticReserveBackWallDrag(reserve, target, [reserve, parked], width, depth, 'back');
      const [newBin] = api.placeIncludedBinInReserve([bin], [moved], width, depth);
      const chair = { id: 'chair', label: 'Chaise', x: target.x, z: reserve.z, dimensions: { size: [.4, .8, .4] } };
      return { label: entry.label, parked: parked.options?.reserveContentId === reserve.id,
        delta,
        dx: moved.x - reserve.x, dz: moved.z - reserve.z, binDx: newBin.x - parked.x,
        furnitureBlocked: api.resolveAutomaticReserveBackWallDrag(reserve, target, [reserve, chair], width, depth, 'back') === null,
        locked: api.resolveAutomaticReserveBackWallDrag({ ...reserve, userLocked: true }, target, [parked], width, depth, 'back') === null };
    });
  }, assets);
  assert.equal(sliding.length, 3);
  for (const result of sliding) {
    assert.equal(result.parked, true, result.label);
    assert.ok(Number.isFinite(result.delta), result.label + ': old collision reproduced');
    close(result.dx, result.delta, result.label + ': reserve slides with its bin');
    close(result.dz, 0, result.label + ': remains against the back wall');
    close(result.binDx, result.dx, result.label + ': bin follows the reserve');
    assert.equal(result.furnitureBlocked, true, result.label);
    assert.equal(result.locked, true, result.label);
  }
  const shelfOnBat = await page.evaluate(async (assets) => {
    const api = await import('/src/__reserve-corner-placement.jsx');
    const catalog = assets.map(asset => api.assetToCatalogEntry(asset, assets));
    const entry = catalog.find(entry => entry.placementRule.id === 'back-center' && /1m2/.test(entry.label));
    const scene = { offer: 'Équipé', dimensions: { width: 6, depth: 4 }, layout: 'back',
      options: { ledRailsEnabled: false },
      source_payload: { reserveRules: { medium: { includedType: entry.type } } } };
    const [reserve] = api.sceneAllAdminItems(scene, catalog).filter(item => item.autoReserve);
    const [shelf] = api.reserveShelfSupports([reserve]);
    const placed = api.placeCountertopAccessory({
      id: 'coffee', type: 'asset-nespresso', label: 'Machine à café',
      x: shelf.x, z: shelf.z + .015, modelSize: [.5, .25, .32], rotation: 0,
    }, [reserve]);
    const movedScene = { ...scene, items: [placed], options: { ...scene.options, reserveItemOverrides: { [reserve.id]: { x: reserve.x + .5 } } } };
    const bat = api.sceneAllAdminItems(movedScene, catalog).find(item => item.id === placed.id);
    return { before: placed, bat, doesFit: !api.collidesWithScene(placed, [reserve], placed.id, 6, 4) };
  }, assets);
  assert.equal(shelfOnBat.doesFit, true, 'Coffee fits the shelf in the catalog reserve');
  close(shelfOnBat.before.y, .9415, 'Coffee is on the first shelf');
  close(shelfOnBat.bat.y, .9415, 'BAT retains the shelf height');
  close(shelfOnBat.bat.x, shelfOnBat.before.x + .5, 'BAT follows the moved reserve');
  console.log(`Reserve placement: ${runs.length} cases across four packs, all sizes, layouts, preview and BAT OK`);
} finally {
  await browser?.close();
  await server.close();
}
