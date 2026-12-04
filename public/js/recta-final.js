import { Application, ImageSource, Texture, VideoSource } from 'pixi.js';
import 'pixi.js/accessibility';
import { api } from './api.js';
import { createRaceCabinet } from './recta-final-view.js';
import { bindLobbyKey } from './game-keyboard.js';

const $ = id => document.getElementById(id);
const cabinet = $('cabinet');
const print = new Intl.NumberFormat('es', { maximumFractionDigits: 4 });
const amount = value => print.format(value);
const short = n => String(n).slice(-6);
let app, view, player, snapshot, offset = 0, quotes = new Map(), chip;
let page = 'board', sound = false, status = '', busy = false, refreshing = false;
let history = [], selection = null, index = 0;
let video, texture, mediaKey, resume, watchedRace, endedProgram, suppressAuto;
let observingSince, announcedThrough = -Infinity, outcomeTimeout;

function entrantNames() {
  const names = ['Relámpago', 'Brisa', 'Azabache', 'Canela', 'Vértigo', 'Centella', 'Cometa', 'Trueno'];
  const key = 'recta-final:participantes';
  try {
    const previous = JSON.parse(sessionStorage.getItem(key));
    if (previous?.length === names.length && names.every(name => previous.includes(name))) return previous;
  } catch { /* Rendering does not depend on storage. */ }
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  try { sessionStorage.setItem(key, JSON.stringify(names)); } catch { /* Keep the current names. */ }
  return names;
}

const horseNames = entrantNames();

const now = () => Date.now() + offset;
const resultFor = race => race && ({ ...race, win: race.ticket?.win ?? race.win ?? 0 });
const activeRace = () => page === 'video' ? selection ?? watchedRace ?? snapshot?.current : snapshot?.current;
const finished = (race = snapshot?.current) => race && (endedProgram === race.program
  || ((!video || watchedRace?.program !== race.program) && now() >= race.endsAt));
const editable = () => snapshot && now() < snapshot.closesAt && !busy;
const total = tickets => tickets.reduce((sum, ticket) => sum + ticket.units, 0) / 10000;
const boardReady = () => editable() && snapshot.enabled && Boolean(chip);

function note(value) {
  status = value;
  if ($('status').textContent !== value) $('status').textContent = value;
}

function announceOutcome() {
  if (!snapshot) return;
  const liveRace = watchedRace ?? snapshot.current;
  if (video && !finished(liveRace)) return;
  const current = liveRace?.ticket ? resultFor(liveRace) : null;
  const result = [current, ...snapshot.recent].find(race =>
    race && finished(race) && race.program > announcedThrough
    && race.endsAt >= observingSince - 10000 && Number.isFinite(race.win));
  if (!result) return;
  announcedThrough = result.program;

  const card = $('race-outcome');
  const won = result.win > 0;
  const title = won ? '¡Boleto premiado!' : 'Apuesta perdida';
  const prize = won ? `Premio: ${amount(result.win)} créditos` : '';
  const race = `Ronda ${short(result.program)} · Llegada ${result.winner} → ${result.place}`;
  $('outcome-title').textContent = title;
  $('outcome-prize').textContent = prize;
  $('outcome-prize').hidden = !won;
  $('outcome-race').textContent = race;
  card.dataset.outcome = won ? 'win' : 'loss';
  card.hidden = false;
  // Restart the same entrance even when two successive tickets share an outcome.
  card.getAnimations({ subtree: true }).forEach(animation => {
    animation.currentTime = 0;
    animation.play();
  });
  $('outcome-announcement').textContent = [title, prize, race].filter(Boolean).join('. ');
  clearTimeout(outcomeTimeout);
  outcomeTimeout = setTimeout(() => {
    if (!card.contains(document.activeElement)) card.hidden = true;
  }, 10000);
}

function render() {
  announceOutcome();
  const current = snapshot?.current;
  const race = activeRace();
  const result = page === 'receipt' || page === 'results' ? resultFor(selection)
    : page === 'video' && (selection || finished(race)) ? resultFor(race) : null;
  const tickets = snapshot?.tickets ?? [];
  const visibleTickets = ['video', 'receipt', 'results'].includes(page)
    ? (selection ?? race)?.ticket?.result.tickets ?? [] : tickets;
  const recent = snapshot?.recent.filter(arrival => finished(arrival)) ?? [];
  const marked = new Map();
  for (const { first, second, units } of visibleTickets) {
    const key = `${first}:${second}`;
    marked.set(key, (marked.get(key) ?? 0) + units / 10000);
  }
  const shownBalance = snapshot?.balance - total(tickets) - (finished() ? 0 : current?.ticket?.win ?? 0);
  const visibleStatus = status || (result
    ? `Ronda ${short(result.program)}  ·  Llegada ${result.winner} → ${result.place}${result.multiplier > 1 ? `  ·  BONO ×${result.multiplier}` : ''}`
    : page === 'video' ? 'En carrera' : snapshot ? '' : 'Abre una sesión para apostar');
  cabinet.dataset.phase = !snapshot ? 'ready' : result ? 'result' : page === 'video' ? 'running' : 'open';
  cabinet.dataset.page = page;
  $('detail').textContent = result ? `Ronda ${short(result.program)}. Premio ${amount(result.win)}` : '';
  $('balance').textContent = Number.isFinite(shownBalance) ? amount(shownBalance) : '—';
  $('podium').hidden = !result;
  if (result) for (const position of ['winner', 'place', 'show']) $(position).textContent = `#${result[position]}`;
  const receiptTickets = selection?.ticket?.result.tickets ?? [];
  const receiptRows = selection ? [
    { text: `Ganador #${selection.winner}  ·  Segundo #${selection.place}${selection.multiplier > 1 ? `  ·  Bono ×${selection.multiplier}` : ''}` },
    { text: selection.ticket ? `Apuesta ${amount(selection.ticket.bet)}  ·  Premio ${amount(selection.ticket.win)}` : 'Sin apuestas en esta ronda' },
    { text: 'Ver cuotas ganadoras', action: () => showPage('results') },
    ...receiptTickets.map(t => ({
      text: `${t.first === t.second ? 'Ganador ' + t.first : 'Exacta ' + t.first + ' → ' + t.second}  ·  Ficha ${amount(t.units / 10000)}  ·  Pago ${amount(t.paid / 10000)}`,
    })),
  ] : [];
  const rows = page === 'receipt' ? receiptRows : history;
  view.update({
    snapshot: snapshot && { ...snapshot, recent },
    ready: page === 'board' && boardReady(), status: visibleStatus, chip, quotes, page, result, ticketTotal: total(visibleTickets), horseNames,
    lastTicket: tickets.at(-1),
    balance: snapshot?.balance, now, shownBalance, marked, sound, receipt: selection, resume: Boolean(resume),
    prev: index > 0 ? () => { index -= 5; render(); } : null,
    next: index + 5 < rows.length ? () => { index += 5; render(); } : null,
    receiptRows: receiptRows.slice(index, index + 5),
    recentRows: recent.map(race => ({
      text: `${short(race.program)}  ·  ${race.winner} → ${race.place}${race.multiplier > 1 ? `  ·  Bono ×${race.multiplier}` : ''}`,
      action: async () => {
        await getHistory();
        inspect({ ...race, ticket: history.find(t => t.program === race.program) });
      },
    })),
    historyRows: history.slice(index, index + 5).map(ticket => ({
      text: `${short(ticket.program)}  ·  ${ticket.result.winner} → ${ticket.result.place}  ·  Premio ${amount(ticket.win)}`,
      action: () => inspect({ ...ticket.result, program: ticket.program, ticket }),
    })),
    actions: {
      add: (first, second) => change([...snapshot.tickets, { first, second, units: Math.round(chip * 10000) }], 'Ficha colocada'),
      undo: page === 'board' && editable() && tickets.length ? () => change(tickets.slice(0, -1), 'Última ficha retirada') : null,
      clear: page === 'board' && editable() && tickets.length ? () => change([], 'Boleto vacío') : null,
      chip: value => { chip = value; note(`Ficha de ${amount(value)} créditos`); render(); },
      lobby: leave, help: () => showPage(page === 'help' ? 'board' : 'help'),
      sound: () => { sound = !sound; if (video) video.muted = !sound; render(); },
      video: page === 'video' ? () => {
        suppressAuto = race?.program;
        if (!selection && finished(race)) selection = race;
        showPage(selection ? 'receipt' : 'board');
      } : ['receipt', 'results'].includes(page) || current ? () => showPage('video') : null,
      resume: () => resume?.(),
      board: () => { selection = null; showPage('board'); },
      recent: async race => {
        await getHistory();
        inspect({ ...race, ticket: history.find(t => t.program === race.program) });
      },
      history: async () => { await getHistory(); selection = null; showPage('history'); },
      arrivals: () => { selection = null; showPage('arrivals'); },
    },
  });
}

function inspect(race) {
  selection = race;
  showPage('receipt');
}

function showPage(next) {
  page = next;
  if (next !== 'video') watchedRace = null;
  if (next === 'board') selection = null;
  index = 0;
  note('');
  syncMedia();
  render();
}

async function getHistory() {
  if (!player) return;
  try { history = await api('/api/recta-final/history'); }
  catch (error) { note(error.message); render(); }
}

function apply(next) {
  offset = next.now - Date.now();
  const previous = snapshot;
  const changedRace = previous?.program !== next.program;
  snapshot = next;
  observingSince ??= next.now;
  if (!next.chips.includes(chip)) chip = next.chips.includes(1) ? 1 : next.chips[0];
  if (changedRace) {
    if (!video || finished(watchedRace)) {
      if (page === 'video' && !selection) page = 'board';
      watchedRace = null;
      note('');
    }
  }
  if (changedRace && next.current.ticket && !finished() && page === 'board' && suppressAuto !== next.current.program) page = 'video';
  syncMedia();
  const changed = !previous || changedRace || previous.recent[0]?.program !== next.recent[0]?.program || previous.revision !== next.revision
    || previous.balance !== next.balance || previous.enabled !== next.enabled
    || String(previous.chips) !== String(next.chips);
  if (changed) render();
}

async function refresh() {
  if (!player || refreshing || busy) return;
  refreshing = true;
  try {
    const next = await api('/api/recta-final/program');
    if (!busy && (!snapshot || next.now >= snapshot.now)) apply(next);
  } catch (error) {
    note(error.message);
    render();
  } finally {
    refreshing = false;
  }
}

async function change(tickets, message) {
  if (!editable()) return false;
  busy = true;
  render();
  try {
    const next = await api('/api/recta-final/ticket', { method: 'POST', body: {
      program: snapshot.program, revision: snapshot.revision, tickets,
    }, signal: AbortSignal.timeout(8000) });
    apply(next);
    note(message);
    return true;
  } catch (error) {
    note(error.message);
    return false;
  } finally {
    busy = false;
    render();
    refresh();
  }
}

async function leave() {
  if (busy) return;
  if (editable() && snapshot.tickets.length) {
    if (!window.confirm('¿Cancelar las fichas de la ronda abierta y volver al lobby?')) return;
    if (!await change([], 'Boleto cancelado')) return;
  }
  location.assign(player?.sessionId ? '/terminal' : '/');
}

function clearMedia() {
  resume = null;
  view.media(null);
  if (video) {
    if (texture) texture.source.autoUpdate = false;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video = null;
    app.stop();
  }
  texture?.destroy(true);
  texture = null;
}

function syncMedia() {
  const race = activeRace();
  const showMedia = page === 'video' && race;
  const photo = showMedia && (selection || finished(race));
  const key = showMedia ? `${race.program}:${photo ? 'photo' : 'movie'}` : null;
  if (key === mediaKey) return;
  const keepFrame = photo && mediaKey === `${race.program}:movie` && video?.ended && texture;
  mediaKey = key;
  if (!keepFrame) clearMedia();
  if (!showMedia) return;
  if (photo) {
    const still = new Image();
    still.onload = () => {
      if (key !== mediaKey) return;
      if (keepFrame) clearMedia();
      texture = new Texture({ source: new ImageSource({ resource: still }) });
      view.media(texture);
    };
    still.onerror = () => { if (key === mediaKey) { note('Foto de llegada no disponible'); render(); } };
    still.src = `/assets/recta-final/${race.raceId}.webp`;
    return;
  }
  const active = document.createElement('video');
  active.playsInline = true;
  active.muted = !sound;
  active.preload = 'auto';
  watchedRace = race;
  video = active;
  const position = Math.max(0, (now() - snapshot.openedAt) / 1000);
  const failure = () => {
    if (video !== active) return;
    clearMedia();
    note('Video no disponible. El resultado se mostrará al final.');
    syncMedia();
    render();
  };
  active.addEventListener('loadedmetadata', () => {
    if (video !== active) return;
    active.currentTime = Math.min(position, Math.max(0, active.duration - .1));
  }, { once: true });
  active.addEventListener('playing', () => {
    if (video !== active) return;
    resume = null;
    if (!texture) {
      const source = new VideoSource({ resource: active, autoLoad: false, autoPlay: false,
        width: active.videoWidth, height: active.videoHeight });
      texture = new Texture({ source });
      view.media(texture);
      app.start();
      source.load().catch(failure);
    }
    note('En carrera');
    render();
  });
  active.addEventListener('error', failure, { once: true });
  active.addEventListener('ended', () => {
    if (video === active) {
      endedProgram = race.program;
      note('');
      syncMedia();
      render();
    }
  }, { once: true });
  const play = async () => {
    try { await active.play(); }
    catch (error) {
      if (video !== active) return;
      if (error.name !== 'NotAllowedError') return failure();
      resume = play;
      note('Pulsa Reproducir para ver la carrera');
      render();
    }
  };
  active.src = `/video/recta-final/${race.raceId}.mp4`;
  play();
}

async function init() {
  app = new Application();
  await app.init({
    background: '#08132c', preference: ['webgl', 'canvas'], autoDensity: true, antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    accessibilityOptions: { enabledByDefault: true, deactivateOnMouseMove: false },
  });
  app.stop();
  cabinet.prepend(app.canvas);
  view = createRaceCabinet(app);
  $('outcome-dismiss').addEventListener('click', () => {
    clearTimeout(outcomeTimeout);
    $('race-outcome').hidden = true;
  });
  const resize = () => {
    app.renderer.resize(cabinet.clientWidth, cabinet.clientHeight);
    view.resize();
  };
  new ResizeObserver(resize).observe(cabinet);
  resize();
  $('loading').hidden = true;
  render();
  player = await api('/api/me');
  const info = await api('/api/games/recta-final');
  quotes = new Map(info.quotes.map(({ first, second, payout }) => [`${first}:${second}`, payout]));
  if (!player) return render();
  await refresh();
  let resultWasVisible = Boolean(finished(activeRace()));
  setInterval(() => {
    const resultVisible = Boolean(finished(activeRace()));
    if (resultVisible !== resultWasVisible
      || (snapshot && now() >= snapshot.closesAt && cabinet.dataset.phase === 'open')) {
      resultWasVisible = resultVisible;
      if (resultWasVisible && status === 'En carrera') note('');
      syncMedia();
      render();
    }
    view.tick();
    refresh();
  }, 800);
}

bindLobbyKey(() => {
  if (!$('race-outcome').hidden) $('outcome-dismiss').click();
  else if (page !== 'board') showPage('board');
  else leave();
});
init().catch(error => {
  if (view) { note(error.message); render(); }
  else $('loading').textContent = 'No se pudo iniciar el gabinete de Recta Final.';
});
