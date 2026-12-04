import { api, el, money } from './api.js';
import { Sound } from './sound.js';
import { ZooWheel } from './zoo-wheel.js';
import { bindLobbyKey } from './game-keyboard.js';

const $ = selector => document.querySelector(selector);
const ID = 'fortunazoo';
const pendingKey = 'fortunazoo-pending';
const lastKey = 'fortunazoo-last';
const narrow = matchMedia('(max-width: 700px)');
const shortLandscape = matchMedia('(max-height: 520px) and (orientation: landscape)');
const compactPortrait = matchMedia('(max-width: 360px) and (max-height: 660px) and (orientation: portrait)');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const S = { info: null, me: null, stakes: new Map(), chip: 1, busy: true, view: 'betting', page: 0 };
let wheel;

const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('');
const storage = {
  get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {} },
  remove(key) { try { sessionStorage.removeItem(key); } catch {} },
};

try { Sound.on = localStorage.getItem('zoo-sound') === '1'; } catch { Sound.on = false; }

const animal = id => S.info.zoo.animals.find(a => a.id === Number(id));
const numberLabel = id => String(id).padStart(2, '0');
const totalUnits = () => [...S.stakes.values()].reduce((sum, units) => sum + units, 0);
const payout = units => Math.floor(units * 192 / 5) / 10000;
const locked = () => S.busy || !!storage.get(pendingKey);

function icon(a) {
  const index = a.id - 1;
  const local = index % 20;
  return el('span', {
    class: 'animal-icon',
    'aria-hidden': 'true',
    style: {
      backgroundImage: `url('/assets/zoo/animals-${index < 20 ? 'a' : 'b'}-v2.png')`,
      backgroundPosition: `${local % 5 * 25}% ${Math.floor(local / 5) * 100 / 3}%`,
    },
  });
}

function message(text = '') {
  $('#message').textContent = text;
}

function balance() {
  $('#balance').textContent = S.me ? money(S.me.balance) : '—';
  $('#mode').textContent = S.me ? S.me.demo ? 'DEMO' : S.me.username : 'INVITADO';
}

function focusCabinet(selector) {
  if (!$('dialog[open]')) $(selector).focus({ preventScroll: true });
}

function setView(view) {
  S.view = view;
  $('#bettingBoard').hidden = view !== 'betting';
  $('#wheelScene').hidden = view === 'betting';
}

function controls() {
  const blocked = locked();
  const total = totalUnits() / 10000;
  const betting = S.view === 'betting';
  $('#spin').hidden = !betting || (!!S.info && !S.me);
  $('#spin').disabled = blocked || !wheel?.disk || !S.me || !total || total < S.info.minBet || total > S.info.maxBet;
  $('#spin').textContent = S.busy && wheel?.disk ? 'Registrando…' : 'Girar ruleta';
  $('#demo').hidden = !betting || !S.info || !!S.me;
  $('#demo').disabled = blocked || !wheel?.disk;
  $('#login').hidden = $('#demo').hidden;
  $('#clear').disabled = blocked || !total;
  $('#ticketBtn').disabled = S.busy || !S.info;
  $('#historyBtn').disabled = blocked || !S.info;
  $('#edit').hidden = S.view !== 'result';
  $('#newBet').hidden = S.view !== 'result';
  $('#edit').disabled = $('#newBet').disabled = blocked;
  $('#skip').hidden = S.view !== 'spinning' || motion.matches;
  document.querySelectorAll('.animal-pick,.animal-minus,.chip,.remove-stake').forEach(button => {
    button.disabled = blocked || !betting;
  });
}

function renderBasket() {
  const basket = $('#basket');
  const rows = [...S.stakes].sort((a, b) => a[0] - b[0]);
  basket.replaceChildren(...rows.map(([id, units]) => {
    const a = animal(id);
    return el('div', { class: 'basket-item' }, icon(a),
      el('div', { class: 'basket-copy' }, el('strong', {}, `${numberLabel(id)} · ${a.name}`),
        el('small', {}, `Si sale ${money(payout(units))}`)),
      el('span', { class: 'basket-value' }, money(units / 10000)),
      S.view === 'betting' && el('button', {
        class: 'control remove-stake', 'aria-label': `Retirar apuesta de ${a.name}`,
        onclick: event => {
          if (locked()) return;
          const index = [...basket.children].indexOf(event.currentTarget.parentElement);
          S.stakes.delete(id);
          updateStakes();
          const next = basket.children[Math.min(index, basket.children.length - 1)]?.querySelector('button');
          (next || $('#ticket header button')).focus();
        },
      }, '×'));
  }));
  if (!rows.length) basket.append(el('p', {}, 'Añade una ficha a un animal para apostar.'));
  $('#total').textContent = $('#ticketTotal').textContent = money(totalUnits() / 10000);
}

function updateStakes() {
  document.querySelectorAll('.animal-cell').forEach(cell => {
    const units = S.stakes.get(Number(cell.dataset.id)) || 0;
    cell.classList.toggle('active', units > 0);
    cell.querySelector('.animal-pick').setAttribute('aria-pressed', String(units > 0));
    const badge = cell.querySelector('.animal-stake');
    badge.textContent = money(units / 10000);
    badge.hidden = !units;
    cell.querySelector('.animal-minus').hidden = !units;
    cell.querySelector('.animal-id').hidden = !!units;
  });
  renderBasket();
  controls();
}

function place(id, subtract = false) {
  if (locked()) return;
  const before = S.stakes.get(id) || 0;
  const step = Math.round(S.chip * 10000);
  const after = subtract ? Math.max(0, before - step) : before + step;
  if (totalUnits() - before + after > Math.round(S.info.maxBet * 10000)) {
    message(`El máximo por giro es ${money(S.info.maxBet)} créditos.`);
    return;
  }
  if (after) S.stakes.set(id, after);
  else S.stakes.delete(id);
  message();
  updateStakes();
  if (subtract && !after) focusCabinet(`.animal-cell[data-id="${id}"] .animal-pick`);
}

function paginate() {
  const grid = $('#animals');
  const layout = getComputedStyle(grid);
  const pageSize = Number(layout.getPropertyValue('--columns')) * Number(layout.getPropertyValue('--rows'));
  const cells = [...grid.children];
  const lastPage = Math.max(0, Math.ceil(cells.length / pageSize) - 1);
  S.page = Math.min(lastPage, Math.max(0, S.page));
  const start = S.page * pageSize;
  const end = Math.min(cells.length, start + pageSize);
  const active = document.activeElement.closest('.animal-cell');
  cells.forEach((cell, index) => { cell.hidden = index < start || index >= end; });
  $('#animalPages').hidden = lastPage === 0;
  $('#prevAnimals').disabled = S.page === 0;
  $('#nextAnimals').disabled = S.page === lastPage;
  $('#animalRange').textContent = `Animales ${numberLabel(start + 1)}–${end}`;
  if (active?.hidden) focusCabinet('#boardTitle');
}

function turnPage(direction) {
  S.page += direction;
  paginate();
  if (document.activeElement.disabled) {
    focusCabinet(direction > 0 ? '#prevAnimals' : '#nextAnimals');
  }
}

function renderBoard() {
  $('#animals').replaceChildren(...S.info.zoo.animals.map(a => el('div', { class: 'animal-cell', 'data-id': a.id },
    el('button', { class: 'animal-pick', type: 'button', 'aria-pressed': 'false', 'aria-label': `Apostar a ${a.name}`, onclick: () => place(a.id) },
      el('span', { class: 'animal-id' }, numberLabel(a.id)), icon(a), el('span', { class: 'animal-name' }, a.name)),
    el('span', { class: 'animal-stake', hidden: true }),
    el('button', { class: 'animal-minus', type: 'button', hidden: true, 'aria-label': `Quitar ficha de ${a.name}`, onclick: () => place(a.id, true) }, '−'))));
  $('#chips').replaceChildren(...S.info.chips.map(value => el('button', {
    class: `chip${value === S.chip ? ' on' : ''}`, type: 'button',
    'aria-label': `Ficha de ${value} créditos`, 'aria-pressed': String(value === S.chip),
    onclick: event => {
      S.chip = value;
      document.querySelectorAll('.chip').forEach(button => {
        const chosen = button === event.currentTarget;
        button.classList.toggle('on', chosen);
        button.setAttribute('aria-pressed', String(chosen));
      });
    },
  }, String(value))));
  $('#limits').textContent = `Mín. ${money(S.info.minBet)} · Máx. ${money(S.info.maxBet)}`;
  paginate();
  updateStakes();
}

async function showReceipt(receipt, animate = true) {
  S.busy = true;
  setView('spinning');
  $('#result').hidden = true;
  document.querySelector('.animal-cell.won')?.classList.remove('won');
  if (S.me) {
    S.me.balance = receipt.balance;
    balance();
  }
  $('#hubTitle').textContent = '';
  $('#hubDetail').textContent = '';
  $('#hubArt').replaceChildren(icon(animal(1)));
  $('#wheelStatus').textContent = 'Girando la ruleta…';
  message();
  controls();
  wheel.resize();
  focusCabinet('#wheelStatus');
  $('#skip').hidden = !animate || motion.matches;
  await wheel.spin(receipt.result.number, { reduced: !animate || motion.matches });

  const a = animal(receipt.result.number);
  $('#hubArt').replaceChildren(icon(a));
  $('#hubTitle').textContent = a.name;
  $('#hubDetail').textContent = numberLabel(a.id);
  $('#wheelStatus').textContent = `Ganador · ${numberLabel(a.id)} ${a.name}`;
  document.querySelector(`.animal-cell[data-id="${a.id}"]`)?.classList.add('won');
  if (Sound.on && animate) {
    Sound.init();
    [392, 523.25, 659.25, 783.99].forEach((frequency, i) => Sound.pluck(frequency, i * .11, .025));
  }
  setView('result');
  S.busy = false;
  resultPanel(receipt);
  updateStakes();
  focusCabinet('#newBet');
}

function resultPanel(receipt) {
  const box = $('#result');
  const verified = el('p', { class: 'verification', role: 'status' });
  const metrics = [['Apuesta', receipt.bet], ['Beneficio neto', receipt.win - receipt.bet]];
  box.replaceChildren(
    el('strong', {}, receipt.win ? `Retorno ${money(receipt.win)}` : 'Sin premio'),
    el('dl', {}, metrics.map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, money(value))))),
    el('div', { class: 'result-actions' },
      el('button', { class: 'control', onclick: () => {
        if (!locked()) showReceipt(receipt).catch(showError);
      } }, 'Repetición'),
      el('button', { class: 'control', onclick: async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          const v = await api(`/api/rounds/${receipt.roundId}/verify`);
          verified.textContent = v.ok ? `Verificado · ${receipt.roundId}` : 'La verificación detectó una diferencia.';
        } catch (error) {
          verified.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      } }, 'Verificar giro')),
    verified,
  );
  box.hidden = false;
}

function returnToBets(clear) {
  if (locked()) return;
  storage.remove(lastKey);
  if (clear) {
    S.stakes.clear();
    S.page = 0;
    document.querySelector('.animal-cell.won')?.classList.remove('won');
  }
  setView('betting');
  message();
  paginate();
  updateStakes();
  focusCabinet('#boardTitle');
}

function showError(error) {
  if (S.view === 'spinning') setView('betting');
  S.busy = false;
  controls();
  message(error.message);
}

async function submit(payload, recovered = false) {
  if (S.busy && !recovered) return;
  S.busy = true;
  controls();
  message(recovered ? 'Recuperando tu giro…' : 'Registrando tu jugada…');
  storage.set(pendingKey, { playerId: S.me.id, payload });
  try {
    let receipt;
    try {
      receipt = await api('/api/spin', { method: 'POST', body: payload });
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      receipt = await api('/api/spin', { method: 'POST', body: payload });
    }
    storage.remove(pendingKey);
    storage.set(lastKey, { playerId: S.me.id, roundId: receipt.roundId });
    await showReceipt(receipt, !recovered);
  } catch (error) {
    if (error.status && error.status < 500) storage.remove(pendingKey);
    try { S.me = await api('/api/me'); balance(); } catch {}
    showError(error);
    if (storage.get(pendingKey)) message(`${error.message} Recarga para recuperar el giro sin duplicar el cargo.`);
  }
}

$('#spin').addEventListener('click', () => {
  if ($('#spin').disabled) return;
  Sound.init();
  submit({
    gameId: ID,
    requestId: requestId(),
    bets: [...S.stakes].map(([id, units]) => ({ id: `animal:${id}`, amount: units / 10000 })),
  });
});
$('#clear').addEventListener('click', () => {
  if (locked()) return;
  S.stakes.clear();
  message();
  updateStakes();
  focusCabinet('#boardTitle');
});
$('#ticketBtn').addEventListener('click', () => $('#ticket').showModal());
$('#skip').addEventListener('click', () => wheel.finish());
$('#edit').addEventListener('click', () => returnToBets(false));
$('#newBet').addEventListener('click', () => returnToBets(true));
$('#prevAnimals').addEventListener('click', () => turnPage(-1));
$('#nextAnimals').addEventListener('click', () => turnPage(1));
narrow.addEventListener('change', paginate);
shortLandscape.addEventListener('change', paginate);
compactPortrait.addEventListener('change', paginate);
motion.addEventListener('change', () => {
  if (motion.matches && S.view === 'spinning') wheel.finish();
});

$('#demo').addEventListener('click', async () => {
  if (locked()) return;
  S.busy = true;
  controls();
  try {
    S.me = await api('/api/auth/demo', { method: 'POST', body: {} });
    balance();
    message();
  } catch (error) {
    message(error.message);
  } finally {
    S.busy = false;
    controls();
    if (S.me) focusCabinet($('#spin').disabled ? '#boardTitle' : '#spin');
  }
});

function soundButton() {
  $('#sound').textContent = Sound.on ? 'Con sonido' : 'Sin sonido';
  $('#sound').setAttribute('aria-pressed', String(Sound.on));
  $('#sound').setAttribute('aria-label', Sound.on ? 'Desactivar sonido' : 'Activar sonido');
}

$('#sound').addEventListener('click', () => {
  Sound.on = !Sound.on;
  Sound.init();
  try { localStorage.setItem('zoo-sound', Sound.on ? '1' : '0'); } catch {}
  soundButton();
});
$('#rulesBtn').addEventListener('click', () => $('#rules').showModal());

async function restore(row) {
  const v = await api(`/api/rounds/${row.roundId}/verify`);
  if (!v.ok) throw Error('No se pudo verificar este giro.');
  S.me = await api('/api/me');
  S.stakes = new Map(v.result.bets.map(b => [Number(b.id.split(':')[1]), b.units]));
  await showReceipt({ ...v.round, result: v.result, balance: S.me.balance }, false);
}

$('#historyBtn').addEventListener('click', async () => {
  $('#history').showModal();
  const list = $('#historyList');
  list.textContent = 'Cargando tus giros…';
  if (!S.me) {
    list.textContent = 'Entra con tu cuenta o juega en demo para ver tus giros.';
    return;
  }
  try {
    const rows = await api(`/api/history?game=${ID}`);
    list.replaceChildren();
    if (!rows.length) list.textContent = 'Aún no has girado la ruleta.';
    for (const row of rows) {
      list.append(el('div', { class: 'history-row' },
        el('div', {}, `${numberLabel(row.number)} · ${animal(row.number).name}`,
          el('small', {}, `Apuesta ${money(row.bet)} · Retorno ${money(row.win)}`)),
        el('button', { class: 'control', onclick: async () => {
          if (locked()) return;
          S.busy = true;
          controls();
          $('#history').close();
          try { await restore(row); } catch (error) { showError(error); }
        } }, 'Ver giro')));
    }
  } catch (error) {
    list.textContent = error.message;
  }
});

async function init() {
  soundButton();
  [S.info, S.me] = await Promise.all([api(`/api/games/${ID}`), api('/api/me')]);
  balance();
  S.chip = S.info.defaultChip;
  let lastTick = 0;
  wheel = new ZooWheel($('#wheelMount'), S.info.zoo.wheel, () => {
    if (Sound.on && performance.now() - lastTick > 70) {
      lastTick = performance.now();
      Sound.tone(900, .025, { type: 'triangle', vol: .016, slide: -300 });
    }
  });
  renderBoard();
  try {
    await wheel.ready;
  } catch {
    throw Error('No se pudo abrir la ruleta. Recarga para volver a intentarlo.');
  }
  message();
  const pending = storage.get(pendingKey);
  const last = storage.get(lastKey);
  if (pending && S.me && pending.playerId === S.me.id) {
    S.stakes = new Map(pending.payload.bets.map(b => [Number(b.id.split(':')[1]), Math.round(b.amount * 10000)]));
    updateStakes();
    await submit(pending.payload, true);
    return;
  }
  if (pending) storage.remove(pendingKey);
  if (last && S.me && last.playerId === S.me.id) {
    try {
      await restore(last);
      return;
    } catch {
      storage.remove(lastKey);
    }
  }
  S.busy = false;
  controls();
}
bindLobbyKey();
init().catch(showError);
