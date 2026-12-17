import { squareHangingSignSize, hangingSetbackMeters } from '../src/backofficeProduction.js';
import { reserveDoorCoverSurfaces } from '../src/reserveDoorCover.js';
import { electricalWallClearance, electricalClearanceRect, applyElectricalClearance } from '../src/electricalClearance.js';
import { Box3, Matrix4, Vector3 } from 'three';
import { signatureArchVariant, isSignatureLedArch, signatureArchFitsDepth } from '../src/signatureArchVariants.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outsideDoorReserve } from './helpers/reserve-outside-door.mjs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

function loadFunction(name, context) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  vm.runInContext(source.slice(start, source.indexOf('\n}\n', start) + 2), context);
}

function collisionContext() {
  const context = vm.createContext({ squareHangingSignSize, hangingSetbackMeters, reserveDoorCoverSurfaces, electricalWallClearance, electricalClearanceRect, applyElectricalClearance, signatureArchVariant, isSignatureLedArch, signatureArchFitsDepth,
    collisionPadding: 0,
    reserveShelfHeight: 1.8,
    automaticMeterCoverItems: [],
    wallThickness: 0.06,
    fixedWallHeight: 2.5,
    partitionHeadWallCoverWidth: 0.6,
    wallCoverSurfaceOffset: 0.008,
    minWallCoverDisplayWidth: 0.7,
    partitionHeadWallGap: 0.02,
    partitionHeadEdgeInset: 0.02,
    normalizePlacementRule: (rule) => rule,
    snapWallAxis: (value) => Math.round(value / .1) * .1,
    signatureArchPlacementStep: 0.25,
    signatureArchTotemDepth: 0.55,
    ceilingObjectEdgeInset: 0.5,
    isCeilingMountedItem: (item) => Boolean(item?.dimensions?.ceilingMounted),
    groupChildRenderY: item => item.y || 0,
    isWallTopSnapItem: () => false,
    isPosterItem: () => false,
    isSignaturePackLabel: (label) => label === 'Signature',
    inferredAssetModelSize: () => [0.7, 0.7, 0.7],
    objectWallTransform: () => null,
    objectWallSurfaces: () => [],
    availableWalls: (layout) => ['back', ...(layout === 'left' || layout === 'u' ? ['left'] : []), ...(layout === 'right' || layout === 'u' ? ['right'] : [])].map((id) => ({ id })),
    roundM2: (value) => Math.round(value * 100) / 100,
    wallItemCenterY: () => 0,
    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    hasOwn: (object, key) => Object.hasOwn(object, key),
  });
  for (const name of [
    'normalizedItemText', 'isHighSignageVisualItem', 'isHorizontalLedWall', 'isPartitionHeadItem', 'isAutomaticPartitionHeadItem',
    'isSmclPartitionHeadItem', 'smclPartitionHeadSide', 'isSignaturePartitionHeadItem',
    'isAutomaticReserveItem', 'isReserveSceneItem', 'isPrestigeArchItem', 'isSignatureArchItem',
    'isWallItemType', 'isWallItem', 'normalizeModelSize', 'itemDefaultSize',
    'smclPartitionHeadPlacementBounds', 'siaePartitionHeadPlacementBounds', 'itemPlacementBoundsOverride', 'itemGroupBounds',
    'childrenBounds', 'itemGroupSize', 'rotatePoint', 'itemPlacementBounds',
    'itemHardCollisionBox', 'boxesOverlap', 'itemCollisionEnabled', 'itemCollisionBox',
    'signatureArchTotemCollisionBox', 'collidesWithReserveProtectedArea', 'isReserveBinItem', 'reserveInteriorItemFits', 'isTallReserveFridge', 'tallFridgeBlockedByReserve', 'isReserveInteriorItem', 'isReserveDoorChild', 'isCountertopAccessory', 'floorItemBaseY',
    'hasReserveShelfHeightSeparation', 'isOpenReserveShelf', 'reserveShelfIntersects', 'reserveShelfGeometry',
    'wallMountedNormalOffset', 'wallMountedItemRotation', 'screenWorldPosition',
    'wallItemAxisBounds', 'wallItemMetrics', 'wallItemCollisionBox',
    'wallCoverPartitionHeadBlocker', 'wallMountedBlocker',
    'wallItemAxisRange', 'smclPartitionHeadWallAxis', 'applyWallPlacementRule',
    'partitionHeadModelBounds', 'partitionHeadPhysicalBox', 'partitionHeadBatPictoFrame', 'technicalPartitionHeadPose', 'collidesWithPartitionHeads',
    'collidesWithScene', 'horizontalLedWallFootprint', 'isObjectWallId', 'signatureArchWallX', 'signatureArchBackWallZ',
    'placeSignatureArchAgainstBackWall', 'signatureArchSidePose', 'signatureArchFitsWall', 'placeSignatureArchOnWall', 'placeSignatureArchAlongSide', 'dragSignatureArch', 'closestUnblockedDrag', 'resolveSignatureLedArchPlacements', 'isTransformPatch', 'standFloorBounds', 'itemAllowedRegion', 'insetRect', 'ceilingPlacementRegions',
    'sideWallLength', 'sideWallStartZ', 'sideWallEndZ', 'sideWallCenterZ', 'wallAxisLimits',
    'freeWallIntervals', 'wallCoverSurfaceOptions', 'wallCoverDisplaySegments', 'wallCoverDisplayIntervals',
    'wallCoverDisplayBlockers', 'wallCoverSegmentFromInterval', 'wallCoverSegmentId',
    'reserveWallCoverBounds', 'reserveWallBlocker', 'wallCoverReserveDisplayBlocker',
    'wallCoverSegmentSuffix', 'wallCoverSegmentLabel',
  ]) loadFunction(name, context);
  return context;
}

const head = {
  id: 'head-right', label: 'Tete de cloison SMCL droite',
  isWallItem: true, wall: 'back', x: 1.1, rotation: 0,
  dimensions: { size: [1.4, 2.4, 0.1] },
};
const reserve = {
  id: 'reserve', label: 'Reserve de fond', x: 0.3, z: -1.5, rotation: 0,
  dimensions: { size: [0.3, 2.4, 1] },
};
const arch = {
  id: 'arch', label: 'Arche Totem + Plafond Spot', x: -0.5, z: -0.74, rotation: 0,
  dimensions: { size: [1.1, 3.6, 2.4] },
};

test('SMCL retains its 60 cm placement footprint but protects the complete head', () => {
  const context = collisionContext();
  assert.equal(context.itemGroupBounds(head).width, 0.6);
  const full = context.partitionHeadPhysicalBox(head, [], 4, 4);
  assert.ok(Math.abs(full.maxX - full.minX - 1.4) < 1e-9);
  assert.equal(context.collidesWithScene(reserve, [head], reserve.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...reserve, x: 0.2 }, [head], reserve.id, 4, 4), false);
  assert.equal(context.collidesWithScene({ ...reserve, x: 0.25 }, [head], reserve.id, 4, 4), false, 'No arbitrary extra clearance');
});

test('Confort/Prestige fixed heads anchor the solid support to the scene edge, not the upper wing', () => {
  const context = collisionContext();
  // Live catalog bounds: the lower 60 cm support is off-centre in the 1.25 m GLB.
  for (const pack of ['Confort', 'Prestige']) {
    for (const [side, label, minX, maxX] of [
      ['left', 'gauche', -0.33793, 0.26207],
      ['right', 'droite', -0.262075, 0.337925],
    ]) {
      for (const [width, depth] of [[6, 3], [6.13, 3.19]]) {
        for (const layout of ['back', 'left', 'right', 'u']) {
          for (const rule of [`outer-${side}`, `front-${side}`, `back-${side}`]) {
            const original = {
              ...head, type: `asset-tete-de-cloison-smcl-${label}`, label: `Tête de cloison ${label}`,
              x: 0, z: 0, placementRule: { id: rule, locked: true },
              options: { lowerVisualUrl: 'existing-client-artwork.png' },
              dimensions: { size: [1.25, 3, .11], packs: [pack], smclHeadSide: side,
                placementBounds: { minX, maxX, minZ: -.055, maxZ: -.014, height: 2.4, source: 'legacy-smcl-head' } },
            };
            const placed = context.applyWallPlacementRule(original, width, depth, layout);
            const bounds = context.wallItemAxisBounds(placed, placed.wall);
            const limits = context.wallAxisLimits(placed.wall, width, depth);
            const atMin = placed.wall === 'back' && side === 'left';
            const edge = placed.x + bounds[atMin ? 'min' : 'max'];
            assert.ok(Math.abs(edge - limits[atMin ? 'min' : 'max']) < .0001, `${pack}/${side}/${layout}/${rule}: support meets edge`);
            assert.equal(placed.wall, !rule.startsWith('back-') && (layout === side || layout === 'u') ? side : 'back');
            assert.equal(placed.options, original.options, 'Existing artwork is preserved');
            assert.equal(placed.dimensions, original.dimensions, 'Visible model dimensions remain unchanged');
            assert.equal(original.x, 0, 'Placement does not mutate the saved item');
            assert.deepEqual(context.applyWallPlacementRule(placed, width, depth, layout), placed, 'Reopening a scene keeps the corrected placement');
            const pose = context.technicalPartitionHeadPose(placed, [], width, depth);
            assert.equal(pose.rotation, placed.wall === 'left' ? 90 : placed.wall === 'right' ? -90 : 0);
            assert.equal(pose.width, 1.25, 'BAT and collisions still use the full upper wing');
            assert.equal(placed.wall === 'back' ? pose.x : pose.z, placed.x, 'BAT follows the same wall anchor');
            const supportBounds = context.itemGroupBounds(placed);
            const position = context.screenWorldPosition(placed, width, depth, []);
            const transform = new Matrix4().makeRotationY(context.wallMountedItemRotation(placed));
            transform.setPosition(...position);
            const support = new Box3(
              new Vector3(supportBounds.minX, 0, supportBounds.minZ),
              new Vector3(supportBounds.maxX, supportBounds.height, supportBounds.maxZ),
            ).applyMatrix4(transform);
            const gap = placed.wall === 'back' ? support.min.z - (-depth / 2 + .06)
              : placed.wall === 'left' ? support.min.x - (-width / 2 + .06)
                : (width / 2 - .06) - support.max.x;
            assert.ok(Math.abs(gap) < 1e-9, `${pack}/${side}/${layout}/${rule}: support touches the wall`);
          }
        }
      }
    }
  }
});

test('SMCL heads without legacy bounds also reach the edge using their fallback solid support', () => {
  const context = collisionContext();
  const left = { ...head, label: 'Tête de cloison SMCL gauche', placementRule: { id: 'outer-left', locked: true }, dimensions: { size: [1.25, 3, .11], smclHeadSide: 'left' } };
  const back = context.applyWallPlacementRule(left, 6.13, 3.19, 'back');
  const side = context.applyWallPlacementRule(left, 6.13, 3.19, 'left');
  assert.ok(Math.abs(back.x - .3 + 6.13 / 2) < 1e-9);
  assert.ok(Math.abs(side.x + .3 - context.sideWallEndZ(3.19)) < 1e-9);
});

test('SIAE supports span 60 cm from the inner edge and retain model depth and height', () => {
  const context = collisionContext();
  for (const [side, minX, maxX, centerX] of [
    ['Gauche', -0.045, 0.555, 0.255],
    ['Droite', -0.555, 0.045, -0.255],
  ]) {
    const item = { ...head, label: `Te\u0302te De Cloison SIAE ${side} `, dimensions: { size: [1.11, 2.99, 0.11] } };
    const bounds = context.itemGroupBounds(item);
    for (const [key, expected] of Object.entries({ minX, maxX, centerX, width: 0.6, minZ: -0.055, maxZ: 0.055, depth: 0.11, height: 2.99 })) {
      assert.ok(Math.abs(bounds[key] - expected) < 1e-9, `${side}: ${key}`);
    }
    assert.deepEqual(Array.from(context.itemDefaultSize(item)), [1.11, 2.99, 0.11], 'Never resize the visible model');
    const physical = context.partitionHeadPhysicalBox(item, [], 4, 4);
    assert.ok(Math.abs(physical.maxX - physical.minX - 1.11) < 1e-9, 'Full head still blocks reserves/arches');
    const rotated = context.partitionHeadPhysicalBox({ ...item, wall: 'left' }, [], 4, 4);
    assert.ok(Math.abs(rotated.maxZ - rotated.minZ - 1.11) < 1e-9, 'Full protection follows the wall orientation');
  }
  assert.equal(context.siaePartitionHeadPlacementBounds({ ...head, label: 'Cloison SIAE' }), null);
  assert.equal(context.siaePartitionHeadPlacementBounds(head), null);
});

test('SIAE fixed heads touch the wall face and its end without snapping', () => {
  const context = collisionContext();
  const width = 6.13, depth = 3.19;
  for (const [side, label] of [['left', 'Gauche'], ['right', 'Droite']]) {
    const item = { ...head, label: `Tête de Cloison SIAE ${label}`, dimensions: { size: [1.11, 2.99, .11] },
      placementRule: { id: `outer-${side}`, locked: true } };
    for (const layout of ['back', 'left', 'right', 'u']) {
      const placed = context.applyWallPlacementRule(item, width, depth, layout);
      const bounds = context.wallItemAxisBounds(placed, placed.wall);
      const limits = context.wallAxisLimits(placed.wall, width, depth);
      const end = placed.wall === 'back' && side === 'left' ? 'min' : 'max';
      assert.ok(Math.abs(placed.x + bounds[end] - limits[end]) < 1e-8, `${side}/${layout}: end`);
      const position = context.screenWorldPosition(placed, width, depth, []);
      const normalDistance = placed.wall === 'back' ? position[2] + depth / 2
        : placed.wall === 'left' ? position[0] + width / 2 : width / 2 - position[0];
      assert.ok(Math.abs(normalDistance - .055 - .06) < 1e-8, `${side}/${layout}: wall face`);
    }
  }
});

test('SIAE wall collisions and banner exclusions follow the off-centre solid support on every wall', () => {
  const context = collisionContext();
  for (const side of ['Gauche', 'Droite']) {
    for (const wall of ['back', 'left', 'right']) {
      const item = { ...head, label: `Tete De Cloison SIAE ${side}`, wall, modelUrl: 'head.glb', dimensions: { size: [1.11, 2.99, 0.11] } };
      const bounds = context.wallItemAxisBounds(item, wall);
      const blocker = context.wallMountedBlocker(item, wall, 4, 4, 0);
      const coverBlocker = context.wallCoverPartitionHeadBlocker(item, wall, 4, 4, 0);
      const collision = context.wallItemCollisionBox(item, [], 4, 4);
      assert.ok(Math.abs(blocker.min - (item.x + bounds.min)) < 1e-9);
      assert.ok(Math.abs(blocker.max - (item.x + bounds.max)) < 1e-9);
      assert.equal(collision.minAxis, blocker.min);
      assert.equal(collision.maxAxis, blocker.max);
      assert.deepEqual({ ...coverBlocker }, { ...blocker });
      assert.ok(Math.abs(blocker.max - blocker.min - 0.6) < 1e-9);
      const center = (bounds.min + bounds.max) / 2;
      const positiveCenter = (side === 'Gauche') !== (wall === 'left');
      assert.equal(center > 0, positiveCenter, `${side} / ${wall}`);
    }
  }
});

test('Signature banner exclusions use local Z on every wall instead of the narrow model depth', () => {
  const context = collisionContext();
  for (const wall of ['back', 'left', 'right']) {
    const item = { ...head, label: 'Tete De Cloison - Signature', wall, x: 0.8, dimensions: { size: [0.2, 2.4, 1.4] } };
    const blocker = context.wallCoverPartitionHeadBlocker(item, wall, 5, 4, 0);
    assert.ok(Math.abs(blocker.min - 0.1) < 1e-9);
    assert.ok(Math.abs(blocker.max - 1.5) < 1e-9);
    assert.equal(context.wallCoverPartitionHeadBlocker(item, wall === 'back' ? 'left' : 'back', 5, 4, 0), null);
    assert.equal(context.wallCoverPartitionHeadBlocker(item, wall, 5, 4, 0.1), null, 'Cover clipping must not change padded movement collisions');
  }
});

test('SIAE side banners deduct only the 600 mm head, regardless of its end-placement inset', () => {
  const api = collisionContext();
  for (const side of ['left', 'right']) {
    const item = {
      label: `Tête de cloison SIAE ${side === 'left' ? 'Gauche' : 'Droite'}`,
      modelUrl: '/head.glb', dimensions: { size: [1.11, 2.99, 0.11] },
      placementRule: { id: `outer-${side}`, locked: true },
    };
    const placed = api.applyWallPlacementRule(item, 6, 4, side);
    const limits = api.wallAxisLimits(side, 6, 4);
    const axes = api.wallItemAxisBounds(placed, side);
    for (const inset of [0, 0.01, 0.02]) {
      const sideHead = { ...placed, wall: side, x: limits.max - axes.max - inset };
      const cover = api.wallCoverSurfaceOptions(side, 6, 4, [sideHead], { splitForCovers: true }).find(surface => surface.id === side);
      assert.equal(cover.visibleWidth, 3.4, `${side}: ${inset}`);
      assert.ok(Math.abs(cover.width - 3.4) < 1e-9);
    }
  }
});

test('SIAE Stand 9: 6 x 4 m with a rear-right reserve leaves 2.34 m right and 4.34 m rear', () => {
  const api = collisionContext();
  const group = outsideDoorReserve(1);
  const bounds = api.reserveWallCoverBounds(group);
  group.x = 3 - 0.06 - bounds.maxX;
  group.z = api.sideWallStartZ(4) - bounds.minZ;
  const model = { ...head, dimensions: { size: [1.11, 2.99, 0.11] } };
  const right = { ...model, label: 'Tête de cloison SIAE Droite', wall: 'right' };
  right.x = api.wallAxisLimits('right', 6, 4).max - api.wallItemAxisBounds(right, 'right').max - 0.02;
  const back = { ...model, id: 'head-left', label: 'Tête de cloison SIAE Gauche', wall: 'back' };
  back.x = api.wallAxisLimits('back', 6, 4).min - api.wallItemAxisBounds(back, 'back').min;
  const covers = api.wallCoverSurfaceOptions('right', 6, 4, [group, right, back], { splitForCovers: true });
  for (const [wall, expected] of [['right', 2.34], ['back', 4.34]]) {
    const cover = covers.find(surface => surface.id === wall);
    assert.equal(cover.visibleWidth, expected);
    assert.ok(Math.abs(cover.width - expected) < 1e-9, `${wall} geometry: ${cover.width}`);
  }
});

test('covers stop at equipped heads on the back wall and Signature heads on side walls', () => {
  const context = collisionContext();
  const cases = [
    { layout: 'u', wall: 'back', expected: 3.76, heads: ['Gauche', 'Droite'].map((side, i) => ({
      ...head, id: `siae-${i}`, label: `Tete De Cloison SIAE ${side}`, x: i === 0 ? -2.435 : 2.435,
      wall: 'back', dimensions: { size: [1.11, 2.99, 0.11] },
    })) },
    ...['left', 'right'].map((wall) => ({ layout: 'u', wall, expected: 2.52, heads: [{
      ...head, label: 'Tete De Cloison - Signature', wall, x: 1.28, dimensions: { size: [0.2, 2.4, 1.4] },
    }] })),
  ];
  for (const fixture of cases) {
    const surfaces = context.wallCoverSurfaceOptions(fixture.layout, 5, 4, fixture.heads, { splitForCovers: true }).filter((surface) => surface.wall === fixture.wall);
    assert.equal(surfaces.length, 1);
    const surface = surfaces[0];
    assert.ok(Math.abs(surface.width - fixture.expected) < 1e-9);
    assert.equal(surface.visibleWidth, fixture.expected, 'Displayed and billed linear metres match the clipped geometry');
    const axis = surface.position[fixture.wall === 'back' ? 0 : 2];
    for (const item of fixture.heads) {
      const blocker = context.wallCoverPartitionHeadBlocker(item, fixture.wall, 5, 4, 0);
      assert.ok(axis + surface.width / 2 <= blocker.min + 1e-9 || axis - surface.width / 2 >= blocker.max - 1e-9, 'Banner cannot extend behind a head');
    }
  }
});

test('removed heads free the banner surface, and the legacy SMCL 60 cm exclusion stays intact', () => {
  const context = collisionContext();
  for (const key of ['partitionHeadHidden', 'prestigeHidden']) {
    assert.equal(context.wallCoverPartitionHeadBlocker({ ...head, options: { [key]: true } }, 'back', 5, 4, 0), null);
  }
  assert.equal(context.wallCoverPartitionHeadBlocker(reserve, 'back', 5, 4, 0), null);
  for (const [side, min, max] of [['gauche', -2.5, -1.9], ['droite', 1.9, 2.5]]) {
    const item = { ...head, label: `Tete de cloison SMCL ${side}` };
    assert.deepEqual({ ...context.wallCoverPartitionHeadBlocker(item, 'back', 5, 4, 0) }, { min, max });
  }
});

test('Full physical head bounds apply to floor heads and both side walls', () => {
  const context = collisionContext();
  const floorHead = { ...head, isWallItem: false, z: -1.9 };
  assert.equal(context.collidesWithScene(reserve, [floorHead], reserve.id, 4, 4), true);
  for (const wall of ['left', 'right']) {
    const wallHead = { ...head, wall, x: -1 };
    const nearSide = { ...reserve, x: wall === 'left' ? -1.6 : 1.6, z: -0.35, dimensions: { size: [0.6, 2.4, 0.3] } };
    assert.equal(context.collidesWithScene(nearSide, [wallHead], reserve.id, 4, 4), true, wall);
    assert.equal(context.collidesWithScene({ ...nearSide, z: 0 }, [wallHead], reserve.id, 4, 4), false, wall);
  }
});

test('Signature heads use the full model and their rendered orientation', () => {
  const context = collisionContext();
  const signatureHead = { ...head, label: 'Tete De Cloison - Signature', dimensions: { size: [0.2, 2.4, 1.4] } };
  const box = context.partitionHeadPhysicalBox(signatureHead, [], 4, 4);
  assert.ok(Math.abs(box.maxX - box.minX - 1.4) < 1e-9);
  assert.ok(Math.abs(box.maxZ - box.minZ - 0.2) < 1e-9);
  assert.equal(context.collidesWithScene(reserve, [signatureHead], reserve.id, 4, 4), true);
});

test('Grouped reserves collide with the full head, including grouped SMCL children', () => {
  const context = collisionContext();
  const groupedHead = { ...head, isWallItem: false, z: -1.9, isGroup: true, children: [{ ...head, x: 0.2, z: 0 }] };
  const box = context.partitionHeadPhysicalBox(groupedHead);
  assert.ok(Math.abs(box.minX - 0.6) < 1e-9);
  const groupedReserve = { ...reserve, x: 0.5, isGroup: true, children: [{ id: 'panel', x: 0, z: 0, dimensions: { size: [0.3, 2.4, 1] } }] };
  assert.equal(context.collidesWithScene(groupedReserve, [groupedHead], reserve.id, 4, 4), true);
  const rotated = context.partitionHeadPhysicalBox({ ...groupedHead, rotation: 90 });
  assert.ok(Math.abs(rotated.minZ - (-1.9 - 0.9)) < 1e-9, 'Group offsets follow the rendered Y rotation');
});

test('Arch back and overhead footprint cannot encroach on heads, while furniture still fits underneath', () => {
  const context = collisionContext();
  const overlappingArch = { ...arch, x: 0 };
  assert.equal(context.collidesWithScene(overlappingArch, [head], arch.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...overlappingArch, label: 'Arche Prestige' }, [head], arch.id, 4, 4), true);
  const chair = { id: 'chair', label: 'Chaise', x: -0.5, z: -1, dimensions: { size: [0.4, 0.8, 0.4] } };
  assert.equal(context.collidesWithScene(chair, [arch], chair.id, 4, 4), false);
  assert.equal(context.collidesWithScene(arch, [chair], arch.id, 4, 4), false);
  const overlapping = { ...chair, x: 0.3, z: -1.9 };
  assert.equal(context.collidesWithScene(overlapping, [head], chair.id, 4, 4), true, 'Furniture cannot overlap a head');
  assert.equal(context.collidesWithScene(head, [overlapping], head.id, 4, 4), true, 'Moving a head cannot overlap furniture either');
  assert.equal(context.collidesWithScene(chair, [head], chair.id, 4, 4), false);
  assert.equal(context.collidesWithScene({ ...overlapping, dimensions: { ...chair.dimensions, ceilingMounted: true } }, [head], chair.id, 4, 4), false, 'Ceiling objects remain independent');
});

test('Head protection is symmetric and survives disabled normal collisions, but skips hidden and ignored heads', () => {
  const context = collisionContext();
  assert.equal(context.collidesWithPartitionHeads(head, [reserve], head.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...arch, x: 0, collisionEnabled: false }, [{ ...head, collisionEnabled: false }], arch.id, 4, 4), true);
  assert.equal(context.collidesWithScene(reserve, [{ ...head, options: { partitionHeadHidden: true } }], reserve.id, 4, 4), false);
  assert.equal(context.collidesWithScene(reserve, [{ ...head, options: { prestigeHidden: true } }], reserve.id, 4, 4), false);
  assert.equal(context.collidesWithScene(reserve, [head], head.id, 4, 4), false);
  assert.equal(context.collidesWithPartitionHeads(reserve, [{ ...head, id: reserve.id }], null, 4, 4), false);
});

test('Signature arch stops in contact with a head and can change to an available side wall', () => {
  const context = collisionContext();
  const original = { ...arch, options: { imageUrl: 'existing' } };
  context.signatureArchCenterZ = .25;
  loadFunction('signatureArchFootprintLocalZ', context);
  loadFunction('signatureArchFootprintWorldCenter', context);
  const contact = context.dragSignatureArch(original, { x: 0.1, z: 0 }, [head], 4, 4, 'back');
  const headBox = context.partitionHeadPhysicalBox(head, [], 4, 4);
  const gap = headBox.minX - context.itemHardCollisionBox(contact, 0).maxX;
  assert.ok(gap >= 0 && gap < .0001, `Gap at head: ${gap}`);
  assert.equal(contact.options.imageUrl, 'existing');
  for (const [x, side] of [[-1.8, 'left'], [1.8, 'right']]) {
    const next = context.dragSignatureArch(original, { x, z: .5 }, [], 5, 5, 'u');
    const withPointer = context.dragSignatureArch(next, { x, z: .5, wallPointer: { x: x * 1.3, z: .5 } }, [], 5, 5, 'u');
    assert.equal(withPointer.options.signatureArchWall, side);
    const direction = side === 'left' ? 1 : -1;
    const front = context.rotatePoint(0, 1, -withPointer.rotation);
    assert.equal(front.x, direction, 'Local front faces into the stand');
    const box = context.itemHardCollisionBox(withPointer, 0);
    assert.ok(Math.abs((side === 'left' ? box.minX : box.maxX) - direction * (-2.5 + .06)) < 1e-8, 'The arch remains flush with the wall');
    const stripCenter = context.signatureArchFootprintWorldCenter(withPointer, .2, context.signatureArchFootprintLocalZ(withPointer));
    assert.ok(Math.abs(stripCenter.x) < 1e-8, 'The carpet still extends across the stand');
    assert.ok(Math.abs(stripCenter.z - (withPointer.z - direction * .2)) < 1e-8, 'An off-centre footprint rotates with the arch');
    const totem = context.signatureArchTotemCollisionBox(withPointer, 0);
    assert.ok(direction * ((totem.minX + totem.maxX) / 2 - withPointer.x) > 0, 'Totem collision is on the interior side');
    const returned = context.dragSignatureArch(withPointer, { x: 0, z: -2.2 }, [], 5, 5, 'u');
    assert.equal(returned.options.signatureArchWall, undefined);
  }
  assert.equal(context.dragSignatureArch(original, { x: -1.9, z: .5 }, [], 4, 4, 'back').options.signatureArchWall, undefined);
});

test('A bin may fit inside a reserve, but not through its wall or on top of contents', () => {
  const context = collisionContext();
  const room = { ...reserve, x: 0, z: 0, isGroup: true, children: [
    { label: 'Cloison', x: -.47, dimensions: { size: [.06, 2.5, 1] } },
    { label: 'Cloison', x: .47, dimensions: { size: [.06, 2.5, 1] } },
    { label: 'Cloison', z: -.47, dimensions: { size: [1, 2.5, .06] } },
    { label: 'Cloison', z: .47, dimensions: { size: [1, 2.5, .06] } },
    { label: 'Meuble', x: .3, dimensions: { size: [.2, 1, .2] } },
  ] };
  const bin = { id: 'bin', label: 'Corbeille', x: 0, z: 0, dimensions: { size: [.2, .4, .2] } };
  assert.equal(context.collidesWithScene(bin, [room], bin.id, 4, 4), false);
  assert.equal(context.collidesWithScene({ ...bin, x: .47 }, [room], bin.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...bin, x: .3 }, [room], bin.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...bin, label: 'Chaise' }, [room], bin.id, 4, 4), true);
});

test('TEST JULIEN L 2: a model-less variant is not a blocker, but real furniture still is', () => {
  const context = collisionContext();
  const arch = { id: 'arch', label: 'Arche Signature 2m + Suspension',
    dimensions: { size: [1.1, 3.64, 2.52] }, x: 0, z: -.18 };
  const fountain = { id: 'variant', type: 'variant-group-fontaine-a-eau-test', label: 'Fontaine à eau',
    x: -.98, z: .58, collisionEnabled: true };
  const table = { id: 'galet', label: 'Table Basse Galet Bois', x: 1.23, z: .98,
    modelUrl: '/table.glb', dimensions: { size: [1, .34, .7] } };
  const move = x => ({ ...arch, x: context.signatureArchWallX(x, arch, 6), z: context.signatureArchBackWallZ(arch, 3) });
  assert.equal(context.collidesWithScene(move(-.25), [fountain, table], arch.id, 6, 3), false);
  assert.equal(context.collidesWithScene(move(.25), [fountain, table], arch.id, 6, 3), true);
  assert.equal(context.collidesWithScene(move(-.25), [{ ...fountain, modelUrl: '/fontaine.glb' }], arch.id, 6, 3), true);
});

test('Signature arch variant placement finds the nearest clear back-wall position or refuses when no space fits', () => {
  const context = collisionContext();
  const clear = context.placeSignatureArchAgainstBackWall(arch, [head], 4, 4);
  assert.equal(clear.x, arch.x);
  const moved = context.placeSignatureArchAgainstBackWall({ ...arch, x: 0 }, [head], 4, 4);
  assert.equal(moved.x, -0.25);
  assert.ok(Math.abs(moved.z + 0.74) < 1e-9);
  const leftHead = { ...head, id: 'head-left', x: -1.1, label: 'Tete de cloison SMCL gauche' };
  assert.equal(context.placeSignatureArchAgainstBackWall(arch, [head, leftHead], 4, 4), null);
  assert.equal(context.placeSignatureArchAgainstBackWall(arch, [], 0.8, 4), null, 'An oversized arch is not accepted even without other objects');
  const clamped = context.placeSignatureArchAgainstBackWall({ ...arch, x: 99 }, [], 4, 4);
  assert.ok(Math.abs(clamped.x - 1.39) < 1e-9);
});

test('LED arches cannot overlap a reserve in either move order or protrude beyond the stand', () => {
  const context = collisionContext();
  const led = { ...arch, type: 'asset-mur-led-signature-3m-spot', x: 0, z: -.155, dimensions: { size: [1.1, 3.73, 3.57] } };
  const room = { id: 'room', type: 'reserve-test', label: 'Réserve', x: 0, z: -1.35, dimensions: { size: [1, 2.5, 1] } };
  assert.equal(context.collidesWithScene(led, [room], led.id, 4, 4), true);
  assert.equal(context.collidesWithScene(room, [led], room.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...led, x: 1.65 }, [], led.id, 4, 4), true);
  assert.equal(context.collidesWithScene({ ...led, z: .3 }, [], led.id, 4, 4), true);
  assert.equal(context.placeSignatureArchAgainstBackWall(led, [], 4, 3.62), null);
  const clear = context.placeSignatureArchAgainstBackWall(led, [room], 4, 4);
  assert.ok(clear);
  assert.equal(context.collidesWithScene(clear, [room], led.id, 4, 4), false);
  assert.equal(context.resolveSignatureLedArchPlacements([led, room], 4, 4)[0].x, clear.x);
});

test('high signs stay 50 cm back from all four stand edges, regardless of walls', () => {
  const context = collisionContext();
  const sign = { label: 'Enseigne haute', dimensions: { size: [2, 1, 1], ceilingMounted: true }, rotation: 90 };
  const bounds = context.itemPlacementBounds(sign);
  assert.ok(Math.abs(bounds.maxX - .5) < 1e-9);
  assert.ok(Math.abs(bounds.maxZ - 1) < 1e-9);
  for (const layout of ['back', 'left', 'right', 'u']) {
    const [region] = context.ceilingPlacementRegions(4, 4, layout, bounds, true);
    assert.ok(Math.abs(region.minX + 1) < 1e-9, layout);
    assert.ok(Math.abs(region.maxX - 1) < 1e-9, layout);
    assert.ok(Math.abs(region.minZ + .5) < 1e-9, layout);
    assert.ok(Math.abs(region.maxZ - .5) < 1e-9, layout);
    assert.equal(context.ceilingPlacementRegions(1.5, 2.5, layout, bounds, true).length, 0);
  }
  for (const size of [1, 2]) {
    const sign = { label: `Enseigne Haute ${size}m`, rotation: 0, dimensions: { size: [.2, 1, .3], ceilingMounted: true } };
    const physical = context.itemPlacementBounds(sign);
    assert.deepEqual({ ...physical }, { minX: -size / 2, maxX: size / 2, minZ: -size / 2, maxZ: size / 2 });
    const [region] = context.ceilingPlacementRegions(4, 4, 'u', physical, true, .75);
    assert.ok(Math.abs(region.maxX - (1.25 - size / 2)) < 1e-9);
    assert.equal(region.maxX, region.maxZ);
  }
  const square = context.itemPlacementBounds({ ...sign, rotation: 0, dimensions: { size: [2, 1, 2], ceilingMounted: true } });
  const catalogueSign = { type: 'asset-enseigne-haute-aluminium-2000x2000x1000mm-ht', label: 'Enseigne Haute 2m',
    rotation: 0, dimensions: { size: [2.01, 5.8, 2.02], ceilingMounted: true } };
  const catalogueBounds = context.itemPlacementBounds(catalogueSign);
  assert.deepEqual({ ...context.ceilingPlacementRegions(5, 3, 'u', catalogueBounds, true, .5)[0] },
    { minX: -1, maxX: 1, minZ: 0, maxZ: 0 });
  assert.equal(context.ceilingPlacementRegions(5, 2.99, 'u', catalogueBounds, true, .5).length, 0);
  assert.equal(context.ceilingPlacementRegions(5, 3, 'u', catalogueBounds, true, .51).length, 0);
  const larger = { ...catalogueSign, dimensions: { ...catalogueSign.dimensions, size: [2.01, 5.8, 2.08] } };
  assert.equal(context.ceilingPlacementRegions(5, 3, 'u', context.itemPlacementBounds(larger), true, .5).length, 0);
  const [exactFit] = context.ceilingPlacementRegions(3, 3, 'u', square, true);
  assert.deepEqual({ ...exactFit }, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 });
  assert.equal(context.ceilingPlacementRegions(3, 3, 'u', context.itemPlacementBounds({ ...sign, rotation: 45, dimensions: { size: [2, 1, 2], ceilingMounted: true } }), true).length, 0);
});

test('horizontal LED walls cannot mount on reserve partitions, clip stand edges or overlap a reserve', () => {
  const context = collisionContext();
  Object.assign(context, {
    isTelevisionItem: () => false, isSpotWallItem: () => false, isWallTopSnapItem: () => false, isLedRailEntry: () => false,
    isLockedPlacementRule: () => false, applyPlacementRule: (item) => item, floorItemBaseY: () => 0,
    wallItemSnapForItem: () => .1, wallFromDrag: () => 'back',
    objectWallFromDrag: () => { throw new Error('The horizontal LED wall must not snap to object walls'); },
  });
  for (const name of ['wallDragPatch', 'constrainItem', 'placeWallItemInFreeSpot', 'collidesWithWallItems', 'shouldIgnoreWallCollision', 'floorItemWallCollisionBox', 'wallBoxesOverlap', 'resolveHorizontalLedWallPlacements']) loadFunction(name, context);
  const led = {
    id: 'horizontal', type: 'asset-mur-led-horizontal-mvghovis', label: 'Mur LED Horizontal',
    isWallItem: true, wall: 'back', x: -1.7, modelUrl: '/mur-led-horizontal.glb', modelSize: [2.59, 2.5, .2],
  };
  const room = { id: 'reserve-led', label: 'Réserve', x: -2.35, z: -1.4, modelSize: [1.18, 2.5, 1.06] };
  const invalid = { ...led, wall: 'object-wall:reserve-led:front' };
  assert.equal(context.wallDragPatch({ x: -2, z: -1 }, led, [room, led], 6, 4, 'u').wall, 'back');
  assert.equal(context.collidesWithScene(invalid, [room], led.id, 6, 4), true);
  assert.equal(context.collidesWithScene(led, [room], led.id, 6, 4), true);
  assert.equal(context.collidesWithScene(room, [led], room.id, 6, 4), true);
  assert.equal(context.collidesWithScene({ ...led, wall: 'left', x: 1.4 }, [], led.id, 6, 4), true);
  const [, repaired] = context.resolveHorizontalLedWallPlacements([room, invalid], 6, 4, 'u');
  assert.equal(repaired.wall, 'back');
  assert.equal(context.collidesWithScene(repaired, [room], led.id, 6, 4), false);
  const edge = context.constrainItem({ ...led, x: -10 }, 6, 4, 'u');
  assert.ok(Math.abs(context.horizontalLedWallFootprint(edge, 6, 4).minX + 2.94) < 1e-9);
});

test('Manual reserve movement uses the new collision guard and retains its position on failure', () => {
  const context = collisionContext();
  Object.assign(context, {
    resolveSurfaceAttachments: (items) => items,
    releasePlacementRuleForManualEdit: (item) => item,
    constrainItem: (item) => item,
    stableCartValue: JSON.stringify,
  });
  loadFunction('isSameSceneTransform', context);
  loadFunction('updateSceneItemWithCollision', context);
  const items = [{ ...reserve, x: 0 }, head];
  assert.equal(context.updateSceneItemWithCollision(items, reserve.id, { x: 0.3 }, 4, 4, 'back'), items);
  assert.equal(context.updateSceneItemWithCollision(items, reserve.id, { x: 0.2 }, 4, 4, 'back')[0].x, 0.2);
});

test('Automatic back-wall reserves cannot be moved into a full head', () => {
  const context = collisionContext();
  const automaticReserve = { ...reserve, autoReserve: true, x: 0 };
  let overrides = {};
  Object.assign(context, {
    sceneItems: [automaticReserve, head], visibleSceneItems: [automaticReserve, head], manualHydratedItems: [], automaticPartitionHeadItems: [head],
    automaticLedItems: [], automaticSpotItems: [], isAutomaticLedRailItem: () => false,
    width: 4, depth: 4, layout: 'back', genericCarpetFootprintEnabled: false,
    readOnly: false, effectiveAdminViewer: false, isSignatureStand: false,
    itemSystemTransformLocked: () => true, canApplyAutomaticReservePatch: () => true,
    itemRotationLocked: () => false, itemUserLocked: (item) => item.userLocked, stableCartValue: JSON.stringify,
    automaticReserveBackWallCandidate: (item, patch) => ({ ...item, ...patch }),
    pickReserveItemOverride: (item) => ({ x: item.x, z: item.z }),
    setReserveItemOverrides: (update) => { overrides = update(overrides); },
  });
  loadFunction('isSameSceneTransform', context);
  loadFunction('resolveAutomaticReserveBackWallDrag', context);
  const start = source.indexOf('  const updateItem = (id, patch, dragging = false) => {');
  const end = source.indexOf('    setItems((current) => {\n      const parkedBins', start);
  vm.runInContext(`${source.slice(start, end)}\n};`, context);
  vm.runInContext("updateItem('reserve', { x: 0.3 })", context);
  assert.deepEqual(overrides, {});
  vm.runInContext("updateItem('reserve', { x: 0.2 })", context);
  assert.equal(overrides.reserve.x, 0.2);
});

test('Changing arch variants preserves images and rejects an impossible replacement without removing the old arch', () => {
  const context = collisionContext();
  let items = [{ ...arch, options: { imageUrl: 'customer-image' } }];
  let message = '';
  let selectedId = '';
  Object.assign(context, {
    readOnly: false, isSignatureStand: true, signatureArchItem: items[0],
    signatureArchColor: {}, selectedCarpetFootprintColor: {}, signatureArchColorOptions: () => ({}),
    blockAssetPlacement: () => false,
    width: 4, depth: 4, layout: 'back', automaticReserveItems: [], automaticMeterCoverItems: [], automaticPartitionHeadItems: [head],
    makeItem: (type, width, depth, layout, entry) => ({ ...entry, id: 'new-arch', x: 0, z: 0 }),
    setItems: (update) => { items = update(items); },
    setSelectedId: (id) => { selectedId = id; },
    showPlacementMessage: (text) => { message = text; },
    placementErrorMessage: () => 'No space available',
    window: { setTimeout: (callback) => callback() },
    entry: { ...arch, type: 'arch-suspension', label: 'Arche Totem + Plafond Suspension' },
  });
  const start = source.indexOf('  const selectSignatureArchVariant = (entry) => {');
  const end = source.indexOf('\n  const moveSignatureArchToWall =', start);
  vm.runInContext(source.slice(start, end), context);
  vm.runInContext('selectSignatureArchVariant(entry)', context);
  assert.equal(items.length, 1);
  assert.equal(items[0].type, 'arch-suspension');
  assert.equal(items[0].options.imageUrl, 'customer-image');
  assert.equal(selectedId, arch.id);
  const previous = items;
  context.entry = { ...context.entry, dimensions: { size: [5, 3.6, 2.4] } };
  vm.runInContext('selectSignatureArchVariant(entry)', context);
  assert.equal(items, previous);
  assert.equal(message, 'No space available');
});


test('Signature and SIAE back-wall heads meet the exact scene edge, including half-centimetre centers', () => {
  const api = collisionContext();
  for (const pack of ['Signature', 'SIAE']) for (const width of [4, 5, 5.25]) for (const side of ['left','right']) {
    const item = { type: `head-${pack}-${side}`, label: `Tête de cloison ${pack} ${side === 'left' ? 'Gauche' : 'Droite'}`, dimensions: { size: pack === 'Signature' ? [.11, 2.99, .61] : [1.11, 2.99, .11] }, placementRule: { id: `outer-${side}`, locked: true } };
    const position = api.applyWallPlacementRule(item, width, 4, 'back');
    const bounds = api.wallItemAxisBounds(position, 'back');
    const edge = position.x + (side === 'left' ? bounds.min : bounds.max);
    assert.ok(Math.abs(edge - (side === 'left' ? -width / 2 : width / 2)) < 1e-8, `${pack} ${width} ${side}: ${edge}`);
  }
});

test('Signature heads touch the inner wall face on both sides of every layout',()=>{
 const api=collisionContext();
 for(const layout of ['back','left','right','u'])for(const width of [4,5.25])for(const side of ['left','right']){
  const item={type:'head-signature',label:'Tête de cloison Signature',modelUrl:'/head.glb',dimensions:{size:[.11,2.99,.61]},placementRule:{id:`outer-${side}`,locked:true}};
  const placed=api.applyWallPlacementRule(item,width,3,layout),position=api.screenWorldPosition(placed,width,3,[]),rotation=api.wallMountedItemRotation(placed);
  const transform=new Matrix4().makeRotationY(rotation);transform.setPosition(...position);
  const box=new Box3(new Vector3(-.055,0,-.305),new Vector3(.055,2.99,.305)).applyMatrix4(transform);
  const gap=placed.wall==='back'?box.min.z-(-1.5+.06):placed.wall==='left'?box.min.x-(-width/2+.06):(width/2-.06)-box.max.x;
  assert.ok(Math.abs(gap)<1e-9,`${layout} ${width} ${side}: gap ${gap}`);
 }
});

test('fixed Signature heads meet the exact wall end instead of the 10cm accessory grid', () => {
  const api = collisionContext();
  for (const depth of [3, 3.015, 3.5]) for (const wall of ['left', 'right']) {
    const item = { label: 'Tête de cloison Signature', dimensions: { size: [.16, 2.5, .5] }, placementRule: { id: `outer-${wall}`, locked: true } };
    const placed = api.applyWallPlacementRule(item, 6, depth, wall);
    const limits = api.wallAxisLimits(wall, 6, depth);
    const bounds = api.wallItemAxisBounds(placed, wall);
    assert.ok(Math.abs(placed.x + bounds.max - limits.max) < 1e-9, 'No artificial gap beyond the 50cm head');
    if (depth === 3) assert.equal(placed.x, 1.31);
  }
});

test('Legacy draft seats are repaired without preset-size metadata; confirmed scenes remain unchanged', () => {
  const context = collisionContext();
  Object.assign(context, {
    isIncludedSceneItem: (item) => item.included,
    isHiddenIncludedCounterItem: () => false,
    isWoodReceptionDeskItem: (item) => item.id === 'counter',
    itemPlacementLocked: () => false,
    itemUserLocked: (item) => item.userLocked,
    itemSystemTransformLocked: () => false,
    placementRegions: () => [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }],
    placeItemInFreeSpot(item, blockers, width, depth, layout) {
      assert.equal(context.collidesWithScene(item, blockers, item.id, width, depth), true);
      const next = { ...item, z: .7 };
      assert.equal(context.collidesWithScene(next, blockers, item.id, width, depth), false);
      return next;
    },
  });
  loadFunction('fitGeneratedPresetFurniture', context);
  const items = [
    { id: 'counter', included: true, x: 0, z: 0, dimensions: { size: [1, 1, .6], collisionEnabled: false } },
    { id: 'seat', label: 'Tabouret', included: true, x: 0, z: 0, dimensions: { size: [.4, .8, .4] },
      options: { presetPositionResolved: true } },
    { id: 'added-seat', label: 'Tabouret', x: 1.5, z: 0, dimensions: { size: [.4, .8, .4] } },
  ];
  const repaired = context.fitGeneratedPresetFurniture(items, [], { client_status: 'draft' }, 4, 4, 'back');
  assert.equal(repaired[0], items[0]);
  assert.equal(repaired[1].z, .7);
  assert.equal(repaired[2], items[2]);
  assert.equal(context.fitGeneratedPresetFurniture(repaired, [], { client_status: 'draft' }, 4, 4, 'back'), repaired);
  assert.equal(context.fitGeneratedPresetFurniture(items, [], { client_status: 'configured' }, 4, 4, 'back'), items);
});

test('Reserve appliances fit at floor level; only the 140 L fridge fits beneath the shelf', () => {
  const context = collisionContext();
  const room = {
    ...reserve, id: 'auto-reserve-medium', x: 0, z: 0, autoReserve: true, isGroup: true,
    children: [
      { label: 'Cloison', x: -.53, dimensions: { size: [.06, 2.5, 1.06] } },
      { label: 'Cloison', x: .53, dimensions: { size: [.06, 2.5, 1.06] } },
      { label: 'Cloison', z: -.53, dimensions: { size: [1.06, 2.5, .06] } },
      { label: 'Cloison', z: .53, dimensions: { size: [1.06, 2.5, .06] } },
      { id: 'shelves', label: 'Bloc 3 Étagères + Multiprise', z: -.32, dimensions: { size: [.95, 1.84, .33] } },
    ],
  };
  Object.assign(context, { isWallTopSnapItem: () => false, clamp: (v, min, max) => Math.min(max, Math.max(min, v)) });
  for (const name of ['isStorageCabinetSceneItem', 'canSupportCountertopAccessory', 'reserveShelfSupports', 'accessoryFitsSurface',
    'fitsCountertopSupport', 'countertopSupportTop', 'snapCoffeeToReserveShelf', 'detachCountertopAccessory', 'placeCountertopAccessory', 'resolveSurfaceAttachments']) loadFunction(name, context);
  const lowFridge = { id: 'fridge', type: 'asset-frigo-140l', label: '140 L', x: 0, z: -.17,
    dimensions: { size: [.63, .86, .56] } };
  const highFridge = { ...lowFridge, dimensions: { size: [.63, 1.10, .56] } };
  const fountain = { id: 'water', label: 'Fontaine à eau', x: 0, z: .24, dimensions: { size: [.50, 1.6, .42] } };
  const coffee = { id: 'coffee', label: 'Machine à café', x: 0, z: -.32, dimensions: { size: [.5, .25, .32] } };
  const blocked = (item, blockers = [room]) => context.collidesWithScene(item, blockers, item.id, 4, 4);

  assert.equal(blocked(lowFridge), false);
  assert.equal(blocked(highFridge), true);
  assert.equal(blocked({ ...lowFridge, x: .21 }), true, 'Cannot pass through the side wall');
  assert.equal(blocked(fountain), false);
  assert.equal(blocked({ ...fountain, z: -.14 }), true, 'Tall object cannot pass through the shelf');
  const onFloor = context.placeCountertopAccessory({ ...coffee, z: .21 }, [room]);
  assert.equal(onFloor.y, 0);
  assert.equal(blocked(onFloor), false);
  assert.equal(blocked(onFloor, [room, fountain]), true, 'Other equipment still blocks floor placement');

  const onShelf = context.placeCountertopAccessory({ ...coffee, z: -.30 }, [room]);
  assert.equal(onShelf.z, coffee.z);
  assert.equal(onShelf.y, 1.8);
  assert.equal(blocked(onShelf, [room, lowFridge]), false, 'Coffee can sit above the fridge');
  assert.equal(context.placeCountertopAccessory({ ...coffee, dimensions: { size: [.5, .25, .35] } }, [room]).y, 0);
  assert.equal(context.resolveSurfaceAttachments([onShelf], true)[0], onShelf, 'Hydration preserves placement until the reserve is assembled');
  const [moved] = context.resolveSurfaceAttachments([onShelf, { ...room, x: 1 }]);
  assert.equal(moved.x, 1);
  assert.equal(moved.y, 1.8);
  assert.equal(context.resolveSurfaceAttachments([moved])[0].surfaceHostId, null);
});

test('A shallow U stand can use either side wall, and carpet extends only into an open aisle', () => {
  const context = collisionContext();
  Object.assign(context, { signatureArchCenterZ: .25, signatureArchFootprintOverflow: .5 });
  for (const name of ['signatureArchFootprintLocalZ', 'signatureArchFootprintWorldCenter', 'signatureArchFootprintDimensions']) loadFunction(name, context);
  const model = { ...arch, label: 'Arche Signature 2m', dimensions: { size: [1.1, 3.64, 2.52] } };
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} / ${expected}`);
  const width = 5, depth = 2.2;
  assert.equal(context.signatureArchFitsWall(model, 'back', width, depth, 'u'), false);
  for (const side of ['left', 'right']) {
    assert.equal(context.signatureArchFitsWall(model, side, width, depth, 'u'), true);
    assert.equal(context.signatureArchFitsWall(model, side, 2.6, depth, 'u'), false, 'Opposite wall must not be crossed');
    const onOpenSide = context.placeSignatureArchOnWall(model, side, [], width, depth, side);
    const openStrip = context.signatureArchFootprintDimensions(onOpenSide, depth, width, false, side);
    const worldOpen = context.signatureArchFootprintWorldCenter(onOpenSide, openStrip.centerX, openStrip.centerZ);
    close(openStrip.depth, width + .5);
    close(worldOpen.x, side === 'left' ? .25 : -.25);
    const inU = context.placeSignatureArchOnWall({ ...model, z: depth / 2 }, side, [], width, depth, 'u');
    const uStrip = context.signatureArchFootprintDimensions(inU, depth, width, false, 'u');
    const worldU = context.signatureArchFootprintWorldCenter(inU, uStrip.centerX, uStrip.centerZ);
    close(uStrip.depth, width);
    close(worldU.z + uStrip.width / 2, depth / 2 + .5);
    const raisedStrip = context.signatureArchFootprintDimensions(inU, depth, width, true, 'u');
    close(raisedStrip.width, 1.1);
    close(raisedStrip.depth, width);
  }
});
