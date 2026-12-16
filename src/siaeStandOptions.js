export const thickCarpetRate = 22;
export const siaeSurfaceColorRate = 10;
export const siaeViscomMinArea = 25;
export const siaeViscomAssetType = 'asset-viscom-5mm-1000x1000mm-mr38z5uk';

export function isSiaeViscomShopType(type, packLabel) {
  return (type === siaeViscomAssetType
    || type === 'asset-viscom-5mm-800x1200mm-mr38yv2y'
    || type === 'variant-group-nouveau-groupe-de-variantes-mr392kwa') && isSiaePackLabel(packLabel);
}

export function isSiaePackLabel(label = '') {
  const key = String(label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return key === 'equipe' || /\bsiae\b/.test(key);
}

export const siaeReserveRuleBands = [
  { id: 'small', label: 'Moins de 12 m²', minArea: 0, maxArea: 12, maxExclusive: true, optionsOnly: true, includedLabel: 'Cache compteur', size: 0 },
  { id: 'medium', label: '12 à 24 m²', minArea: 12, maxArea: 25, maxExclusive: true, includedLabel: 'Réserve 1 m²', size: 1 },
  { id: 'large', label: '25 à 30 m²', minArea: 25, maxArea: 31, maxExclusive: true, includedLabel: 'Réserve 2 m²', size: 2 },
  { id: 'extraLarge', label: '31 m² et plus', minArea: 31, maxArea: null, includedLabel: 'Réserve 3 m²', size: 3 },
];
