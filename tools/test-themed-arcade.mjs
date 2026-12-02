import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { arcadeSkins } from '../public/js/slot-arcade-round.js';
import { loadGames } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';
import { sha256 } from '../server/util.js';

function findFixtures(game) {
  const ways = game.def.engine === 'ways';
  const required = ways ? ['loss', 'win', 'chain', 'free', 'retrigger'] : ['loss', 'win', 'wild1', 'wild2', 'wild3'];
  const fixtures = new Map();
  for (let index = 0; index < 100000 && fixtures.size < required.length; index++) {
    const result = game.play(new Drbg(sha256(`${game.def.id}-arcade-${index}`)));
    const kind = ways
      ? result.free ? result.free.retriggers ? 'retrigger' : 'free'
        : result.base.cascades >= 3 ? 'chain' : result.win ? 'win' : 'loss'
      : result.feature ? `wild${result.feature.reels.length}` : result.win ? 'win' : 'loss';
    if (kind === 'chain') {
      const minimum = { 'templo-jaguar': 6, 'oceano-perlas': 8, 'noche-catrinas': 16 }[game.def.id] ?? 4;
      if (!result.base.frames.some(({ win, mult }) => win && mult >= minimum)) continue;
    }
    if (kind === 'win' && ways && result.base.cascades !== 1) continue;
    if (kind === 'retrigger' && result.free.spins.length > 24) continue;
    if (!fixtures.has(kind)) fixtures.set(kind, result);
  }
  assert.deepEqual([...fixtures.keys()].sort(), required.sort(), game.def.id);
  return fixtures;
}

function describeGrid(grid, symbols) {
  return grid[0].map((_, row) => `Fila ${row + 1}: ${grid.map((col) => symbols[col[row]].n).join(', ')}.`).join(' ');
}

const onlyGame = process.argv[2];
if (onlyGame) assert.ok(arcadeSkins[onlyGame], onlyGame);
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const data = await mkdtemp(path.join(tmpdir(), 'fortuna-arcade-'));
const server = spawn(process.execPath, ['server/index.js', '--dev'], {
  env: { ...process.env, PORT: String(port), DATA_DIR: data },
  stdio: 'ignore', windowsHide: true,
});
let browser;
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await fetch(`${origin}/api/site`).catch(() => null))?.ok) break;
    if (server.exitCode !== null || attempt === 99) throw new Error('No arrancó el servidor de prueba');
    await delay(100);
  }
  browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const games = loadGames();
  for (const id of onlyGame ? [onlyGame] : Object.keys(arcadeSkins)) {
    const game = games.get(id);
    const fixtures = findFixtures(game);
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
    const board = page.locator('#reel-summary');
    const credits = page.locator('#credit-summary');
    await page.goto(`${origin}/play/${id}`);
    await page.getByRole('button', { name: 'Jugar demo', exact: true }).press('Enter');
    await spin.waitFor();
    await page.locator('#announcement').evaluate((node) => {
      const board = document.querySelector('#reel-summary');
      window.roundStates = [];
      new MutationObserver(() => window.roundStates.push([node.textContent, board.textContent]))
        .observe(node, { childList: true });
    });

    for (const [kind, result] of fixtures) {
      if (kind === 'chain' || kind === 'wild3') {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.getByRole('button', { name: 'Cambiar velocidad', exact: true }).press('Enter');
      }
      await page.evaluate(() => { window.roundStates.length = 0; });
      const balance = 2000 - 1 + result.win;
      let requests = 0;
      await page.route('**/api/spin', async (route) => {
        requests++;
        assert.deepEqual(route.request().postDataJSON(), { gameId: id, bet: 1 });
        await route.fulfill({ json: { result, win: result.win, balance } });
      });
      const response = page.waitForResponse((res) => res.url().endsWith('/api/spin'));
      await spin.press('Enter');
      await response;
      await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent), null, { timeout: 30000 });
      await spin.waitFor();
      assert.equal(requests, 1, `${id} ${kind}`);
      await page.unroute('**/api/spin');

      const spins = result.base ? [result.base, ...(result.free?.spins ?? [])] : [{ frames: result.frames }];
      const frames = spins.flatMap((entry) => entry.frames);
      const describe = (frame) => describeGrid(frame.grid, game.def.symbols);
      assert.ok((await board.textContent()).startsWith(describe(frames.at(-1))), `${id} ${kind}: tablero final`);
      assert.equal(await credits.textContent(), await page.evaluate(({ balance, win }) => {
        const number = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `Saldo demo: ${number.format(balance)}. Último premio: ${number.format(win)}.`;
      }, { balance, win: result.win }));
      const states = await page.evaluate(() => window.roundStates);
      if (result.base) {
        const cascadeStates = states.filter(([message]) => message.includes(' · Cascada '));
        assert.deepEqual(cascadeStates.map(([, grid]) => grid), frames.map(describe));
        assert.deepEqual(cascadeStates.map(([message]) => Number(message.match(/×(\d+)/)[1])), frames.map(({ mult }) => mult));
        assert.equal(states.filter(([message]) => message.startsWith('¡Más giros!')).length, result.free?.retriggers ?? 0);
        if (result.free) {
          assert.ok(states.some(([message]) => message === `Giros gratis · ${result.free.awarded} concedidos`));
          assert.ok(states.some(([message]) => message.startsWith(`Fin de giros gratis · ${result.free.spins.length} jugados`)));
        }
      } else if (result.feature) {
        const wilds = states.filter(([message]) => message.startsWith('Descarga WILD'));
        assert.deepEqual(wilds.map(([message]) => Number(message.match(/Rodillo (\d+)/)[1]) - 1), result.feature.reels);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }

    await page.getByRole('button', { name: 'Tabla de pagos', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Reglas', exact: true }).press('Enter');
    assert.ok((await page.locator('#rules-summary').textContent()).includes(game.configHash));
    await page.getByRole('button', { name: 'Cerrar menú', exact: true }).press('Enter');

    const feature = [...fixtures.values()].find((result) => result.feature || result.free);
    let autoRequests = 0;
    await page.route('**/api/spin', async (route) => {
      autoRequests++;
      await route.fulfill({ json: { result: feature, win: feature.win, balance: 1999 + feature.win } });
    });
    await page.getByRole('button', { name: 'Juego automático', exact: true }).press('Enter');
    const autoResponse = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await page.getByRole('button', { name: 'Iniciar 10 giros automáticos', exact: true }).press('Enter');
    await autoResponse;
    await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent));
    await spin.waitFor({ timeout: 30000 });
    await delay(750);
    assert.equal(autoRequests, 1, `${id}: el automático debe parar al activar la función`);
    await page.unroute('**/api/spin');

    const receiptPromise = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await spin.press('Enter');
    const receipt = await (await receiptPromise).json();
    await spin.waitFor({ timeout: 30000 });
    const current = await page.request.get(`${origin}/api/me`);
    assert.equal((await current.json()).balance, receipt.balance);
    assert.equal(receipt.balance, Number((2000 - 1 + receipt.win).toFixed(4)));

    let lostReceipt;
    await page.route('**/api/spin', async (route) => {
      lostReceipt = await (await route.fetch()).json();
      await route.abort();
    }, { times: 1 });
    const reconciliation = page.waitForResponse((response) => response.url().endsWith('/api/me'));
    await spin.press('Enter');
    await reconciliation;
    await spin.waitFor({ timeout: 30000 });
    const reconciled = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(lostReceipt.balance);
    assert.ok((await credits.textContent()).startsWith(`Saldo demo: ${reconciled}.`));
    const history = await page.request.get(`${origin}/api/history?game=${id}`);
    assert.equal((await history.json()).length, 2);
    await page.getByRole('button', { name: 'Volver al lobby', exact: true }).press('Enter');
    await page.waitForURL(`${origin}/`);
    assert.deepEqual(errors, [], id);
    await page.close();
    console.log(`PASS: ${id} · ${fixtures.size} resultados deterministas, liquidación y conciliación reales y regreso al lobby`);
  }
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  await rm(data, { recursive: true, force: true });
}
