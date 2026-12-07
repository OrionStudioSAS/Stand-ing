import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { reserveDoorCoverType } from '../src/reserveDoorCover.js';

const source = await readFile('src/App.jsx', 'utf8');
const appPath = resolve('src/__reserve-door-cover-app.jsx');
const pagePath = resolve('src/__reserve-door-cover-page.jsx');
const storePath = resolve('src/data/sceneStore.js');

// Two separate material primitives, with the same tiled coordinates as the V2 door.
const vertices = Buffer.from(Float32Array.from([
  -.37, 0, .05, .37, 0, .05, .37, 2, .05, -.37, 2, .05,
  -.5, 0, 0, .5, 0, 0, .5, 2.5, 0, -.5, 2.5, 0,
  0, 1, -2.87402, 1, -2.87402, -6.87402, 0, -6.87402,
]).buffer);
const indices = Buffer.from(Uint16Array.from([0, 1, 2, 0, 2, 3]).buffer);
const binary = Buffer.concat([vertices, indices]);
const gql = {
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [
    { attributes: { POSITION: 0, TEXCOORD_0: 2 }, indices: 3, material: 0 },
    { attributes: { POSITION: 1, TEXCOORD_0: 2 }, indices: 3, material: 1 },
    { attributes: { POSITION: 1, TEXCOORD_0: 2 }, indices: 3, material: 2 },
    { attributes: { POSITION: 0, TEXCOORD_0: 2 }, indices: 3, material: 3 },
    { attributes: { POSITION: 1, TEXCOORD_0: 2 }, indices: 3, material: 4 },
    { attributes: { POSITION: 0, TEXCOORD_0: 2 }, indices: 3, material: 5 },
    { attributes: { POSITION: 0, TEXCOORD_0: 2 }, indices: 3, material: 6 },
    { attributes: { POSITION: 1, TEXCOORD_0: 2 }, indices: 3, material: 7 },
  ] }],
  materials: [
    { name: 'WallPaint_Simple_Reflective_1', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } },
    { name: 'MeshFabric_B01_18cm', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [.3, .3, .3, 1] } },
    { name: 'Aluminum_Brushed_5cm' },
    { name: 'Porte_trad', doubleSided: true },
    { name: 'MeshFabric_B01_18cm_1', doubleSided: true },
    { name: 'Plywood_A_50cm', pbrMetallicRoughness: { baseColorFactor: [.36, .18, .07, 1] } },
    { name: 'Menuiserie', pbrMetallicRoughness: { baseColorFactor: [.36, .18, .07, 1] } },
    { name: 'MeshFabric_B01_18cm_3', pbrMetallicRoughness: { baseColorFactor: [.36, .18, .07, 1] } },
  ],
  buffers: [{ byteLength: binary.length }],
  bufferViews: [
    { buffer: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 48 },
    { buffer: 0, byteOffset: 96, byteLength: 32 }, { buffer: 0, byteOffset: 128, byteLength: 12 },
  ],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-.37, 0, .05], max: [.37, 2, .05] },
    { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3', min: [-.5, 0, 0], max: [.5, 2.5, 0] },
    { bufferView: 2, componentType: 5126, count: 4, type: 'VEC2' },
    { bufferView: 3, componentType: 5123, count: 6, type: 'SCALAR' },
  ],
};
const json = JSON.stringify(gql);
const jsonChunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + jsonChunk.length + binary.length, 8);
header.writeUInt32LE(jsonChunk.length, 12); header.write('JSON', 16);
binHeader.writeUInt32LE(binary.length); binHeader.write('BIN\0', 4);
const glb = Buffer.concat([header, jsonChunk, binHeader, binary]);

const scene = {
  id: 'reserve-door-cover-test', project_name: 'Porte réserve test', offer: 'Équipé', client_status: 'draft',
  dimensions: { width: 4, depth: 4 }, layout: 'back', options: { ledRailsEnabled: false },
  items: [{
    type: 'reserve-test-group', id: 'test-reserve', label: 'Réserve', isGroup: true, x: -1, z: -1,
    children: [{ id: 'test-door', type: reserveDoorCoverType, label: 'Porte Trad V2',
      modelUrl: '/__reserve-door.glb', modelSize: [1, 2.5, .24], dimensions: { size: [1, 2.5, .24] } }],
  }],
};
const pageModule = `
import React from 'react'; import { createRoot } from 'react-dom/client';
import { ConfiguratorApp, withTechnicalOptionsMarker } from '/src/__reserve-door-cover-app.jsx';
const scene = JSON.parse(sessionStorage.getItem('saved-door-scene')) || ${JSON.stringify(scene)};
const params = new URLSearchParams(location.search);
const rear = params.has('rear');
if (params.has('corner')) scene.items[0].label = 'Réserve arrière droite';
if (rear) scene.items[0].children.push({
  id: 'test-partition', label: 'Cloison latérale', type: 'partition-fixture', x: .5, z: .6,
  dimensions: { size: [.06, 2.5, 1.2] },
});
window.reconstructDoor = (useInitial = false) => {
  const source = useInitial ? scene : window.savedScene;
  return withTechnicalOptionsMarker(source?.items, source)
    .find(item => item.sourceVisualSurfaces)?.sourceVisualSurfaces;
};
localStorage.setItem('standing-config-intro:' + scene.id, 'started');
localStorage.setItem('standing-config-tutorial:' + scene.id, 'done');
createRoot(document.getElementById('root')).render(<ConfiguratorApp initialScene={scene} isAdminViewer />);
`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'reserve-door-cover-test',
  resolveId(id) {
    if (id === '/src/__reserve-door-cover-app.jsx') return appPath;
    if (id === '/src/__reserve-door-cover-page.jsx') return pagePath;
  },
  load(id) {
    if (id === appPath) return source
      .replace("createRoot(document.getElementById('root')).render(<App />);", 'export { ConfiguratorApp, withTechnicalOptionsMarker };')
      .replace('  const [hoveredId, setHoveredId] = useState(null);', `
        useFrame(({ scene }) => {
          const state = { planes: 0, strips: 0, finishes: {} };
          scene.traverse((node) => {
            if (node.material?.polygonOffsetFactor === -4) state.planes++;
            if (node.name === 'reserve-door-cover-overlap') state.strips++;
            if (node.isMesh && ['Plywood_A_50cm', 'Menuiserie', 'MeshFabric_B01_18cm_3', 'MeshFabric_B01_18cm_1', 'MeshFabric_B01_18cm'].includes(node.material?.name)) {
              state.finishes[node.material.name] = node.material.color.getHexString();
            }
            if (!node.isMesh || !['WallPaint_Simple_Reflective_1', 'MeshFabric_B01_18cm', 'Aluminum_Brushed_5cm', 'Porte_trad', 'MeshFabric_B01_18cm_1'].includes(node.material?.name)) return;
            const map = node.material.map;
            state[node.material.name] = map ? {
              channel: map.channel, flipY: map.flipY, side: node.material.side,
              pixel: map.image?.getContext ? [...map.image.getContext('2d').getImageData(map.image.width / 2, map.image.height / 2, 1, 1).data] : null,
            } : null;
          });
          window.doorMaterials = state;
        });
        const [hoveredId, setHoveredId] = useState(null);`);
    if (id === pagePath) return pageModule;
    if (id === storePath) return `
      export * from '/src/data/sceneStore.js?reserve-door-original';
      export async function listObjectBank() { return []; }
      export async function saveScene(scene) { window.savedScene = JSON.parse(JSON.stringify(scene)); return scene; }
      export async function uploadSceneItemOptionImage(_scene, _target, file) {
        return new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(file); });
      }`;
  },
  configureServer(vite) {
    vite.middlewares.use('/__reserve-door-test__', (_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<div id="root"></div><script type="module" src="/src/__reserve-door-cover-page.jsx"></script>');
    });
    vite.middlewares.use('/__reserve-door.glb', (_req, res) => {
      res.setHeader('content-type', 'model/gltf-binary');
      res.end(glb);
    });
  },
}] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const openCovers = async () => {
    await page.getByRole('button', { name: /Configuration/ }).first().click();
    await page.getByRole('button', { name: /^Cloison/ }).click();
  };
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reserve-door-test__`);
  await openCovers();
  const door = page.locator('.wall-cover-row').filter({ hasText: 'Porte de réserve' });
  assert.match(await door.innerText(), /1,12 m × 2,5 m/);
  assert.match(await door.innerText(), /283,36 € HT/);
  await page.waitForFunction(() => window.doorMaterials?.finishes?.Menuiserie);
  const bare = await page.evaluate(() => window.doorMaterials);
  assert.notEqual(bare.finishes.Menuiserie, 'ffffff');
  assert.equal(bare.finishes.Plywood_A_50cm, bare.finishes.Menuiserie);
  assert.equal(bare.finishes.MeshFabric_B01_18cm_3, 'ffffff');
  assert.equal(bare.finishes.MeshFabric_B01_18cm_1, 'ffffff');
  assert.equal(bare.MeshFabric_B01_18cm_1, null, 'The inner surround has no cotton texture');
  assert.equal(bare.WallPaint_Simple_Reflective_1, null);
  assert.equal(bare.Porte_trad, null);
  const filename = 'door-art.svg';
  await door.locator('input[type=file]').setInputFiles({
    name: filename, mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="112" height="250"><rect width="112" height="250" fill="#fd0020"/></svg>'),
  });
  const artApplied = () => page.waitForFunction(() => {
    const m = window.doorMaterials;
    return m?.WallPaint_Simple_Reflective_1?.pixel?.[0] === 253 && m.WallPaint_Simple_Reflective_1.channel === 1
      && m.MeshFabric_B01_18cm?.pixel?.[0] === 253 && m.Aluminum_Brushed_5cm === null && m.planes === 0 && m.strips === 2;
  });
  await artApplied();
  await page.waitForFunction(() => window.savedScene?.options.wallCovers['reserve-door:test-reserve:test-door']?.previewName === 'door-art.svg');
  const [surface] = await page.evaluate(() => window.reconstructDoor());
  assert.deepEqual([surface.visibleWidth, surface.height, surface.previewName], [1.12, 2.5, filename]);
  await page.evaluate(() => sessionStorage.setItem('saved-door-scene', JSON.stringify(window.savedScene)));
  await page.reload();
  await openCovers();
  await artApplied();
  await door.locator('.wall-cover-toggle').click();
  await page.waitForFunction(() => window.doorMaterials?.WallPaint_Simple_Reflective_1?.channel !== 1);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reserve-door-test__?rear`);
  await openCovers();
  await page.waitForFunction(() => {
    const m = window.doorMaterials;
    return m?.Porte_trad?.pixel?.[0] === 253 && m.Porte_trad.channel === 1 && m.Porte_trad.side === 1
      && m.MeshFabric_B01_18cm_1?.pixel?.[0] === 253 && m.MeshFabric_B01_18cm_1.side === 0
      && m.WallPaint_Simple_Reflective_1?.channel !== 1 && m.MeshFabric_B01_18cm?.channel !== 1 && m.Aluminum_Brushed_5cm === null;
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__reserve-door-test__?rear&corner`);
  await openCovers();
  await page.waitForFunction(() => window.doorMaterials?.strips === 1);
  assert.equal((await page.evaluate(() => window.reconstructDoor(true)))[0].visibleWidth, 1.06);
  assert.deepEqual(errors, []);
  console.log('Reserve door banner: upload -> one print across face and surround, not hardware -> autosave/BAT -> reload -> removal -> rear-facing GLB exterior');
} finally {
  await browser?.close();
  await server.close();
}
