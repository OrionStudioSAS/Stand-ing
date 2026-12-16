import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const appId = resolve('src/__admin-bat-reload-app.jsx');
const pageId = resolve('src/__admin-bat-reload-page.jsx');
const appSource = await readFile('src/App.jsx', 'utf8');
const picto = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><circle cx="15" cy="15" r="12" fill="#333"/></svg>');
const asset = { type: 'asset-bat-reload', label: 'Picto de test', is_active: true, dimensions: { size: [.6, 1, .6], packs: ['Confort'], batPictoUrl: picto } };
const target = { id: 'scene-reload', share_token: 'target-link', client_name: 'Équipe test', client_email: 'owner@example.test', project_name: 'Stand à rouvrir', layout: 'back',
  offer: 'Confort', salon: 'Salon de vérification', dimensions: { width: 5, depth: 4 }, source_payload: { hall: 'Hall 10' } };
const other = { ...target, id: 'other', share_token: 'other-link', project_name: 'Autre stand', client_email: 'test@example.test', source_payload: { hall: 'Hall A' }, items: [] };
const fixtures = `
export * from '/src/data/sceneStore.js?bat-reload-original';
const target = ${JSON.stringify(target)}, other = ${JSON.stringify(other)}, asset = ${JSON.stringify(asset)};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function listScenes() { await wait(100); return [other]; }
export async function listClients() { await wait(180); return [{ id:'test-client', company_name:'ROZO exemple', display_name:target.client_name, scenes:[target, other] }]; }
const roster = [{ id:'test-member', email: 'test@example.test', display_name:'Test interne', kind:'exposant' }];
let addresses = [];
let feedback = JSON.parse(sessionStorage.getItem('bat-feedback-fixtures') || '[]');
const persistFeedback = () => sessionStorage.setItem('bat-feedback-fixtures', JSON.stringify(feedback));
export async function listAdminUsers() { return roster; }
let setback = 500;
export async function listSalons() { return [{ id:'salon-test', name:'Salon de vérification', status:'active', year:new Date().getFullYear(), scenes:[target, other], offers:[], hanging_setback_mm:setback }]; }
export async function saveSalonHangingSetback(id, value) { if(id !== 'salon-test') throw new Error('Bad salon'); setback = value; }

export async function listTestMemberEmails() { return addresses; }
export async function setTestMemberEmail(email, checked) { addresses = checked ? [...addresses, email] : addresses.filter(value => value !== email); }
export async function listBatFeedback(id) { return feedback.filter(row => !id || row.scene_id === id); }
export async function addBatFeedback(scene_id, body) {
  const row = { id: crypto.randomUUID(), body, scene_id, resolved:false, created_at: new Date().toISOString() };
  feedback.push(row); persistFeedback(); return row;
}
export async function resolveBatFeedback(id, resolved) { const row = feedback.find(row => row.id === id); row.resolved = resolved; persistFeedback(); return row; }
export async function listObjectBank() { await wait(320); return [asset]; }
export async function getSceneByToken(token) {
  if (token !== target.share_token) throw new Error('Mauvaise scène');
  return { ...target, items: [{ id:'reload-picto', type:asset.type, x:0, z:0 }] };
}
`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'admin-bat-reload',
  resolveId(id) {
    if (id === '/src/__admin-bat-reload-app.jsx') return appId;
    if (id === '/src/__admin-bat-reload-page.jsx') return pageId;
  },
  load(id) {
    if (id === appId) return appSource.replace("createRoot(document.getElementById('root')).render(<App />);", 'export { AdminDashboard };');
    if (id === pageId) return `import React from 'react'; import { createRoot } from 'react-dom/client';
      import { AdminDashboard } from '/src/__admin-bat-reload-app.jsx';
      createRoot(document.getElementById('root')).render(<AdminDashboard user={{ id:'admin-test', email:'admin@example.test' }} adminProfile={{ role_label:'admin' }} />);`;
    if (id === resolve('src/data/supabaseClient.js')) return 'export const supabase=null;';
    if (id === resolve('src/data/sceneStore.js')) return fixtures;
  },
  configureServer(vite) {
    vite.middlewares.use('/admin', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/src/__admin-bat-reload-page.jsx"></script>');
    });
  },
}] });

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/admin`);
  const nav = page.getByRole('navigation', { name: 'Navigation admin' });
  await nav.getByRole('button', { name: 'Utilisateurs' }).click();
  await page.getByRole('checkbox', { name: 'Test', exact: true }).check();
  await nav.getByRole('button', { name: 'Salons', exact: true }).click();
  await page.locator('.admin-salon-v2-card').filter({ hasText: 'Salon de vérification' }).getByRole('button', { name: 'Ouvrir', exact: true }).click();
  await page.getByLabel('Retrait des enseignes hautes (mm)').fill('750');
  await page.getByRole('button', { name: 'Enregistrer le retrait' }).click();
  await page.getByText('Retrait enregistré.', { exact: true }).waitFor();
  await page.getByRole('combobox', { name: 'Type de scènes' }).selectOption('test');
  assert.equal(await page.getByRole('row').filter({ hasText: 'Autre stand' }).count(), 1);
  assert.equal(await page.getByRole('row').filter({ hasText: target.project_name }).count(), 0);
  await nav.getByRole('button', { name: 'Exposants' }).click();
  const testFilter = page.getByRole('combobox', { name: 'Type de scènes' });
  await testFilter.selectOption('test');
  await page.locator('.admin-exhibitors-entry > summary').click();
  assert.equal(await page.getByText('Autre stand', { exact: true }).count(), 1);
  assert.equal(await page.getByText(target.project_name, { exact: true }).count(), 0);
  await testFilter.selectOption('all');
  const hallFilter = page.getByRole('combobox', { name: 'Filtrer par hall' });
  assert.deepEqual(await hallFilter.locator('option').allTextContents(), ['Tous les halls', 'Hall 10', 'Hall A']);
  await page.getByRole('combobox', { name: 'Trier les exposants' }).selectOption('hall');
  assert.match(await page.locator('.admin-exhibitors-count').innerText(), /triés par hall/);
  await hallFilter.selectOption('a');
  assert.equal(await page.getByText('Autre stand', { exact: true }).count(), 1);
  assert.equal(await page.getByText(target.project_name, { exact: true }).count(), 0);
  await hallFilter.selectOption('');
  await testFilter.selectOption('production');
  const row = page.locator('.admin-exhibitors-entry');
  if (!await row.evaluate(element => element.open)) await row.locator('summary').click();
  await row.getByRole('button', { name: 'Retour BAT', exact: true }).click();
  const feedbackDialog = page.getByRole('dialog', { name: 'Retour BAT' });
  await feedbackDialog.getByLabel('Correction à apporter').fill('Revoir la cote à gauche.');
  await feedbackDialog.getByRole('button', { name: 'Ajouter le retour' }).click();
  await feedbackDialog.getByText('Revoir la cote à gauche.', { exact: true }).waitFor();
  await feedbackDialog.getByRole('button', { name: 'Fermer' }).click();
  await nav.getByRole('button', { name: 'Retours BAT' }).click();
  await page.getByText('Revoir la cote à gauche.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Marquer comme traité' }).click();
  await page.getByRole('combobox', { name: 'Statut des retours BAT' }).selectOption('resolved');
  await page.getByRole('button', { name: 'Rouvrir', exact: true }).waitFor();
  await nav.getByRole('button', { name: 'Exposants' }).click();
  await page.getByRole('textbox', { name: 'Rechercher un exposant' }).fill('ROZO exemple');
  await page.locator('.admin-exhibitors-entry > summary').click();
  await page.getByRole('button', { name: 'Ouvrir la fiche exposant' }).click();
  await page.locator('.admin-exhibitors-profile-scene').filter({ hasText: target.project_name }).getByRole('button', { name: 'Modifier le BAT' }).click();
  const editor = page.getByRole('dialog', { name: 'Éditeur du BAT' });
  await editor.getByRole('heading', { name: target.project_name }).waitFor();
  await editor.getByRole('button', { name: 'Ajouter une annotation' }).click();
  await editor.getByLabel("Texte de l'annotation").fill('Annotation avant actualisation');
  const feedbackButton = editor.getByRole('button', { name: 'Retour BAT', exact: true });
  await feedbackButton.click();
  await feedbackDialog.getByLabel('Correction à apporter').fill('Nouveau retour depuis l’éditeur.');
  await feedbackDialog.getByRole('button', { name: 'Ajouter le retour' }).click();
  await feedbackDialog.getByText('Nouveau retour depuis l’éditeur.', { exact: true }).waitFor();
  await feedbackDialog.getByLabel('Correction à apporter').press('Escape');
  await feedbackDialog.waitFor({ state: 'hidden' });
  assert.equal(await editor.getByLabel("Texte de l'annotation").inputValue(), 'Annotation avant actualisation');
  assert.equal(await feedbackButton.evaluate(button => button === document.activeElement), true);
  await editor.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await editor.getByText('BAT enregistré.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => history.state.adminBatSceneId), target.id);
  await page.evaluate(() => localStorage.setItem('standing-admin-active-tab', 'salons'));
  await page.reload();
  await editor.getByRole('heading', { name: target.project_name }).waitFor();
  await editor.getByText('Annotation avant actualisation', { exact: true }).waitFor();
  await editor.locator('[data-bat-id="reload-picto"] svg').waitFor({ state: 'attached' });
  assert.equal(await page.getByRole('textbox', { name: 'Rechercher un exposant' }).inputValue(), '', 'No need to restore or re-enter the search');
  await editor.getByRole('button', { name: "Fermer l'éditeur BAT" }).click();
  assert.equal(await page.evaluate(() => history.state.adminBatSceneId), undefined);
  await page.reload();
  await page.getByRole('heading', { name: 'Salons', exact: true }).first().waitFor();
  assert.equal(await editor.count(), 0);

  await nav.getByRole('button', { name: 'Retours BAT' }).click();
  const feedbackRow = page.locator('.admin-bat-feedback-row').filter({ hasText: 'Nouveau retour depuis l’éditeur.' });
  await feedbackRow.waitFor();
  const sceneLink = feedbackRow.getByRole('link', { name: 'Voir la scène' });
  assert.match(await sceneLink.getAttribute('href'), /[?]scene=target-link$/);
  assert.equal(await sceneLink.getAttribute('target'), '_blank');
  const download = page.waitForEvent('download');
  await feedbackRow.getByRole('button', { name: 'Télécharger le BAT' }).click();
  assert.match((await download).suggestedFilename(), /[.]pdf$/);
  await page.getByRole('textbox', { name: 'Rechercher', exact: true }).fill('Nouveau retour');
  await feedbackRow.getByRole('button', { name: 'Ouvrir le BAT' }).click();
  await editor.getByRole('heading', { name: target.project_name }).waitFor();
  assert.equal(await page.evaluate(() => history.state.adminBatOrigin), 'bat-feedback');
  await editor.getByRole('button', { name: "Fermer l'éditeur BAT" }).click();
  await page.getByRole('heading', { name: 'Retours BAT', exact: true }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Rechercher', exact: true }).inputValue(), 'Nouveau retour');
  await feedbackRow.getByRole('button', { name: 'Ouvrir le BAT' }).click();
  await editor.getByRole('heading', { name: target.project_name }).waitFor();
  await feedbackButton.click();
  await feedbackDialog.getByLabel('Correction à apporter').fill('Retour depuis l’onglet BAT.');
  await feedbackDialog.getByRole('button', { name: 'Ajouter le retour' }).click();
  await feedbackDialog.getByText('Retour depuis l’onglet BAT.', { exact: true }).waitFor();
  await feedbackDialog.getByRole('button', { name: 'Fermer' }).click();
  await page.reload();
  await editor.getByRole('heading', { name: target.project_name }).waitFor();
  await editor.getByRole('button', { name: "Fermer l'éditeur BAT" }).click();
  await page.getByRole('heading', { name: 'Retours BAT', exact: true }).waitFor();
  await page.getByText('Retour depuis l’onglet BAT.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => history.state.adminBatOrigin), undefined);

  await page.evaluate(() => history.replaceState({ ...history.state, adminBatSceneId: 'deleted-scene' }, ''));
  await page.reload();
  await page.getByRole('alert').getByText('Cette scène est introuvable ou son BAT ne peut pas être chargé.').waitFor();
  assert.equal(await page.evaluate(() => history.state.adminBatSceneId), undefined, 'A stale link never opens a different scene');
  assert.equal(await editor.count(), 0);
  assert.deepEqual(errors, []);
  console.log('Admin BAT: editor feedback, PDF and scene actions, origin on close/reload, saved edits and stale scene handling');
} finally {
  await browser?.close();
  await server.close();
}
