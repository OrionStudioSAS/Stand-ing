import assert from 'node:assert/strict';
import test from 'node:test';
import { planMondaySceneUpdates } from '../supabase/functions/scene-config-sync/columnMapping.mjs';

const status = (id, title, ...labels) => ({
  id, title, type: 'status', settings_str: JSON.stringify({ labels: Object.fromEntries(labels.map((label, index) => [index, label])) }),
});
const field = (id, title, type = 'text') => ({ id, title, type });
const item = (type, label, options = {}, config = {}) => ({ type, label, config: { ...config, options } });
const plan = (boardId, columns, options, items = [], lines) => Object.fromEntries(
  planMondaySceneUpdates({
    monday_board_id: boardId, source_payload: { options, pricing: { lines } }, scene_items: items,
  }, columns).map(({ id, value }) => [id, value]),
);
const files = ['NON', 'OUI - ATT FICHIER', 'OUI - FICHIER OK'];
const makeLabel = (label) => ({ label });

test('SMCL Prestige updates the new counter sign and skips production workflow columns', () => {
  const result = plan('18395912050', [
    status('statut464', 'ÉTAPE 1', 'CONFIG EFFECTUÉ'),
    status('statut8', 'ÉTAPE 3', 'CONFIG EFFECTUÉ'),
    field('personnes__1', 'Dessinateur', 'people'),
    status('color_mksf24j7', 'SIGNA COMPTOIR', ...files),
    status('color_mm8rkt6m', 'SIGNA COMPTOIR', ...files),
    status('color_mm7d1pfe', 'COMPTOIR', 'BOIS - H3331', 'BLANC - W908'),
    status('color_mksfjfte', 'ARCHE', 'OUI', 'NON'),
    status('color_mksfg972', 'ENSEIGNE HAUTE', 'OUI', 'NON'),
    status('color_mm8rnhqb', 'BACHE 2,5 M', ...files),
    status('color_mm8rdw09', 'LUMITEX TDC', ...files),
    status('color_mm8rf9z7', 'ACHAT TDC', ...files),
    status('video', 'VIDEO', 'NON', 'VIDEO OK'),
    field('notes', 'INFORMATION POUR PLAN', 'long_text'),
  ], { wallCovers: { back: { enabled: true, previewUrl: 'https://example.com/back.jpg' }, side: { enabled: false } } }, [
    item('banque-accueil', 'Banque accueil supplémentaire', { binary2ColorName: 'Bois' }),
    item('comptoir-inclus', 'Comptoir accueil', { binary2ColorName: 'Blanc', binary2ColorReference: 'W908', binary3Enabled: true, binary3ImageUrl: 'https://example.com/logo.png' }, { included: true }),
    item('arche', 'Arche', { prestigeHidden: true }),
    item('enseigne-haute', 'Enseigne haute', { prestigeHidden: true }),
    item('tv', 'TV 55'),
  ]);
  assert.deepEqual(result, {
    statut464: makeLabel('CONFIG EFFECTUÉ'),
    color_mm7d1pfe: makeLabel('BLANC - W908'),
    color_mm8rkt6m: makeLabel('OUI - FICHIER OK'),
    color_mksfjfte: makeLabel('NON'),
    color_mksfg972: makeLabel('NON'),
    color_mm8rnhqb: makeLabel('OUI - FICHIER OK'),
  });
});

test('Signature distinguishes cotton, receives the arch color and artwork, and deducts allowances from AMCO', () => {
  const result = plan('18410370871', [
    status('color_mm7da28y', 'COTON CLOISON', 'BLANC - 303', 'ANTHRACITE - 214'),
    status('color_mks0bd40', 'COTON RESERVE', 'BLANC - 303', 'ANTHRACITE - 214'),
    status('color_mkrk7hcy', 'RESERVE', 'NON', '2 M²'),
    status('color_mm7dv5q1', 'EMPREINTE', 'NON', 'BLEU MARINE - 0809'),
    status('color_mkrk4gey', 'ARCHE', 'OUI', 'NON'),
    status('statut3', 'VISUEL TETE DE CLOISON', ...files),
    status('color_mkrkrfbt', 'ENSEIGNE HAUTE', 'OUI', 'NON'),
    status('tc', 'SIGNA ENSEIGNE HAUTE', ...files),
    field('texte38', 'TEXTE TETE DE CLOISON'),
    field('text_mks097wb', 'TEXTE TETE DE CLOISON'),
    field('long_text', 'AMCO', 'long_text'),
    field('numbers9', 'AMCO', 'numbers'),
    status('elingue', 'ELINGUE', '4,25 m'),
    status('allee', 'ALLEE PLAN', 'DROITE'),
    field('facturation', 'FACTURATION BE', 'numbers'),
    status('mdb', 'VISUEL BACHE MDB', ...files),
  ], {
    wallFabricColorName: 'Blanc', wallFabricColorCode: '303',
    reserveWallFabricColorName: 'Anthracite', reserveWallFabricColorCode: '214',
    reserveOptionType: 'group-reserve-2m2-test', carpetFootprintEnabled: false, technicalFloorType: 'standard',
    partitionHeadLeftEnabled: true, partitionHeadRightEnabled: true, partitionHeadCompany: 'Nom exposant',
    partitionHeadVisuals: { left: { headMainImageUrl: 'https://example.com/logo.jpg' }, right: { visualPending: true } },
  }, [
    item('arche-signature', 'Arche Signature', { signatureArchColorName: 'Marine', signatureArchColorCode: '0809' }),
    item('enseigne-haute', 'Enseigne haute 1m', { textureSlotValues: { artwork: { imageUrl: 'https://example.com/sign.png' } } }),
  ], [
    { type: 'wall-cover', label: 'Bâches', total: 800, quantity: 4 },
    { type: 'wall-cover-allowance', label: 'Forfait bâches', total: -500 },
    { type: 'table', label: 'Table', total: 120 },
    { type: 'pack-accessories-allowance', label: 'Forfait accessoires', total: -120 },
    { type: 'mandatory-furniture-insurance', label: 'Assurance', total: 31.22 },
  ]);
  assert.deepEqual({ ...result, long_text: undefined }, {
    color_mm7da28y: makeLabel('BLANC - 303'), color_mks0bd40: makeLabel('ANTHRACITE - 214'),
    color_mkrk7hcy: makeLabel('2 M²'), color_mm7dv5q1: makeLabel('BLEU MARINE - 0809'),
    color_mkrk4gey: makeLabel('OUI'), statut3: makeLabel('OUI - ATT FICHIER'),
    color_mkrkrfbt: makeLabel('OUI'), tc: makeLabel('OUI - FICHIER OK'),
    texte38: 'Nom exposant', long_text: undefined, numbers9: '300',
  });
  assert.match(result.long_text.text, /Forfait bâches : -500 € HT/);
  assert.doesNotMatch(result.long_text.text, /Assurance/);
});

test('SMCL Confort leaves ambiguous or incompatible fields untouched and uses exact existing statuses', () => {
  const result = plan('18395911999', [
    status('color_mksf2dm5', 'MOQUETTE', 'EPAISSE (GRIS CLAIR)', 'GRIS CLAIR - 0939'),
    status('empreinte5', 'EMPREINTE', 'NON', 'ORANGE - 0450'),
    status('color_mksfxp3h', 'TDC', ...files),
    status('candidate1', 'COTON CLOISON', 'BLANC - 303'),
    status('candidate2', 'COTON CLOISON', 'BLANC - 303'),
    field('counterText', 'COMPTOIR', 'long_text'),
    status('manual', 'POSE SIGNA BANQUE', ...files),
    status('step2', 'ÉTAPE 2', 'CONFIG EFFECTUÉ'),
  ], {
    carpetThick: true, carpetColorName: 'Gris clair', carpetColorCode: '0939',
    carpetFootprintColorCode: '0450', wallFabricColorCode: '303',
    partitionHeadLeftEnabled: false, partitionHeadRightEnabled: false,
  });
  assert.deepEqual(result, {
    color_mksf2dm5: makeLabel('EPAISSE (GRIS CLAIR)'),
    empreinte5: makeLabel('ORANGE - 0450'),
    color_mksfxp3h: makeLabel('NON'),
  });
});

test('removing the automatic reserve and an unverified old counter-sign column cannot produce false positives', () => {
  const result = plan('18410370871', [
    status('reserve', 'RÉSERVE', 'OUI', 'NON'),
    status('fabric', 'COTON RÉSERVE', 'BLANC - 303', 'NON'),
    status('arc', 'ARCHE', 'OUI', '2 M', '3 M'),
  ], { reserveOptionType: '__none__', reserveWallFabricColorCode: '303' }, [
    item('asset-arche-signature-3m-spot', 'Arche Signature 3m'),
  ]);
  assert.deepEqual(result, { reserve: makeLabel('NON'), fabric: makeLabel('NON'), arc: makeLabel('3 M') });
  assert.deepEqual(plan('18395912050', [
    status('color_mksf24j7', 'SIGNA COMPTOIR', ...files),
  ], {}, [item('comptoir', 'Comptoir', { binary3ImageUrl: 'https://example.com/logo.jpg' })]), {});
});
