import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutTechnicalDimensions, nearestRiggingAnchors, technicalEdgeDimensions } from '../src/technicalDimensionLayout.js';
import { technicalSignRigging } from '../src/technicalRigging.js';

const plan = { minX: 100, maxX: 500, minY: 100, maxY: 500 };
const sheet = { minX: 15, maxX: 585, minY: 15, maxY: 585 };
const horizontal = (x1, x2, y) => ({
  a: { x: x1, y }, b: { x: x2, y }, offset: -20, label: '1200', role: 'rigging-offset',
});

test('only conflicting dimensions move to an outside lane and retain their measurement anchors', () => {
  const first = horizontal(300, 500, 450);
  const duplicate = { ...first, label: '2000' };
  const clear = horizontal(100, 145, 180);
  const [laidFirst, laidSecond, laidClear] = layoutTechnicalDimensions([first, duplicate, clear], plan, sheet);
  assert.equal(laidFirst.offset, -20);
  assert.ok(laidSecond.a.y + laidSecond.offset > plan.maxY);
  assert.equal(laidSecond.label, duplicate.label);
  assert.deepEqual(laidSecond.a, duplicate.a);
  assert.deepEqual(laidSecond.b, duplicate.b);
  assert.equal(laidClear.offset, clear.offset);
});

test('crossing measurements do not pick the same lane and long spans stay within the printable area', () => {
  const occupied = horizontal(160, 440, 350);
  const crossing = { a: { x: 290, y: 460 }, b: { x: 290, y: 200 }, offset: 10, label: '2600' };
  const span = { ...occupied, a: { x: 140, y: 460 }, b: { x: 410, y: 210 }, offset: 10, label: '3000' };
  const [, moved, diagonal] = layoutTechnicalDimensions([occupied, crossing, span], plan, sheet);
  assert.notEqual(moved.offset, crossing.offset);
  assert.ok(moved.a.x + moved.offset < plan.minX || moved.a.x + moved.offset > plan.maxX);
  for (const point of [diagonal.a, diagonal.b]) {
    const x = point.x - Math.sin(diagonal.angle) * diagonal.offset;
    const y = point.y + Math.cos(diagonal.angle) * diagonal.offset;
    assert.ok(x > sheet.minX && x < sheet.maxX && y > sheet.minY && y < sheet.maxY);
  }
});

test('2 m uses its four corner slings, 1 m the two side midpoints, and a turntable the single central sling', () => {
  const sign2 = { label: 'Enseigne Haute 2m', x: 4, z: 3 };
  const sign1 = { ...sign2, label: 'Enseigne Haute 1m' };
  assert.deepEqual(technicalSignRigging(sign2).points, [{ x: 3, z: 2 }, { x: 5, z: 2 }, { x: 3, z: 4 }, { x: 5, z: 4 }]);
  assert.deepEqual(technicalSignRigging(sign1).points, [{ x: 4, z: 2.5 }, { x: 4, z: 3.5 }]);
  const kit = technicalSignRigging({ ...sign2, label: 'Enseigne Haute 2m + Kit Tournette' });
  assert.deepEqual(kit.points, [{ x: 4, z: 3 }]);
  assert.deepEqual(kit.spanPairs, []);
  const diagonal = technicalSignRigging({ ...sign2, rotation: 30 });
  const points = diagonal.points.map(({ x, z }) => ({ x, y: z }));
  const bounds = { minX: 0, maxX: 7, minY: 0, maxY: 5 };
  const anchors = nearestRiggingAnchors(points, bounds);
  assert.notEqual(anchors.x, anchors.y, 'Each axis uses the sling closest to its edge');
  const [x, y] = technicalEdgeDimensions(anchors, bounds, 1, { format: metres => String(Math.round(metres * 1000)), offset: 30 });
  assert.equal(x.a.y, anchors.x.y);
  assert.equal(y.a.x, anchors.y.x);
  assert.equal(x.label, '1634');
  assert.equal(y.label, '634');
});
