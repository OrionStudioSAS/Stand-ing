export const imageFitModes = Object.freeze(['cover', 'contain', 'fill']);
export const defaultImageFraming = Object.freeze({ imageZoom: 1, imageOffsetX: 0, imageOffsetY: 0, imageFit: '' });

export function normalizeImageFraming(value = {}) {
  value ||= {};
  const zoom = Number(value.imageZoom);
  const offsetX = Number(value.imageOffsetX);
  const offsetY = Number(value.imageOffsetY);
  const imageFit = imageFitModes.includes(value.imageFit) ? value.imageFit : '';
  return {
    imageZoom: !imageFit && Number.isFinite(zoom) && zoom > 0 ? Math.min(3, Math.max(0.5, zoom)) : 1,
    imageOffsetX: Number.isFinite(offsetX) ? Math.min(100, Math.max(-100, offsetX)) : 0,
    imageOffsetY: Number.isFinite(offsetY) ? Math.min(100, Math.max(-100, offsetY)) : 0,
    imageFit,
  };
}

export function framedImageRect(imageWidth, imageHeight, targetWidth, targetHeight, options = {}) {
  const width = Math.max(1, Number(imageWidth) || 1);
  const height = Math.max(1, Number(imageHeight) || 1);
  const frameWidth = Math.max(1, Number(targetWidth) || 1);
  const frameHeight = Math.max(1, Number(targetHeight) || 1);
  const framing = normalizeImageFraming(options);
  const fit = framing.imageFit || options.fit;
  const fitScale = fit === 'contain'
    ? Math.min(frameWidth / width, frameHeight / height)
    : Math.max(frameWidth / width, frameHeight / height);
  const drawWidth = (fit === 'fill' ? frameWidth : width * fitScale) * framing.imageZoom;
  const drawHeight = (fit === 'fill' ? frameHeight : height * fitScale) * framing.imageZoom;
  return {
    x: (frameWidth - drawWidth) / 2 + framing.imageOffsetX * frameWidth / 100,
    y: (frameHeight - drawHeight) / 2 + framing.imageOffsetY * frameHeight / 100,
    width: drawWidth,
    height: drawHeight,
  };
}
