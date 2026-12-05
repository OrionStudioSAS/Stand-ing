import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { orientReserveMeterFront } from '../src/electricalClearance.js';
import { projectDoorFabricUV, whitenTradePanelEdges } from '../src/tradePanelFinish.js';

const catalog = JSON.parse(readFileSync(new URL('./fixtures/reserve-structure-catalog.json', import.meta.url), 'utf8'));

test('meters face the interior of all catalog reserve layouts; other objects stay untouched', () => {
  for (const [type, label, _placement, rows] of catalog) {
    const children = rows.map(([label, x, z, rotation, size, door]) => ({
      label, x, z, rotation, dimensions: { size, ...(door ? { depthLocked6cm: true,
        wallCoverFrameBounds: { minX: -.5, maxX: .5, minZ: .058895, maxZ: .118895 } } : {}) },
    }));
    const group = { type, label, isGroup: true, children };
    const meter = children.find(child => child.label === 'Coffret Electrique');
    const corrected = orientReserveMeterFront(group);
    assert.ok(meter, label);
    const fixed = corrected.children[children.indexOf(meter)];
    assert.equal(((fixed.rotation - meter.rotation) % 360 + 360) % 360, 180, label);
    assert.equal(fixed.x, meter.x);
    assert.equal(fixed.z, meter.z);
    assert.equal(orientReserveMeterFront(corrected), corrected);
    assert.ok(children.every((child, i) => child === meter || corrected.children[i] === child));
  }
});

test('the large faces keep their texture while the cut edges are white', () => {
  const original = new BoxGeometry(1, 2.5, .06);
  const paint = new MeshStandardMaterial({ color: '#222222', map: new Texture() });
  const mesh = new Mesh(original, paint);
  whitenTradePanelEdges(new Group().add(mesh), material => material === paint);
  assert.notEqual(mesh.geometry, original);
  assert.equal(mesh.material[0], paint);
  assert.equal(mesh.material[1].color.getHexString(), 'ffffff');
  assert.equal(mesh.material[1].map, null);
  assert.deepEqual(mesh.geometry.groups.map(group => [group.materialIndex, group.count]), [[1, 24], [0, 12]]);
});

test('the door fabric uses a metric projection without modifying the source geometry or a printed face', () => {
  const original = new BoxGeometry(1, 2.5, .06);
  const fabric = new Texture();
  const door = new Mesh(original, new MeshStandardMaterial({ map: fabric }));
  door.position.y = 1.25;
  const artwork = new Mesh(original, new MeshStandardMaterial({ map: new Texture() }));
  projectDoorFabricUV(new Group().add(door, artwork), fabric);
  assert.notEqual(door.geometry, original);
  assert.equal(artwork.geometry, original);
  const positions = door.geometry.getAttribute('position');
  const uv = door.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) {
    assert.equal(uv.getX(i), positions.getX(i) + .5);
    assert.equal(uv.getY(i), .5 - positions.getY(i) / 2.5);
  }
});
