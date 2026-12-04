import { api, el, money } from './api.js';
import { RaceTrack } from './race-track.js';
import { silkEmblem } from './racing-silks.js';
import { Sound } from './sound.js';
import { soundButton } from './skin-common.js';
import { bindLobbyKey } from './game-keyboard.js';
const $ = s => document.querySelector(s), ID = 'hipodromo-royale';
const state = { card: null, selected: null, me: null, busy: false, result: null, stake: 1, betType: 'win', order: '' };
const betTypes = { win: 'Ganador', place: 'Place', show: 'Show' };
const compact = matchMedia('(max-width: 820px) and (orientation: portrait), (max-width: 439px)');
const betButtons = [...document.querySelectorAll('[data-bet-type]')];
const broadcast = $('.broadcast');
const cameras = [...document.querySelectorAll('[data-camera]')];
const paddock = $('#paddock');
let camera = 'auto';
function showPaddock() {
  broadcast.toggleAttribute('data-paddock', !state.result && camera === 'auto');
}
const pendingKey = 'royale-race-pending', lastKey = 'royale-race-last';
const storage = { get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} }, remove(k) { try { sessionStorage.removeItem(k); } catch {} } };
try { Sound.on = localStorage.getItem('racing-sound') === '1'; } catch { Sound.on = false; }
let closePhoto;
const track = new RaceTrack($('#track'), ids => {
  const key = ids.join() + '|' + state.selected + '|' + !!state.result;
  if (key === state.order || !state.card) return;
  state.order = key;
  $('#runningOrder').replaceChildren(
    el('span', { class: 'order-label' }, state.result ? 'Posiciones' : 'Dorsales'),
    ...ids.map(id => {
      const horse = state.card.horses.find(h => h.id === id);
      return el('span', { class: 'order-runner', title: horse.name },
        el('img', { class: 'order-silks', src: silkEmblem(horse), alt: '' }), number(horse));
    }),
  );
});
function number(h) {
  const n = el('span', { class: `runner-number${h.id === state.selected ? ' selected' : ''}`, 'aria-label': `Dorsal ${h.id}` }, h.id);
  n.style.setProperty('--horse-color', h.color); return n;
}
function balance() { $('#balance').textContent = state.me ? money(state.me.balance) : '—'; $('#mode').textContent = state.me ? state.me.demo ? 'DEMO' : state.me.username : 'INVITADO'; }
function status(message = '') {
  $('#ticketStatus').textContent = message;
  const resultStatus = $('.result-status');
  if (resultStatus) resultStatus.textContent = message;
}
function oddsCents(horse, type = state.betType) {
  return horse.markets?.[type].oddsCents ?? horse.oddsCents;
}
function showPanel(panel) {
  $('.broadcast').dataset.panel = panel;
  $('#showHorses').setAttribute('aria-pressed', String(panel === 'horses'));
  $('#showTicket').setAttribute('aria-pressed', String(panel === 'ticket'));
}
function controls() {
  const expired = !state.card || Date.now() > state.card.expiresAt;
  const uncertain = !!storage.get(pendingKey);
  const locked = state.busy || uncertain || !!state.result;
  const bets = state.card?.bets ?? [];
  const index = bets.indexOf(state.stake);
  $('#demo').hidden = !!state.me; $('#login').hidden = !!state.me;
  $('#bet').disabled = !state.me || locked || !state.selected || expired || index < 0 || state.stake > state.me.balance;
  $('#stakeWarning').hidden = !state.me || index < 0 || state.stake <= state.me.balance;
  $('#stakeDown').disabled = locked || index <= 0;
  $('#stakeUp').disabled = locked || index < 0 || index >= bets.length - 1;
  $('#refresh').disabled = state.busy || uncertain; $('#demo').disabled = state.busy;
  $('#raceMenus').hidden = !!state.result;
  broadcast.classList.toggle('showing-result', !!state.result);
  showPaddock();
  betButtons.forEach(b => b.disabled = locked || !state.card);
  document.querySelectorAll('.pick-horse').forEach(b => b.disabled = locked);
}
function ticket() {
  const h = state.card?.horses.find(h => h.id === state.selected);
  $('#selection').replaceChildren(...(h ? [number(h), el('strong', {}, h.name)] : ['Elige un caballo']));
  $('#stake').textContent = state.stake == null ? '—' : money(state.stake);
  const odds = h ? oddsCents(h) : null;
  const units = odds && state.stake != null ? Math.floor(Math.round(state.stake * 10000) * odds / 100) : null;
  $('#ticketOdds').textContent = odds == null ? '—' : `×${(odds / 100).toFixed(2)}`;
  $('#potential').textContent = units == null ? '—' : money(units / 10000);
  $('#profit').textContent = units == null ? '—' : money(units / 10000 - state.stake);
  betButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.betType === state.betType)));
  for (const horse of state.card?.horses ?? []) {
    const row = $(`.horse[data-id="${horse.id}"]`);
    const selected = horse.id === state.selected;
    row.classList.toggle('chosen', selected);
    row.querySelector('.pick-horse').setAttribute('aria-pressed', String(selected));
    row.querySelector('.odds').textContent = (oddsCents(horse) / 100).toFixed(2);
  }
  controls();
}
function choose(id) {
  if (state.busy || state.result || storage.get(pendingKey)) return;
  state.selected = id; status(); showPanel('ticket');
  track.choose(id); ticket();
  if (compact.matches) $('#showTicket').focus();
}
function showHorseDetails(h) {
  const traits = el('div', { class: 'traits' });
  for (const [label, key] of [['Velocidad', 'speed'], ['Resistencia', 'stamina'], ['Salida', 'start'], ['Jinete', 'jockey'], ['Forma del día', 'form'], ['Adaptación', 'adaptation']]) {
    traits.append(el('div', { class: 'trait' }, el('span', {}, label, el('span', {}, `${h[key]}/100`)), el('meter', { min: 0, max: 100, value: h[key], 'aria-label': `${label}: ${h[key]} de 100` })));
  }
  $('#horseDetailsTitle').textContent = h.name;
  const probability = h.markets?.[state.betType].probability ?? h.probability;
  $('#horseDetailsBody').replaceChildren(traits,
    el('p', { class: 'preference' }, `Probabilidad · ${betTypes[state.betType]}: ${(probability * 100).toLocaleString('es', { maximumFractionDigits: 1 })} %`),
    el('p', { class: 'preference' }, `Prefiere ${h.distance.toLocaleString('es')} m y pista ${['seca', 'húmeda', 'pesada'][h.ground]}. Valoración de hoy: ${h.rating}.`));
  $('#horseDetails').showModal();
}
function program() {
  $('#conditions').textContent = `${state.card.distance.toLocaleString('es')} m · Pista ${state.card.surface.toLowerCase()}`;
  $('#horses').replaceChildren(...state.card.horses.map(h => {
    const pick = el('button', { class: 'pick-horse', type: 'button', 'aria-label': `Elegir ${h.name}`, onclick: () => choose(h.id) },
      number(h), el('span', { class: 'horse-name' }, h.name), el('strong', { class: 'odds' }));
    const details = el('button', { class: 'details-btn', type: 'button', 'aria-label': `Ver ficha de ${h.name}`, 'aria-haspopup': 'dialog', onclick: () => showHorseDetails(h) }, 'i');
    return el('article', { class: 'horse', 'data-id': h.id }, pick, details);
  }));
  if (!state.card.bets.includes(state.stake)) state.stake = state.card.bets.includes(1) ? 1 : (state.card.bets[0] ?? null);
  state.order = ''; track.setCard(state.card); track.choose(state.selected); ticket();
}
async function newCard() {
  if (state.busy || storage.get(pendingKey)) return;
  state.busy = true; controls(); status('Cargando el programa…');
  try {
    const card = await api('/api/racing/card'); state.card = card; state.selected = null; state.result = null;
    storage.remove(lastKey); $('#result').hidden = true; $('#raceState').textContent = 'Elige tu caballo'; $('#progress').style.width = '0%'; $('#distanceLeft').textContent = 'Esperando tu apuesta';
    showPanel('horses'); program(); status();
  } catch (e) { status(e.message); }
  finally { state.busy = false; controls(); updateExpiry(); }
}
function setSound() {
  const button = $('#sound');
  soundButton(Sound.on, button);
  button.title = Sound.on ? 'Silenciar sonido' : 'Activar sonido';
}
async function showPhotoFinish(result, { still = false, focus = false } = {}) {
  const photo = $('#photoFinish'), podium = $('#photoPodium'), skip = $('#skip');
  const leaders = result.order.slice(0, 3).map(id => ({
    horse: result.card.horses.find(h => h.id === id),
    time: result.runners.find(runner => runner.id === id).finishMs,
  }));
  function reveal(horse, rank) {
    podium.append(el('li', { class: 'photo-place' }, el('span', { class: 'photo-rank' }, `${rank + 1}.º`),
      el('img', { class: 'photo-silks', src: silkEmblem(horse), alt: '' }),
      number(horse), el('strong', { class: 'photo-name' }, horse.name)));
  }

  podium.replaceChildren();
  broadcast.dataset.photoFinish = '';
  photo.hidden = false;
  cameras.forEach(button => button.disabled = true);
  skip.textContent = 'Ver resultado';
  skip.hidden = false;
  if (focus) skip.focus();

  try {
    let frame;
    await new Promise(resolve => {
      closePhoto = () => { cancelAnimationFrame(frame); resolve(); };
      if (still) {
        const last = leaders.at(-1);
        track.photoFrame(last.time, last.horse.id);
        leaders.forEach(({ horse }, rank) => reveal(horse, rank));
        return;
      }
      let rank = 0, start = performance.now();
      let from = Math.max(0, leaders[0].time - 1800);
      const lastCrossing = Math.max(...result.runners.map(runner => runner.finishMs));
      // After the nose crosses, allow four track units for the body and tail to clear the stripe.
      const runoutEnd = lastCrossing + lastCrossing * (4 / 160);
      const runoutDuration = Math.max(1700, runoutEnd - leaders.at(-1).time);
      track.photoFrame(from);
      function runout(now) {
        const progress = Math.min(1, Math.max(0, (now - start) / runoutDuration));
        track.photoFrame(from + (runoutEnd - from) * progress);
        if (progress === 1) {
          frame = requestAnimationFrame(closePhoto);
        } else {
          frame = requestAnimationFrame(runout);
        }
      }
      function tick(now) {
        const { horse, time } = leaders[rank];
        const travel = rank === 0 ? 850 : 560;
        const progress = Math.min(1, Math.max(0, (now - start) / travel));
        if (progress < 1) {
          track.photoFrame(from + (time - from) * progress);
        } else {
          if (podium.childElementCount === rank) {
            track.photoFrame(time, horse.id);
            reveal(horse, rank);
          }
          const last = rank === leaders.length - 1;
          if (now - start >= travel + (last ? 1150 : 460)) {
            from = time;
            start = now;
            if (last) {
              frame = requestAnimationFrame(runout);
              return;
            }
            rank++;
          }
        }
        frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    });
  } finally {
    closePhoto = undefined;
    track.finish();
    delete broadcast.dataset.photoFinish;
    photo.hidden = true;
    skip.hidden = true;
    skip.textContent = 'Ver llegada';
    cameras.forEach(button => button.disabled = false);
  }
}
async function present(receipt, animate = true) {
  const result = receipt.result;
  state.busy = true; state.result = receipt; state.card = { ...result.card, bets: [receipt.bet], expiresAt: 0 };
  state.selected = result.selected; state.stake = receipt.bet; state.betType = result.betType ?? 'win';
  state.me.balance = receipt.balance; balance(); program();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#result').hidden = true;
  if (animate && !reduced) {
    $('#raceState').textContent = 'APUESTA REGISTRADA';
    for (let n = 3; n > 0; n--) { $('#countdown').hidden = false; $('#countdown').textContent = n; await new Promise(r => setTimeout(r, 600)); }
  }
  $('#countdown').hidden = true; $('#raceState').textContent = 'EN CARRERA'; $('#skip').hidden = !animate || reduced;
  if (Sound.on && animate) { Sound.init(); Sound.tone(440, .3, { type: 'triangle', vol: .035 }); Sound.tone(659.25, .4, { at: .12, vol: .025 }); }
  await track.play(result, { reduced: !animate || reduced, onProgress: p => { $('#progress').style.width = `${p * 100}%`; $('#distanceLeft').textContent = p >= 1 ? 'LLEGADA OFICIAL' : `${Math.ceil(result.card.distance * (1 - p))} m POR RECORRER`; } });
  if (animate && !reduced) {
    $('#raceState').textContent = 'REPETICIÓN DE META';
    await showPhotoFinish(result);
  } else track.finish();
  $('#progress').style.width = '100%'; $('#distanceLeft').textContent = 'LLEGADA OFICIAL'; $('#skip').hidden = true; $('#raceState').textContent = 'LLEGADA OFICIAL';
  state.busy = false; showResult(receipt); controls(); status();
}
function showResult(receipt) {
  const r = receipt.result, winner = r.card.horses.find(h => h.id === r.order[0]), chosen = r.card.horses.find(h => h.id === r.selected), place = r.order.indexOf(r.selected) + 1;
  const box = $('#result'), verification = el('p', { class: 'verification', role: 'status' });
  const betType = r.betType ?? 'win';
  const finishOrder = el('ol', { class: 'finish-order', role: 'list', 'aria-labelledby': 'finishOrderTitle' }, ...r.order.map((id, i) => {
    const horse = r.card.horses.find(h => h.id === id);
    return el('li', { class: 'finish-place', title: horse.name, 'aria-label': `${i + 1}.º, ${horse.name}, dorsal ${id}` },
      el('strong', { class: 'finish-rank' }, `${i + 1}.º`),
      el('img', { class: 'finish-silks', src: silkEmblem(horse), alt: '' }),
      number(horse));
  }));
  box.replaceChildren(el('div', { class: 'result-top' }, el('div', {}, el('p', { class: 'eyebrow' }, receipt.win > 0 ? 'Apuesta acertada' : 'Resultado oficial'), el('h2', {}, `${winner.name}, primer lugar`)), el('div', {}, el('span', { class: 'eyebrow' }, 'Retorno total'), el('strong', { class: 'result-return' }, money(receipt.win)))),
    el('h3', { class: 'finish-order-title', id: 'finishOrderTitle' }, 'Clasificación final'), finishOrder,
    el('p', {}, `${betTypes[betType]} · ${chosen.name} terminó ${place}.º · Apuesta ${money(receipt.bet)} · Cuota ×${(oddsCents(chosen, betType) / 100).toFixed(2)} · Ganancia neta ${money(receipt.win - receipt.bet)}`), el('div', { class: 'result-actions' }, el('button', { type: 'button', onclick: newCard }, 'Preparar otra carrera →'), el('button', { type: 'button', class: 'verify', onclick: async e => {
    const button = e.currentTarget; button.disabled = true;
    try { const v = await api(`/api/rounds/${receipt.roundId}/verify`); verification.textContent = v.ok ? `Verificada · ${receipt.roundId} · Resultado y premio idénticos al registro.` : 'La verificación detectó una diferencia.'; }
    catch (error) { verification.textContent = error.message; } finally { button.disabled = false; }
  } }, 'Verificar carrera')), verification, el('p', { class: 'result-status', role: 'status' }));
  const replay = el('button', { type: 'button', class: 'verify', onclick: () => { if (!state.busy) present(receipt, true).catch(e => { state.busy = false; status(e.message); controls(); }); } }, 'Ver repetición');
  const photoReplay = el('button', { type: 'button', class: 'verify', onclick: async () => {
    if (state.busy) return;
    state.busy = true;
    box.hidden = true;
    $('#raceState').textContent = 'REPETICIÓN DE META';
    try {
      await showPhotoFinish(r, { still: matchMedia('(prefers-reduced-motion: reduce)').matches, focus: true });
    } catch (error) { status(error.message); }
    finally {
      state.busy = false;
      $('#raceState').textContent = 'LLEGADA OFICIAL';
      box.hidden = false;
      photoReplay.focus();
    }
  } }, 'Ver foto finish');
  box.querySelector('.result-actions').append(photoReplay, replay);
  box.hidden = false;
  box.querySelector('.result-actions button').focus();
}
async function submit(payload, recovered = false) {
  if (state.busy && !recovered) return;
  state.busy = true; controls(); status(recovered ? 'Recuperando tu apuesta…' : 'Registrando tu apuesta…');
  storage.set(pendingKey, { ...payload, playerId: state.me.id });
  try {
    let receipt;
    try { receipt = await api('/api/racing/bet', { method: 'POST', body: payload }); }
    catch (e) {
      // Same token retries are idempotent, including after a lost HTTP response.
      if (!e.status || e.status >= 500) receipt = await api('/api/racing/bet', { method: 'POST', body: payload });
      else throw e;
    }
    storage.remove(pendingKey); storage.set(lastKey, { roundId: receipt.roundId, playerId: state.me.id });
    await present(receipt, !recovered);
  } catch (e) {
    if (e.status && e.status < 500) storage.remove(pendingKey);
    status(e.message + ((!e.status || e.status >= 500) ? ' Recarga para recuperar la apuesta sin duplicar el cargo.' : ''));
    try { state.me = await api('/api/me'); balance(); } catch {}
    state.busy = false; controls();
    // An uncertain request stays blocked until recovered with that same token.
    if (storage.get(pendingKey)) { $('#bet').disabled = true; $('#refresh').disabled = true; }
  }
}
$('#bet').addEventListener('click', () => {
  submit({ token: state.card.token, horseId: state.selected, bet: state.stake, betType: state.betType });
});
function adjustStake(direction) {
  const { bets } = state.card;
  state.stake = bets[bets.indexOf(state.stake) + direction];
  ticket();
}
$('#stakeDown').addEventListener('click', () => adjustStake(-1));
$('#stakeUp').addEventListener('click', () => adjustStake(1));
betButtons.forEach(button => button.addEventListener('click', () => {
  state.betType = button.dataset.betType;
  ticket();
}));
$('#showHorses').addEventListener('click', () => showPanel('horses'));
$('#showTicket').addEventListener('click', () => showPanel('ticket'));
$('#refresh').addEventListener('click', newCard);
$('#skip').addEventListener('click', () => closePhoto ? closePhoto() : track.finish());
cameras.forEach(button => button.addEventListener('click', () => {
  camera = button.dataset.camera;
  track.setCamera(camera);
  showPaddock();
  cameras.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
}));
$('#cinema').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('.broadcast').requestFullscreen(); }
  catch { $('.broadcast').classList.toggle('cinema-expanded'); }
});
$('#sound').addEventListener('click', () => { Sound.on = !Sound.on; Sound.init(); try { localStorage.setItem('racing-sound', Sound.on ? '1' : '0'); } catch {} setSound(); });
$('#demo').addEventListener('click', async () => { if (state.busy) return; state.busy = true; controls(); try { state.me = await api('/api/auth/demo', { method: 'POST', body: {} }); balance(); status(); } catch (e) { status(e.message); } finally { state.busy = false; controls(); } });
$('#rulesBtn').addEventListener('click', () => $('#rules').showModal());
$('#historyBtn').addEventListener('click', async () => {
  $('#history').showModal(); const box = $('#historyList'); box.textContent = 'Cargando tus carreras…';
  if (!state.me) { box.textContent = 'Entra con tu cuenta o juega en demo para ver tus carreras.'; return; }
  try {
    const rows = await api(`/api/history?game=${ID}`); box.replaceChildren();
    if (!rows.length) box.textContent = 'Todavía no has disputado una carrera.';
    for (const row of rows) box.append(el('div', { class: 'history-row' }, el('div', {}, row.roundId, el('small', {}, `Apuesta ${money(row.bet)} · Retorno ${money(row.win)}`)), el('button', { disabled: state.busy, onclick: async e => { if (state.busy) return; const button = e.currentTarget; button.disabled = true; try { const receipt = await api(`/api/racing/rounds/${row.roundId}`); $('#history').close(); await present(receipt, false); } catch (error) { box.append(el('p', {}, error.message)); } finally { button.disabled = false; } } }, 'Ver resultado')));
  } catch (e) { box.textContent = e.message; }
});
function updateExpiry() {
  if (state.card && !state.result && !state.busy) {
    const left = Math.max(0, Math.ceil((state.card.expiresAt - Date.now()) / 1000));
    $('#expiry').textContent = left ? `Cuotas válidas · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Cuotas vencidas · Cambia la carrera';
    controls();
  }
}
setInterval(updateExpiry, 1000);
async function init() {
  setSound(); state.me = await api('/api/me'); balance();
  const pending = storage.get(pendingKey), last = storage.get(lastKey);
  if (pending && state.me && pending.playerId === state.me.id) {
    showPanel('ticket'); await submit(pending, true);
    if (!state.result && !storage.get(pendingKey)) await newCard();
    return;
  }
  if (pending) storage.remove(pendingKey);
  if (last && state.me && last.playerId === state.me.id) {
    try { const receipt = await api(`/api/racing/rounds/${last.roundId}`); await present(receipt, false); return; } catch { storage.remove(lastKey); }
  }
  await newCard();
}
bindLobbyKey();
init().catch(e => { status(e.message); $('#refresh').disabled = false; });
const paddockImage = '/assets/racing/royale-paddock.webp';
import('./racing-paddock.js')
  .then(({ mountPaddock }) => mountPaddock(paddock, paddockImage))
  .catch(() => { /* The same artwork is available as the CSS background. */ });
