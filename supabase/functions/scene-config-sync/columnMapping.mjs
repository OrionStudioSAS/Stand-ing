const boardColumns = {
  '18395911999': { carpet: 'color_mksf2dm5', footprint: 'empreinte5', wall: 'color_mksfgcrz', counter: 'color_mkvqwjj0', counterSign: 'color_mksfnv5a', head: 'color_mksfxp3h' },
  '18395912050': { carpet: 'color_mksf2dm5', footprint: 'color_mm7dea15', wall: 'color_mm7d5sx6', counter: 'color_mm7d1pfe', counterSign: 'color_mm8rkt6m', head: 'color_mksfwef1', cover: 'color_mm8rnhqb' },
  '18410370871': { carpet: 'color_mm7dg3t2', footprint: 'color_mm7dv5q1', wall: 'color_mm7da28y', counter: 'color_mm7dbstk', headText: ['texte38', 'text_mks097wb'], head: 'statut3' },
};

export const hasMondaySceneMapping = (boardId) => Object.hasOwn(boardColumns, String(boardId));

const clean = (value) => String(value ?? '').trim();
const norm = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const words = (item) => norm([item.type, item.label, item.options?.variantLabel, item.options?.variantGroupLabel].join(' '));
const round = (value) => Math.round(value * 100) / 100;
const isIncluded = (item) => Boolean(item.included || item.basePresetId || item.priceMode === 'included' || item.price_mode === 'included');
const spanMeters = (item) => words(item).match(/\b([123])\s*M(?:ETRES?)?\b/)?.[1];

function column(columns, ids, titles, types) {
  const allowed = columns.filter((col) => types.includes(col.type) && titles.some((title) => norm(col.title) === norm(title)));
  for (const id of [].concat(ids || [])) {
    const match = allowed.find((col) => col.id === id);
    if (match) return match;
  }
  for (const title of titles) {
    const matches = allowed.filter((col) => norm(col.title) === norm(title));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) return null;
  }
  return null;
}

function labels(col) {
  if (!col) return [];
  try {
    const settings = col.settings ?? JSON.parse(col.settings_str || '{}');
    const values = Array.isArray(settings.labels)
      ? settings.labels.filter((entry) => !entry.is_deactivated).map((entry) => entry.label ?? entry)
      : Object.values(settings.labels || {});
    return values.filter((value) => typeof value === 'string' && value.trim());
  } catch {
    return [];
  }
}

function pick(col, candidates) {
  const available = labels(col);
  for (const candidate of candidates.filter(Boolean).map(norm)) {
    const matched = available.find((value) => norm(value) === candidate);
    if (matched) return matched;
  }
  return '';
}

const codes = (text) => norm(text).match(/\b[A-Z]{0,2}\d{3,4}[A-Z]?\b/g) || [];
function pickColor(col, values, fallback = []) {
  const candidates = values.filter(Boolean);
  const codeList = [...new Set(candidates.flatMap(codes))];
  const name = candidates[0];
  const exact = pick(col, [name && codeList[0] ? `${name} - ${codeList[0]}` : '', ...candidates]);
  if (exact) return exact;
  for (const code of codeList) {
    const matches = labels(col).filter((label) => codes(label).includes(code));
    if (matches.length === 1) return matches[0];
  }
  return pick(col, fallback);
}

function colorFields(source, prefix) {
  return ['Name', 'Code', 'Reference', 'Id'].map((suffix) => source?.[prefix + suffix]);
}

const custom = ['PERSONNALISÉ', 'PERSONNALISÉE', 'AUTRE'];
const artworkValue = (col, selected, hasFile) => pick(col, !selected ? ['NON'] : hasFile
  ? ['OUI - FICHIER OK', 'FICHIER OK', 'VISUEL OK', 'OUI']
  : ['OUI - ATT FICHIER', 'ATT FICHIER', 'ATT VISUEL', 'OUI']);
const hasSlotImage = (options) => Object.values(options?.textureSlotValues || {}).some((slot) => slot?.visualEnabled !== false && slot?.imageUrl);
const hasArtwork = (options) => Boolean(options?.posterImageUrl || options?.headMainImageUrl || options?.previewUrl || options?.imageUrl || hasSlotImage(options));

function counterColor(col, counter) {
  if (!counter) return pick(col, ['NON']);
  const opt = counter.options || {};
  const fields = colorFields(opt, 'binary2Color');
  const mode = norm(opt.binary2ColorMode);
  if (mode.includes('WHITE') && !fields.some(Boolean)) return pickColor(col, ['BLANC', 'W908']);
  if (mode.includes('WOOD') || /^BOIS$/.test(norm(fields[0]))) {
    return pickColor(col, fields, ['BOIS', 'BOIS - H3331', 'H3331', 'H3303']);
  }
  if (!fields.some(Boolean) && !opt.binary2Color && !mode && /\bBOIS\b/.test(words(counter))) {
    return pickColor(col, ['BOIS', 'H3331'], ['H3303']);
  }
  return pickColor(col, fields, opt.binary2Color || fields.some(Boolean) ? custom : []);
}

function reserveSelection(items, options, lines) {
  const candidates = [...items, ...lines].filter((item) => /\bRESERVE\b/.test(words(item)) && !item.type?.startsWith('wall-cover'));
  if (options.reserveOptionType === '__none__' && !items.some((item) => candidates.includes(item))) return { present: false };
  const selected = options.reserveOptionType && options.reserveOptionType !== '__none__'
    ? candidates.find((item) => item.type === options.reserveOptionType) || { type: options.reserveOptionType }
    : candidates[0];
  if (!selected) return Object.hasOwn(options, 'reserveOptionType') ? { present: false } : null;
  const area = clean(`${selected.label || ''} ${selected.type || ''}`).match(/\b([1-9]\d*(?:[,.]\d+)?)\s*m\s*(?:²|2\b)/i)?.[1];
  return { present: true, area };
}

function amco(lines) {
  const eligible = lines.filter((line) => !line.mandatory && line.type !== 'mandatory-furniture-insurance' && Number.isFinite(Number(line.total)));
  const paid = eligible.filter((line) => Number(line.total) > 0);
  const deductions = paid.length ? eligible.filter((line) => ['wall-cover-allowance', 'pack-accessories-allowance'].includes(line.type) && Number(line.total) < 0) : [];
  const relevant = [...paid, ...deductions];
  return {
    total: Math.max(0, round(relevant.reduce((sum, line) => sum + Number(line.total), 0))),
    detail: relevant.map((line) => {
      const amount = round(Number(line.total)).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      const quantity = Number(line.quantity || 1);
      return `${quantity > 1 ? `${quantity} × ` : ''}${clean(line.label) || clean(line.type) || 'Option'}${line.reference ? ` — ${clean(line.reference)}` : ''} : ${amount} € HT`;
    }).join('\n'),
  };
}

export function planMondaySceneUpdates(scene, columns, boardId = clean(scene.monday_board_id)) {
  const payload = scene.source_payload || {};
  const options = payload.options || {};
  const lines = Array.isArray(payload.pricing?.lines) ? payload.pricing.lines : null;
  const items = (scene.scene_items || []).map((row) => ({ ...row.config, type: row.type, label: row.label || row.config?.label }))
    .filter((item) => !item.options?.prestigeHidden && !item.options?.partitionHeadHidden && !item.options?.counterHidden);
  if (!hasMondaySceneMapping(boardId)) return [];
  const board = boardColumns[boardId];
  const prestige = boardId === '18395912050';
  // The old Prestige column temporarily shares the same title as its replacement.
  const writableColumns = prestige ? columns.filter((col) => col.id !== 'color_mksf24j7') : columns;
  const signature = boardId === '18410370871' || norm(scene.offer) === 'SIGNATURE';
  const changes = [];
  const add = (col, value) => {
    if (col && value !== undefined && !changes.some((change) => change.id === col.id)) changes.push({ id: col.id, title: col.title, value });
  };
  const status = (key, titles, resolve) => {
    const col = column(writableColumns, board?.[key], titles, ['status', 'color']);
    if (!col) return;
    const label = resolve(col);
    if (label) add(col, { label });
  };
  const text = (key, titles, value) => {
    const col = column(writableColumns, board?.[key], titles, ['text', 'long_text']);
    if (col) add(col, col.type === 'long_text' ? { text: clean(value) } : clean(value));
  };
  const state = (key, titles, enabled) => status(key, titles, (col) => pick(col, [enabled ? 'OUI' : 'NON']));

  status('step1', ['ÉTAPE 1'], (col) => pick(col, ['CONFIG EFFECTUÉ', 'CONFIGURATION EFFECTUÉE']));
  const carpet = colorFields(options, 'carpetColor');
  status('carpet', ['MOQUETTE'], (col) => options.carpetThick
    ? pick(col, carpet[0] ? [`EPAISSE (${carpet[0]})`, `MOQUETTE EPAISSE (${carpet[0]})`] : [])
      || pick(col, ['EPAISSE', 'MOQUETTE EPAISSE', ...custom])
    : pickColor(col, carpet, carpet.some(Boolean) ? custom : []));
  const arches = items.filter((item) => /(?:^|\bASSET )ARCHE\b/.test(norm(item.type)) || /^ARCHE\b/.test(norm(item.label)));
  const arch = prestige && options.prestigeArchEnabled === false ? null : arches.find(isIncluded) || arches[0];
  const footprint = arch && signature && colorFields(arch.options, 'signatureArchColor').some(Boolean)
    ? colorFields(arch.options, 'signatureArchColor') : colorFields(options, 'carpetFootprintColor');
  status('footprint', ['EMPREINTE 2', 'EMPREINTE'], (col) =>
    (signature ? !arch : options.carpetFootprintEnabled === false || options.technicalFloorType)
      ? pick(col, ['NON']) : pickColor(col, footprint, footprint.some(Boolean) ? custom : []));
  const fabric = colorFields(options, 'wallFabricColor');
  status('wall', ['COTON CLOISON', 'COTON 2', 'COTON'], (col) => pickColor(col, fabric, fabric.some(Boolean) ? custom : []));

  const counters = items.filter((item) => /\b(?:BANQUE (?:D )?ACCUEIL|COMPTOIR (?:D )?ACCUEIL|COMPTOIR)\b/.test(words(item)));
  const counter = counters.find(isIncluded) || counters[0];
  status('counter', ['COMPTOIR 2', 'COMPTOIR', 'BANQUE ACCUEIL'], (col) => counterColor(col, counter));
  const logo = counter?.options || {};
  status('counterSign', ['SIGNA COMPTOIR 2', 'SIGNA COMPTOIR', 'SIGNA BANQUE', 'LOGO COMPTOIR'], (col) =>
    artworkValue(col, logo.binary3Enabled !== false && !!(logo.binary3ImageUrl || logo.binary3VisualPending || logo.binary3Enabled || hasSlotImage(logo)), logo.binary3ImageUrl || hasSlotImage(logo)));

  status('arch', ['ARCHE', 'ARCHES'], (col) => {
    const size = arch && spanMeters(arch);
    return pick(col, arch ? [arch.label, size && `ARCHE ${size} M`, size && `${size} M`, 'OUI'] : ['NON']);
  });

  const signs = items.filter((item) => /\bENSEIGNE HAUTE\b|\bVISCOM SUSPENDU\b/.test(words(item)));
  const sign = prestige && options.prestigeSignageEnabled === false ? null : signs.find(isIncluded) || signs[0];
  status('sign', ['ENSEIGNE HAUTE'], (col) => {
    const size = sign && spanMeters(sign);
    return pick(col, sign ? [sign.label, /HEXAGON/.test(words(sign)) && 'HEXAGONALE',
      size && `ENSEIGNE HAUTE ${size} M`, size && `${size} M`, 'OUI'] : ['NON']);
  });
  status('signArtwork', ['SIGNA ENSEIGNE HAUTE'], (col) => artworkValue(col, !!sign, hasArtwork(sign?.options)));

  const cover = Object.values(options.wallCovers || {}).filter((value) => value?.enabled);
  status('cover', ['BACHE 2,5 M', 'VISUEL 2,5 M²', 'BACHE', 'BACHE CLOISON'], (col) =>
    artworkValue(col, cover.length > 0, cover.length > 0 && cover.every(hasArtwork)));

  state('pacman', ['PACMAN Ø1000', 'PACMAN'], items.some((item) => /\bPACMAN\b/.test(words(item))));
  for (const [title, pattern] of [
    ['VISCOM SUSPENDU Ø1600', /\bVISCOM SUSPENDU\b/],
    ['VISCOM CLOISON Ø1120', /\bVISCOM CLOISON\b/],
    ['VISCOM', /\bVISCOM\b/],
  ]) {
    const item = items.find((item) => pattern.test(words(item)));
    status('viscom', [title], (col) => artworkValue(col, !!item, hasArtwork(item?.options)));
  }
  const video = items.find((item) => /\bVIDEO\b/.test(words(item)));
  // A physical screen does not establish whether a production video was supplied.
  if (video?.options?.videoUrl) status('video', ['VIDEO'], (col) => pick(col, ['VIDEO OK', 'OUI - FICHIER OK', 'FICHIER OK']));

  if (board) {
    const reserve = reserveSelection(items, options, lines || []);
    if (reserve) {
      status('reserve', ['RESERVE'], (col) => pick(col, reserve.present
        ? [reserve.area ? `${reserve.area} M²` : '', reserve.area ? `RESERVE ${reserve.area} M²` : '', 'OUI'] : ['NON']));
      const reserveFabric = colorFields(options, 'reserveWallFabricColor');
      status('reserveWall', ['COTON RESERVE'], (col) => reserve.present
        ? pickColor(col, reserveFabric, reserveFabric.some(Boolean) ? custom : []) : pick(col, ['NON']));
    }
    const sides = ['left', 'right'].filter((side) => options[`partitionHead${side === 'left' ? 'Left' : 'Right'}Enabled`] === true);
    const heads = items.filter((item) => /\bTETE DE CLOISON\b/.test(words(item)));
    if (sides.length || heads.length || typeof options.partitionHeadLeftEnabled === 'boolean' || typeof options.partitionHeadRightEnabled === 'boolean') {
      status('head', ['VISUEL TETE DE CLOISON', 'TETE DE CLOISON', 'TDC 2', 'TDC'], (col) => {
        const visual = sides.length ? sides.map((side) => options.partitionHeadVisuals?.[side]) : heads.map((item) => item.options);
        return artworkValue(col, visual.length > 0, visual.length > 0 && visual.every(hasArtwork));
      });
    }
  }
  const company = options.partitionHeadCompany || payload.partitionHeadCompany || payload.contactDetails?.company || payload.company_name || scene.client_name || scene.project_name;
  const noHead = options.partitionHeadLeftEnabled === false && options.partitionHeadRightEnabled === false
    && !items.some((item) => /\bTETE DE CLOISON\b/.test(words(item)));
  if (company && !noHead) text('headText', ['TEXTE TETE DE CLOISON'], company);

  if (lines) {
    const result = amco(lines);
    text('amco', ['AMCO'], result.detail);
    const amount = column(columns, null, ['AMCO €', 'AMCO', 'TOTAL AMCO', 'MONTANT AMCO'], ['numbers']);
    add(amount, String(result.total));
  }
  return changes;
}
