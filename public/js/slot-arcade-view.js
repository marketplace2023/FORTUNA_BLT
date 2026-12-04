import { Container, FillGradient, Graphics, Rectangle, Sprite, Text } from 'pixi.js';
import { multiplierValue } from './slot-arcade-round.js';
import { chanceBoard } from './slot-arcade-chance-view.js';

const cream = 0xffe9c7;
const gold = 0xe8b469;
const muted = 0xbac9b9;
const brass = gradient([0x64402d, 0xe7a45e, 0xffe2a0, 0x7c4931]);
const rail = gradient([0x233c36, 0x112622, 0x081413]);
const wells = gradient([0x091b19, 0x264943, 0x162f2b, 0x091c1b], true);
const koiWells = gradient([0xb5884b, 0xf8dfa5, 0xffebbb, 0xcd9f5d], true);
const pandaWells = gradient([0xada585, 0xf5f0dc, 0xfaf5e6, 0xbdb494], true);
const ember = gradient([0xffac63, 0xeb6649, 0x9d3029]);
const jade = gradient([0x48796a, 0x245347, 0x142d27]);
const activeJade = gradient([0x8aca8c, 0x4b8b61, 0x27523c]);
const charcoal = gradient([0x4d5350, 0x242927, 0x101413]);
const deckInk = gradient([0x14211d, 0x080f0d, 0x080c0b]);
const footerShade = gradient(['#080c0b00', '#080c0bcc', '#080c0b']);
const titleInk = gradient([0xfff7d5, 0xffd089, 0xe99949]);
const credits = new Intl.NumberFormat('es-419', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function gradient(colors, horizontal = false) {
  return new FillGradient({
    end: { x: horizontal ? 1 : 0, y: horizontal ? 0 : 1 },
    colorStops: colors.map((color, i) => ({ color, offset: i / (colors.length - 1) })),
  });
}

function label(parent, value, x, y, size, { color = cream, align = 0.5, spacing = 0, serif = false, wrap } = {}) {
  const text = new Text({
    text: value,
    style: {
      fontFamily: serif ? 'Georgia, serif' : 'Arial, sans-serif',
      fontWeight: serif ? 'bold' : '700', fontSize: size, letterSpacing: spacing,
      fill: color, align: align === 0 ? 'left' : 'center',
      ...(wrap && { wordWrap: true, wordWrapWidth: wrap }),
      dropShadow: { alpha: 0.65, blur: 3, distance: 2, angle: Math.PI / 2 },
    },
  });
  text.anchor.set(align, 0.5);
  text.position.set(x, y);
  parent.addChild(text);
  return text;
}

function panel(parent, x, y, width, height, { fill = rail, border = brass, radius = 15, weight = 2 } = {}) {
  const shape = new Graphics().roundRect(x, y, width, height, radius).fill(fill).stroke({ width: weight, ...(typeof border === 'number' ? { color: border } : { fill: border }) });
  parent.addChild(shape);
  return shape;
}

function drawKeyIcon(kind, x, y) {
  const icon = new Graphics();
  icon.position.set(x, y);
  const stroke = { color: cream, width: 2.5, cap: 'round', join: 'round' };
  if (kind === 'lobby') {
    icon.moveTo(-14, -1).lineTo(0, -12).lineTo(14, -1)
      .moveTo(-10, 0).lineTo(-10, 11).lineTo(-3, 11).lineTo(-3, 4)
      .lineTo(3, 4).lineTo(3, 11).lineTo(10, 11).lineTo(10, 0);
  } else {
    icon.roundRect(-11, -12, 22, 24, 3)
      .moveTo(-6, -5).lineTo(6, -5)
      .moveTo(-6, 0).lineTo(6, 0)
      .moveTo(-6, 5).lineTo(2, 5);
  }
  return icon.stroke(stroke);
}

function key(parent, x, y, width, height, name, action, { size = 19, tone = 'jade', title = name, icon } = {}) {
  const button = new Container();
  const face = new Graphics();
  const paint = (selected, lift, pressed) => {
    const y = pressed ? 3 : 0;
    face.clear();
    if (tone === 'round') {
      const radius = width / 2 - 3;
      face.circle(width / 2, height / 2 + 4, radius).fill(0x060b09)
        .circle(width / 2, height / 2 + y, radius).fill(deckInk)
        .stroke({ color: lift ? cream : gold, width: 3 })
        .circle(width / 2, height / 2 + y, radius - 9).stroke({ color: 0x735338, width: 1 });
      return;
    }
    const ticket = tone === 'ticket';
    const radius = ticket ? 5 : 9;
    const fill = tone === 'ember' ? ember : selected ? activeJade : ticket ? charcoal : jade;
    face.roundRect(0, 4, width, height - 4, radius).fill(0x081010)
      .roundRect(0, y, width, height - 5, radius).fill(fill)
      .stroke({ color: lift ? 0xfff6bd : selected ? 0xbdedb0 : 0xb38755, width: lift ? 3 : 1.5 })
      .moveTo(10, (ticket ? 4 : 9) + y).lineTo(width - 10, (ticket ? 4 : 9) + y)
      .stroke({ color: 0xffffff, alpha: 0.18, width: 1 });
  };
  let selected = false;
  let lift = false;
  let pressed = false;
  const refresh = () => paint(selected, lift, pressed);
  button.position.set(x, y);
  button.hitArea = new Rectangle(0, 0, width, height);
  button.eventMode = 'static';
  button.cursor = 'pointer';
  button.accessible = true;
  button.accessibleType = 'button';
  button.accessibleTitle = title;
  button.accessiblePointerEvents = 'none';
  button.addChild(face);
  if (tone === 'ticket') {
    label(button, 'CRÉDITOS', width / 2, 12, 12, { color: muted });
    label(button, 'APUESTA', width / 2, height - 13, 12, { color: gold });
  }
  if (tone === 'round') {
    const icon = new Graphics();
    const cx = width / 2;
    const cy = height * 0.44;
    const r = width * 0.23;
    icon.arc(cx, cy, r, Math.PI * 0.95, Math.PI * 1.87).stroke({ width: 9, color: 0xb6dc9c })
      .moveTo(cx + r, cy).arc(cx, cy, r, 0, Math.PI * 0.75).stroke({ width: 9, color: 0x76ab81 })
      .poly([cx - r - 13, cy - 2, cx - r + 10, cy - 2, cx - r, cy + 12]).fill(0xb6dc9c)
      .poly([cx + r - 10, cy + 1, cx + r + 13, cy + 1, cx + r, cy - 13]).fill(0x76ab81);
    button.addChild(icon);
  }
  const captionY = tone === 'round' ? height * 0.78 : height / 2 - 2;
  const caption = icon ? null : label(button, name, width / 2, captionY, size, { spacing: size >= 18 ? 0.7 : 0.25 });
  if (icon) button.addChild(drawKeyIcon(icon, width / 2, captionY));
  button.on('pointerover', () => { lift = true; refresh(); });
  button.on('pointerout', () => { lift = false; pressed = false; refresh(); });
  button.on('pointerdown', () => { pressed = true; refresh(); });
  button.on('pointerup', () => { pressed = false; refresh(); });
  button.on('pointerupoutside', () => { pressed = false; refresh(); });
  button.on('pointertap', (event) => { if (!event.button) action(); });
  refresh();
  parent.addChild(button);
  return {
    select(value) {
      if (value === selected) return;
      selected = value;
      refresh();
    },
    text(value) { if (caption) caption.text = value; },
    show(value) {
      button.visible = value;
      button.accessible = value;
    },
    enable(value) {
      button.eventMode = value ? 'static' : 'none';
      button.accessible = value;
      button.alpha = value ? 1 : 0.6;
    },
  };
}

function meter(parent, title, x, y, w, h) {
  const caption = label(parent, title, x + w / 2, y + h * 0.25, 14, { color: muted, spacing: 1.3 });
  const value = label(parent, credits.format(0), x + w / 2, y + h * 0.69, 33);
  return { caption, value };
}

function placeArt(sprite, width, height) {
  const factor = Math.min(width / sprite.texture.orig.width, height / sprite.texture.orig.height);
  sprite.scale.set(factor);
}

function makeCard(layer, textures, w, cell) {
  const card = new Container({ x: w / 2 });
  card.scale.set(Math.min(w * 0.88 / 64, cell * 0.94 / 80));
  layer.addChild(card);
  panel(card, -32, -40, 64, 80, { fill: 0xfff3dd, border: 0xb98976, weight: 1.5, radius: 7 });
  const rank = label(card, '', -23, -22, 26, { color: 0x291d27, align: 0, serif: true });
  rank.style.dropShadow = false;
  const suit = new Sprite();
  suit.anchor.set(0.5);
  suit.position.set(5, 14);
  card.addChild(suit);
  return (id, y) => {
    card.visible = Boolean(id);
    if (!id) return;
    const [suitId, value] = id.split('~');
    card.y = y;
    if (suit.texture !== textures[suitId]) {
      suit.texture = textures[suitId];
      placeArt(suit, 44, 36);
      rank.style.fill = suitId === 'H2' || suitId === 'H4' ? 0x9b1830 : 0x291d27;
    }
    rank.text = value;
  };
}

function makeReels(parent, board, textures, textureIds, { cols, rows, engine, theme, chance }, { koi, panda, palette }) {
  const poker = chance?.kind === 'poker';
  const { x, y, width, height } = board;
  panel(parent, x - 12, y - 12, width + 24, height + 24, { fill: palette?.frame ?? 0x14110c, border: palette?.accent ?? brass, weight: 4, radius: 20 });
  const step = width / cols;
  const cell = height / rows;
  const reels = [];
  for (let col = 0; col < cols; col++) {
    const left = x + step * col + 2;
    const w = step - 4;
    panel(parent, left, y, w, height, { fill: palette?.wells ?? (panda ? pandaWells : koi ? koiWells : wells), border: 0x9b7048, radius: 8, weight: 1.5 });
    const layer = new Container({ x: left, y });
    const mask = new Graphics().roundRect(left + 1, y + 1, w - 2, height - 2, 7).fill(0xffffff);
    parent.addChild(mask, layer);
    layer.mask = mask;
    if (poker) {
      const cards = Array.from({ length: rows + 1 }, () => makeCard(layer, textures, w, cell));
      reels.push({
        paint(strip, travel) {
          const first = Math.floor(travel);
          cards.forEach((paint, row) => paint(strip[first + row], (row + 0.5 + first - travel) * cell));
        },
      });
      continue;
    }
    const tiles = Array.from({ length: rows + 1 }, () => {
      const tile = new Sprite(textures[textureIds[0]]);
      tile.anchor.set(0.5);
      tile.x = w / 2;
      layer.addChild(tile);
      return tile;
    });
    const badges = palette && tiles.map(() => label(layer, '', w / 2, 0, Math.min(13, cell * 0.16)));
    const numbers = chance?.kind === 'bingo' && tiles.map(() => {
      const ball = new Container({ x: w / 2 });
      ball.addChild(new Graphics().circle(0, 0, cell * 0.14).fill(0xfff4db).stroke({ color: 0xae956c, width: 1.5 }));
      layer.addChild(ball);
      const value = label(ball, '', 0, 0, cell * 0.16, { color: 0x241a19 });
      value.style.dropShadow = false;
      return { ball, value };
    });
    reels.push({
      paint(strip, travel, changes, progress = 1, origins) {
        const index = Math.floor(travel);
        const offset = travel - index;
        for (let row = 0; row < tiles.length; row++) {
          const tile = tiles[row];
          const id = strip[index + row];
          const mult = multiplierValue(id);
          const number = numbers?.[row];
          const [art, value] = number ? id?.split('~') ?? [] : [id];
          const badge = badges?.[row];
          if (badge) badge.visible = id === 'W' || id === 'S' || mult > 0;
          const texture = textures[mult ? 'M' : art];
          if (number) number.ball.visible = Boolean(value);
          tile.visible = Boolean(texture);
          if (!tile.visible) continue;
          tile.texture = texture;
          const reveal = changes?.includes(row) ? progress : 1;
          tile.alpha = reveal;
          const displacement = origins ? (origins[row] - row) * (1 - progress) ** 2 : 0;
          tile.y = (row + 0.5 - offset - (1 - reveal) * 0.12 + displacement) * cell;
          placeArt(tile, w * 0.87, cell * (badge?.visible ? 0.77 : 0.91));
          if (value) {
            number.ball.y = tile.y;
            number.ball.alpha = reveal;
            number.value.text = value;
          }
          if (badge?.visible) {
            badge.text = mult ? `×${mult}` : id === 'W' ? 'WILD' : 'SCATTER';
            badge.style.fill = theme.dark || !mult ? cream : 0x39281d;
            badge.y = tile.y + cell * 0.36;
            badge.alpha = reveal;
          }
        }
      },
    });
  }
  if (poker) {
    parent.addChild(new Graphics().roundRect(x + 1, y + cell + 1, width - 2, cell - 2, 8)
      .stroke({ color: palette.accent, width: 2, alpha: 0.85 }));
  }
  const awards = new Graphics();
  const locks = new Graphics();
  let highlighted;
  let shownLocks;
  let shownFull;
  parent.addChild(locks, awards);
  return {
    reels,
    decorate(locked, full) {
      if (locked === shownLocks && full === shownFull) return;
      shownLocks = locked;
      shownFull = full;
      locks.clear();
      const lockColor = palette?.accent ?? (panda ? 0x628257 : 0xa95c24);
      for (const [col, row] of locked) {
        const left = x + col * step;
        const top = y + row * cell;
        locks.roundRect(left + 6, top + 5, step - 12, cell - 10, 9)
          .fill({ color: panda ? lockColor : 0x9f6222, alpha: 0.16 }).stroke({ color: lockColor, width: 3 });
        locks.star(left + step - 18, top + 17, 4, 8, 4).fill(lockColor);
      }
      if (full) locks.roundRect(x - 7, y - 7, width + 14, height + 14, 14).stroke({ color: 0xffda7b, width: 6 });
    },
    award(wins, age) {
      const line = wins.length ? wins[Math.floor(age / 850) % wins.length] : null;
      if (highlighted === line) return;
      highlighted = line;
      awards.clear();
      if (!line) return;
      const { pos } = line;
      pos.forEach(([col, row]) => {
        const left = x + step * col;
        const top = y + row * cell;
        awards.roundRect(left + 6, top + 4, step - 12, cell - 8, 11)
          .fill({ color: 0xffd38d, alpha: 0.1 }).stroke({ color: 0xffd790, width: 3 });
      });
      if (engine !== 'lines' || poker) return;
      const route = awards.moveTo(x + 6, y + (pos[0][1] + 0.5) * cell);
      pos.forEach(([col, row]) => route.lineTo(x + (col + 0.5) * step, y + (row + 0.5) * cell));
      route.lineTo(x + pos.length * step - 6, y + (pos.at(-1)[1] + 0.5) * cell)
        .stroke({ color: 0xffbd66, width: 3, alpha: 0.75 });
    },
  };
}

function diceBoard(parent, board, palette) {
  const { x, y, width, height } = board;
  const tray = new Container({ x: x + width / 2, y: y + height / 2 });
  parent.addChild(tray);
  const size = Math.min(width * 0.18, height * 0.31);
  panel(tray, -size * 1.55, -size * 0.8, size * 3.1, size * 1.6,
    { fill: palette.frame, border: palette.accent, weight: 3 });
  const pips = [-0.24, 0, 0.24];
  const dice = [-0.62, 0.62].map((offset) => {
    const die = new Container({ x: size * offset });
    tray.addChild(die);
    panel(die, -size / 2, -size / 2, size, size, { fill: 0xfff0d7, border: 0xc9a77d, radius: size * 0.15 });
    const dots = new Graphics();
    die.addChild(dots);
    return (face) => {
      dots.clear();
      if (face % 2) dots.circle(0, 0, size * 0.071);
      if (face >= 2) {
        dots.circle(pips[0] * size, pips[0] * size, size * 0.071);
        dots.circle(pips[2] * size, pips[2] * size, size * 0.071);
      }
      if (face >= 4) {
        dots.circle(pips[0] * size, pips[2] * size, size * 0.071);
        dots.circle(pips[2] * size, pips[0] * size, size * 0.071);
      }
      if (face === 6) {
        dots.circle(pips[0] * size, 0, size * 0.071);
        dots.circle(pips[2] * size, 0, size * 0.071);
      }
      dots.fill(0x441b23);
    };
  });
  return (roll) => {
    tray.visible = Boolean(roll);
    if (roll) dice.forEach((paint, i) => paint(roll[i]));
  };
}

const historyPageSize = 5;

function mountDialog(root, width, height, portrait, textures, actions, modal, info, { koi, panda, skin }) {
  const respin = info.feature?.type === 'respinLock';
  const anywhere = info.engine === 'anywhere';
  const { chance } = info;
  const poker = chance?.kind === 'poker';
  const overlay = new Container();
  const veil = new Graphics().rect(0, 0, width, height).fill({ color: 0x020a09, alpha: 0.87 });
  veil.eventMode = 'static';
  overlay.addChild(veil);
  root.addChild(overlay);
  const w = portrait ? 494 : 640;
  const h = modal === 'session' ? 320 : portrait ? 604 : 566;
  const body = new Container({ x: (width - w) / 2, y: (height - h) / 2 });
  overlay.addChild(body);
  panel(body, 0, 0, w, h, { weight: 3, radius: 22 });
  const titles = { settings: 'Ajustes', pay: 'Tabla de pagos', rules: 'Reglas', session: info.name, auto: 'Juego automático', history: 'Historial de rondas' };
  const heading = label(body, titles[modal], 25, 40, 35, { align: 0, color: titleInk, serif: true });
  if (modal === 'session') {
    if (heading.width > w - 50) heading.scale.set((w - 50) / heading.width);
    label(body, 'Prueba el juego con créditos demo', w / 2, 96, 20, { color: muted });
    const demo = key(body, 24, 126, w - 48, 63, 'Jugar demo', actions.demo, { size: 22 });
    key(body, 24, 200, w - 48, 60, 'Volver al lobby', actions.lobby, { size: 20 });
    const status = label(body, '', w / 2, 289, 15);
    return {
      overlay,
      veil,
      update(state) {
        demo.enable(!state.pending);
        status.text = state.message;
      },
    };
  }
  key(body, w - 69, 14, 54, 53, '×', actions.close, { size: 31, title: 'Cerrar menú' });
  if (modal === 'settings') {
    const sound = key(body, 24, 101, w - 48, 66, 'Sonido', actions.sound, { size: 22, title: 'Cambiar sonido' });
    const speed = key(body, 24, 181, w - 48, 66, 'Velocidad', actions.speed, { size: 22, title: 'Cambiar velocidad' });
    const full = key(body, 24, 261, w - 48, 66, 'Pantalla completa', actions.fullscreen, { size: 22 });
    key(body, 24, 341, w - 48, 66, 'Tabla de pagos', actions.pay, { size: 22 });
    if (respin || skin) {
      key(body, 24, 421, (w - 56) / 2, 66, 'Juego automático', actions.auto, { size: 18 });
      key(body, w / 2 + 4, 421, (w - 56) / 2, 66, 'Historial', actions.history, { size: 18 });
    }
    label(body, 'Flechas · navegar     Enter · elegir     Esc · cerrar', w / 2, h - 37, portrait ? 15 : 18, { color: muted });
    return {
      overlay,
      veil,
      update(state) {
        sound.text(state.sound ? 'Sonido · activado' : 'Sonido · desactivado');
        speed.text(state.fast ? 'Velocidad · rápida' : 'Velocidad · normal');
        full.enable(Boolean(document.fullscreenEnabled || document.fullscreenElement));
      },
    };
  }

  if (modal === 'auto') {
    label(body, 'Elige cuántos giros hacer', w / 2, 102, 23);
    const buttonWidth = (w - 64) / 3;
    [10, 25, 50, 100, 250, 500].forEach((count, i) => {
      key(body, 24 + i % 3 * (buttonWidth + 8), 144 + Math.floor(i / 3) * 77, buttonWidth, 62,
        String(count), () => actions.startAuto(count), { title: `Iniciar ${count} giros automáticos` });
    });
    const stopLabel = respin ? 'Parar al activar el respin' : 'Parar al activar una función';
    const stop = key(body, 24, 313, w - 48, 64, '', actions.stopOnFeature, { title: stopLabel });
    label(body, 'Pulsa Parar en el gabinete para cancelar los siguientes giros.', w / 2, 412, portrait ? 14 : 17, { color: muted });
    return {
      overlay, veil,
      update(state) {
        stop.select(state.stopOnFeature);
        stop.text(`${stopLabel} · ${state.stopOnFeature ? 'Sí' : 'No'}`);
      },
    };
  }

  if (modal === 'history') {
    const rows = Array.from({ length: historyPageSize }, (_, i) => {
      const y = 118 + i * 64;
      let roundId;
      const caption = label(body, '', 25, y, 16, { align: 0 });
      const verify = key(body, w - 112, y - 23, 90, 48, 'Verificar', () => actions.verify(roundId), { size: 14, title: `Verificar ronda ${i + 1} de esta página` });
      return (round) => {
        roundId = round?.roundId;
        caption.text = round ? `${round.roundId} · Apuesta ${credits.format(round.bet)} · Premio ${credits.format(round.win)}` : '';
        verify.enable(Boolean(round));
      };
    });
    const previous = key(body, 24, 429, 53, 49, '‹', () => actions.historyStep(-1), { size: 26, title: 'Página anterior' });
    const next = key(body, w - 77, 429, 53, 49, '›', () => actions.historyStep(1), { size: 26, title: 'Página siguiente' });
    const page = label(body, '', w / 2, 453, 17);
    const status = label(body, '', w / 2, 511, 16, { color: muted });
    const proof = Array.from({ length: 4 }, (_, i) =>
      label(body, '', w / 2, 512 + i * 14, 12, { color: muted }));
    return {
      overlay, veil,
      update(state) {
        const start = state.historyPage * historyPageSize;
        rows.forEach((draw, i) => draw(state.history[start + i]));
        previous.enable(start > 0);
        next.enable(start + historyPageSize < state.history.length);
        page.text = state.history.length ? `Página ${state.historyPage + 1} de ${Math.ceil(state.history.length / historyPageSize)}` : '';
        status.text = state.historyMessage;
        status.y = state.historyProof ? 495 : 511;
        proof.forEach((line, i) => {
          line.scale.set(1);
          line.text = state.historyProof?.[i] ?? '';
          if (line.width > w - 44) line.scale.set((w - 44) / line.width);
        });
      },
    };
  }

  if (modal === 'rules') {
    const sections = skin && !respin ? [
      ['Cómo se gana', info.ladder ? [
        `${info.cols}×${info.rows} · ${info.ways.toLocaleString('es-419')} combinaciones.`,
        'Pagan símbolos iguales en al menos tres rodillos desde la izquierda.',
        'Los ganadores salen y caen nuevos símbolos.',
        'WILD sustituye salvo SCATTER y no aparece en el primer rodillo.',
      ] : anywhere ? [
        `${info.cols}×${info.rows} · Pagan ${info.tiers[0]} o más iguales en cualquier lugar.`,
        'Los símbolos ganadores salen y caen otros desde arriba.',
      ] : [
        `${info.lines.length} líneas fijas · Cuatro símbolos desde la izquierda.`,
        `Los comodines sustituyen. Pantalla llena ×${info.fullScreenMult}.`,
      ]],
      ['Funciones', info.ladder ? [
        `${info.scatter.min} SCATTER al final conceden ${info.scatter.spins} giros gratis.`,
        `Cada SCATTER adicional suma ${info.scatter.extra} giros.`,
        `${info.scatter.reMin} SCATTER en el bonus añaden ${info.scatter.reSpins} giros o más.`,
        `Escalera base: ${info.ladder.base.join(' → ')}`,
        `Escalera gratis: ${info.ladder.free.join(' → ')}`,
        `Máximo de ${info.scatter.maxSpins} giros gratis por ronda.`,
      ] : anywhere ? [
        `${info.scatter.min} SCATTER al final conceden ${info.scatter.spins} giros gratis.`,
        `${info.scatter.reMin} SCATTER en el bonus añaden ${info.scatter.reSpins} giros.`,
        info.multValues.baseEnabled ? 'Los multiplicadores pueden caer en giros base y gratis.'
          : 'Los multiplicadores aparecen en giros gratis.',
        'Con premio, se suman los multiplicadores visibles al final.',
        'En giros gratis el total acumulado se aplica a cada giro con premio.',
        `Máximo de ${info.scatter.maxSpins} giros gratis por ronda.`,
      ] : [
        ...(skin.wildCue ? [info.theme.cue] : []),
        'De uno a tres rodillos enteros se convierten en comodines antes de pagar.',
      ]],
      ['Datos del juego', [
        `RTP ${info.rtp.toFixed(2)} % · Premio máximo ×${info.maxWin}`,
        'Un mal funcionamiento anula todas las jugadas y pagos.',
        info.configHash,
      ]],
    ] : [
      ['Cómo se gana', [
        `${info.cols}×${info.rows} con ${info.lines.length} líneas fijas de izquierda a derecha.`,
        panda ? 'El panda sustituye símbolos. Cinco pandas pagan el máximo de la tabla.'
          : 'El comodín sustituye símbolos en las líneas de pago.',
        `Un símbolo y comodines en toda la pantalla multiplican el premio ×${info.fullScreenMult}.`,
      ]],
      ['Respin con bloqueo', [
        `Puede activarse al azar. Solo caen el símbolo elegido, ${panda ? 'pandas' : 'comodines'} o vacíos.`,
        'Los símbolos quedan fijos. Solo vuelven a girar las casillas vacías.',
        `Termina sin símbolos nuevos, al llenar el tablero o tras ${info.feature.maxRespins} respins.`,
        'Se paga el tablero final.',
      ]],
      ['Datos del juego', [
        `RTP ${info.rtp.toFixed(2)} % · Premio máximo ×${info.maxWin}`,
        'El servidor registra el resultado y el saldo antes de la animación.',
        'Un mal funcionamiento anula todas las jugadas y pagos.',
        info.configHash,
      ]],
    ];
    if (poker) {
      sections[0][1] = chance.rules;
      sections.splice(1, 1);
    } else if (chance) {
      const rules = chance.rules.slice();
      if (chance.odds != null) rules.push(`Probabilidad de activación por giro: ${chance.odds.toLocaleString('es')} %.`);
      sections[1] = [info.theme.cue, rules];
    }
    actions.describeRules(sections);
    let nextY = 100;
    sections.forEach(([heading, lines], i) => {
      const y = chance ? nextY : skin && !respin && i === 2 ? 411 : 100 + i * 143;
      label(body, heading, 25, y, 22, { align: 0, color: gold });
      let lineY = y + 30;
      for (const line of lines) {
        const text = label(body, line, 25, lineY, portrait ? 12 : 15, { align: 0, wrap: chance ? w - 50 : undefined });
        if (chance) text.anchor.y = 0;
        lineY += chance ? text.height + 8 : 22;
      }
      nextY = lineY + 22;
    });
    return { overlay, veil, update() {} };
  }

  if (panda || skin) key(body, w - 181, 14, 95, 53, 'Reglas', actions.rules, { size: 16 });
  label(body, skin ? info.tag : respin ? 'Cinco símbolos iguales desde el primer rodillo' : '3 a 5 símbolos iguales desde el primer rodillo', 25, 91, portrait ? 17 : 20, { align: 0, color: muted });
  const stake = label(body, 'Multiplicadores de la apuesta total', 25, 122, 17, { align: 0, color: muted });
  const pays = info.paytable[0]?.pays ?? [];
  const paysCount = pays.length;
  const columns = skin ? Array.from({ length: paysCount }, (_, i) => w - 55 - (paysCount - 1 - i) * 68)
    : respin ? [w * 0.82] : [w * 0.56, w * 0.72, w * 0.87];
  columns.forEach((x, i) => label(body, pays[i].label, x, 157, 14, { color: muted }));
  const bonusRows = chance?.paytable.length ?? 0;
  const densePay = info.paytable.length > 0 && bonusRows > 5;
  const bonusStep = densePay ? 27 : 35;
  const bonusRowsPerColumn = densePay ? Math.ceil(bonusRows / 2) : bonusRows;
  const available = bonusRows && !poker ? h - 246 - bonusRowsPerColumn * bonusStep : h - 220;
  const rowHeight = skin && !respin ? Math.min(chance ? 36 : 42, available / info.paytable.length) : respin ? 42 : 50;
  const payAmounts = info.paytable.map(({ sym, pays }, i) => {
    const y = 193 + i * rowHeight;
    panel(body, 22, y - (rowHeight - 4) / 2, w - 44, rowHeight - 4, { border: 0x39564a, weight: 1, fill: 0x142d28, radius: 8 });
    const icon = new Sprite(textures[sym]);
    icon.anchor.set(0.5);
    icon.position.set(49, y);
    placeArt(icon, 38, Math.min(37, rowHeight - 5));
    body.addChild(icon);
    const name = label(body, info.symbols[sym].n, 79, y, 17, { align: 0 });
    if (skin) {
      const nameWidth = columns[0] - 116;
      if (name.width > nameWidth) name.scale.set(nameWidth / name.width);
    }
    const amounts = columns.map((x, j) => label(body, pays[j].x + '×', x, y, skin ? 16 : 21, { color: gold }));
    return (bet) => amounts.forEach((amount, j) => { amount.text = credits.format(pays[j].x * bet); });
  });
  const chanceAmounts = [];
  if (bonusRows) {
    const y = info.paytable.length ? 193 + info.paytable.length * rowHeight : 157;
    label(body, poker ? 'Manos de póquer' : 'Premios del bono', 25, y, 17, { align: 0, color: gold });
    chanceAmounts.push(...chance.paytable.map(({ label: name, x }, i) => {
      const rowY = y + (densePay ? 24 : 32) + i % bonusRowsPerColumn * bonusStep;
      const rowSize = densePay ? 24 : 30;
      const rowWidth = densePay ? (w - 52) / 2 : w - 44;
      const left = 22 + Math.floor(i / bonusRowsPerColumn) * (rowWidth + 8);
      panel(body, left, rowY - rowSize / 2, rowWidth, rowSize, { border: 0x39564a, weight: 1, fill: 0x142d28, radius: 8 });
      label(body, name, left + 15, rowY, 16, { align: 0 });
      const amount = label(body, '', left + rowWidth - (densePay ? 37 : 53), rowY, 16, { color: gold });
      return (bet) => { amount.text = credits.format(x * bet); };
    }));
  }
  if (respin) {
    const wild = panda ? 'El panda' : koi ? 'El koi' : 'El comodín';
    label(body, skin ? `Pantalla llena ×${info.fullScreenMult}.` : `${wild} actúa como comodín. Pantalla llena ×${info.fullScreenMult}.`, w / 2, 500, 17, { color: muted });
    label(body, 'En el respin se bloquean los símbolos que caen.', w / 2, 525, 16, { color: muted });
  }
  const payNote = info.ladder ? 'Los pagos se multiplican por las combinaciones y la cascada.'
    : anywhere ? 'Se cuentan los símbolos iguales en todo el tablero.'
      : poker ? 'Se paga la mejor mano de la fila central.'
        : `${info.lines.length} líneas fijas · Los premios de cada línea se suman.`;
  label(body, payNote, w / 2, respin ? 547 : h - 36, portrait ? 17 : 19, { color: muted });
  return {
    overlay, veil,
    update(state) {
      if (!skin) return;
      const bet = info.bets[state.betIndex];
      stake.text = `Importes para la apuesta de ${credits.format(bet)}${info.ladder ? ' · por combinación' : ''}`;
      payAmounts.forEach((update) => update(bet));
      chanceAmounts.forEach((update) => update(bet));
      if (chance) actions.describePay([
        ...info.paytable.flatMap(({ sym, pays }) => pays.map(({ label, x }) =>
          `${info.symbols[sym].n} · ${label} · ${credits.format(x * bet)}`)),
        ...chance.paytable.map(({ label, x }) => `${label} · ${credits.format(x * bet)}`),
      ]);
    },
  };
}

export function createArcadeView(stage, textures, actions, info, { koi, panda, skin, effect, bonusBackground }) {
  const hasAuto = koi || panda || Boolean(skin);
  const expansionRespin = skin && info.feature?.type === 'respinLock';
  const palette = skin && {
    frame: parseInt(info.theme.bg1.slice(1), 16),
    accent: parseInt(info.theme.accent.slice(1), 16),
    wells: gradient([info.theme.tile2, info.theme.tile, info.theme.tile2], true),
  };
  const { bets, symbols } = info;
  const allRows = Array.from({ length: info.rows }, (_, row) => row);
  const back = new Sprite(textures.back);
  back.anchor.set(0.5);
  const root = new Container();
  stage.addChild(back, root);
  const cabinet = new Container();
  root.addChild(cabinet);
  let overlay;
  let dialog;
  let modal = null;
  let layout;
  let machine;
  let showDice;
  let showChance;
  let meters;
  let keys;
  let shade;
  let viewport;
  let flights;
  let backScale;
  let backCenter;

  function fitVeil() {
    if (!dialog) return;
    dialog.veil.position.set(viewport.x, viewport.y);
    dialog.veil.width = viewport.width;
    dialog.veil.height = viewport.height;
  }

  function compose(portrait) {
    for (const node of cabinet.removeChildren()) node.destroy({ children: true });
    if (overlay) {
      overlay.destroy({ children: true });
      overlay = null;
      dialog = null;
      modal = null;
    }
    const width = portrait ? 540 : 1440;
    const secondBetRow = portrait && bets.length > 5;
    const extraBetHeight = secondBetRow ? 73 : 0;
    const board = portrait
      ? { x: 26, y: 101, width: 488, height: 469 }
      : { x: 168, y: 76, width: 917, height: 590 };
    let portraitOffset = 0;
    if (skin?.squareCells) {
      const heightScale = portrait ? 1 : skin.landscapeCellHeightScale ?? 1;
      const cell = Math.min(board.width / info.cols, board.height / (info.rows * heightScale));
      const fittedWidth = cell * info.cols;
      const fittedHeight = cell * info.rows * heightScale;
      board.x += (board.width - fittedWidth) / 2;
      if (portrait) portraitOffset = board.height - fittedHeight;
      else board.y += board.height - fittedHeight;
      board.width = fittedWidth;
      board.height = fittedHeight;
    }
    const height = portrait ? 920 + extraBetHeight - portraitOffset : 810;
    layout = { portrait, width, height, board };
    const title = label(cabinet, info.name.toUpperCase(), width / 2, 32, portrait ? 33 : 37, {
      color: palette?.accent ?? titleInk, spacing: 3, serif: true,
    });
    if (title.width > width - 52) title.scale.set((width - 52) / title.width);
    machine = makeReels(cabinet, board, textures, Object.keys(symbols), info, { koi, panda, palette });
    showDice = info.chance?.kind === 'craps' ? diceBoard(cabinet, board, palette) : null;
    showChance = info.chance && !['craps', 'poker'].includes(info.chance.kind)
      ? chanceBoard(cabinet, board, textures, info, actions, palette, { panel, label, key, placeArt }) : null;
    const center = portrait ? width / 2 : board.x + board.width / 2;
    if (info.ladder || info.multValues) {
      panel(cabinet, center - 236, portrait ? 55 : 45, 472, 26,
        { fill: palette.frame, border: palette.accent, radius: 7, weight: 1 });
    }
    const ladder = info.ladder && label(cabinet, '', center,
      portrait ? 68 : 58, portrait ? 18 : 19, { color: palette.accent });
    const multiplier = info.multValues && label(cabinet, '', center,
      portrait ? 68 : 58, 17, { color: palette.accent });
    const target = koi || panda || expansionRespin ? new Sprite(textures.W) : null;
    if (target) {
      target.anchor.set(0.5);
      const portraitTargetY = expansionRespin ? 61 : 42;
      target.position.set(portrait ? 476 : 1185, portrait ? portraitTargetY : 73);
      cabinet.addChild(target);
    }

    const lockMap = panda || expansionRespin ? new Graphics() : null;
    if (lockMap) {
      const portraitMapX = expansionRespin ? 42 : 225;
      lockMap.position.set(portrait ? portraitMapX : 1240, 49);
      cabinet.addChild(lockMap);
    }

    const shadeY = board.y + board.height + 14;
    shade = new Graphics().rect(0, 0, width, height - shadeY).fill(footerShade);
    shade.y = shadeY;
    cabinet.addChild(shade);
    const meterY = portrait ? 610 - portraitOffset : 701;
    meters = {
      balance: meter(cabinet, 'SALDO', portrait ? 27 : 199, meterY, portrait ? 233 : 172, 69),
      win: meter(cabinet, 'ÚLTIMO PREMIO', portrait ? 280 : 1069, meterY, portrait ? 233 : 172, 69),
    };
    const betWidth = portrait ? 90 : bets.length > 5 ? 69 : 105;
    const betGap = portrait ? 9 : 7;
    const perRow = portrait ? 5 : bets.length;
    const betY = portrait ? 692 - portraitOffset : 726;
    label(cabinet, 'APUESTA POR GIRO', width / 2, betY - 14, 14, { color: muted, spacing: 1.25 });
    const amounts = bets.map((bet, i) => {
      const row = Math.floor(i / perRow);
      const count = Math.min(perRow, bets.length - row * perRow);
      const betX = (width - count * betWidth - (count - 1) * betGap) / 2;
      return key(cabinet, betX + (betWidth + betGap) * (i % perRow), betY + row * 73, betWidth, 66,
        credits.format(bet), () => actions.bet(i), {
          size: betWidth < 90 ? 19 : 26, tone: 'ticket',
          title: 'Apostar ' + bet + (bet === 1 ? ' crédito' : ' créditos'),
        });
    });
    const status = label(cabinet, '', width / 2, shadeY + 12, portrait ? 18 : 17, { color: cream });
    const next = skin?.dismissible && key(cabinet, portrait ? 413 : 1020, shadeY - 5, 100, 36,
      'Continuar', actions.skip, { size: 15 });
    const rightX = portrait ? 27 : 1140;
    const spinY = portrait ? 766 + extraBetHeight - portraitOffset : 302;
    const spinW = portrait ? (skin ? 350 : 486) : 170;
    const spinH = portrait ? 70 : 170;
    const railX = 1168;
    const railWidth = 112;
    if (!portrait) panel(cabinet, railX, hasAuto ? 153 : 214, railWidth, hasAuto ? 442 : 381, { fill: rail, weight: 2, radius: 22 });
    const auto = hasAuto ? key(cabinet, portrait ? (skin ? 389 : 26) : 1177,
      portrait ? (skin ? spinY : 16) : 165, portrait && skin ? 124 : 94, portrait ? (skin ? spinH : 50) : 55, 'AUTO', actions.auto,
      { size: 14, title: 'Juego automático' }) : null;
    const spin = key(cabinet, rightX, spinY, spinW, spinH, 'GIRAR', actions.spin,
      { size: portrait ? 27 : 20, tone: portrait ? 'ember' : 'round' });
    const speed = portrait ? null : key(cabinet, 1177, 238, 94, 55, hasAuto ? 'TURBO' : 'RÁPIDO', actions.speed,
      { size: 14, title: 'Cambiar velocidad' });
    const adjustY = portrait ? 849 + extraBetHeight - portraitOffset : 531;
    const adjustGap = portrait ? 9 : 8;
    const railInset = 8;
    const adjustW = portrait ? 69 : (railWidth - 2 * railInset - adjustGap) / 2;
    const adjustX = portrait ? rightX : railX + railInset;
    const down = key(cabinet, adjustX, adjustY, adjustW, 55, '−', () => actions.step(-1), { size: 30, title: 'Reducir apuesta' });
    const up = key(cabinet, adjustX + adjustW + adjustGap, adjustY, adjustW, 55, '+', () => actions.step(1),
      { size: 30, title: 'Aumentar apuesta' });
    const settings = key(cabinet, portrait ? 183 : 1177, portrait ? adjustY : 473, portrait ? 157 : 94, 55, 'Ajustes', actions.settings,
      { size: portrait ? 19 : 15 });
    const utilityY = portrait ? adjustY : 733;
    const utilityWidth = portrait ? 75 : 55;
    key(cabinet, portrait ? 349 : 75, utilityY, utilityWidth, 55, 'Lobby', actions.lobby,
      { title: 'Volver al lobby', icon: 'lobby' });
    const pay = key(cabinet, portrait ? 438 : 1310, utilityY, utilityWidth, 55, 'Pagos', actions.pay,
      { title: 'Tabla de pagos', icon: 'pay' });
    if (multiplier) {
      const layer = new Container();
      cabinet.addChild(layer);
      flights = { layer, board, collect: null };
    }
    keys = { amounts, status, next, ladder, multiplier, spin, down, up, settings, pay, speed, auto, target, lockMap };
  }

  return {
    resize(app, host) {
      const screenWidth = Math.max(1, host.clientWidth);
      const screenHeight = Math.max(1, host.clientHeight);
      const portrait = screenWidth / screenHeight < 1.32;
      if (layout?.portrait !== portrait) compose(portrait);
      const { width, height, board } = layout;
      const zoom = Math.min(screenWidth / width, screenHeight / height);
      app.renderer.resize(screenWidth, screenHeight);
      backCenter = screenWidth / 2;
      backScale = Math.max(screenWidth / back.texture.width, screenHeight / back.texture.height);
      back.position.set(backCenter, screenHeight / 2);
      back.scale.set(backScale);
      root.position.set((screenWidth - width * zoom) / 2, (screenHeight - height * zoom) / 2);
      root.scale.set(zoom);
      if (effect) {
        Object.assign(effect.style, {
          inset: `${root.y + board.y * zoom}px auto auto ${root.x + board.x * zoom}px`,
          width: `${board.width * zoom}px`,
          height: `${board.height * zoom}px`,
        });
      }
      viewport = {
        x: -root.x / zoom,
        y: -root.y / zoom,
        width: screenWidth / zoom,
        height: screenHeight / zoom,
      };
      shade.x = viewport.x;
      shade.width = viewport.width;
      shade.height = viewport.y + viewport.height - shade.y;
      fitVeil();
    },
    update(state) {
      showDice?.(state.spin?.scene?.dice);
      back.visible = !(bonusBackground && state.free);
      const nextModal = state.modal;
      if (modal !== nextModal) {
        if (overlay) overlay.destroy({ children: true });
        overlay = null;
        dialog = null;
        modal = nextModal;
        cabinet.eventMode = modal ? 'none' : 'auto';
        cabinet.accessibleChildren = !modal;
        if (modal) {
          const { width, height, portrait } = layout;
          dialog = mountDialog(root, width, height, portrait, textures, actions, modal, info, { koi, panda, skin });
          overlay = dialog.overlay;
          fitVeil();
        }
      }
      dialog?.update(state);
      const busy = state.pending || Boolean(state.spin);
      const canBet = !busy && !state.blocked && !state.auto;
      if (panda || skin) meters.balance.caption.text = state.player?.demo ? 'SALDO DEMO' : 'SALDO';
      meters.balance.value.text = credits.format(state.balance);
      meters.win.value.text = credits.format(state.lastWin);
      keys.amounts.forEach((button, i) => {
        button.select(i === state.betIndex);
        button.enable(canBet);
      });
      keys.status.text = state.message;
      if (skin) {
        keys.next?.show(state.canSkip);
        const maxWidth = layout.portrait ? (state.canSkip ? 365 : 485) : state.canSkip ? 570 : 740;
        keys.status.x = state.canSkip && layout.portrait ? 209 : layout.width / 2;
        keys.status.scale.set(1);
        if (keys.status.width > maxWidth) keys.status.scale.set(maxWidth / keys.status.width);
      }
      if (keys.ladder) {
        keys.ladder.text = state.cue ? `${state.featureStatus}  ·  ${state.cue}` : state.featureStatus;
        if (effect) {
          keys.ladder.scale.set(1);
          if (keys.ladder.width > 450) keys.ladder.scale.set(450 / keys.ladder.width);
        }
      }
      if (keys.multiplier) {
        keys.multiplier.text = (state.cue ? `${state.featureStatus} · ${state.cue}` : state.featureStatus).toUpperCase();
        keys.multiplier.scale.set(1);
        if (keys.multiplier.width > 450) keys.multiplier.scale.set(450 / keys.multiplier.width);
      }
      keys.spin.enable(canBet || state.auto > 0);
      keys.spin.text(state.auto ? `PARAR · ${state.auto}` : busy ? 'GIRANDO' : 'GIRAR');
      keys.auto?.enable(canBet || state.auto > 0);
      keys.auto?.select(state.auto > 0);
      keys.auto?.text(state.auto ? 'PARAR' : 'AUTO');
      keys.settings.enable(!busy && !state.auto);
      keys.pay.enable(!busy && !state.auto);
      keys.speed?.select(state.fast);
      keys.speed?.enable(!busy && !state.auto);
      keys.down.enable(canBet && state.betIndex > 0);
      keys.up.enable(canBet && state.betIndex < bets.length - 1);
      if (keys.lockMap) {
        keys.lockMap.clear();
        if (state.target) {
          for (let col = 0; col < info.cols; col++) {
            for (let row = 0; row < info.rows; row++) {
              const locked = state.locked.some(([c, r]) => c === col && r === row);
              keys.lockMap.roundRect(col * 18, row * 14, 15, 11, 3)
                .fill(locked ? 0xa9ce87 : 0x233c36).stroke({ color: 0xc7b382, width: 1 });
            }
          }
        }
      }
      if (keys.target) {
        keys.target.visible = Boolean(state.target);
        if (state.target) {
          keys.target.texture = textures[state.target];
          const size = layout.portrait ? 54 : 90;
          placeArt(keys.target, size, size);
        }
      }
    },
    draw(state, now) {
      if (state.scenePan) {
        const progress = Math.min(1, (now - state.scenePan.start) / state.scenePan.length);
        const offset = Math.sin(Math.PI * progress) * 0.04;
        back.x = backCenter * (1 + offset);
        back.scale.set(backScale * (1 + offset));
        if (progress === 1) state.scenePan = null;
      }
      machine.reels.forEach((reel, i) => {
        const animation = state.spin?.reels[i];
        if (!animation) {
          const round = state.spin;
          const transition = round?.transition;
          if (transition && now >= transition.start) {
            const progress = Math.min(1, (now - transition.start) / transition.duration);
            if (transition.origins) {
              reel.paint(transition.grid[i], 0, null, progress, transition.origins[i]);
            } else if (transition.wild === i) {
              if (progress < 0.5) reel.paint(state.grid[i], 0, allRows, 1 - progress * 2);
              else reel.paint(transition.grid[i], 0, allRows, progress * 2 - 1);
            } else reel.paint(state.grid[i], 0);
          } else if (round?.next && now >= round.nextAt) {
            const progress = round.reducedMotion ? 1 : Math.min(1, (now - round.nextAt) / round.nextDuration);
            reel.paint(round.next.grid[i], 0, round.changedRows[i], progress);
          } else reel.paint(state.grid[i], 0);
          return;
        }
        const progress = Math.max(0, Math.min(1, (now - state.spin.start) / animation.duration));
        const travel = state.spin.reducedMotion && progress < 1 ? 0 : animation.steps * (1 - (1 - progress) ** 2.6);
        reel.paint(animation.strip, travel);
      });
      machine.decorate(state.locked, state.full);
      machine.award(state.wins, now - state.awardStart);
      showChance?.(state.spin, now);
      if (flights) {
        const round = state.spin;
        const collect = round?.reducedMotion ? null : round?.scene?.collect;
        const { layer, board } = flights;
        if (collect !== flights.collect) {
          for (const child of layer.removeChildren()) child.destroy();
          flights.collect = collect;
          for (const [col, row] of collect ?? []) {
            label(layer, `×${multiplierValue(state.grid[col][row])}`, 0, 0, 24, { color: gold });
          }
        }
        layer.children.forEach((token, i) => {
          const [col, row] = collect[i];
          const x = board.x + (col + 0.5) * board.width / info.cols;
          const y = board.y + (row + 0.5) * board.height / info.rows;
          const progress = Math.min(1, (now - round.shownAt) / (round.advanceAt - round.shownAt));
          token.position.set(x + (keys.multiplier.x - x) * progress, y + (keys.multiplier.y - y) * progress);
          token.alpha = 1 - progress ** 3;
        });
      }
    },
  };
}
