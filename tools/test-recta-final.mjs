import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { RECTA_FINAL_DEF, buildRecordedRace } from '../server/games/recta-final.js';
import { Store } from '../server/store.js';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'output', 'recta-final');
const { id, recordedRace: { races } } = RECTA_FINAL_DEF;
const model = buildRecordedRace(RECTA_FINAL_DEF);
assert.equal(races.length, 93);
assert.equal(new Set(races.map(race => race.id)).size, races.length);
for (const [index, race] of races.entries()) {
  for (let horseId = 1; horseId <= 8; horseId++) {
    const result = model.play({ int: size => { assert.equal(size, races.length); return index; } }, { horseId });
    assert.deepEqual([result.raceId, result.winner, result.place, result.show], [race.id, race.winner, race.place, race.show]);
    assert.equal(result.win, horseId === race.winner ? model.par.rows[horseId - 1].payout : 0);
  }
}
assert(model.par.rtp > 95.8 && model.par.maxRtp <= 96);

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
const origin = `http://127.0.0.1:${port}`;
await new Promise(resolve => probe.close(resolve));
const data = await mkdtemp(path.join(tmpdir(), 'recta-final-test-'));
const server = spawn(process.execPath, ['server/index.js', '--production'], {
  cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: data, ADMIN_PASSWORD: 'recta-final-test' },
  stdio: 'ignore', windowsHide: true,
});
const stopped = once(server, 'exit');
let browser;
try {
  let ready;
  for (let attempts = 0; attempts < 80 && !ready; attempts++) {
    ready = (await fetch(`${origin}/api/site`).catch(() => null))?.ok;
    if (!ready) await delay(100);
  }
  assert(ready, 'El servidor de producción no arrancó. Ejecuta npm run build.');
  const media = await fetch(`${origin}/video/${id}/01.mp4`, { headers: { Range: 'bytes=0-255' } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get('content-type'), 'video/mp4');
  assert.match(media.headers.get('content-range'), /^bytes 0-255\/\d+$/);
  assert.equal((await media.arrayBuffer()).byteLength, 256);
  const missing = await fetch(`${origin}/video/${id}/01.mp4`, { headers: { Range: 'bytes=9999999999-' } });
  assert.equal(missing.status, 416);

  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
  const request = context.request;
  assert((await request.post('/api/auth/demo', { data: {} })).ok());
  const catalog = await (await request.get('/api/games')).json();
  assert(catalog.some(game => game.id === id && game.engine === 'race'));
  const payload = { gameId: id, requestId: 'same-recta-final-round', horseId: 4, bet: 1 };
  const responses = await Promise.all([1, 2].map(() => request.post('/api/spin', { data: payload })));
  const receipts = await Promise.all(responses.map(async response => {
    assert(response.ok(), await response.text());
    return response.json();
  }));
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(receipts[0].balance, 2000 - payload.bet + receipts[0].win);
  assert.equal((await request.post('/api/spin', { data: { ...payload, horseId: 5 } })).status(), 409);
  assert.equal((await request.post('/api/spin', { data: { ...payload, horseId: 9 } })).status(), 400);

  const page = await context.newPage();
  const errors = [];
  const videos = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().endsWith('.mp4')) videos.push(request.url()); });
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.currentRaceVideo = this;
      return play.call(this);
    };
  });
  await page.goto(`/play/${id}`);
  await page.waitForSelector('#cabinet canvas:visible');
  await page.getByRole('button', { name: /^Caballo 1,/ }).waitFor();
  await mkdir(output, { recursive: true });
  for (const [width, height] of [[320, 568], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await checkLayout(page);
  }
  await page.screenshot({ path: path.join(output, 'seleccion.png') });
  const horses = page.getByRole('button', { name: /^Caballo [1-8],/ });
  const entrants = await horses.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
  assert.equal(entrants.length, 8);
  assert.equal(new Set(entrants.map(label => label.split(', ')[1])).size, 8);
  assert.equal(videos.length, 0);
  assert.equal(await page.getByRole('button', { name: 'Iniciar carrera' }).count(), 0);
  await page.getByRole('button', { name: /^Caballo 4,/ }).press('Enter');
  await page.getByRole('button', { name: 'Iniciar carrera' }).waitFor();
  const originalQuote = await page.locator('#detail').textContent();
  await clickCanvasButton(page, 'Aumentar apuesta');
  assert.notEqual(await page.locator('#detail').textContent(), originalQuote);
  await clickCanvasButton(page, 'Reducir apuesta');
  assert.equal(await page.locator('#detail').textContent(), originalQuote);
  await page.setViewportSize({ width: 320, height: 568 });
  await checkLayout(page);
  await page.screenshot({ path: path.join(output, 'seleccion-movil.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  const initial = page.waitForResponse(response => response.url().endsWith('/api/spin'));
  await clickCanvasButton(page, 'Iniciar carrera');
  const round = await (await initial).json();
  assert.equal(round.bet, 1);
  assert.equal(round.result.selected, 4);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'En carrera'
    && window.currentRaceVideo?.currentTime > .2);
  assert(await page.locator('#podium').isHidden());
  assert.equal(await horses.count(), 0);
  assert.equal(await page.evaluate(() => new URL(window.currentRaceVideo.currentSrc).pathname), `/video/${id}/${round.result.raceId}.mp4`);
  await page.screenshot({ path: path.join(output, 'carrera.png') });

  // Reconectar durante la carrera recupera el mismo recibo y conserva un solo cargo.
  const recovered = page.waitForResponse(response => response.url().endsWith('/api/spin'));
  await page.reload();
  assert.deepEqual(await (await recovered).json(), round);
  await page.waitForFunction(() => window.currentRaceVideo?.currentTime > .2);
  const photo = page.waitForResponse(response => response.url().endsWith(`/${round.result.raceId}.webp`));
  await page.evaluate(() => { window.currentRaceVideo.currentTime = window.currentRaceVideo.duration - .45; });
  await page.waitForSelector('#cabinet[data-phase="result"]');
  assert((await photo).ok());
  await page.waitForSelector('#cabinet canvas:visible');
  const expected = races.find(race => race.id === round.result.raceId);
  assert.deepEqual(await page.locator('#podium strong').allTextContents(), [expected.winner, expected.place, expected.show].map(horse => `#${horse}`));
  assert.equal(await page.locator('#status').textContent(), round.win ? `Premio: ${format(round.win)} créditos` : 'Sin premio');
  assert.equal(await page.locator('#balance').textContent(), format(receipts[0].balance - 1 + round.win));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'llegada.png') });
  await page.setViewportSize({ width: 320, height: 568 });
  await checkLayout(page);
  await page.screenshot({ path: path.join(output, 'movil.png') });
  await clickCanvasButton(page, 'Elegir otro caballo');
  assert.deepEqual(await horses.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), entrants);
  const leaving = page.waitForURL(origin + '/');
  await clickCanvasButton(page, 'Volver al lobby');
  await leaving;
  const ledger = new Store(data);
  assert.equal([...ledger.rounds.values()].filter(entry => entry.gameId === id).length, 2);
  execFileSync(process.execPath, ['tools/verify-ledger.js', path.join(data, 'ledger.jsonl'), path.join(data, 'state.json')],
    { cwd: root, windowsHide: true });
  console.log('Recta Final: catálogo, rondas auditables, recuperación, medios y gabinete verificados.');
} finally {
  await browser?.close();
  server.kill();
  await stopped;
  await rm(data, { recursive: true, force: true });
}

function format(value) {
  return new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

async function checkLayout(page) {
  await page.waitForFunction(() => {
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) return false;
    const controls = [...document.querySelectorAll('button[aria-label]')];
    return controls.length >= 2 && controls.every(element => {
      const box = element.getBoundingClientRect();
      return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth
        && box.width >= 44 && box.height >= 44;
    });
  }, null, { timeout: 5000 }).catch(async error => {
    console.error(JSON.stringify(await page.evaluate(() => ({
      viewport: [innerWidth, innerHeight], scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      controls: [...document.querySelectorAll('button[aria-label]')].map(node => [node.getAttribute('aria-label'), node.getBoundingClientRect().toJSON()]),
    })), null, 2));
    throw error;
  });
}

async function clickCanvasButton(page, name) {
  const control = page.getByRole('button', { name, exact: true });
  await control.waitFor();
  const { x, y, width, height } = await control.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
}

