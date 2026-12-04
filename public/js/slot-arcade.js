import { Application, Assets, Rectangle, Texture } from 'pixi.js';
import { api, el, money } from './api.js';
import { Sound } from './sound.js';
import { describeChanceBoard } from './slot-arcade-chance.js';
import { arcadeSkins, multiplierValue, roundScenes } from './slot-arcade-round.js';
import { createArcadeView } from './slot-arcade-view.js';
import { playSlotWin, pulseSlotEffect } from './slot-theme.js';

const host = document.querySelector('#arcade');
const loading = document.querySelector('#loading');
const announcement = document.querySelector('#announcement');
const reelSummary = document.querySelector('#reel-summary');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const gameId = host.dataset.game;
const koi = gameId === 'koi-dorado';
const panda = gameId === 'panda-zen';
const skin = arcadeSkins[gameId];
const themedReels = koi || panda || Boolean(skin);
const rulesSummary = document.querySelector('#rules-summary');
const paySummary = document.querySelector('#pay-summary');
const creditSummary = document.querySelector('#credit-summary');
const featureSummary = document.querySelector('#feature-summary');
const betKey = `bet:${gameId}`;
const soundKey = themedReels ? 'sound' : `${gameId}:sound`;
const speedKey = themedReels ? 'turbo' : `${gameId}:fast`;

const clubGrid = [
  ['cherry', 'pineapple', 'orange'],
  ['orange', 'grapes', 'seven'],
  ['bell', 'cherry', 'pineapple'],
  ['grapes', 'seven', 'bell'],
  ['pineapple', 'orange', 'cherry'],
];

async function loadArt(info, symbolIds) {
  if (skin?.atlas) {
    const directory = `/assets/${skin.sound}`;
    const [atlas, back] = await Promise.all([
      Assets.load(`${directory}/${skin.atlas}`), Assets.load(`${directory}/${skin.scene}`),
    ]);
    const columns = info.engine === 'lines' ? 3 : 4;
    const width = atlas.width / columns;
    const height = atlas.height / 3;
    const textures = Object.fromEntries(symbolIds.map((id, index) => [
      id, new Texture({ source: atlas.source, frame: new Rectangle(
        index % columns * width, Math.floor(index / columns) * height, width, height,
      ) }),
    ]));
    return { ...textures, back };
  }
  if (koi || panda) {
    const atlas = await Assets.load(panda ? '/assets/panda/symbols.png' : '/assets/koi/reel-symbols.webp');
    const width = atlas.width / 3;
    const height = atlas.height / 3;
    const textures = Object.fromEntries(['W', 'H1', 'H2', 'H3', 'L1', 'L2', 'L3'].map((id, i) => [
      id, new Texture({ source: atlas.source, frame: new Rectangle(i % 3 * width, Math.floor(i / 3) * height, width, height) }),
    ]));
    textures.back = await Assets.load(panda ? '/assets/panda/garden.png' : '/assets/koi/scene-arcade.webp');
    return textures;
  }
  const background = skin ? info.theme.art : `${info.theme.symbolArt}/club.webp`;
  const urls = [background, ...symbolIds.map((id) => `${info.theme.symbolArt}/${id}.webp`)];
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
  const lockRespin = info.feature?.type === 'respinLock';
  const expansionRespin = lockRespin && Boolean(skin);
  const savedBet = Number(preference(betKey, info.defaultBet));
  const lobby = player?.sessionId ? '/terminal' : '/';
  const bonusBackground = info.theme.bonusArt
    ? `url("${info.theme.bonusArt}") center / cover` : info.theme.bonusScene;
  if (bonusBackground) {
    host.style.background = bonusBackground;
    if (info.theme.bonusArt) await Assets.load(info.theme.bonusArt);
  }
  const app = new Application();
  await app.init({
    background: '#061110',
    backgroundAlpha: bonusBackground ? 0 : 1,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
    accessibilityOptions: { enabledByDefault: true, deactivateOnMouseMove: false },
  });
  const artIds = Object.keys(info.symbols).filter((id) => info.symbols[id].t !== 'blank');
  const poker = info.chance?.kind === 'poker';
  const symbolIds = poker
    ? ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'].flatMap((rank) =>
      ['H1', 'H2', 'H3', 'H4'].map((suit) => `${suit}~${rank}`))
    : artIds.filter((id) => info.symbols[id].t !== 'mult');
  const textures = await loadArt(info, artIds);
  app.canvas.setAttribute('aria-label', `Máquina de ${info.name}`);
  host.append(app.canvas);
  const effect = skin?.themeEffect && el('div', { class: 'slot-effect', 'aria-hidden': 'true' });
  if (effect) {
    host.dataset.effect = info.theme.effect;
    host.style.setProperty('--accent', info.theme.accent);
    host.append(effect);
  }
  let pulse;
  function showEffect(duration) {
    if (!effect || motion.matches) return;
    pulse?.cancel();
    const length = state.fast ? duration * 0.45 : duration;
    pulse = pulseSlotEffect(effect, length);
    if (info.theme.effect === 'dunes' && !state.free) {
      state.scenePan = { start: performance.now(), length };
    }
  }

  const state = {
    player,
    balance: player?.balance ?? 0,
    lastWin: 0,
    ladder: info.ladder?.base,
    ladderStep: 0,
    betIndex: Math.max(0, bets.indexOf(bets.includes(savedBet) ? savedBet : info.defaultBet)),
    grid: themedReels ? Array.from({ length: info.cols }, (_, col) => Array.from({ length: info.rows }, (_, row) => symbolIds[(col * info.rows + row + 1) % symbolIds.length])) : clubGrid,
    locked: [],
    full: false,
    target: null,
    multiplier: 0,
    free: false,
    canSkip: false,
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
    historyProof: null,
  };
  Sound.on = state.sound;
  Sound.koi = koi;
  Sound.panda = panda;
  if (skin?.sound) Sound[skin.sound] = true;
  let autoTimer;

  function describeGrid() {
    const rows = state.grid[0].map((_, row) => state.grid.map((col) => {
      const id = col[row];
      if (poker) {
        const [suit, rank] = id.split('~');
        return `${rank} de ${info.symbols[suit].n.toLowerCase()}`;
      }
      if (info.chance?.kind === 'bingo' && id.includes('~')) {
        return `Bola ${id.split('~')[1]}`;
      }
      const value = multiplierValue(id);
      return value ? `${info.symbols.M.n} ×${value}` : info.symbols[id].n;
    }).join(', '));
    reelSummary.textContent = rows.map((row, i) => `Fila ${i + 1}: ${row}.`).join(' ')
      + (state.locked.length ? ` Casillas bloqueadas: ${state.locked.length}.` : '');
  }

  function stopAuto() {
    clearTimeout(autoTimer);
    state.auto = 0;
  }

  function click() {
    Sound.init();
    if (themedReels) Sound.click();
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
    if (info.multValues) {
      const value = state.multiplier ? `×${state.multiplier}` : '—';
      state.featureStatus = state.free ? `Multiplicador acumulado · ${value}`
        : info.multValues.baseEnabled ? `Multiplicador del giro · ${value}` : 'Multiplicadores en giros gratis';
    }
    if (state.ladder) {
      state.featureStatus = state.ladder.map((mult, i) => i === state.ladderStep ? `[×${mult}]` : `×${mult}`).join('   ');
    }
    state.cue = skin?.themeEffect && state.ladder && state.spin
      ? info.theme.cue + (info.theme.effect === 'launch' ? ` · T−${state.ladder.length - state.ladderStep - 1}` : '')
      : '';
    if (state.cue && info.theme.effect === 'altitude') {
      state.cue += ` · ${(state.ladderStep + 1) * 500} m`;
    }
    if (effect && info.multValues && (state.free || state.spin?.scene?.extraWin)) {
      state.cue = info.theme.cue;
    }
    if (featureSummary) {
      featureSummary.textContent = state.featureStatus ?? describeChanceBoard(state.spin?.scene?.chanceBoard, info.symbols);
    }
    const active = document.activeElement;
    const focusedButton = host.contains(active) && active.matches('button');
    const modalChanged = renderedModal !== state.modal;
    if (modalChanged && state.modal && !renderedModal) {
      menuOpener = focusedButton ? active.title : '';
    }
    renderedModal = state.modal;
    view.update(state);
    view.draw(state, performance.now());
    if (modalChanged) {
      queueMicrotask(() => {
        app.render();
        const buttons = [...host.querySelectorAll('button[title]')];
        const target = state.modal ? buttons[0] : buttons.find((button) => button.title === menuOpener);
        if (target) target.focus({ preventScroll: true });
        else if (focusedButton) app.canvas.focus({ preventScroll: true });
      });
    }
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
    const scenes = skin && !lockRespin ? roundScenes(result, {
      cue: skin.wildCue || skin.themeEffect ? info.theme.cue : undefined,
      bonusTitle: info.theme.bonusTitle,
      effect: info.theme.effect,
      chance: info.chance,
      symbols: info.symbols,
    }) : null;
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
    state.multiplier = 0;
    state.free = false;
    state.lastWin = 0;
    state.wins = [];
    state.locked = [];
    state.full = false;
    state.target = koi || expansionRespin ? result.feature?.target ?? null : null;
    if (state.target) Sound.feature();
    else if (themedReels) Sound.spin();
    else Sound.tone(108, 0.27, { type: 'triangle', vol: 0.064, slide: 110 });
    if (expansionRespin && state.target) {
      const intro = motion.matches ? 60 : state.fast ? 620 : 1400;
      state.spin.introUntil = state.spin.start + intro;
      state.spin.start = state.spin.introUntil;
      state.canSkip = true;
      update(`${info.theme.cue} · ${info.symbols[state.target].n}`);
    } else update('Rodillos en marcha');
  }

  function open(modal) {
    if (state.pending || state.spin || state.auto || state.modal === 'session') return;
    click();
    state.modal = modal;
    if (rulesSummary) rulesSummary.hidden = modal !== 'rules';
    if (paySummary) paySummary.hidden = modal !== 'pay';
    update();
    announcement.textContent = { settings: 'Menú de ajustes abierto', pay: 'Tabla de pagos abierta', rules: `Reglas de ${info.name}`, auto: 'Juego automático', history: 'Historial de rondas' }[modal] ?? 'Menú cerrado';
  }

  const actions = {
    scratch(index) {
      const round = state.spin;
      const scene = round?.scene;
      const board = scene?.chanceBoard;
      if (board?.type !== 'scratch' || board.matching || scene.scratchAuto) return;
      if (index !== undefined && board.revealed.has(index)) return;
      const indices = index === undefined ? board.values.keys() : [index];
      for (const tile of indices) board.revealed.add(tile);
      if (board.revealed.size === board.values.length) round.advanceAt = performance.now();
      else update(`Casilla ${index + 1} · Importe ${money(board.values[index] * round.bet)}`);
    },
    skip() {
      if (!state.canSkip) return;
      const now = performance.now();
      const round = state.spin;
      if (round.introUntil) round.introUntil = now;
      else round.advanceAt = now;
    },
    rules: () => open('rules'),
    describeRules(sections) {
      rulesSummary.replaceChildren(...sections.map(([title, lines]) =>
        el('section', {}, el('h2', {}, title), el('ul', {}, lines.map((line) => el('li', {}, line))))));
    },
    describePay(lines) {
      paySummary?.replaceChildren(el('ul', {}, lines.map((line) => el('li', {}, line))));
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
      state.historyProof = null;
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
      state.historyProof = null;
      update();
    },
    async verify(roundId) {
      state.historyMessage = 'Verificando ronda…';
      state.historyProof = null;
      update();
      try {
        const result = await api(`/api/rounds/${roundId}/verify`);
        state.historyMessage = result.reason;
        if (info.chance) {
          const { round, resultHash } = result;
          state.historyProof = [
            `Asiento #${round.seq} · Apuesta ${money(round.bet)} · Premio ${money(round.win)}`,
            `Semilla: ${round.seed}`,
            `Hash resultado: ${resultHash}`,
            `Hash asiento: ${round.hash}`,
          ];
        }
      } catch (error) { state.historyMessage = error.message; }
      update();
      announcement.textContent = [state.historyMessage, ...(state.historyProof ?? [])].join('. ');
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
  let renderedModal = null;
  let menuOpener;
  app.canvas.tabIndex = -1;
  const view = createArcadeView(app.stage, textures, actions, info, { koi, panda, skin, effect, bonusBackground });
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
      if (!scene.repeat) state.lastWin = Math.min(round.award, state.lastWin + frame.win * round.bet);
      state.ladderStep = Math.min(frame.step ?? 0, (state.ladder?.length ?? 1) - 1);
      round.lastFrame = frame;
      if (scene.wild !== undefined) {
        state.locked = state.locked.concat(frame.grid[scene.wild].map((_, row) => [scene.wild, row]));
      }
      if (frame.step) {
        Sound.rise(frame.mult);
        Sound.jaguarStep(frame.step);
        Sound.oceanStep(frame.step);
        Sound.catrinaRise(frame.mult);
        Sound.samuraiStep(state.ladderStep);
      }
      if (frame.wins.length && !scene.repeat) {
        showEffect(790);
        if (!playSlotWin(frame.wins, Sound, info.theme)) Sound.win(frame.wins.length);
      }
    }
    if (scene.highlightScatters) {
      state.locked = state.grid.flatMap((column, col) =>
        column.flatMap((symbol, row) => symbol === 'S' ? [[col, row]] : []));
    } else if (info.engine !== 'lines') state.locked = [];
    if (scene.featureSound || scene.highlightScatters || scene.extraWin) Sound.feature();
    if (scene.free && info.ladder) state.ladder = info.ladder.free;
    state.free = Boolean(scene.free);
    if (scene.multiplier !== undefined) state.multiplier = scene.multiplier;
    if (scene.extraWin) {
      showEffect(950);
      state.lastWin = Math.min(round.award, state.lastWin + scene.extraWin * round.bet);
    }
    if (scene.highlightScatters) state.ladderStep = 0;

    describeGrid();
    const gain = (!scene.repeat && frame?.win) || scene.extraWin;
    const detail = gain ? ` · +${money(gain * round.bet)}`
      : scene.bonusWin === undefined ? '' : ` · ${money(scene.bonusWin * round.bet)}`;
    round.reels = [];
    round.upcoming = round.scenes.next().value;
    const grid = round.upcoming?.frame?.grid;
    round.transition = null;
    const interstitial = scene.highlightScatters || scene.bonusWin !== undefined;
    state.canSkip = Boolean(skin?.dismissible && interstitial);
    if (scene.hold === Infinity) scene.scratchAuto = state.auto > 0;
    const hold = scene.scratchAuto ? 400 : scene.hold ?? (interstitial ? 1100 : scene.collect ? 690 : scene.extraWin || frame?.wins.length ? 650 : 320);
    round.shownAt = now;
    round.advanceAt = now + (hold === Infinity ? hold : motion.matches ? 45 : state.fast ? hold * 0.45 : hold);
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
    if (round.frameIndex && frame.changed.some(([col, row]) => frame.grid[col][row] !== 'X')) {
      showEffect(550);
      Sound.lock();
    }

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
    } else if ((panda || expansionRespin) && round.feature) {
      round.reels = [];
      round.next = null;
      round.finishAt = now + (motion.matches ? 80 : state.fast ? 215 : 390);
    } else {
      settle(round, frame, now);
      return;
    }
    describeGrid();
    const step = panda || expansionRespin ? ` ${frame.respin}` : '';
    const cue = expansionRespin ? info.theme.cue : 'Respin';
    update(`${cue}${step} · ${info.symbols[state.target].n} · ${state.locked.length} bloqueadas`);
  }

  function settle(round, frame, now) {
    state.spin = null;
    state.target = null;
    state.canSkip = false;
    if (state.free) state.multiplier = 0;
    state.free = false;
    state.full = Boolean(frame.full);
    if (panda || expansionRespin || info.ladder || info.chance?.kind === 'blackjack') state.locked = [];
    if (skin) {
      state.ladder = info.ladder?.base;
      state.ladderStep = 0;
    }
    describeGrid();
    state.wins = frame.wins;
    state.awardStart = now;
    state.balance = round.balance;
    state.lastWin = round.award;
    if (expansionRespin && frame.wins.length) showEffect(790);
    if (state.full || ((panda || skin) && round.award / bets[state.betIndex] >= 15)) Sound.big();
    else if (round.award && themedReels) Sound.coins();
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
    if (round?.introUntil) {
      if (now < round.introUntil) return;
      round.introUntil = null;
      round.start = now;
      state.canSkip = false;
      update('Rodillos en marcha');
    }
    if (round?.advanceAt) {
      if (now >= round.advanceAt) {
        if (round.scene.scratchAuto) {
          const { values, revealed } = round.scene.chanceBoard;
          for (const index of values.keys()) revealed.add(index);
        }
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
        if (themedReels) Sound.stop();
        else Sound.tone(215 + (round.reels.length - remaining) * 49, 0.14, { type: 'triangle', vol: 0.047, slide: -85 });
      }
      if (!remaining) {
        if (round.scenes) showScene(round, now);
        else showFrame(round, now);
        return;
      }
    }
    if (round || state.scenePan || state.wins.length > 1) view.draw(state, now);
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const { code } = event;
    const confirm = code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
    if (event.repeat && (confirm || code === 'Escape' || code === 'KeyM')) {
      event.preventDefault();
      return;
    }
    if (code === 'Escape') {
      event.preventDefault();
      if (state.modal && state.modal !== 'session') actions.close();
      else actions.lobby();
      return;
    }
    const direction = {
      ArrowUp: -1, ArrowDown: 1,
      ...(state.modal && { ArrowLeft: -1, ArrowRight: 1 }),
    }[code];
    if (direction || code === 'Tab') {
      event.preventDefault();
      const buttons = [...host.querySelectorAll('button[title]')];
      const step = direction || (event.shiftKey ? -1 : 1);
      const index = buttons.indexOf(document.activeElement);
      const next = index < 0 ? (step > 0 ? 0 : buttons.length - 1)
        : (index + step + buttons.length) % buttons.length;
      buttons[next]?.focus({ preventScroll: true });
      return;
    }
    if (state.modal || (confirm && host.contains(event.target) && event.target.matches('button, a'))) return;
    const play = state.canSkip && !state.auto ? actions.skip : actions.spin;
    const shortcut = confirm ? play : {
      ArrowLeft: () => actions.step(-1),
      ArrowRight: () => actions.step(1),
      KeyM: actions.settings,
    }[code];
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
