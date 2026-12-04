import { api, money, el, toast } from './api.js';
import { initTerminal } from './terminal.js';

let me = null;
let games = [];
let filter = 'all';
let page = 0;
let pageSize = 1;
const terminalPage = /^\/terminal\/?$/.test(location.pathname);
const cabinetCovers = new Set([
  'club-frutal', 'fortunazoo', 'ruleta-eclipse', 'hipodromo-royale', 'recta-final',
  'koi-dorado', 'panda-zen', 'frutas-neon', 'dragon-jade', 'templo-jaguar',
  'oceano-perlas', 'noche-catrinas', 'samurai-viento',
]);
const illustratedCovers = {
  'club-frutal': {
    className: 'themed-card',
    background: "#102723 url('/assets/club-frutal/cover.webp') center / cover",
    showSymbols: false,
  },
  'hipodromo-royale': { className: 'racing-card', background: "linear-gradient(0deg, #132d20, transparent 80%), url('/assets/racing/grounds.png') center / cover" },
  'recta-final': { className: 'racing-card', background: "linear-gradient(0deg, #09241e, transparent 80%), url('/assets/recta-final/portada.webp') center / cover", showSymbols: false },
  'panda-zen': { className: 'panda-card', background: "linear-gradient(0deg, #1c382b, transparent 75%), url('/assets/panda/garden.png') left top / cover" },
  'koi-dorado': { className: 'koi-card', background: "linear-gradient(0deg, #052a27 0%, transparent 60%), url('/assets/koi/scene.png') center 15% / cover" },
  'frutas-neon': { className: 'neon-card', background: "linear-gradient(0deg, #0c1723, transparent 70%), url('/assets/neon/arcade.png') center / cover" },
  'dragon-jade': { className: 'dragon-card', background: "linear-gradient(0deg, #203d2e, transparent 75%), url('/assets/dragon/sanctuary.png') 85% top / cover" },
  'faraon-dorado': { className: 'pharaoh-card', background: "linear-gradient(0deg, #102238, transparent 75%), url('/assets/pharaoh/temple.png') left top / cover" },
  'noche-catrinas': { className: 'catrina-card', background: "linear-gradient(0deg, #341e32, transparent 75%), url('/assets/catrina/plaza.png') 10% top / cover" },
  'oceano-perlas': { className: 'ocean-card', background: "linear-gradient(0deg, #12394f, transparent 75%), url('/assets/ocean/kingdom.png') right top / cover" },
  'samurai-viento': { className: 'samurai-card', background: "linear-gradient(0deg, #2b372a, transparent 75%), url('/assets/samurai/pass.png') 10% top / cover" },
  'templo-jaguar': { className: 'jaguar-card', background: "linear-gradient(0deg, #1d3525, transparent 75%), url('/assets/jaguar/temple.png') 10% top / cover" },
  'fiesta-dulce': { className: 'sweet-card', background: "linear-gradient(0deg, #f4e3d1, transparent 70%), url('/assets/sweet/patisserie.png') right top / cover" },
};

const $ = (s) => document.querySelector(s);
const dlg = $('#authDlg');
const heroDemo = $('#heroDemo');
const demoBtn = $('#demoBtn');

async function init() {
  if (terminalPage) {
    document.body.classList.add('terminal-mode');
    $('.brand').href = '/terminal';
    initCatalogPager();
    await initTerminal((list) => {
      if (list === null) page = 0;
      games = list;
      renderGrid();
    });
    return;
  }
  const header = $('.top');
  const hero = $('.hero');
  const syncHeaderHeight = () => {
    hero.style.setProperty('--header-height', `${header.getBoundingClientRect().height}px`);
  };
  syncHeaderHeight();
  new ResizeObserver(syncHeaderHeight).observe(header, { box: 'border-box' });

  hero.hidden = false;
  for (const selector of ['#juegos', '.trust', '.foot']) $(selector).hidden = false;
  const [site, user, list] = await Promise.all([api('/api/site'), api('/api/me'), api('/api/games')]);
  document.querySelectorAll('[data-site]').forEach((n) => (n.textContent = site.name));
  document.title = site.name;
  me = user;
  games = list;
  renderAccount();
  renderGrid();
  if (new URLSearchParams(location.search).has('login')) openAuth();
}

function renderAccount() {
  heroDemo.firstElementChild.textContent = me ? 'Elegir un juego' : 'Jugar en demo';
  $('.catalog-link').hidden = Boolean(me);
  $('#demo-note').hidden = Boolean(me);
  if (me) heroDemo.removeAttribute('aria-describedby');
  else heroDemo.setAttribute('aria-describedby', 'demo-note');
  heroDemo.disabled = false;
  const box = $('#account');
  box.replaceChildren();
  if (me?.demo) {
    box.append(
      el('span', { class: 'user' }, me.username),
      me.demo ? el('span', { class: 'tag-demo' }, 'Demo') : null,
      el('span', { class: 'balance' }, el('span', { class: 'coin' }, '$'), money(me.balance)),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: logout }, 'Salir'),
    );
  }
  box.append(
    el('a', { class: 'btn btn-sm top-link', href: '/admin' }, 'Agencia'),
    el('a', { class: 'btn btn-ghost btn-sm', href: '/terminal' }, 'Terminal'),
  );
}

function filteredGames() {
  return (games || []).filter((game) => filter === 'all' || game.engine === filter);
}

function initCatalogPager() {
  const catalog = $('#juegos');
  const grid = $('#grid');
  const pager = $('#catalogPager');
  const select = $('#terminalFilter');
  let columns = 1;
  select.append(...[...$('#chips').querySelectorAll('button')].map((button) =>
    el('option', { value: button.dataset.f }, button.textContent)));
  select.hidden = false;
  select.addEventListener('change', () => setFilter(select.value));

  new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    const minTileWidth = width < 450 ? 138 : 158;
    columns = Math.min(7, Math.max(1, Math.floor(width / minTileWidth)));
    const rows = Math.min(3, Math.max(1, Math.floor(height / 132)));
    grid.style.setProperty('--catalog-columns', columns);
    grid.style.setProperty('--catalog-rows', rows);
    const capacity = columns * rows;
    if (capacity === pageSize) return;
    const selected = grid.contains(document.activeElement)
      ? filteredGames().findIndex((game) => `/play/${game.id}` === document.activeElement.getAttribute('href'))
      : -1;
    page = Math.floor((selected < 0 ? page * pageSize : selected) / capacity);
    pageSize = capacity;
    if (grid.querySelector('.card')) renderGrid();
  }).observe(grid);

  function turnPage(step) {
    const next = page + step;
    if (next < 0 || next * pageSize >= filteredGames().length) return;
    page = next;
    renderGrid();
  }

  pager.addEventListener('click', (event) => {
    const button = event.target.closest('[data-page-step]');
    if (button) turnPage(Number(button.dataset.pageStep));
  });
  document.addEventListener('keydown', (event) => {
    if (catalog.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
      || document.querySelector('dialog[open]') || event.target.closest('input, select, textarea, [contenteditable]')) return;
    const cards = [...grid.querySelectorAll('.card')];
    if (!cards.length) return;
    const enterGrid = event.target === document.body || event.target === catalog;
    const index = cards.indexOf(event.target);
    if (enterGrid || index >= 0) {
      if (event.code === 'Space' || (enterGrid && event.key === 'Enter') || (event.repeat && event.key === 'Enter')) {
        event.preventDefault();
        if (!event.repeat) (cards[index] || cards[0]).click();
        return;
      }
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      if (pager.hidden) return;
      event.preventDefault();
      turnPage(event.key === 'PageUp' ? -1 : 1);
      if (enterGrid) grid.firstElementChild.focus({ preventScroll: true });
      return;
    }

    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!step) return;
    if (index < 0 && !enterGrid) return;
    event.preventDefault();
    const next = index < 0 ? cards[0] : cards[index + step];
    if (next) next.focus({ preventScroll: true });
    else if (event.key === 'ArrowRight' && index === cards.length - 1 && page * pageSize + cards.length < filteredGames().length) {
      turnPage(1);
      grid.firstElementChild.focus({ preventScroll: true });
    } else if (event.key === 'ArrowLeft' && index === 0 && page > 0) {
      turnPage(-1);
      grid.lastElementChild.focus({ preventScroll: true });
    }
  });
}

function renderGrid() {
  const grid = $('#grid');
  const focusedCard = grid.contains(document.activeElement) ? document.activeElement : null;
  grid.replaceChildren();
  const visibleGames = filteredGames();
  const count = visibleGames.length;
  if (terminalPage) {
    const pages = Math.ceil(count / pageSize);
    page = Math.min(page, Math.max(0, pages - 1));
    $('#catalogPager').hidden = pages < 2;
    $('#catalogPage').textContent = pages > 1 ? `Página ${page + 1} de ${pages}` : '';
    $('[data-page-step="-1"]').setAttribute('aria-disabled', String(page === 0));
    $('[data-page-step="1"]').setAttribute('aria-disabled', String(page >= pages - 1));
  } else {
    $('#games-count').textContent = count === 1 ? '1 juego' : `${count} juegos`;
  }
  if (!count) {
    const message = games === null ? 'Cargando juegos…'
      : terminalPage && !games.length ? 'Esta terminal no tiene juegos disponibles.'
        : 'No hay juegos disponibles en esta categoría.';
    grid.append(el('p', { class: 'catalog-status', role: 'status' }, message));
    if (focusedCard) $('#juegos').focus({ preventScroll: true });
    return;
  }
  const entries = terminalPage ? visibleGames.slice(page * pageSize, (page + 1) * pageSize) : visibleGames;
  for (const g of entries) {
    const t = g.theme;
    const [a, b, c, d] = g.cover;
    const cover = g.engine === 'roulette' && t.art
      ? { className: 'roulette-card', background: `linear-gradient(0deg, ${t.bg1}, transparent 75%), url("${t.art}") center / cover` }
      : illustratedCovers[g.id];
    const cabinetArt = terminalPage && cabinetCovers.has(g.id)
      ? `/assets/terminal-lobby/${g.id}.webp`
      : null;
    const coverBackground = cabinetArt ? t.bg1
      : cover?.background || t.scene || `radial-gradient(120% 90% at 50% 20%, ${t.bg2}, ${t.bg1})`;
    const themeClass = t.effect ? ' themed-card' : '';
    const art = cabinetArt || (t.effect && t.art);
    grid.append(
      el('a', { class: `card${themeClass}${cover ? ` ${cover.className}` : ''}`, href: `/play/${g.id}`, onclick: terminalPage ? undefined : (e) => go(e, g) },
        el('div', { class: 'cover', style: { background: coverBackground } },
          terminalPage ? null : el('span', { class: 'play-pill', 'aria-hidden': 'true' }, 'Jugar'),
          art ? el('img', { class: 'slot-cover-art', src: art, alt: '', loading: 'lazy', decoding: 'async' }) : cover?.showSymbols !== false && [
            el('span', { class: 'mini m1', 'aria-hidden': 'true' }, b),
            el('span', { class: 'mini m2', 'aria-hidden': 'true' }, c),
            d ? el('span', { class: 'mini m3', 'aria-hidden': 'true' }, d) : null,
            el('span', { class: 'big', 'aria-hidden': 'true' }, a),
          ],
          g.id === 'frutas-neon' && !cabinetArt ? el('span', { class: 'neon-cover-star', 'aria-hidden': 'true' }) : null,
          el('span', { class: 'title' }, g.name),
        ),
        terminalPage ? null : el('div', { class: 'card-body' },
          el('span', { class: 'card-tag' }, g.tag),
          el('div', { class: 'badges' },
            el('span', { class: 'badge rtp' }, g.engine === 'race' ? `Retorno teórico ≤${g.rtp.toFixed(0)}%` : `RTP ${g.rtp.toFixed(2)}${g.maxRtp > g.rtp + 1e-9 ? `–${g.maxRtp.toFixed(2)}` : ''}%`),
            g.volatility ? el('span', { class: 'badge' }, `Vol. ${g.volatility}`) : null,
            el('span', { class: 'badge' }, `Máx ${g.maxWin.toLocaleString('es')}x`),
          ),
        ),
      ),
    );
  }
  if (focusedCard) {
    const replacement = [...grid.children].find((card) => card.href === focusedCard.href);
    (replacement || grid.firstElementChild).focus({ preventScroll: true });
  }
}

function go(e, g) {
  if (me) return;
  e.preventDefault();
  sessionStorage.setItem('after-login', `/play/${g.id}`);
  openAuth();
}

function openAuth() {
  dlg.showModal();
}

function afterAuth(user) {
  me = user;
  dlg.close();
  renderAccount();
  const next = sessionStorage.getItem('after-login');
  sessionStorage.removeItem('after-login');
  if (next) location.href = next;
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST', body: {} });
  me = null;
  renderAccount();
}

async function demo() {
  if (demoBtn.disabled) return false;
  demoBtn.disabled = heroDemo.disabled = true;
  try {
    afterAuth(await api('/api/auth/demo', { method: 'POST', body: {} }));
    toast('Cuenta demo creada con 2.000 créditos');
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  } finally {
    demoBtn.disabled = heroDemo.disabled = false;
  }
}

demoBtn.addEventListener('click', demo);
heroDemo.addEventListener('click', async () => {
  sessionStorage.removeItem('after-login');
  if (me || await demo()) {
    const catalog = $('#juegos');
    catalog.focus({ preventScroll: true });
    catalog.scrollIntoView();
  }
});
function setFilter(nextFilter) {
  filter = nextFilter;
  page = 0;
  if (terminalPage) $('#terminalFilter').value = filter;
  $('#chips').querySelectorAll('.chip').forEach((chip) => {
    const selected = chip.dataset.f === filter;
    chip.classList.toggle('on', selected);
    chip.setAttribute('aria-pressed', String(selected));
  });
  renderGrid();
}

$('#chips').addEventListener('click', (e) => {
  const button = e.target.closest('.chip');
  if (button) setFilter(button.dataset.f);
});

init().catch((e) => {
  const status = $('#grid .catalog-status');
  if (!terminalPage && status) status.textContent = 'No se pudo cargar el catálogo. Recarga la página para intentarlo de nuevo.';
  toast(e.message, 'error');
});
