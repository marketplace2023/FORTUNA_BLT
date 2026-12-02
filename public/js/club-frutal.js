import { Application, Assets } from 'pixi.js';
import { api } from './api.js';
import { Sound } from './sound.js';
import { createClubView } from './club-frutal-view.js';

const host = document.querySelector('#arcade');
const loading = document.querySelector('#loading');
const announcement = document.querySelector('#announcement');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const gameId = 'club-frutal';
const betKey = `bet:${gameId}`;
const soundKey = 'club-frutal:sound';
const speedKey = 'club-frutal:fast';

const initialGrid = [
  ['cherry', 'pineapple', 'orange'],
  ['orange', 'grapes', 'seven'],
  ['bell', 'cherry', 'pineapple'],
  ['grapes', 'seven', 'bell'],
  ['pineapple', 'orange', 'cherry'],
];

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
  const symbolIds = Object.keys(info.symbols);
  const files = ['club', ...symbolIds];
  const urls = files.map((id) => `${info.theme.symbolArt}/${id}.webp`);
  const assets = await Assets.load(urls);
  const textures = Object.fromEntries(files.map((id, i) => [id, assets[urls[i]]]));
  app.canvas.setAttribute('aria-label', 'Máquina de Club Frutal');
  host.append(app.canvas);

  const state = {
    player,
    balance: player?.balance ?? 0,
    lastWin: 0,
    betIndex: Math.max(0, bets.indexOf(bets.includes(savedBet) ? savedBet : info.defaultBet)),
    grid: initialGrid,
    spin: null,
    wins: [],
    awardStart: 0,
    modal: player ? null : 'session',
    message: player ? 'Elige tu apuesta y gira' : '',
    pending: false,
    blocked: false,
    sound: preference(soundKey, '1') === '1',
    fast: preference(speedKey, '0') === '1',
  };
  Sound.on = state.sound;

  function click() {
    Sound.init();
    Sound.tone(310, 0.08, { type: 'triangle', vol: 0.045, slide: -70 });
  }

  function update(message) {
    if (message !== undefined) {
      state.message = message;
      announcement.textContent = message;
    }
    view.update(state);
    view.draw(state, performance.now());
  }

  function choose(index) {
    if (state.pending || state.spin || state.modal || state.blocked || index === state.betIndex) return;
    click();
    state.betIndex = index;
    save(betKey, String(bets[index]));
    update(`Apuesta: ${bets[index]} ${bets[index] === 1 ? 'crédito' : 'créditos'}`);
  }

  async function spin() {
    if (state.pending || state.spin || state.modal || state.blocked || !state.player) return;
    const bet = bets[state.betIndex];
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
      update(message);
      return;
    }
    const { grid, wins } = receipt.result.frames[0];
    const fast = motion.matches || state.fast;
    state.spin = {
      start: performance.now(),
      grid,
      wins,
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
    state.lastWin = 0;
    state.wins = [];
    Sound.tone(108, 0.27, { type: 'triangle', vol: 0.064, slide: 110 });
    update('Rodillos en marcha');
  }

  function open(modal) {
    if (state.pending || state.spin || state.modal === 'session') return;
    click();
    state.modal = modal;
    update();
    announcement.textContent = { settings: 'Menú de ajustes abierto', pay: 'Tabla de pagos abierta' }[modal] ?? 'Menú cerrado';
  }

  const actions = {
    bet: choose,
    step: (direction) => choose(Math.min(bets.length - 1, Math.max(0, state.betIndex + direction))),
    spin,
    settings: () => open('settings'),
    pay: () => open('pay'),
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
  const view = createClubView(app.stage, textures, actions, info);
  const resize = () => {
    view.resize(app, host);
    update();
  };
  resize();
  new ResizeObserver(resize).observe(host);
  loading.remove();

  app.ticker.add(() => {
    const now = performance.now();
    const round = state.spin;
    if (round) {
      const stopped = round.reels.filter(({ duration }) => now - round.start >= duration).length;
      if (round.reels.length - stopped !== round.remaining) {
        round.remaining = round.reels.length - stopped;
        Sound.tone(215 + stopped * 49, 0.14, { type: 'triangle', vol: 0.047, slide: -85 });
      }
      if (!round.remaining) {
        state.spin = null;
        state.grid = round.grid;
        state.wins = round.wins;
        state.awardStart = now;
        state.balance = round.balance;
        state.lastWin = round.award;
        if (round.award) Sound.arp([523.25, 659.25, 783.99, 1046.5], 0.09);
        update(round.award
          ? `Premio: ${round.award} ${round.award === 1 ? 'crédito' : 'créditos'}`
          : state.balance ? 'Elige tu apuesta y gira' : 'Saldo insuficiente');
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
  loading.replaceChildren(`${error.status ? error.message : 'No se pudo abrir Club Frutal'}. `, back);
});
