import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url).pathname;
const source = await readFile(`${root}src/App.jsx`, 'utf8');
const names = ['Blanc craie', 'H3331 Chêne Nebraska naturel ST10', 'Rouge', 'Bleu nuit', 'Taupe', 'Gris', 'Rose', 'Turquoise', 'Noir', 'Orange', 'Jaune', 'Vert', 'Bordeaux', 'Sable', 'Marine', 'Carbone', 'Delft', 'Pomme', 'Violet', 'Outremer'];
const colors = names.map((name, index) => ({ id: `finish-${index}`, name, code: `C${index}`, hex: `hsl(${index * 18},60%,50%)`,
  image: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="hsl(${index * 18},60%,50%)"/></svg>`)}` }));
const palette = { type: 'counter-palette', label: 'Mélaminé', is_active: true, dimensions: { isColorGroup: true, packs: ['Confort', 'Signature', 'Prestige'], colorUsages: ['counter'], colorGroupPrice: 79,
  colorOptions: [...colors, { ...colors[1], id: 'duplicate-wood', name: 'Bois', code: 'H3303' }] } };
const counter = { type: 'counter-1m', label: 'Comptoir accueil bois 1m + Signa', model_url: '/__counter.obj', is_active: true, dimensions: { size: [1, 1, 0.5], packs: ['Équipé'], category: 'Mobilier' } };
const group = { type: 'counter-variants', label: 'Comptoir accueil', is_active: true, dimensions: { isVariantGroup: true, packs: ['Équipé'], variantAssetTypes: [counter.type],
  configOptions: [{ id: 'finish', label: 'Couleurs', type: 'color', colorGroupType: palette.type, price: 0 }] } };
const large = { ...counter, type: 'counter-15m', label: 'Comptoir accueil bois 1.5m + Signa', dimensions: { ...counter.dimensions, size: [1.5, 1, .5] } };
group.dimensions.variantAssetTypes.push(large.type);
const spot = { type: 'asset-spot-led-blanc-30w', label: 'Spot LED Blanc 30W', model_url: '/__spot.obj', is_active: true,
  dimensions: { size: [0.16, 0.05, 0.3], packs: ['Équipé'], category: 'Électricité', mountType: 'wall', isLedSpotOption: true, price: 96 } };
const rail = { ...spot, type: 'asset-rail-led-3-spots', label: 'Rail LED 3 Spots', model_url: '/__rail.obj',
  dimensions: { ...spot.dimensions, size: [0.9, 0.15, 0.3] } };
const assets = [counter, large, group, palette, spot, rail];
const logoOptions = { binary3Enabled: true, binary3ImageUrl: colors[1].image, binary3ImageName: 'logo.svg', binary3ImageFraming: { imageZoom: 1.5 } };
const item = { id: 'included-counter', type: counter.type, label: counter.label, modelUrl: counter.model_url, modelSize: counter.dimensions.size, dimensions: counter.dimensions,
  x: 0, z: 0, rotation: 0, included: true, priceMode: 'included', options: { variantGroupType: group.type, binary2ColorId: `${palette.type}:finish-3`, ...logoOptions } };
const scene = { id: 'counter-colors-browser', offer: 'Équipé', client_status: 'draft', event_name: 'Test', dimensions: { width: 6, depth: 4 }, layout: 'back', items: [item], options: { autoSpotsRule: { threeSpotType: rail.type } }, source_payload: {} };
const harness = `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ConfiguratorApp,ItemConfiguratorModal,assetToCatalogEntry,counterColorOptionLine,counterLogoOptionLine}from'/src/__counter-colors-app.jsx';
const original=${JSON.stringify(scene)},assets=${JSON.stringify(assets)},group=${JSON.stringify(group)};
function Test(){const[scene,setScene]=useState(original),[revision,setRevision]=useState(0),[modal,setModal]=useState(null);return <>
  <div style={{position:'fixed',bottom:0,left:0,zIndex:9999,background:'white'}}>
    <button onClick={()=>{setScene(window.savedScene);setRevision(value=>value+1)}}>Reouvrir comptoir test</button>
    <button onClick={()=>setModal((window.savedScene||original).items[0])}>Fiche comptoir test</button>
    <button onClick={()=>setModal({...original.items[0],id:'optional',included:false,priceMode:undefined,options:${JSON.stringify(logoOptions)}})}>Comptoir supplementaire test</button>
  </div><ConfiguratorApp key={revision} initialScene={scene} isAdminViewer/>
  {modal&&<ItemConfiguratorModal mode="edit" scene={scene} item={modal} entry={assetToCatalogEntry(group,assets)} catalog={assets} salonLabel="Équipé" items={[modal]} width={6} depth={4} uploadState={{}} onClose={()=>setModal(null)} onConfirm={({options})=>{window.counterConfirmed=options;window.counterColorLine=counterColorOptionLine({...modal,options},modal,'Équipé');window.counterLogoLine=counterLogoOptionLine({...modal,options},modal,'Équipé');setModal(null)}}/>}
</>};createRoot(document.getElementById('root')).render(<Test/>);`;
const obj = 'o BINARY2\nv -0.5 0 -0.25\nv 0.5 0 -0.25\nv 0.5 1 -0.25\nv -0.5 1 -0.25\nv -0.5 0 0.25\nv 0.5 0 0.25\nv 0.5 1 0.25\nv -0.5 1 0.25\nf 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 4 3 7 8\nf 1 4 8 5\nf 2 6 7 3\n';
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'counter-asset-colors-test',
  resolveId(id) { if (id === '/src/__counter-colors-app.jsx') return `${root}src/__counter-colors-app.jsx`; if (id === '/src/__counter-colors-page.jsx') return `${root}src/__counter-colors-page.jsx`; },
  load(id) {
    if (id === `${root}src/__counter-colors-app.jsx`) return source.replace("createRoot(document.getElementById('root')).render(<App />);", 'export {ConfiguratorApp,ItemConfiguratorModal,assetToCatalogEntry,counterColorOptionLine,counterLogoOptionLine};');
    if (id === `${root}src/__counter-colors-page.jsx`) return harness;
    if (id === `${root}src/data/sceneStore.js`) return `export * from '/src/data/sceneStore.js?original-counter-colors';export async function listObjectBank(){return ${JSON.stringify(assets)}};export async function saveScene(scene){window.savedScene=JSON.parse(JSON.stringify(scene));return scene;}`;
  },
  configureServer(vite) { vite.middlewares.use((req, res, next) => {
    if (['/__counter.obj', '/__spot.obj', '/__rail.obj'].includes(req.url)) { res.setHeader('Content-Type', 'text/plain'); return res.end(obj); }
    if (req.url !== '/__counter-colors-test__') return next();
    res.setHeader('Content-Type', 'text/html'); res.end('<div id="root"></div><script type="module" src="/src/__counter-colors-page.jsx"></script>');
  }); },
}] });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('standing-config-intro:counter-colors-browser', 'started'));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__counter-colors-test__`);
  await page.getByRole('button', { name: /^Comptoir accueil/ }).click();
  const finishes = page.locator('.counter-option-panel .counter-finish-card button');
  await finishes.first().waitFor();
  assert.equal(await finishes.count(), 20);
  const includedFinish = page.locator('.counter-option-panel .counter-finish-included-list button');
  const optionalFinishes = page.locator('.counter-option-panel .counter-finish-swatches.optional button');
  assert.equal(await includedFinish.count(), 1);
  assert.equal(await optionalFinishes.count(), 19);
  assert.equal(await optionalFinishes.nth(2).evaluate((button) => button.classList.contains('active')), true, 'Legacy group-prefixed IDs stay selected');
  assert.match(await page.locator('.counter-option-panel .counter-finish-meta-line .price').textContent(), /98/);
  const sectionOrder = (root) => root.evaluate((el) => [...el.querySelectorAll('.counter-size-card, .config-choice-section, .counter-finish-card, .counter-logo-card, .counter-power-included')]
    .map(node => node.matches('.counter-size-card, .config-choice-section') ? 'size' : node.matches('.counter-finish-card') ? 'color' : node.matches('.counter-power-card, .counter-power-included') ? 'power' : 'logo'));
  assert.deepEqual(await sectionOrder(page.locator('.counter-option-panel')), ['size', 'color', 'logo', 'power']);
  await includedFinish.click();
  await page.waitForFunction(() => window.savedScene?.items[0]?.options?.binary2ColorId === 'finish-1');
  const saved = await page.evaluate(() => window.savedScene.items[0].options);
  assert.equal(saved.binary2ColorName, 'Bois');
  assert.equal(saved.binary2ColorImage, colors[1].image);
  assert.equal(saved.binary2ColorPrice, 0);
  assert.equal(saved.variantColorSelections.finish.id, 'finish-1');
  const removeLogo = (root) => root.getByRole('button', { name: "Revenir à l'image d'origine : Logo" });
  const includedLogo = page.locator('.counter-option-panel .counter-logo-card');
  assert.equal(await removeLogo(includedLogo).locator('svg').count(), 1);
  await removeLogo(includedLogo).click();
  await page.waitForFunction(() => window.savedScene.items[0].options.binary3ImageUrl === '');
  assert.equal(await page.evaluate(() => window.savedScene.items[0].options.binary3Enabled), true);
  assert.equal(await removeLogo(includedLogo).count(), 0);
  await page.getByRole('button', { name: 'Reouvrir comptoir test' }).click();
  await page.getByRole('button', { name: /^Comptoir accueil/ }).click();
  assert.equal(await finishes.count(), 20);
  assert.equal(await includedFinish.evaluate((button) => button.classList.contains('active')), true);
  await page.getByRole('button', { name: 'Fiche comptoir test' }).click();
  const modal = page.locator('.item-config-modal');
  await modal.waitFor();
  assert.match(await modal.innerText(), /20 coloris/);
  const modalColors = modal.locator('.variant-color-options-panel');
  assert.equal(await modalColors.locator('.counter-finish-included-list button.active').count(), 1);
  await modalColors.locator('.counter-finish-swatches.optional button').first().click();
  await modal.locator('footer button').last().click();
  await page.waitForFunction(() => window.counterConfirmed);
  let confirmed = await page.evaluate(() => window.counterConfirmed);
  assert.equal(confirmed.variantColorSelections.finish.id, 'finish-0');
  assert.equal(confirmed.binary2ColorId, 'finish-0');
  assert.equal(confirmed.binary2ColorImage, colors[0].image);
  assert.equal(confirmed.binary2ColorPrice, 98);
  assert.equal(await page.evaluate(() => window.counterColorLine.total), 98);
  assert.equal(await page.evaluate(() => window.counterLogoLine.total), 0);
  await page.getByRole('button', { name: 'Comptoir supplementaire test' }).click();
  await modal.waitFor();
  assert.equal(await modalColors.locator('.counter-finish-swatches.included button').count(), 20);
  assert.equal(await modalColors.locator('.counter-finish-swatches.optional').count(), 0);
  assert.deepEqual(await sectionOrder(modal), ['size', 'color', 'logo', 'power']);
  await removeLogo(modal).click();
  assert.equal(await removeLogo(modal).count(), 0);
  await modalColors.locator('.counter-finish-swatches.included button').nth(2).click();
  await modal.locator('footer button').last().click();
  confirmed = await page.evaluate(() => window.counterConfirmed);
  assert.equal(confirmed.binary3ImageUrl, '');
  assert.equal(confirmed.binary3ImageFraming.imageZoom, 1);
  assert.equal(confirmed.binary2ColorPrice, 0);
  assert.equal(await page.evaluate(() => window.counterColorLine), null);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await finishes.count(), 20);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const railPlan = await page.evaluate(() => window.savedScene.options.ledRailPlan);
  await page.getByRole('button', { name: /Boutique/ }).first().click();
  await page.getByRole('button', { name: /Ajouter : Spot LED Blanc 30W/ }).click();
  await page.waitForFunction(type => window.savedScene?.items.some(item => item.type === type), spot.type);
  const lighting = await page.evaluate(type => ({ item: window.savedScene.items.find(item => item.type === type), plan: window.savedScene.options.ledRailPlan }), spot.type);
  assert.equal(lighting.item.modelUrl, spot.model_url);
  assert.equal(lighting.item.wall, 'back');
  assert.deepEqual(lighting.plan, railPlan);
  assert.deepEqual(errors, []);
  console.log('Equipe counter: all 20 asset-linked colors, wood included, €98 on the base desk, free on add-ons, correct option order, step 2 -> autosave/reopen -> item modal, legacy IDs and mobile OK');
} finally { await browser?.close(); await server.close(); }
