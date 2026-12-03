import { Container, Graphics, Rectangle, Sprite } from 'pixi.js';
import { money } from './api.js';
import { cardSuits, pachinkoBins } from './slot-arcade-chance.js';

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
    cards.slice(0, count).forEach((code, i) => {
      const [suit, rank] = code.split('~');
      const { x, y } = place(i);
      panel(content, x, y, w, h, { fill: 0xfff2d9, border: accent, radius: 6 });
      const color = suit === 'H2' || suit === 'H4' ? 0xa62c41 : 0x24232a;
      label(content, rank, x + w * 0.16, y + h * 0.19, w * 0.29, { color, align: 0, serif: true }).style.dropShadow = false;
      label(content, cardSuits[suit], x + w / 2, y + h * 0.63, w * 0.59, { color }).style.dropShadow = false;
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
    if (!next) return;
    if (current !== next) {
      current = next;
      for (const child of content.removeChildren()) child.destroy({ children: true });
      paint = null;
      if (next.type === 'blackjack') cards(next);
      else if (next.type === 'scratch') paint = scratch(next, round);
      else if (next.type === 'pachinko') paint = pachinko(next);
      else drawnBoard(next);
    }
    paint?.(now, round);
  };
}
