const ballSymbols = ['H1', 'H2', 'H3', 'L1', 'L2'];
export const pachinkoBins = ['×3', 'Oro', 'Cobre', 'Acero', '+1', 'Acero', 'Cobre', 'Oro', '×3'];
export const cardSuits = { H1: '♠', H2: '♥', H3: '♣', H4: '♦' };
export const baccaratSides = { player: 'Jugador', banker: 'Banca' };

const coinFace = ({ heads, value }) => heads ? `Cara +${value}` : 'Cruz ×2';
const cardName = (code) => {
  const [suit, rank] = code.split('~');
  return `${rank} ${cardSuits[suit]}`;
};

export function describeChanceBoard(board, symbols) {
  if (board?.type === 'coins') {
    return board.flips.map(({ value }, i) => `Moneda ${i + 1}: ${i < board.count
      ? coinFace(board.flips[i]) : `valor ${value}`}`).join('. ');
  }
  if (board?.type === 'keno') {
    return `Marcados: ${board.picks.join(', ')}. Sorteados: ${board.drawn.join(', ') || 'ninguno'}. `
      + `Aciertos: ${board.hits.join(', ') || 'ninguno'}.`;
  }
  if (board?.type === 'baccarat') {
    return Object.entries(baccaratSides).map(([side, name]) => {
      const hand = board[side].map(cardName).join(', ') || 'sin cartas';
      const total = board.winner ? ` · Total ${board[`${side}Total`]}` : '';
      return `${name}: ${hand}${total}.`;
    }).join(' ');
  }
  if (!board?.board) return '';
  const completed = new Set(board.lines?.flat());
  const columns = board.type === 'bingo' ? 3 : 2;
  const cells = board.board.map((value, i) => {
    const name = symbols[value]?.n ?? value;
    const status = completed.has(i) ? ' (línea completa)' : board.drawn.includes(value) ? ' (marcada)' : '';
    return name + status;
  });
  return Array.from({ length: cells.length / columns }, (_, i) =>
    `Fila ${i + 1}: ${cells.slice(i * columns, (i + 1) * columns).join(', ')}.`).join(' ');
}

export function* chanceScenes({ frames, feature }, { cue, symbols }) {
  const { type } = feature;
  const bonus = (message, hold, content, extra = {}) => ({
    message, hold, chanceBoard: { type, ...content }, ...extra,
  });

  switch (type) {
    case 'blackjack': {
      for (const [i, code] of feature.cards.entries()) {
        const [suit, rank] = code.split('~');
        yield bonus(`Carta ${i + 1} · ${rank} ${cardSuits[suit]}`, 300,
          { cards: feature.cards, count: i + 1 }, { featureSound: !i });
      }
      const summary = feature.wildReel == null ? `El crupier termina con ${feature.total}`
        : `21 exactos · Rodillo comodín ${feature.wildReel + 1}`;
      yield bonus(summary, 1050, { cards: feature.cards, count: feature.cards.length });
      if (feature.wildReel != null) {
        // Exponer los rodillos originales antes de transformar la columna.
        yield { message: cue, hold: 120 };
        yield { frame: frames[1], wild: feature.wildReel, message: `Rodillo comodín ${feature.wildReel + 1}` };
      }
      break;
    }
    case 'bingo':
    case 'loteria': {
      const bingo = type === 'bingo';
      const { board, drawn, lines, full, free, win } = feature;
      if (bingo) {
        const grid = frames[0].grid.map((column, c) => column.map((_, row) => {
          const i = row * frames[0].grid.length + c;
          return `${ballSymbols[i % ballSymbols.length]}~${drawn[i]}`;
        }));
        yield { frame: { grid, wins: [], win: 0 }, message: cue, hold: 750, fresh: true, featureSound: true };
        yield { frame: frames[0], repeat: true, message: cue, hold: 0 };
      }
      const step = bingo ? 3 : 1;
      for (let i = 0; i < drawn.length; i += step) {
        const batch = drawn.slice(i, i + step);
        const message = bingo ? `Bolas ${batch.join(' · ')}` : `¡${symbols[batch[0]].n}!`;
        yield bonus(message, bingo ? 105 : 440,
          { board, drawn: drawn.slice(0, i + step), batch }, { featureSound: !bingo && !i });
      }
      const summary = bingo
        ? full ? 'Cartón lleno · 3 giros gratis' : free ? 'Línea · 1 giro gratis' : 'Cartón sin líneas'
        : full ? '¡Tablero lleno!' : `${lines.length} ${lines.length === 1 ? 'línea completa' : 'líneas completas'}`;
      yield bonus(summary, 1050, { board, drawn, lines }, { extraWin: win });
      for (const [i, frame] of frames.slice(1).entries()) {
        yield { frame, fresh: true, message: `Giro gratis ${i + 1} de ${free}` };
      }
      break;
    }
    case 'scratch': {
      const { values, matching, win } = feature;
      const revealed = new Set();
      yield bonus(cue, Infinity, { values, revealed }, { featureSound: true });
      yield bonus('Tres importes iguales', 1050, { values, revealed, matching }, { extraWin: win });
      break;
    }
    case 'pachinko': {
      const { balls, multiplier, win } = feature;
      const bins = [];
      for (const [i, { path, bin }] of balls.entries()) {
        yield bonus(`Bola ${i + 1}`, 630,
          { rows: path.length, bins: bins.slice(), path }, { featureSound: !i });
        bins.push(bin);
        yield bonus(`Bola ${i + 1} · ${pachinkoBins[bin]}`, 240,
          { rows: path.length, bins: bins.slice(), bin });
      }
      yield bonus(`Tablero completo · ×${multiplier}`, 1050,
        { rows: balls[0].path.length, bins }, { extraWin: win });
      break;
    }
    case 'coins': {
      const { flips, multiplier, win } = feature;
      for (const [index, flip] of flips.entries()) {
        yield bonus(`Respin ${index + 1}`, 130, { flips, count: index, turning: index }, { featureSound: !index });
        yield bonus(`Respin ${index + 1} · ${coinFace(flip)}`, 240, { flips, count: index + 1 });
      }
      yield bonus(`Caras acumuladas · Multiplicador ×${multiplier}`, 1050,
        { flips, count: flips.length, multiplier }, { extraWin: win });
      break;
    }
    case 'keno': {
      const { picks, drawn, hits, win } = feature;
      yield bonus(cue, 300, { picks, drawn: [], hits: [] }, { featureSound: true });
      for (const [index, number] of drawn.entries()) {
        const visible = drawn.slice(0, index + 1);
        yield bonus(`Sale el ${number}`, 80, { picks, drawn: visible, hits: hits.filter((hit) => visible.includes(hit)) });
      }
      yield bonus(`${hits.length} de ${picks.length} aciertos`, 1050, { picks, drawn, hits }, { extraWin: win });
      break;
    }
    case 'baccarat': {
      const { player, banker, playerTotal, bankerTotal, winner, win } = feature;
      const hands = { player: [], banker: [] };
      for (let index = 0; index < Math.max(player.length, banker.length); index++) {
        for (const [side, name] of Object.entries(baccaratSides)) {
          const card = feature[side][index];
          if (!card) continue;
          hands[side] = [...hands[side], card];
          yield bonus(`${name} · ${cardName(card)}`, 160, hands, { featureSound: index === 0 && side === 'player' });
        }
      }
      yield bonus({ tie: 'Empate', player: 'Gana jugador', banker: 'Gana banca' }[winner], 1050,
        { player, banker, playerTotal, bankerTotal, winner }, { extraWin: win });
      break;
    }
  }
}
