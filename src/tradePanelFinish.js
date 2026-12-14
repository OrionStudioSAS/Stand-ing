import { Float32BufferAttribute, MeshStandardMaterial, Vector3 } from 'three';

export function reservePartitionDoorEnds(partition, width, doors) {
  const angle = Number(partition.rotation || 0) * Math.PI / 180;
  return [-1, 1].filter(sign => doors.some(door => {
    const frame = door.dimensions?.wallCoverFrameBounds;
    if (!frame) return false;
    const doorAngle = Number(door.rotation || 0) * Math.PI / 180;
    if (Math.abs(Math.cos(angle - doorAngle)) > .1) return false;
    const x = Number(partition.x || 0) + sign * width / 2 * Math.cos(angle) - Number(door.x || 0);
    const z = Number(partition.z || 0) - sign * width / 2 * Math.sin(angle) - Number(door.z || 0);
    const alongDoor = x * Math.cos(doorAngle) - z * Math.sin(doorAngle);
    const acrossDoor = x * Math.sin(doorAngle) + z * Math.cos(doorAngle);
    return Math.min(Math.abs(alongDoor - frame.minX), Math.abs(alongDoor - frame.maxX)) <= .045
      && acrossDoor >= frame.minZ - .015 && acrossDoor <= frame.maxZ + .015;
  }));
}

// Some catalog panels share one material between their broad faces and cut edges.
export function whitenTradePanelEdges(model, isPanelMaterial, cottonEnds = [], cottonMaterial = null, whiteBase = false) {
  const resources = [];
  model.updateMatrixWorld(true);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  model.traverse(mesh => {
    const geometry = mesh.geometry;
    const position = geometry?.getAttribute('position');
    if (!mesh.isMesh || !position) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.some(isPanelMaterial)) return;
    const index = geometry.getIndex();
    const groups = Array.isArray(mesh.material) && geometry.groups.length ? geometry.groups
      : [{ start: 0, count: index?.count ?? position.count, materialIndex: 0 }];
    const ranges = [];
    const whiteIndex = materials.length;
    const cottonIndex = whiteIndex + 1;
    let hasEdge = false;
    let hasCotton = false;
    for (const { start, count, materialIndex } of groups) {
      const panel = isPanelMaterial(materials[materialIndex]);
      for (let i = start; i + 2 < start + count; i += 3) {
        let next = materialIndex;
        if (panel) {
          a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
          const end = Math.sign(a.x + b.x + c.x);
          const normal = b.sub(a).cross(c.sub(a)).normalize();
          if (whiteBase || Math.abs(normal.z) < .6) {
            const cotton = cottonMaterial && Math.abs(normal.x) > .9 && cottonEnds.includes(end);
            next = cotton ? cottonIndex : whiteIndex;
            hasEdge = true;
            hasCotton ||= Boolean(cotton);
          }
        }
        const last = ranges.at(-1);
        if (last && last.materialIndex === next && last.start + last.count === i) last.count += 3;
        else ranges.push({ start: i, count: 3, materialIndex: next });
      }
    }
    if (!hasEdge) return;
    mesh.geometry = hasCotton && whiteBase && index ? geometry.toNonIndexed() : geometry.clone();
    mesh.geometry.clearGroups();
    ranges.forEach(({ start, count, materialIndex }) => mesh.geometry.addGroup(start, count, materialIndex));
    if (hasCotton && whiteBase) {
      // These short faces run along local Z, not X. Use the same upright metric
      // grain as the cotton around the door, rather than the imported edge UVs.
      const vertices = mesh.geometry.getAttribute('position');
      const uv = mesh.geometry.getAttribute('uv') || new Float32BufferAttribute(new Float32Array(vertices.count * 2), 2);
      for (const { start, count, materialIndex } of ranges) {
        if (materialIndex !== cottonIndex) continue;
        for (let i = start; i < start + count; i += 1) {
          a.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
          const v = a.y / 2.5;
          uv.setXY(i, .5 - Math.sign(a.x) * a.z, cottonMaterial.map?.flipY ? v : 1 - v);
        }
      }
      uv.needsUpdate = true;
      mesh.geometry.setAttribute('uv', uv);
    }
    const edge = whiteTradePanelMaterial(materials.find(isPanelMaterial), 'White panel edge');
    mesh.material = hasCotton ? [...materials, edge, cottonMaterial] : [...materials, edge];
    resources.push(mesh.geometry, edge);
  });
  return resources;
}

export function whiteTradePanelMaterial(source, name = source.name) {
  return new MeshStandardMaterial({ name, color: '#ffffff', roughness: .78, side: source.side });
}

export function projectDoorFabricUV(model, texture) {
  const resources = [];
  model.updateMatrixWorld(true);
  const point = new Vector3();
  model.traverse(mesh => {
    const position = mesh.geometry?.getAttribute('position');
    if (!mesh.isMesh || !position || mesh.material?.map !== texture) return;
    const uv = new Float32BufferAttribute(new Float32Array(position.count * 2), 2);
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      uv.setXY(i, point.x + .5, 1 - point.y / 2.5);
    }
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('uv', uv);
    resources.push(mesh.geometry);
  });
  return resources;
}
