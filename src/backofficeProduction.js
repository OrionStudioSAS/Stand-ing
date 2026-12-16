const emails = value => String(value || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];

export function isTestScene(scene = {}, testMembers = new Set(), fallbackEmail = '') {
  return emails(scene.client_email || scene.client?.email || fallbackEmail).some(email => testMembers.has(email));
}

export function productionSalons(salons, testMembers) {
  return salons.map(salon => ({ ...salon, scenes: (salon.scenes || []).filter(scene => !isTestScene(scene, testMembers)) }));
}

export function assetHallRestriction(asset = {}, hall = '', salon = '') {
  const rule = asset.dimensions?.hallRestriction;
  const normalize = value => String(value || '').trim().toLowerCase().replace(/^(?:hall|pavillon)\s+/, '');
  const salonKey = String(salon || '').trim().toLowerCase();
  const salonScopes = String(rule?.salons || '').split(/[,;]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
  if (salonScopes.length && !salonScopes.some(scope => salonKey === scope || salonKey.startsWith(scope + ' '))) return null;
  const hallKey = normalize(hall);
  if (!hallKey || !['hide', 'block'].includes(rule?.mode)) return null;
  if (!String(rule.halls || '').split(/[,;\n]+/).map(normalize).includes(hallKey)) return null;
  return { mode: rule.mode, message: String(rule.message || '').trim() };
}

export function hangingSetbackMeters(value) {
  const mm = value == null || value === '' ? 500 : Number(value);
  return Number.isFinite(mm) && mm >= 0 && mm <= 3000 ? mm / 1000 : .5;
}

export function squareHangingSignSize(item = {}) {
  const name = `${item.label || ''} ${item.type || ''} ${item.modelUrl || ''}`.toLowerCase().replace(/[-_]/g, ' ');
  if (!/enseigne.*haute/.test(name)) return 0;
  if (/2000\s*x\s*2000|\b2\s*m\b/.test(name)) return 2;
  if (/1000\s*x\s*1000|\b1\s*m\b/.test(name)) return 1;
  return 0;
}
