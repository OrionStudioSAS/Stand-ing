import { Float32BufferAttribute, MeshStandardMaterial, Vector3 } from 'three';

// Some catalog panels share one material between their broad faces and cut edges.
export function whitenTradePanelEdges(model, isPanelMaterial) {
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
    let hasEdge = false;
    for (const { start, count, materialIndex } of groups) {
      const panel = isPanelMaterial(materials[materialIndex]);
      for (let i = start; i + 2 < start + count; i += 3) {
        let next = materialIndex;
        if (panel) {
          a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
          const normal = b.sub(a).cross(c.sub(a)).normalize();
          if (Math.abs(normal.z) < .6) { next = whiteIndex; hasEdge = true; }
        }
        const last = ranges.at(-1);
        if (last && last.materialIndex === next && last.start + last.count === i) last.count += 3;
        else ranges.push({ start: i, count: 3, materialIndex: next });
      }
    }
    if (!hasEdge) return;
    mesh.geometry = geometry.clone();
    mesh.geometry.clearGroups();
    ranges.forEach(({ start, count, materialIndex }) => mesh.geometry.addGroup(start, count, materialIndex));
    const edge = whiteTradePanelMaterial(materials.find(isPanelMaterial), 'White panel edge');
    mesh.material = [...materials, edge];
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
