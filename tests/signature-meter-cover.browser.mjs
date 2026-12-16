import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const appId = resolve('src/__meter-cover-app.jsx');
const pageId = resolve('src/__meter-cover-page.jsx');
const storeId = resolve('src/data/sceneStore.js');
const source = await readFile('src/App.jsx', 'utf8');
const assets = ['Blanc', 'Noir'].map((finish) => ({ id: finish, type: `asset-cache-compteur-${finish.toLowerCase()}`, label: `Cache Compteur ${finish} 500x500x750ht`,
  model_url: `/__meter-${finish}.obj`, is_active: true, dimensions: { packs: ['Signature'], color: finish === 'Blanc' ? '#ffffff' : '#111111', size: [0.53,0.75,0.5], sizeSource: 'manual', packPricing: { signature: { price: 95, reference: `CACHE-${finish}` } } } }));
const partition = { type: 'cloison-test', label: 'Cloison', modelSize: [1, 2.5, .06], x: 0, y: 0, z: 0, rotation: 0 };
const bins = { id: 'included-bin', type: 'corbeille-test', label: 'Corbeille', included: true, modelSize: [.26, .4, .26], x: 1.25, y: 0, z: .7, rotation: 0 };
const reserve = { type: 'reserve-optional-1m2', label: 'Réserve 1m² arrière gauche', is_active: true,
  dimensions: { packs: ['Signature', 'Équipé'], isReserve: true, isGroup: true, groupSize: [1, 2.5, 1],
    placementRule: { id: 'back-left', locked: true },
    children: [{ ...partition, z: -.5 }, { ...partition, z: .5 }, { ...partition, x: .5, rotation: 90 }, { ...partition, x: -.5, rotation: 90 }],
  } };
assets.push(reserve);
const reserveRule = { options: [{ type: reserve.type, label: reserve.label, price: 125 }] };
const centralReserve = { ...reserve, type: 'reserve-central-1m2', label: 'Réserve 1m² centre arrière',
  dimensions: { ...reserve.dimensions, placementRule: { id: 'back-center', locked: true },
    children: [...reserve.dimensions.children.slice(2), { ...partition, z: .5, modelUrl: '/__meter-Blanc.obj' }],
  },
};
assets.push(centralReserve);
const original = { id: 'meter-cover-test', offer:'Signature', salon:'SITL test', project_name:'Cache compteur',
  client_status:'draft', dimensions:{ width:4, depth:3 }, layout:'back', items:[bins], options:{ledRailsEnabled:false}, source_payload:{reserveRules:{'signature-none':reserveRule}} };
const equipped = { ...original, offer: 'Équipé', dimensions: { width: 3.5, depth: 3 }, source_payload: { reserveRules: { small: reserveRule } } };
const equippedCentral = { ...equipped, dimensions: { width: 5, depth: 3 },
  source_payload: { reserveRules: { medium: { includedType: centralReserve.type } } } };
const harness = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfiguratorApp, PresetSceneEditor, sceneAllAdminItems, sceneAdminCatalog } from '/src/__meter-cover-app.jsx';
const original = ${JSON.stringify(original)}, assets = ${JSON.stringify(assets)}, equipped = ${JSON.stringify(equipped)}, equippedCentral = ${JSON.stringify(equippedCentral)};
const salon = { name:'SITL test' }, offer = { name:'Signature' }, preset = { id:'meter-pack', base_config:{} };
const rememberDraft = (_id, draft) => { window.lastDraft = draft; };
window.rebuildForBat = (scene) => sceneAllAdminItems(scene, sceneAdminCatalog(assets, scene));
localStorage.setItem('standing-config-intro:meter-cover-test', 'started');
localStorage.setItem('standing-config-tutorial:meter-cover-test', 'done');
function Test() {
  const [scene,setScene] = useState(original), [revision,setRevision] = useState(0), [readOnly,setReadOnly] = useState(false), [pack,setPack] = useState(false);
  return <><div style={{position:'fixed',left:0,bottom:0,zIndex:9999}}>
    <button onClick={() => { setScene(JSON.parse(JSON.stringify(window.savedScene))); setRevision((n)=>n+1); }}>Reouvrir</button>
    {['left','right','back','u'].map((layout) => <button key={layout} onClick={() => { setScene({...original, options:window.savedScene?.options || original.options, layout}); setRevision((n)=>n+1); }}>{layout}</button>)}
    <button onClick={() => { setScene({...original, dimensions:{width:5,depth:3}}); setRevision((n)=>n+1); }}>15 m2</button>
    <button onClick={() => { window.savedScene = null; setScene(equipped); setRevision((n)=>n+1); }}>Équipé 10.5 m2</button>
    <button onClick={() => { window.savedScene = null; setScene(equippedCentral); setRevision((n)=>n+1); }}>Équipé centre arrière</button>
    <button onClick={() => setReadOnly((value)=>!value)}>Lecture seule</button>
    <button onClick={() => setPack(true)}>Apercu pack</button>
  </div>{pack ? <PresetSceneEditor salon={salon} offer={offer} preset={preset} assets={assets} initialDraft={{dimensions:original.dimensions,layout:'u',items:[],options:{signatureMeterCoverType:assets[1].type}}} onDraftChange={rememberDraft} />
    : <ConfiguratorApp key={revision} initialScene={scene} isAdminViewer forceReadOnly={readOnly} />}</>;
}
createRoot(document.getElementById('root')).render(<Test />);
`;
const probe = `
  useFrame(({scene,camera,gl}) => {
    window.renderedMeterModels = [];
    scene.traverse((node) => { if (/^Meter(Blanc|Noir)$/.test(node.name)) window.renderedMeterModels.push(node.name); });
    const reserve = items.find(item => item.type === 'reserve-central-1m2');
    if (reserve) {
      const rect = gl.domElement.getBoundingClientRect();
      window.reserveDragPoints = [0, .45].map(dx => {
        const p = new Vector3(reserve.x + dx + cameraPivot[0], .38, reserve.z + .75 + cameraPivot[2]).project(camera);
        return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 };
      });
    } else window.reserveDragPoints = null;
    const item = items.find((candidate) => candidate.autoMeterCover);
    if (!item) { window.meterPoint = null; return; }
    const point = new Vector3(item.x+cameraPivot[0],0.375,item.z+cameraPivot[2]).project(camera);
    const rect = gl.domElement.getBoundingClientRect();
    window.meterPoint = {x:rect.left+(point.x+1)*rect.width/2,y:rect.top+(1-point.y)*rect.height/2};
  });
`;
const obj = (finish) => `o Meter${finish}
v -0.265 0 -0.25
v 0.265 0 -0.25
v 0.265 0.75 -0.25
v -0.265 0.75 -0.25
v -0.265 0 0.25
v 0.265 0 0.25
v 0.265 0.75 0.25
v -0.265 0.75 0.25
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 4 3 7 8
f 1 4 8 5
f 2 6 7 3
`;
const server = await createServer({ server:{host:'127.0.0.1',port:0},logLevel:'error',plugins:[{
  name:'signature-meter-cover-test',
  resolveId(id) { if(id==='/src/__meter-cover-app.jsx') return appId; if(id==='/src/__meter-cover-page.jsx') return pageId; },
  load(id) {
    if(id===appId) return source.replace("createRoot(document.getElementById('root')).render(<App />);",'export {ConfiguratorApp,PresetSceneEditor,sceneAllAdminItems,sceneAdminCatalog};')
      .replace('  const estimatedTotal = scenePricing.total;', '  window.meterItems=visibleSceneItems.filter((item)=>item.autoMeterCover); window.reserveItems=visibleSceneItems.filter((item)=>item.autoReserve); window.binItem=visibleSceneItems.find(item=>item.id==="included-bin"); window.meterPricing=scenePricing;\n  const estimatedTotal = scenePricing.total;')
      .replace('  const dragFromPointer = (event) => {', `${probe}\n  const dragFromPointer = (event) => {`)
      .replace('  const presetTextureLoad = useSceneTexturePreload(', '  window.previewMeterItems=previewItems.filter((item)=>item.autoMeterCover);\n  const presetTextureLoad = useSceneTexturePreload(');
    if(id===pageId) return harness;
    if(id===storeId) return `export * from '/src/data/sceneStore.js?meter-original';
      export async function listObjectBank(){return ${JSON.stringify(assets)};}
      export async function saveScene(scene){window.savedScene=JSON.parse(JSON.stringify(scene));return scene;}`;
  },
  configureServer(vite) { vite.middlewares.use((req,res,next)=>{
    if(req.url==='/__meter-cover-test__') { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><div id="root"></div><script type="module" src="/src/__meter-cover-page.jsx"></script>'); }
    else if(req.url==='/__meter-Blanc.obj'||req.url==='/__meter-Noir.obj') { res.setHeader('Content-Type','text/plain'); res.end(obj(req.url.includes('Blanc')?'Blanc':'Noir')); }
    else next();
  }); },
}]});
let browser;
try {
  await server.listen(); browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[]; page.on('pageerror',(error)=>{ errors.push(error.message); console.error(error); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__meter-cover-test__`);
  await page.waitForFunction(()=>window.meterItems?.length===1&&window.renderedMeterModels?.includes('MeterBlanc')&&window.meterPoint);
  const clickCover = async () => { const point=await page.evaluate(()=>window.meterPoint); await page.mouse.click(point.x,point.y); };
  const modal=page.locator('.item-config-modal');
  // The scene entrance rotates the camera; retry the projected click until it settles.
  for (let attempt = 0; attempt < 10 && !await modal.isVisible(); attempt++) {
    await clickCover();
    await modal.waitFor({ timeout: 500 }).catch(() => {});
  }
  assert.ok(await modal.isVisible(), 'The rendered meter cover opens its color choices');
  await modal.getByRole('button',{name:/^Noir/}).click();
  assert.match(await modal.locator('.item-config-heading-main').innerText(), /2 coloris/);
  assert.match(await modal.locator('.item-config-footer-total').innerText(),/0\s*€/);
  await modal.screenshot({path:'/tmp/standing-meter-cover-picker.png'});
  await modal.getByRole('button',{name:'Appliquer',exact:true}).click();
  await page.waitForFunction(()=>window.savedScene?.options.signatureMeterCoverType==='asset-cache-compteur-noir'&&window.renderedMeterModels?.includes('MeterNoir'));
  const saved=await page.evaluate(()=>({scene:window.savedScene,items:window.meterItems,pricing:window.meterPricing,bat:window.rebuildForBat(window.savedScene)}));
  assert.equal(saved.items.length,1); assert.equal(saved.items[0].type,assets[1].type);
  assert.equal(saved.scene.items.filter((item)=>item.autoMeterCover).length,0,'Derived objects must not be saved as duplicate manual objects');
  assert.equal(saved.pricing.lines.filter((line)=>line.type===assets[1].type).length,0,'The included cache compteur is not charged');
  assert.equal(saved.pricing.grossTotal,0,'The cover does not consume the Signature accessories allowance');
  assert.equal(saved.pricing.baseUsage.find((row)=>row.type===assets[1].type).quantity,1);
  assert.equal(saved.bat.find((item)=>item.autoMeterCover).type,assets[1].type);
  await page.getByRole('button',{name:'Reouvrir',exact:true}).click();
  await page.waitForFunction(()=>window.meterItems?.length===1&&window.meterItems[0].type==='asset-cache-compteur-noir');
  for(const [layout,x] of [['left',-1.65],['right',1.65],['back',0],['u',0]]) {
    await page.getByRole('button',{name:layout,exact:true}).click();
    await page.waitForFunction((x)=>window.meterItems?.length===1&&Math.abs(window.meterItems[0].x-x)<1e-8&&Math.abs(window.meterItems[0].z+1.165)<1e-8,x);
    assert.equal(await page.evaluate(()=>window.meterItems[0].type),assets[1].type);
  }
  const checkReserveSwitch = async (restoredType) => {
    await page.getByRole('button', { name: /^Réserve/ }).click();
    const meterChoice = page.locator('.reserve-choice-card').filter({ hasText: 'Cache compteur' });
    assert.match(await meterChoice.innerText(), /Inclus/);
    assert.equal(await page.locator('.reserve-choice-card').count(), 2);
    await page.locator('.reserve-choice-card').filter({ hasText: /Réserve\s+1 m²/ }).click();
    await page.waitForFunction(type => window.reserveItems?.[0]?.type === type && window.meterItems?.length === 0
      && window.savedScene?.options.reserveOptionType === type, reserve.type);
    const bat = () => page.evaluate(() => window.rebuildForBat(window.savedScene).filter(item => item.autoMeterCover || item.autoReserve).map(item => item.type));
    assert.deepEqual(await bat(), [reserve.type]);
    const parkedBin = await page.evaluate(() => ({
      scene: window.binItem,
      bat: window.rebuildForBat(window.savedScene).find(item => item.id === 'included-bin'),
    }));
    assert.equal(parkedBin.scene.options?.reserveContent, true, 'The included bin is moved into the reserve');
    assert.equal(parkedBin.scene.x, parkedBin.bat.x);
    assert.equal(parkedBin.scene.z, parkedBin.bat.z);
    await meterChoice.click();
    await page.waitForFunction(type => window.reserveItems?.length === 0 && window.meterItems?.[0]?.type === type
      && window.savedScene?.options.reserveOptionType === '', restoredType);
    assert.deepEqual(await bat(), [restoredType]);
    assert.equal(await page.evaluate(() => window.binItem.x), bins.x, 'Removing the reserve restores the original bin position');
  };
  await checkReserveSwitch(assets[1].type);
  await page.getByRole('button',{name:'Lecture seule',exact:true}).click();
  await clickCover(); assert.equal(await modal.count(),0,'Read-only scenes cannot change variants');
  await page.getByRole('button',{name:'Lecture seule',exact:true}).click();
  await page.getByRole('button',{name:'15 m2',exact:true}).click();
  await page.waitForFunction(()=>window.meterItems?.length===0);
  await page.getByRole('button',{name:'Équipé 10.5 m2',exact:true}).click();
  await page.waitForFunction(() => window.meterItems?.[0]?.type === 'asset-cache-compteur-blanc');
  await checkReserveSwitch(assets[0].type);
  await page.getByRole('button', { name: 'Équipé centre arrière' }).click();
  await page.waitForFunction(() => window.reserveDragPoints && window.binItem?.options?.reserveContentId === window.reserveItems?.[0]?.id
    && window.renderedMeterModels?.includes('MeterBlanc'));
  const originalPose = await page.evaluate(() => ({ x: window.reserveItems[0].x, z: window.reserveItems[0].z }));
  await page.waitForTimeout(900); // Let the configurator entrance animation finish before aiming at the reserve.
  const [start, end] = await page.evaluate(() => window.reserveDragPoints);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 14 });
  await page.mouse.up();
  await page.waitForFunction(x => window.savedScene?.options?.reserveItemOverrides?.['auto-reserve-medium']?.x > x + .2, originalPose.x);
  const moved = await page.evaluate(() => window.reserveItems[0]);
  assert.equal(moved.z, originalPose.z);
  await page.getByRole('button', { name: 'Reouvrir', exact: true }).click();
  await page.waitForFunction(x => Math.abs(window.reserveItems?.[0]?.x - x) < .001, moved.x);
  await page.getByRole('button',{name:'Apercu pack',exact:true}).click();
  await page.waitForFunction(()=>window.previewMeterItems?.length===1&&window.previewMeterItems[0].type==='asset-cache-compteur-noir');
  assert.equal(await page.evaluate(()=>window.lastDraft.options.signatureMeterCoverType),assets[1].type);
  await page.getByRole('button', { name: 'Réserves', exact: true }).click();
  const smallBand = page.locator('.preset-rule-card').filter({ hasText: 'Moins de 15 m²' });
  await smallBand.getByRole('button', { name: 'Ajouter une option' }).click();
  await smallBand.locator('select').selectOption(reserve.type);
  await smallBand.getByRole('spinbutton', { name: 'Supplément HT' }).fill('125');
  await page.waitForFunction(type => window.lastDraft?.reserveRules?.['signature-none']?.options[0]?.type === type
    && window.lastDraft.reserveRules['signature-none'].options[0].price === '125', reserve.type);
  assert.deepEqual(errors,[]);
  console.log('Signature meter cover: actual object click, white/black model swap, included price, autosave/reopen, four layouts, 15m2 boundary, read-only mode, BAT and preset preview OK');
} finally { await browser?.close(); await server.close(); }
