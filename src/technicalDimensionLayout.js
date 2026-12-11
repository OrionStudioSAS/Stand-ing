function nearest(value, min, max) {
  return Math.abs(value - min) <= Math.abs(value - max) ? min : max;
}

function preferredLane(value, min, max) {
  if (value < min) return -1;
  if (value > max) return 1;
  return nearest(value, min, max) === min ? 1 : -1;
}

export function technicalEdgeDimensions(anchors, bounds, scale, { role, color, format, offset }) {
  const { x, y } = anchors;
  const edgeX = nearest(x.x, bounds.minX, bounds.maxX);
  const edgeY = nearest(y.y, bounds.minY, bounds.maxY);
  const xLabel = format(Math.abs(x.x - edgeX) / scale);
  const yLabel = format(Math.abs(y.y - edgeY) / scale);
  return [
    x.wallNormalAxis !== 'x' && xLabel !== '0' && {
      a: { x: Math.min(x.x, edgeX), y: x.y }, b: { x: Math.max(x.x, edgeX), y: x.y },
      label: xLabel, offset: offset * preferredLane(x.y, bounds.minY, bounds.maxY),
    },
    y.wallNormalAxis !== 'y' && yLabel !== '0' && {
      a: { x: y.x, y: Math.max(y.y, edgeY) }, b: { x: y.x, y: Math.min(y.y, edgeY) },
      label: yLabel, offset: offset * preferredLane(y.x, bounds.minX, bounds.maxX),
    },
  ].filter(Boolean).map(dimension => ({ ...dimension, role, color, fontSize: 12 }));
}

export function nearestRiggingAnchors(points, bounds) {
  const edgeDistance = (point, axis) => {
    const min = axis === 'x' ? bounds.minX : bounds.minY;
    const max = axis === 'x' ? bounds.maxX : bounds.maxY;
    return Math.abs(point[axis] - nearest(point[axis], min, max));
  };
  const choose = (axis, other) => points.reduce((best, point) => {
    const delta = edgeDistance(point, axis) - edgeDistance(best, axis);
    return delta < -1e-6 || (Math.abs(delta) <= 1e-6 && edgeDistance(point, other) < edgeDistance(best, other)) ? point : best;
  });
  return { x: choose('x', 'y'), y: choose('y', 'x') };
}

function box(x, y, halfW, halfH, ux = 1, uy = 0) {
  return { x, y, halfW, halfH, ux, uy };
}

function radius(rect, x, y) {
  return rect.halfW * Math.abs(x * rect.ux + y * rect.uy) + rect.halfH * Math.abs(y * rect.ux - x * rect.uy);
}

function overlap(a, b) {
  return [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]].every(([x, y]) =>
    Math.abs((a.x - b.x) * x + (a.y - b.y) * y) < radius(a, x, y) + radius(b, x, y));
}

function within(rect, bounds) {
  const w = radius(rect, 1, 0), h = radius(rect, 0, 1);
  return rect.x - w >= bounds.minX && rect.x + w <= bounds.maxX && rect.y - h >= bounds.minY && rect.y + h <= bounds.maxY;
}

function metrics({ a, b, label, fontSize = 12 }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6) return null;
  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  const nx = -uy, ny = ux, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const footprint = offset => [
    box(mx + nx * offset, my + ny * offset, length / 2, 6, ux, uy),
    box(mx + nx * (offset - 8 - fontSize / 3), my + ny * (offset - 8 - fontSize / 3),
      label.length * fontSize * .31 + 4, fontSize * .58 + 2, ux, uy),
  ];
  return { length, angle: Math.atan2(uy, ux), nx, ny, footprint };
}

function outsideOffsets(a, b, { nx, ny }, bounds) {
  const sides = [
    [a.x, b.x, nx, bounds.minX, bounds.maxX], [a.y, b.y, ny, bounds.minY, bounds.maxY],
  ].flatMap(([start, end, normal, min, max]) => Math.abs(normal) < .001 ? [] : [
    [(min - Math.max(start, end)) / normal, -1 / normal],
    [(max - Math.min(start, end)) / normal, 1 / normal],
  ]).sort(([first], [second]) => Math.abs(first) - Math.abs(second));
  return sides.flatMap(([edge, step]) => [20, 44, 68, 92, 116].map(gap => edge + step * gap));
}

export function layoutTechnicalDimensions(dimensions, planBounds, sheetBounds, fixed = [], reserved = []) {
  const used = [
    ...fixed.flatMap(dimension => metrics(dimension)?.footprint(dimension.offset) || []),
    ...reserved.map(({ x, y, width, height }) => box(x, y, width / 2, height / 2)),
  ];
  return dimensions.flatMap(dimension => {
    const { a, b, offset } = dimension;
    const shape = metrics(dimension);
    if (!shape) return [];
    // Keep the original lane when clear; try perimeter lanes before other interior offsets.
    const offsets = [offset, ...outsideOffsets(a, b, shape, planBounds),
      ...[24, 48, 72, 96].flatMap(step => [offset + step, offset - step])];
    let best = null;
    for (const candidate of offsets) {
      const footprint = shape.footprint(candidate);
      if (!footprint.every(rect => within(rect, sheetBounds))) continue;
      const conflicts = used.filter(previous => footprint.some(rect => overlap(rect, previous))).length;
      if (!best || conflicts < best.conflicts) best = { offset: candidate, footprint, conflicts };
      if (!conflicts) break;
    }
    best ||= { offset, footprint: shape.footprint(offset) };
    used.push(...best.footprint);
    return [{ ...dimension, offset: best.offset, angle: shape.angle, length: shape.length }];
  });
}
