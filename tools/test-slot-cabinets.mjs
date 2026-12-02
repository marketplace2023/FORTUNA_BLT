/** Ejecutar con Playwright y Microsoft Edge: node tools/test-slot-cabinets.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { arcadeSkins } from '../public/js/slot-arcade-round.js';
import { CATALOG } from '../server/games/catalog.js';

const sizes = [[320, 568], [844, 390], [1440, 900]];
const sampleIds = new Set(['frutas-neon', 'dragon-jade', 'oceano-perlas', 'samurai-viento', 'faraon-dorado',
  'fiesta-dulce', 'el-ultimo-atraco', 'cafe-de-altura', 'arcade-de-bolsillo']);
const output = path.resolve(import.meta.dirname, '../output/slot-cabinets');
const slotEngines = new Set(['lines', 'ways', 'anywhere']);
const expectedIds = CATALOG.filter(({ engine }) => slotEngines.has(engine)).map(({ id }) => id).sort();
const requestedIds = process.argv.slice(2);
for (const id of requestedIds) assert.ok(expectedIds.includes(id), id);
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address();
const origin = `http://127.0.0.1:${port}`;
await new Promise((resolve) => probe.close(resolve));

const dataDir = await mkdtemp(path.join(tmpdir(), 'fortuna-slot-cabinets-'));
const server = spawn(process.execPath, ['server/index.js', '--dev'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
  stdio: ['ignore', 'ignore', 'inherit'],
  windowsHide: true,
});

async function getJson(context, url) {
  const response = await context.request.get(url);
  assert.equal(response.status(), 200, url);
  return response.json();
}

async function checkLayout(page, selectors, label) {
  const layout = await page.evaluate(({ machine, service }) => {
    const nodes = {
      machine: document.querySelector(machine),
      stage: document.querySelector('#stage'),
      reels: document.querySelector('#board'),
      wrap: document.querySelector('#boardWrap'),
      banner: document.querySelector('#banner'),
      deck: document.querySelector('.m-controls'),
      service: document.querySelector(service),
      lobby: document.querySelector(`${service} a[href="/"]`),
      sound: document.querySelector(`${service} #soundBtn`),
    };
    const missing = Object.keys(nodes).filter((key) => !nodes[key]);
    const bounds = (node) => node.getBoundingClientRect().toJSON();
    if (missing.length) return { missing };
    const style = getComputedStyle(nodes.machine);
    return {
      keys: [...nodes.deck.querySelectorAll('button')].map(bounds),
      radii: ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']
        .map((corner) => style[`border${corner}Radius`]),
      scroll: [document.documentElement, document.body, nodes.stage, nodes.machine]
        .map((node) => [node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight]),
      width: innerWidth,
      height: innerHeight,
      ...Object.fromEntries(Object.entries(nodes).map(([key, node]) => [key, bounds(node)])),
    };
  }, selectors);

  assert.equal(layout.missing, undefined, `${label}: faltan ${layout.missing?.join(', ')}`);
  const { width, height, machine, reels, wrap, banner, deck, service, lobby, sound, keys, radii, scroll } = layout;
  const fits = (inner, outer) => inner.width > 0 && inner.height > 0
    && inner.left >= outer.left - 1 && inner.right <= outer.right + 1
    && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
  assert.ok(
    [machine.left, machine.top, machine.right - width, machine.bottom - height].every((n) => Math.abs(n) <= 1),
    `${label}: el gabinete debe llenar la pantalla. ${JSON.stringify(machine)}`,
  );
  assert.ok(radii.every((radius) => radius.split(' ').every((value) => parseFloat(value) === 0)),
    `${label}: esquinas exteriores curvas (${radii})`);
  assert.ok(scroll.every(([x, y]) => x <= 1 && y <= 1), `${label}: desborde ${JSON.stringify(scroll)}`);
  assert.ok(fits(reels, wrap) && [wrap, banner, deck, service].every((part) => fits(part, machine)),
    `${label}: rodillos, banner, teclas y pie deben quedar dentro del gabinete`);
  assert.ok(wrap.bottom <= banner.top + 1 && banner.bottom <= deck.top + 1 && deck.bottom <= service.top + 1,
    `${label}: orden esperado: rodillos, banner, teclas y pie`);
  assert.ok(fits(lobby, service) && fits(sound, service), `${label}: lobby y sonido deben quedar dentro del pie`);
  assert.equal(keys.length, 6, `${label}: se requieren seis teclas`);
  for (const [index, key] of keys.entries()) {
    assert.ok(key.width >= 44 && key.height >= 44 && fits(key, deck),
      `${label}: tecla ${index + 1} mide ${key.width}×${key.height} o queda fuera de los controles`);
    assert.ok(keys.slice(index + 1).every((other) =>
      key.right <= other.left || other.right <= key.left || key.bottom <= other.top || other.bottom <= key.top),
    `${label}: la tecla ${index + 1} se superpone con otra`);
  }
}

async function checkArtwork(page, { machine, service }, theme, label) {
  const art = await page.evaluate(async ({ machine, service }) => {
    function imageUrls(nodes) {
      const urls = new Set();
      for (const node of nodes) {
        if (!node.getBoundingClientRect().width) continue;
        if (node instanceof HTMLImageElement && node.currentSrc) urls.add(node.currentSrc);
        for (const pseudo of [null, '::before', '::after']) {
          const style = getComputedStyle(node, pseudo);
          for (const value of [style.backgroundImage, style.content]) {
            for (const [, url] of value.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
              urls.add(new URL(url, location.href).href);
            }
          }
        }
      }
      return [...urls].filter((url) => new URL(url).pathname.startsWith('/assets/'));
    }

    const reelArt = imageUrls(document.querySelectorAll('#board, #board .cell, #board .cell *'));
    const cabinetArt = imageUrls(document.querySelectorAll(`#stage, ${machine}, ${machine} *`));
    const footer = document.querySelector(service);
    const footerArt = footer ? imageUrls([footer, ...footer.querySelectorAll('*')]) : [];
    const broken = [];
    await Promise.all(cabinetArt.map(async (url) => {
      const image = new Image();
      image.src = url;
      try { await image.decode(); } catch { broken.push(url); }
    }));
    return { cabinetArt, reelArt, footerArt, broken };
  }, { machine, service });

  assert.deepEqual(art.broken, [], `${label}: imágenes del gabinete que no se pueden decodificar`);
  assert.ok(art.reelArt.length > 0, `${label}: los rodillos deben mostrar imágenes`);
  assert.ok(art.footerArt.length > 0, `${label}: el pie debe mostrar arte temático`);
  if (theme.symbolArt) {
    assert.ok(art.reelArt.every((url) => new URL(url).pathname.startsWith(`${theme.symbolArt}/`)),
      `${label}: los símbolos deben usar el arte del catálogo`);
  }
  if (theme.art) {
    assert.ok(art.footerArt.some((url) => new URL(url).pathname === theme.art),
      `${label}: el pie debe usar ${theme.art}`);
  }
  return art.footerArt;
}

let browser;
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if ((await fetch(`${origin}/api/site`, { signal: AbortSignal.timeout(500) }).catch(() => null))?.ok) break;
    if (server.exitCode !== null || attempt === 79) throw new Error('El servidor de prueba no arrancó');
    await delay(100);
  }

  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
  context.setDefaultTimeout(12000);
  await context.route(/^https:\/\/fonts\./, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const isLocalAsset = (url) => url.startsWith(`${origin}/assets/`);
  page.on('response', (response) => {
    if (isLocalAsset(response.url()) && response.status() >= 400) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('requestfailed', (request) => {
    if (isLocalAsset(request.url())) errors.push(`${request.failure()?.errorText} ${request.url()}`);
  });

  const games = (await getJson(context, '/api/games')).filter(({ engine }) => slotEngines.has(engine));
  assert.deepEqual(games.map(({ id }) => id).sort(), expectedIds, 'Slots habilitados en el catálogo');
  const selected = requestedIds.length ? games.filter(({ id }) => requestedIds.includes(id)) : games;
  const failures = [];
  await mkdir(output, { recursive: true });
  for (const { id, theme } of selected) {
    const selectors = {
      machine: '#machine.slot-machine',
      service: '.slot-service',
    };
    errors.length = 0;
    try {
      const config = await getJson(context, `/api/games/${id}`);
      await page.setViewportSize({ width: 1440, height: 900 });
      const response = await page.goto(`/play/${id}`, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      if (arcadeSkins[id] || ['club-frutal', 'koi-dorado', 'panda-zen'].includes(id)) {
        await page.locator('#loading').waitFor({ state: 'detached', timeout: 15000 });
        const demo = page.getByRole('button', { name: 'Jugar demo', exact: true });
        const spin = page.getByRole('button', { name: 'GIRAR', exact: true });
        await demo.or(spin).waitFor();
        if (await demo.isVisible()) await demo.press('Enter');
        await spin.waitFor();
        const grid = await page.locator('#reel-summary').textContent();
        assert.deepEqual(grid.split(/Fila \d+: /).slice(1).map((row) => row.split(', ').length),
          Array(config.rows).fill(config.cols), `${id}: dimensiones de los rodillos`);
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.waitForFunction(([w, h, count]) => {
            const canvas = document.querySelector('#arcade canvas');
            const bets = [...document.querySelectorAll('#arcade button[title^="Apostar "]')];
            return canvas.clientWidth === w && canvas.clientHeight === h && bets.length === count
              && bets.every((button) => {
                const { left, top, right, bottom } = button.getBoundingClientRect();
                return left >= 0 && top >= 0 && right <= w && bottom <= h;
              });
          }, [width, height, config.bets.length]);
          for (const name of ['GIRAR', 'Volver al lobby', 'Tabla de pagos', 'Ajustes']) {
            const bounds = await page.getByRole('button', { name, exact: true }).boundingBox();
            assert.ok(bounds && bounds.x >= -1 && bounds.y >= -1
              && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, name);
          }
          if (sampleIds.has(id)) await page.screenshot({ path: path.join(output, `${id}-${width}x${height}.png`) });
        }
        assert.deepEqual(errors, []);
        continue;
      }
      await page.locator(selectors.machine).waitFor();
      await page.waitForFunction((count) => document.querySelectorAll('#board .cell').length === count,
        config.cols * config.rows);
      const demo = page.getByRole('button', { name: 'Jugar demo', exact: true });
      await page.waitForFunction(() => document.querySelector('#creditMode')?.textContent.includes('DEMO')
        || document.querySelector('#overlay .gate'));
      if (await demo.isVisible()) {
        await demo.click();
        await page.locator('.toast').waitFor({ state: 'detached' });
      }
      await page.locator('#overlay').waitFor({ state: 'hidden' });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator(`${selectors.machine} :is(h1, #title):visible`).count(), 0,
        'El título del juego no debe ocupar espacio visible en el gabinete');
    } catch (error) {
      failures.push(`${id}: ${error.message}`);
      continue;
    }

    for (const [width, height] of sizes) {
      const label = `${id} · ${width}×${height}`;
      try {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await checkLayout(page, selectors, label);
        if (sampleIds.has(id)) await page.screenshot({ path: path.join(output, `${id}-${width}x${height}.png`) });
      } catch (error) {
        failures.push(error.message);
      }
    }
    try {
      await checkArtwork(page, selectors, theme, id);
    } catch (error) {
      failures.push(`${id}: ${error.message}`);
    }
    if (errors.length) failures.push(`${id}: ${errors.join('; ')}`);
  }
  assert.ok(failures.length === 0, failures.join('\n'));
  console.log(`PASS: ${selected.length} slots, ${sizes.length} tamaños por gabinete y recursos gráficos.`);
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
