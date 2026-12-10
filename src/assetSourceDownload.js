function sourceUrl(value, base = globalThis.location?.href) {
  try {
    const url = new URL(value, base);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function urlFileName(url) {
  const name = url.pathname.split('/').at(-1);
  try { return decodeURIComponent(name); } catch { return name; }
}

async function fetchBlob(filename, url, fetchFile) {
  const response = await fetchFile(url.href);
  if (!response.ok) throw new Error(`Impossible de télécharger « ${filename} » (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.size) throw new Error(`Le fichier « ${filename} » est vide.`);
  return blob;
}

export async function makeAssetImageDownload(asset, fetchFile = globalThis.fetch) {
  const url = asset?.thumbnail_url && sourceUrl(asset.thumbnail_url);
  if (!url) throw new Error("Aucune image disponible pour cet objet.");
  const filename = urlFileName(url) || 'image-objet';
  return { filename, blob: await fetchBlob(filename, url, fetchFile) };
}

export function assetSourceFormat(asset) {
  const metadata = asset?.dimensions || {};
  if (metadata.isGroup || metadata.isColorGroup || metadata.isVariantGroup) return '';
  const model = asset?.model_url && sourceUrl(asset.model_url);
  return model ? /\.(glb|obj)$/i.exec(model.pathname)?.[1].toLowerCase() || '' : '';
}

function objFiles(asset, modelUrl) {
  const { storagePath, storageRoot, storagePaths, materialPath, materialUrl } = asset.dimensions || {};
  const modelFile = urlFileName(modelUrl);
  const encoded = path => path.split('/').map(encodeURIComponent).join('/');
  const root = storageRoot || (storagePath?.includes('/') ? storagePath.split('/')[0] : '');
  const relative = path => (root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path);
  const files = new Map([[storagePath ? relative(storagePath) : modelFile, modelUrl]]);
  if (storagePath && modelUrl.pathname.endsWith('/' + encoded(storagePath))) {
    const bucket = new URL(modelUrl);
    bucket.pathname = modelUrl.pathname.slice(0, -encoded(storagePath).length);
    bucket.search = '';
    bucket.hash = '';
    for (const path of [...(Array.isArray(storagePaths) ? storagePaths : []), materialPath].filter(Boolean)) {
      if ((!root || path.startsWith(root + '/')) && path !== storagePath) {
        files.set(relative(path), new URL(encoded(path), bucket));
      }
    }
  }
  const material = materialUrl && sourceUrl(materialUrl, modelUrl);
  if (material) files.set(materialPath ? relative(materialPath) : urlFileName(material), material);
  return [...files];
}

export async function makeAssetSourceDownload(asset, fetchFile = globalThis.fetch) {
  const format = assetSourceFormat(asset);
  if (!format) throw new Error('Aucun fichier 3D disponible pour cet asset.');
  const modelUrl = sourceUrl(asset.model_url);
  const name = urlFileName(modelUrl);
  if (format === 'glb') return { filename: name, blob: await fetchBlob(name, modelUrl, fetchFile) };
  const files = objFiles(asset, modelUrl);
  if (files.some(([path]) => path.includes('\\') || path.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error('Le dossier OBJ contient un chemin de fichier invalide.');
  }
  const { zipSync } = await import('fflate');
  const contents = await Promise.all(files.map(async ([path, url]) => {
    const blob = await fetchBlob(path, url, fetchFile);
    return [path, new Uint8Array(await blob.arrayBuffer())];
  }));
  const archive = zipSync(Object.fromEntries(contents), { level: 0 });
  return { filename: name.replace(/\.obj$/i, '.zip'), blob: new Blob([archive], { type: 'application/zip' }) };
}
