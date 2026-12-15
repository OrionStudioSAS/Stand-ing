import { isSignaturePackScene } from './packBenefits.js';

export function isSignaturePresetArch(row = {}) {
  const item = row.config || row;
  if (item.dimensions?.isColorGroup || item.dimensions?.isVariantGroup || item.options?.prestigeHidden) return false;
  const text = [row.type, row.label, item.type, item.label].filter(Boolean).join(' ').toLowerCase().replace(/[-_]/g, ' ');
  return item.options?.signatureBaseKey === 'arche' || /\bmur\s+led\s+signature\b/.test(text)
    || (text.includes('arche') && (text.includes('signature') || (text.includes('totem') && text.includes('plafond'))));
}

export function signaturePresetArches(scene, items = []) {
  return isSignaturePackScene(scene) ? (items || []).filter(isSignaturePresetArch) : [];
}

export function restoreMissingSignaturePresetArches(scene, items, sourcePayload) {
  // Do not change confirmed scenes, recreate deleted arches or overwrite an exhibitor's variant.
  if (!['not_started', 'draft'].includes(scene.client_status) || sourcePayload.exhibitor_view_only
    || sourcePayload.options?.signaturePresetArchInitialized || scene.base_items_applied_at
    || items.some(isSignaturePresetArch)) return items;
  const preset = scene.stand_presets;
  const arches = signaturePresetArches(scene, preset?.stand_preset_items);
  if (!arches.length) return items;
  const width = Number(scene.dimensions?.width || scene.width_m || preset.width_m) || 1;
  const depth = Number(scene.dimensions?.depth || scene.depth_m || preset.depth_m) || 1;
  const presetWidth = Number(preset.width_m) || width;
  const presetDepth = Number(preset.depth_m) || depth;
  const restored = arches.map((row, index) => {
    const config = row.config || {};
    return {
      ...row,
      item_uid: row.item_uid || config.id || `signature-preset-arch-${index + 1}`,
      x: Number(row.x ?? config.x ?? 0) * width / presetWidth,
      y: row.y ?? config.y ?? 0,
      z: Number(row.z ?? config.z ?? 0) + (presetDepth - depth) / 2,
      rotation: row.rotation ?? config.rotation ?? 0,
      config: { ...config, label: row.label || config.label, included: true, priceMode: 'included', basePresetId: scene.base_preset_id },
    };
  });
  sourcePayload.options = { ...sourcePayload.options, signaturePresetArchInitialized: true };
  return [...items, ...restored];
}
