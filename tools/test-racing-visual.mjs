import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { buildRacing, RACING_DEF } from '../server/games/racing.js';
import { Drbg } from '../server/rng.js';
import { sha256 } from '../server/util.js';

const root = path.resolve(import.meta.dirname, '..');
const dir = await mkdtemp(path.join(tmpdir(), 'racing-visual-'));
const origin = 'http://127.0.0.1:4320';
const output = path.join(root, 'output/racing-2d');
await mkdir(output, { recursive: true });
const server = spawn(process.execPath, ['server/index.js', '--dev'], {
  cwd: root, env: { ...process.env, PORT: '4320', DATA_DIR: dir }, stdio: 'ignore', windowsHide: true,
});
const result = buildRacing(RACING_DEF).play(new Drbg(sha256('visual-race')), {
  offerSeed: sha256('visual-card'), horseId: 4,
});

let browser;
try {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(origin + '/api/site')).ok) break; } catch {}
    await delay(100);
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 824 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/play/hipodromo-royale');
  await page.waitForSelector('#track[data-renderer="pixi-webgl"][data-horses="8"]');
  await page.getByRole('button', { name: 'Elegir Esmeralda', exact: true }).click();
  for (const [name, shot] of [['Lateral', 'side'], ['Frontal', 'front'], ['Meta', 'finish'], ['Auto', 'start']]) {
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#track').getAttribute('data-shot'), shot);
  }
  for (const [width, height] of [[390, 844], [320, 568], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }

  // Drive the same production renderer with a recorded fixture, without betting.
  await page.route('**/__visual-test', route => route.fulfill({
    contentType: 'text/html',
    body: '<body style="margin:0"><main style="width:100vw;height:100vh"><canvas id="scene"></canvas></main></body>',
  }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(origin + '/__visual-test');
  await page.evaluate(async result => {
    const { RaceTrack } = await import('/js/race-track.js');
    window.qa = new RaceTrack(document.querySelector('#scene'), ids => { window.qaOrder = ids; });
    await qa.ready;
    if (!qa.view) throw new Error('Renderizador no disponible');
    const draw = qa.view.draw;
    qa.view.draw = scene => { window.qaScene = scene; draw(scene); };
    qa.setCard(result.card);
    await qa.play(result, { reduced: true });
  }, result);
  const launch = await page.evaluate(async () => {
    const { projectRaceRunner } = await import('/js/race-track-sprites.js');
    await qa.prepareStart();
    const closed = qa.canvas.dataset.gates;
    const size = [qa.canvas.clientWidth, qa.canvas.clientHeight];
    const origins = qaScene.entries.map(entry => projectRaceRunner(entry, qaScene, 'start', ...size));
    return { closed, origins };
  });
  assert.equal(launch.closed, 'closed');
  const firstOrigin = launch.origins[0], lastOrigin = launch.origins.at(-1);
  const across = { x: lastOrigin.x - firstOrigin.x, y: lastOrigin.y - firstOrigin.y };
  assert(across.x < 0 && across.y > 0, 'The row projects across the track, down and to the left');
  assert(launch.origins.every(({ x, y }) =>
    Math.abs((x - firstOrigin.x) * across.y - (y - firstOrigin.y) * across.x) < .001),
  'All eight runners start on one transverse line');
  await page.screenshot({ path: path.join(output, 'starting-stalls.png') });
  const released = await page.evaluate(async () => {
    const { projectRaceRunner } = await import('/js/race-track-sprites.js');
    qa.gateOpening = 1;
    qa.time = qa.duration * .044;
    qa.draw();
    const size = [qa.canvas.clientWidth, qa.canvas.clientHeight];
    return { gates: qa.canvas.dataset.gates, positions: qaScene.entries.map(entry =>
      projectRaceRunner(entry, qaScene, 'start', ...size)) };
  });
  assert.equal(released.gates, 'open');
  assert(released.positions.every(({ x, y }, i) => x > launch.origins[i].x && y > launch.origins[i].y),
    'Every runner advances down and to the right, across the starting line');
  await page.screenshot({ path: path.join(output, 'starting-release.png') });
  const frontAdvances = await page.evaluate(async () => {
    const { projectRaceRunner } = await import('/js/race-track-sprites.js');
    return [[1280, 720], [390, 690]].every(([width, height]) =>
      qaScene.entries.every(entry => {
        const before = projectRaceRunner({ ...entry, distance: 74 }, { leader: 75, phase: .47 }, 'front', width, height);
        const after = projectRaceRunner({ ...entry, distance: 78 }, { leader: 87, phase: .55 }, 'front', width, height);
        return after.y > before.y && after.size > before.size &&
          Math.abs(after.x - width / 2) > Math.abs(before.x - width / 2);
      }));
  });
  assert(frontAdvances, 'Frontal runners approach even when their gap to the leader grows');
  for (const [name, phase, shot] of [
    ['start', .035, 'start'], ['side', .27, 'side'], ['front', .52, 'front'],
    ['finish-approach', .90, 'finish'], ['finish', .989, 'finish'], ['official', 1, 'finish'],
  ]) {
    const state = await page.evaluate(phase => {
      qa.time = qa.duration * phase;
      qa.gateOpening = null;
      qa.draw();
      return { shot: qaScene.shot, horses: qaScene.entries.length, order: qaOrder };
    }, phase);
    assert.equal(state.shot, shot);
    assert.equal(state.horses, 8);
    if (phase === 1) assert.deepEqual(state.order, result.order);
    await page.screenshot({ path: path.join(output, name + '.png') });
  }

  const photo = await page.evaluate(async () => {
    const { projectRaceRunner } = await import('/js/race-track-sprites.js');
    qa.setCamera('front');
    const width = qa.canvas.clientWidth, height = qa.canvas.clientHeight;
    const frames = qa.result.order.slice(0, 3).map(id => {
      qa.photoFrame(qa.runners.get(id).finishMs, id);
      const entry = qaScene.entries.find(runner => runner.horse.id === id);
      return { shot: qaScene.shot, selected: qaScene.selected,
        offset: projectRaceRunner(entry, qaScene, 'meta', width, height).x - width / 2 };
    });
    qa.photoFrame(qa.duration * 1.025);
    const trailing = qaScene.entries.map(entry => {
      const { x, size } = projectRaceRunner(entry, qaScene, 'meta', width, height);
      return x - size;
    });
    qa.finish();
    return { frames, clear: trailing.every(x => x > width / 2), restoredShot: qaScene.shot };
  });
  assert.deepEqual(photo.frames.map(frame => frame.selected), result.order.slice(0, 3));
  assert(photo.frames.every(frame => frame.shot === 'photo' && Math.abs(frame.offset) < .001));
  assert(photo.clear, 'Every tail must clear the finish stripe');
  assert.equal(photo.restoredShot, 'front');
  await page.evaluate(() => {
    const id = qa.result.order[1];
    qa.photoFrame(qa.runners.get(id).finishMs, id);
  });
  await page.screenshot({ path: path.join(output, 'photo-finish.png') });
  await page.setViewportSize({ width: 390, height: 690 });
  await page.waitForFunction(() => document.querySelector('#scene').clientWidth === innerWidth);
  await page.screenshot({ path: path.join(output, 'mobile.png') });

  const frameTime = await page.evaluate(() => qa.time);
  const lost = await page.evaluate(() => {
    const extension = qa.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    extension?.loseContext();
    return Boolean(extension);
  });
  if (lost) {
    await page.waitForSelector('#scene[data-renderer="pixi-canvas"][data-shot="photo"]');
    assert.equal(await page.evaluate(() => qa.time), frameTime);
  }

  const fallback = await browser.newContext();
  await fallback.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
      return kind.startsWith('webgl') ? null : getContext.call(this, kind, ...args);
    };
  });
  const fallbackPage = await fallback.newPage();
  fallbackPage.on('pageerror', error => errors.push(error.message));
  await fallbackPage.goto(origin + '/play/hipodromo-royale');
  await fallbackPage.waitForSelector('#track[data-renderer="pixi-canvas"][data-horses="8"]');
  await fallbackPage.getByRole('button', { name: 'Frontal', exact: true }).click();
  assert.equal(await fallbackPage.locator('#track').getAttribute('data-shot'), 'front');
  await fallback.close();

  const missing = await browser.newPage();
  missing.on('pageerror', error => errors.push(error.message));
  await missing.route('**/gallop-front.webp', route => route.abort());
  await missing.goto(origin + '/play/hipodromo-royale');
  await missing.waitForSelector('#track[data-renderer^="pixi-"][data-horses="8"]');
  await missing.getByRole('button', { name: 'Frontal', exact: true }).click();
  assert.equal(await missing.locator('#track').getAttribute('data-shot'), 'front');
  assert.deepEqual(errors, []);
  console.log('PASS 2.5D: eight runners, auto and manual cameras, exact finish, mobile, Canvas fallback and missing sprite sheet.');
} finally {
  await browser?.close();
  server.kill();
  await delay(300);
  await rm(dir, { recursive: true, force: true });
}
