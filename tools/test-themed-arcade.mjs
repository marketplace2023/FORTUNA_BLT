import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { arcadeSkins, multiplierValue } from '../public/js/slot-arcade-round.js';
import { loadGames } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';
import { sha256 } from '../server/util.js';

function findFixtures(game) {
  const { id, engine, feature, chance } = game.def;
  const anywhere = engine === 'anywhere';
  const cascade = engine !== 'lines';
  const respin = feature?.type === 'respinLock';
  const chanceCases = {
    blackjack: ['dealer', 'twenty-one'],
    bingo: ['no-line', 'line', 'full-card'],
    loteria: ['no-line', 'line', 'full-card'],
    scratch: ['scratch'],
    pachinko: ['extra-ball', 'bin-multiplier'],
    coins: ['all-crosses', 'mixed-coins'],
    keno: ['keno-loss', 'keno-win'],
    baccarat: ['natural', 'third-player', 'third-banker', 'third-both', 'tie'],
  }[chance?.kind];
  const required = chance?.kind === 'craps' ? ['loss', 'win', 'point', 'seven', 'roll-limit']
    : chance?.kind === 'poker' ? ['loss', 'win', 'straight', 'full']
    : chanceCases ? ['loss', 'win', ...chanceCases]
    : cascade ? ['loss', 'win', 'chain', 'free', 'retrigger']
    : respin ? ['loss', 'win', 'respin', 'full'] : ['loss', 'win', 'wild1', 'wild2', 'wild3'];
  if (id === 'samurai-viento') required.push('power12');
  if (anywhere) required.push('carry', 'mult-no-win');
  if (id === 'faraon-dorado' || (anywhere && arcadeSkins[id].themeEffect)) required.push('base-mult');
  const fixtures = new Map();
  const keep = (kind, result) => {
    if (required.includes(kind) && !fixtures.has(kind)) fixtures.set(kind, result);
  };
  if (chance?.kind === 'craps') {
    // Minimum rolls fix a point of four and then roll a two until the limit.
    const result = game.play({ int: () => 0 });
    assert.equal(result.feature.rolls.length, chance.math.maxRolls + 1);
    keep('roll-limit', result);
  }
  for (let index = 0; index < 100000 && fixtures.size < required.length; index++) {
    const result = game.play(new Drbg(sha256(`${id}-arcade-${index}`)));
    if (!cascade) {
      if (chance?.kind === 'poker') {
        const { outcome } = result.frames[0];
        keep(outcome === 'pair' ? 'win' : outcome ?? 'loss', result);
      } else if (chance?.kind === 'craps') {
        keep(result.feature ? result.feature.hit ? 'point' : 'seven' : result.win ? 'win' : 'loss', result);
      } else if (chanceCases) {
        const f = result.feature;
        if (!f) keep(result.win ? 'win' : 'loss', result);
        else if (f.type === 'blackjack') keep(f.wildReel == null ? 'dealer' : 'twenty-one', result);
        else if (f.type === 'bingo' || f.type === 'loteria') {
          keep(f.full ? 'full-card' : f.lines.length ? 'line' : 'no-line', result);
        } else if (f.type === 'scratch') keep('scratch', result);
        else if (f.type === 'pachinko') {
          if (f.balls.length === 4) keep('extra-ball', result);
          if (f.multiplier > 1) keep('bin-multiplier', result);
        } else if (f.type === 'coins') {
          if (f.flips.length === 3 && f.flips.every(({ heads }) => !heads)) keep('all-crosses', result);
          if (f.flips.length === 5 && f.win && f.multiplier > 1) keep('mixed-coins', result);
        } else if (f.type === 'keno') {
          keep(f.win ? 'keno-win' : 'keno-loss', result);
        } else if (f.type === 'baccarat') {
          if (f.winner === 'tie') keep('tie', result);
          else if (f.player.length === 3 && f.banker.length === 3) keep('third-both', result);
          else if (f.player.length === 3 && f.winner === 'player') keep('third-player', result);
          else if (f.banker.length === 3 && f.winner === 'banker') keep('third-banker', result);
          else if (f.player.length === 2 && f.banker.length === 2 && Math.max(f.playerTotal, f.bankerTotal) >= 8) keep('natural', result);
        }
      } else if (respin) {
        if (result.frames.at(-1).full) keep('full', result);
        else if (result.feature) {
          if (result.frames.length > 1) keep('respin', result);
        } else keep(result.win ? 'win' : 'loss', result);
      } else keep(result.feature ? `wild${result.feature.reels.length}` : result.win ? 'win' : 'loss', result);
      continue;
    }
    if (result.free) {
      const { spins, retriggers } = result.free;
      if (spins.length > 24) continue;
      keep(retriggers ? 'retrigger' : 'free', result);
      if (spins.some((spin) => spin.frames.some(({ win, mult }) => win && mult === 12))) keep('power12', result);
      if (spins.some(({ raw, mSum, applied }) => raw > 0 && !mSum && applied > 1)) keep('carry', result);
      if (spins.some(({ raw, mSum }) => !raw && mSum > 0)) keep('mult-no-win', result);
      continue;
    }
    const { base } = result;
    if (base.applied > 1 && base.mPos.length > 1) keep('base-mult', result);
    if (!base.raw && base.mSum > 0) keep('mult-no-win', result);
    if (!result.win && !base.mSum) keep('loss', result);
    if (base.cascades === 1 && !(base.applied > 1)) keep('win', result);
    const minimum = { 'samurai-viento': 3, 'templo-jaguar': 6, 'oceano-perlas': 8, 'noche-catrinas': 16 }[id] ?? 4;
    if (base.cascades >= 3 && (anywhere || base.frames.some(({ win, mult }) => win && mult >= minimum))) {
      keep('chain', result);
    }
  }
  assert.deepEqual([...fixtures.keys()].sort(), required.sort(), game.def.id);
  return fixtures;
}

function describeGrid(grid, symbols, poker) {
  return grid[0].map((_, row) => {
    const names = grid.map((col) => {
      const id = col[row];
      if (poker) {
        const [suit, rank] = id.split('~');
        return `${rank} de ${symbols[suit].n.toLowerCase()}`;
      }
      const value = multiplierValue(id);
      return value ? `${symbols.M.n} ×${value}` : symbols[id].n;
    });
    return `Fila ${row + 1}: ${names.join(', ')}.`;
  }).join(' ');
}

const requestedGames = process.argv.slice(2);
for (const id of requestedGames) assert.ok(arcadeSkins[id], id);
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
  for (const id of requestedGames.length ? requestedGames : Object.keys(arcadeSkins)) {
    const game = games.get(id);
    const fixtures = findFixtures(game);
    const chance = game.def.chance;
    const viewport = chance ? { width: 390, height: 700 } : { width: 640, height: 400 };
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('turbo', '1'));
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
      const feature = document.querySelector('#feature-summary');
      window.roundStates = [];
      new MutationObserver(() => window.roundStates.push([node.textContent, board.textContent, feature?.textContent]))
        .observe(node, { childList: true });
    });

    for (const [kind, result] of fixtures) {
      const desktop = ['mixed-coins', 'keno-win', 'third-both'].includes(kind);
      const animated = desktop || ['chain', 'wild3', 'base-mult', 'respin', 'point', 'straight', 'twenty-one', 'extra-ball'].includes(kind);
      if (desktop) await page.setViewportSize({ width: 1440, height: 900 });
      if (animated) {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      await page.evaluate(() => { window.roundStates.length = 0; });
      const balance = 2000 - 1 + result.win;
      let requests = 0;
      const receiptReady = Promise.withResolvers();
      await page.route('**/api/spin', async (route) => {
        requests++;
        assert.deepEqual(route.request().postDataJSON(), { gameId: id, bet: 1 });
        await receiptReady.promise;
        await route.fulfill({ json: { result, win: result.win, balance } });
      });
      const response = page.waitForResponse((res) => res.url().endsWith('/api/spin'));
      await spin.press('Enter');
      await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })));
      receiptReady.resolve();
      await response;
      if (kind === 'scratch') {
        const tile = page.getByRole('button', { name: 'Raspar casilla 1', exact: true });
        await tile.press('Enter');
        await page.waitForFunction(() => document.querySelector('#announcement').textContent.startsWith('Casilla 1 · Importe'));
        await page.setViewportSize({ width: 844, height: 390 });
        await page.waitForFunction(() => document.querySelector('#arcade canvas').width === 844);
        const second = await page.getByRole('button', { name: 'Raspar casilla 2', exact: true }).boundingBox();
        const third = await page.getByRole('button', { name: 'Raspar casilla 3', exact: true }).boundingBox();
        await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
        await page.mouse.down();
        await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(() => document.querySelector('#announcement').textContent.startsWith('Casilla 3 · Importe'));
        await page.getByRole('button', { name: 'Revelar boleto', exact: true }).press('Enter');
        await page.setViewportSize(viewport);
      }
      await page.waitForFunction(() => /^(Premio:|Pantalla llena|Elige tu apuesta)/.test(document.querySelector('#announcement').textContent), null, { timeout: 30000 })
        .catch(async (error) => {
          const status = await page.locator('#announcement').textContent();
          throw new Error(`${id} · ${kind} · ${status} · ${errors.join(' · ')}`, { cause: error });
        });
      await spin.waitFor();
      assert.equal(requests, 1, `${id} ${kind}`);
      await page.unroute('**/api/spin');

      const spins = result.base ? [result.base, ...(result.free?.spins ?? [])] : [{ frames: result.frames }];
      const frames = spins.flatMap((entry) => entry.frames);
      const describe = (frame) => describeGrid(frame.grid, game.def.symbols, chance?.kind === 'poker');
      const finalGrid = (await board.textContent()).split(' Casillas bloqueadas:')[0];
      assert.equal(finalGrid, describe(frames.at(-1)), `${id} ${kind}: tablero final`);
      assert.equal(await credits.textContent(), await page.evaluate(({ balance, win }) => {
        const number = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `Saldo demo: ${number.format(balance)}. Último premio: ${number.format(win)}.`;
      }, { balance, win: result.win }));
      const states = await page.evaluate(() => window.roundStates);
      if (result.base) {
        const cascadeStates = states.filter(([message]) =>
          message.includes(' · Cascada ') || message.startsWith('En el pase · '));
        assert.deepEqual(cascadeStates.map(([, grid]) => grid), frames.map(describe));
        if (result.engine === 'ways') {
          assert.deepEqual(cascadeStates.map(([message]) => Number(message.match(/×(\d+)/)[1])), frames.map(({ mult }) => mult));
          if (id === 'samurai-viento' || arcadeSkins[id].themeEffect) {
            assert.deepEqual(cascadeStates.map(([, , ladder]) => Number(ladder.match(/\[×(\d+)\]/)[1])),
              frames.map(({ mult }) => mult));
            assert.equal(await page.locator('#feature-summary').textContent(),
              game.def.ladder.base.map((mult, i) => i ? `×${mult}` : `[×${mult}]`).join('   '));
          }
        } else {
          const effect = game.def.theme.effect;
          const prefix = ['kitchen', 'carnival'].includes(effect) ? game.def.theme.cue : 'Multiplicador aplicado';
          const applied = states.filter(([message]) => message.startsWith(`${prefix} · ×`));
          assert.deepEqual(applied.map(([message]) => Number(message.match(/×(\d+)/)[1])), spins.filter(({ applied }) => applied > 1).map(({ applied }) => applied));
          const collected = states.filter(([message]) => message.startsWith('Recogiendo multiplicadores'));
          assert.deepEqual(collected.map(([message]) => Number(message.match(/\+(\d+)/)[1])), spins.filter(({ applied, mSum }) => applied > 1 && mSum > 0).map(({ mSum }) => mSum));
          let bank = 0;
          for (const [index, freeSpin] of (result.free?.spins ?? []).entries()) {
            const prefix = `Giro gratis ${index + 1} de `;
            const ending = cascadeStates.filter(([message]) => message.startsWith(prefix)).at(-1);
            assert.equal(ending[2], `Multiplicador acumulado · ${bank ? `×${bank}` : '—'}`);
            bank = freeSpin.globalMult;
          }
          const expectedBank = !result.free && result.base.applied > 1 ? `×${result.base.applied}` : '—';
          assert.equal(await page.locator('#feature-summary').textContent(), id === 'fiesta-dulce'
            ? 'Multiplicadores en giros gratis' : `Multiplicador del giro · ${expectedBank}`);
        }
        assert.equal(states.filter(([message]) => message.startsWith('¡Más giros!')).length, result.free?.retriggers ?? 0);
        if (result.free) {
          const title = game.def.theme.bonusTitle ?? 'Giros gratis';
          assert.ok(states.some(([message]) => message === `${title} · ${result.free.awarded} giros concedidos`));
          assert.ok(states.some(([message]) => message.startsWith(`Fin de giros gratis · ${result.free.spins.length} jugados`)));
        }
      } else if (chance?.kind === 'poker') {
        const frame = frames[0];
        const hand = chance.labels[frame.outcome] ?? 'Carta alta';
        assert.ok(states.some(([message, grid]) => message.startsWith(hand) && grid === describe(frame)));
        assert.equal(new Set(frame.grid.flat()).size, game.def.cols * game.def.rows);
      } else if (result.feature?.type === 'craps') {
        const { rolls, point, hit, multiplier } = result.feature;
        const announced = states.map(([message]) => message).filter((message) => message.startsWith('Punto ') && message.endsWith(')'));
        assert.deepEqual(announced, rolls.map(([a, b], i) =>
          `Punto ${point} · ${i ? `Tirada ${i} · Salió ${a + b}` : 'Punto fijado'} (${a} y ${b})`));
        const ending = hit ? `Punto repetido · ×${multiplier}` : kind === 'seven' ? 'Salió siete' : 'Se agotaron las tiradas';
        assert.ok(states.some(([message]) => message.startsWith(ending)));
      } else if (chance && result.feature) {
        const f = result.feature;
        const messages = states.map(([message]) => message);
        if (f.type === 'blackjack') {
          assert.equal(messages.filter((m) => m.startsWith('Carta ')).length, f.cards.length);
          assert.ok(messages.includes(f.wildReel == null ? `El crupier termina con ${f.total}` : `21 exactos · Rodillo comodín ${f.wildReel + 1}`));
          if (f.wildReel != null) {
            assert.ok(states.some(([m, grid]) => m.startsWith(`Rodillo comodín ${f.wildReel + 1}`) && grid.startsWith(describe(frames[1]))));
          }
        } else if (f.type === 'bingo') {
          assert.deepEqual(messages.filter((m) => m.startsWith('Bolas ')).flatMap((m) => m.slice(6).split(' · ').map(Number)), f.drawn);
          assert.deepEqual(states.filter(([m]) => m.startsWith('Giro gratis ')).map(([, grid]) => grid), frames.slice(1).map(describe));
        } else if (f.type === 'loteria') {
          assert.deepEqual(messages.filter((m) => m.startsWith('¡')).slice(0, f.drawn.length),
            f.drawn.map((card) => `¡${game.def.symbols[card].n}!`));
          assert.ok(messages.some((m) => m.startsWith(f.full ? '¡Tablero lleno!' : `${f.lines.length} línea`)));
        } else if (f.type === 'scratch') assert.ok(messages.some((m) => m.startsWith('Tres importes iguales')));
        else if (f.type === 'coins') {
          const faces = f.flips.map(({ value, heads }) => heads ? `Cara +${value}` : 'Cruz ×2');
          assert.deepEqual(messages.filter((m) => /^Respin \d+ · /.test(m)),
            faces.map((face, i) => `Respin ${i + 1} · ${face}`));
          const final = states.find(([m]) => m.startsWith(`Caras acumuladas · Multiplicador ×${f.multiplier}`));
          assert.equal(final?.[2], faces.map((face, i) => `Moneda ${i + 1}: ${face}`).join('. '));
        } else if (f.type === 'keno') {
          assert.deepEqual(messages.filter((m) => m.startsWith('Sale el ')).map((m) => Number(m.slice(8))), f.drawn);
          const final = states.find(([m]) => m.startsWith(`${f.hits.length} de ${f.picks.length} aciertos`));
          assert.equal(final?.[2], `Marcados: ${f.picks.join(', ')}. Sorteados: ${f.drawn.join(', ')}. Aciertos: ${f.hits.join(', ') || 'ninguno'}.`);
        } else if (f.type === 'baccarat') {
          const hand = (code) => {
            const [suit, rank] = code.split('~');
            return `${rank} ${{ H1: '♠', H2: '♥', H3: '♣', H4: '♦' }[suit]}`;
          };
          const order = [];
          for (let i = 0; i < Math.max(f.player.length, f.banker.length); i++) {
            if (f.player[i]) order.push(`Jugador · ${hand(f.player[i])}`);
            if (f.banker[i]) order.push(`Banca · ${hand(f.banker[i])}`);
          }
          assert.deepEqual(messages.filter((m) => /^(Jugador|Banca) · /.test(m)), order);
          const final = states.find(([m]) => m.startsWith({ tie: 'Empate', player: 'Gana jugador', banker: 'Gana banca' }[f.winner]));
          assert.equal(final?.[2], `Jugador: ${f.player.map(hand).join(', ')} · Total ${f.playerTotal}. `
            + `Banca: ${f.banker.map(hand).join(', ')} · Total ${f.bankerTotal}.`);
        } else {
          assert.deepEqual(messages.filter((m) => /^Bola \d+$/.test(m)), f.balls.map((_, i) => `Bola ${i + 1}`));
          assert.ok(messages.some((m) => m.startsWith(`Tablero completo · ×${f.multiplier}`)));
        }
      } else if (result.feature?.type === 'respinLock') {
        const respins = states.filter(([message]) => message.includes(' bloqueadas'));
        assert.deepEqual(respins.map(([, grid]) => grid), frames.map((frame) =>
          describe(frame) + (frame.locked.length ? ` Casillas bloqueadas: ${frame.locked.length}.` : '')));
        assert.ok((await board.textContent()).endsWith(describe(frames.at(-1))));
        if (frames.at(-1).full) {
          assert.match(await page.locator('#announcement').textContent(), new RegExp(`^Pantalla llena ×${game.def.fullScreenMult}`));
        }
      } else if (result.feature) {
        const cue = arcadeSkins[id].wildCue ? game.def.theme.cue : 'Descarga WILD';
        const wilds = states.filter(([message]) => message.startsWith(`${cue} · Rodillo `));
        assert.deepEqual(wilds.map(([message]) => Number(message.match(/Rodillo (\d+)/)[1]) - 1), result.feature.reels);
        const grid = frames[0].grid.slice();
        assert.ok(states.some(([message, summary]) => message === 'Giro base' && summary === describe(frames[0])));
        for (const [index, col] of result.feature.reels.entries()) {
          grid[col] = frames.at(-1).grid[col];
          const locked = (index + 1) * game.def.rows;
          assert.equal(wilds[index][1], `${describeGrid(grid, game.def.symbols)} Casillas bloqueadas: ${locked}.`);
        }
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (desktop) await page.setViewportSize(viewport);
    }

    await page.getByRole('button', { name: 'Tabla de pagos', exact: true }).press('Enter');
    if (chance) {
      const pay = page.locator('#pay-summary');
      await pay.waitFor();
      for (const label of Object.values(chance.labels)) assert.ok((await pay.textContent()).includes(label));
    }
    await page.getByRole('button', { name: 'Reglas', exact: true }).press('Enter');
    await page.waitForFunction((hash) => document.querySelector('#rules-summary').textContent.includes(hash), game.configHash)
      .catch(async (error) => {
        throw new Error(`${id} · reglas: ${await page.locator('#rules-summary').textContent()} · ${errors.join(' · ')}`, { cause: error });
      });
    await page.getByRole('button', { name: 'Cerrar menú', exact: true }).press('Enter');

    const feature = [...fixtures.values()].find((result) => result.feature || result.free);
    if (feature) {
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
    }

    const receiptPromise = page.waitForResponse((response) => response.url().endsWith('/api/spin'));
    await spin.press('Enter');
    const receipt = await (await receiptPromise).json();
    if (receipt.result.feature?.type === 'scratch') {
      await page.getByRole('button', { name: 'Revelar boleto', exact: true }).press('Enter');
    }
    await spin.waitFor({ timeout: 30000 });
    const current = await page.request.get(`${origin}/api/me`);
    assert.equal((await current.json()).balance, receipt.balance);
    assert.equal(receipt.balance, Number((2000 - 1 + receipt.win).toFixed(4)));
    const audit = await page.request.get(`${origin}/api/rounds/${receipt.roundId}/verify`);
    assert.ok((await audit.json()).ok);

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
    await page.getByRole('button', { name: 'Ajustes', exact: true }).press('Enter');
    if (['coins', 'keno', 'baccarat'].includes(chance?.kind)) {
      await page.getByRole('button', { name: 'Historial', exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Verificar ronda 1 de esta página', exact: true }).press('Enter');
      await page.waitForFunction((hash) => document.querySelector('#announcement').textContent.includes(hash), lostReceipt.resultHash);
      await page.getByRole('button', { name: 'Cerrar menú', exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Ajustes', exact: true }).press('Enter');
    }
    await page.getByRole('button', { name: 'Cambiar sonido', exact: true }).press('Enter');
    await page.waitForFunction(() => localStorage.getItem('sound') === '0');
    await page.getByRole('button', { name: 'Cerrar menú', exact: true }).press('Enter');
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
