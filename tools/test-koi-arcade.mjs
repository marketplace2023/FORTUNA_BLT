import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { loadGames } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';
import { sha256 } from '../server/util.js';

const gameId = process.argv[2] ?? 'koi-dorado';
const panda = gameId === 'panda-zen';
const game = loadGames().get(gameId);
const fixtures = new Map();
for (let i = 0; i < 100000 && fixtures.size < 4; i++) {
  const result = game.play(new Drbg(sha256(`${gameId}-arcade-${i}`)));
  const kind = result.frames.at(-1).full ? 'full'
    : result.feature ? result.frames.length > 1 && 'respin'
      : result.win ? 'win' : 'loss';
  if (kind && !fixtures.has(kind)) fixtures.set(kind, result);
}
assert.equal(fixtures.size, 4);

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const data = await mkdtemp(path.join(tmpdir(), `${gameId}-arcade-`));
const server = spawn(process.execPath, ['server/index.js', '--dev'], {
  env: { ...process.env, PORT: String(port), DATA_DIR: data },
  stdio: 'ignore', windowsHide: true,
});
let browser;
try {
  for (let i = 0; i < 100; i++) {
    if ((await fetch(`${origin}/api/site`).catch(() => null))?.ok) break;
    await delay(100);
  }
  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${origin}/play/${gameId}`);
  await page.getByRole('button', { name: 'Jugar demo', exact: true }).press('Enter', { noWaitAfter: true });
  const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
  const status = page.locator('#announcement');
  const reels = page.locator('#reel-summary');
  await spin.waitFor();
  const describeGrid = (frame, includeLocks = false) => frame.grid[0].map((_, row) => {
    const names = frame.grid.map((col) => game.def.symbols[col[row]].n);
    return `Fila ${row + 1}: ${names.join(', ')}.`;
  }).join(' ') + (includeLocks && frame.locked.length ? ` Casillas bloqueadas: ${frame.locked.length}.` : '');

  await status.evaluate((node) => {
    window.arcadeAnnouncements = [];
    const board = document.querySelector('#reel-summary');
    new MutationObserver(() => window.arcadeAnnouncements.push({
      message: node.textContent,
      grid: board.textContent,
    })).observe(node, { childList: true });
  });

  for (const kind of ['loss', 'win', 'respin', 'full']) {
    const result = fixtures.get(kind);
    await page.evaluate(() => { window.arcadeAnnouncements.length = 0; });
    await page.route('**/api/spin', (route) => route.fulfill({
      json: { result, win: result.win, balance: 2000 - 1 + result.win },
    }), { times: 1 });
    await spin.press('Enter', { noWaitAfter: true });
    await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent));
    if (kind === 'full') assert.match(await status.textContent(), /^Pantalla llena ×10/);
    if (kind === 'win') assert.match(await status.textContent(), /^Premio:/);
    const final = result.frames.at(-1);
    if (panda) {
      assert.equal(await reels.textContent(), describeGrid(final));
      if (result.feature) {
        const target = game.def.symbols[result.feature.target].n;
        const states = await page.evaluate(() => window.arcadeAnnouncements.filter(({ message }) => message.startsWith('Respin ')));
        assert.deepEqual(states, result.frames.map((frame) => ({
          message: `Respin ${frame.respin} · ${target} · ${frame.locked.length} bloqueadas`,
          grid: describeGrid(frame, true),
        })));
      }
    } else {
      assert.ok((await reels.textContent()).startsWith(describeGrid(final)));
      if (kind === 'respin') {
        assert.ok(await page.evaluate(() => window.arcadeAnnouncements.some(({ message }) => /Respin.*bloqueadas/.test(message))));
      }
    }
  }

  const initial = await page.request.get(`${origin}/api/me`).then((result) => result.json());
  const realSpin = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
  await spin.press('Enter', { noWaitAfter: true });
  await page.keyboard.press('Space');
  const response = await realSpin;
  assert.equal(response.status(), 200);
  const receipt = await response.json();
  await spin.waitFor();
  const player = await page.request.get(`${origin}/api/me`).then((result) => result.json());
  assert.equal(player.balance, receipt.balance);
  assert.equal(receipt.balance, Number((initial.balance - receipt.bet + receipt.win).toFixed(4)));
  const rounds = await page.request.get(`${origin}/api/history?game=${gameId}`).then((result) => result.json());
  assert.equal(rounds.length, 1);
  await page.getByRole('button', { name: 'Ajustes', exact: true }).press('Enter', { noWaitAfter: true });
  await page.getByRole('button', { name: 'Historial', exact: true }).press('Enter', { noWaitAfter: true });
  await page.getByRole('button', { name: 'Verificar ronda 1 de esta página' }).press('Enter', { noWaitAfter: true });
  await page.waitForFunction(() => /idéntico al registrado/.test(document.querySelector('#announcement').textContent));
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  const auto = page.getByRole('button', { name: 'Juego automático', exact: true });
  await auto.press('Enter', { noWaitAfter: true });
  let autoRequests = 0;
  await page.route('**/api/spin', (route) => {
    autoRequests++;
    return route.fulfill({ json: { result: fixtures.get('respin'), win: 0, balance: 1999 } });
  });
  await page.getByRole('button', { name: 'Iniciar 10 giros automáticos' }).press('Enter', { noWaitAfter: true });
  await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent));
  await delay(350);
  assert.equal(autoRequests, 1, 'El respin detiene el juego automático con la opción predeterminada');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight), false);
  if (panda) {
    await page.unroute('**/api/spin');
    await page.getByRole('button', { name: 'Tabla de pagos', exact: true }).press('Enter', { noWaitAfter: true });
    await page.getByRole('button', { name: 'Reglas', exact: true }).press('Enter', { noWaitAfter: true });
    await page.getByRole('heading', { name: 'Respin con bloqueo', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Ajustes', exact: true }).press('Enter', { noWaitAfter: true });
    await page.getByRole('button', { name: 'Cambiar sonido' }).press('Enter', { noWaitAfter: true });
    await page.reload();
    await spin.waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('sound')), '0');

    await page.route('**/api/spin', async (route) => {
      const committed = await route.fetch();
      assert.equal(committed.status(), 200);
      await route.abort();
    }, { times: 1 });
    await spin.press('Enter', { noWaitAfter: true });
    await page.waitForFunction(() => /fetch|network/i.test(document.querySelector('#announcement').textContent));
    await spin.waitFor();
    const current = await page.request.get(`${origin}/api/me`).then((result) => result.json());
    const credits = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    assert.ok((await page.locator('#credit-summary').textContent()).startsWith(`Saldo demo: ${credits.format(current.balance)}.`));
    await page.getByRole('button', { name: 'Volver al lobby' }).press('Enter', { noWaitAfter: true });
    await page.waitForURL(`${origin}/`);
  }
  assert.deepEqual(errors, []);
  console.log(`PASS ${gameId} PixiJS: pérdida, premio, respin, pantalla llena, cargo único, saldo, historial, auto y móvil.`);
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  await rm(data, { recursive: true, force: true });
}
