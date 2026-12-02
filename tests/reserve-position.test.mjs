import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeReserveSides, mirrorReserveChildren, moveReserveDoor, placeReserveOnBackWall, reserveClosedSides, reserveDoorSlots, reserveInterior,
  reserveStructureBounds, standInnerBounds,
} from '../src/reserveConfigurator.js';

// Geometry copied from the catalogue group "Réserve 2m² arrière gauche" (object_bank): two front partitions,
// the door on the right, the left side leaning on the stand wall.
const wall = { type: 'asset-cloison-trad-1000', label: 'Cloison Trad 1000x2500mm Ht', modelUrl: '/cloison-1000.glb', modelSize: [1, 2.5, 0.06], dimensions: { size: [1, 2.5, 0.06] } };
const reserve = [
  { ...wall, id: 'wall-1', x: 0, z: 0, rotation: 0 },
  { id: 'door', type: 'asset-porte-trad-gauche-poignee-gauche', label: 'Porte Trad Gauche 1000x2500mm Ht + PoignéE Gauche', x: 0.56, z: -0.528, rotation: -90, modelSize: [1, 2.5, 0.25], dimensions: { size: [1, 2.5, 0.25] } },
  { ...wall, id: 'wall-2', x: -1, z: 0, rotation: 0 },
  { id: 'shelves', type: 'asset-bloc-3-etageres', label: 'Bloc 3 Etageres + Multiprise', x: -1.32, z: -0.515, rotation: 90, modelSize: [0.95, 1.84, 0.33], dimensions: { size: [0.95, 1.84, 0.33] } },
];
const catalogue = [
  { type: 'asset-cloison-trad-500', label: 'Cloison Trad 500x2500mm Ht', model_url: '/cloison-500.glb', is_active: true, dimensions: { size: [0.5, 2.5, 0.06] } },
  { type: 'asset-cloison-trad-250', label: 'Cloison Trad 250x2500mm Ht', model_url: '/cloison-250.glb', is_active: true, dimensions: { size: [0.25, 2.5, 0.06] } },
];
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.011, `${message}: ${actual} ≠ ${expected}`);
const stand = (layout, width = 6, depth = 3) => ({ width, depth, layout });
const added = (children) => children.filter((child) => child.generatedPartition);

test('a reserve leaning on the stand wall keeps its authored partitions', () => {
  const placed = placeReserveOnBackWall(reserve, { stand: stand('left'), corner: 'left' });
  assert.equal(placed.added.length, 0);
  assert.deepEqual(placed.children, reserve);
  near(placed.gaps.left, 0, 'Against the left wall');
  assert.equal(placed.fits, true);
});

test('moved away from the wall, the open side gets a partition inside the front partition end', () => {
  const corner = placeReserveOnBackWall(reserve, { stand: stand('left'), corner: 'left' });
  const placed = placeReserveOnBackWall(reserve, { stand: stand('left'), x: corner.x + 0.5 });
  near(placed.gaps.left, 0.5, 'Gap to the left wall');
  const [side] = added(placed.children);
  assert.equal(added(placed.children).length, 1);
  assert.deepEqual(placed.added, [{ side: 'left', length: 1, pieces: 1 }]);
  assert.equal(side.type, wall.type, 'Built from the reserve’s own partition model');
  assert.equal(side.rotation, 90);
  near(side.x, -1.47, 'Outer face flush with the front partitions');
  near(side.z, -0.528, 'From the back wall to the inner face of the front partitions');
  const interior = reserveInterior(placed.children);
  assert.equal(interior.sides.left, true);
  near(interior.width, 1.88, 'The new partition takes 6 cm inside');
  const shelves = placed.children.find((child) => child.id === 'shelves');
  near(shelves.x, -1.275, 'The shelves standing there move inwards');
  assert.ok(reserveDoorSlots(placed.children).some((slot) => slot.child.generatedPartition), 'The added partition can take the door');
  near(reserveStructureBounds(placed.children).minX, -1.5, 'The outline does not change');
});

test('closing is idempotent and restores what it moved', () => {
  const once = closeReserveSides(reserve, { x: 0 });
  const twice = closeReserveSides(once.children, { x: 0 });
  assert.deepEqual(twice.children, once.children);
  // Back against the left wall (inner face at -2,94 m), the partition goes and the shelves return.
  const back = closeReserveSides(once.children, { x: -1.44, stand: stand('left') });
  assert.equal(back.added.length, 0);
  assert.deepEqual(back.children, reserve);
});

test('along a side wall the reserve is closed past the door panel, with 1 m modules', () => {
  const turned = mirrorReserveChildren(reserve, 'left', []);
  const placed = placeReserveOnBackWall(turned, { stand: stand('left', 6, 6), x: 0 });
  assert.deepEqual(placed.added, [{ side: 'left', length: 2, pieces: 2 }]);
  added(placed.children).forEach((child) => near(child.x, -1.058, 'Outside the door panel end'));
});

test('odd lengths use the catalogue modules of the same height', () => {
  // Own back partition: the open left side runs 1,50 m from its inner face to the front partitions.
  const deep = [
    { ...wall, id: 'front-1', x: -0.5, z: 0, rotation: 0 },
    { ...wall, id: 'front-2', x: 0.5, z: 0, rotation: 0 },
    { ...wall, id: 'back', x: 0, z: -1.56, rotation: 0 },
    { ...wall, id: 'right-1', x: 0.97, z: -0.53, rotation: 90 },
    { ...wall, id: 'right-2', x: 0.97, z: -1.03, rotation: 90 },
  ];
  const result = closeReserveSides(deep, { x: 0 }, catalogue);
  assert.deepEqual(added(result.children).map((child) => [child.type, child.modelSize[0], child.modelUrl]), [
    ['asset-cloison-trad-1000', 1, '/cloison-1000.glb'],
    ['asset-cloison-trad-500', 0.5, '/cloison-500.glb'],
  ]);
  assert.deepEqual(result.added, [{ side: 'left', length: 1.5, pieces: 2 }]);
});

test('a corner the stand leaves open is closed by the reserve itself', () => {
  // L stand open on the left: the left corner reserve gets its own partition, flush with the stand edge.
  const placed = placeReserveOnBackWall(reserve, { stand: stand('right'), corner: 'left' });
  assert.equal(placed.added.length, 1);
  near(placed.bounds.minX, -3, 'At the stand edge');
  const [left] = placed.sides;
  assert.equal(left.side, 'left');
  near(left.closed, 1.12, 'Closes the depth of the reserve and the back wall');
  assert.equal(left.exceeded, false);
  assert.equal(placed.fits, true);
});

test('a reserve never closes more than half of an open side (1,50 m on 3 m)', () => {
  const turned = mirrorReserveChildren(reserve, 'left', []);
  const shallow = placeReserveOnBackWall(turned, { stand: stand('right', 6, 3), corner: 'left' });
  assert.equal(shallow.fits, false);
  assert.match(shallow.reason, /fermerait 2,06 m du côté gauche ouvert : 1,50 m maximum, la moitié des 3,00 m/);
  const deep = placeReserveOnBackWall(turned, { stand: stand('right', 6, 5), corner: 'left' });
  assert.equal(deep.fits, true, '2,06 m on a 5 m side');
});

test('a gap narrower than a door still counts as closing the side', () => {
  const sides = (minX) => reserveClosedSides({ minX, maxX: minX + 1, minZ: -1.44, maxZ: 0.5 }, stand('back', 6, 3));
  assert.equal(sides(-2.5)[0]?.side, 'left', '50 cm from the edge');
  assert.equal(sides(-2.5)[0].exceeded, true);
  assert.equal(sides(-2.1).length, 0, '90 cm from the edge leaves a passage');
});

test('the door keeps a passage in front of it', () => {
  // Door on the right side: pushed against the right wall it could not be opened.
  const placed = placeReserveOnBackWall(reserve, { stand: stand('u', 3, 3), x: 100 });
  assert.equal(placed.fits, false);
  assert.match(placed.reason, /porte de la réserve donnerait sur le mur droit/);
  const inner = standInnerBounds(stand('u', 3, 3));
  near(placed.bounds.maxX, inner.maxX, 'Stopped by the stand wall');
});

test('with the door moved to the far side, the open side is still closed (past the partition that took the door’s place)', () => {
  // Along the left wall, door on the façade; the door then goes to the right side partitions.
  const turned = mirrorReserveChildren(reserve, 'left', []);
  const target = reserveDoorSlots(turned).find((slot) => slot.side === 'right' && slot.kind !== 'door');
  const moved = moveReserveDoor(turned, target.id);
  const result = closeReserveSides(moved, { x: 0 });
  assert.deepEqual(result.open, []);
  assert.deepEqual(result.added, [{ side: 'left', length: 2, pieces: 2 }]);
  assert.equal(reserveInterior(result.children).sides.left, true);
});

test('the door can go on a partition added when the reserve left the stand wall', () => {
  const corner = placeReserveOnBackWall(reserve, { stand: stand('left'), corner: 'left' });
  const away = placeReserveOnBackWall(reserve, { stand: stand('left'), x: corner.x + 1 });
  const slot = reserveDoorSlots(away.children).find((entry) => entry.child.generatedPartition);
  assert.ok(slot, 'The added partition is offered for the door');
  assert.equal(slot.side, 'left');
  const placed = placeReserveOnBackWall(reserve, { stand: stand('left'), x: corner.x + 1, door: { slot: slot.id, doorOpening: 'pull', handleOrientation: 'right' } });
  const doors = reserveDoorSlots(placed.children).filter((entry) => entry.kind === 'door');
  assert.equal(doors.length, 1, 'Still a single door');
  assert.equal(doors[0].side, 'left', 'The door is on the added partition');
  assert.equal(reserveInterior(placed.children).sides.right, true, 'Its old place is closed by the partition');
  assert.equal(placed.fits, true, 'A passage stays in front of it');
  // Back against the wall, the added partition goes: the door returns to its own place.
  const back = placeReserveOnBackWall(placed.children, { stand: stand('left'), corner: 'left', door: { slot: slot.id } });
  assert.deepEqual(back.children, reserve);
  // Too close to the wall for the door on that side.
  assert.equal(placeReserveOnBackWall(reserve, { stand: stand('left'), x: corner.x + 0.4, door: { slot: slot.id } }).fits, false);
});
