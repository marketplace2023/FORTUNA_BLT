import { api, money, bolivares, el, toast } from '/js/api.js';
import { isCashMethod, MAX_RECHARGE, paymentAmounts } from '/js/payment-amount.js';
import { operationsViews, newRequestId } from './operations.js';
import { renderReports } from './reports.js';

const $ = (s) => document.querySelector(s);
const view = $('#view');
const modal = $('#modal');
const side = $('#side');
const menuButton = $('#menuBtn');
const mobileNav = window.matchMedia('(max-width: 900px)');
let ME = null;
let GAMES = [];
let registering = new URLSearchParams(location.search).has('register');
const pct = (v, d = 2) => (v === null || v === undefined ? '—' : `${v.toFixed(d)}%`);
const dt = (s) => (s ? new Date(s).toLocaleString('es', { dateStyle: 'short', timeStyle: 'medium' }) : '—');
const gameName = (id) => GAMES.find((g) => g.id === id)?.name || id;
const short = (h, n = 10) => (h ? `${h.slice(0, n)}…` : '');
const currencyAmount = (currency, cents) => currency === 'USD' ? `USD ${money(cents / 100)}` : bolivares(cents / 100);
const rateNames = { 'bcv-usd': 'BCV dólar', 'bcv-eur': 'BCV euro', manual: 'Manual' };
const rateFormat = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const rateText = (units) => `Bs ${rateFormat.format(units / 10_000)}`;
const caracasDateTime = new Intl.DateTimeFormat('es-VE', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'America/Caracas',
});
const rateDate = (date) => date.length === 10
  ? date.split('-').reverse().join('/')
  : caracasDateTime.format(new Date(date));
const cashier = () => ME?.role === 'cashier';
const allowedView = (name, section) => !cashier() || (name === 'cash' && section !== 'resumen') || name === 'terminals'
  || (name === 'settings' && section !== 'games');

// ───────────── Sesión ─────────────
async function boot() {
  try { ME = await api('/admin/api/me'); } catch { ME = null; }
  if (!ME) { $('#login').hidden = false; $('#app').hidden = true; return; }
  document.querySelectorAll('[data-site]').forEach((n) => (n.textContent = ME.site));
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#who').textContent = ME.username;
  $('#barStats').replaceChildren();
  document.querySelectorAll('#nav a').forEach((link) => { link.hidden = !allowedView(link.dataset.v); });
  GAMES = cashier() ? [] : await api('/admin/api/games');
  route();
}

function renderLogin() {
  $('#loginUserLabel').textContent = registering ? 'Usuario de la agencia' : 'Usuario';
  $('#loginSubmit').textContent = registering ? 'Crear agencia' : 'Entrar';
  $('#registerToggle').textContent = registering ? 'Ya tengo una agencia' : 'Registrar agencia';
  const password = $('#loginForm').elements.password;
  password.autocomplete = registering ? 'new-password' : 'current-password';
  if (registering) {
    password.minLength = 8;
    password.maxLength = 128;
  } else {
    password.removeAttribute('minlength');
    password.removeAttribute('maxlength');
  }
  $('#loginErr').textContent = '';
}
renderLogin();
$('#registerToggle').addEventListener('click', () => { registering = !registering; renderLogin(); });
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const button = $('#loginSubmit');
  button.disabled = true;
  try {
    await api(registering ? '/admin/api/register' : '/admin/api/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
    registering = false;
    history.replaceState(null, '', `/admin${location.hash}`);
    form.reset();
    renderLogin();
    await boot();
  }
  catch (err) { $('#loginErr').textContent = err.message; }
  finally { button.disabled = false; }
});
$('#logout').addEventListener('click', async () => { await api('/admin/api/logout', { method: 'POST', body: {} }); location.hash = ''; boot(); });
function setMenuOpen(open) {
  if (open === side.classList.contains('open')) return;
  side.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  $('#main').inert = open;
  if (open) ($('#nav [aria-current="page"]') || $('#nav a')).focus();
  else if (mobileNav.matches) menuButton.focus();
}
menuButton.addEventListener('click', () => setMenuOpen(true));
$('#menuClose').addEventListener('click', () => setMenuOpen(false));
$('#sideBackdrop').addEventListener('click', () => setMenuOpen(false));
$('#nav').addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenuOpen(false);
});
side.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setMenuOpen(false);
});
mobileNav.addEventListener('change', () => setMenuOpen(false));
window.addEventListener('hashchange', route);

const { users, cash } = operationsViews({ view, modal, openForm, viewHeader, card, table, dt, currencyAmount, cashier });
const reports = () => renderReports({ view, viewHeader, kpi, card, table, currencyAmount, consolidated: ME.role === 'owner' });
const VIEWS = { dashboard, terminals, cash, accounting, reports, users, audit, settings };
const LEGACY_ROUTES = { players: 'terminals', games: 'settings/games', rounds: 'audit/rounds', par: 'audit/par' };
async function route() {
  if (!ME) return;
  try {
    let [v, section, arg] = (location.hash.slice(1) || (cashier() ? 'cash' : 'terminals')).split('/');
    if (Object.hasOwn(LEGACY_ROUTES, v)) {
      const path = [LEGACY_ROUTES[v], section].filter(Boolean).join('/');
      history.replaceState(null, '', `#${path}`);
      [v, section, arg] = path.split('/');
    }
    section = section && decodeURIComponent(section);
    if (!allowedView(v, section)) {
      history.replaceState(null, '', '#cash');
      v = 'cash';
      section = arg = undefined;
    }
    document.querySelectorAll('#nav a').forEach((a) => {
      if (a.dataset.v === v) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    setMenuOpen(false);
    if (v !== 'audit' && v !== 'settings') view.replaceChildren(el('div', { class: 'empty' }, 'Cargando…'));
    await (Object.hasOwn(VIEWS, v) ? VIEWS[v] : dashboard)(section, arg && decodeURIComponent(arg));
  }
  catch (e) { if (e.status === 401) return boot(); view.replaceChildren(el('div', { class: 'empty' }, e.message)); }
}

function viewHeader(title, actions) {
  return el('header', { class: 'view-header' }, el('h1', {}, title), actions);
}

async function sectionView(title, tabs, current, render, contentClass) {
  const focusTab = view.contains(document.activeElement) && document.activeElement.closest('.section-nav');
  const nav = tabs.length > 1 ? el('nav', { class: 'section-nav', 'aria-label': title },
    tabs.map(([href, label]) => el('a', { href, 'aria-current': href === current ? 'page' : null }, label))) : null;
  const content = el('div', { class: contentClass }, el('div', { class: 'empty', role: 'status' }, 'Cargando…'));
  view.replaceChildren(...[viewHeader(title), nav, content].filter(Boolean));
  if (focusTab) nav?.querySelector('[aria-current="page"]')?.focus();
  try { await render(content); }
  catch (error) {
    if (!content.isConnected) return;
    if (error.status === 401) throw error;
    content.replaceChildren(el('div', { class: 'empty', role: 'alert' }, error.message));
  }
}

function card(title, sub, body, actions) {
  return el('section', { class: 'card' },
    el('div', { class: 'card-h' }, el('div', {}, el('h2', {}, title), sub ? el('div', { class: 'sub' }, sub) : null), actions || null),
    body);
}
function table(headers, rows, { onRow, stacked = false } = {}) {
  if (!rows.length) return el('div', { class: 'empty' }, 'Sin datos');
  return el('table', { class: stacked ? 't operations-stacked' : 't', role: stacked ? 'table' : null },
    el('thead', { role: stacked ? 'rowgroup' : null }, el('tr', { role: stacked ? 'row' : null },
      headers.map((h) => el('th', { scope: 'col', role: stacked ? 'columnheader' : null, class: h.num ? 'num' : '' }, h.label ?? h)))),
    el('tbody', { role: stacked ? 'rowgroup' : null }, rows.map((r) => {
      const tr = el('tr', { role: stacked ? 'row' : null, class: onRow ? 'click' : '' }, r.cells.map((c, i) => el('td', {
        role: stacked ? 'cell' : null, class: headers[i]?.num ? 'num' : '',
      }, stacked && i > 0 && i < r.cells.length - 1
        ? el('span', { class: 'operations-cell-label', 'aria-hidden': 'true' }, headers[i].label ?? headers[i]) : null, c)));
      if (onRow) tr.addEventListener('click', () => onRow(r.data));
      return tr;
    })));
}
function kpi(l, v, s) { return el('div', { class: 'kpi' }, el('div', { class: 'l' }, l), el('div', { class: 'v' }, v), s ? el('div', { class: 's' }, s) : null); }
function rtpChip(actual, theo) {
  if (actual === null || actual === undefined) return el('span', { class: 'mute' }, '—');
  const d = actual - theo;
  return el('span', { class: `chip ${Math.abs(d) < 3 ? 'good' : Math.abs(d) < 10 ? 'warn' : 'bad'}`, title: `Diferencia con el teórico: ${d >= 0 ? '+' : ''}${d.toFixed(2)} pp` }, pct(actual));
}

function openModal(title, ...body) {
  const closeIcon = $('#menuClose .icon').cloneNode(true);
  $('#modalBody').replaceChildren(
    el('div', { class: 'modal-h' }, el('h2', { id: 'modalTitle' }, title),
      el('button', { class: 'icon-button', type: 'button', onclick: () => modal.close(), 'aria-label': 'Cerrar' }, closeIcon)),
    el('div', { class: 'modal-b' }, ...body));
  if (!modal.open) modal.showModal();
}

function openForm(title, body, label, submit, className = 'form') {
  const button = el('button', { class: 'btn primary', type: 'submit' }, label);
  const error = el('p', { class: 'err', role: 'alert' });
  const form = el('form', { class: className }, ...body, error,
    el('div', { class: 'form-actions' },
      el('button', { class: 'btn', type: 'button', onclick: () => modal.close() }, 'Cancelar'), button));
  form.onsubmit = async (event) => {
    event.preventDefault();
    button.disabled = true;
    error.textContent = '';
    try { await submit(Object.fromEntries(new FormData(form))); }
    catch (err) { error.textContent = err.message; }
    finally { button.disabled = false; }
  };
  openModal(title, form);
}

// ───────────── Dashboard ─────────────
async function dashboard() {
  const d = await api('/admin/api/dashboard');
  $('#barStats').replaceChildren(
    el('div', {}, 'GGR (real)', el('b', {}, money(d.real.ggr))),
    el('div', {}, 'RTP real', el('b', {}, pct(d.real.rtp))),
    el('div', {}, 'Saldo por liquidar', el('b', {}, bolivares(d.liability))),
    d.ledger ? el('div', {}, 'Último evento registrado', el('b', { class: 'mono' }, `#${d.ledger.entries} · ${short(d.ledger.head, 8)}`)) : null,
  );
  view.replaceChildren(
    viewHeader('Dashboard', el('button', { class: 'btn sm', type: 'button', onclick: route }, 'Recargar')),
    el('div', { class: 'kpis' },
      kpi('Rondas reales', d.real.rounds.toLocaleString('es'), d.today ? `Hoy: ${d.today.rounds.toLocaleString('es')}` : 'Hoy: 0'),
      kpi('Apostado (coin in)', money(d.real.coinIn), d.today ? `Hoy: ${money(d.today.coinIn)}` : null),
      kpi('Pagado (coin out)', money(d.real.coinOut), d.today ? `Hoy: ${money(d.today.coinOut)}` : null),
      kpi('GGR', money(d.real.ggr), d.today ? `Hoy: ${money(d.today.ggr)}` : null),
      kpi('RTP real', pct(d.real.rtp), `Frecuencia de premio ${pct(d.real.hitRate, 1)}`),
      kpi('Terminales', d.terminals.total.toLocaleString('es'), `${d.terminals.occupied} con sesión abierta`),
      kpi('Saldo por liquidar', bolivares(d.liability), 'Sesiones abiertas y retiros pendientes'),
      d.demo ? kpi('Rondas demo', d.demo.rounds.toLocaleString('es'), `RTP demo ${pct(d.demo.rtp)}`) : null,
    ),
    card('GGR diario', 'Últimos 14 días · créditos reales (apostado − pagado)', el('div', { class: 'card-b' }, barChart(d.days))),
    card('Rendimiento por juego', 'RTP teórico (hoja PAR) frente al RTP observado en dinero real. Con pocas rondas la diferencia es normal.', el('div', { class: 'card-b flush' }, table(
      ['Juego', 'Estado', { label: 'Rondas', num: true }, { label: 'Apostado', num: true }, { label: 'Pagado', num: true }, { label: 'GGR', num: true }, { label: 'RTP teórico', num: true }, { label: 'RTP real', num: true }, { label: 'Premio máx.', num: true }],
      d.perGame.map((g) => ({ data: g, cells: [g.name, el('span', { class: `chip ${g.enabled ? 'good' : 'neutral'}` }, g.enabled ? 'activo' : 'apagado'), (g.real?.rounds || 0).toLocaleString('es'), money(g.real?.coinIn), money(g.real?.coinOut), money(g.real?.ggr), pct(g.theoreticalRtp), rtpChip(g.real?.rtp ?? null, g.theoreticalRtp), money(g.real?.maxWin)] })),
      { onRow: (g) => { location.hash = `audit/rounds/${g.id}`; } },
    ))),
    card('Últimas rondas', null, el('div', { class: 'card-b flush' }, roundsTable(d.recent))),
  );
}

/** Barras de GGR por día: una sola serie, eje cero visible, tooltip por barra. */
function niceStep(span, ticks) {
  const raw = span / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

function barChart(days) {
  if (!days.some((d) => d.rounds > 0)) return el('div', { class: 'empty' }, 'Aún no hay rondas con dinero real en los últimos 14 días.');
  const W = 840, H = 220, padL = 56, padB = 26, padT = 10;
  const vals = days.map((d) => d.ggr);
  const step = niceStep(Math.max(1e-9, Math.max(0, ...vals) - Math.min(0, ...vals)), 4);
  const max = Math.ceil(Math.max(0, ...vals) / step) * step || step;
  const min = Math.floor(Math.min(0, ...vals) / step) * step;
  const span = max - min;
  const y = (v) => padT + (H - padT - padB) * (1 - (v - min) / span);
  const bw = (W - padL) / days.length;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'GGR diario de los últimos 14 días');
  const mk = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; svg.append(n); return n; };
  const ax = mk('g', { class: 'axis' });
  const dec = step < 1 ? Math.ceil(-Math.log10(step)) : 0;
  for (let v = min; v <= max + step / 2; v += step) {
    const yy = y(v);
    mk('line', { class: 'gridline', x1: padL, x2: W, y1: yy, y2: yy });
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', padL - 8); t.setAttribute('y', yy + 4); t.setAttribute('text-anchor', 'end');
    t.textContent = Math.abs(v) >= 10000 ? `${(v / 1000).toLocaleString('es', { maximumFractionDigits: 1 })}k` : v.toLocaleString('es', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    ax.append(t);
  }
  mk('line', { class: 'zero', x1: padL, x2: W, y1: y(0), y2: y(0) });
  const wrap = el('div', { class: 'chart' });
  const tip = el('div', { class: 'tip' });
  days.forEach((d, i) => {
    const x = padL + i * bw;
    const barW = Math.max(6, Math.min(28, bw * 0.55));
    const bx = x + (bw - barW) / 2;
    const y0 = y(0), y1 = y(d.ggr);
    const top = Math.min(y0, y1), h = Math.max(d.ggr === 0 ? 0 : 1, Math.abs(y1 - y0));
    const r = Math.min(4, h / 2, barW / 2);
    const neg = d.ggr < 0;
    // Extremo de datos redondeado (4px), base recta sobre el eje cero.
    const path = neg
      ? `M${bx},${top} h${barW} v${h - r} q0,${r} -${r},${r} h-${barW - 2 * r} q-${r},0 -${r},-${r} z`
      : `M${bx},${top + h} v-${h - r} q0,-${r} ${r},-${r} h${barW - 2 * r} q${r},0 ${r},${r} v${h - r} z`;
    const hit = mk('rect', { class: 'hit', x, y: padT, width: bw, height: H - padT - padB });
    const bar = mk('path', { class: 'barm', d: h ? path : '', fill: neg ? 'var(--bar-neg)' : 'var(--bar)' });
    if (i % 2 === 0 || days.length <= 8) mk('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis-l', fill: 'var(--mute)', 'font-size': 11 }, d.day.slice(5).replace('-', '/'));
    hit.addEventListener('mouseenter', () => {
      bar.classList.add('hl');
      tip.replaceChildren(el('strong', {}, d.day), el('br'), `GGR ${money(d.ggr)}`, el('br'), `Apostado ${money(d.coinIn)} · Pagado ${money(d.coinOut)}`, el('br'), `${d.rounds.toLocaleString('es')} rondas · RTP ${pct(d.rtp)}`);
      const rect = svg.getBoundingClientRect();
      tip.style.left = `${((x + bw / 2) / W) * rect.width}px`;
      tip.style.top = `${(top / H) * rect.height}px`;
      tip.classList.add('on');
    });
    hit.addEventListener('mouseleave', () => { bar.classList.remove('hl'); tip.classList.remove('on'); });
  });
  wrap.append(svg, tip);
  return wrap;
}

function roundsTable(list) {
  return table(
    ['Ronda', 'Fecha', 'Terminal o cuenta', 'Juego', { label: 'Apuesta', num: true }, { label: 'Ganancia', num: true }, { label: 'Saldo', num: true }, 'Función', 'Evento'],
    list.map((r) => ({ data: r, cells: [el('span', { class: 'mono' }, r.roundId), dt(r.ts), [r.username || r.playerId, r.demo ? ' ' : '', r.demo ? el('span', { class: 'chip neutral' }, 'demo') : ''], gameName(r.gameId), money(r.bet), r.win > 0 ? el('strong', {}, money(r.win)) : money(r.win), money(r.balance), r.feat ? el('span', { class: 'chip warn' }, featName(r.feat)) : '', el('span', { class: 'mono mute' }, `#${r.seq}`)] })),
    { onRow: (r) => roundDetail(r.roundId) },
  );
}
const featName = (f) => ({ free: 'giros gratis', respinLock: 'respin', wildReels: 'rodillos wild', rouletteBoost: 'número multiplicado' }[f] || f);

// ───────────── Detalle de ronda (game recall) ─────────────
async function roundDetail(id) {
  const d = await api(`/admin/api/rounds/${id}`);
  const r = d.round, rp = d.replay;
  const body = [
    el('div', { class: `verify ${rp.ok ? 'ok' : 'bad'}` }, rp.ok ? '✓ ' : '✗ ', rp.reason),
    el('div', { class: 'kv' },
      el('span', {}, 'Terminal o cuenta'), el('span', {}, `${r.username} (${r.playerId})${r.demo ? ' · demo' : ''}`),
      el('span', {}, 'Juego'), el('span', {}, gameName(r.gameId)),
      el('span', {}, 'Fecha'), el('span', {}, dt(r.ts)),
      el('span', {}, 'Apuesta / Ganancia'), el('span', {}, `${money(r.bet)} / ${money(r.win)} (${(r.win / r.bet).toFixed(2)}x)`),
      el('span', {}, 'Saldo tras la ronda'), el('span', {}, money(r.balance)),
      el('span', {}, 'Evento de auditoría'), el('span', {}, `#${r.seq}`),
    ),
  ];
  if (rp.result && d.game) body.push(el('div', {}, el('strong', {}, 'Reproducción'), el('div', { class: 'frames', style: { marginTop: '8px' } }, framesOf(rp.result, d.game))));
  body.push(el('div', { class: 'kv' },
    el('span', {}, 'Semilla'), el('span', { class: 'mono' }, r.seed),
    el('span', {}, 'Versión matemática'), el('span', { class: 'mono' }, r.cfg),
    el('span', {}, 'Hash del resultado'), el('span', { class: 'mono' }, r.rh),
    el('span', {}, 'Hash recalculado'), el('span', { class: 'mono' }, rp.resultHash || '—'),
    el('span', {}, 'Hash del evento'), el('span', { class: 'mono' }, r.hash),
    el('span', {}, 'Hash del evento anterior'), el('span', { class: 'mono' }, r.prev),
  ));
  openModal(`Ronda ${r.roundId}`, ...body);
}

function miniGrid(grid, game, wins) {
  const hit = new Set();
  for (const w of wins || []) for (const [c, r] of w.pos) hit.add(`${c},${r}`);
  const g = el('div', { class: 'mini-grid', style: { gridTemplateColumns: `repeat(${grid.length}, 34px)` } });
  for (let r = 0; r < grid[0].length; r++) for (let c = 0; c < grid.length; c++) {
    const s = grid[c][r];
    const isM = s[0] === 'M' && s.length > 1;
    g.append(el('span', { class: `${hit.has(`${c},${r}`) ? 'w' : ''} ${isM ? 'm' : ''}`, title: isM ? `Multiplicador x${s.slice(1)}` : game.symbols[s]?.n }, isM ? `x${s.slice(1)}` : game.symbols[s]?.g || ''));
  }
  return g;
}
function framesOf(res, game) {
  if (res.engine === 'roulette') {
    const color = { red: 'rojo', black: 'negro', green: 'verde' }[res.color];
    return [el('div', { style: { width: '100%' } },
      el('p', {}, el('strong', {}, res.animal ? `${String(res.number).padStart(2, '0')} · ${res.animal.name}` : `${res.number} · ${color}`),
        res.boosts.length ? ` · Multiplicadores: ${res.boosts.map(({ number, mult }) => `${number} ×${mult}`).join(' / ')}` : ''),
      table(['Posición', 'Apuesta', 'Pago'], res.bets.map((b) => ({ cells: [b.label, money(b.units / 10000), money(b.win / 10000)] }))),
    )];
  }
  if (res.engine === 'race' && res.raceId) {
    return el('div', { class: 'note' },
      el('strong', {}, `Carrera grabada ${res.raceId}`),
      res.tickets
        ? el('p', {}, `${res.tickets.length} fichas${res.multiplier > 1 ? ` · Bono ×${res.multiplier}` : ''}`)
        : el('p', {}, `Caballo elegido: ${res.selected} · ${res.win ? `Pago ×${res.win}` : 'Sin premio'}`),
      table(['Ganador', 'Segundo', 'Tercero'], [{ cells: [res.winner, res.place, res.show] }]),
      res.tickets?.length ? table(['Selección', 'Ficha', 'Cuota', 'Pago'], res.tickets.map(t => ({
        cells: [t.first === t.second ? `Ganador ${t.first}` : `Exacta ${t.first} → ${t.second}`,
          money(t.units / 10000), `×${t.payout}`, money(t.paid / 10000)],
      }))) : null,
    );
  }
  if (res.engine === 'race') {
    const betType = res.betType ?? 'win';
    const typeLabel = { win: 'Ganador', place: 'Place', show: 'Show' }[betType];
    return el('div', { class: 'note' },
      el('strong', {}, `${res.card.distance} m · Pista ${res.card.surface}`),
      el('p', {}, `${typeLabel} · Caballo elegido: ${res.card.horses.find(h => h.id === res.selected).name}`),
      el('ol', {}, res.order.map(id => {
        const h = res.card.horses.find(h => h.id === id);
        const odds = (h.markets?.[betType].oddsCents ?? h.oddsCents) / 100;
        return el('li', {}, `#${id} ${h.name} · cuota ${odds.toFixed(2)} · ${(res.runners.find(r => r.id === id).finishMs / 1000).toFixed(3)} s`);
      })),
    );
  }
  const out = [];
  const add = (fr, cap) => out.push(el('div', {}, miniGrid(fr.grid, game, fr.wins), el('div', { class: 'frame-cap' }, cap)));
  const capOf = (fr, i) => `${i === 0 ? 'Giro' : `Cascada ${i}`}${fr.mult ? ` · x${fr.mult}` : ''}${fr.win ? ` · ${fr.win.toFixed(2)}x` : ''}`;
  if (res.engine === 'lines') res.frames.forEach((fr, i) => add(fr, fr.respin !== undefined ? `Respin ${fr.respin}${fr.win ? ` · ${fr.win.toFixed(2)}x` : ''}` : fr.wildReels ? 'Rodillos wild' : `Giro${fr.win ? ` · ${fr.win.toFixed(2)}x` : ''}`));
  else {
    res.base.frames.slice(0, 8).forEach((fr, i) => add(fr, capOf(fr, i)));
    if (res.free) out.push(el('div', { class: 'note' }, `Giros gratis: ${res.free.spins.length} jugados, ${res.free.retriggers} reactivaciones, total ${res.free.win.toFixed(2)}x la apuesta.`));
  }
  if (res.capped) out.push(el('div', { class: 'note' }, 'Ronda limitada por el premio máximo del juego.'));
  return out;
}

// ───────────── Terminales ─────────────
async function terminals(section) {
  const machines = el('div', {}, el('p', { class: 'terminal-empty', role: 'status' }, 'Cargando terminales…'));
  const cashNotice = el('div', { class: 'operations-notice', hidden: true });
  const pending = el('div', { class: 'card-b flush terminal-pending' });
  const recent = el('div', { class: 'card-b flush' });
  const search = el('input', {
    class: 'terminal-search', type: 'search', placeholder: 'Referencia o terminal', 'aria-label': 'Buscar retiro',
  });
  const post = (path, body = {}) => api(`/admin/api/${path}`, { method: 'POST', body });
  const action = (label, handler, classes = 'btn sm') => el('button', { type: 'button', class: classes, onclick: handler }, label);
  const sessionPath = (p, name) => `play-sessions/${p.id}/${name}`;
  const sessionBalance = (t) => t.play ? bolivares(t.play.balance) : '—';
  const machineState = (terminals) => JSON.stringify(terminals, (key, value) => key === 'balance' ? undefined : value);
  const cashState = (cash) => `${cash.required}:${cash.shift?.id ?? ''}:${cash.shift?.status ?? ''}`;
  const needsShift = () => data.cash.required && data.cash.shift?.status !== 'open';
  const openCashLink = () => el('a', { class: 'btn sm', href: '#cash' }, 'Ir a Caja');
  const actualPayout = (play) => data.cash.required ? play.payoutCents / 100 : play.payout;
  let data;
  let loading = false;

  function drawPayments() {
    const q = search.value.trim().toLowerCase();
    const matches = data.pending.filter((p) => [p.reference, p.id, p.name].some((value) => value.toLowerCase().includes(q)));
    if (!matches.length) {
      const message = data.pending.length ? 'No hay retiros que coincidan con la búsqueda.' : 'No hay retiros pendientes.';
      pending.replaceChildren(el('p', { class: 'terminal-empty', role: 'status' }, message));
      return;
    }
    pending.replaceChildren(table(['Terminal', 'Importe', 'Cierre', 'Referencia', ''], matches
      .map((p) => ({ cells: [
        el('strong', {}, p.name), bolivares(actualPayout(p)), dt(p.closedAt), el('code', {}, p.reference),
        needsShift() ? openCashLink() : action('Registrar pago', () => {
          const shift = data.cash.shift;
          const ticketInput = p.ticket ? el('input', {
            name: 'code', type: 'password', maxlength: 32, autocomplete: 'off', required: true,
          }) : null;
          const recoveryStatus = el('span', { class: 'mute', role: 'status' });
          const recovery = ticketInput && !cashier() ? el('div', { class: 'row' },
            action('Recuperar código', async ({ currentTarget: button }) => {
              button.disabled = true;
              recoveryStatus.textContent = 'Recuperando código…';
              try {
                const { code } = await post(sessionPath(p, 'recover-ticket'), { reference: p.reference });
                if (!modal.open || !ticketInput.isConnected) return;
                ticketInput.value = code;
                recoveryStatus.textContent = 'Código recuperado.';
                ticketInput.focus();
                modal.addEventListener('close', () => { ticketInput.value = ''; }, { once: true });
              } catch (err) {
                recoveryStatus.textContent = err.message;
              } finally {
                button.disabled = false;
              }
            }), recoveryStatus) : null;
          formDialog('Registrar pago', [
            el('div', { class: 'payment-summary' },
              el('p', {}, `${p.name} · ${p.reference} · ${bolivares(actualPayout(p))}`),
              shift ? el('p', { class: 'mute' }, `${shift.drawerName} · Efectivo en bolívares`) : null),
            ticketInput ? el('div', { class: 'payment-ticket' },
              el('label', {}, 'Código del ticket', ticketInput), recovery) : null,
            el('p', { class: 'payment-instructions' }, 'Entrega el efectivo cuando el sistema confirme el retiro.'),
          ], 'Confirmar pago', async ({ code }) => {
            const result = await post(sessionPath(p, 'pay'), { reference: p.reference, code, shiftId: shift?.id });
            if (result.alreadyPaid) {
              openModal('Retiro ya registrado', el('p', {}, `El pago de ${p.reference} ya figura en el registro de auditoría.`));
            } else {
              const paid = result.paidCents === undefined ? result.payout : result.paidCents / 100;
              openModal('Pago registrado', el('p', {}, `Entrega ${bolivares(paid)} al jugador. Referencia ${result.reference}.`));
            }
          });
        }),
      ] }))));
  }

  function drawMachines() {
    if (!data.terminals.length) {
      machines.replaceChildren(el('p', { class: 'terminal-empty' }, 'Aún no hay terminales.'));
      return;
    }
    const cards = data.terminals.map((t) => {
      const p = t.play;
      const active = p?.status === 'active';
      const status = active ? 'En juego' : p ? 'Esperando PIN' : 'Disponible · bloqueada';
      const mainActionClass = 'btn sm primary terminal-action';
      let mainAction;
      if (active) {
        if (!cashier()) mainAction = el('a', { class: 'btn sm terminal-action', href: `#audit/rounds/player:${p.id}` }, 'Rondas');
      } else if (p) {
        mainAction = action('Renovar PIN', () => formDialog('Renovar PIN', [
          el('p', {}, `El PIN anterior de ${t.name} dejará de funcionar.`),
        ], 'Generar nuevo PIN', async () => showPin(await post(sessionPath(p, 'pin')))), mainActionClass);
      } else {
        mainAction = needsShift() ? openCashLink() : action('Abrir sesión', ({ currentTarget }) => recharge(t, currentTarget), mainActionClass);
      }

      const optionsId = `terminal-options-${t.id}`;
      const options = el('button', {
        type: 'button', class: 'btn sm terminal-quiet terminal-options', popovertarget: optionsId,
        'aria-label': `Opciones de ${t.name}`,
      }, 'Opciones');
      const menu = el('div', { id: optionsId, class: 'terminal-menu', popover: 'auto' },
        p && !active && !cashier() ? el('a', { class: 'terminal-menu-action', href: `#audit/rounds/player:${p.id}` }, 'Rondas') : null);
      const menuAction = (label, handler, classes = 'terminal-menu-action') => action(label, () => {
        menu.hidePopover();
        options.focus();
        handler();
      }, classes);
      if (!cashier()) menu.append(menuAction('Configurar juegos', () => configureGames(t)));
      if (p && !p.usesTicket) menu.append(menuAction('Ver PIN', () => recoverPin(p)));
      if (t.payoutPending) menu.append(menuAction('Ver retiros', () => {
        search.value = t.name;
        drawPayments();
        search.focus();
      }));
      if (p) {
        menu.append(menuAction('Cerrar sesión', () => formDialog('Cerrar sesión de juego', [
          el('p', {}, `${t.name} quedará bloqueada. El saldo disponible al cerrar se enviará a retiros pendientes.`),
        ], 'Cerrar sesión de juego', async () => {
          const result = await post(sessionPath(p, 'cashout'), { activation: p.activation });
          openModal('Sesión cerrada', el('p', {}, `${result.reference} · ${bolivares(result.payout)}`));
        }), 'terminal-menu-action terminal-close'));
      }
      return el('li', { class: 'terminal-card' },
        el('div', { class: 'terminal-card-header' },
          el('h3', {}, t.name),
          el('span', { class: `chip ${active ? 'good' : p ? 'warn' : 'neutral'}` }, status)),
        el('dl', { class: 'terminal-card-balance' },
          el('dt', {}, 'Saldo de sesión'),
          el('dd', { class: p ? '' : 'mute' }, sessionBalance(t))),
        el('div', { class: 'terminal-card-actions' }, mainAction, menu.childElementCount ? [options, menu] : null));
    });
    machines.replaceChildren(el('ul', { class: 'terminal-grid', role: 'list' }, cards));
  }

  async function load(button) {
    if (loading) return;
    loading = true;
    if (button) button.disabled = true;
    try {
      const next = await api('/admin/api/terminals');
      const previous = data;
      data = next;
      const cashChanged = !previous || cashState(previous.cash) !== cashState(data.cash);
      if (cashChanged) {
        cashNotice.hidden = !data.cash.required;
        const shift = data.cash.shift;
        const titles = { open: 'Turno abierto', pending: 'Arqueo pendiente de aprobación', counted: 'Cierre de caja en curso' };
        cashNotice.replaceChildren(
          el('div', {}, el('strong', {}, shift ? `${titles[shift.status]} · ${shift.drawerName}` : 'Turno de caja requerido'),
            needsShift() ? el('p', {}, shift ? 'Los cobros y pagos de esta caja están pausados hasta resolver el cierre.'
              : 'Abre un turno para cobrar recargas y pagar retiros.') : null),
          openCashLink());
      }
      if (cashChanged || machineState(previous.terminals) !== machineState(data.terminals)) {
        drawMachines();
      } else {
        machines.querySelectorAll('.terminal-card-balance dd').forEach((cell, i) => {
          const balance = sessionBalance(data.terminals[i]);
          if (cell.textContent !== balance) cell.textContent = balance;
        });
      }
      if (cashChanged || JSON.stringify(previous.pending) !== JSON.stringify(data.pending)) drawPayments();
      if (!previous || JSON.stringify(previous.recent) !== JSON.stringify(data.recent)) {
        recent.replaceChildren(data.recent.length
          ? table(['Referencia', 'Terminal', 'Recarga', 'Retiro', 'Estado', 'Cierre'], data.recent.map((p) => ({ cells: [
            cashier() ? el('code', {}, p.reference) : el('a', { class: 'mono', href: `#audit/rounds/player:${p.id}` }, p.reference),
            p.name, bolivares(p.initial), bolivares(p.paidCents === undefined ? p.payout : p.paidCents / 100),
            p.status === 'paid' ? 'Pagado' : 'Cerrado sin saldo', dt(p.closedAt),
          ] })))
          : el('p', { class: 'terminal-empty' }, 'Aún no hay sesiones liquidadas.'));
      }
    } finally {
      loading = false;
      if (button) button.disabled = false;
    }
  }

  function formDialog(title, body, label, submit) {
    openForm(title, body, label, async (fields) => {
      await submit(fields);
      load().catch((err) => toast(err.message, 'error'));
    });
  }

  function showPin(play) {
    openModal(`PIN · ${play.name}`,
      el('div', { class: 'terminal-pin' }, play.pin),
      el('p', {}, `Recarga de ${bolivares(play.initial)}. Entrega este PIN al jugador.`),
      el('p', { class: 'mute mono' }, play.id));
  }
  async function recoverPin(play) {
    const content = el('div', { role: 'status' }, 'Consultando PIN…');
    openModal(`PIN · ${play.name}`, content);
    modal.addEventListener('close', () => content.replaceChildren(), { once: true });
    try {
      const { pin } = await post(sessionPath(play, 'recover-pin'));
      if (!modal.open || !content.isConnected) return;
      content.replaceChildren(
        el('div', { class: 'terminal-pin' }, pin),
        el('p', {}, 'Introduce este PIN en la terminal para continuar la sesión.'));
    } catch (err) {
      if (modal.open && content.isConnected) content.replaceChildren(el('p', { class: 'err' }, err.message));
    }
  }
  async function recharge(t, button) {
    button.disabled = true;
    const title = `Abrir sesión · ${t.name}`;
    const shift = data.cash.shift;
    const requestId = newRequestId();
    let accounts, currency;
    try {
      [accounts, currency] = await Promise.all([
        api(`/admin/api/terminals/${t.id}/payment-accounts`), api('/admin/api/currency'),
      ]);
    }
    catch (error) { toast(error.message, 'error'); return; }
    finally { button.disabled = false; }
    if (!machines.isConnected) return;
    if (!accounts.length) {
      openModal(title, el('p', {}, cashier() ? 'Solicita a la administración que habilite una cuenta receptora.'
        : 'Agrega una cuenta activa para registrar el cobro de la recarga.'), cashier() ? null
        : el('div', { class: 'row' }, el('a', { class: 'btn primary', href: '#accounting', onclick: () => modal.close() }, 'Ir a Finanzas')));
      return;
    }

    const account = el('select', { name: 'accountId', required: true },
      accounts.length > 1 ? el('option', { value: '', disabled: true, selected: true }, 'Selecciona una cuenta') : null,
      accounts.map((a) => el('option', { value: a.id }, `${a.name} · ${a.currency === 'VES' ? 'Bs' : 'USD'}`)));
    const method = el('select', { name: 'method', required: true });
    const amount = el('input', { name: 'amount', type: 'number', min: '0.01', step: '0.01', required: true });
    const amountText = el('span');
    const quote = currency.active;
    const rate = quote ? quote.units / 10_000 : NaN;
    const rateLabel = el('div', { class: 'recharge-rate' }, quote
      ? el('span', {}, el('strong', {}, rateText(quote.units)),
        ` por USD · ${rateNames[quote.source]}`, quote.source !== 'manual'
          ? ` · ${rateDate(quote.date)}${currency.unavailable ? ' · Tasa guardada' : ''}` : null)
      : el('span', {}, 'Tasa no disponible. ',
        cashier() ? 'Consulta con la administración.'
          : el('a', { href: '#settings/currency', onclick: () => modal.close() }, 'Revisar configuración de moneda')));
    const preview = el('p', { class: 'mute', role: 'status' });
    const selectedAccount = () => accounts.find((a) => a.id === account.value);
    function updatePreview() {
      const selected = selectedAccount();
      if (!selected) { preview.textContent = ''; return; }
      try {
        const { creditCents } = paymentAmounts(selected.currency, amount.valueAsNumber, rate);
        const bs = bolivares(creditCents / 100);
        const usd = quote ? `USD ${money(selected.currency === 'USD' ? amount.valueAsNumber : creditCents / 100 / rate)}` : null;
        const display = usd && currency.settings.primary === 'USD'
          ? `${usd} · ${bs}`
          : [bs, usd].filter(Boolean).join(' · ');
        const cash = shift && method.value && isCashMethod(method.value);
        preview.textContent = `Recarga de la terminal: ${display}${cash ? ` · Efectivo en ${shift.drawerName}` : ''}`;
      } catch { preview.textContent = 'Recarga de la terminal: —'; }
    }
    function updateAccount() {
      const { currency, methods = [] } = selectedAccount() ?? {};
      const inDollars = currency === 'USD';
      if (methods.length === 1) method.replaceChildren(el('option', { value: methods[0] }, methods[0]));
      else method.replaceChildren(el('option', { value: '', disabled: true, selected: true }, 'Selecciona un tipo de pago'),
        ...methods.map((name) => el('option', { value: name }, name)));
      method.disabled = amount.disabled = !currency;
      amountText.textContent = currency ? `Importe recibido en ${inDollars ? 'USD' : 'Bs'}` : 'Importe recibido';
      rateLabel.hidden = !inDollars;
      if (inDollars) amount.removeAttribute('max');
      else amount.max = MAX_RECHARGE;
      updatePreview();
    }
    account.onchange = updateAccount;
    method.addEventListener('change', updatePreview);
    amount.oninput = updatePreview;
    updateAccount();
    formDialog(title, [
      el('label', {}, 'Cuenta receptora', account),
      el('label', {}, 'Tipo de pago', method),
      el('label', {}, amountText, amount),
      rateLabel,
      el('label', {}, 'Referencia del pago (opcional)', el('input', { name: 'reference', type: 'text', maxlength: 80 })),
      preview,
    ], 'Confirmar cobro y generar PIN', async (fields) => {
      const { currency: paidIn } = selectedAccount();
      if (paidIn === 'USD' && !quote) throw new Error('Configura una tasa antes de confirmar un cobro en dólares.');
      const result = await post(`terminals/${t.id}/sessions`, {
        ...fields, amount: amount.valueAsNumber, expectedRateUnits: paidIn === 'USD' ? quote.units : undefined,
        shiftId: shift?.id, requestId,
      });
      if (result.pin) showPin(result);
      else openModal('Cobro ya registrado', el('p', {}, `La recarga de ${result.name} ya está registrada. Consulta el estado de la terminal.`));
    });
  }
  function configureGames(t) {
    const searchText = (value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
    const disabled = new Set(t.disabledGameIds);
    const options = [...GAMES].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((game) => {
      const input = el('input', { type: 'checkbox', checked: !disabled.has(game.id), value: game.id });
      return { input, label: el('label', {}, input, game.name), name: searchText(game.name) };
    });
    const list = el('div', { class: 'terminal-games', role: 'group', 'aria-label': 'Juegos habilitados' }, options.map(({ label }) => label));
    const search = el('input', { type: 'search', placeholder: 'Buscar juego', 'aria-label': 'Buscar juego', oninput: () => {
      const query = searchText(search.value.trim());
      for (const { label, name } of options) label.hidden = !name.includes(query);
    } });
    formDialog(`Configurar juegos · ${t.name}`, [
      el('p', {}, 'Desmarca los juegos que quieras ocultar en esta máquina. Los juegos deshabilitados en el catálogo general tampoco estarán disponibles.'),
      search,
      list,
    ], 'Guardar cambios', async () => {
      const disabledGameIds = options.filter(({ input }) => !input.checked).map(({ input }) => input.value);
      await post(`terminals/${t.id}/games`, { disabledGameIds });
      modal.close();
      toast(`Juegos guardados · ${t.name}`);
    });
  }
  function create() {
    formDialog('Crear terminal', [
      el('label', {}, 'Nombre de la terminal', el('input', { name: 'name', type: 'text', maxlength: 40, placeholder: 'VLT-01', required: true })),
      el('label', {}, 'Contraseña de la terminal', el('input', { name: 'password', type: 'password', minlength: 8, maxlength: 128, autocomplete: 'new-password', required: true })),
      el('p', { class: 'mute' }, `En la máquina, entra en /terminal con la agencia ${ME.username}, el nombre de la terminal y esta contraseña.`),
    ], 'Crear terminal', async (fields) => {
      const t = await post('terminals', fields);
      modal.close();
      toast(`Terminal creada · ${t.name}`);
    });
  }

  search.oninput = () => { if (data) drawPayments(); };
  const pendingCard = card('Retiros pendientes', 'Busca la referencia del ticket para verificar el saldo en caja.', pending, search);
  pendingCard.classList.add('terminal-pending-card');
  view.replaceChildren(el('div', { class: 'terminals-view' },
    el('header', { class: 'terminals-header' },
      el('h1', {}, 'Terminales'),
      cashier() ? null : action('+ Crear terminal', create)),
    cashNotice,
    el('section', { class: 'terminal-machines', 'aria-labelledby': 'terminal-machines-title' },
      el('div', { class: 'terminal-machines-header' },
        el('h2', { id: 'terminal-machines-title' }, 'Máquinas'),
        action('Actualizar', ({ currentTarget }) => load(currentTarget).catch((err) => toast(err.message, 'error')), 'btn sm terminal-quiet')),
      machines),
    pendingCard,
    card('Sesiones liquidadas', 'Últimos 50 cierres', recent),
  ));
  await load();
  if (section === 'retiros' && pendingCard.isConnected) {
    const heading = pendingCard.querySelector('h2');
    heading.tabIndex = -1;
    pendingCard.scrollIntoView({ block: 'start' });
    heading.focus({ preventScroll: true });
  }
  const timer = setInterval(() => {
    if (!machines.isConnected) clearInterval(timer);
    else if (!document.hidden) load().catch((err) => {
      if (err.status === 401) { clearInterval(timer); boot(); }
    });
  }, 3500);
}

// ───────────── Finanzas ─────────────
async function accounting() {
  const accountBody = el('div', { class: 'card-b flush' });
  const paymentBody = el('div', { class: 'card-b flush' });
  const filter = el('select', { 'aria-label': 'Filtrar cobros por cuenta' });
  const more = el('button', { class: 'btn sm', type: 'button', hidden: true }, 'Ver cobros anteriores');
  const moreRow = el('div', { class: 'card-b', hidden: true }, more);
  const newAccount = el('button', { class: 'btn primary', type: 'button', onclick: () => editAccount() }, 'Agregar cuenta');
  const accountLabel = (a) => ME.role === 'owner' ? `${a.name} · ${a.agency}` : a.name;
  let payments = [];
  let nextBefore = null;
  let primaryCurrency = 'VES';

  async function load(before) {
    const query = new URLSearchParams();
    const accountId = filter.value;
    if (accountId) query.set('account', accountId);
    if (before) query.set('before', before);
    const { accounts, payments: page, nextBefore: next, primaryCurrency: primary } = await api(`/admin/api/accounting?${query}`);
    if (!accountBody.isConnected) return;
    primaryCurrency = primary;
    payments = before ? payments.concat(page) : page;
    nextBefore = next;
    moreRow.hidden = more.hidden = nextBefore === null;
    filter.replaceChildren(el('option', { value: '' }, 'Todas las cuentas'),
      ...accounts.map((a) => el('option', { value: a.id }, `${accountLabel(a)} · ${a.currency}`)));
    filter.value = accountId;
    accountBody.replaceChildren(table(['Cuenta', 'Entidad', 'Moneda', 'Tipos de pago', 'Estado', { label: 'Cobrado', num: true }, ''],
      accounts.map((a) => ({ cells: [
        el('strong', {}, accountLabel(a)), a.bank || '—', a.currency, a.methods.join(', '),
        el('span', { class: `chip ${a.active ? 'good' : 'neutral'}` }, a.active ? 'Activa' : 'Inactiva'),
        currencyAmount(a.currency, a.receivedCents), a.editable
          ? el('button', { class: 'btn sm', type: 'button', 'aria-label': `Editar ${a.name} (${a.currency})`, onclick: () => editAccount(a) }, 'Editar')
          : null,
      ] }))));
    paymentBody.replaceChildren(table(['Fecha', 'Cuenta', 'Tipo de pago', { label: 'Cobrado', num: true }, 'Tasa (Bs por USD)',
      { label: 'Recarga', num: true }, 'Referencia', 'Terminal / sesión', 'Registrado por'], payments.map((p) => ({ cells: [
      dt(p.ts), p.accountName, p.method, currencyAmount(p.currency, p.amountCents),
      p.rateUnits === null ? '—' : el('span', {},
        rateFormat.format(p.rateUnits / 10_000), p.rateSource ? ` · ${rateNames[p.rateSource]}` : null),
      bolivares(p.credits), p.reference || '—', [p.terminal, ' · ', el('a', { class: 'mono', href: `#audit/rounds/player:${p.sessionId}` }, p.sessionId)],
      p.by,
    ] }))));
  }

  async function refresh(before) {
    filter.disabled = more.disabled = newAccount.disabled = true;
    try { await load(before); } catch (error) { toast(error.message, 'error'); }
    finally { filter.disabled = more.disabled = newAccount.disabled = false; }
  }

  function editAccount(account) {
    openForm(account ? 'Editar cuenta' : 'Agregar cuenta', [
      el('label', {}, 'Nombre de la cuenta', el('input', { name: 'name', maxlength: 60, required: true, value: account?.name })),
      el('label', {}, 'Banco o entidad (opcional)', el('input', { name: 'bank', maxlength: 60, value: account?.bank })),
      el('label', {}, 'Moneda', el('select', { name: 'currency', disabled: !!account },
        el('option', { value: 'VES', selected: (account?.currency ?? primaryCurrency) === 'VES' }, 'Bolívares (VES)'),
        el('option', { value: 'USD', selected: (account?.currency ?? primaryCurrency) === 'USD' }, 'Dólares (USD)'))),
      el('label', {}, 'Tipos de pago (separados por comas)', el('input', {
        name: 'methods', required: true, maxlength: 504, placeholder: 'Pago móvil, Transferencia, Punto de venta, Zelle',
        value: account?.methods.join(', '),
      })),
      el('p', { class: 'mute operations-help' }, 'Usa el tipo de pago «Efectivo» para que los cobros cuenten en el arqueo de caja.'),
      account ? el('label', { class: 'check-label' }, el('input', { type: 'checkbox', name: 'active', checked: account.active }), 'Cuenta activa') : null,
    ], 'Guardar cuenta', async ({ name, bank, currency, methods, active }) => {
      const path = account ? `/admin/api/accounting/accounts/${account.id}` : '/admin/api/accounting/accounts';
      await api(path, { method: 'POST', body: {
        name, bank, currency: account?.currency ?? currency,
        methods: methods.split(',').map((method) => method.trim()).filter(Boolean),
        active: account ? active === 'on' : true,
      } });
      modal.close();
      toast('Cuenta guardada', 'info', { replaceDuplicate: true });
      await refresh();
    });
  }

  filter.onchange = () => refresh();
  more.onclick = () => refresh(nextBefore);
  view.replaceChildren(
    viewHeader('Finanzas', newAccount),
    card('Cuentas receptoras', 'Total de cobros de recargas por cuenta, en su moneda original.', accountBody),
    card('Cobros de recargas', null, el('div', {}, paymentBody, moreRow), filter),
  );
  await load();
}

// ───────────── Rondas ─────────────
async function rounds(content, arg) {
  const st = { game: '', player: '', q: '', demo: '0', minWin: '' };
  if (arg?.startsWith('player:')) st.player = arg.slice(7);
  else if (arg) st.game = arg;
  const body = el('div', { class: 'card-b flush' });
  const load = async () => {
    const qs = new URLSearchParams(Object.entries({ ...st, limit: 200 }).filter(([, v]) => v !== ''));
    body.replaceChildren(roundsTable(await api(`/admin/api/rounds?${qs}`)));
  };
  const gameSel = el('select', { onchange: (e) => { st.game = e.target.value; load(); } }, el('option', { value: '' }, 'Todos'), GAMES.map((g) => el('option', { value: g.id, selected: g.id === st.game }, g.name)));
  const filters = el('div', { class: 'filters' },
    el('label', {}, 'Juego', gameSel),
    ME.role === 'owner' ? el('label', {}, 'Tipo', el('select', { onchange: (e) => { st.demo = e.target.value; load(); } }, el('option', { value: '0' }, 'Reales'), el('option', { value: '1' }, 'Demo'), el('option', { value: '' }, 'Todas'))) : null,
    el('label', {}, 'Ganancia mínima', el('input', { type: 'number', min: 0, step: '1', style: { width: '110px' }, onchange: (e) => { st.minWin = e.target.value; load(); } })),
    el('label', {}, 'Buscar', el('input', { type: 'text', placeholder: 'ID de ronda, sesión o terminal', onchange: (e) => { st.q = e.target.value; load(); } })),
    st.player ? el('button', { class: 'btn sm', type: 'button', onclick: () => { location.hash = 'audit/rounds'; } }, `${st.player} ✕`) : null,
  );
  content.replaceChildren(card('Historial de jugadas', 'Haz clic en una ronda para reproducirla desde su semilla.', body, filters));
  await load();
}

// ───────────── Juegos ─────────────
async function games(content) {
  const catalog = await api('/admin/api/games');
  if (!content.isConnected) return;
  GAMES = catalog;
  const owner = ME.role === 'owner';
  const BET_OPTS = [0.2, 0.4, 1, 2, 4, 10, 20, 40, 100];
  const sel = (g, key) => el('select', { onchange: async (e) => {
    const input = e.currentTarget;
    input.disabled = true;
    try {
      const result = await api(`/admin/api/games/${g.id}`, { method: 'POST', body: { [key]: Number(input.value) } });
      g[key] = result[key];
      toast('Guardado');
    } catch (err) {
      input.value = g[key];
      toast(err.message, 'error');
    } finally { input.disabled = false; }
  } },
    BET_OPTS.map((b) => el('option', { value: b, selected: g[key] === b }, money(b))));
  content.replaceChildren(
    el('div', { class: 'note', style: { marginBottom: '18px' } }, 'El RTP de cada juego es fijo y está definido por su matemática (hoja PAR). Este panel no permite alterar resultados ni el RTP por jugador o por día: es lo que hace los juegos auditables. Para cambiar la matemática hay que recalibrar, lo que genera una nueva versión con otro hash.'),
    el('div', { class: 'games' }, GAMES.map((g) => {
      const sw = el('button', {
        class: `switch ${g.enabled ? 'on' : ''}`, type: 'button', role: 'switch',
        'aria-label': g.name, 'aria-checked': String(g.enabled),
        onclick: async () => {
          sw.disabled = true;
          try {
            const result = await api(`/admin/api/games/${g.id}`, { method: 'POST', body: { enabled: !g.enabled } });
            g.enabled = result.enabled;
            sw.classList.toggle('on', g.enabled);
            sw.setAttribute('aria-checked', String(g.enabled));
            toast(g.enabled ? `${g.name} activado` : `${g.name} apagado`);
          } catch (err) { toast(err.message, 'error'); }
          finally { sw.disabled = false; }
        },
      });
      return el('div', { class: 'game' },
        el('div', { class: 'game-top' }, el('span', { class: 'gl', 'aria-hidden': 'true' }, g.cover[0]), el('div', {}, el('h3', {}, g.name), el('small', {}, g.tag)), owner ? sw : null),
        el('div', { class: 'game-b' },
          el('div', { class: 'kv' },
            g.par?.exact ? null : [el('span', {}, 'RTP objetivo'), el('span', {}, pct(g.targetRtp))],
            el('span', {}, g.par?.exact ? 'RTP exacto (PAR)' : 'RTP medido (PAR)'), el('span', {}, g.par?.exact ? (g.par.maxRtp > g.par.rtp + 1e-9 ? `${pct(g.par.rtp)}–${pct(g.par.maxRtp)}` : pct(g.par.rtp)) : g.par ? `${pct(g.par.rtp)} ± ${g.par.ci95.toFixed(2)}` : 'sin PAR'),
            el('span', {}, 'Frecuencia de premio'), el('span', {}, g.par ? pct(g.par.hitRate, 1) : '—'),
            el('span', {}, 'Función cada'), el('span', {}, g.par?.featureEvery ? `1 / ${g.par.featureEvery.toLocaleString('es')}` : '—'),
            el('span', {}, 'Volatilidad'), el('span', {}, g.par?.volatility || '—'),
            el('span', {}, 'Premio máximo'), el('span', {}, `${g.maxWin.toLocaleString('es')}x`),
            el('span', {}, 'Versión'), el('span', { class: 'mono', title: g.configHash }, short(g.configHash, 12)),
          ),
          g.par && !g.par.matches ? el('div', { class: 'note' }, 'La hoja PAR es de otra versión. Ejecuta npm run sim.') : null,
          el('div', { class: 'row' },
            el('label', { class: 'mute' }, 'Mín. ', owner ? sel(g, 'minBet') : money(g.minBet)),
            g.engine === 'roulette' ? null : el('label', { class: 'mute' }, 'Máx. ', owner ? sel(g, 'maxBet') : money(g.maxBet)),
            el('a', { class: 'btn sm', href: `#audit/par/${g.id}` }, 'Hoja PAR'),
            el('a', { class: 'btn sm', href: `/play/${g.id}`, target: '_blank', rel: 'noopener' }, 'Abrir ↗')),
        ));
    })),
  );
}

// ───────────── Hoja PAR ─────────────
async function par(content, id) {
  if (!id) {
    content.replaceChildren(card('Hojas PAR', 'Simulaciones de slots y cálculo exacto de ruletas', el('div', { class: 'card-b flush' }, table(
      ['Juego', 'Motor', { label: 'Giros simulados', num: true }, { label: 'RTP', num: true }, { label: 'IC 95%', num: true }, { label: 'Frec. premio', num: true }, { label: 'Función cada', num: true }, 'Volatilidad', 'Versión'],
      GAMES.map((g) => ({ data: g, cells: [g.name, g.engine, g.par?.exact ? 'Exacta' : g.par?.spins.toLocaleString('es') ?? '—', g.par?.maxRtp > g.par?.rtp + 1e-9 ? `${pct(g.par.rtp, 3)}–${pct(g.par.maxRtp, 3)}` : pct(g.par?.rtp, 3), g.par?.ci95 == null ? '—' : `±${g.par.ci95.toFixed(2)}`, pct(g.par?.hitRate, 1), g.par?.featureEvery ? `1/${g.par.featureEvery}` : '—', g.par?.volatility || '—', g.par ? el('span', { class: `chip ${g.par.matches ? 'good' : 'bad'}` }, g.par.matches ? 'vigente' : 'desactualizada') : '—'] })),
      { onRow: (g) => { location.hash = `audit/par/${g.id}`; } },
    ))));
    return;
  }
  const p = await api(`/admin/api/par/${id}`);
  const heading = el('header', { class: 'view-header' }, el('h2', { class: 'section-title' }, `Hoja PAR · ${p.name}`),
    el('a', { class: 'btn sm', href: '#audit/par' }, 'Todas las hojas'));
  if (p.exact) {
    content.replaceChildren(
      heading,
      card('RTP exacto por apuesta', 'Pagos brutos con devolución de la ficha incluida', el('div', { class: 'card-b flush' }, table(
        ['Apuesta', 'Pago base', 'Frecuencia de premio', 'RTP'],
        p.rows.map((row) => ({ cells: [row.label, `×${row.payout}`, pct(row.hitRate, 3), pct(row.rtp, 4)] })),
      ))),
      p.boost ? card('Multiplicadores del pleno', `${p.boost.count} números distintos por giro`, el('div', { class: 'card-b flush' }, table(
        ['Pago bruto', 'Peso'],
        Object.entries(p.boost.weights).map(([x, weight]) => ({ cells: [`×${x}`, weight] })),
      ))) : null,
      card('Identidad', null, el('div', { class: 'card-b kv' }, el('span', {}, 'Hash de configuración'), el('span', { class: 'mono' }, p.configHash))),
    );
    return;
  }
  const maxPct = Math.max(...p.distribution.map((d) => d.pct));
  content.replaceChildren(
    heading,
    p.matches ? null : el('div', { class: 'note', style: { marginBottom: '18px' } }, 'Esta hoja corresponde a otra versión de la matemática. Regénerala con npm run sim.'),
    el('div', { class: 'kpis' },
      kpi('RTP total', pct(p.rtp, 3), `IC 95%: ±${p.ci95.toFixed(3)} pp`),
      kpi('RTP juego base', pct(p.baseRtp), null),
      kpi('RTP funciones', pct(p.featureRtp), p.featureEvery ? `1 cada ${p.featureEvery.toLocaleString('es')} giros` : null),
      kpi('Frecuencia de premio', pct(p.hitRate, 2), `Desv. típica ${p.sd.toFixed(2)}x`),
      kpi('Volatilidad', p.volatility, `Premio máx. observado ${p.maxWinX.toFixed(0)}x`),
      kpi('Giros simulados', p.spins.toLocaleString('es'), `${dt(p.generatedAt)}`),
    ),
    card('Distribución de premios', 'Porcentaje de giros por tramo de ganancia (múltiplos de la apuesta)', el('div', { class: 'card-b dist' }, p.distribution.map((d) => el('div', { class: 'dist-row' }, el('span', {}, d.label), el('div', {}, el('div', { class: 'dist-bar', style: { width: `${Math.max(0.3, (d.pct / maxPct) * 100)}%` }, title: `${d.count.toLocaleString('es')} giros` })), el('span', { class: 'num' }, `${d.pct < 0.01 ? d.pct.toExponential(1) : d.pct.toFixed(2)}%`))))),
    card('Tabla de pagos vigente', `Escala de calibración ${p.scale.toFixed(6)} · pagos en unidades del motor`, el('div', { class: 'card-b flush' }, table(['Símbolo', 'Pagos'], Object.entries(p.paytable).map(([k, v]) => ({ cells: [k, v.join(' · ')] }))))),
    card('Identidad', null, el('div', { class: 'card-b kv' }, el('span', {}, 'Hash de configuración'), el('span', { class: 'mono' }, p.configHash), el('span', {}, 'Versión en servidor'), el('span', { class: 'mono' }, p.currentConfigHash))),
  );
}

// ───────────── Auditoría ─────────────
const AUDIT_TABS = [['#audit/rounds', 'Rondas'], ['#audit/par', 'Matemática (PAR)'], ['#audit', 'Auditoría']];

function audit(section, arg) {
  if (section === 'rounds') return sectionView('Auditoría', AUDIT_TABS, '#audit/rounds', (content) => rounds(content, arg));
  if (section === 'par') return sectionView('Auditoría', AUDIT_TABS, '#audit/par', (content) => par(content, arg));
  return sectionView('Auditoría', AUDIT_TABS, '#audit', ledger);
}

async function ledger(content) {
  let type = '';
  const body = el('div', { class: 'card-b flush' });
  const status = el('div', { class: 'card-b' }, el('span', { class: 'mute' }, 'Pulsa «Verificar ahora» para recalcular toda la cadena de hashes y reproducir las últimas 200 rondas.'));
  const load = async () => {
    const list = await api(`/admin/api/ledger?limit=200${type ? `&type=${type}` : ''}`);
    body.replaceChildren(table(['#', 'Fecha', 'Tipo', 'Detalle', 'Por', 'Hash'], list.map((e) => ({ cells: [
      el('span', { class: 'mono' }, e.seq), dt(e.ts), el('span', { class: 'chip neutral' }, e.type), describe(e), e.by || '—', el('span', { class: 'mono mute', title: e.hash }, short(e.hash, 12)),
    ] }))));
  };
  const verify = async () => {
    status.replaceChildren(el('span', { class: 'mute' }, 'Verificando…'));
    const r = await api('/admin/api/ledger/verify');
    status.replaceChildren(el('div', { class: `verify ${r.ok && !r.mismatches.length ? 'ok' : 'bad'}` },
      r.ok ? `✓ Cadena íntegra con ${r.count.toLocaleString('es')} eventos. ` : `✗ La cadena se interrumpe en el evento #${r.badSeq} (${r.reason}). `,
      `Rondas reproducidas: ${r.replayed}, discrepancias: ${r.mismatches.length}.`),
      r.head ? el('div', { class: 'mono mute ledger-head' }, `Hash del último evento: ${r.head}`) : null);
  };
  const sel = el('select', { onchange: (e) => { type = e.target.value; load(); } },
    el('option', { value: '' }, 'Todo salvo rondas'),
    el('option', { value: 'play_open' }, 'Recargas'), el('option', { value: 'play_cashout' }, 'Retiros'), el('option', { value: 'play_paid' }, 'Pagos en la agencia'),
    el('option', { value: 'cash_open' }, 'Aperturas de caja'), el('option', { value: 'cash_close' }, 'Cierres de caja'),
    el('option', { value: 'cash_count' }, 'Conteos de caja'), el('option', { value: 'cash_count_reset' }, 'Recuentos autorizados'),
    el('option', { value: 'cash_receive' }, 'Recepciones de efectivo'), el('option', { value: 'cash_deposit' }, 'Depósitos de efectivo'),
    el('option', { value: 'cash_reconcile' }, 'Conciliaciones electrónicas'),
    el('option', { value: 'cash_adjust' }, 'Movimientos de efectivo'),
    el('option', { value: 'admin' }, 'Acciones de administración'), el('option', { value: 'round' }, 'Rondas'),
    ME.role === 'owner' ? [
      el('option', { value: 'bcv_rates' }, 'Tasas del BCV'),
      el('option', { value: 'credit' }, 'Movimientos anteriores'),
      el('option', { value: 'player' }, 'Altas de jugadores'),
    ] : null);
  const owner = ME.role === 'owner';
  content.replaceChildren(
    owner ? card('Integridad del registro', 'Cada evento incluye el hash del anterior. Si se altera un evento, la verificación detecta que la cadena ya no coincide.', status,
      el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: verify }, 'Verificar ahora'), el('a', { class: 'btn', href: '/admin/api/ledger/export' }, 'Exportar registro (.jsonl)'))) : null,
    card('Eventos registrados', null, body, sel),
  );
  await load();
}
function describe(e) {
  if (e.type === 'bcv_rates') return `${rateDate(e.date)} · ${rateText(e.usd)} por USD · ${rateText(e.eur)} por EUR`;
  if (e.type === 'cash_drawer') return `Caja registrada · ${e.name}`;
  if (e.type === 'cash_open') return `Turno ${e.shiftId} · Fondo ${currencyAmount('VES', e.initial.VES)} · ${currencyAmount('USD', e.initial.USD)}`;
  if (e.type === 'cash_policy') return e.tolerance
    ? `Tolerancia de arqueo · ${currencyAmount('VES', e.tolerance.VES)} · ${currencyAmount('USD', e.tolerance.USD)}`
    : 'Aprobación por tolerancia desactivada';
  if (e.type === 'cash_close_request') return `Turno ${e.shiftId} · Arqueo enviado para aprobación`;
  if (e.type === 'cash_close_return') return `Turno ${e.shiftId} · Arqueo devuelto para recuento`;
  if (e.type === 'cash_count') return `Turno ${e.shiftId} · Conteo ${currencyAmount('VES', e.counted.VES)} · ${currencyAmount('USD', e.counted.USD)}`;
  if (e.type === 'cash_count_reset') return `Turno ${e.shiftId} · Recuento autorizado · ${e.reason}`;
  if (e.type === 'cash_receive') return `Turno ${e.shiftId} · Entrega ${e.transferId} recibida`;
  if (e.type === 'cash_deposit') return `Turno ${e.shiftId} · Depósito ${e.data.reference} · ${e.data.accountName}`;
  if (e.type === 'cash_reconcile') return `Conciliación registrada · Ref. ${e.data.reference} · ${e.data.day}`;
  if (e.type === 'cash_close') return `Turno ${e.shiftId} · Diferencia ${currencyAmount('VES', e.difference.VES)} · ${currencyAmount('USD', e.difference.USD)}`;
  if (e.type === 'cash_adjust') {
    const { currency, amountCents } = e.cashMovement;
    return `${e.direction === 'in' ? 'Entrada' : 'Salida'} · ${currencyAmount(currency, amountCents)} · ${e.reason}${e.destination ? ` · ${e.destination}` : ''}`;
  }
  const session = `${e.username || ''} · ${e.playerId}`;
  if (e.type === 'play_open') {
    const p = e.payment;
    const payment = p ? ` · ${currencyAmount(p.currency, p.amountCents)} vía ${p.method} · ${p.accountName}` : '';
    return `${session} · Recarga ${bolivares(e.amount)}${payment}`;
  }
  if (e.type === 'play_cashout') return `${session} · Retiro ${bolivares(e.amount)}`;
  if (e.type === 'play_paid') return `${session} · Pago registrado`;
  if (e.type === 'play_activate') return `${session} · Sesión activada`;
  if (e.type === 'play_pin') return `${session} · PIN renovado`;
  if (e.type === 'admin' && e.action === 'terminal_pin_recover') return `${session} · PIN consultado`;
  if (e.type === 'admin' && e.action === 'terminal_ticket_recover') return `Código de ticket recuperado · ${e.detail.reference}`;
  if (e.type === 'credit') return `${e.username || e.playerId}: ${e.amount >= 0 ? '+' : ''}${money(e.amount)}${e.note ? ` · ${e.note}` : ''}`;
  if (e.type === 'admin') return `${e.action}${e.target ? ` → ${e.target}` : ''}${e.detail ? ` ${JSON.stringify(e.detail)}` : ''}`;
  if (e.type === 'player') return `${e.action}: ${e.username}`;
  if (e.type === 'round') return `${e.roundId} · ${gameName(e.gameId)} · ${money(e.bet)} → ${money(e.win)}`;
  return '';
}

// ───────────── Configuración ─────────────
const SETTINGS_TABS = [['#settings/currency', 'Moneda'], ['#settings/security', 'Seguridad'], ['#settings/games', 'Juegos']];

function settings(section) {
  if (cashier()) return sectionView('Configuración', [], '#settings/security', securitySettings, 'settings-content');
  if (section === 'games') return sectionView('Configuración', SETTINGS_TABS, '#settings/games', games);
  if (section === 'security') return sectionView('Configuración', SETTINGS_TABS, '#settings/security', securitySettings, 'settings-content');
  return sectionView('Configuración', SETTINGS_TABS, '#settings/currency', currencySettings, 'settings-content');
}

function securitySettings(content) {
  const f = el('form', { class: 'form', style: { maxWidth: '380px' } },
    el('label', {}, 'Contraseña actual', el('input', { name: 'current', type: 'password', required: true, autocomplete: 'current-password' })),
    el('label', {}, 'Nueva contraseña (mín. 10)', el('input', { name: 'next', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
    el('button', { class: 'btn primary', type: 'submit' }, 'Cambiar contraseña'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/admin/api/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } }); toast('Contraseña cambiada'); f.reset(); }
    catch (err) { toast(err.message, 'error'); }
  });
  content.replaceChildren(card('Seguridad', `Sesión: ${ME.username} (${ME.role})`, el('div', { class: 'card-b' }, f)));
}

async function currencySettings(content) {
  const path = '/admin/api/currency';
  let data = await api(path);
  if (!content.isConnected) return;
  const quote = el('div', { class: 'card-b currency-quote', 'aria-live': 'polite' });
  const history = el('div', { class: 'card-b flush currency-history' });
  const sync = el('button', { class: 'btn sm', type: 'button' }, 'Consultar BCV');
  const save = el('button', { class: 'btn primary', type: 'submit' }, 'Guardar cambios');
  const feedback = el('p', { class: 'err', role: 'alert' });
  const describe = (source) => source === 'bcv-eur' ? 'por EUR' : 'por USD';

  function drawRates() {
    const { active, latest, syncedAt, unavailable } = data;
    const status = unavailable ? (latest ? 'BCV no disponible · se conservan las tasas guardadas' : 'BCV no disponible')
      : syncedAt ? `Consulta al BCV · ${rateDate(syncedAt)}` : 'Esperando la primera consulta al BCV';
    quote.replaceChildren(
      el('div', { class: 'currency-rate-main' },
        el('div', {},
          el('div', { class: 'currency-rate-value' }, active ? rateText(active.units) : 'Sin tasa disponible'),
          el('div', { class: 'mute' }, active
            ? `${describe(active.source)} · ${active.source === 'manual' ? 'Registrada' : 'Fecha de valor'} ${rateDate(active.date)}`
            : 'La tasa se mostrará cuando haya una publicación para la fecha seleccionada.')),
        el('span', { class: `chip ${active ? 'good' : 'neutral'}` }, rateNames[data.settings.source])),
      el('dl', { class: 'currency-official' }, ['usd', 'eur'].map((code) =>
        el('div', {}, el('dt', {}, rateNames[`bcv-${code}`]),
          el('dd', {}, latest ? `${rateText(latest[code])} por ${code.toUpperCase()} · ${rateDate(latest.date)}` : '—')))),
      el('p', { class: unavailable ? 'currency-sync warning' : 'currency-sync mute' }, status));
    history.replaceChildren(data.history.length
      ? table(['Fecha en Venezuela', 'Fuente', { label: 'Tasa', num: true }], data.history.map((entry) => ({ cells: [
        rateDate(entry.date), el('span', { class: 'chip neutral' }, rateNames[entry.source]),
        `${rateText(entry.units)} ${describe(entry.source)}`,
      ] })))
      : el('p', { class: 'empty' }, 'Las tasas aparecerán aquí a medida que se registren.'));
  }

  function choices(label, description, name, options) {
    return el('fieldset', { class: 'currency-field' }, el('legend', {}, label), el('p', { class: 'mute' }, description),
      el('div', { class: 'currency-options' }, options.map(([value, title, detail]) =>
        el('label', { class: 'currency-option' },
          el('input', { type: 'radio', name, value, checked: data.settings[name] === value }),
          el('span', {}, el('strong', {}, title), el('small', {}, detail))))));
  }

  const manual = el('input', { type: 'number', name: 'manualRate', min: '0.0001', step: '0.0001',
    value: data.settings.manualUnits ? data.settings.manualUnits / 10_000 : '' });
  const manualRow = el('label', { class: 'currency-manual' }, 'Tasa manual (Bs por USD)', manual);
  const effective = el('input', { type: 'checkbox', name: 'effectiveOnly', checked: data.settings.effectiveOnly });
  const form = el('form', { class: 'currency-form' },
    choices('Moneda de operación', 'Elige qué moneda se muestra primero al calcular una recarga.', 'primary', [
      ['USD', 'Dólares (USD)', `USD ${money(12.5)}`], ['VES', 'Bolívares (VES)', bolivares(12.5)],
    ]),
    card('Tasa de cambio', 'Tasa guardada para las recargas en dólares.', quote, sync),
    choices('Fuente de la tasa', 'Elige el valor en bolívares que se aplicará a cada dólar recibido.', 'source', [
      ['bcv-usd', rateNames['bcv-usd'], 'Valor oficial de 1 USD.'],
      ['bcv-eur', rateNames['bcv-eur'], 'Aplica el valor oficial de 1 EUR a cada USD.'],
      ['manual', rateNames.manual, 'Introduce el valor en bolívares por USD.'],
    ]),
    manualRow,
    el('label', { class: 'currency-preference' }, effective,
      el('span', {}, el('strong', {}, 'Usar la última tasa vigente'),
        el('small', {}, 'Aplica la última tasa vigente en Venezuela, aunque el BCV ya haya publicado una para el próximo día hábil.'))),
    el('div', { class: 'currency-actions' }, feedback, save));

  function updateForm() {
    const isManual = form.elements.source.value === 'manual';
    manualRow.hidden = manual.disabled = !isManual;
    manual.required = isManual;
    effective.disabled = isManual;
  }
  form.addEventListener('change', updateForm);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const { primary, source } = Object.fromEntries(new FormData(form));
    save.disabled = sync.disabled = true;
    feedback.textContent = '';
    try {
      data = await api(path, { method: 'POST', body: {
        primary, source, effectiveOnly: effective.checked, manualRate: manual.disabled ? undefined : manual.valueAsNumber,
      } });
      drawRates();
      toast('Configuración de moneda guardada');
    } catch (error) { feedback.textContent = error.message; }
    finally { save.disabled = sync.disabled = false; }
  });

  let loading = false;
  async function refresh(manually) {
    if (loading || save.disabled) return;
    loading = true;
    const previous = data;
    if (manually) {
      sync.disabled = save.disabled = true;
      sync.textContent = 'Consultando…';
    }
    try {
      const next = manually ? await api(`${path}/refresh`, { method: 'POST', body: {} }) : await api(path);
      if (content.isConnected && (manually || !save.disabled) && data === previous
        && JSON.stringify(next) !== JSON.stringify(previous)) {
        data = next;
        drawRates();
      }
    } catch (error) { if (manually) toast(error.message, 'error'); }
    finally {
      loading = false;
      if (manually) {
        sync.disabled = save.disabled = false;
        sync.textContent = 'Consultar BCV';
      }
    }
  }
  sync.addEventListener('click', () => refresh(true));
  const timer = setInterval(() => {
    if (!content.isConnected) clearInterval(timer);
    else if (!document.hidden) void refresh(false);
  }, 15_000);
  content.replaceChildren(
    el('header', { class: 'currency-heading' }, el('h2', {}, 'Moneda'),
      el('p', { class: 'mute' }, 'Configura la moneda y la tasa de cambio de tu operación.')),
    form, card('Historial de tasas', 'Últimas publicaciones consultadas y tasas manuales registradas.', history));
  updateForm();
  drawRates();
}

boot();
