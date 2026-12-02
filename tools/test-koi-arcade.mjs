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

const game = loadGames().get('koi-dorado');
const fixtures = new Map();
for (let i = 0; i < 100000 && fixtures.size < 4; i++) {
  const result = game.play(new Drbg(sha256(`koi-arcade-${i}`)));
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
const data = await mkdtemp(path.join(tmpdir(), 'koi-arcade-'));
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
  await page.goto(`${origin}/play/koi-dorado`);
  await page.getByRole('button', { name: 'Jugar demo', exact: true }).press('Enter');
  const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
  const status = page.locator('#announcement');
  const reels = page.locator('#reel-summary');
  await spin.waitFor();
  await status.evaluate((node) => {
    window.koiAnnouncements = [];
    new MutationObserver(() => window.koiAnnouncements.push(node.textContent)).observe(node, { childList: true });
  });

  for (const kind of ['loss', 'win', 'respin', 'full']) {
    const result = fixtures.get(kind);
    await page.route('**/api/spin', (route) => route.fulfill({
      json: { result, win: result.win, balance: 2000 - 1 + result.win },
    }), { times: 1 });
    await spin.press('Enter');
    await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent));
    if (kind === 'full') assert.match(await status.textContent(), /^Pantalla llena ×10/);
    if (kind === 'win') assert.match(await status.textContent(), /^Premio:/);
    const final = result.frames.at(-1);
    const firstRow = final.grid.map((column) => game.def.symbols[column[0]].n).join(', ');
    assert.ok((await reels.textContent()).includes(`Fila 1: ${firstRow}.`));
  }
  assert.ok(await page.evaluate(() => window.koiAnnouncements.some((line) => /Respin.*bloqueadas/.test(line))));

  const realSpin = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
  await spin.press('Enter');
  const response = await realSpin;
  assert.equal(response.status(), 200);
  const receipt = await response.json();
  await spin.waitFor();
  const player = await page.request.get(`${origin}/api/me`).then((result) => result.json());
  assert.equal(player.balance, receipt.balance);
  await page.getByRole('button', { name: 'Ajustes', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Historial', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Verificar ronda 1 de esta página' }).press('Enter');
  await page.waitForFunction(() => /idéntico al registrado/.test(document.querySelector('#announcement').textContent));
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  const auto = page.getByRole('button', { name: 'Juego automático', exact: true });
  await auto.press('Enter');
  let autoRequests = 0;
  await page.route('**/api/spin', (route) => {
    autoRequests++;
    return route.fulfill({ json: { result: fixtures.get('respin'), win: 0, balance: 1999 } });
  });
  await page.getByRole('button', { name: 'Iniciar 10 giros automáticos' }).press('Enter');
  await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent));
  await delay(350);
  assert.equal(autoRequests, 1, 'El respin detiene el juego automático con la opción predeterminada');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight), false);
  assert.deepEqual(errors, []);
  console.log('PASS Koi Dorado PixiJS: giro normal, premio, respin, pantalla llena, saldo, historial, auto y móvil.');
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  await rm(data, { recursive: true, force: true });
}
