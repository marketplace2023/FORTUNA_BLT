import { Container, Graphics, Rectangle, Sprite } from 'pixi.js';
import { money } from './api.js';
import { baccaratSides, cardSuits, pachinkoBins } from './slot-arcade-chance.js';

export function chanceBoard(parent, board, textures, info, actions, palette, { panel, label, key, placeArt }) {
  const { width, height } = board;
  const accent = palette.accent;
  const tray = new Container({ x: board.x, y: board.y });
  const content = new Container();
  parent.addChild(tray);
  panel(tray, 0, 0, width, height, { fill: palette.frame, border: accent, radius: 14, weight: 3 });
  label(tray, info.theme.cue.toUpperCase(), width / 2, height * 0.1, Math.min(width * 0.05, height * 0.085),
    { color: accent, serif: true });
  tray.addChild(content);
  let current;
  let paint;
  let updateKeno;

  function grid(columns, rows, cellWidth, cellHeight, middle = 0.54) {
    const gap = Math.min(cellHeight, cellWidth) * 0.09;
    const left = (width - columns * (cellWidth + gap) + gap) / 2;
    const top = height * middle - (rows * (cellHeight + gap) - gap) / 2;
    return (index) => ({
      x: left + index % columns * (cellWidth + gap),
      y: top + Math.floor(index / columns) * (cellHeight + gap),
    });
  }

  function cards({ cards, count }) {
    const columns = Math.min(cards.length, 5);
    const rows = Math.ceil(cards.length / columns);
    const w = Math.min(width * 0.23, width * 0.9 / columns, height * 0.55 / rows / 1.38);
    const h = w * 1.38;
    const place = grid(columns, rows, w, h);
    cards.slice(0, count).forEach((code, i) => drawCard(code, place(i), w, h));
  }

  function drawCard(code, { x, y }, w, h) {
    const [suit, rank] = code.split('~');
    panel(content, x, y, w, h, { fill: 0xfff2d9, border: accent, radius: 6 });
    const color = suit === 'H2' || suit === 'H4' ? 0xa62c41 : 0x24232a;
    label(content, rank, x + w * 0.16, y + h * 0.19, w * 0.29, { color, align: 0, serif: true }).style.dropShadow = false;
    label(content, cardSuits[suit], x + w / 2, y + h * 0.63, w * 0.59, { color }).style.dropShadow = false;
  }

  function coins({ flips, count, turning, multiplier }) {
    const size = Math.min(width * 0.88 / flips.length, height * 0.36);
    const place = grid(flips.length, 1, size, size, 0.46);
    let rotating;
    flips.forEach(({ heads, value }, i) => {
      const { x, y } = place(i);
      const open = i < count;
      const coin = new Container({ x: x + size / 2, y: y + size / 2 });
      content.addChild(coin);
      coin.addChild(new Graphics().circle(0, 0, size * 0.48)
        .fill(open && heads ? accent : 0x263846)
        .stroke({ color: accent, width: open ? 3 : 1.5 }));
      const art = new Sprite(textures[open ? heads ? 'H1' : 'H2' : 'W']);
      art.anchor.set(0.5);
      placeArt(art, size * 0.83, size * 0.83);
      coin.addChild(art);
      label(content, open ? heads ? `+${value}` : '×2' : String(value),
        coin.x, height * 0.69, Math.min(size * 0.28, height * 0.074), { color: open ? accent : undefined });
      if (i === turning) rotating = coin;
    });
    if (multiplier !== undefined) {
      label(content, `Multiplicador ×${multiplier}`, width / 2, height * 0.85, height * 0.07, { color: accent });
    }
    return (now, round) => {
      if (rotating && !round.reducedMotion) {
        const progress = Math.min(1, (now - round.shownAt) / (round.advanceAt - round.shownAt));
        rotating.scale.x = Math.max(0.06, Math.cos(progress * Math.PI / 2));
      }
    };
  }

  function keno() {
    const h = height * 0.079;
    const w = Math.min(width * 0.085, h * 1.35);
    const place = grid(10, 8, w, h, 0.52);
    const cells = Array.from({ length: 80 }, (_, i) => {
      const { x, y } = place(i);
      const tile = new Graphics({ x, y });
      content.addChild(tile);
      const number = i + 1;
      const text = label(content, String(number), x + w / 2, y + h / 2, h * 0.57);
      text.style.dropShadow = false;
      let previous;
      return (picks, drawn, hits) => {
        const status = hits.has(number) ? 'hit' : drawn.has(number) ? 'drawn' : picks.has(number) ? 'pick' : '';
        if (status === previous) return;
        previous = status;
        tile.clear().roundRect(0, 0, w, h, 4)
          .fill(status === 'hit' ? accent : status === 'drawn' ? 0x404b84 : 0x171d3c)
          .stroke({ color: status === 'pick' || status === 'hit' ? accent : 0x6873a6, width: status === 'pick' ? 2.5 : 1 });
        if (status === 'drawn') tile.circle(w * 0.85, h * 0.23, h * 0.075).fill(accent);
        if (status === 'hit') tile.moveTo(w * 0.73, h * 0.23).lineTo(w * 0.79, h * 0.32).lineTo(w * 0.9, h * 0.13)
          .stroke({ color: palette.frame, width: 1.6 });
        text.style.fill = status === 'hit' ? palette.frame : 0xfff3dc;
      };
    });
    const status = label(content, '', width / 2, height * 0.9, height * 0.055, { color: accent });
    return ({ picks, drawn, hits }) => {
      const marked = new Set(picks);
      const called = new Set(drawn);
      const matches = new Set(hits);
      cells.forEach((update) => update(marked, called, matches));
      status.text = `${drawn.length} sorteados · ${hits.length} de ${picks.length} aciertos`;
    };
  }

  function baccarat(board) {
    const sideWidth = width * 0.44;
    const w = Math.min(sideWidth * 0.26, height * 0.34);
    const h = w * 1.38;
    const gap = w * 0.08;
    Object.entries(baccaratSides).forEach(([side, name], i) => {
      const x = width * 0.05 + i * width * 0.46;
      const highlight = board.winner === 'tie' || board.winner === side;
      panel(content, x, height * 0.23, sideWidth, height * 0.59,
        { fill: 0x482834, border: accent, radius: 8, weight: highlight ? 4 : 1 });
      const total = board.winner ? ` · ${board[`${side}Total`]}` : '';
      label(content, name + total, x + sideWidth / 2, height * 0.32, height * 0.068, { color: accent, serif: true });
      const left = x + (sideWidth - 3 * w - 2 * gap) / 2;
      board[side].forEach((code, card) => drawCard(code, { x: left + card * (w + gap), y: height * 0.56 - h / 2 }, w, h));
    });
  }

  function drawnBoard({ type, board: cells, drawn, lines, batch }) {
    const bingo = type === 'bingo';
    const size = bingo ? 3 : 2;
    const h = height * (bingo ? 0.19 : 0.31);
    const w = Math.min(width * (bingo ? 0.24 : 0.42), h * (bingo ? 1.28 : 1.7));
    const place = grid(size, size, w, h, 0.51);
    const matched = new Set(lines?.flat());
    cells.forEach((value, i) => {
      const { x, y } = place(i);
      const hit = drawn.includes(value);
      const completed = matched.has(i);
      const ink = completed ? palette.frame : undefined;
      panel(content, x, y, w, h,
        { fill: completed ? accent : 0x101c20, border: accent, radius: 6, weight: hit ? 4 : 1 });
      if (bingo) {
        label(content, completed || hit ? `${value} ✓` : String(value), x + w / 2, y + h / 2, h * 0.47, { color: ink });
      } else {
        const art = new Sprite(textures[value]);
        art.anchor.set(0.5);
        art.position.set(x + w / 2, y + h * 0.41);
        placeArt(art, w * 0.8, h * 0.73);
        content.addChild(art);
        label(content, info.symbols[value].n, x + w / 2, y + h * 0.86, Math.min(w * 0.1, h * 0.17),
          { color: ink ?? (hit ? accent : undefined) });
      }
    });
    if (batch) {
      const names = bingo ? batch.join('  ·  ') : info.symbols[batch[0]].n;
      label(content, names, width / 2, height * 0.9, height * 0.058, { color: accent });
    }
  }

  function scratch({ values, revealed, matching }, round) {
    const w = width * 0.26;
    const h = height * 0.17;
    const place = grid(3, 3, w, h, 0.48);
    const active = !matching && !round.scene.scratchAuto;
    const tiles = values.map((value, i) => {
      const tile = new Container(place(i));
      tile.hitArea = new Rectangle(0, 0, w, h);
      const face = new Graphics();
      tile.addChild(face);
      const text = label(tile, '', w / 2, h / 2, Math.min(w * 0.23, h * 0.5), { color: 0x27152e });
      text.style.dropShadow = false;
      content.addChild(tile);
      if (active) {
        tile.eventMode = 'static';
        tile.cursor = 'pointer';
        tile.accessible = true;
        tile.accessibleType = 'button';
        tile.accessibleTitle = `Raspar casilla ${i + 1}`;
        tile.accessiblePointerEvents = 'none';
        tile.on('pointertap', () => actions.scratch(i));
        tile.on('pointerdown', (event) => { if (!event.button) actions.scratch(i); });
        tile.on('pointermove', (event) => { if (event.buttons & 1) actions.scratch(i); });
      }
      let open;
      return () => {
        const next = revealed.has(i);
        if (open === next) return;
        open = next;
        face.clear().roundRect(0, 0, w, h, 6).fill(open ? matching?.includes(i) ? accent : 0xffeadb : 0xdab7d7)
          .stroke({ color: accent, width: matching?.includes(i) ? 4 : 1.5 });
        if (!open) {
          for (let x = 10; x < w - h * 0.36; x += 12) {
            face.moveTo(x, h * 0.72).lineTo(x + h * 0.36, h * 0.28);
          }
          face.stroke({ color: 0xffffff, alpha: 0.27, width: 2 });
        }
        text.text = open ? money(value * round.bet) : '✦';
      };
    });
    if (active) {
      key(content, width * 0.25, height * 0.81, width * 0.5, height * 0.15,
        'Revelar boleto', () => actions.scratch(), { size: Math.min(width * 0.052, height * 0.063) });
    }
    return () => tiles.forEach((reveal) => reveal());
  }

  function pachinko({ rows, bins, path, bin }) {
    const w = width * 0.87;
    const left = (width - w) / 2;
    const top = height * 0.18;
    const chute = height * 0.58;
    const binWidth = w / pachinkoBins.length;
    const pins = new Graphics();
    const pointX = (row, right) => width / 2 + (right - row / 2) * binWidth;
    for (let row = 0; row < rows; row++) {
      for (let pin = 0; pin <= row; pin++) pins.circle(pointX(row, pin), top + chute * (row + 0.5) / rows, binWidth * 0.067);
    }
    content.addChild(pins.fill(0x8eafb9));
    pachinkoBins.forEach((name, i) => {
      const x = left + i * binWidth;
      const hit = bins.includes(i);
      panel(content, x + 1, top + chute, binWidth - 2, height * 0.113,
        { fill: hit ? accent : 0x153946, border: accent, radius: 4, weight: 1 });
      label(content, name, x + binWidth / 2, top + chute + height * 0.056, binWidth * 0.28,
        { color: hit ? 0x15252d : 0xe3ffff });
    });
    if (!path && bin === undefined) return;
    const radius = Math.min(binWidth * 0.18, height * 0.035);
    const ball = new Graphics().circle(0, 0, radius).fill(0x7ad9ef)
      .stroke({ color: 0xe4ffff, width: 2 }).circle(-radius * 0.25, -radius * 0.28, radius * 0.31).fill(0xffffff);
    content.addChild(ball);
    if (!path) {
      ball.position.set(pointX(rows, bin), top + chute - radius);
      return;
    }
    let right = 0;
    const steps = [pointX(0, 0), ...path.map((move, i) => pointX(i + 1, right += move))];
    return (now, round) => {
      const progress = round.reducedMotion ? 1 : Math.max(0, Math.min(1, (now - round.shownAt) / (round.advanceAt - round.shownAt)));
      const step = progress * rows;
      const i = Math.min(rows - 1, Math.floor(step));
      ball.position.set(steps[i] + (steps[i + 1] - steps[i]) * (step - i), top + progress * (chute - radius));
    };
  }

  return (round, now) => {
    const next = round?.scene?.chanceBoard;
    tray.visible = Boolean(next) && (!round.transition || now < round.transition.start);
    if (!next) {
      current = null;
      updateKeno = null;
      return;
    }
    if (current !== next) {
      current = next;
      if (!updateKeno || next.type !== 'keno') {
        for (const child of content.removeChildren()) child.destroy({ children: true });
      }
      paint = null;
      if (next.type === 'blackjack') cards(next);
      else if (next.type === 'scratch') paint = scratch(next, round);
      else if (next.type === 'pachinko') paint = pachinko(next);
      else if (next.type === 'coins') paint = coins(next);
      else if (next.type === 'keno') {
        updateKeno ??= keno();
        updateKeno(next);
      }
      else if (next.type === 'baccarat') baccarat(next);
      else drawnBoard(next);
    }
    paint?.(now, round);
  };
}
