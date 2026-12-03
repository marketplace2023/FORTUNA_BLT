/** Ejecutar npm run build antes de la prueba con Playwright y Microsoft Edge. Usa un libro mayor temporal. */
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
import { CHANCE_SLOTS } from '../server/games/chance-slots.js';
import { loadGames, readPar } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';

const chanceIds = new Set(CHANCE_SLOTS.map(({ id }) => id));
const migratedEffects = new Set(['meteor', 'opera', 'mirror', 'carnival', 'kitchen', 'radar', 'kart', 'lighthouse']);
const models = loadGames();
const credits = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));

const origin = `http://127.0.0.1:${port}`;
const dataDir = await mkdtemp(path.join(tmpdir(), 'fortuna-slots-'));
const server = spawn(process.execPath, ['server/index.js', '--production'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
  stdio: ['ignore', 'ignore', 'inherit'],
  windowsHide: true,
});
let browser;

try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await fetch(`${origin}/api/site`).catch(() => null))?.ok) break;
    if (server.exitCode !== null || attempt === 99) throw new Error('El servidor de prueba no arrancó');
    await delay(100);
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  // Evita que las fuentes externas retrasen las pruebas del servidor local.
  await context.route(/^https:\/\/fonts\./, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  const get = async (url) => {
    const response = await context.request.get(url);
    assert.equal(response.status(), 200, url);
    return response.json();
  };
  const catalog = await get('/api/games');
  const slotEngines = ['lines', 'ways', 'anywhere'];
  const slotIds = [...models.values()].filter(({ def }) => slotEngines.includes(def.engine)).map(({ def }) => def.id);
  assert.deepEqual(catalog.filter(({ engine }) => slotEngines.includes(engine)).map(({ id }) => id).sort(), slotIds.sort());
  const games = catalog.filter(({ theme }) => theme.effect);
  assert.equal(games.length, 40);
  assert.equal(new Set(games.map(({ id }) => id)).size, 40);
  assert.deepEqual(Object.fromEntries(['lines', 'ways', 'anywhere'].map((engine) =>
    [engine, games.filter((game) => game.engine === engine).length])), { lines: 18, ways: 12, anywhere: 10 });
  const requestedIds = process.argv.slice(2);
  for (const id of requestedIds) assert.ok(games.some((game) => game.id === id), id);
  const selected = requestedIds.length ? games.filter(({ id }) => requestedIds.includes(id)) : games;

  await page.goto('/');
  await page.waitForSelector('.themed-card .slot-cover-art');
  assert.equal(await page.locator('.themed-card .slot-cover-art').count(), 40);
  assert.deepEqual(await page.locator('.themed-card .slot-cover-art').evaluateAll((images) =>
    images.map((image) => image.closest('a').getAttribute('href')).sort()), games.map(({ id }) => `/play/${id}`).sort());
  await page.locator('.slot-cover-art').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('.slot-cover-art').naturalWidth > 0);
  assert.equal(await page.locator('.themed-card .cover:has(.slot-cover-art)').evaluateAll((covers) =>
    covers.filter((cover) => getComputedStyle(cover).backgroundImage === 'none').length), 0);

  let balance = 2000;
  for (const [index, { id, name, engine, theme }] of selected.entries()) {
    const config = await get(`/api/games/${id}`);
    const isChance = chanceIds.has(id);
    assert.equal(Boolean(config.chance), isChance, id);
    if (isChance) {
      assert.equal(config.rtpSource, 'par', id);
      assert.equal(readPar(id).spins, 1_000_000, id);
    }
    if (engine === 'lines') {
      assert.equal(config.cols, config.chance?.kind === 'poker' ? 5 : 4, id);
      assert.ok(config.lines.every((line) => line.length === config.cols), id);
    }
    assert.ok(config.paytable.every(({ sym, pays }) => config.symbols[sym] && pays.length > 0), id);
    assert.equal(config.cover.length, 4, id);
    if (theme.art) assert.equal((await context.request.get(theme.art)).status(), 200, id);
    if (theme.bonusArt) assert.equal((await context.request.get(theme.bonusArt)).status(), 200, id);
    for (const [key, symbol] of Object.entries(config.symbols)) {
      if (symbol.t === 'blank') continue;
      const art = await context.request.get(`${theme.symbolArt}/${key}.webp`);
      assert.equal(art.status(), 200, `${id} · ${key}`);
      assert.equal(art.headers()['content-type'], 'image/webp', `${id} · ${key}`);
    }
    await page.goto(`/play/${id}`, { waitUntil: 'domcontentloaded' });
    const arcade = Boolean(arcadeSkins[id]);
    const spin = page.getByRole('button', { name: arcade ? 'GIRAR' : 'Girar', exact: true });
    const demo = page.getByRole('button', { name: 'Jugar demo', exact: true });
    if (arcade) {
      await page.locator('#loading').waitFor({ state: 'detached' });
      await demo.or(spin).waitFor();
      if (await demo.isVisible()) await demo.press('Enter');
      await spin.waitFor();
      assert.equal(await page.title(), `${name} · FORTUNA`);
      const grid = await page.locator('#reel-summary').textContent();
      assert.deepEqual(grid.split(/Fila \d+: /).slice(1).map((row) => row.split(', ').length), Array(config.rows).fill(config.cols));
      await page.getByRole('button', { name: 'Tabla de pagos', exact: true }).press('Enter');
      if (isChance) {
        assert.equal(await page.locator('#pay-summary li').count(), config.paytable.length + config.chance.paytable.length, id);
      }
      await page.getByRole('button', { name: 'Reglas', exact: true }).press('Enter');
      assert.ok((await page.locator('#rules-summary').textContent()).includes(config.configHash));
      await page.getByRole('button', { name: 'Cerrar menú', exact: true }).press('Enter');
    } else {
      await page.locator('.themed-machine').waitFor();
      assert.equal(await page.title(), name);
      assert.equal(await page.locator('#board .cell').count(), config.cols * config.rows, id);
      assert.equal(await page.locator('#board .cell img.slot-symbol').count(), config.cols * config.rows, id);
      await page.waitForFunction(() => [...document.querySelectorAll('#board .slot-symbol')].every((img) => img.naturalWidth > 0));
      assert.ok(await page.locator('.slot-service').evaluate((footer, art) =>
        getComputedStyle(footer).backgroundImage.includes(art), theme.art), id);

      if (!index) await demo.click();
      await page.waitForFunction(() => document.querySelector('#creditMode').textContent.includes('DEMO'));
      await page.getByRole('button', { name: 'Pagos, reglas e historial', exact: true }).click();
      assert.ok(await page.locator('#menuBody .pt-row').count() >= config.paytable.length, id);
      assert.equal(await page.locator('#menuBody .pt-row .slot-symbol').count(), await page.locator('#menuBody .pt-row').count(), id);
      if (isChance) assert.equal(await page.locator('.chance-pay-row').count(), config.chance.paytable.length, id);
      await page.getByRole('button', { name: 'Reglas', exact: true }).click();
      assert.match(await page.locator('#menuBody').textContent(), /RTP teórico/);
      await page.getByRole('button', { name: 'Cerrar', exact: true }).first().click();
    }

    const receipt = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
    if (arcade) await spin.press('Enter');
    else await spin.click();
    const spinResponse = await receipt;
    assert.equal(spinResponse.status(), 200, id);
    const round = await spinResponse.json();
    assert.equal(round.result.engine, engine);
    assert.equal(round.configHash, config.configHash);
    assert.ok(round.win >= 0 && round.win <= round.bet * config.maxWin, id);
    balance += round.win - round.bet;
    assert.ok(Math.abs(round.balance - balance) < 1e-6, id);
    const replay = await get(`/api/rounds/${round.roundId}/verify`);
    assert.equal(replay.ok, true, id);
    assert.deepEqual(replay.result, round.result, id);
    if (round.result.feature?.type === 'scratch') {
      const reveal = page.getByRole('button', { name: 'Revelar boleto', exact: true });
      if (arcade) await reveal.press('Enter');
      else await reveal.click();
    }
    if (arcade) {
      await spin.waitFor({ timeout: 60000 });
      if (migratedEffects.has(theme.effect) || isChance) {
        await checkArcadeSettlement(page, config, round);
        assert.equal((await get('/api/me')).balance, round.balance, id);
        assert.equal((await get(`/api/history?game=${id}`)).length, 1, id);
        if (!isChance) await checkCascadeRounds(page, config, round);
        assert.equal((await get('/api/me')).balance, round.balance, id);
      }
    }
    else await page.waitForFunction(() => document.querySelector('#spinBtn').getAttribute('aria-busy') === 'false', null, { timeout: 60_000 });
    if (isChance) {
      await checkChanceRound(page, config, round).catch((error) => {
        throw new Error(`Presentación de ${id}. Errores del navegador: ${errors.join(' · ') || 'ninguno'}`, { cause: error });
      });
    }
    const sizes = [0, 13, 28, 29].includes(index)
      ? [[320, 568], [390, 844], [844, 390], [768, 1024], [1024, 900], [1440, 900], [1920, 918]]
      : [[390, 844], [1440, 900]];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      if (arcade) {
        await page.waitForFunction(([w, h]) => {
          const canvas = document.querySelector('#arcade canvas');
          return canvas?.clientWidth === w && canvas.clientHeight === h;
        }, [width, height]);
        const bounds = await spin.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0
          && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height, id);
        continue;
      }
      await page.waitForFunction((rows) => {
        const board = document.querySelector('#board').getBoundingClientRect();
        const wrap = document.querySelector('#boardWrap').getBoundingClientRect();
        const meters = document.querySelector('.m-info').getBoundingClientRect();
        const controls = document.querySelector('.m-controls').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.m-controls button')].map((button) => button.getBoundingClientRect());
        const controlsFit = buttons.every((a, index) => a.height >= 44 && a.width >= 44 &&
          buttons.slice(index + 1).every((b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
        const minBoardWidth = innerWidth >= 1024 && innerHeight >= 540 ? Math.min(innerWidth * .8, 1600) : innerWidth * .55;
        return board.height >= rows * 23 && board.width >= minBoardWidth &&
          Math.abs(board.x + board.width / 2 - innerWidth / 2) <= 2 &&
          board.bottom < meters.top && (meters.bottom <= controls.top || meters.right <= controls.left) &&
          board.top >= wrap.top - 1 && board.bottom <= wrap.bottom + 1 &&
          board.left >= wrap.left - 1 && board.right <= wrap.right + 1 &&
          controlsFit && controls.right <= innerWidth + 1 && controls.bottom <= innerHeight + 1;
      }, config.rows, { timeout: 5000 }).catch((error) => {
        return page.locator('#board, #boardWrap, .m-info, .m-controls').evaluateAll((nodes) =>
          Object.fromEntries(nodes.map((node) => [node.id || node.className, node.getBoundingClientRect().toJSON()])))
          .then((bounds) => { throw new Error(`Disposición de ${id} a ${width}×${height}: ${JSON.stringify(bounds)}`, { cause: error }); });
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  assert.deepEqual(errors, []);
  const chanceCount = selected.filter(({ id }) => chanceIds.has(id)).length;
  console.log(`${selected.length} slots de expansión comprobados en el lobby, escritorio, móvil, tabla de pagos y libro mayor. ${chanceCount} mecánicas de azar reproducidas con semillas fijas.`);
} finally {
  try {
    await browser?.close();
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit');
      server.kill();
      await exit;
    }
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function checkArcadeSettlement(page, config, { result, win, balance }) {
  const lastSpin = result.free?.spins.at(-1) ?? result.base ?? result;
  const { grid } = lastSpin.frames.at(-1);
  const rows = grid[0].map((_, row) => grid.map((column) => {
    const id = column[row];
    if (config.chance?.kind === 'poker') {
      const [suit, rank] = id.split('~');
      return `${rank} de ${config.symbols[suit].n.toLowerCase()}`;
    }
    return id.startsWith('M') ? `${config.symbols.M.n} ×${id.slice(1)}` : config.symbols[id].n;
  }).join(', '));
  assert.equal(await page.locator('#reel-summary').textContent(),
    rows.map((row, i) => `Fila ${i + 1}: ${row}.`).join(' '), config.id);
  assert.equal(await page.locator('#credit-summary').textContent(),
    `Saldo demo: ${credits.format(balance)}. Último premio: ${credits.format(win)}.`, config.id);
}

async function checkCascadeRounds(page, config, receipt) {
  const { id, engine, theme } = config;
  const rng = new Drbg('ab'.repeat(32));
  const model = models.get(id);
  const cases = [
    [(result) => result.win === 0 && !result.free, []],
    [(result) => result.win > 0 && !result.free && result.base.frames.length >= 3,
      [theme.effect === 'kitchen' ? 'En el pase' : 'Giro base · Cascada 1']],
    [(result) => result.free?.retriggers > 0 && (engine !== 'anywhere' ||
      result.free.spins.some((spin) => spin.raw > 0 && spin.mSum > 0)),
    [theme.bonusTitle ?? 'Giros gratis', '¡Más giros!', 'Fin de giros gratis']],
  ];
  if (engine === 'anywhere') {
    const applied = ['kitchen', 'carnival'].includes(theme.effect) ? theme.cue : 'Multiplicador aplicado';
    cases.push([(result) => result.base.applied > 1 && !result.free, ['Recogiendo multiplicadores', applied]]);
  }
  const fixtures = Array(cases.length).fill(null);
  for (let i = 0; i < 50000 && fixtures.includes(null); i++) {
    const result = model.play(rng);
    cases.forEach(([matches], index) => {
      if (!fixtures[index] && matches(result)) fixtures[index] = result;
    });
  }
  await page.evaluate(() => {
    const announcement = document.querySelector('#announcement');
    window.arcadeAnnouncements = [];
    new MutationObserver(() => window.arcadeAnnouncements.push(announcement.textContent))
      .observe(announcement, { childList: true });
  });
  const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
  for (const [index, [, markers]] of cases.entries()) {
    const result = fixtures[index];
    assert.ok(result, `${id}: falta el resultado reproducible ${index}`);
    const win = result.win * receipt.bet;
    const round = { ...receipt, result, win, balance: receipt.balance + win - receipt.bet };
    await page.evaluate(() => { window.arcadeAnnouncements.length = 0; });
    const response = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await page.route('**/api/spin', (route) => route.fulfill({ json: round }), { times: 1 });
    await spin.press('Enter');
    await response;
    await spin.waitFor({ timeout: 60_000 });
    await checkArcadeSettlement(page, config, round);
    const announcements = await page.evaluate(() => window.arcadeAnnouncements);
    let previous = -1;
    for (const marker of markers) {
      const position = announcements.findIndex((message, i) => i > previous && message.includes(marker));
      assert.ok(position >= 0, `${id}: falta ${marker} en la secuencia`);
      previous = position;
    }
  }
}

async function checkChanceRound(page, config, receipt) {
  const { id, chance, maxWin } = config;
  const rng = new Drbg('ab'.repeat(32));
  const model = models.get(id);
  const kind = chance.kind;
  const matches = ({ feature, frames }) => {
    if (kind === 'poker') return frames[0].outcome;
    if (!feature || feature.type !== kind) return false;
    if (kind === 'blackjack') return feature.wildReel != null;
    if (kind === 'bingo') return feature.free > 0;
    return feature.win > 0;
  };
  let result;
  for (let i = 0; i < 4096; i++) {
    result = model.play(rng);
    if (matches(result)) break;
  }
  assert.ok(matches(result), id);
  const expected = (result.feature?.win ?? 0) + result.frames.reduce((total, frame) => total + frame.win, 0);
  assert.equal(result.win, Math.min(maxWin, expected), id);
  const round = { ...receipt, result, win: result.win * receipt.bet };
  await page.route('**/api/spin', (route) => route.fulfill({ json: round }), { times: 1 });
  const play = async (action) => {
    const [response] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/spin')),
      action(),
    ]);
    assert.deepEqual((await response.json()).result, result);
  };
  if (arcadeSkins[id]) {
    const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
    const outcome = kind === 'poker'
      ? chance.paytable.find(({ key }) => key === result.frames[0].outcome).label
      : { craps: 'Punto repetido', blackjack: '21 exactos', bingo: 'Giro gratis 1',
        loteria: result.feature?.full ? '¡Tablero lleno!' : `${result.feature?.lines?.length} línea`,
        scratch: 'Tres importes iguales', pachinko: 'Tablero completo' }[kind];
    await page.evaluate(() => {
      const announcement = document.querySelector('#announcement');
      window.lastChanceMessages = [];
      new MutationObserver(() => window.lastChanceMessages.push(announcement.textContent))
        .observe(announcement, { childList: true });
    });
    await play(() => spin.press('Enter'));
    if (kind === 'scratch') await page.getByRole('button', { name: 'Revelar boleto', exact: true }).press('Enter');
    await spin.waitFor({ timeout: 60000 });
    await checkArcadeSettlement(page, config, round);
    const messages = await page.evaluate(() => window.lastChanceMessages);
    assert.ok(messages.some((message) => message.startsWith(outcome)), id);
    if (kind === 'poker') assert.equal(new Set(result.frames[0].grid.flat()).size, config.cols * config.rows);
    return;
  }
  await play(() => page.getByRole('button', { name: 'Girar', exact: true }).click());
  if (kind === 'poker') {
    await page.locator('.chance-reel-card').first().waitFor();
    assert.equal(new Set(result.frames[0].grid.flat()).size, 15);
    assert.ok(await page.locator('#board .chance-card').evaluateAll((cards) => cards.every((card) =>
      card.querySelector('b').getBoundingClientRect().bottom <= card.querySelector('img').getBoundingClientRect().top)));
  } else {
    const panel = page.locator('.chance-panel');
    await panel.waitFor();
    if (kind === 'scratch') {
      const tile = panel.getByRole('button', { name: 'Raspar casilla 1' });
      await tile.press('Enter');
      await panel.getByRole('button', { name: 'Importe', exact: false }).waitFor();
      await panel.getByRole('button', { name: 'Revelar boleto' }).click();
    }
    await panel.waitFor({ state: 'detached' });
  }
  await page.waitForFunction(() => document.querySelector('#spinBtn').getAttribute('aria-busy') === 'false');
}
