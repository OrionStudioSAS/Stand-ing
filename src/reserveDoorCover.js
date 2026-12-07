import { BackSide, Box3, BufferGeometry, ClampToEdgeWrapping, Float32BufferAttribute, FrontSide, Mesh, Vector3 } from 'three';

export const reserveDoorCoverType = 'asset-porte-trad-droite-1000x2500mm-ht-poignee-droite--mx7jw05j';
const wallOverlap = .06;

function reserveDoorCoverOverlap(group) {
  const placement = typeof group.placementRule === 'string' ? group.placementRule : group.placementRule?.id;
  const label = `${group.label || ''} ${group.type || ''}`.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]/g, ' ');
  const rightCorner = placement === 'back-right' || (!placement && /arriere droite|fond droit/.test(label));
  const leftCorner = placement === 'back-left' || (!placement && /arriere gauche|fond gauche/.test(label));
  return { left: rightCorner ? 0 : wallOverlap, right: leftCorner ? 0 : wallOverlap };
}

function reserveDoorCoverSize({ left, right }) {
  return { width: Math.round((1 + left + right) * 100) / 100, height: 2.5 };
}

function coverId(group, child) {
  return `reserve-door:${group.id}:${child.id}`;
}

export function reserveDoorCoverSurfaces(groups = []) {
  const surfaces = groups.flatMap((group) => (group.children || [])
    .filter((child) => child.type === reserveDoorCoverType && child.id && group.id)
    .map((child) => {
      const { width, height } = reserveDoorCoverSize(reserveDoorCoverOverlap(group));
      const angle = Number(group.rotation || 0) * Math.PI / 180;
      const x = Number(child.x || 0), z = Number(child.z || 0);
      return {
        id: coverId(group, child), label: 'Porte de réserve', kind: 'reserve-door',
        width, visibleWidth: width, height,
        position: [
          Number(group.x || 0) + x * Math.cos(angle) + z * Math.sin(angle),
          Number(group.y || 0) + Number(child.y || 0) + height / 2,
          Number(group.z || 0) - x * Math.sin(angle) + z * Math.cos(angle),
        ],
      };
    }));
  return surfaces.length > 1
    ? surfaces.map((surface, index) => ({ ...surface, label: `${surface.label} ${index + 1}` }))
    : surfaces;
}

export function reserveDoorOutsideSide(child, bounds) {
  if (!bounds) return 1;
  const x = (bounds.minX + bounds.maxX) / 2 - Number(child.x || 0);
  const z = (bounds.minZ + bounds.maxZ) / 2 - Number(child.z || 0);
  const angle = Number(child.rotation || 0) * Math.PI / 180;
  const frame = child.dimensions?.wallCoverFrameBounds;
  const frameZ = frame ? (frame.minZ + frame.maxZ) / 2 : 0;
  // The door is offset from the solid frame in the GLB. Compare the room center
  // with the frame plane, using the door's local normal within the group.
  return x * Math.sin(angle) + z * Math.cos(angle) > frameZ ? -1 : 1;
}

export function reserveDoorWithCover(child, group, covers, structuralBounds) {
  if (child.type !== reserveDoorCoverType) return child;
  const cover = covers?.[coverId(group, child)];
  if (!cover?.enabled) return child;
  const overlap = reserveDoorCoverOverlap(group);
  return { ...child, reserveDoorCover: {
    ...cover, side: reserveDoorOutsideSide(child, structuralBounds), overlap, size: reserveDoorCoverSize(overlap),
  } };
}

export function refreshReserveDoorCoverChild(child, templateChildren) {
  if (child.type === reserveDoorCoverType || !child.type?.startsWith('asset-porte-trad-')) return child;
  const template = templateChildren.find((candidate) => candidate.id === child.id && candidate.type === reserveDoorCoverType);
  if (!template) return child;
  return {
    ...child,
    ...template,
    options: { ...template.options, ...child.options },
    dimensions: { ...template.dimensions, depthLocked6cm: child.dimensions?.depthLocked6cm ?? template.dimensions?.depthLocked6cm },
  };
}

function reserveDoorCoverMaterialRole(name = '', side = 1) {
  if (side === -1) {
    if (/^porte_trad(?:\.\d+)?$/i.test(name)) return 'leaf';
    if (/^meshfabric_b01_18cm_1(?:\.\d+)?$/i.test(name)) return 'surround';
  } else {
    if (/^wallpaint_simple_reflective_1(?:\.\d+)?$/i.test(name)) return 'leaf';
    if (/^meshfabric_b01_18cm(?:\.\d+)?$/i.test(name)) return 'surround';
  }
  return null;
}

export function isReserveDoorCoverMaterial(name, side) {
  return Boolean(reserveDoorCoverMaterialRole(name, side));
}

export function isReserveDoorSurroundMaterial(name) {
  return reserveDoorCoverMaterialRole(name, 1) === 'surround'
    || reserveDoorCoverMaterialRole(name, -1) === 'surround';
}

export function projectReserveDoorCoverTexture(model, sourceTexture, side = 1, overlap = { left: 0, right: 0 }) {
  const panel = new Box3();
  const targets = [];
  let surroundMaterial;
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return;
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      .filter((material) => material?.map === sourceTexture && isReserveDoorCoverMaterial(material.name, side));
    if (!materials.length) return;
    const surround = materials.find((material) => reserveDoorCoverMaterialRole(material.name, side) === 'surround');
    if (surround) {
      panel.expandByObject(mesh, true);
      surroundMaterial = surround;
    }
    targets.push({ mesh, materials });
  });
  const height = panel.max.y - panel.min.y;
  if (!(panel.max.x > panel.min.x && height > 0)) return;
  const printMin = panel.min.x - (side === -1 ? overlap.right : overlap.left);
  const printMax = panel.max.x + (side === -1 ? overlap.left : overlap.right);
  const printU = x => side === -1 ? (printMax - x) / (printMax - printMin) : (x - printMin) / (printMax - printMin);

  // Project one print over the two front materials. Preserve the tiled UVs of the original model.
  const texture = sourceTexture.clone();
  texture.channel = 1;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.flipY = false;
  texture.needsUpdate = true;
  const point = new Vector3();
  const resources = [texture];
  for (const { mesh, materials } of targets) {
    const positions = mesh.geometry.getAttribute('position');
    const uv = new Float32BufferAttribute(new Float32Array(positions.count * 2), 2);
    for (let i = 0; i < positions.count; i += 1) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      uv.setXY(i, printU(point.x), (panel.max.y - point.y) / height);
    }
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('uv1', uv);
    resources.push(mesh.geometry);
    for (const material of materials) {
      material.map = texture;
      // The GLB leaf uses the same winding on both surfaces; the rear leaf
      // must be shown from its back, while both surround meshes face outward.
      material.side = side === -1 && reserveDoorCoverMaterialRole(material.name, side) === 'leaf' ? BackSide : FrontSide;
      if (material.emissiveMap === sourceTexture) material.emissiveMap = texture;
      material.needsUpdate = true;
    }
  }
  // The added strips share the same projection, so the print continues without seams.
  const z = side === -1 ? panel.min.z - .004 : panel.max.z + .004;
  const toLocal = model.matrixWorld.clone().invert();
  for (const [left, right] of [[printMin, panel.min.x], [panel.max.x, printMax]]) {
    if (right <= left) continue;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([
      left, panel.min.y, z, right, panel.min.y, z, right, panel.max.y, z, left, panel.max.y, z,
    ], 3));
    geometry.setAttribute('uv1', new Float32BufferAttribute([
      printU(left), 1, printU(right), 1, printU(right), 0, printU(left), 0,
    ], 2));
    geometry.setIndex(side === -1 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    geometry.computeVertexNormals();
    geometry.applyMatrix4(toLocal);
    const strip = new Mesh(geometry, surroundMaterial);
    strip.name = 'reserve-door-cover-overlap';
    strip.receiveShadow = true;
    model.add(strip);
    resources.push(geometry);
  }
  return resources;
}
