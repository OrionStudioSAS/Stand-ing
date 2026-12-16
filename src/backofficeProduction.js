const emails = value => String(value || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];

export function isTestScene(scene = {}, testMembers = new Set(), fallbackEmail = '') {
  return emails(scene.client_email || scene.client?.email || fallbackEmail).some(email => testMembers.has(email));
}

export function productionSalons(salons, testMembers) {
  return salons.map(salon => ({ ...salon, scenes: (salon.scenes || []).filter(scene => !isTestScene(scene, testMembers)) }));
}

const salonScopeName = value => String(value || '').trim().toLowerCase();

export function hallRestrictionSalonScopes(rule = {}) {
  if (Array.isArray(rule?.salonScopes)) {
    return rule.salonScopes.filter(scope => scope?.id || salonScopeName(scope?.name));
  }
  return String(rule?.salons || '').split(/[,;]+/).map(name => name.trim()).filter(Boolean)
    .map(name => ({ name, legacy: true }));
}

export function assetHallRestriction(asset = {}, hall = '', salon = '') {
  const rule = asset.dimensions?.hallRestriction;
  const normalize = value => String(value || '').trim().toLowerCase().replace(/^(?:hall|pavillon)\s+/, '');
  const salonId = typeof salon === 'object' ? String(salon?.id || '') : '';
  const salonKey = salonScopeName(typeof salon === 'object' ? salon?.name : salon);
  const scopes = hallRestrictionSalonScopes(rule);
  if (scopes.length && !scopes.some(scope => {
    if (scope.id && salonId) return String(scope.id) === salonId;
    const name = salonScopeName(scope.name);
    return Boolean(name && (salonKey === name || (scope.legacy && salonKey.startsWith(name + ' '))));
  })) return null;
  const hallKey = normalize(hall);
  if (!hallKey || !['hide', 'block'].includes(rule?.mode)) return null;
  if (!String(rule.halls || '').split(/[,;\n]+/).map(normalize).includes(hallKey)) return null;
  return { mode: rule.mode, message: String(rule.message || '').trim() };
}

export function objectHallRestriction(entry, hall, salon, sources, ancestors = new Set()) {
  if (!entry || ancestors.has(entry.type)) return null;
  const source = sources?.get(entry.type) || entry;
  const own = assetHallRestriction(source, hall, salon);
  if (own?.mode === 'hide') return own;
  // A fixed assembly can't be added without its required children.
  const children = entry.children || entry.dimensions?.children || source.dimensions?.children || [];
  if (!children.length) return own;
  const path = new Set(ancestors).add(entry.type);
  let blocked = own;
  for (const child of children) {
    const restriction = objectHallRestriction(child, hall, salon, sources, path);
    if (restriction?.mode === 'hide') return restriction;
    blocked ||= restriction;
  }
  return blocked;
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
