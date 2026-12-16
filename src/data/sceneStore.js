import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { demoScenes } from './seed.js';
import { supabase } from './supabaseClient.js';
import { catalog, layouts } from '../config/catalog.js';
import { normalizePackBenefits, scenePackBenefits, inheritCurrentPackBenefits, isSignaturePackScene, sceneLightingOptions } from '../../supabase/functions/_shared/packBenefits.js';
import { restoreMissingSignaturePresetArches } from '../../supabase/functions/_shared/signaturePresetArches.js';
import { mergeManualOrderPricing } from '../manualOrderLines.js';
import { sceneDraftPatch } from '../sceneReopening.js';

const storageKey = 'standing-scenes-v1';
const fixedWallHeight = 2.5;
const legacyDemoObjectTypes = new Set(['chair', 'table', 'screen', 'counter']);

function normalizeSceneItem(item) {
  const catalogItem = catalog.find((entry) => entry.type === item.type);
  const isGroup = Boolean(item.isGroup || catalogItem?.isGroup);
  return {
    ...item,
    isGroup,
    groupSize: item.groupSize || catalogItem?.groupSize,
    children: isGroup ? normalizeGroupChildren(item.children || catalogItem?.children || []) : item.children,
    placementRule: item.placementRule || catalogItem?.placementRule,
    lockedPlacement: item.lockedPlacement ?? Boolean(item.placementRule || catalogItem?.placementRule?.locked),
    modelUrl: catalogItem?.modelUrl || item.modelUrl,
    modelSize: catalogItem?.modelSize || item.modelSize,
    materialUrl: catalogItem?.materialUrl || item.materialUrl || item.dimensions?.materialUrl,
    dimensions: {
      ...(catalogItem?.dimensions || {}),
      ...(item.dimensions || {}),
    },
    color: catalogItem?.color || item.color,
  };
}

function normalizeGroupChildren(children) {
  return children.map((child, index) => {
    const catalogItem = catalog.find((entry) => entry.type === child.type) || {};
    return {
      ...child,
      id: child.id || `${child.type}-child-${index + 1}`,
      label: child.label || catalogItem.label || child.type,
      modelUrl: child.modelUrl || catalogItem.modelUrl,
      modelSize: child.modelSize || catalogItem.modelSize,
      materialUrl: child.materialUrl || child.dimensions?.materialUrl || catalogItem.materialUrl,
      dimensions: {
        ...(catalogItem.dimensions || {}),
        ...(child.dimensions || {}),
      },
      color: child.color || catalogItem.color,
      x: Number(child.x || 0),
      y: Number(child.y || 0),
      z: Number(child.z || 0),
      rotation: Number(child.rotation || 0),
      lockedInGroup: true,
    };
  });
}

function catalogToObjectBankItem(item) {
  return {
    id: item.type,
    type: item.type,
    label: item.label,
    model_url: item.modelUrl,
    thumbnail_url: item.thumbnailUrl,
    dimensions: {
      ...(item.modelSize ? { size: item.modelSize } : {}),
      category: objectCategory(item.type),
      packs: ['Confort', 'Prestige'],
    },
    is_active: true,
    created_at: null,
    updated_at: null,
  };
}

function objectCategory(type = '') {
  if (type.includes('screen')) return 'Multimédia';
  if (type.includes('cloison') || type.includes('porte')) return 'Sol & Cloisons';
  if (type.includes('tabouret') || type.includes('podium') || type.includes('meuble') || ['chair', 'table', 'counter'].includes(type)) return 'Mobilier';
  return 'Mobilier';
}

function readLocalScenes() {
  const existing = window.localStorage.getItem(storageKey);
  if (!existing) {
    window.localStorage.setItem(storageKey, JSON.stringify(demoScenes));
    return demoScenes;
  }

  try {
    return JSON.parse(existing);
  } catch {
    window.localStorage.setItem(storageKey, JSON.stringify(demoScenes));
    return demoScenes;
  }
}

function writeLocalScenes(scenes) {
  window.localStorage.setItem(storageKey, JSON.stringify(scenes));
}

function normalizeTextValue(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isIncludedReceptionDeskItem(item = {}) {
  const config = item.config || item;
  const text = normalizeTextValue(`${item.type || config.type || ''} ${item.label || config.label || ''}`);
  const included = Boolean(
    config.included
    || config.priceMode === 'included'
    || config.price_mode === 'included'
    || config.basePresetId
  );
  return included && (text.includes('banque accueil') || text.includes('comptoir accueil'));
}

function includedReceptionDeskKey(item = {}) {
  const config = item.config || item;
  const type = item.type || config.type || '';
  const basePresetId = config.basePresetId || config.base_preset_id || config.options?.basePresetId || 'base-pack';
  const includedBaseType = config.options?.includedBaseType || config.options?.variantAssetType || type;
  return `${basePresetId}:${includedBaseType || type}`;
}

function sceneItemVisualScore(item = {}) {
  const config = item.config || item;
  const options = config.options || {};
  const hasUploadedVisual = Object.entries(options).some(([key, value]) => /image(url|name)|visual/i.test(key) && Boolean(value));
  const hasSelectedVariant = Boolean(options.selectedSize || options.selectedColorId || options.binary2ColorId || options.variantAssetType);
  return (hasUploadedVisual ? 100 : 0) + (hasSelectedVariant ? 10 : 0);
}

function dedupeIncludedReceptionDesks(items = []) {
  const selectedByKey = new Map();
  const duplicates = new Set();

  items.forEach((item, index) => {
    if (!isIncludedReceptionDeskItem(item)) return;
    const key = includedReceptionDeskKey(item);
    const current = selectedByKey.get(key);
    if (!current) {
      selectedByKey.set(key, { item, index, score: sceneItemVisualScore(item) });
      return;
    }

    const score = sceneItemVisualScore(item);
    if (score > current.score || (score === current.score && index > current.index)) {
      duplicates.add(current.index);
      selectedByKey.set(key, { item, index, score });
    } else {
      duplicates.add(index);
    }
  });

  return duplicates.size ? items.filter((_, index) => !duplicates.has(index)) : items;
}

function dbSceneToScene(row) {
  const sourcePayload = applyPresetDefaultColorOptions(inheritCurrentPackBenefits(row));
  const sceneItems = restoreMissingSignaturePresetArches(row, dedupeIncludedReceptionDesks(row.scene_items || []), sourcePayload);

  return {
    ...row,
    source_payload: sourcePayload,
    client: row.clients || row.client || null,
    dimensions: row.dimensions ? { ...row.dimensions, height: fixedWallHeight } : { width: row.width_m, depth: row.depth_m, height: fixedWallHeight },
    items: sceneItems.map((item) => ({
      ...item.config,
      id: item.item_uid,
      type: item.type,
      x: Number(item.x),
      y: Number(item.y),
      z: Number(item.z),
      rotation: Number(item.rotation),
      wall: item.wall || item.config?.wall,
    })).map(normalizeSceneItem),
    files: row.scene_files || [],
  };
}


function applyPresetDefaultColorOptions(row) {
  const sourcePayload = { ...(row.source_payload || {}) };
  const presetOptions = row.stand_presets?.base_config?.options || {};
  for (const key of ['ledRailOverrides', 'reserveItemOverrides']) {
    if (presetOptions[key] && !Object.prototype.hasOwnProperty.call(sourcePayload.options || {}, key)) {
      sourcePayload.options = { ...(sourcePayload.options || {}), [key]: presetOptions[key] };
    }
  }
  const presetDefaults = row.stand_presets?.base_config?.defaultColorOptions
    || row.stand_presets?.base_config?.options?.defaultColorOptions
    || null;
  const presetAutoSpotsRule = row.stand_presets?.base_config?.autoSpotsRule
    || row.stand_presets?.base_config?.options?.autoSpotsRule
    || null;
  const presetReserveRules = row.stand_presets?.base_config?.reserveRules
    || row.stand_presets?.base_config?.options?.reserveRules
    || null;
  const currentReserveRules = sourcePayload.reserveRules || sourcePayload.pricing?.reserveRules || null;
  const hasCurrentReserveRules = currentReserveRules && Object.values(currentReserveRules).some((rule) => (
    rule?.includedType
    || rule?.included_type
    || (Array.isArray(rule?.options) && rule.options.some((option) => option?.type))
  ));

  if (scenePackBenefits(row).mode === 'allowance') {
    if (!hasCurrentReserveRules && presetReserveRules && typeof presetReserveRules === 'object') {
      sourcePayload.reserveRules = presetReserveRules;
      sourcePayload.pricing = { ...(sourcePayload.pricing || {}), reserveRules: presetReserveRules };
    }
  }
  sourcePayload.options = sceneLightingOptions(row, sourcePayload.options || {}, presetAutoSpotsRule);
  // The base scene (BO) is the reference for included objects: an object removed from it is no
  // longer included, even if the quota saved with the scene still remembers it.
  const presetItems = row.stand_presets?.stand_preset_items;
  if (Array.isArray(presetItems)) {
    sourcePayload.options = {
      ...sourcePayload.options,
      includedItemQuota: presetIncludedItemQuota(presetItems) || {},
    };
  }
  if ((!presetDefaults || typeof presetDefaults !== 'object') && !presetAutoSpotsRule) return sourcePayload;

  const currentOptions = { ...(sourcePayload.options || {}) };
  const defaultPayload = presetDefaults && typeof presetDefaults === 'object'
    ? { ...presetDefaults, defaultColorOptions: presetDefaults }
    : {};
  const shouldForcePresetDefaults = !row.client_status || row.client_status === 'not_started';
  const nextOptions = shouldForcePresetDefaults
    ? { ...currentOptions, ...defaultPayload }
    : mergePresetDefaultsIntoDraftOptions(currentOptions, presetDefaults);

  sourcePayload.options = nextOptions;

  return sourcePayload;
}

// Objects the pack template includes (e.g. 4 stools). It replaces the quota saved with a scene,
// which was taken from the objects present when it was first opened: it could be lower than the
// pack, or still hold an object removed from the base scene since.
function presetIncludedItemQuota(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const quota = {};
  rows.forEach((row) => {
    const type = row?.type || row?.config?.type;
    if (!type || row.included === false || row.config?.autoMeterCover) return;
    quota[type] = (quota[type] || 0) + 1;
  });
  return Object.keys(quota).length ? quota : null;
}

function mergePresetDefaultsIntoDraftOptions(currentOptions = {}, presetDefaults = null) {
  if (!presetDefaults || typeof presetDefaults !== 'object') return { ...currentOptions };
  const currentDefaults = currentOptions.defaultColorOptions || {};
  const nextOptions = { ...currentOptions, defaultColorOptions: presetDefaults };

  ['carpetColor', 'carpetFootprintColor', 'wallFabricColor', 'reserveWallFabricColor'].forEach((prefix) => {
    const idKey = `${prefix}Id`;
    const currentId = currentOptions[idKey] || '';
    const previousDefaultId = currentDefaults[idKey] || '';
    const presetDefaultId = presetDefaults[idKey] || '';

    // If the scene still uses an old preset default, migrate it to the current preset default.
    // If the user selected a custom color, currentId differs from previousDefaultId and is preserved.
    if (previousDefaultId && presetDefaultId && currentId && currentId === previousDefaultId && currentId !== presetDefaultId) {
      copyPresetColorFields(nextOptions, presetDefaults, prefix);
    }
  });

  return nextOptions;
}

function copyPresetColorFields(target, presetDefaults, prefix) {
  ['Id', 'Name', 'Hex', 'Price', 'Reference'].forEach((suffix) => {
    const key = `${prefix}${suffix}`;
    if (presetDefaults[key] !== undefined) target[key] = presetDefaults[key];
  });
}

export async function listScenes(filters = {}) {
  if (!supabase) {
    return filterScenes(readLocalScenes(), filters);
  }

  let query = supabase
    .from('scenes')
    .select('*, scene_items(*), scene_files(*), stand_presets(width_m, depth_m, base_config, stand_preset_items(item_uid, type, label, x, y, z, rotation, wall, included, config)), salon_offers(metadata)')
    .order('created_at', { ascending: false });

  if (filters.offer) query = query.ilike('offer', `%${filters.offer}%`);
  if (filters.status) query = query.eq('status', filters.status);

  const { data, error } = await query;
  if (error) throw error;
  const settings = await hangingSettingsBySalon([...new Set(data.map(row => row.salon_id).filter(Boolean))]);
  return filterScenes(data.map(row => dbSceneToScene({ ...row, hanging_setback_mm: settings.get(row.salon_id) })), { search: filters.search, salon: filters.salon });
}

export async function listScenesForSalonDebit() {
  if (!supabase) return readLocalScenes();

  const pageSize = 200;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('scenes')
      .select('*, scene_items(*), stand_presets(width_m, depth_m, base_config, stand_preset_items(item_uid, type, label, x, y, z, rotation, wall, included, config)), salon_offers(metadata)')
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < pageSize) break;
  }
  return rows.map(dbSceneToScene);
}

export async function getSceneByToken(token) {
  if (!supabase) {
    const scene = readLocalScenes().find((item) => item.share_token === token || item.id === token) || readLocalScenes()[0];
    return { ...scene, items: (scene.items || []).map(normalizeSceneItem) };
  }

  const { data, error } = await supabase
    .from('scenes')
    .select('*, scene_items(*), scene_files(*), stand_presets(width_m, depth_m, base_config, stand_preset_items(item_uid, type, label, x, y, z, rotation, wall, included, config)), salon_offers(metadata)')
    .eq('share_token', token)
    .maybeSingle();

  if (error) throw error;
  const row = data || await readLockedConfiguratorScene({ p_share_token: token });
  const settings = await hangingSettingsBySalon(row.salon_id ? [row.salon_id] : []);
  return dbSceneToScene({ ...row, hanging_setback_mm: settings.get(row.salon_id) });
}

async function readLockedConfiguratorScene(selector) {
  const { data, error } = await supabase.rpc('read_locked_configurator_scene', selector);
  // Before the migration, a missing direct row means there is no accessible scene.
  if (error && error.code !== 'PGRST202') throw error;
  if (!data) throw Object.assign(new Error('Accès refusé à cette scène.'), { code: 'PGRST116' });
  return data;
}

const sceneSaveQueues = new Map();

export async function saveScene(scene, revisionRef) {
  const queueKey = scene?.id || scene?.share_token || '__local_scene__';
  const previousSave = sceneSaveQueues.get(queueKey) || Promise.resolve();
  const nextSave = previousSave.catch(() => {}).then(async () => {
    const saved = await persistScene(scene, revisionRef?.current ?? scene.configuration_revision);
    if (revisionRef) revisionRef.current = saved.configuration_revision;
    return saved;
  });
  sceneSaveQueues.set(queueKey, nextSave);

  try {
    return await nextSave;
  } finally {
    if (sceneSaveQueues.get(queueKey) === nextSave) {
      sceneSaveQueues.delete(queueKey);
    }
  }
}

export async function saveSceneManualOrderLines(scene, lines = []) {
  if (!supabase) {
    const scenes = readLocalScenes();
    const current = scenes.find((item) => item.id === scene.id) || scene;
    const updated = sceneWithManualOrderLines(current, lines);
    writeLocalScenes(scenes.some((item) => item.id === scene.id) ? scenes.map((item) => item.id === scene.id ? updated : item) : [updated, ...scenes]);
    return updated;
  }
  const { data: current, error: readError } = await supabase.from('scenes')
    .select('source_payload').eq('id', scene.id).single();
  if (readError) throw readError;
  const sourcePayload = sceneWithManualOrderLines({ ...scene, source_payload: current.source_payload }, lines).source_payload;
  const { error } = await supabase.from('scenes')
    .update({ source_payload: sourcePayload, updated_at: new Date().toISOString() })
    .eq('id', scene.id);
  if (error) throw error;
  return { ...scene, source_payload: sourcePayload };
}

function sceneWithManualOrderLines(scene, lines = []) {
  const sourcePayload = { ...(scene.source_payload || {}), manualPurchaseOrderLines: lines };
  if (Array.isArray(sourcePayload.pricing?.lines)) {
    sourcePayload.pricing = mergeManualOrderPricing(sourcePayload.pricing, lines, scenePackBenefits(scene));
  }
  return { ...scene, source_payload: sourcePayload };
}

export async function markSceneSpecialRequestResolved(scene) {
  const resolvedAt = new Date().toISOString();
  if (scene.requestQuestionId) {
    const resolveQuestions = (source = {}) => ({ ...source, questions: (source.questions || []).map((question) => question.id === scene.requestQuestionId ? { ...question, status: 'resolved', resolvedAt } : question) });
    if (!supabase) {
      const scenes = readLocalScenes();
      const current = scenes.find((item) => item.id === scene.id) || scene;
      const updated = { ...current, requestQuestionId: undefined, source_payload: resolveQuestions(current.source_payload) };
      writeLocalScenes(scenes.map((item) => item.id === scene.id ? updated : item));
      return updated;
    }
    const { data: current, error: readError } = await supabase.from('scenes').select('source_payload').eq('id', scene.id).single();
    if (readError) throw readError;
    const sourcePayload = resolveQuestions(current.source_payload);
    const { error } = await supabase.from('scenes').update({ source_payload: sourcePayload, updated_at: resolvedAt }).eq('id', scene.id);
    if (error) throw error;
    return { ...scene, requestQuestionId: undefined, source_payload: sourcePayload };
  }

  const resolvedRequest = (value) => ({ ...(typeof value === 'string' ? { text: value } : value || {}), status: 'resolved', resolvedAt });
  const resolvedPayload = (source = {}) => ({
    ...source,
    specialRequest: resolvedRequest(source.specialRequest || source.options?.specialRequest || scene.options?.specialRequest),
    exhibitor_view_only: true,
    exhibitor_view_only_updated_at: resolvedAt,
  });
  if (!supabase) {
    const scenes = readLocalScenes();
    const current = scenes.find((item) => item.id === scene.id) || scene;
    const updated = { ...current, status: 'configured', client_status: 'configured', source_payload: resolvedPayload(current.source_payload) };
    writeLocalScenes(scenes.some((item) => item.id === scene.id)
      ? scenes.map((item) => item.id === scene.id ? updated : item)
      : [updated, ...scenes]);
    return updated;
  }
  const { data: current, error: readError } = await supabase.from('scenes')
    .select('source_payload').eq('id', scene.id).single();
  if (readError) throw readError;
  const sourcePayload = resolvedPayload(current.source_payload);
  const { error } = await supabase.from('scenes').update({ status: 'configured', client_status: 'configured', source_payload: sourcePayload, updated_at: resolvedAt }).eq('id', scene.id);
  if (error) throw error;
  return { ...scene, status: 'configured', client_status: 'configured', source_payload: sourcePayload };
}

export async function getSceneExhibitorReadOnly(scene) {
  return (await getSceneExhibitorState(scene)).locked;
}

export async function getSceneExhibitorState(scene) {
  if (!supabase) {
    const current = readLocalScenes().find((item) => item.id === scene.id) || scene;
    return { locked: Boolean(current.source_payload?.exhibitor_view_only), status: current.status, clientStatus: current.client_status,
      lockUpdatedAt: current.source_payload?.exhibitor_view_only_updated_at || '' };
  }
  const { data: direct, error } = await supabase.from('scenes')
    .select('status,client_status,source_payload->exhibitor_view_only,source_payload->exhibitor_view_only_updated_at').eq('id', scene.id).maybeSingle();
  if (error) throw error;
  const data = direct || await readLockedConfiguratorScene({ p_scene_id: scene.id });
  return { locked: Boolean(data.exhibitor_view_only), status: data.status, clientStatus: data.client_status,
    lockUpdatedAt: data.exhibitor_view_only_updated_at || '' };
}

export async function reopenSceneAsDraft(scene) {
  if (!scene?.id) throw new Error('Scène introuvable.');
  if (!supabase) {
    const scenes = readLocalScenes();
    const current = scenes.find((item) => item.id === scene.id) || scene;
    const updated = { ...current, ...sceneDraftPatch(current) };
    writeLocalScenes(scenes.some((item) => item.id === scene.id)
      ? scenes.map((item) => item.id === scene.id ? updated : item)
      : [updated, ...scenes]);
    return updated;
  }
  const columns = 'status,client_status,source_payload,updated_at';
  const { data: current, error: readError } = await supabase.from('scenes')
    .select(columns).eq('id', scene.id).single();
  if (readError) throw readError;
  // The lock guard restricts this update to admins. Reject concurrent edits rather than overwrite them.
  const { data, error } = await supabase.from('scenes').update(sceneDraftPatch(current))
    .eq('id', scene.id).eq('updated_at', current.updated_at).select(columns).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('La scène a été modifiée entre-temps. Actualisez la liste et réessayez.');
  return { ...scene, ...data };
}

function preserveSceneReadOnly(scene, current = {}) {
  const sourcePayload = { ...(scene.source_payload || {}) };
  for (const key of ['exhibitor_view_only', 'exhibitor_view_only_updated_at', 'questions']) {
    if (Object.hasOwn(current || {}, key)) sourcePayload[key] = current[key];
  }
  return { ...scene, source_payload: sourcePayload };
}

async function persistScene(scene, revision = scene.configuration_revision) {
  if (!supabase) {
    const scenes = readLocalScenes();
    const current = scenes.find((item) => item.id === scene.id);
    if (Object.hasOwn(current?.source_payload || {}, 'manualPurchaseOrderLines')) {
      scene = sceneWithManualOrderLines(scene, current.source_payload.manualPurchaseOrderLines);
    }
    scene = preserveSceneReadOnly(scene, current?.source_payload);
    const next = scenes.some((item) => item.id === scene.id)
      ? scenes.map((item) => (item.id === scene.id ? { ...item, ...scene } : item))
      : [scene, ...scenes];
    writeLocalScenes(next);
    return scene;
  }

  // Support production before the collaboration migration, never as an RPC error fallback.
  if (!Number.isInteger(revision)) return persistLegacyScene(scene);

  // A scene opened before an admin edit must not overwrite the latest order rows.
  const { data: current, error: readError } = await supabase.from('scenes').select('source_payload').eq('id', scene.id).maybeSingle();
  if (readError) throw readError;
  if (!current) throw Object.assign(new Error('Accès refusé à cette scène.'), { code: '42501' });
  const orderLines = current.source_payload?.manualPurchaseOrderLines;
  if (Object.hasOwn(current.source_payload || {}, 'manualPurchaseOrderLines')) {
    scene = sceneWithManualOrderLines(scene, orderLines);
  }
  const items = dedupeIncludedReceptionDesks(Array.isArray(scene.items) ? scene.items : [])
    .filter((item) => item?.id && item?.type).map((item) => sceneItemPayload(scene.id, item));
  const { data, error } = await supabase.rpc('save_configurator_scene', {
    p_scene_id: scene.id,
    p_revision: revision,
    p_scene: {
      status: scene.status,
      client_status: scene.client_status,
      client_name: scene.client_name,
      client_email: scene.client_email,
      project_name: scene.project_name,
      event_name: scene.event_name,
      width_m: scene.dimensions.width,
      depth_m: scene.dimensions.depth,
      height_m: fixedWallHeight,
      layout: scene.layout,
      source_payload: scene.source_payload || {},
    },
    p_items: items,
    p_manual_order_lines: orderLines ?? null,
  });
  if (error) throw error;
  return { ...scene, ...data };
}

function sceneItemPayload(sceneId, item) {
  return {
    scene_id: sceneId,
    item_uid: item.id,
    type: item.type,
    label: item.label,
    x: Number(item.x || 0),
    y: Number(item.y || 0),
    z: Number(item.z || 0),
    rotation: Number(item.rotation || 0),
    wall: item.wall,
    config: item,
  };
}

async function persistLegacyScene(scene) {
  // A scene opened before an admin edit must not overwrite the latest order rows.
  const { data: current, error: readError } = await supabase.from('scenes').select('*').eq('id', scene.id).single();
  if (readError) throw readError;
  if (Number.isInteger(current.configuration_revision)) {
    throw Object.assign(new Error('Cette scène a été modifiée ailleurs. Rechargez-la avant de continuer.'), { code: 'PT409' });
  }
  if (Object.hasOwn(current?.source_payload || {}, 'manualPurchaseOrderLines')) {
    scene = sceneWithManualOrderLines(scene, current.source_payload.manualPurchaseOrderLines);
  }
  scene = preserveSceneReadOnly(scene, current?.source_payload);

  const payload = {
    id: scene.id,
    share_token: scene.share_token,
    monday_item_id: scene.monday_item_id,
    salon: scene.salon,
    offer: scene.offer,
    status: scene.status,
    client_status: scene.client_status,
    client_name: scene.client_name,
    client_email: scene.client_email,
    project_name: scene.project_name,
    event_name: scene.event_name,
    client_id: scene.client_id || null,
    width_m: scene.dimensions.width,
    depth_m: scene.dimensions.depth,
    height_m: fixedWallHeight,
    layout: scene.layout,
    source_payload: scene.source_payload || {},
    updated_at: new Date().toISOString(),
  };

  const update = supabase.from('scenes').update(payload).eq('id', scene.id);
  if (current.updated_at) {
    const { data, error } = await update.eq('updated_at', current.updated_at).select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('La scène a été modifiée entre-temps. Réessayez pour conserver les dernières demandes.');
  } else {
    const { error } = await update;
    if (error) throw error;
  }

  await saveSceneItems(scene);

  return scene;
}

async function saveSceneItems(scene) {
  const nextItems = Array.isArray(scene.items) ? dedupeIncludedReceptionDesks(scene.items).filter((item) => item?.id && item?.type) : [];
  if (!nextItems.length) {
    const { error } = await supabase.from('scene_items').delete().eq('scene_id', scene.id);
    if (error) throw error;
    return;
  }

  const { data: existingRows, error: existingError } = await supabase
    .from('scene_items')
    .select('id,item_uid')
    .eq('scene_id', scene.id);
  if (existingError) throw existingError;

  const nextUids = new Set(nextItems.map((item) => item.id));
  const existingByUid = new Map();
  const duplicateIds = [];
  (existingRows || []).forEach((row) => {
    if (nextUids.has(row.item_uid) && existingByUid.has(row.item_uid)) {
      duplicateIds.push(row.id);
      return;
    }
    existingByUid.set(row.item_uid, row);
  });
  const updates = [];
  const inserts = [];

  nextItems.forEach((item) => {
    const existing = existingByUid.get(item.id);
    const payload = sceneItemPayload(scene.id, item);
    if (existing?.id) updates.push({ id: existing.id, payload });
    else inserts.push(payload);
  });

  for (const update of updates) {
    const { error } = await supabase.from('scene_items').update(update.payload).eq('id', update.id);
    if (error) throw error;
  }

  if (inserts.length) {
    const { error } = await supabase.from('scene_items').insert(inserts);
    if (error) throw error;
  }

  const staleIds = (existingRows || [])
    .filter((row) => !nextUids.has(row.item_uid))
    .map((row) => row.id);
  const deleteIds = [...new Set([...staleIds, ...duplicateIds])];
  if (deleteIds.length) {
    const { error } = await supabase.from('scene_items').delete().in('id', deleteIds);
    if (error) throw error;
  }
}

export async function deleteSceneAndRemote(scene) {
  if (!scene?.id) throw new Error('Scène introuvable.');
  if (!supabase) {
    const next = readLocalScenes().filter((item) => item.id !== scene.id);
    writeLocalScenes(next);
    return { deletedScenes: 1, deletedClients: 0 };
  }

  const { data, error } = await supabase.functions.invoke('admin-delete', {
    body: { sceneId: scene.id },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  if (data?.mondayFailed?.length) {
    console.warn('Monday delete failed for some scenes', data.mondayFailed);
  }
  return data;
}

export async function deleteClientAndScenes(client) {
  if (!client?.id && !client?.client_key) throw new Error('Exposant introuvable.');
  if (!supabase) {
    const sceneIds = new Set((client.scenes || []).map((scene) => scene.id));
    const next = readLocalScenes().filter((scene) => !sceneIds.has(scene.id));
    writeLocalScenes(next);
    return { deletedScenes: sceneIds.size, deletedClients: 1 };
  }

  const { data, error } = await supabase.functions.invoke('admin-delete', {
    body: { clientId: client.id },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  if (data?.mondayFailed?.length) {
    console.warn('Monday delete failed for some scenes', data.mondayFailed);
  }
  return data;
}

export async function listAdminUsers() {
  if (!supabase) {
    return groupScenesByClient(readLocalScenes()).map((client) => ({
      id: client.id,
      client_id: client.id,
      auth_user_id: null,
      display_name: client.company_name || client.display_name,
      email: client.email,
      role: 'Exposant',
      kind: 'exposant',
      created_at: client.created_at,
      scenes_count: client.scenes?.length || 0,
      client_ids: [client.id].filter(Boolean),
      salons: [...new Set((client.scenes || []).map((scene) => scene.event_name || scene.salon).filter(Boolean))],
    }));
  }

  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action: 'list' },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data?.users || [];
}

export async function listSceneLatestActivities(sceneIds = []) {
  if (!supabase || !sceneIds.length) return [];
  const ids = [...new Set(sceneIds.filter(Boolean))];
  const activities = [];
  for (let offset = 0; offset < ids.length; offset += 200) {
    const { data, error } = await supabase.functions.invoke('admin-users', {
      body: { action: 'scene-activity', sceneIds: ids.slice(offset, offset + 200) },
    });
    const functionError = await getFunctionError(error, data);
    if (functionError) throw functionError;
    activities.push(...(data?.activities || []));
  }
  return activities;
}

export async function listAdminAuditEvents(offset = 0, filters = {}) {
  if (!supabase) return { events: [], hasMore: false };
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action: 'audit', offset, sceneId: filters.sceneId || '', actorId: filters.actorId || '', salon: filters.salon || '', search: filters.search || '' },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return { events: data?.events || [], hasMore: Boolean(data?.hasMore) };
}

export async function saveAdminUser(input = {}) {
  if (!supabase) throw new Error('Supabase requis pour gérer les comptes.');
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: {
      action: input.userId ? 'update' : 'create',
      userId: input.userId || undefined,
      email: input.email,
      fullName: input.fullName,
      organization: input.organization,
      role: input.role,
      isActive: input.isActive,
      ...(input.password ? { password: input.password } : {}),
    },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function deleteAuthAdminUser(user) {
  if (!user?.auth_user_id) throw new Error('Utilisateur introuvable.');
  if (!supabase) return { deleted: true };

  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action: 'delete', userId: user.auth_user_id },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function setSceneExhibitorReadOnly(scene, locked) {
  const sourcePayload = {
    ...(scene.source_payload || {}),
    exhibitor_view_only: Boolean(locked),
    exhibitor_view_only_updated_at: new Date().toISOString(),
  };

  if (!supabase) {
    const updated = { ...scene, source_payload: sourcePayload };
    const scenes = readLocalScenes();
    writeLocalScenes(scenes.map((item) => (item.id === scene.id ? updated : item)));
    return updated;
  }

  const { data, error } = await supabase
    .from('scenes')
    .update({ source_payload: sourcePayload, updated_at: new Date().toISOString() })
    .eq('id', scene.id)
    .select('*, scene_items(*), scene_files(*), stand_presets(width_m, depth_m, base_config, stand_preset_items(item_uid, type, label, x, y, z, rotation, wall, included, config)), salon_offers(metadata)')
    .single();

  if (error) throw error;
  return dbSceneToScene(data);
}

export async function sendSceneQuestionEmail(scene, options = {}) {
  const requestId = crypto.randomUUID();
  if (!supabase) {
    const questions = { id: requestId, subject: String(options.subject || '').trim(), message: String(options.message || '').trim(), category: options.category || '', urgency: options.urgency || '', status: 'pending', createdAt: new Date().toISOString() };
    const scenes = readLocalScenes();
    const current = scenes.find((item) => item.id === scene.id) || scene;
    const updated = { ...current, source_payload: { ...current.source_payload, questions: [...(current.source_payload?.questions || []), questions] } };
    writeLocalScenes(scenes.some((item) => item.id === scene.id) ? scenes.map((item) => item.id === scene.id ? updated : item) : [updated, ...scenes]);
    return { sent: false, saved: true, local: true, requestId };
  }


  const { data, error } = await supabase.functions.invoke('scene-question-email', {
    body: {
      requestId,
      sceneId: scene?.id,
      shareToken: scene?.share_token,
      subject: options.subject || '',
      message: options.message || '',
      category: options.category || '',
      urgency: options.urgency || '',
      sceneUrl: options.sceneUrl || '',
    },
  });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function sendSceneCompletionEmail(scene, options = {}) {
  if (!supabase) return { sent: false, local: true };

  const { data, error } = await supabase.functions.invoke('scene-completion-email', {
    body: {
      sceneId: scene?.id,
      shareToken: scene?.share_token,
      purchaseOrder: options.purchaseOrder || null,
      technicalPlan: options.technicalPlan || null,
      mode: options.mode || 'completed',
      specialRequest: options.specialRequest || '',
    },
  });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function uploadSceneItemOptionImage(scene, item, file, { onPreviewReady } = {}) {
  const previewFile = await makeScenePreviewImage(file, { requirePreview: item?.type === 'wall-cover' });
  onPreviewReady?.(previewFile);
  if (!supabase) return fileToDataUrl(previewFile);

  const extension = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'jpg';
  const safeSceneId = slugifyAsset(scene?.id || scene?.share_token || 'scene');
  const safeItemId = slugifyAsset(item?.id || item?.type || 'item');
  const safeName = slugifyAsset(file.name.replace(/\.[^.]+$/, ''));
  const previewExtension = previewFile.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'jpg';
  const storagePath = `scene-options/${safeSceneId}/${safeItemId}/${Date.now().toString(36)}-${safeName}-preview.${previewExtension}`;
  const bucket = supabase.storage.from('object-assets');
  const { error } = await bucket.upload(storagePath, previewFile, {
    cacheControl: '3600',
    contentType: previewFile.type || `image/${previewExtension}`,
    upsert: true,
  });
  if (error) throw error;

  const { data } = bucket.getPublicUrl(storagePath);
  try {
    await uploadSceneProductionFile(scene, item, file, {
      previewUrl: data.publicUrl,
      previewStoragePath: storagePath,
      originalExtension: extension,
    });
  } catch (error) {
    // L'aperçu doit rester disponible même si le SFTP HD n'est pas encore prêt.
    console.warn('Production SFTP upload failed; preview was still saved.', error);
  }
  return data.publicUrl;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(file);
  });
}

export async function makeScenePreviewImage(file, { requirePreview = false } = {}) {
  if (!file?.size) throw new Error('Ce fichier est vide. Choisissez le fichier original.');
  if (isPdfFile(file)) {
    try {
      return await makePdfPreviewImage(file);
    } catch (error) {
      throw new Error('Impossible de lire le PDF. Réexportez sa première page en PDF, JPG ou PNG.', { cause: error });
    }
  }
  if (!isRasterImageFile(file)) {
    if (requirePreview) throw new Error('Pour prévisualiser la bâche, choisissez un fichier PDF, SVG, JPG ou PNG.');
    return makeScenePlaceholderPreview(file);
  }
  let bitmap;
  try {
    bitmap = await imageBitmapFromFile(file);
    const maxEdge = 1200;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap.image || bitmap, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.68));
    if (!blob?.size) throw new Error('Aperçu vide.');
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'preview';
    return new File([blob], `${baseName}-preview.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } catch (error) {
    throw new Error('Impossible de lire cette image. Réexportez-la en JPG ou PNG, avec des dimensions réduites si elle est très grande.', { cause: error });
  } finally {
    bitmap?.close?.();
  }
}

function isPdfFile(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  return type === 'application/pdf' || name.endsWith('.pdf');
}

let pdfRendererPromise = null;

async function loadPdfRenderer() {
  if (!pdfRendererPromise) {
    pdfRendererPromise = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    });
  }
  return pdfRendererPromise;
}

async function makePdfPreviewImage(file) {
  const pdfjs = await loadPdfRenderer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdfDocument = await loadingTask.promise;
    const page = await pdfDocument.getPage(1);
    const originalViewport = page.getViewport({ scale: 1 });
    const maxEdge = 1400;
    const scale = Math.min(2, maxEdge / Math.max(originalViewport.width, originalViewport.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
    page.cleanup();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob?.size) throw new Error('Aperçu PDF vide.');
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'preview';
    return new File([blob], `${baseName}-preview.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    await loadingTask.destroy();
  }
}

function isRasterImageFile(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  if (/\.(pdf|psd)$/i.test(name)) return false;
  return type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(name);
}

async function makeScenePlaceholderPreview(file) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  const extension = (file?.name?.match(/\.([a-z0-9]+)$/i)?.[1] || 'fichier').toUpperCase();
  ctx.fillStyle = '#eef3fb';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#d7e2f2';
  ctx.fillRect(40, 40, canvas.width - 80, canvas.height - 80);
  ctx.strokeStyle = '#3265ad';
  ctx.setLineDash([18, 14]);
  ctx.lineWidth = 6;
  ctx.strokeRect(54, 54, canvas.width - 108, canvas.height - 108);
  ctx.setLineDash([]);
  ctx.fillStyle = '#204a85';
  ctx.font = '700 58px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Aperçu indisponible', canvas.width / 2, canvas.height / 2 - 20);
  ctx.font = '400 30px Arial, sans-serif';
  ctx.fillText(`Format ${extension}`, canvas.width / 2, canvas.height / 2 + 38);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
  const baseName = file?.name?.replace(/\.[^.]+$/, '') || 'preview';
  return new File([blob], `${baseName}-preview.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}

async function imageBitmapFromFile(file) {
  if (typeof createImageBitmap === 'function' && !isSvgFile(file)) {
    try { return await createImageBitmap(file); } catch { /* Try the browser's image decoder. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight, image });
      image.onerror = () => reject(new Error('Lecture de l’image impossible.'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function uploadSceneProductionFile(scene, item, file, preview = {}) {
  const gatewayUrl = import.meta.env.VITE_SFTP_GATEWAY_URL;
  if (!gatewayUrl || !supabase || !file) return null;

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) return null;

  const formData = new FormData();
  formData.append('file', file);
  Object.entries(sceneProductionUploadMetadata(scene, item, file, preview)).forEach(([key, value]) => {
    if (value !== undefined && value !== null) formData.append(key, String(value));
  });

  const response = await fetch(`${gatewayUrl.replace(/\/+$/g, '')}/uploads/production-file`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.message || payload?.error || 'Envoi du fichier HD impossible.');
  }
  return payload;
}

function sceneProductionUploadMetadata(scene = {}, item = {}, file = {}, preview = {}) {
  const source = scene.source_payload || {};
  const contact = source.contactDetails || {};
  const company = contact.company || source.company_name || source.company || source.name || source.item?.name || scene.project_name || scene.client_name || source.client_name || '';
  const hall = readMondayColumnAny(source, ['hall', 'pavillon']) || contact.hall || source.hall || '';
  const aisle = readMondayColumnAny(source, ['allée', 'allee', 'allee stand', 'allée stand']) || source.aisle_number || source.allee || contact.allee || '';
  const standNumber = readMondayStandNumber(source) || source.stand_number || contact.standNumber || contact.emplacement || '';
  return {
    sceneId: scene.id || '',
    sceneToken: scene.share_token || '',
    salon: scene.salon || scene.event_name || source.salon || source.event_name || '',
    offer: scene.offer || source.offer || source.pack || source.includedPack || source.options?.includedPack || '',
    company: sftpExhibitorFolderName(company, hall, aisle, standNumber),
    hall: '',
    aisle: '',
    standNumber: '',
    itemId: item.id || '',
    itemType: item.type || '',
    itemLabel: item.label || item.visualLabel || item.type || '',
    surfaceKey: item.id || item.type || 'visual',
    surfaceLabel: item.label || item.visualLabel || item.type || 'Visuel',
    previewUrl: preview.previewUrl || '',
    previewStoragePath: preview.previewStoragePath || '',
    originalFilename: file.name || '',
    originalMimeType: file.type || '',
    originalSize: file.size || 0,
  };
}

function readMondayColumnAny(payload = {}, names = []) {
  for (const name of names) {
    const direct = payload?.[name];
    if (direct && typeof direct !== 'object') return direct;
  }
  const columns = Array.isArray(payload?.column_values) ? payload.column_values : [];
  const normalizedNames = names.map((name) => normalizeKey(name));
  const match = columns.find((column) => normalizedNames.includes(normalizeKey(column.id)) || normalizedNames.includes(normalizeKey(column.title)));
  return match?.text || match?.value || '';
}

function readMondayColumnTitleAny(payload = {}, names = []) {
  const columns = Array.isArray(payload?.column_values) ? payload.column_values : [];
  const normalizedNames = names.map((name) => normalizeKey(name));
  const match = columns.find((column) => normalizedNames.includes(normalizeKey(column.title || column.column?.title)));
  return match?.text || match?.value || '';
}

function readMondayStandNumber(payload = {}) {
  const columns = Array.isArray(payload?.column_values) ? payload.column_values : [];
  const match = columns.find((column) => {
    const title = normalizeColumnTitle(column.title || column.column?.title || '');
    return title === 'n' || title === 'numero' || title === 'numero_stand';
  });
  return match?.text || match?.value || '';
}

function normalizeColumnTitle(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[°º]/g, '')
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function sftpExhibitorFolderName(company = '', hall = '', aisle = '', standNumber = '') {
  const location = `${sftpLocationCode(hall)}${sftpLocationCode(aisle)}${sftpLocationCode(standNumber)}`;
  return [company, location].filter(Boolean).join(' ');
}

function sftpLocationCode(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9.]/g, '')
    .toUpperCase();
}

export async function listMondaySyncRuns(offset = 0, limit = 20) {
  if (!supabase) return { runs: [], hasMore: false };
  const { data, error } = await supabase.from('monday_sync_runs')
    .select('*')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit);
  if (error) throw error;
  return { runs: (data || []).slice(0, limit), hasMore: (data || []).length > limit };
}

export async function syncMondayScenes() {
  if (!supabase) throw new Error('Supabase non configure.');

  const { data, error } = await supabase.functions.invoke('monday-sync', {
    body: {},
  });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function syncSceneContactToMonday(scene, contactDetails) {
  if (!supabase) return { synced: false };

  const { data, error } = await supabase.functions.invoke('scene-contact-sync', {
    body: {
      sceneId: scene?.id,
      shareToken: scene?.share_token,
      contactDetails,
    },
  });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  if (data?.failed_updates?.length) throw new Error(data.failed_updates.join('\n'));
  return data;
}

export async function syncSceneConfigToMonday(scene) {
  if (!supabase) return { synced: false };

  const { data, error } = await supabase.functions.invoke('scene-config-sync', {
    body: {
      sceneId: scene?.id,
      shareToken: scene?.share_token,
    },
  });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  if (data?.failed_updates?.length) throw new Error(data.failed_updates.join('\n'));
  return data;
}

export async function listClients(filters = {}) {
  if (!supabase) {
    return filterClients(groupScenesByClient(readLocalScenes()), filters);
  }

  const { data, error } = await supabase
    .from('clients')
    .select('*, scenes(*)')
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return filterClients((data || []).map(dbClientToClient), filters);
}

export async function createSalon(details = {}) {
  const name = String(details.name || '').trim();
  if (!name) throw new Error('Ajoute un nom de salon.');
  const year = Number.parseInt(details.year, 10) || Number(String(name).match(/\b(20\d{2})\b/)?.[1]) || new Date().getFullYear();
  const slugBase = /\b20\d{2}\b/.test(name) ? name : `${name} ${year}`;
  const slug = slugifyAsset(slugBase);
  const allowedStatuses = new Set(['active', 'upcoming', 'draft', 'archived']);
  const status = allowedStatuses.has(details.status) ? details.status : 'draft';
  const payload = {
    slug,
    name,
    year,
    status,
    location: String(details.location || '').trim() || null,
    metadata: details.metadata || {},
    updated_at: new Date().toISOString(),
  };

  if (!supabase) {
    return {
      ...payload,
      id: slug,
      offers: [],
      presets: [],
      monday_sources: [],
      scenes: [],
    };
  }

  const { data, error } = await supabase
    .from('salons')
    .upsert(payload, { onConflict: 'slug' })
    .select('*')
    .single();

  if (error) throw error;
  return dbSalonToSalon(data, [], [], [], []);
}

export async function listSalons(filters = {}) {
  if (!supabase) {
    return filterSalons(groupLocalSalons(readLocalScenes()), filters);
  }

  const salonsResult = await supabase
    .from('salons')
    .select('*')
    .order('year', { ascending: false })
    .order('name', { ascending: true });

  if (salonsResult.error) {
    console.warn('Salon table unavailable, falling back to scenes.', salonsResult.error);
    const { data: scenesData, error: scenesError } = await supabase.from('scenes').select('*');
    if (scenesError) throw salonsResult.error;
    return filterSalons(groupLocalSalons((scenesData || []).map(dbSceneToScene)), filters);
  }

  const [packsResult, offersResult, presetsResult, presetItemsResult, scenesResult, sourcesResult] = await Promise.all([
    safeSalonQuery(supabase.from('packs').select('*').order('display_order', { ascending: true }).order('name', { ascending: true }), 'packs'),
    safeSalonQuery(supabase.from('salon_offers').select('*').order('display_order', { ascending: true }).order('name', { ascending: true }), 'salon_offers'),
    safeSalonQuery(supabase.from('stand_presets').select('*').order('created_at', { ascending: true }), 'stand_presets'),
    safeSalonQuery(supabase.from('stand_preset_items').select('*'), 'stand_preset_items'),
    safeSalonQuery(supabase.from('scenes').select('*'), 'scenes'),
    safeSalonQuery(supabase.from('monday_sources').select('*'), 'monday_sources'),
  ]);

  const settings = await hangingSettingsBySalon((salonsResult.data || []).map(salon => salon.id));
  const salons = (salonsResult.data || []).map((salon) => dbSalonToSalon(
    { ...salon, hanging_setback_mm: settings.get(salon.id) },
    offersResult || [],
    attachPresetItems(presetsResult || [], presetItemsResult || []),
    scenesResult || [],
    sourcesResult || [],
    packsResult || []
  ));
  return filterSalons(salons, filters);
}

export async function createPackDefinition(packName) {
  const name = String(packName || '').trim();
  if (!name) throw new Error('Ajoute un nom de pack.');
  const slug = slugifyAsset(name);
  if (!supabase) {
    return { id: slug, slug, name, display_order: packDisplayOrder(name), metadata: {} };
  }

  const { data, error } = await supabase
    .from('packs')
    .upsert({
      slug,
      name,
      display_order: packDisplayOrder(name),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'slug' })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export async function ensureSalonOffer(salon, packName) {
  const slug = slugifyAsset(packName);
  if (!supabase) {
    const offer = { id: `${salon.id}-${slug}`, pack_id: slug, salon_id: salon.id, slug, name: packName, presets: [], monday_source: null };
    const presets = makeLocalPreset(salon, offer);
    return { offer: { ...offer, presets }, preset: presets[0] || null };
  }

  const pack = await createPackDefinition(packName);
  const offerMetadata = packOfferMetadata(pack.metadata);

  const { data: offer, error: offerError } = await supabase
    .from('salon_offers')
    .upsert({
      salon_id: salon.id,
      pack_id: pack.id,
      slug,
      name: pack.name,
      display_order: pack.display_order ?? packDisplayOrder(pack.name),
      base_price: pack.base_price ?? null,
      included_description: pack.included_description || `Pack ${pack.name}`,
      metadata: offerMetadata,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'salon_id,slug' })
    .select('*')
    .single();

  if (offerError) throw offerError;

  let presets = await ensurePresetForOffer(salon, offer);
  presets = await applyPackTemplatesToPresets(pack, presets);
  const mondaySource = await linkMondaySourceToOffer(salon, offer);
  return { offer: { ...offer, monday_source: mondaySource, presets }, preset: presets[0] || null };
}

export async function saveSalonOfferBaseItems(offer, baseItems = [], packBenefits = offer?.metadata?.packBenefits) {
  if (!offer?.id && !offer?.pack_id) throw new Error('Pack introuvable.');
  const benefits = isSignaturePackScene({ offer: offer?.name })
    ? { mode: 'allowance', allowanceAmount: 0 }
    : normalizePackBenefits(packBenefits);
  const normalizedItems = benefits.mode === 'allowance' ? [] : normalizeBaseItems(baseItems);

  if (!supabase) {
    return {
      ...offer,
      metadata: {
        ...(offer.metadata || {}),
        baseItems: normalizedItems,
        packBenefits: benefits,
      },
    };
  }

  const pack = await findPackDefinition(offer);
  if (!pack) return saveLegacySalonOfferBaseItems(offer, normalizedItems, benefits);

  const metadata = {
    ...(pack.metadata || {}),
    baseItems: normalizedItems,
    packBenefits: benefits,
  };
  const updatedAt = new Date().toISOString();
  const { data: savedPack, error: packError } = await supabase
    .from('packs')
    .update({ metadata, updated_at: updatedAt })
    .eq('id', pack.id)
    .select('*')
    .single();
  if (packError) throw packError;

  const offerMetadata = packOfferMetadata(metadata);
  const { error: offersError } = await supabase
    .from('salon_offers')
    .update({ metadata: offerMetadata, updated_at: updatedAt })
    .eq('pack_id', pack.id);
  if (offersError) throw offersError;

  return { ...offer, pack_id: pack.id, pack: savedPack, metadata: offerMetadata };
}

async function saveLegacySalonOfferBaseItems(offer, normalizedItems, benefits) {
  if (!offer?.id) throw new Error('Pack introuvable.');
  const { data, error } = await supabase
    .from('salon_offers')
    .update({
      metadata: { ...(offer.metadata || {}), baseItems: normalizedItems, packBenefits: benefits },
      updated_at: new Date().toISOString(),
    })
    .eq('id', offer.id)
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

function normalizeBaseItems(baseItems = []) {
  return (baseItems || [])
    .map((item) => ({
      type: item.type,
      label: item.label,
      quantity: Math.max(0, Number(item.quantity || 0)),
    }))
    .filter((item) => item.type && item.quantity > 0);
}

export async function saveMondayBoardForPack(salon, packName, boardId, { salonFromGroup = false } = {}) {
  const normalizedBoardId = String(boardId || '').trim();
  if (!normalizedBoardId) throw new Error('Ajoute un ID de board Monday.');

  if (!supabase) {
    return {
      id: `${salon.id}-${slugifyAsset(packName)}-monday`,
      salon: salonFromGroup ? salon.name : salonSourceLabel(salon),
      offer: packName,
      board_id: normalizedBoardId,
      mapping: { salon_from_group: salonFromGroup },
      is_active: true,
    };
  }

  const offer = (salon.offers || []).find((item) => normalizeKey(item.name) === normalizeKey(packName)) || null;
  const existing = await findMondaySourceForPack(salon, packName);

  if (existing) {
    const mapping = { ...existing.mapping, salon_from_group: salonFromGroup };
    if (normalizedBoardId !== String(existing.board_id)) delete mapping.sync_all_groups;
    const { data, error } = await supabase
      .from('monday_sources')
      .update({
        board_id: normalizedBoardId,
        salon: salonFromGroup ? salon.name : existing.salon,
        salon_id: salon.id,
        offer_id: offer?.id || existing.offer_id || null,
        group_id: salonFromGroup ? null : existing.group_id,
        mapping,
        is_active: true,
      })
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from('monday_sources')
    .insert({
      salon: salonFromGroup ? salon.name : salonSourceLabel(salon),
      offer: packName,
      board_id: normalizedBoardId,
      group_id: null,
      create_column_id: 'statut05',
      create_trigger_values: ['OUI', 'OK'],
      status_column_id: '',
      created_status_label: '',
      link_column_id: 'lien_scene',
      mapping: { ...defaultMondayMappingForPack(), salon_from_group: salonFromGroup },
      salon_id: salon.id,
      offer_id: offer?.id || null,
      is_active: true,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteStandPreset(preset) {
  if (!preset?.id) throw new Error('Preset introuvable.');
  if (!supabase) return true;

  if (preset.offer_id && preset.salon_id) {
    const { error } = await supabase
      .from('stand_presets')
      .delete()
      .eq('salon_id', preset.salon_id)
      .eq('offer_id', preset.offer_id);
    if (error) throw error;
    return true;
  }

  const { error } = await supabase.from('stand_presets').delete().eq('id', preset.id);
  if (error) throw error;
  return true;
}

export async function deletePackGlobally(packName) {
  const name = String(packName || '').trim();
  if (!name) throw new Error('Pack introuvable.');
  if (!supabase) {
    const linkedScenes = readLocalScenes().filter((scene) => normalizeKey(scene.offer || scene.options?.includedPack) === normalizeKey(name));
    if (linkedScenes.length) throw new Error(`Ce pack est lié à ${linkedScenes.length} scène(s). Supprime ou réaffecte ces scènes avant de supprimer le pack.`);
    return true;
  }

  const { error } = await supabase.rpc('delete_pack_globally', { pack_name: name });
  if (error) throw error;
  return true;
}

export async function deleteSalonOffer(salon, offer) {
  if (!offer?.id && !offer?.name) throw new Error('Pack introuvable.');
  if (!supabase) return true;

  const normalizedOfferName = normalizeKey(offer.name);
  const linkedScenes = (salon?.scenes || []).filter((scene) => (
    (offer.id && scene.offer_id === offer.id)
    || (normalizedOfferName && normalizeKey(scene.offer || scene.pack || scene.formula) === normalizedOfferName)
  ));
  if (linkedScenes.length) {
    throw new Error(`Ce pack est lié à ${linkedScenes.length} scène(s). Supprime ou réaffecte ces scènes avant de supprimer le pack.`);
  }

  if (offer.id) {
    const { data: presets, error: presetListError } = await supabase
      .from('stand_presets')
      .select('id')
      .eq('offer_id', offer.id);
    if (presetListError) throw presetListError;

    const presetIds = (presets || []).map((preset) => preset.id).filter(Boolean);
    if (presetIds.length) {
      const { error: itemDeleteError } = await supabase
        .from('stand_preset_items')
        .delete()
        .in('preset_id', presetIds);
      if (itemDeleteError) throw itemDeleteError;
    }

    const { error: presetDeleteError } = await supabase
      .from('stand_presets')
      .delete()
      .eq('offer_id', offer.id);
    if (presetDeleteError) throw presetDeleteError;

    const { error: sourceByOfferError } = await supabase
      .from('monday_sources')
      .delete()
      .eq('offer_id', offer.id);
    if (sourceByOfferError) throw sourceByOfferError;
  }

  if (salon?.id && offer.name) {
    const { error: sourceByNameError } = await supabase
      .from('monday_sources')
      .delete()
      .eq('salon_id', salon.id)
      .eq('offer', offer.name);
    if (sourceByNameError) throw sourceByNameError;
  }

  if (offer.id) {
    const { error } = await supabase.from('salon_offers').delete().eq('id', offer.id);
    if (error) throw error;
  }

  return true;
}

export async function deleteSalon(salon) {
  if (!salon?.id) throw new Error('Salon introuvable.');
  if (!supabase) return true;

  const linkedSceneCount = Number(salon.scenes?.length || 0);
  if (linkedSceneCount) {
    throw new Error(`Ce salon contient ${linkedSceneCount} scène(s). Supprime ou réaffecte ces scènes avant de supprimer le salon.`);
  }

  const { error: sourceError } = await supabase
    .from('monday_sources')
    .delete()
    .eq('salon_id', salon.id);
  if (sourceError) throw sourceError;

  const { error } = await supabase.from('salons').delete().eq('id', salon.id);
  if (error) throw error;
  return true;
}

export async function saveStandPresetConfig(preset, scene) {
  if (!supabase) return { ...preset, ...scene };
  const defaultColorOptions = scene.defaultColorOptions || scene.options?.defaultColorOptions || preset.base_config?.defaultColorOptions || {};
  const autoSpotsRule = Object.prototype.hasOwnProperty.call(scene, 'autoSpotsRule')
    ? scene.autoSpotsRule || null
    : Object.prototype.hasOwnProperty.call(scene.options || {}, 'autoSpotsRule')
      ? scene.options.autoSpotsRule || null
      : preset.base_config?.autoSpotsRule || null;

  const sharedPayload = {
    width_m: scene.dimensions.width,
    depth_m: scene.dimensions.depth,
    height_m: fixedWallHeight,
    layout: scene.layout,
    base_config: {
      ...(preset.base_config || {}),
      options: scene.options || {},
      reserveRules: scene.reserveRules || scene.options?.reserveRules || preset.base_config?.reserveRules || {},
      partitionHeadRules: scene.partitionHeadRules || scene.options?.partitionHeadRules || preset.base_config?.partitionHeadRules || {},
      autoSpotsRule,
      defaultColorOptions,
      price_mode: 'included',
    },
    is_active: true,
    updated_at: new Date().toISOString(),
  };

  const { data: sourceOffer, error: offerError } = await supabase
    .from('salon_offers')
    .select('id, pack_id, name')
    .eq('id', preset.offer_id)
    .maybeSingle();
  if (offerError) throw offerError;

  let targetPresets = [preset];
  let pack = null;
  if (sourceOffer?.pack_id) {
    const { data: packData, error: packError } = await supabase.from('packs').select('*').eq('id', sourceOffer.pack_id).single();
    if (packError) throw packError;
    pack = packData;

    const { data: offers, error: offersError } = await supabase
      .from('salon_offers')
      .select('id, salon_id, name')
      .eq('pack_id', sourceOffer.pack_id);
    if (offersError) throw offersError;
    const offerIds = (offers || []).map((offer) => offer.id);
    const { data: existingPresets, error: presetsError } = await supabase
      .from('stand_presets')
      .select('*')
      .in('offer_id', offerIds)
      .eq('layout', scene.layout)
      .eq('is_active', true);
    if (presetsError) throw presetsError;

    targetPresets = [...(existingPresets || [])];
    const existingOfferIds = new Set(targetPresets.map((item) => item.offer_id));
    const missingOffers = (offers || []).filter((offer) => !existingOfferIds.has(offer.id));
    if (missingOffers.length) {
      const { data: createdPresets, error: createError } = await supabase
        .from('stand_presets')
        .insert(missingOffers.map((offer) => ({
          salon_id: offer.salon_id,
          offer_id: offer.id,
          name: `Scene de base ${offer.name} - ${scene.layout}`,
          description: preset.description || `Scene de base ${offer.name}`,
          ...sharedPayload,
        })))
        .select('*');
      if (createError) throw createError;
      targetPresets.push(...(createdPresets || []));
    }
  }

  const targetPresetIds = targetPresets.map((item) => item.id).filter(Boolean);
  const { data: savedPresets, error: presetError } = await supabase
    .from('stand_presets')
    .update(sharedPayload)
    .in('id', targetPresetIds)
    .select('*');
  if (presetError) throw presetError;

  const { error: deleteError } = await supabase.from('stand_preset_items').delete().in('preset_id', targetPresetIds);
  if (deleteError) throw deleteError;

  const sceneItems = scene.items || [];
  if (sceneItems.length) {
    const rows = targetPresetIds.flatMap((presetId) => sceneItems.map((item) => sceneItemToPresetRow(item, presetId)));
    const { error: itemError } = await supabase.from('stand_preset_items').insert(rows);
    if (itemError) throw itemError;
  }

  if (pack) {
    const templates = { ...(pack.metadata?.presetTemplates || {}) };
    templates[scene.layout] = {
      width_m: scene.dimensions.width,
      depth_m: scene.dimensions.depth,
      height_m: fixedWallHeight,
      layout: scene.layout,
      base_config: sharedPayload.base_config,
      items: sceneItems.map(sceneItemToPackTemplateItem),
    };
    const { error: packError } = await supabase
      .from('packs')
      .update({ metadata: { ...(pack.metadata || {}), presetTemplates: templates }, updated_at: new Date().toISOString() })
      .eq('id', pack.id);
    if (packError) throw packError;
  }

  const savedPreset = (savedPresets || []).find((item) => item.id === preset.id) || { ...preset, ...sharedPayload };

  return {
    ...savedPreset,
    stand_preset_items: sceneItems.map((item) => sceneItemToPresetRow(item, preset.id)),
  };
}

function sceneItemToPresetRow(item = {}, presetId) {
  return {
    preset_id: presetId,
    item_uid: item.id,
    type: item.type,
    label: item.label || catalog.find((entry) => entry.type === item.type)?.label || item.type,
    x: Number(item.x || 0),
    y: Number(item.y || 0),
    z: Number(item.z || 0),
    rotation: Number(item.rotation || 0),
    wall: item.wall || null,
    config: { ...item, included: true, priceMode: 'included', basePresetId: presetId },
    included: true,
    price_mode: 'included',
  };
}

function sceneItemToPackTemplateItem(item = {}) {
  const { basePresetId: _basePresetId, ...config } = item;
  return {
    item_uid: item.id,
    type: item.type,
    label: item.label || item.type,
    x: Number(item.x || 0),
    y: Number(item.y || 0),
    z: Number(item.z || 0),
    rotation: Number(item.rotation || 0),
    wall: item.wall || null,
    config: { ...config, included: true, priceMode: 'included' },
    included: true,
    price_mode: 'included',
  };
}

export async function requestSceneAccessCode(sceneToken, invitationToken) {
  if (!supabase) return { masked_email: 'mode local' };
  return requestSceneAccess({ scene_token: sceneToken, invitation_token: invitationToken });
}

async function requestSceneAccess(body) {
  const { data, error } = await supabase.functions.invoke('scene-access-request', { body });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

export async function verifySceneAccessCode(sceneToken, code, invitationToken) {
  if (!supabase) return { local: true };
  return establishSceneAccess({ scene_token: sceneToken, invitation_token: invitationToken, code });
}

async function establishSceneAccess(body) {
  const { data, error } = await supabase.functions.invoke('scene-access-verify', { body });

  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  if (!data?.access_token || !data?.refresh_token) throw new Error('Session de vérification absente.');

  const { error: sessionError } = await supabase.auth.setSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
  });
  if (sessionError) throw sessionError;
  return data;
}

export async function manageSceneCollaborators(sceneId, action, details = {}) {
  if (!supabase) throw new Error('Les invitations sont indisponibles en mode local.');
  const { data, error } = await supabase.functions.invoke('scene-collaborators', {
    body: { ...details, scene_id: sceneId, action },
  });
  const functionError = await getFunctionError(error, data);
  if (functionError) throw functionError;
  return data;
}

async function getFunctionError(error, data) {
  if (data?.error) return new Error(data.error);
  if (!error) return null;

  try {
    const payload = await error.context?.json?.();
    if (payload?.error) return new Error(payload.error);
  } catch {
    // Keep the original Supabase error if the response body cannot be parsed.
  }

  return error;
}

async function safeSalonQuery(query, label) {
  const { data, error } = await query;
  if (error) {
    console.warn(`Salon secondary query failed: ${label}`, error);
    return [];
  }
  return data || [];
}

export async function listObjectBank() {
  if (!supabase) return catalog.map(catalogToObjectBankItem);

  const { data, error } = await supabase
    .from('object_bank')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  const byType = new Map(catalog.map((item) => [item.type, catalogToObjectBankItem(item)]));
  const mergedItems = (data || [])
    .filter((item) => !legacyDemoObjectTypes.has(item.type))
    .map((item) => ({
    ...(byType.get(item.type) || {}),
    ...item,
    model_url: byType.get(item.type)?.model_url || item.model_url,
    thumbnail_url: item.thumbnail_url || byType.get(item.type)?.thumbnail_url,
    dimensions: {
      ...(byType.get(item.type)?.dimensions || {}),
      ...(item.dimensions || {}),
    },
  }));

  return backfillObjectBankModelSizes(mergedItems);
}

export async function saveObjectBankItem(asset) {
  if (!supabase) return asset;
  const assignedPacks = Array.isArray(asset.dimensions?.packs) ? asset.dimensions.packs : null;

  const payload = {
    type: asset.type,
    label: asset.label,
    model_url: asset.model_url,
    thumbnail_url: asset.thumbnail_url,
    dimensions: asset.dimensions || {},
    is_active: assignedPacks ? assignedPacks.length > 0 : asset.is_active !== false,
  };
  const { data, error } = await supabase
    .from('object_bank')
    .upsert(payload, { onConflict: 'type' })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteObjectBankItem(asset) {
  if (!supabase) return true;

  await deleteObjectAssetFiles(asset);

  const { error } = await supabase
    .from('object_bank')
    .delete()
    .eq('type', asset.type);

  if (error) throw error;
  return true;
}

async function deleteObjectAssetFiles(asset) {
  const bucketName = asset?.dimensions?.storageBucket;
  if (!bucketName) return;
  if (asset?.dimensions?.storageSharedFrom) return;
  const rootPath = asset.dimensions?.storageRoot || asset.type;
  if (rootPath && await storageRootIsShared(asset.type, rootPath)) return;

  const bucket = supabase.storage.from(bucketName);
  const paths = new Set([
    asset.dimensions?.storagePath,
    asset.dimensions?.materialPath,
    ...(Array.isArray(asset.dimensions?.storagePaths) ? asset.dimensions.storagePaths : []),
  ].filter(Boolean));

  const listedPaths = await listStorageObjectPaths(bucket, rootPath);
  listedPaths.forEach((path) => paths.add(path));

  if (!paths.size) return;
  const { error } = await bucket.remove([...paths]);
  if (error) throw error;
}

async function storageRootIsShared(type, rootPath) {
  if (!rootPath) return false;
  const { data, error } = await supabase
    .from('object_bank')
    .select('type, dimensions');
  if (error || !data?.length) return false;
  return data.some((item) => item.type !== type && item.dimensions?.storageRoot === rootPath);
}

async function listStorageObjectPaths(bucket, path) {
  const { data, error } = await bucket.list(path, { limit: 1000 });
  if (error || !data?.length) return [];

  const childPaths = await Promise.all(data.map(async (entry) => {
    const fullPath = `${path}/${entry.name}`;
    if (entry.id) return [fullPath];
    return listStorageObjectPaths(bucket, fullPath);
  }));

  return childPaths.flat();
}

export async function uploadObjectAssetFolder(files, profileImageFile = null) {
  if (!supabase) throw new Error('Supabase non configure.');

  const fileList = Array.from(files || []).filter((file) => file?.name && !isIgnoredAssetFile(file.name));
  if (!fileList.length) throw new Error('Selectionne un dossier contenant au moins un fichier 3D.');

  const objFile = fileList.find((file) => file.name.toLowerCase().endsWith('.obj'));
  const glbFile = fileList.find((file) => file.name.toLowerCase().endsWith('.glb'));
  const modelFile = objFile || glbFile;
  if (!modelFile) throw new Error('Le dossier doit contenir un fichier .obj ou .glb.');

  const rootFolder = getUploadRootFolder(fileList);
  const baseName = modelFile.name.replace(/\.[^.]+$/, '');
  const assetType = `asset-${slugifyAsset(baseName)}-${Date.now().toString(36)}`;
  const bucket = supabase.storage.from('object-assets');
  const uploadEntries = makeUniqueStorageEntries(fileList.map((file) => {
    const relativePath = getRelativeUploadPath(file, rootFolder);
    return {
      file,
      originalRelativePath: relativePath,
      sanitizedRelativePath: sanitizeStoragePath(relativePath),
    };
  }));
  const referenceRules = buildAssetReferenceRules(uploadEntries);
  const modelSize = await readUploadedModelSize(modelFile);
  let modelPath = '';
  let materialPath = '';
  let totalBytes = 0;

  for (const entry of uploadEntries) {
    const { file } = entry;
    totalBytes += file.size || 0;
    const storagePath = `${assetType}/${entry.sanitizedRelativePath}`;
    const uploadBody = await prepareAssetUploadBody(entry, referenceRules);
    const { error } = await bucket.upload(storagePath, uploadBody, {
      cacheControl: '31536000',
      contentType: guessContentType(file),
      upsert: true,
    });
    if (error) throw error;

    if (file === modelFile) modelPath = storagePath;
    if (!materialPath && file.name.toLowerCase().endsWith('.mtl')) materialPath = storagePath;
  }

  const { data: modelPublic } = bucket.getPublicUrl(modelPath);
  const { data: materialPublic } = materialPath ? bucket.getPublicUrl(materialPath) : { data: null };
  const textureCount = fileList.filter((file) => /\.(jpe?g|png|webp|gif|bmp|tga|tiff?|svg)$/i.test(file.name)).length;
  const thumbnailFile = profileImageFile || findProfileImageFile(fileList);
  const thumbnail = thumbnailFile ? await uploadObjectAssetThumbnailFile(assetType, thumbnailFile, bucket) : null;

  return saveObjectBankItem({
    type: assetType,
    label: prettifyAssetLabel(baseName),
    model_url: modelPublic.publicUrl,
    thumbnail_url: thumbnail?.publicUrl || null,
    is_active: false,
    dimensions: {
      addedBy: 'Admin Stand-ING',
      category: 'Mobilier',
      packs: [],
      fileSizeMb: Number((totalBytes / 1024 / 1024).toFixed(1)),
      format: modelFile.name.toLowerCase().endsWith('.obj') ? 'OBJ' : 'GLB',
      ...(modelSize ? { size: modelSize, sizeSource: 'obj-vertices' } : {}),
      folderName: rootFolder || null,
      uploadedFiles: fileList.length,
      textureCount,
      storageBucket: 'object-assets',
      storageRoot: assetType,
      storagePath: modelPath,
      storagePaths: uploadEntries.map((entry) => `${assetType}/${entry.sanitizedRelativePath}`),
      materialUrl: materialPublic?.publicUrl || null,
      materialPath: materialPath || null,
      thumbnailPath: thumbnail?.path || null,
    },
  });
}

export async function uploadObjectAssetThumbnail(asset, file) {
  if (!supabase) throw new Error('Supabase non configure.');
  if (!asset?.type) throw new Error('Objet introuvable.');
  if (!file || !isProfileImageFile(file)) throw new Error('Selectionne une image JPG, PNG, WebP ou SVG.');

  const bucket = supabase.storage.from('object-assets');
  const thumbnail = await uploadObjectAssetThumbnailFile(asset.type, file, bucket);
  const previousPath = asset.dimensions?.thumbnailPath;
  if (previousPath && previousPath !== thumbnail.path) {
    bucket.remove([previousPath]).then(({ error }) => {
      if (error) console.warn('Ancienne vignette non supprimee', error);
    });
  }

  return {
    ...asset,
    thumbnail_url: thumbnail.publicUrl,
    dimensions: {
      ...(asset.dimensions || {}),
      storageBucket: asset.dimensions?.storageBucket || 'object-assets',
      storageRoot: asset.dimensions?.storageRoot || asset.type,
      thumbnailPath: thumbnail.path,
    },
  };
}

export async function uploadObjectAssetScopedImage(asset, file, scopeKey = '', prefix = 'image') {
  if (!supabase) throw new Error('Supabase non configure.');
  if (!asset?.type) throw new Error('Objet introuvable.');
  if (!file || !isProfileImageFile(file)) throw new Error('Selectionne une image JPG, PNG, WebP ou SVG.');

  const bucket = supabase.storage.from('object-assets');
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || 'jpg';
  const scope = scopeKey ? `${sanitizeStoragePath(scopeKey).replace(/^\/+|\/+$/g, '')}/` : '';
  const safePrefix = sanitizeStorageSegment(prefix || 'image');
  const path = `${asset.type}/${scope}${safePrefix}-${Date.now().toString(36)}.${extension}`;
  const { error } = await bucket.upload(path, file, {
    cacheControl: '31536000',
    contentType: guessContentType(file),
    upsert: true,
  });
  if (error) throw error;
  const { data } = bucket.getPublicUrl(path);
  return { publicUrl: data.publicUrl, path };
}

export async function uploadObjectAssetBatPicto(asset, file, scopeKey = '') {
  const uploaded = await uploadObjectAssetScopedImage(asset, file, scopeKey, 'bat-picto');
  const previousPath = scopeKey ? '' : asset.dimensions?.batPictoPath;
  if (previousPath && previousPath !== uploaded.path) {
    supabase.storage.from('object-assets').remove([previousPath]).then(({ error: rmError }) => {
      if (rmError) console.warn('Ancien picto BAT non supprime', rmError);
    });
  }
  return {
    ...asset,
    dimensions: {
      ...(asset.dimensions || {}),
      batPictoUrl: uploaded.publicUrl,
      batPictoPath: uploaded.path,
    },
  };
}

export async function uploadColorGroupColors(asset, files) {
  if (!asset?.dimensions?.isColorGroup) throw new Error('Sélectionne un groupe de couleurs.');
  const fileList = Array.from(files || []);
  if (!fileList.length || fileList.some((file) => !isProfileImageFile(file))) throw new Error('Sélectionne des images JPG, PNG, WebP ou SVG.');
  const batch = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const colors = [];
  for (const [index, file] of fileList.entries()) {
    const storagePath = `${asset.dimensions.storageRoot || asset.type}/additional/${batch}-${index}-${sanitizeStoragePath(file.name)}`;
    let publicUrl;
    if (supabase) {
      const bucket = supabase.storage.from('object-assets');
      const { error } = await bucket.upload(storagePath, file, { cacheControl: '31536000', contentType: guessContentType(file), upsert: false });
      if (error) throw error;
      publicUrl = bucket.getPublicUrl(storagePath).data.publicUrl;
    } else publicUrl = await fileToDataUrl(file);
    const color = colorOptionFromFile(file, publicUrl, supabase ? storagePath : '');
    colors.push({ ...color, id: `${color.id}-${batch}-${index}`, isDefault: false, isFree: false });
  }
  return colors;
}

export async function uploadColorGroupFolder(files) {
  if (!supabase) throw new Error('Supabase non configure.');
  const fileList = Array.from(files || []).filter((file) => isProfileImageFile(file));
  if (!fileList.length) throw new Error('Selectionne un dossier contenant des images JPG, PNG, WebP ou SVG.');

  const rootFolder = getUploadRootFolder(fileList) || 'Groupe couleurs';
  const assetType = `color-group-${slugifyAsset(rootFolder)}-${Date.now().toString(36)}`;
  const bucket = supabase.storage.from('object-assets');
  const colors = [];

  for (const file of fileList) {
    const relativePath = sanitizeStoragePath(getRelativeUploadPath(file, rootFolder));
    const storagePath = `${assetType}/${relativePath}`;
    const { error } = await bucket.upload(storagePath, file, {
      cacheControl: '31536000',
      contentType: guessContentType(file),
      upsert: true,
    });
    if (error) throw error;
    const { data } = bucket.getPublicUrl(storagePath);
    colors.push(colorOptionFromFile(file, data.publicUrl, storagePath));
  }

  return saveObjectBankItem({
    type: assetType,
    label: prettifyAssetLabel(rootFolder),
    model_url: null,
    thumbnail_url: colors[0]?.image || null,
    is_active: false,
    dimensions: {
      addedBy: 'Admin Stand-ING',
      category: 'Groupes de couleurs',
      packs: [],
      isColorGroup: true,
      colorUsages: [],
      colorGroupPrice: 0,
      colorGroupReference: '',
      colorOptions: colors,
      uploadedFiles: fileList.length,
      storageBucket: 'object-assets',
      storageRoot: assetType,
      storagePaths: colors.map((color) => color.storagePath).filter(Boolean),
      thumbnailPath: colors[0]?.storagePath || null,
    },
  });
}

function colorOptionFromFile(file, publicUrl, storagePath) {
  const baseName = (file.name || '').replace(/\.[^.]+$/, '');
  const parts = baseName.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  const rgbMatch = baseName.match(/RVB\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/i);
  const code = parts[0] || baseName;
  const rawName = parts[1] || baseName;
  const name = rawName.replace(/\s*RVB\s+\d{1,3}\s+\d{1,3}\s+\d{1,3}.*/i, '').trim() || rawName;
  const hex = rgbMatch
    ? rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]))
    : '#b8b8b8';
  return {
    id: slugifyAsset(`${code}-${name}`),
    code,
    name,
    hex,
    image: publicUrl,
    storagePath,
  };
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((value) => clampRgb(value).toString(16).padStart(2, '0')).join('')}`;
}

function clampRgb(value) {
  return Math.max(0, Math.min(255, Number(value || 0)));
}

async function uploadObjectAssetThumbnailFile(assetType, file, bucket) {
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || 'jpg';
  const path = `${assetType}/profile-${Date.now().toString(36)}.${extension}`;
  const { error } = await bucket.upload(path, file, {
    cacheControl: '31536000',
    contentType: guessContentType(file),
    upsert: true,
  });
  if (error) throw error;
  const { data } = bucket.getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}

function findProfileImageFile(files) {
  return (files || []).find((file) => {
    if (!isProfileImageFile(file)) return false;
    const name = getUploadFileName(file.name || file.webkitRelativePath).toLowerCase();
    return /(^|[-_\s])(profile|profil|thumbnail|thumb|cover|preview|vignette)([-_\s.]|$)/i.test(name);
  }) || null;
}

function isProfileImageFile(file) {
  return /\.(jpe?g|png|webp|svg)$/i.test(file?.name || '') || String(file?.type || '').toLowerCase() === 'image/svg+xml';
}

function isSvgFile(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  return type === 'image/svg+xml' || /\.svg$/i.test(name);
}

function getUploadRootFolder(files) {
  const firstPath = files.find((file) => file.webkitRelativePath)?.webkitRelativePath || '';
  return firstPath.includes('/') ? firstPath.split('/')[0] : '';
}

function getRelativeUploadPath(file, rootFolder) {
  const rawPath = file.webkitRelativePath || file.name;
  const normalized = rawPath.replaceAll('\\', '/');
  if (rootFolder && normalized.startsWith(`${rootFolder}/`)) {
    return normalized.slice(rootFolder.length + 1);
  }
  return normalized;
}

function sanitizeStoragePath(path) {
  const normalized = String(path || 'asset').replaceAll('\\', '/');
  const segments = normalized.split('/').filter(Boolean);
  return segments.map((segment, index) => sanitizeStorageSegment(segment, index === segments.length - 1)).join('/') || 'asset';
}

function sanitizeStorageSegment(segment, isFile = false) {
  const normalized = String(segment || 'asset').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const extensionMatch = isFile ? normalized.match(/(\.[a-z0-9]{1,8})$/i) : null;
  const extension = extensionMatch ? extensionMatch[1].toLowerCase() : '';
  const baseName = extension ? normalized.slice(0, -extension.length) : normalized;
  const safeBase = baseName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 96);
  return `${safeBase || 'asset'}${extension}`;
}

function makeUniqueStorageEntries(entries) {
  const usedPaths = new Set();
  return entries.map((entry) => {
    let candidate = entry.sanitizedRelativePath || 'asset';
    if (usedPaths.has(candidate)) {
      const extension = candidate.match(/(\.[a-z0-9]{1,8})$/i)?.[1] || '';
      const base = extension ? candidate.slice(0, -extension.length) : candidate;
      let index = 2;
      while (usedPaths.has(`${base}-${index}${extension}`)) index += 1;
      candidate = `${base}-${index}${extension}`;
    }
    usedPaths.add(candidate);
    return { ...entry, sanitizedRelativePath: candidate };
  });
}

function buildAssetReferenceRules(entries) {
  const rules = new Map();
  const addRule = (from, to) => {
    const source = String(from || '').replaceAll('\\', '/');
    const target = String(to || '').replaceAll('\\', '/');
    if (!source || !target || source === target) return;
    for (const variant of new Set([source, source.normalize('NFC'), source.normalize('NFD')])) {
      if (variant && variant !== target) rules.set(variant, target);
    }
  };

  for (const entry of entries) {
    const originalPath = entry.originalRelativePath;
    const sanitizedPath = entry.sanitizedRelativePath;
    const originalName = getUploadFileName(originalPath);
    const sanitizedName = getUploadFileName(sanitizedPath);
    addRule(originalPath, sanitizedPath);
    addRule(`./${originalPath}`, `./${sanitizedPath}`);
    addRule(originalName, sanitizedName);
  }

  return Array.from(rules, ([from, to]) => ({ from, to })).sort((a, b) => b.from.length - a.from.length);
}

function getUploadFileName(path) {
  return String(path || '').replaceAll('\\', '/').split('/').pop() || '';
}

async function prepareAssetUploadBody(entry, referenceRules) {
  if (!/\.(obj|mtl)$/i.test(entry.file.name)) return entry.file;
  const text = await entry.file.text();
  const rewritten = rewriteKnownAssetReferences(text, referenceRules);
  return new Blob([rewritten], { type: guessContentType(entry.file) });
}

async function readUploadedModelSize(file) {
  const name = file?.name?.toLowerCase() || '';
  try {
    if (name.endsWith('.obj')) return parseObjModelSize(await file.text());
    if (name.endsWith('.glb')) return parseGlbModelSize(await file.arrayBuffer());
  } catch {
    return null;
  }
  return null;
}

async function readRemoteModelSize(url) {
  const cleanUrl = String(url || '').toLowerCase().split('?')[0];
  if (!cleanUrl.endsWith('.obj') && !cleanUrl.endsWith('.glb')) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    if (cleanUrl.endsWith('.obj')) return parseObjModelSize(await response.text());
    return parseGlbModelSize(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function backfillObjectBankModelSizes(items) {
  if (!supabase) return items;

  const repairedItems = await Promise.all((items || []).map(async (item) => {
    if (!shouldBackfillModelSize(item)) return item;
    const measuredSize = await readRemoteModelSize(item.model_url);
    if (!measuredSize) return item;

    const dimensions = {
      ...(item.dimensions || {}),
      size: measuredSize,
      sizeSource: 'obj-vertices',
    };
    const repairedItem = { ...item, dimensions };

    if (isAdminRoute()) {
      supabase
        .from('object_bank')
        .update({ dimensions })
        .eq('type', item.type)
        .then(({ error }) => {
          if (error) console.warn('Object bank size backfill failed', item.type, error);
        });
    }

    return repairedItem;
  }));

  return repairedItems;
}

function shouldBackfillModelSize(item) {
  const modelUrl = item?.model_url?.toLowerCase().split('?')[0] || '';
  if (!modelUrl.endsWith('.obj') && !modelUrl.endsWith('.glb')) return false;
  if (item.dimensions?.isGroup) return false;
  if (item.dimensions?.sizeSource === 'manual') return false;
  if (item.dimensions?.sizeSource === 'name') return true;
  const size = item.dimensions?.size || item.dimensions?.dimensions || item.dimensions?.modelSize;
  if (!Array.isArray(size) || size.length < 3) return true;
  const normalized = size.map(Number);
  return normalized.every((value) => value === 1);
}

function isAdminRoute() {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/$/, '') === '/admin' || new URLSearchParams(window.location.search).get('admin') === '1';
}

function parseGlbModelSize(arrayBuffer) {
  return new Promise((resolve) => {
    const loader = new GLTFLoader();
    loader.parse(arrayBuffer, '', (gltf) => {
      const scene = gltf?.scene || gltf?.scenes?.[0];
      if (!scene) {
        resolve(null);
        return;
      }

      scene.updateMatrixWorld(true);
      const box = new Box3().setFromObject(scene);
      const size = box.getSize(new Vector3());
      resolve(normalizeMeasuredModelSize([size.x, size.y, size.z]));
    }, () => resolve(null));
  });
}

function normalizeMeasuredModelSize(size) {
  if (!Array.isArray(size) || size.length < 3) return null;
  const values = size.map(Number);
  if (values.some((value) => !Number.isFinite(value) || value <= 0)) return null;

  // Most exports are in meters. Very large values usually mean millimeters.
  const divisor = Math.max(...values) > 100 ? 1000 : 1;
  return values.map((value) => Number(Math.max(0.05, value / divisor).toFixed(2)));
}

function parseObjModelSize(text) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let vertexCount = 0;

  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('v ')) continue;
    const parts = trimmed.split(/\s+/).slice(1, 4).map(Number);
    if (parts.length < 3 || parts.some((value) => !Number.isFinite(value))) continue;
    vertexCount += 1;
    parts.forEach((value, index) => {
      min[index] = Math.min(min[index], value);
      max[index] = Math.max(max[index], value);
    });
  }

  if (!vertexCount) return null;
  const size = max.map((value, index) => value - min[index]);
  if (size.some((value) => !Number.isFinite(value) || value <= 0)) return null;

  return normalizeMeasuredModelSize(size);
}


function rewriteKnownAssetReferences(text, referenceRules) {
  let rewritten = text;
  for (const { from, to } of referenceRules) {
    rewritten = rewritten.split(from).join(to);
    rewritten = rewritten.split(encodeURI(from)).join(encodeURI(to));
  }

  // Some SketchUp exports keep stale texture folders in the MTL. Repoint by
  // filename, preferring the sanitized subfolder path when the texture lives there.
  const rulesByFileName = buildFileNameReferenceMap(referenceRules);
  return rewritten.split('\n').map((line) => rewriteAssetReferenceLine(line, rulesByFileName)).join('\n');
}

function buildFileNameReferenceMap(referenceRules) {
  const map = new Map();
  for (const rule of referenceRules) {
    const fileName = getUploadFileName(rule.from).toLowerCase();
    if (!fileName) continue;

    const current = map.get(fileName);
    const currentHasPath = current?.includes('/');
    const nextHasPath = rule.to.includes('/');
    if (!current || (nextHasPath && !currentHasPath) || rule.to.length > current.length) {
      map.set(fileName, rule.to);
    }
  }
  return map;
}

function rewriteAssetReferenceLine(line, rulesByFileName) {
  const trimmed = line.trim();
  const match = trimmed.match(/^(mtllib|map_[a-z0-9_]+|bump|disp|decal|refl)\s+(.+)$/i);
  if (!match) return line;

  const value = match[2].trim();
  const normalizedValue = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const replacement = Array.from(rulesByFileName.entries()).find(([fileName]) => normalizedValue.includes(fileName))?.[1];
  if (!replacement || value === replacement) return line;

  return `${match[1]} ${replacement}`;
}

function prettifyAssetLabel(value) {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function slugifyAsset(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'objet-3d';
}

function isIgnoredAssetFile(name) {
  return ['.ds_store', 'thumbs.db'].includes(String(name || '').toLowerCase());
}

function guessContentType(file) {
  const extension = file.name.toLowerCase().split('.').pop();
  const types = {
    obj: 'text/plain',
    mtl: 'text/plain',
    glb: 'model/gltf-binary',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    tga: 'image/x-tga',
    tif: 'image/tiff',
    tiff: 'image/tiff',
  };
  return file.type || types[extension] || 'application/octet-stream';
}

const defaultPublicAppUrl = 'https://configurateur3d.stand-ing.com';

export function publicConfiguratorUrl() {
  const envUrl = import.meta.env.VITE_PUBLIC_APP_URL || '';
  const fallbackUrl = typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : defaultPublicAppUrl;
  return String(envUrl || defaultPublicAppUrl || fallbackUrl).replace(/\/+$/g, '');
}

export function sceneShareUrl(scene) {
  return `${publicConfiguratorUrl()}/?scene=${encodeURIComponent(scene.share_token)}`;
}

function dbClientToClient(row) {
  return {
    ...row,
    scenes: (row.scenes || []).map((scene) => ({
      ...scene,
      dimensions: { width: scene.width_m, depth: scene.depth_m, height: fixedWallHeight },
    })),
  };
}

function dbSalonToSalon(row, offers = [], presets = [], scenes = [], sources = [], packs = []) {
  const salonOffers = offers.filter((offer) => offer.salon_id === row.id);
  const salonPresets = presets.filter((preset) => preset.salon_id === row.id);
  const salonScenes = scenes.filter((scene) => scene.salon_id === row.id || scene.salon === row.name || scene.event_name === row.name);
  const salonSources = sources.filter((source) => sourceMatchesSalon(source, row));
  return {
    ...row,
    offers: salonOffers.map((offer) => ({
      ...offer,
      monday_source: salonSources.find((source) => sourceMatchesOffer(source, offer)) || null,
      presets: salonPresets.filter((preset) => preset.offer_id === offer.id),
    })),
    presets: salonPresets,
    monday_sources: salonSources,
    packDefinitions: packs,
    scenes: salonScenes.map((scene) => ({
      ...scene,
      hanging_setback_mm: row.hanging_setback_mm,
      dimensions: { width: scene.width_m, depth: scene.depth_m, height: fixedWallHeight },
    })),
  };
}

async function findPackDefinition(offer = {}) {
  if (!supabase) return null;
  if (offer.pack_id) {
    const { data, error } = await supabase.from('packs').select('*').eq('id', offer.pack_id).maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  const slug = offer.slug || slugifyAsset(offer.name || '');
  if (!slug) return null;
  const { data, error } = await supabase.from('packs').select('*').eq('slug', slug).maybeSingle();
  if (error) throw error;
  return data || null;
}

function packOfferMetadata(metadata = {}) {
  const { presetTemplates: _presetTemplates, ...offerMetadata } = metadata || {};
  return offerMetadata;
}

async function applyPackTemplatesToPresets(pack = {}, presets = []) {
  const templates = pack.metadata?.presetTemplates;
  if (!templates || typeof templates !== 'object' || !Object.keys(templates).length) return presets;

  const updatedPresets = [];
  for (const preset of presets) {
    const template = templates[preset.layout || 'u'];
    if (!template) {
      updatedPresets.push(preset);
      continue;
    }
    const payload = {
      width_m: Number(template.width_m || preset.width_m || 5),
      depth_m: Number(template.depth_m || preset.depth_m || 5),
      height_m: Number(template.height_m || preset.height_m || fixedWallHeight),
      base_config: template.base_config || {},
      updated_at: new Date().toISOString(),
    };
    const { data: savedPreset, error: presetError } = await supabase
      .from('stand_presets')
      .update(payload)
      .eq('id', preset.id)
      .select('*')
      .single();
    if (presetError) throw presetError;

    const { error: deleteError } = await supabase.from('stand_preset_items').delete().eq('preset_id', preset.id);
    if (deleteError) throw deleteError;
    const items = normalizePackTemplateItems(template.items);
    if (items.length) {
      const { error: itemError } = await supabase.from('stand_preset_items').insert(
        items.map((item) => packTemplateItemRow(item, preset.id)),
      );
      if (itemError) throw itemError;
    }
    updatedPresets.push({ ...savedPreset, stand_preset_items: items.map((item) => packTemplateItemRow(item, preset.id)) });
  }
  return updatedPresets;
}

function normalizePackTemplateItems(items = []) {
  return Array.isArray(items) ? items.filter((item) => item?.type) : [];
}

function packTemplateItemRow(item = {}, presetId) {
  const config = { ...(item.config || {}), included: true, priceMode: 'included', basePresetId: presetId };
  return {
    preset_id: presetId,
    item_uid: item.item_uid || item.id,
    type: item.type,
    label: item.label || item.type,
    x: Number(item.x || 0),
    y: Number(item.y || 0),
    z: Number(item.z || 0),
    rotation: Number(item.rotation || 0),
    wall: item.wall || null,
    config,
    included: true,
    price_mode: 'included',
  };
}

async function ensurePresetForOffer(salon, offer) {
  const { data: existing, error: findError } = await supabase
    .from('stand_presets')
    .select('*')
    .eq('salon_id', salon.id)
    .eq('offer_id', offer.id)
    .eq('is_active', true);

  if (findError) throw findError;
  const existingByLayout = new Map((existing || []).map((preset) => [preset.layout || 'u', { ...preset, stand_preset_items: [] }]));
  const missingLayouts = layouts.filter((layout) => !existingByLayout.has(layout.id));

  if (missingLayouts.length) {
    const { data: created, error: insertError } = await supabase
      .from('stand_presets')
      .insert(missingLayouts.map((layout) => ({
        salon_id: salon.id,
        offer_id: offer.id,
        name: `Scene de base ${offer.name} - ${salon.name} - ${layout.label}`,
        description: `Objets inclus et placement de base pour ${offer.name} sur ${salon.name} (${layout.label})`,
        width_m: 5,
        depth_m: 5,
        height_m: 2.5,
        layout: layout.id,
        base_config: { price_mode: 'included', layout_reference: layout.id },
        is_active: true,
      })))
      .select('*');

    if (insertError) throw insertError;
    (created || []).forEach((preset) => existingByLayout.set(preset.layout || 'u', { ...preset, stand_preset_items: [] }));
  }

  const presets = layouts.map((layout) => existingByLayout.get(layout.id)).filter(Boolean);
  return attachPresetItems(presets, await fetchPresetItems(presets));
}

async function fetchPresetItems(presets = []) {
  const presetIds = presets.map((preset) => preset.id).filter(Boolean);
  if (!presetIds.length) return [];

  const { data, error } = await supabase
    .from('stand_preset_items')
    .select('*')
    .in('preset_id', presetIds);

  if (error) throw error;
  return data || [];
}

function makeLocalPreset(salon, offer) {
  return layouts.map((layout) => ({
    id: `${offer.id}-preset-${layout.id}`,
    salon_id: salon.id,
    offer_id: offer.id,
    name: `Scene de base ${offer.name} - ${salon.name} - ${layout.label}`,
    width_m: 5,
    depth_m: 5,
    height_m: 2.5,
    layout: layout.id,
    base_config: { layout_reference: layout.id },
    stand_preset_items: [],
  }));
}

async function linkMondaySourceToOffer(salon, offer) {
  const existing = await findMondaySourceForPack(salon, offer.name);
  if (!existing) return null;

  const { data, error } = await supabase
    .from('monday_sources')
    .update({ salon_id: salon.id, offer_id: offer.id })
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

async function findMondaySourceForPack(salon, packName) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('monday_sources')
    .select('*')
    .eq('offer', packName);
  if (error) throw error;
  return (data || []).find((source) => sourceMatchesSalon(source, salon)) || null;
}

function sourceMatchesSalon(source, salon) {
  if (!source || !salon) return false;
  if (source.salon_id && source.salon_id === salon.id) return true;
  const sourceName = normalizeKey(source.salon);
  const fullName = normalizeKey(salonSourceLabel(salon));
  const legacyName = normalizeKey(String(salon?.name || '').replace(/\s*20\d{2}\b/, ''));
  return sourceName === fullName || (legacyName && sourceName === legacyName);
}

function sourceMatchesOffer(source, offer) {
  if (!source || !offer) return false;
  if (source.offer_id && source.offer_id === offer.id) return true;
  return normalizeKey(source.offer) === normalizeKey(offer.name);
}

function salonSourceLabel(salon) {
  return String(salon?.name || salon?.salon || 'Salon')
    .split(/[—/-]/)[0]
    .trim() || 'Salon';
}

function normalizeKey(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function defaultMondayMappingForPack() {
  return {
    client_name: ['texte2', 'texte8'],
    client_email: 'email',
    width_m: 'chiffres',
    depth_m: 'chiffres9',
  };
}

function packDisplayOrder(packName = '') {
  const key = packName.trim().toLowerCase();
  if (key === 'confort') return 10;
  if (key === 'signature' || key === 'business') return 20;
  if (key === 'siae') return 25;
  if (key === 'prestige') return 30;
  return 99;
}

function attachPresetItems(presets, items) {
  return presets.map((preset) => ({
    ...preset,
    stand_preset_items: items.filter((item) => item.preset_id === preset.id),
  }));
}

function groupLocalSalons(scenes) {
  const groups = new Map();
  scenes.forEach((scene) => {
    const name = scene.event_name || scene.salon || 'Salon à définir';
    const key = name.toLowerCase();
    const current = groups.get(key) || {
      id: key,
      name,
      slug: key.replace(/\s+/g, '-'),
      year: Number(String(name).match(/\b(20\d{2})\b/)?.[1]) || new Date().getFullYear(),
      status: 'active',
      location: scene.source_payload?.location || 'Lieu à définir',
      starts_on: null,
      ends_on: null,
      cover_url: null,
      offers: [],
      presets: [],
      scenes: [],
    };
    current.scenes.push(scene);
    groups.set(key, current);
  });
  const packDefinitions = [...new Map(scenes
    .map((scene) => String(scene.offer || scene.options?.includedPack || '').trim())
    .filter(Boolean)
    .map((name) => [normalizeKey(name), { id: slugifyAsset(name), slug: slugifyAsset(name), name, metadata: {} }])).values()];
  return [...groups.values()].map((salon) => ({ ...salon, packDefinitions }));
}

function filterSalons(salons, filters = {}) {
  const search = filters.search?.trim().toLowerCase();
  return salons.filter((salon) => {
    if (filters.status && salon.status !== filters.status) return false;
    if (!search) return true;
    const haystack = [
      salon.name,
      salon.slug,
      salon.location,
      salon.status,
      ...(salon.packDefinitions || []).map((pack) => pack.name),
      ...(salon.offers || []).map((offer) => offer.name),
      ...(salon.scenes || []).flatMap((scene) => [scene.client_name, scene.project_name, scene.salon, scene.offer]),
    ];
    return haystack.filter(Boolean).some((value) => String(value).toLowerCase().includes(search));
  });
}

function groupScenesByClient(scenes) {
  const groups = new Map();
  scenes.forEach((scene) => {
    const email = scene.client_email?.trim().toLowerCase();
    const name = scene.client_name?.trim().toLowerCase();
    const key = email ? `email:${email}` : `name:${name || scene.id}`;
    const current = groups.get(key) || {
      id: key,
      client_key: key,
      display_name: scene.client_name || scene.client_email || 'Client sans nom',
      company_name: scene.client_name || '',
      email: scene.client_email || '',
      phone: '',
      commercial_name: scene.source_payload?.commercial_name || '',
      metadata: { source: 'local' },
      created_at: scene.created_at,
      updated_at: scene.updated_at,
      scenes: [],
    };
    current.scenes.push(scene);
    groups.set(key, current);
  });
  return [...groups.values()];
}

function filterClients(clients, filters = {}) {
  const search = filters.search?.trim().toLowerCase();
  const pack = filters.pack?.trim().toLowerCase();
  return clients.filter((client) => {
    const scenes = client.scenes || [];
    if (filters.salon && !scenes.some((scene) => [scene.salon, scene.event_name].filter(Boolean).some((value) => value.toLowerCase().includes(filters.salon.toLowerCase())))) return false;
    if (pack && !scenes.some((scene) => String(scene.offer || '').toLowerCase() === pack)) return false;
    if (filters.status && !scenes.some((scene) => scene.status === filters.status || scene.client_status === filters.status)) return false;
    if (!search) return true;

    const haystack = [
      client.display_name,
      client.company_name,
      client.email,
      client.phone,
      client.commercial_name,
      ...scenes.flatMap((scene) => [scene.client_name, scene.project_name, scene.salon, scene.offer, scene.client_email, scene.monday_item_id]),
    ];

    return haystack.filter(Boolean).some((value) => String(value).toLowerCase().includes(search));
  });
}

function filterScenes(scenes, filters = {}) {
  const search = filters.search?.trim().toLowerCase();
  const pack = String(filters.pack || filters.offer || '').trim().toLowerCase();
  return scenes.filter((scene) => {
    if (filters.salon && ![scene.salon, scene.event_name].filter(Boolean).some((value) => value.toLowerCase().includes(filters.salon.toLowerCase()))) return false;
    if (pack && String(scene.offer || '').toLowerCase() !== pack) return false;
    if (filters.status && scene.status !== filters.status) return false;
    if (!search) return true;

    return [scene.client_name, scene.project_name, scene.salon, scene.offer, scene.client_email]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(search));
  });
}

export async function listTestMemberEmails() {
  if (!supabase) return [];
  const { data, error } = await supabase.from('admin_test_members').select('email');
  if (error) throw error;
  return (data || []).map(row => row.email);
}

export async function setTestMemberEmail(email, enabled) {
  if (!supabase) throw new Error('Supabase requis.');
  const table = supabase.from('admin_test_members');
  const key = String(email || '').trim().toLowerCase();
  const { error } = enabled ? await table.insert({ email: key }) : await table.delete().eq('email', key);
  if (error && !(enabled && error.code === '23505')) throw error;
}

export async function listBatFeedback(sceneId = '') {
  if (!supabase) return [];
  let query = supabase.from('scene_bat_feedback').select('*').order('created_at', { ascending: false });
  if (sceneId) query = query.eq('scene_id', sceneId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function addBatFeedback(sceneId, body) {
  if (!supabase) throw new Error('Supabase requis.');
  const { data, error } = await supabase.from('scene_bat_feedback').insert({ scene_id: sceneId, body: body.trim() }).select().single();
  if (error) throw error;
  return data;
}

export async function resolveBatFeedback(id, resolved) {
  if (!supabase) throw new Error('Supabase requis.');
  const { data, error } = await supabase.from('scene_bat_feedback').update({ resolved }).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function saveSalonHangingSetback(salonId, setbackMm) {
  if (!supabase) throw new Error('Supabase requis.');
  const { error } = await supabase.from('salon_hanging_settings').upsert({ salon_id: salonId, setback_mm: setbackMm });
  if (error) throw error;
}

async function hangingSettingsBySalon(ids = []) {
  if (!supabase || !ids.length) return new Map();
  const settings = new Map();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabase.from('salon_hanging_settings').select('salon_id,setback_mm').in('salon_id', ids.slice(offset, offset + 100));
    // The configurator keeps its default until the migration is available.
    if (error) { console.warn('Hanging setback unavailable', error.code); return settings; }
    for (const row of data || []) settings.set(row.salon_id, row.setback_mm);
  }
  return settings;
}
