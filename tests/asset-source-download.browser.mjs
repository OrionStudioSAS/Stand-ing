import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const source = await readFile('src/App.jsx', 'utf8');
const appId = resolve('src/__asset-download-app.jsx');
const pageId = resolve('src/__asset-download-page.jsx');
const modelRoot = '/source/shared-asset';
const assets = [
  { type: 'glb-test', label: 'GLB test', model_url: '/source/a%20model.glb?version=1', thumbnail_url: '/source/object%20image.svg?v=2', dimensions: { size: [1, 1, 1] } },
  { type: 'obj-test-copy', label: 'OBJ test', model_url: modelRoot + '/meshes/chair.obj', dimensions: {
    size: [1, 1, 1], storageRoot: 'shared-asset', storagePath: 'shared-asset/meshes/chair.obj',
    storagePaths: ['shared-asset/meshes/chair.obj', 'shared-asset/meshes/chair.mtl', 'shared-asset/textures/blue fabric.png'],
    materialPath: 'shared-asset/meshes/chair.mtl', materialUrl: modelRoot + '/meshes/chair.mtl',
  } },
  { type: 'group-test', label: 'Groupe test', dimensions: { isVariantGroup: true, variantAssetTypes: ['glb-test', 'obj-test-copy'] } },
  { type: 'composition-test', label: 'Composition test', dimensions: { isGroup: true, children: [{ id: 'existing-child', type: 'obj-test-copy', x: 0, y: 0, z: 0 }] } },
];
const harness = `import React,{useState} from 'react';import{createRoot} from 'react-dom/client';import{AssetDrawer}from'/src/__asset-download-app.jsx';
const assets=${JSON.stringify(assets)};
const salons=[{id:'siae',name:'SIAE 2027'},{id:'sitl',name:'SITL 2027'}];
function Test(){const [asset,setAsset]=useState(assets[0]);return <>
{assets.map(a=><button key={a.type} onClick={()=>setAsset(a)}>{a.label}</button>)}
{asset&&<AssetDrawer key={asset.type} asset={asset} assets={assets} scenes={[]} salons={salons} onSave={draft=>window.savedRestriction=draft.dimensions.hallRestriction} onClose={()=>setAsset(null)} />}
</>};createRoot(document.getElementById('root')).render(<Test/>);`;

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'asset-source-download',
  resolveId(id) { return id === '/src/__asset-download-app.jsx' ? appId : id === '/src/__asset-download-page.jsx' ? pageId : null; },
  load(id) {
    if (id === appId) return source.replace("createRoot(document.getElementById('root')).render(<App />);", 'export {AssetDrawer, filterHallRestrictedVariants};');
    if (id === pageId) return harness;
  },
  configureServer(vite) {
    vite.middlewares.use('/__asset-download__', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/src/__asset-download-page.jsx"></script>');
    });
  },
}] });

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const glb = Buffer.from([0x67, 0x6c, 0x54, 0x46, 0, 0, 0, 0]);
  const image = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#102e68"/></svg>';
  const resources = {
    '/source/a%20model.glb': glb,
    '/source/object%20image.svg': image,
    [modelRoot + '/meshes/chair.obj']: 'mtllib chair.mtl\nv 0 0 0',
    [modelRoot + '/meshes/chair.mtl']: 'map_Kd ../textures/blue fabric.png',
    [modelRoot + '/textures/blue%20fabric.png']: 'texture',
  };
  let textureUnavailable = false;
  let imageUnavailable = false;
  await page.route('**/source/**', route => {
    const path = new URL(route.request().url()).pathname;
    const body = resources[path];
    if (path.endsWith('.svg')) return route.fulfill(imageUnavailable ? { status: 404 } : { body, contentType: 'image/svg+xml' });
    return route.fulfill(body && !(textureUnavailable && path.endsWith('.png')) ? { body } : { status: 404 });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__asset-download__`);
  const download = async name => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name }).click();
    return pending;
  };
  const model = await download(/Télécharger.*GLB/);
  assert.equal(model.suggestedFilename(), 'a model.glb');
  assert.deepEqual(await readFile(await model.path()), glb);

  const modelButton = page.getByRole('button', { name: /Télécharger.*GLB/ });
  const imageButton = page.getByRole('button', { name: 'Télécharger l’image', exact: true });
  const [modelBox, imageBox] = await Promise.all([modelButton.boundingBox(), imageButton.boundingBox()]);
  assert.ok(modelBox.y === imageBox.y && imageBox.x > modelBox.x);
  assert.equal(await modelButton.getAttribute('class'), 'admin-primary-v2');
  assert.equal(await imageButton.getAttribute('class'), 'admin-outline-v2');
  const preview = await download('Télécharger l’image');
  assert.equal(preview.suggestedFilename(), 'object image.svg');
  assert.equal(await readFile(await preview.path(), 'utf8'), image);
  imageUnavailable = true;
  await imageButton.click();
  await page.getByRole('alert').filter({ hasText: /object image.svg.*HTTP 404/ }).waitFor();
  assert.equal(await modelButton.isEnabled(), true);
  await page.setViewportSize({ width: 360, height: 900 });
  const mobile = await imageButton.boundingBox();
  assert.ok(mobile.x >= 0 && mobile.x + mobile.width <= 360);
  await page.setViewportSize({ width: 900, height: 900 });

  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.getByRole('button', { name: 'OBJ test', exact: true }).click();
  assert.equal(await imageButton.count(), 0, 'No image download when the object has no thumbnail');
  const obj = await download(/Télécharger.*ZIP/);
  assert.equal(obj.suggestedFilename(), 'chair.zip');
  const files = unzipSync(await readFile(await obj.path()));
  assert.deepEqual(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)])), {
    'meshes/chair.obj': resources[modelRoot + '/meshes/chair.obj'],
    'meshes/chair.mtl': resources[modelRoot + '/meshes/chair.mtl'],
    'textures/blue fabric.png': resources[modelRoot + '/textures/blue%20fabric.png'],
  });
  textureUnavailable = true;
  await page.getByRole('button', { name: /Télécharger.*ZIP/ }).click();
  await page.getByRole('alert').filter({ hasText: /blue fabric.png.*HTTP 404/ }).waitFor();

  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.getByRole('button', { name: 'Groupe test', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: /Télécharger le modèle/ }).count(), 0);
  for (const [label, mode] of [['Groupe test', 'block'], ['Composition test', 'hide'], ['GLB test', 'block']]) {
    if (label !== 'Groupe test') {
      await page.getByRole('button', { name: 'Fermer', exact: true }).click();
      await page.getByRole('button', { name: label, exact: true }).click();
    }
    const fieldset = page.getByRole('group', { name: 'Disponibilité par hall' });
    await fieldset.getByLabel('Si le hall correspond').selectOption(mode);
    const picker = fieldset.getByLabel('Salons concernés');
    await picker.selectOption({ label: 'SITL 2027' });
    await picker.selectOption({ label: 'SIAE 2027' });
    await fieldset.getByRole('button', { name: 'Retirer le salon SITL 2027' }).click();
    await fieldset.getByLabel('Halls concernés').fill('1');
    const message = 'Impossible dans ce hall';
    if (mode === 'block') await fieldset.getByLabel('Message d’erreur').fill(message);
    else assert.equal(await fieldset.getByLabel('Message d’erreur').count(), 0);
    await page.evaluate(() => { window.savedRestriction = null; });
    await page.getByRole('button', { name: /^Enregistrer/ }).click();
    assert.deepEqual(await page.evaluate(() => window.savedRestriction), {
      mode, salons: '', salonScopes: [{ id: 'siae', name: 'SIAE 2027' }], halls: '1',
      ...(mode === 'block' ? { message } : {}),
    });
  }
  const visible = await page.evaluate(async () => {
    const { filterHallRestrictedVariants } = await import('/src/__asset-download-app.jsx');
    const hidden = { type: 'hidden', dimensions: { hallRestriction: { mode: 'hide', halls: '1' } } };
    const blocked = { type: 'blocked', dimensions: { hallRestriction: { mode: 'block', halls: '1', message: 'Pas ici' } } };
    const variantGroup = { type: 'variant-group', dimensions: { variantAssets: [hidden, blocked],
      configOptions: [{ type: 'select', choices: [{ entry: hidden }, { entry: blocked }] }] } };
    const filtered = filterHallRestrictedVariants(variantGroup, 'Hall 1', '');
    return [filtered.dimensions.variantAssets.map(item => item.type), filtered.dimensions.configOptions[0].choices.map(choice => choice.entry.type)];
  });
  assert.deepEqual(visible, [['blocked'], ['blocked']], 'Hide removes a variant, block keeps it visible to display the message');
  assert.deepEqual(errors, []);
  console.log('Admin asset downloads: original GLB and image, complete OBJ ZIP, responsive buttons and missing-file handling');
} finally {
  await browser?.close();
  await server.close();
}
