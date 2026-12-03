import { Assets, Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import {
  buttonBlue, buttonDark, buttonPink, buttonTeal, dormantPink, dormantTeal, drawChip, drawIcon, enamel,
  gilded, glint, lanes, night, panel, plate, prize, steel, turquoise,
} from './recta-final-theme.js';

const ice = 0xeaf9ff;
const cyan = 0x66faec;
const ink = 0x0c1b37;
const gold = 0xffd470;
const muted = 0xb7d1ed;
const icons = new Set(['help', 'sound', 'lobby', 'video', 'history', 'undo', 'clear']);
const lightShadow = { color: 0x020a1b, distance: 1.4, angle: Math.PI / 2, blur: 1 };

const format = new Intl.NumberFormat('es', { maximumFractionDigits: 4 });
const amount = n => format.format(n ?? 0);
const roundLabel = n => String(n).slice(-6);

export function createRaceCabinet(app) {
  const cabinet = new Container();
  app.stage.addChild(cabinet);
  const chrome = new Graphics();
  const marquee = new Sprite(Texture.EMPTY);
  const railArt = new Sprite(Texture.EMPTY);
  const media = new Sprite(Texture.EMPTY);
  media.anchor.set(.5);
  const face = new Graphics();
  const clockPaint = new Graphics();
  const ticketFlash = new Graphics();
  ticketFlash.visible = false;
  const items = new Container();
  cabinet.addChild(chrome, marquee, railArt, media, face, clockPaint, ticketFlash, items);
  const pool = new Map();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let focused;
  let model;
  let timerBounds;
  let flashBounds;
  let flashStart = 0;
  let showFocus = false;

  for (const [sprite, name] of [[marquee, 'marquesina'], [railArt, 'llegadas']]) {
    Assets.load(`/assets/recta-final/${name}.webp`).then(texture => {
      sprite.texture = texture;
      draw();
    }).catch(() => { /* The cabinet can render without decorative artwork. */ });
  }

  function caption(key, value, x, y, size, color = ice, limit = Infinity, anchor = .5, serif = false) {
    const id = 'label:' + key;
    if (!pool.has(id)) {
      const node = new Text({ style: {
        fontFamily: serif ? 'Georgia, serif' : 'Arial, sans-serif',
        fontStyle: serif ? 'italic' : 'normal', fontWeight: '700', align: 'center',
        dropShadow: color === ink ? null : lightShadow, padding: 3,
      } });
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
    const command = key === 'undo' || key === 'clear';
    const highlight = action && focused === key;
    const fill = active ? turquoise
      : key === 'undo' ? (action ? buttonTeal : dormantTeal)
      : key === 'clear' ? (action ? buttonPink : dormantPink)
      : action ? buttonBlue : buttonDark;
    const radius = Math.min(command ? 24 : 15, h * .39);
    if (key.startsWith('recent')) enamel(face, x, y, w, h, fill, highlight ? cyan : 0x74b8db, radius, highlight);
    else gilded(face, x, y, w, h, fill, radius, Math.min(command ? 5 : 3, h * .12), Boolean(action));
    if (highlight) face.roundRect(x + 1, y + 1, w - 2, h - 2, radius)
      .stroke({ color: cyan, width: 2, alignment: 1 });
    const iconSize = icons.has(key) && w >= 94 ? Math.min(command ? 36 : 24, h * .49) : 0;
    const iconSpace = iconSize ? iconSize + 9 : 0;
    if (iconSize) drawIcon(face, key, x + w * .075 + iconSize / 2, y + h / 2, iconSize,
      action ? gold : 0xac9164, !model.sound);
    caption(key, text, x + (w + iconSpace) / 2, y + h / 2, Math.min(command ? 24 : 21, h * .43),
      active ? ink : action ? ice : muted, w - iconSpace - 15);
    target(key, aria, x, y, w, h, action);
  }

  function drawClock() {
    if (!timerBounds) return;
    const { x, y, w, h } = timerBounds;
    const { snapshot, now } = model;
    const remaining = snapshot ? Math.max(0, snapshot.closesAt - now()) : 0;
    const span = snapshot ? snapshot.closesAt - snapshot.openedAt : 100000;
    const value = Math.min(1, remaining / Math.max(span, 1));
    clockPaint.clear();
    enamel(clockPaint, x, y, w, h, panel, 0x2bdcd9, 10, true);
    if (value > .01) plate(clockPaint, x + 3, y + 3, (w - 6) * value, h - 6, buttonTeal, 0x62ffed, 7);
    caption('clock', `CIERRE · ${Math.ceil(remaining / 1000)} s`,
      x + w / 2, y + h / 2, Math.min(26, h * .57), ice, w - 10);
  }

  function animateTicket() {
    const progress = (performance.now() - flashStart) / 280;
    if (progress >= 1) {
      ticketFlash.visible = false;
      app.ticker.remove(animateTicket);
      app.stop();
      return;
    }
    ticketFlash.alpha = (1 - progress) ** 2;
  }

  function draw() {
    if (!model) return;
    for (const node of pool.values()) {
      node.visible = false;
      node.accessible = false;
      node.eventMode = 'none';
    }
    const { width, height } = app.screen;
    const desktop = width >= 960 && height >= 510;
    const scale = desktop ? Math.min(width / 1600, height / 850) : 1;
    cabinet.scale.set(scale);
    const W = width / scale;
    const H = height / scale;
    const narrow = width < 650;
    const compact = height < 490;
    const pad = desktop ? 6 : 7;
    const w = Math.min(W - pad * 2, 1820);
    const x = (W - w) / 2;
    const header = desktop ? 174 : 78;
    const stackedDeck = W < 500;
    const footer = desktop ? 153 : stackedDeck ? 103 : 73;
    const bottom = H - (desktop ? 14 : pad);
    const top = pad + header + 5;
    const midH = bottom - footer - top - (narrow ? 18 : 5);
    const { snapshot, ready, status, chip, quotes, page, result, ticketTotal, shownBalance, actions, horseNames } = model;
    flashBounds = null;

    chrome.clear().rect(0, 0, W, H).fill(night);
    face.clear();
    const headerY = pad + (desktop ? 77 : 18);
    const serviceH = desktop ? 49 : 29;
    const serviceW = desktop ? 127 : narrow ? 49 : 78;
    const serviceGap = desktop ? 8 : 4;
    const serviceRight = x + w - (desktop ? 11 : 5);
    marquee.visible = desktop && marquee.texture !== Texture.EMPTY;
    marquee.position.set(x, 0);
    marquee.width = w;
    marquee.height = 113;
    if (!marquee.visible) {
      const titleWidth = w - (serviceW + serviceGap) * 3 - 15;
      caption('title', 'RECTA FINAL', x + 9, headerY, desktop ? 62 : narrow ? 24 : 34,
        gold, titleWidth, 0, true);
    }
    for (const [i, key, label, aria] of [
      [1, 'lobby', 'Salir'], [2, 'sound', model.sound ? 'Audio sí' : 'Audio no', 'Cambiar sonido'], [3, 'help', 'Reglas'],
    ]) button(key, label, serviceRight - i * serviceW - (i - 1) * serviceGap,
      headerY - serviceH / 2, serviceW, serviceH, actions[key], false, aria);
    const barY = pad + (desktop ? 117 : 40);
    const barH = header - (barY - pad) - 4;
    const section = desktop ? w * .151 : Math.min(150, (w - 28) / 3);
    gilded(chrome, x, barY - 11, w, bottom - barY + 19, night, desktop ? 38 : 15, desktop ? 5 : 2);
    timerBounds = { x: x + section + 38, y: barY + 5, w: w - section * 2 - 76, h: barH - 10 };
    if (!desktop) timerBounds = { x: x + section + 12, y: barY + 2, w: w - section * 2 - 24, h: barH - 4 };
    button('board', snapshot ? `RONDA ${roundLabel(snapshot.program)}` : 'TABLERO',
      x + (desktop ? 25 : 8), barY, section, barH, actions.board, page === 'board', 'Ver tablero');
    button('video', page === 'video' ? 'Ocultar video' : 'Ver video', x + w - section - (desktop ? 25 : 8), barY, section, barH,
      actions.video, page === 'video', 'Alternar video');
    drawClock();

    const side = narrow ? 0 : desktop ? w * .151 : Math.min(174, w * .16);
    const boardInset = desktop ? 14 : 6;
    const boardGap = desktop ? 9 : 5;
    const boardX = x + boardInset;
    const boardW = w - boardInset * 2 - (side ? side + boardGap : 0);
    const boardH = midH;
    gilded(chrome, boardX, top, boardW, boardH, panel, desktop ? 28 : 12, desktop ? 6 : 2);
    railArt.visible = false;
    media.visible = page === 'video' && media.texture !== Texture.EMPTY;
    if (media.visible) {
      media.position.set(boardX + boardW / 2, top + boardH / 2);
      media.scale.set(Math.min((boardW - 12) / media.texture.width, (boardH - 10) / media.texture.height));
    }
    if (side) {
      const railX = boardX + boardW + boardGap;
      const inset = desktop ? 14 : 5;
      const railTitle = desktop ? 67 : 36;
      gilded(chrome, railX, top, side, boardH, panel, desktop ? 26 : 12, desktop ? 6 : 2);
      caption('rail', 'Llegadas', railX + side / 2, top + railTitle * .51, desktop ? 36 : 20, gold, side - 18, .5, true);
      const step = Math.min(desktop ? 65 : 39, (boardH - railTitle - (desktop ? 167 : 38)) / 5);
      const recent = snapshot?.recent ?? [];
      for (const [i, race] of recent.entries()) {
        button(`recent${i}`, `${roundLabel(race.program)}  ·  ${race.winner} → ${race.place}`, railX + inset,
          top + railTitle + i * step, side - 2 * inset, step - 4, () => actions.recent(race));
      }
      if (!recent.length) caption('no-recent', 'Sin llegadas', railX + side / 2,
        top + railTitle + 21, desktop ? 17 : 13, muted, side - 2 * inset);
      if (desktop && railArt.texture !== Texture.EMPTY) {
        railArt.visible = true;
        railArt.position.set(railX + 10, top + boardH - 105);
        railArt.width = side - 20;
        railArt.height = 94;
      }
      button('history', 'Historial', railX + inset, top + boardH - (desktop ? 151 : 34),
        side - 2 * inset, desktop ? 44 : 27, actions.history);
    }

    if (desktop) {
      for (const [gx, gy, size] of [
        [x + w * .12, barY - 9, 21], [boardX + boardW * .49, top + 2, 13],
        [boardX + boardW - 16, top + boardH - 8, 17], [x + w * .33, bottom + 7, 15],
      ]) glint(face, gx, gy, size);
    }

    if (page === 'board' || page === 'results') {
      const gridInset = desktop ? 13 : 4;
      const gx = boardX + gridInset;
      const gy = top + gridInset;
      const gridW = boardW - 2 * gridInset;
      const rowW = Math.max(narrow ? 57 : 86, gridW * (desktop ? .146 : 1 / 9));
      const dx = (gridW - rowW) / 8;
      const axisH = desktop ? 30 : compact ? 18 : 23;
      const orderH = desktop ? 33 : compact ? 23 : 27;
      const headerH = desktop ? 63 : 0;
      const dy = (boardH - 2 * gridInset - axisH - orderH - headerH) / (desktop ? 8 : 9);
      const columnX = gx + rowW;
      const headerY = gy + axisH;
      const columnH = desktop ? headerH : dy;
      const bodyY = headerY + columnH;
      const orderY = bodyY + 8 * dy;
      const [hoverFirst, hoverSecond] = focused?.split(':').map(Number) ?? [];
      const firstHorse = result?.winner ?? (hoverFirst || model.lastTicket?.first);
      const secondHorse = result?.place ?? (hoverSecond || model.lastTicket?.second);
      const winnerOnly = firstHorse === secondHorse;

      enamel(face, gx, gy, rowW - 2, axisH + columnH - 2, panel, 0x79a0bf, desktop ? 14 : 6);
      caption('first-axis', desktop ? '1.º LUGAR\nFILAS' : '1.º LUGAR', gx + (rowW - 2) / 2,
        gy + (axisH + columnH - 2) / 2, desktop ? 20 : narrow ? 11 : 15, ice, rowW - 8);
      enamel(face, columnX, gy, dx * 8 - 2, axisH - 2, panel, 0x5c94bd, 8);
      caption('second-axis', desktop ? '2.º LUGAR · COLUMNAS' : '2.º LUGAR',
        columnX + dx * 4 - 1, gy + (axisH - 2) / 2, desktop ? 20 : 12, ice, dx * 8 - 8);

      for (let i = 1; i <= 8; i++) {
        for (const [axis, tx, ty, width, height, active] of [
          ['row', gx, bodyY + (i - 1) * dy, rowW, dy, firstHorse === i],
          ['column', columnX + (i - 1) * dx, headerY, dx, columnH, !winnerOnly && secondHorse === i],
        ]) {
          const radius = width < 43 ? 4 : desktop ? 12 : 7;
          const lane = lanes[i - 1];
          enamel(face, tx, ty, width - 2, height - 2, lane.fill, lane.light, radius, true);
          if (active) face.roundRect(tx + 1, ty + 1, width - 4, height - 4, radius)
            .stroke({ color: cyan, width: 2 });
          const center = tx + (width - 2) / 2;
          const horizontal = desktop && axis === 'row';
          caption(axis + i, String(i), horizontal ? tx + width * .19 : center,
            ty + (height - 2) * (horizontal ? .5 : .33),
            Math.min(desktop ? 35 : 26, height * (horizontal ? .74 : .55), width * .55));
          caption(axis + '-name' + i, horseNames[i - 1],
            horizontal ? tx + width * .35 : center, ty + (height - 2) * (horizontal ? .5 : .76),
            Math.min(desktop ? 21 : 13, height * (horizontal ? .47 : .36)), ice,
            width * (horizontal ? .61 : 1) - 5, horizontal ? 0 : .5);
        }
      }

      for (let first = 1; first <= 8; first++) {
        for (let second = 1; second <= 8; second++) {
          const key = `${first}:${second}`;
          const diagonal = first === second;
          const won = result?.winner === first && (diagonal || result.place === second);
          const tx = columnX + (second - 1) * dx;
          const ty = bodyY + (first - 1) * dy;
          const total = model.marked.get(key);
          const action = ready ? () => actions.add(first, second) : null;
          const active = firstHorse === first && secondHorse === second;
          const radius = dx < 43 ? 4 : desktop ? 10 : 7;
          enamel(face, tx, ty, dx - 2, dy - 2, won ? prize : diagonal ? turquoise : steel,
            won ? gold : diagonal ? cyan : 0x81b9d5, radius, diagonal || won);
          if (page === 'board' && model.lastTicket?.first === first && model.lastTicket.second === second) {
            flashBounds = { x: tx, y: ty, w: dx - 2, h: dy - 2, radius };
          }
          if (active) face.roundRect(tx + 1, ty + 1, dx - 4, dy - 4, radius)
            .stroke({ color: diagonal ? 0x067367 : 0x1474a5, width: 2, alignment: 1 });
          if (total) {
            if (dx >= 54) drawChip(face, tx + Math.min(17, dx * .15), ty + dy / 2, Math.min(11, dy * .31), 0);
            else face.circle(tx + 4, ty + 5, 2.5).fill(0x334282);
          }
          const value = quotes.get(key);
          const sub = total && dy > 35;
          caption(key, value ? amount(value) : '—', tx + (dx - 2) / 2 + (total && dx >= 54 ? 7 : 0),
            ty + (dy - 2) * (sub ? .35 : .5), Math.min(desktop ? 28 : 25, dy * .58, dx * .42),
            ink, dx - (total && dx >= 54 ? 28 : 4));
          if (sub) caption('stake:' + key, amount(total), tx + dx / 2, ty + dy * .78, 10, ink, dx - 7);
          const aria = diagonal ? `Ganador ${first}, ${horseNames[first - 1]}`
            : `Exacta: primero ${first}, ${horseNames[first - 1]}; segundo ${second}, ${horseNames[second - 1]}`;
          target(key, aria, tx, ty, dx - 2, dy - 2, action);
        }
      }

      const orderFont = desktop ? 20 : narrow || compact ? 12 : 15;
      if (firstHorse && !winnerOnly) {
        const half = gridW / 2;
        for (const [place, horse, tx] of [[1, firstHorse, gx], [2, secondHorse, gx + half]]) {
          const lane = lanes[horse - 1];
          enamel(face, tx, orderY, half - 2, orderH - 2, lane.fill, lane.light, 7);
          caption('order:' + place, `${place}.º  ·  ${horse} ${horseNames[horse - 1]}`,
            tx + (half - 2) / 2, orderY + (orderH - 2) / 2, orderFont, ice, half - 10);
        }
      } else {
        enamel(face, gx, orderY, gridW - 2, orderH - 2, panel, 0x4a8bb8, 9);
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
    const meterWidth = narrow ? w / 3 - 5 : desktop ? Math.min(185, w * .116) : Math.min(145, w * .14);
    const meterH = desktop ? 36 : narrow || compact ? 23 : 27;
    const meterY = deckY;
    const meters = [
      ['stake', `APUESTA  ${amount(ticketTotal)}`],
      ['win', result ? `PREMIO  ${amount(result.win)}${result.multiplier > 1 ? `  ×${result.multiplier}` : ''}` : 'PREMIO  —'],
      ['credit', `SALDO  ${snapshot ? amount(shownBalance) : '—'}`],
    ];
    const deckInset = desktop ? 38 : 8;
    const deckRight = x + w - deckInset;
    let offset = x + deckInset;
    for (const [key, title] of meters) {
      const meterW = meterWidth - (desktop ? 10 : 3);
      gilded(face, offset, meterY, meterW, meterH, panel, desktop ? 10 : 6, desktop ? 2.3 : 1.3);
      caption(key, title, offset + meterW / 2, meterY + meterH / 2,
        desktop ? 20 : narrow ? 11 : 15, key === 'credit' ? cyan : result?.win && key === 'win' ? gold : ice, meterW - 8);
      offset += meterWidth;
    }
    if (!narrow) caption('status', status, offset + (x + w - 12 - offset) / 2, meterY + meterH / 2, 14,
      result?.multiplier > 1 ? gold : muted, x + w - 18 - offset);
    else caption('status', status, x + w / 2, deckY - 9, 11, result?.multiplier > 1 ? gold : muted, w - 19);

    const chipX = x + deckInset;
    const chipY = deckY + meterH + (desktop ? 6 : 3);
    const chipH = (stackedDeck ? footer - 33 : footer) - meterH - 8;
    const denominations = snapshot?.chips ?? [];
    const railW = (w - 2 * deckInset) * (stackedDeck ? 1 : narrow ? .62 : .60);
    const step = Math.min(desktop ? 114 : 74, railW / Math.max(1, denominations.length));
    const radius = Math.min(step / 2 - (desktop ? 7 : 3), chipH / 2 - 3, desktop ? 42 : 23);
    for (const [i, value] of denominations.entries()) {
      const cx = chipX + step * (i + .5);
      const cy = chipY + chipH / 2 - (desktop ? 7 : 0);
      drawChip(face, cx, cy, radius, i, chip === value, desktop);
      if (focused === 'chip' + value) face.circle(cx, cy, radius + 3).stroke({ color: gold, width: 2 });
      caption('chip' + value, amount(value), cx, cy, Math.min(desktop ? 31 : 16, radius * .81), ice, radius * 1.48);
      target('chip' + value, `Ficha ${amount(value)}`, cx - step / 2, chipY, step, chipH,
        page === 'board' && snapshot ? () => actions.chip(value) : null);
    }
    const commandX = stackedDeck ? chipX : chipX + railW + (desktop ? 13 : 3);
    const commandY = stackedDeck ? chipY + chipH + 3 : chipY + (desktop ? 3 : 0);
    const commandH = desktop ? chipH - 20 : stackedDeck ? 30 : chipH;
    const commandW = (deckRight - commandX) / (narrow ? 3 : 2);
    const commandGap = desktop ? 12 : 3;
    button('undo', narrow ? 'Quitar' : 'Quitar última', commandX, commandY, commandW - commandGap, commandH, actions.undo);
    button('clear', narrow ? 'Borrar' : 'Borrar todo', commandX + commandW, commandY, commandW - commandGap, commandH, actions.clear);
    if (narrow) button('history', 'Hist.', commandX + commandW * 2, commandY, commandW - 3, commandH, actions.history, false, 'Historial');
    app.render();
  }

  return {
    update(next) {
      const added = next.page === 'board' && model?.page === 'board'
        && next.snapshot?.program === model.snapshot?.program && next.ticketTotal > model.ticketTotal;
      model = next;
      if (next.page !== 'board') ticketFlash.visible = false;
      draw();
      if (added && flashBounds && !reducedMotion.matches) {
        const { x, y, w, h, radius } = flashBounds;
        ticketFlash.clear().roundRect(x + 1, y + 1, w - 2, h - 2, radius)
          .stroke({ color: 0xfff2b4, width: 3, alignment: 1 });
        ticketFlash.alpha = 1;
        ticketFlash.visible = true;
        flashStart = performance.now();
        app.ticker.remove(animateTicket);
        app.ticker.add(animateTicket);
        app.start();
      }
    },
    resize() { ticketFlash.visible = false; draw(); },
    tick() { if (model) { drawClock(); app.render(); } },
    media(texture) { media.texture = texture ?? Texture.EMPTY; draw(); },
  };
}
