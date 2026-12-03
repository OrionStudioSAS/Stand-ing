import { BackSide, Box3, ClampToEdgeWrapping, Float32BufferAttribute, FrontSide, Vector3 } from 'three';

export const reserveDoorCoverType = 'asset-porte-trad-droite-1000x2500mm-ht-poignee-droite--mx7jw05j';
export const reserveDoorCoverSize = { width: 1, height: 2.5 };

function coverId(group, child) {
  return `reserve-door:${group.id}:${child.id}`;
}

export function reserveDoorCoverSurfaces(groups = []) {
  const surfaces = groups.flatMap((group) => (group.children || [])
    .filter((child) => child.type === reserveDoorCoverType && child.id && group.id)
    .map((child) => {
      const angle = Number(group.rotation || 0) * Math.PI / 180;
      const x = Number(child.x || 0), z = Number(child.z || 0);
      return {
        id: coverId(group, child), label: 'Porte de réserve', kind: 'reserve-door',
        width: reserveDoorCoverSize.width, visibleWidth: reserveDoorCoverSize.width, height: reserveDoorCoverSize.height,
        position: [
          Number(group.x || 0) + x * Math.cos(angle) + z * Math.sin(angle),
          Number(group.y || 0) + Number(child.y || 0) + reserveDoorCoverSize.height / 2,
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
  return cover?.enabled ? { ...child, reserveDoorCover: { ...cover, side: reserveDoorOutsideSide(child, structuralBounds) } } : child;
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

export function projectReserveDoorCoverTexture(model, sourceTexture, side = 1) {
  const panel = new Box3();
  const targets = [];
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return;
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      .filter((material) => material?.map === sourceTexture && isReserveDoorCoverMaterial(material.name, side));
    if (!materials.length) return;
    if (materials.some((material) => reserveDoorCoverMaterialRole(material.name, side) === 'surround')) panel.expandByObject(mesh, true);
    targets.push({ mesh, materials });
  });
  const width = panel.max.x - panel.min.x;
  const height = panel.max.y - panel.min.y;
  if (!(width > 0 && height > 0)) return;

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
      const u = (point.x - panel.min.x) / width;
      uv.setXY(i, side === -1 ? 1 - u : u, (panel.max.y - point.y) / height);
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
  return resources;
}
