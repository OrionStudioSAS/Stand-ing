import assert from 'node:assert/strict';
import test from 'node:test';
import { BackSide, BufferGeometry, FrontSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { projectReserveDoorCoverTexture, isReserveDoorCoverMaterial, refreshReserveDoorCoverChild,
  reserveDoorCoverSurfaces, reserveDoorCoverType, reserveDoorOutsideSide, reserveDoorWithCover } from '../src/reserveDoorCover.js';
import { wallCoverQuote } from '../src/wallCoverPricing.js';

const door = { id: 'door', type: reserveDoorCoverType, x: .5, z: 1, rotation: 90 };
const reserve = { id: 'reserve-1', x: 2, z: -1, rotation: 90, children: [door, { id: 'wall', type: 'partition' }] };

test('only the V2 door gets a printable surface with the required wall overlaps', () => {
  const [surface, ...other] = reserveDoorCoverSurfaces([reserve]);
  assert.equal(other.length, 0);
  assert.deepEqual([surface.visibleWidth, surface.height], [1.12, 2.5]);
  assert.equal(surface.sourceWall, undefined);
  assert.ok(Math.abs(surface.position[0] - 3) < 1e-10);
  assert.ok(Math.abs(surface.position[2] + 1.5) < 1e-10);
  assert.equal(wallCoverQuote([surface], 0, 253).total, 283.36);
  assert.equal(wallCoverQuote([surface], 2, 288).total, 0);
  const cover = { enabled: true, previewUrl: 'art.png' };
  assert.equal(reserveDoorWithCover(door, reserve, { reserve: cover }), door);
  assert.deepEqual(reserveDoorWithCover(door, reserve, { [surface.id]: cover }).reserveDoorCover, {
    ...cover, side: 1, overlap: { left: .06, right: .06 }, size: { width: 1.12, height: 2.5 },
  });
  for (const [id, left, right] of [['back-left', .06, 0], ['back-right', 0, .06]]) {
    const corner = { ...reserve, placementRule: { id } };
    assert.equal(reserveDoorCoverSurfaces([corner])[0].width, 1.06);
    assert.deepEqual(reserveDoorWithCover(door, corner, { [surface.id]: cover }).reserveDoorCover.overlap, { left, right });
  }
  assert.equal(reserveDoorWithCover(door, reserve, { [surface.id]: { ...cover, enabled: false } }), door);
  assert.equal(reserveDoorWithCover(door, { ...reserve, id: 'reserve-2' }, { [surface.id]: cover }), door);
});

test('older saved reserve snapshots update only the matching door', () => {
  const old = { id: door.id, type: 'asset-porte-trad-old', options: { custom: true }, dimensions: { depthLocked6cm: false } };
  const latest = { ...door, modelUrl: '/v2.glb', dimensions: { depthLocked6cm: true } };
  const restored = refreshReserveDoorCoverChild(old, [latest]);
  assert.equal(restored.modelUrl, '/v2.glb');
  assert.equal(restored.options.custom, true);
  assert.equal(restored.dimensions.depthLocked6cm, false);
  assert.equal(refreshReserveDoorCoverChild(old, [{ ...latest, id: 'other' }]), old);
});

test('projects one print over the door face and its surround without repainting the hardware', () => {
  const texture = new Texture();
  const makePanel = (name, minX, maxX, maxY) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([minX, 0, 0, maxX, 0, 0, maxX, maxY, 0, minX, maxY, 0], 3));
    return new Mesh(geometry, new MeshStandardMaterial({ name, map: texture }));
  };
  const door = makePanel('WallPaint_Simple_Reflective_1', .135, .855, 2);
  const surround = makePanel('MeshFabric_B01_18cm', 0, 1, 2.5);
  const trim = makePanel('MeshFabric_B01_18cm_3', 0, 1, 2.5);
  const geometry = door.geometry;
  const group = new Group().add(door, surround, trim);
  projectReserveDoorCoverTexture(group, texture);
  assert.notEqual(door.material.map, texture);
  assert.equal(door.material.map, surround.material.map, 'Both use the same print');
  assert.equal(trim.material.map, texture);
  assert.equal(isReserveDoorCoverMaterial('WallPaint_Simple_Reflective_10'), false);
  assert.equal(isReserveDoorCoverMaterial('MeshFabric_B01_18cm_3'), false);
  assert.equal(door.material.map.channel, 1);
  assert.equal(door.material.map.flipY, false);
  assert.equal(geometry.hasAttribute('uv1'), false);
  assert.deepEqual([...surround.geometry.getAttribute('uv1').array], [0, 1, 1, 1, 1, 0, 0, 0]);
  assert.deepEqual([...door.geometry.getAttribute('uv1').array].map((n) => Math.round(n * 1000)), [135, 1000, 855, 1000, 855, 200, 135, 200]);
});

test('selects the exterior even when the GLB points toward the center of the reserve', () => {
  const opening = { x: 0, z: 0, rotation: 0, dimensions: { wallCoverFrameBounds: { minZ: .059, maxZ: .119 } } };
  const behind = { minX: -.5, maxX: .5, minZ: -1, maxZ: 0 };
  const ahead = { minX: -.5, maxX: .5, minZ: 0, maxZ: 1 };
  assert.equal(reserveDoorOutsideSide(opening, behind), 1);
  assert.equal(reserveDoorOutsideSide(opening, ahead), -1);
  assert.equal(reserveDoorOutsideSide({ ...opening, rotation: 180 }, behind), -1);
  assert.equal(reserveDoorOutsideSide({ ...opening, rotation: 90 }, { minX: 0, maxX: 1, minZ: -.5, maxZ: .5 }), -1);
});

test('maps the exterior reverse materials with readable UVs and leaves the inside unchanged', () => {
  const texture = new Texture();
  const panel = (name) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 2.5, 0, 0, 2.5, 0], 3));
    return new Mesh(geometry, new MeshStandardMaterial({ name, map: texture }));
  };
  const inner = panel('WallPaint_Simple_Reflective_1');
  const oppositeLeaf = panel('Porte_trad');
  const oppositeSurround = panel('MeshFabric_B01_18cm_1');
  const group = new Group().add(inner, oppositeLeaf, oppositeSurround);
  projectReserveDoorCoverTexture(group, texture, -1);
  assert.equal(inner.material.map, texture);
  assert.notEqual(oppositeLeaf.material.map, texture);
  assert.equal(oppositeLeaf.material.side, BackSide);
  assert.equal(oppositeSurround.material.side, FrontSide);
  assert.deepEqual([...oppositeLeaf.geometry.getAttribute('uv1').array], [1, 1, 0, 1, 0, 0, 1, 0]);
});

test('a corner overlap follows the exterior viewer, even on the reverse GLB face', () => {
  for (const side of [1, -1]) {
    const texture = new Texture();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 2.5, 0], 3));
    const panel = new Mesh(geometry, new MeshStandardMaterial({
      name: side === 1 ? 'MeshFabric_B01_18cm' : 'MeshFabric_B01_18cm_1', map: texture,
    }));
    const group = new Group().add(panel);
    projectReserveDoorCoverTexture(group, texture, side, { left: 0, right: .06 });
    assert.equal(group.children.length, 2);
    const strip = group.children[1];
    const positions = strip.geometry.getAttribute('position');
    assert.ok(Math.abs((positions.getX(1) - positions.getX(0)) - .06) < 1e-6);
    assert.equal(side === 1 ? positions.getX(0) : positions.getX(1), side === 1 ? 1 : 0);
    const stripUv = strip.geometry.getAttribute('uv1');
    const doorUv = panel.geometry.getAttribute('uv1');
    assert.equal(stripUv.getX(side === 1 ? 0 : 1), doorUv.getX(side === 1 ? 1 : 0));
    assert.equal(stripUv.getX(side === 1 ? 1 : 0), 1);
  }
});
