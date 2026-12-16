import { refreshReserveDoorCoverChild } from '../src/reserveDoorCover.js';
import { upgradeLegacySignatureArch } from '../src/signatureArchVariants.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
const source = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

function runtime() {
  const api = vm.createContext({ refreshReserveDoorCoverChild, isReserveSceneItem: (item) => /reserve|réserve/i.test(item.label || item.type), upgradeLegacySignatureArch,
    Layers: null, wallThickness: 0.06,
    isCeilingMountedItem: () => false, isHighSignageVisualItem: () => false, itemPlacementBoundsOverride: () => null,
    itemDefaultSize: (item) => item.dimensions.size, effectivePlacementRule: () => null,
    computeGroupSize: () => [2, 2.5, 1],
    findCatalogEntry: (entries, type) => entries.find((entry) => entry.type === type),
    isTelevisionItem: () => false, isLedRailEntry: () => false, hasOwn: Object.hasOwn,
    isLockedPlacementRule: () => false,
  });
  for (const name of ['inheritGroupChildDepth', 'rotatePoint', 'childrenBounds', 'itemGroupBounds', 'assetToCatalogEntry', 'hydrateSceneItemFromCatalog']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\n}\n', start) + 2), api);
  }
  return api;
}

test('manual group door flags and composition are not overwritten from standalone source assets', () => {
  const api = runtime();
  const door = { type: 'door', dimensions: { size: [1, 2.5, 0.25], depthLocked6cm: true } };
  const group = { type: 'reserve', dimensions: { isGroup: true, groupSize: [2.2, 2.5, 1], children: [{ ...door, id: 'door-child', dimensions: { ...door.dimensions, depthLocked6cm: false } }] } };
  const entry = api.assetToCatalogEntry(group, [door, group]);
  assert.equal(entry.children, group.dimensions.children);
  assert.equal(entry.children[0].dimensions.depthLocked6cm, false);
  const saved = { type: 'reserve', isGroup: true, children: group.dimensions.children };
  assert.equal(api.hydrateSceneItemFromCatalog(saved, [entry]).children[0].dimensions.depthLocked6cm, false);
  assert.equal(saved.children[0].dimensions.depthLocked6cm, false, 'Existing saved data is not mutated');
});

test('manual group bounds keep the original signed rotation convention and saved rear-depth setting', () => {
  const api = runtime();
  const wall = { type: 'wall', x: -0.5, z: 0.5, rotation: 0, dimensions: { size: [1, 2.5, 0.06] } };
  const front = { ...wall, x: 0.5 };
  const door = { type: 'door', x: 0.875, z: 0, rotation: -90, dimensions: { size: [1, 2.5, 0.25], depthLocked6cm: true } };
  const doorBounds = api.childrenBounds([door]);
  assert.ok(Math.abs(doorBounds.minX - 0.75) < 1e-9);
  assert.ok(Math.abs(doorBounds.maxX - 0.81) < 1e-9);
  const bounds = api.childrenBounds([wall, front, door]);
  assert.ok(Math.abs(bounds.minX + 1) < 1e-9);
  assert.ok(Math.abs(bounds.maxX - 1) < 1e-9);
  assert.equal(bounds.width, 2);
  const mirrored = api.childrenBounds([wall, front, { ...door, x: -0.875, rotation: 90 }]);
  assert.ok(Math.abs(mirrored.minX + 1) < 1e-9);
  assert.ok(Math.abs(mirrored.maxX - 1) < 1e-9);
});

test('missing group depth settings inherit from the source and survive saved-scene hydration',()=>{
 const api=runtime();
 const door={type:'door',dimensions:{size:[1,2.5,.25],depthLocked6cm:true}};
 const child={type:'door',id:'door-child',x:-.93,z:-.51,rotation:-90,dimensions:{size:[1,2.5,.25]}};
 const group={type:'reserve',dimensions:{isGroup:true,groupSize:[2,2.5,1],children:[child]}};
 const entry=api.assetToCatalogEntry(group,[door,group]);
 assert.equal(entry.children[0].dimensions.depthLocked6cm,true);
 const hydrated=api.hydrateSceneItemFromCatalog({type:'reserve',isGroup:true,children:[child]},[entry]);
 assert.equal(hydrated.children[0].dimensions.depthLocked6cm,true);
 assert.equal(child.dimensions.depthLocked6cm,undefined);
 const explicitFalse={...child,dimensions:{...child.dimensions,depthLocked6cm:false}};
 assert.equal(api.hydrateSceneItemFromCatalog({type:'reserve',isGroup:true,children:[explicitFalse]},[entry]).children[0].dimensions.depthLocked6cm,false);
});
