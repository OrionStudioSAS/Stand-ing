import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { orientReserveMeterFront } from '../src/electricalClearance.js';
import { projectDoorFabricUV, reservePartitionDoorEnds, whitenTradePanelEdges } from '../src/tradePanelFinish.js';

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

test('only the partition ends that meet the door get cotton in the nine catalog reserves', () => {
  for (const [, label, placement, rows] of catalog) {
    const children = rows.map(([label, x, z, rotation, size, door]) => ({
      label, x, z, rotation, size, dimensions: { wallCoverFrameBounds: door
        ? { minX: -.5, maxX: .5, minZ: .058895, maxZ: .118895 } : null },
    }));
    const doors = children.filter(child => child.label === 'Porte');
    const ends = children.filter(child => child.label === 'Cloison')
      .flatMap(child => reservePartitionDoorEnds(child, child.size[0], doors));
    assert.equal(ends.length, placement === 'back-center' ? 2 : 1, label);
  }
  const cotton = new MeshStandardMaterial({ color: '#555555', map: new Texture() });
  const broad = new MeshStandardMaterial({ color: '#888888' });
  for (const end of [-1, 1]) {
    const mesh = new Mesh(new BoxGeometry(1, 2.5, .06), broad);
    whitenTradePanelEdges(new Group().add(mesh), material => material === broad, [end], cotton);
    assert.equal(mesh.material[2], cotton);
    const cottonGroup = mesh.geometry.groups.find(group => group.materialIndex === 2);
    assert.equal(cottonGroup.count, 6);
    const index = mesh.geometry.getIndex(), positions = mesh.geometry.getAttribute('position');
    for (let i = cottonGroup.start; i < cottonGroup.start + cottonGroup.count; i += 1) {
      assert.equal(positions.getX(index.getX(i)), end * .5);
    }
    assert.equal(mesh.geometry.groups.filter(group => group.materialIndex === 1).reduce((sum, group) => sum + group.count, 0), 18);
  }
});

test('reserve partition cores are white on both sides, with cotton only on the door-side edge', () => {
  const nativeFinish = new MeshStandardMaterial({ color: '#555555', map: new Texture() });
  const cotton = new MeshStandardMaterial({ color: '#777777' });
  const mesh = new Mesh(new BoxGeometry(1, 2.5, .06), nativeFinish);
  whitenTradePanelEdges(new Group().add(mesh), material => material === nativeFinish, [1], cotton, true);
  const counts = mesh.geometry.groups.reduce((counts, group) => {
    counts[group.materialIndex] += group.count;
    return counts;
  }, [0, 0, 0]);
  assert.deepEqual(counts, [0, 30, 6]);
  assert.equal(mesh.material[1].color.getHexString(), 'ffffff');
  assert.equal(mesh.material[2], cotton);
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

test('cotton on each door-side edge uses upright, metre-scale UVs instead of the full face texture', () => {
  for (const end of [-1, 1]) for (const flipY of [false, true]) {
    const original = new BoxGeometry(1, 2.5, .06);
    const nativeFinish = new MeshStandardMaterial();
    const texture = new Texture();
    texture.flipY = flipY;
    const cotton = new MeshStandardMaterial({ map: texture });
    const mesh = new Mesh(original, nativeFinish);
    mesh.position.y = 1.25;
    whitenTradePanelEdges(new Group().add(mesh), () => true, [end], cotton, true);
    const uv = mesh.geometry.getAttribute('uv');
    const edge = mesh.geometry.groups.find(group => group.materialIndex === 2);
    const xs = [], ys = [];
    for (let i = edge.start; i < edge.start + edge.count; i++) {
      xs.push(uv.getX(i)); ys.push(uv.getY(i));
      const y = mesh.geometry.getAttribute('position').getY(i) + 1.25;
      assert.equal(uv.getY(i), flipY ? y / 2.5 : 1 - y / 2.5);
    }
    assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - .06) < 1e-6);
    assert.equal(Math.max(...ys) - Math.min(...ys), 1);
    assert.ok(original.index, 'The shared model retains its original geometry');
  }
});
