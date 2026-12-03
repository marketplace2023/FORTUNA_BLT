import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';

const ice = 0xeaf9ff;
const cyan = 0x66faec;
const ink = 0x0c1b37;
const gold = 0xffd470;
const muted = 0xb7d1ed;
const lane = [0xc43c61, 0x315baf, 0x007c81, 0x995217, 0x408037, 0x592fa2, 0xb32c31, 0x315d6f];
const chipColors = [0x2366a9, 0x7536a7, 0xc04255, 0x1a8472, 0xab561f, 0x465970, 0x9d2c73, 0x2b7039, 0x6d5016];
const gradient = (...colors) => new FillGradient({
  end: { x: 0, y: 1 }, colorStops: colors.map((color, i) => ({ color, offset: i / (colors.length - 1) })),
});
const night = gradient(0x1c3965, 0x142647, 0x0b162d);
const cells = gradient(0xd7f2fb, 0x9cbcd8);
const winnerCells = gradient(0xb0f9fd, 0x62b5c7);
const hitCells = gradient(0xffeca2, 0xe19d36);
const buttonFace = gradient(0x3b5c8c, 0x142a4e);

function plate(g, x, y, w, h, fill, stroke, radius = 7) {
  g.roundRect(x, y, w, h, radius).fill(fill);
  if (stroke) g.stroke({ color: stroke, width: 1 });
}

function drawChip(g, x, y, radius, color, selected) {
  g.circle(x, y + 2, radius).fill(0x071126);
  g.circle(x, y, radius).fill(color).stroke({ color: selected ? cyan : 0xd8e9fc, width: selected ? 2 : 1 });
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const edge = radius * .84;
    const start = angle - .13;
    g.moveTo(x + Math.cos(start) * edge, y + Math.sin(start) * edge)
      .arc(x, y, edge, start, angle + .13).stroke({ color: ice, width: radius * .19 });
  }
  g.circle(x, y, radius * .68).stroke({ color: ice, width: 1, alpha: .65 });
}

const format = new Intl.NumberFormat('es', { maximumFractionDigits: 4 });
const amount = n => format.format(n ?? 0);
const roundLabel = n => String(n).slice(-6);

export function createRaceCabinet(app) {
  const chrome = new Graphics();
  const media = new Sprite(Texture.EMPTY);
  media.anchor.set(.5);
  const face = new Graphics();
  const clockPaint = new Graphics();
  const items = new Container();
  app.stage.addChild(chrome, media, face, clockPaint, items);
  const pool = new Map();
  let focused;
  let model;
  let timerBounds;
  let showFocus = false;

  function caption(key, value, x, y, size, color = ice, limit = Infinity, anchor = .5) {
    const id = 'label:' + key;
    if (!pool.has(id)) {
      const node = new Text({ style: { fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '700' } });
      pool.set(id, node);
      items.addChild(node);
    }
    const node = pool.get(id);
    node.visible = true;
    node.text = value;
    node.anchor.set(anchor, .5);
    node.style.fontSize = size;
    node.style.fill = color;
    node.position.set(x, y);
    node.scale.set(1);
    if (node.width > limit) node.scale.set(limit / node.width);
  }

  function target(key, aria, x, y, w, h, action) {
    const id = 'button:' + key;
    if (!pool.has(id)) {
      const node = new Container();
      node.accessibleType = 'button';
      node.accessiblePointerEvents = 'none';
      node.on('pointertap', event => { if (!event.button && node.eventMode === 'static') node.activate(); });
      node.on('pointerover', () => { if (!showFocus) { focused = key; draw(); } });
      node.on('pointerout', () => { if (!showFocus) { focused = null; draw(); } });
      node.on('mouseover', () => { showFocus = true; focused = key; draw(); });
      node.on('mouseout', () => { showFocus = false; focused = null; draw(); });
      pool.set(id, node);
      items.addChild(node);
    }
    const node = pool.get(id);
    node.visible = true;
    node.accessible = Boolean(action);
    node.eventMode = action ? 'static' : 'none';
    node.cursor = action ? 'pointer' : 'default';
    node.hitArea = new Rectangle(0, 0, w, h);
    node.position.set(x, y);
    node.accessibleHint = aria;
    node.activate = action;
  }

  function button(key, text, x, y, w, h, action, active = false, aria = text) {
    plate(face, x, y, w, h, active ? winnerCells : action ? buttonFace : 0x263957,
      action && (active || focused === key) ? cyan : 0x63809e, 6);
    if (action) face.moveTo(x + 7, y + 3).lineTo(x + w - 7, y + 3).stroke({ color: ice, alpha: .24 });
    caption(key, text, x + w / 2, y + h / 2, Math.min(16, h * .42), active ? ink : action ? ice : muted, w - 8);
    target(key, aria, x, y, w, h, action);
  }

  function drawClock() {
    if (!timerBounds) return;
    const { x, y, w, h } = timerBounds;
    const { snapshot, now } = model;
    const remaining = snapshot ? Math.max(0, snapshot.closesAt - now()) : 0;
    const span = snapshot ? snapshot.closesAt - snapshot.openedAt : 100000;
    const value = Math.min(1, remaining / span);
    clockPaint.clear();
    plate(clockPaint, x, y, w, h, 0x070f22, 0x546d8a, 5);
    if (value > .01) clockPaint.roundRect(x + 2, y + 2, (w - 4) * value, h - 4, 3).fill(0x00766e);
    caption('clock', `CIERRE · ${Math.ceil(remaining / 1000)} s`,
      x + w / 2, y + h / 2, Math.min(15, h * .56), ice, w - 6);
  }

  function draw() {
    if (!model) return;
    for (const node of pool.values()) {
      node.visible = false;
      node.accessible = false;
      node.eventMode = 'none';
    }
    const { width: W, height: H } = app.screen;
    const narrow = W < 650;
    const compact = H < 490;
    const pad = narrow || compact ? 7 : 16;
    const w = Math.min(W - pad * 2, 1520);
    const x = (W - w) / 2;
    const header = compact || narrow ? 67 : 88;
    const stackedDeck = W < 500;
    const footer = stackedDeck ? 103 : compact || narrow ? 70 : 90;
    const bottom = H - pad;
    const top = pad + header + 5;
    const midH = bottom - footer - top - (narrow ? 18 : 5);
    const { snapshot, ready, status, chip, quotes, page, result, ticketTotal, shownBalance, actions, horseNames } = model;

    chrome.clear().rect(0, 0, W, H).fill(night);
    face.clear();
    const headerY = pad + 23;
    const serviceH = compact || narrow ? 27 : 33;
    const serviceW = narrow ? 49 : 76;
    caption('title', 'RECTA FINAL', x + 13, headerY, narrow ? 21 : Math.min(38, w * .042), ice, w - serviceW * 3 - 42, 0);
    button('lobby', 'Salir', x + w - serviceW - 9, headerY - serviceH / 2, serviceW, serviceH, actions.lobby);
    button('sound', model.sound ? 'Audio sí' : 'Audio no', x + w - (serviceW + 4) * 2 - 5,
      headerY - serviceH / 2, serviceW, serviceH, actions.sound, false, 'Cambiar sonido');
    button('help', 'Reglas', x + w - (serviceW + 4) * 3 - 5,
      headerY - serviceH / 2, serviceW, serviceH, actions.help);
    const barY = pad + (compact || narrow ? 40 : 51);
    const barH = header - (barY - pad) - 4;
    const section = Math.min(150, (w - 28) / 3);
    timerBounds = { x: x + section + 13, y: barY, w: w - section * 2 - 26, h: barH };
    button('board', snapshot ? `RONDA ${roundLabel(snapshot.program)}` : 'TABLERO',
      x + 9, barY, section, barH, actions.board, page === 'board', 'Ver tablero');
    button('video', page === 'video' ? 'Ocultar video' : 'Ver video', x + w - section - 9, barY, section, barH,
      actions.video, page === 'video', 'Alternar video');
    drawClock();

    const side = narrow ? 0 : Math.min(174, w * .16);
    const boardX = x + 9;
    const boardW = w - 18 - (side ? side + 7 : 0);
    const boardH = midH;
    plate(chrome, boardX, top, boardW, boardH, 0x0c1b35, 0x7e9ab8, 9);
    media.visible = page === 'video' && media.texture !== Texture.EMPTY;
    if (media.visible) {
      media.position.set(boardX + boardW / 2, top + boardH / 2);
      media.scale.set(Math.min((boardW - 12) / media.texture.width, (boardH - 10) / media.texture.height));
    }
    if (side) {
      const railX = boardX + boardW + 7;
      plate(chrome, railX, top, side, boardH, 0x13294d, 0x7e9ab8, 8);
      caption('rail', 'Llegadas', railX + side / 2, top + 18, 15);
      const step = Math.min(61, (boardH - 70) / 5);
      for (const [i, race] of (snapshot?.recent ?? []).entries()) {
        button(`recent${i}`, `${roundLabel(race.program)}  ·  ${race.winner} → ${race.place}`, railX + 6,
          top + 34 + i * step, side - 12, step - 3, () => actions.recent(race));
      }
      button('history', 'Historial', railX + 6, top + boardH - 33, side - 12, 27, actions.history);
    }

    if (page === 'board' || page === 'results') {
      const gx = boardX + 5;
      const gy = top + 4;
      const gridW = boardW - 10;
      const rowW = Math.max(narrow ? 58 : 86, gridW / 9);
      const dx = (gridW - rowW) / 8;
      const axisH = compact ? 18 : 24;
      const orderH = compact ? 24 : 31;
      const dy = (boardH - 8 - axisH - orderH) / 9;
      const columnX = gx + rowW;
      const headerY = gy + axisH;
      const orderY = headerY + 9 * dy;
      const [hoverFirst, hoverSecond] = focused?.split(':').map(Number) ?? [];
      const firstHorse = result?.winner ?? (hoverFirst || model.lastTicket?.first);
      const secondHorse = result?.place ?? (hoverSecond || model.lastTicket?.second);
      const winnerOnly = firstHorse === secondHorse;

      plate(face, gx, gy, rowW - 2, axisH + dy - 2, 0x233d65, 0x779ec0, 5);
      caption('first-axis', '1.º LUGAR', gx + (rowW - 2) / 2, gy + (axisH + dy - 2) / 2,
        narrow ? 11 : 15, ice, rowW - 8);
      plate(face, columnX, gy, dx * 8 - 2, axisH - 2, 0x233d65, 0x779ec0, 5);
      caption('second-axis', '2.º LUGAR', columnX + dx * 4 - 1, gy + (axisH - 2) / 2,
        narrow || compact ? 11 : 13, ice, dx * 8 - 8);

      for (let i = 1; i <= 8; i++) {
        for (const [axis, tx, ty, width, active] of [
          ['row', gx, headerY + i * dy, rowW, firstHorse === i],
          ['column', columnX + (i - 1) * dx, headerY, dx, !winnerOnly && secondHorse === i],
        ]) {
          const radius = width < 43 ? 4 : 7;
          plate(face, tx, ty, width - 2, dy - 2, lane[i - 1], 0xb6cae0, radius);
          if (active) face.roundRect(tx + 1, ty + 1, width - 4, dy - 4, radius)
            .stroke({ color: cyan, width: 2 });
          const center = tx + (width - 2) / 2;
          caption(axis + i, String(i), center, ty + (dy - 2) * .34, Math.min(29, dy * .55, width * .55));
          caption(axis + '-name' + i, horseNames[i - 1], center, ty + (dy - 2) * .76,
            Math.min(13, dy * .36), ice, width - 5);
        }
      }

      for (let first = 1; first <= 8; first++) {
        for (let second = 1; second <= 8; second++) {
          const key = `${first}:${second}`;
          const diagonal = first === second;
          const won = result?.winner === first && (diagonal || result.place === second);
          const tx = columnX + (second - 1) * dx;
          const ty = headerY + first * dy;
          const total = model.marked.get(key);
          const action = ready ? () => actions.add(first, second) : null;
          const active = firstHorse === first && secondHorse === second;
          const radius = dx < 43 ? 4 : 7;
          plate(face, tx, ty, dx - 2, dy - 2, won ? hitCells : diagonal ? winnerCells : cells,
            total ? 0x137a81 : 0x7393b1, radius);
          if (active) face.roundRect(tx + 1, ty + 1, dx - 4, dy - 4, radius)
            .stroke({ color: 0x09675f, width: 2 });
          if (total) {
            if (dx >= 54) drawChip(face, tx + 11, ty + dy / 2, Math.min(10, dy * .32), 0x2d4484);
            else face.circle(tx + 4, ty + 5, 2.5).fill(0x334282);
          }
          const value = quotes.get(key);
          const sub = total && dy > 35;
          caption(key, value ? amount(value) : '—', tx + dx / 2 + (total && dx >= 54 ? 6 : 0),
            ty + dy * (sub ? .37 : .5), Math.min(25, dy * .53, dx * .4), ink, dx - (total && dx >= 54 ? 23 : 6));
          if (sub) caption('stake:' + key, amount(total), tx + dx / 2, ty + dy * .78, 10, ink, dx - 7);
          const aria = diagonal ? `Ganador ${first}, ${horseNames[first - 1]}`
            : `Exacta: primero ${first}, ${horseNames[first - 1]}; segundo ${second}, ${horseNames[second - 1]}`;
          target(key, aria, tx, ty, dx - 2, dy - 2, action);
        }
      }

      const orderFont = narrow || compact ? 12 : 15;
      if (firstHorse && !winnerOnly) {
        const half = gridW / 2;
        for (const [place, horse, tx] of [[1, firstHorse, gx], [2, secondHorse, gx + half]]) {
          plate(face, tx, orderY, half - 2, orderH - 2, lane[horse - 1], 0xb6cae0, 5);
          caption('order:' + place, `${place}.º  ·  ${horse} ${horseNames[horse - 1]}`,
            tx + (half - 2) / 2, orderY + (orderH - 2) / 2, orderFont, ice, half - 10);
        }
      } else {
        plate(face, gx, orderY, gridW - 2, orderH - 2, 0x233d65, 0x779ec0, 5);
        const order = firstHorse ? `Ganador · ${firstHorse} ${horseNames[firstHorse - 1]} debe llegar 1.º`
          : 'Diagonal turquesa · apuesta solo al ganador';
        caption('order', order, gx + (gridW - 2) / 2, orderY + (orderH - 2) / 2, orderFont, ice, gridW - 10);
      }
    } else if (['history', 'receipt', 'arrivals'].includes(page)) {
      caption('history-title', page === 'receipt' ? `Ronda ${roundLabel(model.receipt.program)}`
        : page === 'arrivals' ? 'Últimas llegadas' : 'Historial de sesión',
        boardX + boardW / 2, top + 20, 19);
      const rows = page === 'receipt' ? model.receiptRows : page === 'arrivals' ? model.recentRows : model.historyRows;
      const step = Math.min(51, (boardH - 78) / 5);
      for (const [i, row] of rows.entries()) {
        if (row.action) button('row:' + i, row.text, boardX + 9, top + 35 + i * step, boardW - 18, step - 3, row.action);
        else caption('row:' + i, row.text, boardX + boardW / 2, top + 35 + (i + .5) * step, Math.min(16, step * .6), ice, boardW - 20);
      }
      if (!rows.length) caption('empty', 'Aún no hay apuestas liquidadas.', boardX + boardW / 2, top + boardH / 2, 16, muted, boardW - 22);
      button('history-prev', 'Anterior', boardX + 8, top + boardH - 34, 78, 27, page === 'arrivals' ? null : model.prev);
      button('history-next', 'Siguiente', boardX + boardW - 86, top + boardH - 34, 78, 27, page === 'arrivals' ? null : model.next);
      button('history-switch', page === 'history' ? 'Llegadas' : 'Mis fichas', boardX + boardW / 2 - 36,
        top + boardH - 34, 72, 27, page === 'history' ? actions.arrivals : actions.history);
    } else if (page === 'help') {
      const lines = [
        'Elige el valor de la ficha y toca una cuota.',
        'Diagonal turquesa · basta con acertar qué caballo gana.',
        'Exacta · el caballo de la izquierda llega 1.º y el de arriba llega 2.º.',
        'Puedes retirar fichas hasta el cierre de la ronda.',
        'En una ronda de bono, los pagos acertados se duplican o triplican.',
      ];
      caption('help-title', 'Cómo apostar', boardX + boardW / 2, top + 27, 24, cyan, boardW - 16);
      for (const [i, line] of lines.entries()) caption('help:' + i, line, boardX + boardW / 2,
        top + 54 + i * Math.min(38, (boardH - 61) / 5), narrow ? 13 : 17, ice, boardW - 20);
    } else if (!media.visible || model.resume) {
      caption('video-status', status, boardX + boardW / 2, top + boardH * .4, 18, ice, boardW - 22);
      if (model.resume) button('resume', 'Reproducir', boardX + boardW / 2 - 64, top + boardH * .52, 128, 40, actions.resume, true);
    }

    const deckY = bottom - footer;
    const meterWidth = narrow ? w / 3 - 6 : Math.min(145, w * .14);
    const meterH = narrow || compact ? 24 : 31;
    const meterY = deckY;
    const meters = [
      ['stake', `APUESTA  ${amount(ticketTotal)}`],
      ['win', result ? `PREMIO  ${amount(result.win)}${result.multiplier > 1 ? `  ×${result.multiplier}` : ''}` : 'PREMIO  —'],
      ['credit', `SALDO  ${snapshot ? amount(shownBalance) : '—'}`],
    ];
    let offset = x + 9;
    for (const [key, title] of meters) {
      plate(face, offset, meterY, meterWidth - 3, meterH, 0x0b1933, key === 'credit' ? 0x2ab6a9 : 0x5a7399, 4);
      caption(key, title, offset + (meterWidth - 3) / 2, meterY + meterH / 2,
        narrow ? 11 : 15, key === 'credit' ? cyan : result?.win && key === 'win' ? gold : ice, meterWidth - 9);
      offset += meterWidth;
    }
    if (!narrow) caption('status', status, offset + (x + w - 12 - offset) / 2, meterY + meterH / 2, 14,
      result?.multiplier > 1 ? gold : muted, x + w - 18 - offset);
    else caption('status', status, x + w / 2, deckY - 9, 11, result?.multiplier > 1 ? gold : muted, w - 19);

    const chipX = x + 9;
    const chipY = deckY + meterH + 3;
    const chipH = (stackedDeck ? footer - 33 : footer) - meterH - 8;
    const denominations = snapshot?.chips ?? [];
    const railW = (w - 18) * (stackedDeck ? 1 : narrow ? .62 : .61);
    const step = Math.min(74, railW / Math.max(1, denominations.length));
    const radius = Math.min(step / 2 - 2, chipH / 2 - 2, 23);
    for (const [i, value] of denominations.entries()) {
      const cx = chipX + step * (i + .5);
      const cy = chipY + chipH / 2;
      drawChip(face, cx, cy, radius, chipColors[i % chipColors.length], chip === value);
      caption('chip' + value, amount(value), cx, cy, Math.min(16, radius * .82), ice, radius * 1.42);
      target('chip' + value, `Ficha ${amount(value)}`, cx - step / 2, chipY, step, chipH,
        page === 'board' && snapshot ? () => actions.chip(value) : null);
    }
    const commandX = stackedDeck ? chipX : chipX + railW + 3;
    const commandY = stackedDeck ? chipY + chipH + 3 : chipY;
    const commandH = stackedDeck ? 30 : chipH;
    const commandW = (x + w - 9 - commandX) / (narrow ? 3 : 2);
    button('undo', narrow ? 'Quitar' : 'Quitar última', commandX, commandY, commandW - 3, commandH, actions.undo);
    button('clear', narrow ? 'Borrar' : 'Borrar todo', commandX + commandW, commandY, commandW - 3, commandH, actions.clear);
    if (narrow) button('history', 'Hist.', commandX + commandW * 2, commandY, commandW - 3, commandH, actions.history, false, 'Historial');
    app.render();
  }

  return {
    update(next) { model = next; draw(); },
    resize: draw,
    tick() { if (model) { drawClock(); app.render(); } },
    media(texture) { media.texture = texture ?? Texture.EMPTY; draw(); },
  };
}
