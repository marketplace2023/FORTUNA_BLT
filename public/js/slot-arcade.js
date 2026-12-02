import { Application, Assets, Rectangle, Texture } from 'pixi.js';
import { api, el, money } from './api.js';
import { Sound } from './sound.js';
import { arcadeSkins, roundScenes } from './slot-arcade-round.js';
import { createArcadeView } from './slot-arcade-view.js';

const host = document.querySelector('#arcade');
const loading = document.querySelector('#loading');
const announcement = document.querySelector('#announcement');
const reelSummary = document.querySelector('#reel-summary');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const gameId = host.dataset.game;
const koi = gameId === 'koi-dorado';
const panda = gameId === 'panda-zen';
const skin = arcadeSkins[gameId];
const atlasReels = koi || panda || Boolean(skin);
const rulesSummary = document.querySelector('#rules-summary');
const creditSummary = document.querySelector('#credit-summary');
const betKey = `bet:${gameId}`;
const soundKey = atlasReels ? 'sound' : `${gameId}:sound`;
const speedKey = atlasReels ? 'turbo' : `${gameId}:fast`;

const clubGrid = [
  ['cherry', 'pineapple', 'orange'],
  ['orange', 'grapes', 'seven'],
  ['bell', 'cherry', 'pineapple'],
  ['grapes', 'seven', 'bell'],
  ['pineapple', 'orange', 'cherry'],
];

async function loadArt(info, symbolIds) {
  if (skin) {
    const directory = `/assets/${skin.sound}`;
    const [atlas, back] = await Promise.all([
      Assets.load(`${directory}/${skin.atlas}`), Assets.load(`${directory}/${skin.scene}`),
    ]);
    const columns = info.engine === 'ways' ? 4 : 3;
    const width = atlas.width / columns;
    const height = atlas.height / 3;
    const textures = Object.fromEntries(symbolIds.map((id, index) => [
      id, new Texture({ source: atlas.source, frame: new Rectangle(
        index % columns * width, Math.floor(index / columns) * height, width, height,
      ) }),
    ]));
    return { ...textures, back };
  }
  if (atlasReels) {
    const atlas = await Assets.load(panda ? '/assets/panda/symbols.png' : '/assets/koi/reel-symbols.webp');
    const width = atlas.width / 3;
    const height = atlas.height / 3;
    const textures = Object.fromEntries(['W', 'H1', 'H2', 'H3', 'L1', 'L2', 'L3'].map((id, i) => [
      id, new Texture({ source: atlas.source, frame: new Rectangle(i % 3 * width, Math.floor(i / 3) * height, width, height) }),
    ]));
    textures.back = await Assets.load(panda ? '/assets/panda/garden.png' : '/assets/koi/scene-arcade.webp');
    return textures;
  }
  const files = ['club', ...symbolIds];
  const urls = files.map((id) => `${info.theme.symbolArt}/${id}.webp`);
  const assets = await Assets.load(urls);
  const textures = Object.fromEntries(symbolIds.map((id, i) => [id, assets[urls[i + 1]]]));
  textures.back = assets[urls[0]];
  return textures;
}

function preference(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function save(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Available until the page closes. */ }
}

async function start() {
  const player = await api('/api/me');
  const info = await api(`/api/games/${gameId}`);
  const { bets } = info;
  const savedBet = Number(preference(betKey, info.defaultBet));
  const lobby = player?.sessionId ? '/terminal' : '/';
  const app = new Application();
  await app.init({
    background: '#061110',
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
    accessibilityOptions: { enabledByDefault: true, deactivateOnMouseMove: false },
  });
  const symbolIds = Object.keys(info.symbols).filter((id) => info.symbols[id].t !== 'blank');
  const textures = await loadArt(info, symbolIds);
  app.canvas.setAttribute('aria-label', `Máquina de ${info.name}`);
  host.append(app.canvas);

  const state = {
    player,
    balance: player?.balance ?? 0,
    lastWin: 0,
    ladder: info.ladder?.base,
    ladderStep: 0,
    betIndex: Math.max(0, bets.indexOf(bets.includes(savedBet) ? savedBet : info.defaultBet)),
    grid: atlasReels ? Array.from({ length: info.cols }, (_, col) => Array.from({ length: info.rows }, (_, row) => symbolIds[(col * info.rows + row + 1) % symbolIds.length])) : clubGrid,
    locked: [],
    full: false,
    target: null,
    spin: null,
    wins: [],
    awardStart: 0,
    modal: player ? null : 'session',
    message: player ? 'Elige tu apuesta y gira' : '',
    pending: false,
    blocked: false,
    sound: preference(soundKey, '1') === '1',
    fast: preference(speedKey, '0') === '1',
    auto: 0,
    stopOnFeature: true,
    history: [],
    historyPage: 0,
    historyMessage: '',
  };
  Sound.on = state.sound;
  Sound.koi = koi;
  Sound.panda = panda;
  if (skin) Sound[skin.sound] = true;
  let autoTimer;

  function describeGrid() {
    const rows = state.grid[0].map((_, row) => state.grid.map((col) => info.symbols[col[row]].n).join(', '));
    reelSummary.textContent = rows.map((row, i) => `Fila ${i + 1}: ${row}.`).join(' ')
      + (state.locked.length ? ` Casillas bloqueadas: ${state.locked.length}.` : '');
  }

  function stopAuto() {
    clearTimeout(autoTimer);
    state.auto = 0;
  }

  function click() {
    Sound.init();
    if (atlasReels) Sound.click();
    else Sound.tone(310, 0.08, { type: 'triangle', vol: 0.045, slide: -70 });
  }

  function update(message) {
    if (message !== undefined) {
      state.message = message;
      announcement.textContent = message;
    }
    if (creditSummary) {
      creditSummary.textContent = `Saldo${state.player?.demo ? ' demo' : ''}: ${money(state.balance)}. Último premio: ${money(state.lastWin)}.`;
    }
    view.update(state);
    view.draw(state, performance.now());
  }

  function choose(index) {
    if (state.pending || state.spin || state.auto || state.modal || state.blocked || index === state.betIndex) return;
    click();
    state.betIndex = index;
    save(betKey, String(bets[index]));
    update(`Apuesta: ${bets[index]} ${bets[index] === 1 ? 'crédito' : 'créditos'}`);
  }

  async function spin() {
    if (state.pending || state.spin || state.modal || state.blocked || !state.player) return;
    const bet = bets[state.betIndex];
    if (skin && state.balance < bet) {
      stopAuto();
      update('Saldo insuficiente');
      return;
    }
    state.pending = true;
    Sound.init();
    update('Procesando giro…');
    let receipt;
    try {
      receipt = await api('/api/spin', { method: 'POST', body: { gameId, bet } });
    } catch (error) {
      let message = error.message;
      let current;
      try { current = await api('/api/me'); } catch { /* No se pudo conciliar el saldo. */ }
      state.player = current;
      if (current) state.balance = current.balance;
      state.blocked = !current || error.status === 403;
      if (!current) message = 'No se pudo consultar el saldo. Vuelve al lobby.';
      if (error.status === 400 && current) message = `${error.message}. Vuelve al lobby para actualizar.`;
      state.pending = false;
      stopAuto();
      update(message);
      return;
    }
    const { result } = receipt;
    const scenes = skin ? roundScenes(result) : null;
    const scene = scenes?.next().value;
    const { grid } = scene?.frame ?? result.frames[0];
    const fast = motion.matches || state.fast;
    state.spin = {
      start: performance.now(),
      frames: result.frames,
      scenes,
      scene,
      bet,
      frameIndex: 0,
      reducedMotion: (panda || Boolean(skin)) && motion.matches,
      feature: result.feature ?? result.free,
      award: receipt.win,
      balance: receipt.balance,
      remaining: grid.length,
      reels: grid.map((column, index) => {
        const filler = Array.from({ length: fast ? 5 + index : 10 + index * 3 }, (_, i) =>
          symbolIds[(i + index * 4 + state.betIndex) % symbolIds.length],
        );
        return {
          steps: state.grid[index].length + filler.length,
          strip: [...state.grid[index], ...filler, ...column],
          duration: motion.matches ? 90 + index * 12 : fast ? 460 + index * 75 : 950 + index * 143,
        };
      }),
    };
    state.pending = false;
    state.ladder = info.ladder?.base;
    state.ladderStep = 0;
    state.lastWin = 0;
    state.wins = [];
    state.locked = [];
    state.full = false;
    state.target = koi ? result.feature?.target ?? null : null;
    if (state.target) Sound.feature();
    else if (atlasReels) Sound.spin();
    else Sound.tone(108, 0.27, { type: 'triangle', vol: 0.064, slide: 110 });
    update('Rodillos en marcha');
  }

  function open(modal) {
    if (state.pending || state.spin || state.auto || state.modal === 'session') return;
    click();
    state.modal = modal;
    if (rulesSummary) rulesSummary.hidden = modal !== 'rules';
    update();
    announcement.textContent = { settings: 'Menú de ajustes abierto', pay: 'Tabla de pagos abierta', rules: `Reglas de ${info.name}`, auto: 'Juego automático', history: 'Historial de rondas' }[modal] ?? 'Menú cerrado';
  }

  const actions = {
    rules: () => open('rules'),
    describeRules(sections) {
      rulesSummary.replaceChildren(...sections.map(([title, lines]) =>
        el('section', {}, el('h2', {}, title), el('ul', {}, lines.map((line) => el('li', {}, line))))));
    },
    bet: choose,
    step: (direction) => choose(Math.min(bets.length - 1, Math.max(0, state.betIndex + direction))),
    spin() {
      if (state.auto) { stopAuto(); update(); }
      else spin();
    },
    auto() {
      if (state.auto) { stopAuto(); update(); }
      else open('auto');
    },
    startAuto(count) {
      if (state.modal !== 'auto' || state.blocked) return;
      state.modal = null;
      state.auto = count;
      spin();
    },
    stopOnFeature() { state.stopOnFeature = !state.stopOnFeature; update(); },
    settings: () => open('settings'),
    pay: () => open('pay'),
    async history() {
      open('history');
      if (state.modal !== 'history') return;
      state.history = [];
      state.historyPage = 0;
      state.historyMessage = 'Cargando rondas…';
      update();
      try {
        state.history = await api(`/api/history?game=${gameId}`);
        state.historyMessage = state.history.length ? '' : 'Aún no hay rondas.';
      } catch (error) { state.historyMessage = error.message; }
      update();
      announcement.textContent = state.historyMessage;
    },
    historyStep(direction) {
      state.historyPage += direction;
      state.historyMessage = '';
      update();
    },
    async verify(roundId) {
      state.historyMessage = 'Verificando ronda…';
      update();
      try {
        const result = await api(`/api/rounds/${roundId}/verify`);
        state.historyMessage = result.reason;
      } catch (error) { state.historyMessage = error.message; }
      update();
      announcement.textContent = state.historyMessage;
    },
    close: () => open(null),
    lobby: () => location.assign(lobby),
    async demo() {
      if (state.pending) return;
      state.pending = true;
      update('Abriendo sesión demo…');
      try {
        state.player = await api('/api/auth/demo', { method: 'POST', body: {} });
        state.balance = state.player.balance;
        state.modal = null;
        update('Elige tu apuesta y gira');
      } catch (error) {
        update(error.message);
      } finally {
        state.pending = false;
        update();
      }
    },
    sound() {
      state.sound = !state.sound;
      Sound.on = state.sound;
      save(soundKey, state.sound ? '1' : '0');
      click();
      update();
      announcement.textContent = state.sound ? 'Sonido activado' : 'Sonido desactivado';
    },
    speed() {
      state.fast = !state.fast;
      save(speedKey, state.fast ? '1' : '0');
      click();
      update();
      announcement.textContent = state.fast ? 'Velocidad rápida' : 'Velocidad normal';
    },
    async fullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await host.requestFullscreen();
      } catch {
        state.modal = null;
        update('Pantalla completa no disponible');
      }
    },
  };
  const view = createArcadeView(app.stage, textures, actions, info, { koi, panda, skin });
  const resize = () => {
    view.resize(app, host);
    update();
  };
  resize();
  new ResizeObserver(resize).observe(host);
  loading.remove();
  describeGrid();

  function showScene(round, now) {
    const { scene } = round;
    const { frame } = scene;
    if (frame) {
      state.grid = frame.grid;
      state.wins = frame.wins;
      state.awardStart = now;
      state.lastWin = Math.min(round.award, state.lastWin + frame.win * round.bet);
      state.ladderStep = frame.step ?? 0;
      round.lastFrame = frame;
      if (scene.wild !== undefined) {
        state.locked = state.locked.concat(frame.grid[scene.wild].map((_, row) => [scene.wild, row]));
      }
      if (frame.step) {
        Sound.rise(frame.mult);
        Sound.jaguarStep(frame.step);
        Sound.oceanStep(frame.step);
        Sound.catrinaRise(frame.mult);
      }
      if (frame.wins.length) Sound.win(frame.wins.length);
    }
    if (scene.highlightScatters) {
      state.locked = state.grid.flatMap((column, col) =>
        column.flatMap((symbol, row) => symbol === 'S' ? [[col, row]] : []));
    } else if (info.ladder) state.locked = [];
    if (scene.featureSound || scene.highlightScatters) Sound.feature();
    if (scene.free) state.ladder = info.ladder.free;
    if (scene.highlightScatters) state.ladderStep = 0;

    describeGrid();
    const detail = frame?.win ? ` · +${money(frame.win * round.bet)}`
      : scene.bonusWin === undefined ? '' : ` · ${money(scene.bonusWin * round.bet)}`;
    round.reels = [];
    round.upcoming = round.scenes.next().value;
    const grid = round.upcoming?.frame?.grid;
    round.transition = null;
    const hold = scene.highlightScatters || scene.bonusWin !== undefined ? 1100 : frame?.wins.length ? 650 : 320;
    round.advanceAt = now + (motion.matches ? 45 : state.fast ? hold * 0.45 : hold);
    if (grid && !motion.matches) {
      if (round.upcoming.wild !== undefined) {
        round.transition = { grid, wild: round.upcoming.wild };
      } else if (round.upcoming.fresh || frame?.remove) {
        const removed = state.grid.map(() => []);
        for (const [col, row] of frame?.remove ?? []) removed[col].push(row);
        const origins = grid.map((column, col) => {
          if (round.upcoming.fresh) return column.map((_, row) => row - column.length);
          const survivors = column.map((_, row) => row).filter((row) => !removed[col].includes(row));
          const count = removed[col].length;
          return [...Array.from({ length: count }, (_, row) => row - count), ...survivors];
        });
        round.transition = { grid, origins };
      }
      if (round.transition) {
        round.transition.start = round.advanceAt;
        round.transition.duration = state.fast ? 155 : 320;
        round.advanceAt += round.transition.duration;
        if (frame?.remove) Sound.pop();
      }
    }
    update(scene.message + detail);
  }

  function showFrame(round, now) {
    const frame = round.frames[round.frameIndex];
    state.grid = frame.grid;
    state.locked = frame.locked ?? [];
    if (round.frameIndex && frame.changed.some(([col, row]) => frame.grid[col][row] !== 'X')) Sound.lock();

    if (panda && round.feature) {
      state.target = round.feature.target;
      if (!round.frameIndex) Sound.feature();
    }
    const hasNextFrame = round.frameIndex + 1 < round.frames.length;
    if (hasNextFrame) {
      round.reels = [];
      round.next = round.frames[round.frameIndex + 1];
      round.changedRows = state.grid.map(() => []);
      for (const [col, row] of round.next.changed) round.changedRows[col].push(row);
      round.nextAt = now + (motion.matches ? 60 : state.fast ? 215 : 390);
      round.nextDuration = motion.matches ? 55 : state.fast ? 180 : 330;
    } else if (panda && round.feature) {
      round.reels = [];
      round.next = null;
      round.finishAt = now + (motion.matches ? 80 : state.fast ? 215 : 390);
    } else {
      settle(round, frame, now);
      return;
    }
    describeGrid();
    const step = panda ? ` ${frame.respin}` : '';
    update(`Respin${step} · ${info.symbols[state.target].n} · ${state.locked.length} bloqueadas`);
  }

  function settle(round, frame, now) {
    state.spin = null;
    state.target = null;
    state.full = Boolean(frame.full);
    if (panda || info.ladder) state.locked = [];
    if (skin) {
      state.ladder = info.ladder?.base;
      state.ladderStep = 0;
    }
    describeGrid();
    state.wins = frame.wins;
    state.awardStart = now;
    state.balance = round.balance;
    state.lastWin = round.award;
    if (state.full || ((panda || skin) && round.award / bets[state.betIndex] >= 15)) Sound.big();
    else if (round.award && atlasReels) Sound.coins();
    else if (round.award) Sound.arp([523.25, 659.25, 783.99, 1046.5], 0.09);
    if (state.auto) {
      if (round.feature && state.stopOnFeature) stopAuto();
      else if (--state.auto > 0) autoTimer = setTimeout(spin, motion.matches ? 250 : 600);
    }
    const prize = `Premio: ${money(round.award)} ${round.award === 1 ? 'crédito' : 'créditos'}`;
    update(state.full ? `Pantalla llena ×${info.fullScreenMult} · ${prize}`
      : round.award ? prize : state.balance ? 'Elige tu apuesta y gira' : 'Saldo insuficiente');
  }

  app.ticker.add(() => {
    const now = performance.now();
    const round = state.spin;
    if (round?.advanceAt) {
      if (now >= round.advanceAt) {
        if (round.upcoming) {
          round.scene = round.upcoming;
          showScene(round, now);
        } else settle(round, round.lastFrame, now);
      } else if (!round.reducedMotion) view.draw(state, now);
      return;
    }
    if (round?.finishAt) {
      if (now >= round.finishAt) settle(round, round.frames.at(-1), now);
      return;
    }
    if (round?.next) {
      if (now >= round.nextAt + round.nextDuration) {
        round.frameIndex++;
        showFrame(round, now);
        return;
      }
    } else if (round) {
      const remaining = round.reels.filter(({ duration }) => now - round.start < duration).length;
      if (remaining !== round.remaining) {
        round.remaining = remaining;
        if (atlasReels) Sound.stop();
        else Sound.tone(215 + (round.reels.length - remaining) * 49, 0.14, { type: 'triangle', vol: 0.047, slide: -85 });
      }
      if (!remaining) {
        if (round.scenes) showScene(round, now);
        else showFrame(round, now);
        return;
      }
    }
    if (round || state.wins.length > 1) view.draw(state, now);
  });

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    if (state.modal) {
      if (event.code === 'Escape') actions.close();
      return;
    }
    if (event.code === 'Space' && event.target.closest?.('button, a')) return;
    const shortcut = {
      Space: actions.spin,
      ArrowLeft: () => actions.step(-1),
      ArrowRight: () => actions.step(1),
      Escape: actions.settings,
    }[event.code];
    if (shortcut) {
      event.preventDefault();
      shortcut();
    }
  });
}

start().catch((error) => {
  console.error(error);
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = 'Volver al lobby';
  loading.replaceChildren(`${error.status ? error.message : 'No se pudo abrir el juego'}. `, back);
});
