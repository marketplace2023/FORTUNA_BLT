import { Application, Assets, ImageSource, Texture, VideoSource } from 'pixi.js';
import 'pixi.js/accessibility';
import { api, money } from './api.js';
import { createRaceCabinet } from './recta-final-view.js';

const $ = id => document.getElementById(id);
const cabinet = $('cabinet');
const gameId = 'recta-final';
const ground = '/assets/racing/grounds.png';
const credits = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const names = ['Brisa del Valle', 'Rayo de Oro', 'Azabache', 'Flor de Sal',
  'Luna Canela', 'Café Negro', 'Viento Norte', 'Rey del Sur'];
const state = { player: null, bets: [], payouts: [], betIndex: 0, horse: null, pending: null, sound: false };
const phase = () => cabinet.dataset.phase;
let app, view, video, videoTexture, finishTexture, playbackTimeout, round, resumePlayback;
let titleText = 'Abriendo Recta Final…';
let detailText = '';
let playing = false;

function assignNames() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`${gameId}:caballos`));
    if (Array.isArray(saved) && saved.length === names.length && names.every(name => saved.includes(name))) return saved;
  } catch { /* Use a new draw if storage is unavailable. */ }

  const shuffled = [...names];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  try { sessionStorage.setItem(`${gameId}:caballos`, JSON.stringify(shuffled)); } catch { /* Keep names for this page. */ }
  return shuffled;
}

const entrants = assignNames();
const horseName = horse => `#${horse} ${entrants[horse - 1]}`;

function sessionValue(value) {
  const key = `${gameId}:pendiente:${state.player.id}`;
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem(key));
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* A retry is still available while this page stays open. */ }
  return null;
}

function canBet() {
  const bet = state.bets[state.betIndex];
  return phase() === 'ready' && Boolean(state.player && state.horse) && bet !== undefined && state.player.balance >= bet;
}

function render() {
  const bet = state.bets[state.betIndex];
  const amount = state.player ? credits.format(state.player.balance) : '—';
  $('balance').textContent = amount;
  view?.update({
    phase: phase(), names: entrants, player: Boolean(state.player), selected: state.horse,
    amount, bet: bet === undefined ? '—' : money(bet), titleText, detailText,
    result: round?.result, soundOn: state.sound, playing, canResume: Boolean(resumePlayback),
    canLess: state.betIndex > 0, canMore: state.betIndex < state.bets.length - 1,
    canStart: canBet() || phase() === 'retry',
  });
}

function message(title, detail = '') {
  titleText = title;
  detailText = detail;
  $('status').textContent = title;
  $('detail').textContent = detail;
  render();
}

function updateTicket() {
  const bet = state.bets[state.betIndex];
  if (!state.player) return message('Abre una sesión desde el lobby');
  if (bet === undefined) return message('Elige tu caballo', 'Apuestas no disponibles.');
  if (!state.horse) return message('Elige tu caballo');
  if (state.player.balance < bet) return message(horseName(state.horse), 'Saldo insuficiente. Reduce la apuesta.');
  const odds = state.payouts[state.horse - 1];
  message(horseName(state.horse), `Pago si gana: ${credits.format(bet * odds)} créditos`);
}

function clearMedia() {
  view?.setMedia(null);
  finishTexture?.destroy(true);
  finishTexture = null;
}

function selectAgain() {
  cabinet.dataset.phase = 'ready';
  round = null;
  state.horse = null;
  $('podium').hidden = true;
  clearMedia();
  updateTicket();
}

async function initPicture() {
  app = new Application();
  await app.init({
    background: '#081c17', preference: ['webgl', 'canvas'], autoDensity: true, antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    accessibilityOptions: { enabledByDefault: true, deactivateOnMouseMove: false },
  });
  app.stop();
  cabinet.prepend(app.canvas);
  view = createRaceCabinet(app, await Assets.load(ground).catch(() => Texture.WHITE), {
    lobby: () => location.assign(state.player?.sessionId ? '/terminal' : '/'),
    sound: () => {
      state.sound = !state.sound;
      if (video) video.muted = !state.sound;
      render();
    },
    choose: horse => {
      if (phase() !== 'ready' || !state.player) return;
      state.horse = horse;
      updateTicket();
    },
    bet: offset => {
      const index = state.betIndex + offset;
      if (phase() !== 'ready' || !state.bets[index]) return;
      state.betIndex = index;
      updateTicket();
    },
    start: () => phase() === 'result' ? selectAgain() : submit(),
    resume: () => resumePlayback?.(),
  });
  const resize = () => {
    app.renderer.resize(cabinet.clientWidth, cabinet.clientHeight);
    view.resize();
  };
  new ResizeObserver(resize).observe(cabinet);
  resize();
  $('loading').hidden = true;
  render();
}

function stopVideo() {
  clearTimeout(playbackTimeout);
  resumePlayback = null;
  playing = false;
  if (!video) return;
  const active = video;
  video = null;
  app.stop();
  view.setMedia(null);
  if (videoTexture) {
    videoTexture.source.autoUpdate = false;
    videoTexture.destroy(true);
    videoTexture = null;
  }
  active.pause();
  active.removeAttribute('src');
  active.load();
}

function reveal(current, videoWarning = '') {
  if (round !== current || phase() === 'result') return;
  stopVideo();
  const { result, balance, win } = current;
  const headline = win ? `Premio: ${credits.format(win)} créditos` : 'Sin premio';
  const photo = new Image();
  photo.onload = () => {
    if (round !== current || phase() !== 'result') return;
    finishTexture = new Texture({ source: new ImageSource({ resource: photo }) });
    view.setMedia(finishTexture);
  };
  photo.onerror = () => {
    if (round === current) message(headline, 'Foto no disponible. Consulta el podio.');
  };
  state.player.balance = balance;
  state.pending = null;
  sessionValue(null);
  for (const position of ['winner', 'place', 'show']) $(position).textContent = `#${result[position]}`;
  $('podium').hidden = false;
  cabinet.dataset.phase = 'result';
  message(headline, videoWarning || `Elegiste a ${horseName(result.selected)}`);
  photo.src = `/assets/${gameId}/${result.raceId}.webp`;
}

function playRace(current) {
  const active = document.createElement('video');
  active.playsInline = true;
  active.muted = !state.sound;
  active.preload = 'auto';
  video = active;
  round = current;
  cabinet.dataset.phase = 'playing';
  view.setProgress(0);
  message('Cargando carrera…', horseName(current.result.selected));

  const fail = () => {
    if (video === active) reveal(current, 'Video no disponible. Consulta el resultado.');
  };
  const waitForMedia = () => {
    clearTimeout(playbackTimeout);
    playbackTimeout = setTimeout(fail, 20000);
  };
  active.addEventListener('waiting', waitForMedia);
  active.addEventListener('playing', () => {
    if (video !== active) return;
    clearTimeout(playbackTimeout);
    resumePlayback = null;
    playing = true;
    if (!videoTexture) {
      const source = new VideoSource({ resource: active, autoLoad: false, autoPlay: false,
        width: active.videoWidth, height: active.videoHeight });
      videoTexture = new Texture({ source });
      view.setMedia(videoTexture);
      app.start();
      source.load().catch(fail);
    }
    message('En carrera', horseName(current.result.selected));
  });
  active.addEventListener('timeupdate', () => {
    if (video === active && Number.isFinite(active.duration) && active.duration > 0) {
      view.setProgress(active.currentTime / active.duration);
    }
  });
  active.addEventListener('error', fail, { once: true });
  active.addEventListener('ended', () => {
    if (video === active) reveal(current);
  }, { once: true });

  const startPlayback = async () => {
    waitForMedia();
    try {
      await active.play();
    } catch (error) {
      if (video !== active) return;
      if (error.name !== 'NotAllowedError') return fail();
      clearTimeout(playbackTimeout);
      resumePlayback = startPlayback;
      message('Carrera preparada', 'Reproduce el video para continuar.');
    }
  };
  active.src = `/video/${gameId}/${current.result.raceId}.mp4`;
  startPlayback();
}

async function submit(recover = false) {
  if (!recover && !canBet() && phase() !== 'retry') return;
  if (!state.pending) {
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    state.pending = { gameId, requestId, horseId: state.horse, bet: state.bets[state.betIndex] };
    sessionValue(state.pending);
  }
  cabinet.dataset.phase = 'submitting';
  message('Confirmando apuesta…');
  try {
    const receipt = await api('/api/spin', {
      method: 'POST', body: state.pending, signal: AbortSignal.timeout(15000),
    });
    playRace(receipt);
  } catch (error) {
    if (error.status >= 400 && error.status < 500) {
      state.pending = null;
      sessionValue(null);
      if (error.status === 402) {
        const player = await api('/api/me').catch(() => null);
        if (player?.id === state.player.id) state.player = player;
      }
      cabinet.dataset.phase = 'ready';
      message('Apuesta rechazada', error.message);
    } else {
      cabinet.dataset.phase = 'retry';
      message('No se pudo confirmar la carrera', error.status === 503 ? error.message : 'Consulta de nuevo esta apuesta.');
    }
  }
}

async function init() {
  await initPicture();
  state.player = await api('/api/me');
  const info = await api(`/api/games/${gameId}`);
  state.bets = info.bets;
  state.payouts = info.payouts;
  state.betIndex = Math.max(0, state.bets.indexOf(1));
  if (state.player) {
    state.pending = sessionValue();
    if (state.pending?.gameId === gameId && info.payouts[state.pending.horseId - 1]) {
      state.horse = state.pending.horseId;
      if (state.bets.includes(state.pending.bet)) state.betIndex = state.bets.indexOf(state.pending.bet);
      await submit(true);
      return;
    }
    state.pending = null;
  }
  selectAgain();
}

init().catch(error => {
  cabinet.dataset.phase = 'error';
  if (view) message('No se pudo abrir el juego', error.message);
  else $('loading').textContent = 'No se pudo iniciar el gabinete de Recta Final.';
});
