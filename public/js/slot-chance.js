import { el, money } from './api.js';

const suits = { H1: '♠', H2: '♥', H3: '♣', H4: '♦' };
const dice = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function cardFace(code, artwork = null) {
  const [suit, rank] = code.split('~');
  const color = suit === 'H2' || suit === 'H4' ? ' red' : '';
  return el('span', { class: `chance-card${color}`, 'aria-label': `${rank} ${suits[suit]}` },
    el('b', {}, rank), artwork ?? el('span', { class: 'chance-suit', 'aria-hidden': 'true' }, suits[suit]));
}

function panelTitle(ctx, text) {
  ctx.status.textContent = text;
}

async function craps(f, ctx) {
  const rolls = el('div', { class: 'chance-dice' });
  ctx.body.append(rolls);
  const show = ([a, b], count) => {
    rolls.replaceChildren(
      el('span', { 'aria-label': String(a) }, dice[a - 1]),
      el('span', { 'aria-label': String(b) }, dice[b - 1]),
    );
    panelTitle(ctx, count === 0 ? `Punto ${f.point}` : `Punto ${f.point} · Tirada ${count} · Salió ${a + b}`);
  };
  const visible = [...f.rolls.keys()].filter((i) => i < 5 || i === f.rolls.length - 1);
  for (const i of visible) {
    show(f.rolls[i], i);
    await ctx.pause(i ? 245 : 550);
  }
  panelTitle(ctx, f.hit ? `Punto repetido · ×${f.multiplier}` :
    f.rolls.at(-1).reduce((a, b) => a + b) === 7 ? 'Salió siete' : 'Se agotaron las tiradas');
}

async function blackjack(f, ctx) {
  const cards = el('div', { class: 'chance-hand' });
  ctx.body.append(cards);
  for (const card of f.cards) {
    cards.append(cardFace(card));
    await ctx.pause(300);
  }
  panelTitle(ctx, f.wildReel === null ? `El crupier termina con ${f.total}` : `21 exactos · Rodillo comodín ${f.wildReel + 1}`);
}

function numberCell(n, className) {
  return el('span', { class: `chance-number ${className}` }, n);
}

async function bingo(f, ctx) {
  const cells = f.board.map((n) => numberCell(n, ''));
  ctx.body.append(el('div', { class: 'chance-grid bingo-grid' }, cells));
  for (let i = 0; i < f.drawn.length; i += 3) {
    const balls = f.drawn.slice(i, i + 3);
    panelTitle(ctx, `Bolas ${balls.join(' · ')}`);
    for (const n of balls) cells[f.board.indexOf(n)]?.classList.add('marked');
    await ctx.pause(105);
  }
  for (const line of f.lines) for (const index of line) cells[index].classList.add('matched');
  panelTitle(ctx, f.full ? 'Cartón lleno · 3 giros gratis' : f.free ? 'Línea · 1 giro gratis' : 'Cartón sin líneas');
}

async function loteria(f, ctx) {
  const cells = f.board.map((key) => el('div', { class: 'loteria-card' }, ctx.art(key), ctx.symbols[key].n));
  ctx.body.append(el('div', { class: 'chance-grid loteria-grid' }, cells));
  for (const key of f.drawn) {
    panelTitle(ctx, `¡${ctx.symbols[key].n}!`);
    cells[f.board.indexOf(key)]?.classList.add('marked');
    await ctx.pause(440);
  }
  for (const line of f.lines) for (const index of line) cells[index].classList.add('matched');
  panelTitle(ctx, f.full ? '¡Tablero lleno!' : `${f.lines.length} ${f.lines.length === 1 ? 'línea completa' : 'líneas completas'}`);
}

async function scratch(f, ctx) {
  const tiles = [];
  const remaining = new Set(f.values.keys());
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const reveal = (index) => {
    if (!remaining.delete(index)) return;
    const tile = tiles[index];
    tile.textContent = money(f.values[index] * ctx.bet);
    tile.setAttribute('aria-label', `Importe ${tile.textContent}`);
    tile.classList.add('revealed');
    if (!remaining.size) finish();
  };
  for (const index of f.values.keys()) {
    tiles.push(el('button', {
      type: 'button', class: 'scratch-tile', 'aria-label': `Raspar casilla ${index + 1}`,
      onclick: () => reveal(index),
    }, '✦'));
  }
  const revealAll = () => { for (const index of remaining) reveal(index); };
  const button = el('button', { type: 'button', class: 'chance-action', onclick: revealAll }, 'Revelar boleto');
  const grid = el('div', { class: 'chance-grid scratch-grid' }, tiles);
  grid.addEventListener('pointerdown', (event) => {
    if (event.target.hasPointerCapture(event.pointerId)) event.target.releasePointerCapture(event.pointerId);
    reveal(tiles.indexOf(event.target));
  });
  grid.addEventListener('pointermove', (event) => {
    if (event.buttons & 1) reveal(tiles.indexOf(document.elementFromPoint(event.clientX, event.clientY)));
  });
  ctx.body.append(grid, button);
  if (ctx.auto) {
    await ctx.pause(400);
    revealAll();
  } else button.focus({ preventScroll: true });
  await done;
  for (const index of f.matching) tiles[index].classList.add('matched');
  button.hidden = true;
  panelTitle(ctx, 'Tres importes iguales');
}

async function pachinko(f, ctx) {
  const rows = f.balls[0].path.length;
  const labels = ['×3', 'Oro', 'Cobre', 'Acero', '+1', 'Acero', 'Cobre', 'Oro', '×3'];
  const bins = labels.map((label) => el('span', {}, label));
  const chute = el('div', { class: 'pachinko-chute', 'aria-hidden': 'true' });
  const x = (row, right) => 50 + (right - row / 2) * 100 / (rows + 1);
  for (let row = 1; row <= rows; row++) {
    for (let pin = 0; pin < row; pin++) {
      chute.append(el('i', { class: 'pachinko-pin', style: { left: `${x(row - 1, pin)}%`, top: `${100 * row / (rows + 1)}%` } }));
    }
  }
  const ball = el('i', { class: 'pachinko-ball' });
  chute.append(ball);
  ctx.body.append(el('div', { class: 'pachinko-board' }, chute, el('div', { class: 'pachinko-bins' }, bins)));
  for (const [i, { path, bin }] of f.balls.entries()) {
    let right = 0;
    const steps = [{ left: '50%', top: '0%' }];
    for (const [row, step] of path.entries()) {
      right += step;
      steps.push({ left: `${x(row + 1, right)}%`, top: `${100 * (row + 1) / rows}%` });
    }
    panelTitle(ctx, `Bola ${i + 1}`);
    const animation = ball.animate(steps, { duration: ctx.time(630), fill: 'forwards' });
    await animation.finished.catch(() => {});
    bins[bin].classList.add('matched');
    panelTitle(ctx, `Bola ${i + 1} · ${labels[bin]}`);
    await ctx.pause(240);
    animation.cancel();
  }
  ball.hidden = true;
  panelTitle(ctx, `Tablero completo · ×${f.multiplier}`);
}

async function coins(f, ctx) {
  const coins = f.flips.map(({ value }) => el('span', { class: 'chance-coin' }, ctx.art('W'), el('b', {}, value)));
  ctx.body.append(el('div', { class: 'coin-tray' }, coins));
  for (const [i, { value, heads }] of f.flips.entries()) {
    const coin = coins[i];
    const flip = coin.animate([{ transform: 'rotateY(0)' }, { transform: 'rotateY(90deg)' }], { duration: ctx.time(130) });
    await flip.finished.catch(() => {});
    coin.replaceChildren(ctx.art(heads ? 'H1' : 'H2'), el('b', {}, heads ? `+${value}` : '×2'));
    coin.classList.add(heads ? 'marked' : 'cross');
    panelTitle(ctx, `Respin ${i + 1} · ${heads ? `Cara +${value}` : 'Cruz ×2'}`);
    await ctx.pause(240);
  }
  panelTitle(ctx, `Caras acumuladas · Multiplicador ×${f.multiplier}`);
}

async function keno(f, ctx) {
  const picks = new Set(f.picks);
  const cells = Array.from({ length: 80 }, (_, i) => numberCell(i + 1, picks.has(i + 1) ? 'picked' : ''));
  ctx.body.append(el('div', { class: 'chance-grid keno-grid' }, cells));
  for (const n of f.drawn) {
    cells[n - 1].classList.add(picks.has(n) ? 'matched' : 'drawn');
    panelTitle(ctx, `Sale el ${n}`);
    await ctx.pause(80);
  }
  panelTitle(ctx, `${f.hits.length} de ${f.picks.length} aciertos`);
}

async function baccarat(f, ctx) {
  const sides = ['player', 'banker'];
  const hands = sides.map((side, i) => {
    const cards = el('div', { class: 'chance-hand' });
    const label = el('b', {}, i === 0 ? 'Jugador' : 'Banca');
    const column = el('div', { class: 'baccarat-side' }, label, cards);
    return { side, cards, label, column };
  });
  ctx.body.append(el('div', { class: 'baccarat-table' }, hands.map(({ column }) => column)));
  for (let i = 0; i < Math.max(f.player.length, f.banker.length); i++) {
    for (const { side, cards } of hands) {
      if (f[side][i]) {
        cards.append(cardFace(f[side][i]));
        await ctx.pause(160);
      }
    }
  }
  for (const { side, column, label } of hands) {
    label.append(` · ${f[`${side}Total`]}`);
    column.classList.toggle('matched', f.winner === 'tie' || f.winner === side);
  }
  panelTitle(ctx, { tie: 'Empate', player: 'Gana jugador', banker: 'Gana banca' }[f.winner]);
}

const renderers = { craps, blackjack, bingo, loteria, scratch, pachinko, coins, keno, baccarat };

export async function showChanceBonus(wrap, feature, options) {
  const status = el('p', { class: 'chance-status', role: 'status' }, options.title);
  const body = el('div', { class: 'chance-body' });
  const award = el('b', { class: 'chance-award' });
  const panel = el('section', { class: 'chance-panel', 'aria-label': options.title }, status, body, award);
  const focus = document.activeElement;
  wrap.append(panel);
  try {
    await renderers[feature.type](feature, { ...options, status, body });
    if (feature.win > 0) award.textContent = `+${money(feature.win * options.bet)}`;
    await options.pause(1050);
  } finally {
    const restoreFocus = panel.contains(document.activeElement);
    panel.remove();
    if (restoreFocus) focus?.focus({ preventScroll: true });
  }
}
