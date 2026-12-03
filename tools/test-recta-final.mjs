import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { RECTA_FINAL_DEF, buildRecordedRace } from '../server/games/recta-final.js';
import { OPEN_MS, ROUND_MS } from '../server/recta-final-rounds.js';
import { Store } from '../server/store.js';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'output', 'recta-final');
const { recordedRace: { races } } = RECTA_FINAL_DEF;
const model = buildRecordedRace(RECTA_FINAL_DEF);
assert.equal(races.length, 93);
assert.equal(model.par.rows.length, 64);
assert(model.par.rtp > 95.8 && model.par.maxRtp <= 96);
for (const [index, race] of races.entries()) {
  for (const [draw, multiplier] of [[0, 3], [100, 2], [500, 1]]) {
    const { winner, place } = race;
    const tickets = [
      { first: winner, second: winner, units: 10000 },
      { first: winner, second: place, units: 10000 },
      { first: place, second: winner, units: 10000 },
    ];
    const result = model.play({ int: size => size === 10000 ? draw : index }, { tickets });
    assert.equal(result.raceId, race.id);
    assert.equal(result.multiplier, multiplier);
    assert(result.tickets[0].paid > 0 && result.tickets[1].paid > 0);
    assert.equal(result.tickets[2].paid, 0);
    assert.equal(result.paid, result.tickets.slice(0, 2).reduce((sum, ticket) =>
      sum + Math.round(ticket.payout * 10000 * multiplier), 0));
  }
}

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
const origin = `http://127.0.0.1:${port}`;
await new Promise(resolve => probe.close(resolve));
const data = await mkdtemp(path.join(tmpdir(), 'recta-final-test-'));
const clock = path.join(data, 'clock.txt');
const preload = path.join(data, 'clock.mjs');
const opens = Math.floor(Date.now() / ROUND_MS) * ROUND_MS;
const setTime = ms => writeFile(clock, String(opens + ms));
await setTime(5000);
await writeFile(preload, `import { readFileSync } from 'node:fs'; let now; Date.now = () => Number(readFileSync(${JSON.stringify(clock)}, 'utf8')) || now; now = ${opens};`);

function start() {
  const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, 'server/index.js', '--production'], {
    cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: data, ADMIN_PASSWORD: 'recta-final-test' },
    stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
  });
  return { child, stopped: once(child, 'exit') };
}

async function ready() {
  for (let i = 0; i < 80; i++) {
    if ((await fetch(origin + '/api/site').catch(() => null))?.ok) return;
    await delay(100);
  }
  assert.fail('El servidor de producción no arrancó. Ejecuta npm run build.');
}
let server = start();
let browser;
try {
  await ready();
  const media = await fetch(origin + '/video/recta-final/01.mp4', { headers: { Range: 'bytes=0-255' } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get('content-type'), 'video/mp4');
  assert.equal((await media.arrayBuffer()).byteLength, 256);
  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
  const request = context.request;
  const state = async () => (await request.get('/api/recta-final/program')).json();
  assert((await request.post('/api/auth/demo', { data: {} })).ok());
  const initial = await state();
  assert.equal(initial.current.ticket, null);
  assert.equal(initial.balance, 2000);
  // Read the next two arrivals from the test clock before placing any tickets.
  await setTime(OPEN_MS + 1000);
  const firstRace = (await state()).current;
  await setTime(ROUND_MS + OPEN_MS + 1000);
  const secondRace = (await state()).current;
  await setTime(5000);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const createElement = Document.prototype.createElement;
    Document.prototype.createElement = function (...args) {
      const element = createElement.apply(this, args);
      if (element instanceof HTMLVideoElement) window.testRaceVideo = element;
      return element;
    };
  });
  const errors = [];
  const videos = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().endsWith('.mp4')) videos.push(request.url()); });
  await page.goto('/play/recta-final');
  await page.getByRole('button', { name: /^Ganador 4,/ }).waitFor();
  await mkdir(output, { recursive: true });
  for (const [width, height] of [[320, 568], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const controls = [...document.querySelectorAll('button[aria-label]')];
      return document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight
        && controls.length >= 64 && controls.every(control => {
          const box = control.getBoundingClientRect();
          return box.top >= -1 && box.left >= -1 && box.bottom <= innerHeight + 1 && box.right <= innerWidth + 1;
        });
    }, null, { timeout: 5000 });
    if (width === 320) await page.screenshot({ path: path.join(output, 'tablero-movil.png') });
  }
  const chips = page.getByRole('button', { name: /^Ficha / });
  assert.equal(await chips.count(), initial.chips.length);
  await clickCanvas(page, 'Ficha 100');
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ficha de 100 créditos');
  await clickCanvas(page, 'Ficha 1');
  assert.equal(videos.length, 0);
  await clickCanvas(page, /^Ganador 4,/);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ficha colocada');
  await clickCanvas(page, /^Exacta: primero 4, .+; segundo 7, /);
  await page.waitForFunction(() => document.querySelector('#balance').textContent === '1998');
  await page.screenshot({ path: path.join(output, 'tablero.png') });
  const stale = await request.post('/api/recta-final/ticket', { data: { program: initial.program, revision: initial.revision, tickets: [] } });
  assert.equal(stale.status(), 409);
  await clickCanvas(page, 'Quitar última');
  await page.waitForFunction(() => document.querySelector('#balance').textContent === '1999');
  await clickCanvas(page, 'Borrar todo');
  await page.waitForFunction(() => document.querySelector('#balance').textContent === '2000');
  await page.getByRole('button', { name: new RegExp(`^Ganador ${firstRace.winner},`) }).press('Enter');
  await page.waitForFunction(() => document.querySelector('#balance').textContent === '1999');
  await clickCanvas(page, /^Exacta: primero 4, .+; segundo 7, /);
  await page.waitForFunction(() => document.querySelector('#balance').textContent === '1998');

  // Reopen with the same ledger and advance the server clock across the cutoff.
  server.child.kill();
  await server.stopped;
  await setTime(OPEN_MS + 1000);
  server = start();
  await ready();
  const closed = await state();
  assert.equal(closed.current.ticket.bet, 2);
  assert.equal(closed.current.ticket.result.tickets.length, 2);
  assert.equal(closed.balance, 1998 + closed.current.ticket.win);
  assert.equal((await request.post('/api/recta-final/ticket', { data: {
    program: initial.program, revision: closed.revision, tickets: [],
  } })).status(), 409);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#cabinet').dataset.page === 'video');
  assert.equal(await page.getByRole('button', { name: /^Ganador 4,/ }).count(), 0);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'En carrera');
  assert(videos.some(url => url.endsWith(`/${closed.current.raceId}.mp4`)));
  const outcome = page.locator('#race-outcome');
  assert(await outcome.isHidden());
  await page.screenshot({ path: path.join(output, 'ronda-video.png') });
  await clickCanvas(page, 'Ver tablero');
  await page.getByRole('button', { name: /^Ganador 4,/ }).waitFor();
  await clickCanvas(page, /^Exacta: primero 1, .+; segundo 2, /);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ficha colocada');
  const next = await state();
  assert.equal(next.program, initial.program + 1);
  assert.deepEqual(next.tickets, [{ first: 1, second: 2, units: 10000 }]);
  await clickCanvas(page, 'Quitar última');
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Última ficha retirada');
  await clickCanvas(page, 'Alternar video');
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'En carrera');
  const photoPath = `/assets/recta-final/${closed.current.raceId}.webp`;
  const photoRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === photoPath) photoRequests.push(request);
  });
  await page.evaluate(() => { window.testRaceVideo.playbackRate = .25; });
  const serverFinished = () => page.waitForResponse(async response =>
    new URL(response.url()).pathname === '/api/recta-final/program' && response.ok()
    && (await response.json()).recent[0]?.program === closed.current.program);
  const afterDeadline = serverFinished();
  await setTime(closed.current.endsAt - opens + 300);
  await afterDeadline;
  await serverFinished();
  assert(await page.evaluate(() => !window.testRaceVideo.paused && !window.testRaceVideo.ended));
  assert.equal(await page.locator('#cabinet').getAttribute('data-phase'), 'running');
  assert(await outcome.isHidden());
  assert.equal(photoRequests.length, 0);

  let releasePhoto;
  const photoReady = new Promise(resolve => { releasePhoto = resolve; });
  await page.route(`**${photoPath}`, async route => {
    await photoReady;
    await route.continue();
  });
  const photoRequested = page.waitForRequest(request => new URL(request.url()).pathname === photoPath);
  const finish = page.waitForResponse(response => new URL(response.url()).pathname === photoPath);
  await page.evaluate(() => {
    const video = window.testRaceVideo;
    video.playbackRate = 1;
    video.currentTime = video.duration - .2;
  });
  await photoRequested;
  assert(await page.evaluate(() => window.testRaceVideo.ended && window.testRaceVideo.hasAttribute('src')));
  releasePhoto();
  assert((await finish).ok());
  await page.waitForSelector('#cabinet[data-phase="result"]');
  const result = closed.current.ticket.result;
  assert.deepEqual(await page.locator('#podium strong').allTextContents(), [result.winner, result.place, result.show].map(horse => `#${horse}`));
  await outcome.waitFor();
  assert.equal(await outcome.getAttribute('data-outcome'), 'win');
  const prize = new Intl.NumberFormat('es', { maximumFractionDigits: 4 }).format(closed.current.ticket.win);
  assert.equal(await outcome.locator('#outcome-prize').textContent(), `Premio: ${prize} créditos`);
  await page.screenshot({ path: path.join(output, 'ronda-llegada.png') });
  await page.getByRole('button', { name: 'Cerrar aviso del resultado' }).click();
  await clickCanvas(page, 'Historial');
  await page.getByRole('button', { name: /Premio/ }).waitFor();
  await clickCanvas(page, /Premio/);
  await page.waitForSelector('#cabinet[data-page="receipt"]');
  await clickCanvas(page, 'Ver cuotas ganadoras');
  await page.waitForSelector('#cabinet[data-page="results"]');
  await page.screenshot({ path: path.join(output, 'cuotas-ganadoras.png') });
  assert(await outcome.isHidden());

  await clickCanvas(page, 'Ver tablero');
  const losingHorse = secondRace.winner === 1 ? 2 : 1;
  await clickCanvas(page, new RegExp(`^Ganador ${losingHorse},`));
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ficha colocada');
  await page.setViewportSize({ width: 320, height: 568 });
  await setTime(secondRace.endsAt - opens + 300);
  await outcome.waitFor();
  assert.equal(await page.locator('#cabinet').getAttribute('data-page'), 'board');
  assert.equal(await outcome.getAttribute('data-outcome'), 'loss');
  assert.equal(await outcome.locator('h2').textContent(), 'Apuesta perdida');
  assert(await outcome.locator('#outcome-prize').isHidden());
  assert.match(await page.locator('#outcome-announcement').textContent(), /Apuesta perdida/);
  await page.screenshot({ path: path.join(output, 'aviso-apuesta-perdida.png') });
  assert.deepEqual(errors, []);
  assert.equal(new Store(data).rounds.size, 2);
  execFileSync(process.execPath, ['tools/verify-ledger.js', path.join(data, 'ledger.jsonl'), path.join(data, 'state.json')], { cwd: root, windowsHide: true });
  console.log('Recta Final: apuestas, cierre, video, avisos de premio y pérdida, historial y auditoría verificados.');
} finally {
  await browser?.close();
  server.child.kill();
  await server.stopped;
  await rm(data, { recursive: true, force: true });
}

async function clickCanvas(page, name) {
  const control = page.getByRole('button', { name, exact: typeof name === 'string' });
  await control.waitFor();
  const { x, y, width, height } = await control.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
}

