import { countSym, spinStrips } from './common.js';

const suits = ['H1', 'H2', 'H3', 'H4'];
const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const deck = Array.from({ length: 52 }, (_, i) => i);
const numbers = (size) => Array.from({ length: size }, (_, i) => i + 1);
const rank = (card) => card % 13 + 1;
const suit = (card) => suits[Math.floor(card / 13)];
const cardCode = (card) => `${suit(card)}~${ranks[card % 13]}`;

function sample(pool, count, rng) {
  const copy = pool.slice();
  for (let i = 0; i < count; i++) {
    const j = i + rng.int(copy.length - i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function pokerHand(cards) {
  const values = cards.map((card) => rank(card) === 1 ? 14 : rank(card)).sort((a, b) => a - b);
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const flush = cards.every((card) => suit(card) === suit(cards[0]));
  const lowAce = values[4] === 14 && values[3] === 5;
  const straight = counts.size === 5 && (values[4] - values[0] === 4 || lowAce);
  if (straight && flush) return values[0] === 10 ? 'royal' : 'straightFlush';
  if (groups[0] === 4) return 'four';
  if (groups[0] === 3 && groups[1] === 2) return 'full';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (groups[0] === 3) return 'three';
  if (groups[0] === 2) return groups[1] === 2 ? 'twoPair' : 'pair';
  return null;
}

function playPoker(m, rng) {
  const cards = sample(deck, m.cols * m.rows, rng);
  const row = Math.floor(m.rows / 2);
  const hand = cards.slice(row * m.cols, (row + 1) * m.cols);
  const grid = Array.from({ length: m.cols }, (_, c) =>
    Array.from({ length: m.rows }, (_, r) => cardCode(cards[r * m.cols + c])));
  const outcome = pokerHand(hand);
  const win = m.chance.pay[outcome] ?? 0;
  const wins = win ? [{ sym: cardCode(hand[0]), pay: win, pos: grid.map((_, c) => [c, row]) }] : [];
  return { grid, outcome, wins, mult: 1, win };
}

const die = (rng) => rng.int(6) + 1;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const pointRolls = numbers(36).map((i) => [Math.ceil(i / 6), (i - 1) % 6 + 1])
  .filter((roll) => [4, 5, 6, 8, 9, 10].includes(sum(roll)));

function craps(c, rng) {
  const rolls = [pointRolls[rng.int(pointRolls.length)]];
  const point = sum(rolls[0]);
  let total = 0;
  for (let i = 0; i < c.maxRolls; i++) {
    const roll = [die(rng), die(rng)];
    rolls.push(roll);
    total = sum(roll);
    if (total === point || total === 7) break;
  }
  const hit = total === point;
  const multiplier = hit ? c.multipliers[point] : 0;
  return { point, rolls, hit, multiplier, win: multiplier * c.pay.point };
}

function blackjackTotal(cards) {
  const hard = sum(cards.map((card) => Math.min(rank(card), 10)));
  return cards.some((card) => rank(card) === 1) && hard <= 11 ? hard + 10 : hard;
}

function blackjack(c, rng) {
  const shoe = sample(deck, 17, rng);
  const cards = shoe.slice(0, 2);
  while (blackjackTotal(cards) < 17) cards.push(shoe[cards.length]);
  const total = blackjackTotal(cards);
  return { cards: cards.map(cardCode), total, wildReel: total === 21 ? rng.int(c.cols) : null, win: 0 };
}

function marked(board, drawn, lines) {
  const hits = new Set(drawn);
  return lines.filter((line) => line.every((i) => hits.has(board[i])));
}

function bingo(c, rng) {
  const pool = numbers(c.pool);
  const board = sample(pool, 9, rng);
  const drawn = sample(pool, c.draws, rng);
  const lines = marked(board, drawn, [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]);
  const full = board.every((n) => drawn.includes(n));
  return { board, drawn, lines, full, free: full ? 3 : Number(lines.length > 0), win: full ? c.pay.full : 0 };
}

function loteria(c, rng) {
  const cards = ['H1', 'H2', 'H3', 'L1', 'L2', 'L3'];
  const board = sample(cards, 4, rng);
  const drawn = sample(cards, c.draws, rng);
  const lines = marked(board, drawn, [[0, 1], [2, 3], [0, 2], [1, 3]]);
  const full = lines.length === 4;
  return { board, drawn, lines, full, win: lines.length * c.pay.line + (full ? c.pay.full : 0) };
}

function scratch(c, rng) {
  const award = rng.pick(c.ticketTable);
  const others = sample(c.ticketTable.keys.filter((key) => key !== award), 3, rng);
  const values = sample([award, award, award, ...others.flatMap((key) => [key, key])], 9, rng);
  return { values: values.map((key) => c.pay[key]), matching: values.flatMap((key, i) => key === award ? [i] : []), win: c.pay[award] };
}

function pachinko(c, rng) {
  const balls = [];
  let count = c.balls;
  let subtotal = 0;
  let multiplier = 1;
  for (let i = 0; i < count; i++) {
    const path = Array.from({ length: c.rows }, () => rng.int(2));
    const bin = sum(path);
    const slot = c.bins[bin];
    balls.push({ path, bin });
    if (slot.extra) count = Math.min(count + 1, c.maxBalls);
    if (slot.mult) multiplier *= slot.mult;
    subtotal += c.pay[slot.pay] ?? 0;
  }
  return { balls, multiplier, win: subtotal * multiplier };
}

function coins(c, rng) {
  const count = c.minCoins + rng.int(c.maxCoins - c.minCoins + 1);
  const flips = Array.from({ length: count }, () => ({ value: rng.int(c.maxValue) + 1, heads: rng.int(2) === 0 }));
  const subtotal = sum(flips.filter(({ heads }) => heads).map(({ value }) => value));
  const multiplier = c.crossMult ** flips.filter(({ heads }) => !heads).length;
  return { flips, multiplier, unit: c.pay.unit, win: subtotal * multiplier * c.pay.unit };
}

function keno(c, rng) {
  const pool = numbers(c.pool);
  const picks = sample(pool, c.picks, rng).sort((a, b) => a - b);
  const drawn = sample(pool, c.draws, rng);
  const hits = picks.filter((n) => drawn.includes(n));
  return { picks, drawn, hits, win: c.pay[hits.length] ?? 0 };
}

function baccaratValue(card) {
  return rank(card) >= 10 ? 0 : rank(card);
}

function baccaratTotal(cards) {
  return sum(cards.map(baccaratValue)) % 10;
}

function baccarat(c, rng) {
  const shoe = sample(deck, 6, rng);
  const player = [shoe[0], shoe[2]];
  const banker = [shoe[1], shoe[3]];
  const p = baccaratTotal(player);
  const b = baccaratTotal(banker);
  if (p < 8 && b < 8) {
    if (p <= 5) {
      player.push(shoe[4]);
      const third = baccaratValue(shoe[4]);
      if (b <= 2 || (b === 3 && third !== 8) || (b === 4 && third >= 2 && third <= 7)
          || (b === 5 && third >= 4 && third <= 7) || (b === 6 && (third === 6 || third === 7))) banker.push(shoe[5]);
    } else if (b <= 5) banker.push(shoe[4]);
  }
  const playerTotal = baccaratTotal(player);
  const bankerTotal = baccaratTotal(banker);
  const winner = playerTotal === bankerTotal ? 'tie' : playerTotal > bankerTotal ? 'player' : 'banker';
  return { player: player.map(cardCode), banker: banker.map(cardCode), playerTotal, bankerTotal, winner, win: c.pay[winner] };
}

const bonuses = { craps, blackjack, bingo, loteria, scratch, pachinko, coins, keno, baccarat };

export function playChanceLines(m, rng, evaluate) {
  const c = m.chance;
  const frames = [];
  let feature = null;
  if (c.kind === 'poker') {
    frames.push(playPoker(m, rng));
  } else {
    const spin = () => spinStrips(m.strips.base, m.rows, rng).grid;
    const grid = spin();
    frames.push(evaluate(m, grid));
    const triggered = c.symbol ? countSym(grid, c.symbol) >= c.min : rng.int(10000) < c.per10k;
    if (triggered) {
      feature = { type: c.kind, ...bonuses[c.kind](c, rng) };
      if (feature.wildReel != null) {
        const wild = grid.map((col, i) => i === feature.wildReel ? col.map(() => 'W') : col);
        // El rodillo se transforma antes de liquidar el giro.
        frames[0] = { ...frames[0], wins: [], win: 0, full: false };
        frames.push(evaluate(m, wild));
      }
      for (let i = 0; i < (feature.free ?? 0); i++) frames.push(evaluate(m, spin()));
    }
  }
  const win = (feature?.win ?? 0) + sum(frames.map((frame) => frame.win));
  return { engine: 'lines', frames, feature, win: Math.min(win, m.maxWin), capped: win > m.maxWin };
}
