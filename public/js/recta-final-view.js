import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';

const cream = 0xffefd2;
const muted = 0xc6d2bd;
const gold = 0xe8c381;
const bronze = 0x91744c;
const metal = new FillGradient({
  end: { x: 0, y: 1 },
  colorStops: [{ offset: 0, color: 0xf4d69b }, { offset: 1, color: 0xb57b42 }],
});
const lanes = [0xa63d35, 0x345caa, 0x6d428f, 0x98702b, 0x347657, 0x454d59, 0xa8532c, 0xa44467];

function plaque(graphics, x, y, w, h, fill, border, radius = 10) {
  graphics.roundRect(x, y, w, h, radius).fill(fill);
  if (border) graphics.stroke({ color: border, width: 1 });
}

function label(parent, { serif = false, align = 0.5 } = {}) {
  const text = new Text({
    style: { fontFamily: serif ? 'Georgia, serif' : 'Segoe UI, sans-serif', fontWeight: '700', fill: cream },
  });
  text.anchor.set(align, 0.5);
  parent.addChild(text);
  return text;
}

function caption(node, value, x, y, size, color = cream, maxWidth = Infinity) {
  node.text = value;
  node.style.fontSize = size;
  node.style.fill = color;
  node.position.set(x, y);
  node.scale.set(1);
  if (node.width > maxWidth) node.scale.set(maxWidth / node.width);
}

function key(parent, app, action, lane) {
  const node = new Container();
  const shape = new Graphics();
  const name = label(node);
  const number = lane ? label(node, { serif: true }) : null;
  node.addChildAt(shape, 0);
  node.accessibleType = 'button';
  node.accessiblePointerEvents = 'none';
  node.on('pointertap', event => { if (!event.button && node.eventMode === 'static') action(); });
  let hovered = false;
  let focused = false;
  let paint = () => {};
  for (const [event, active] of [['pointerover', true], ['pointerout', false]]) {
    node.on(event, () => { hovered = active; paint(); app.render(); });
  }
  for (const [event, active] of [['mouseover', true], ['mouseout', false]]) {
    // Pixi accessibility emits these events when its keyboard proxy gains or loses focus.
    node.on(event, () => { focused = active; paint(); app.render(); });
  }
  parent.addChild(node);
  return {
    place(text, x, y, w, h, { visible = true, enabled = true, selected = false, primary = false, hint = text } = {}) {
      node.visible = visible;
      node.accessible = visible && enabled;
      node.accessibleTitle = hint;
      node.accessibleHint = hint;
      node.eventMode = visible && enabled ? 'static' : 'none';
      node.cursor = enabled ? 'pointer' : 'default';
      node.position.set(x, y);
      node.hitArea = new Rectangle(0, 0, w, h);
      if (!visible) return;
      paint = () => {
        const hot = enabled && (hovered || focused);
        const fill = primary ? metal : selected ? 0x365b43 : hot ? 0x25483a : 0x163328;
        shape.clear();
        plaque(shape, 0, 0, w, h, enabled ? fill : 0x172922, hot ? cream : selected || primary ? gold : 0x54705b, 8);
        if (lane) {
          const side = Math.min(50, h - 14, Math.max(33, w * 0.28));
          const cx = side / 2 + 8;
          plaque(shape, 8, (h - side) / 2, side, side, lanes[lane - 1], null, 6);
          caption(number, String(lane), cx, h / 2, side * 0.63);
          const start = side + 15;
          caption(name, text, (start + w - 7) / 2, h / 2, Math.min(20, w * .115), cream, w - start - 8);
        } else {
          caption(name, text, w / 2, h / 2, Math.min(17, h * .35), enabled && primary ? 0x24180e : cream, w - 10);
        }
      };
      paint();
    },
  };
}

function fit(sprite, x, y, w, h, cover = false) {
  sprite.position.set(x + w / 2, y + h / 2);
  sprite.scale.set((cover ? Math.max : Math.min)(w / sprite.texture.width, h / sprite.texture.height));
}

export function createRaceCabinet(app, ground, actions) {
  const background = new Sprite(ground);
  const artwork = new Sprite(Texture.EMPTY);
  artwork.anchor.set(0.5);
  background.anchor.set(0.5);
  const backdrop = new Graphics();
  const frames = new Graphics();
  const decoration = new Graphics();
  const front = new Container();
  app.stage.addChild(background, backdrop, frames, artwork, decoration, front);

  const title = label(front, { serif: true });
  const balance = label(front);
  const heading = label(front, { serif: true });
  const detail = label(front);
  const stake = label(front);
  const payout = label(front);
  const podium = label(front);
  const horses = Array.from({ length: 8 }, (_, index) =>
    key(front, app, () => actions.choose(index + 1), index + 1));
  const lobby = key(front, app, actions.lobby);
  const sound = key(front, app, actions.sound);
  const less = key(front, app, () => actions.bet(-1));
  const more = key(front, app, () => actions.bet(1));
  const start = key(front, app, actions.start);
  const resume = key(front, app, actions.resume);
  let model;
  let progress = 0;
  let progressBounds;

  function drawProgress() {
    decoration.clear();
    if (!progressBounds) return;
    const { x, y, w } = progressBounds;
    decoration.rect(x, y, w, 3).fill(0x20352a);
    if (progress) decoration.rect(x, y, w * progress, 3).fill(gold);
  }

  function draw() {
    if (!model) return;
    const { width, height } = app.screen;
    const portrait = width <= 600 && width < height;
    const compact = height < 480 || portrait;
    const margin = width < 380 ? 8 : compact ? 12 : 24;
    const w = Math.min(width - margin * 2, 1060);
    const x = (width - w) / 2;
    const headerH = compact ? 50 : 66;
    const baseTop = margin + headerH + (compact ? 8 : 16);
    const { phase, names, selected, player, bet, amount, titleText, detailText, result, soundOn,
      canStart, canLess, canMore, playing, canResume } = model;
    const selecting = phase === 'ready' || phase === 'retry';
    const isResult = phase === 'result';
    const withTicket = selecting && (selected || phase === 'retry') && player;
    const isMedia = phase === 'playing' || isResult;
    const availableHeight = height - baseTop - margin;
    const h = selecting && !portrait ? Math.min(availableHeight, withTicket ? 416 : 344) : availableHeight;
    const top = baseTop + (availableHeight - h) * .56;
    fit(background, 0, 0, width, height, true);
    backdrop.clear().rect(0, 0, width, height).fill({ color: 0x071e15, alpha: selecting ? .26 : .46 });
    frames.clear();
    plaque(frames, x, margin, w, headerH, 0x0b241b, bronze, 10);
    caption(title, 'Recta Final', width / 2, margin + headerH / 2, width < 420 ? 23 : compact ? 31 : 43, cream, w - 168);
    const left = width < 420 ? 54 : 75;
    const right = width < 420 ? 72 : 117;
    lobby.place('Lobby', x + 7, margin + (headerH - 44) / 2, left, 44, { hint: 'Volver al lobby' });
    sound.place(soundOn ? 'Con sonido' : 'Sin sonido', x + w - right - 7, margin + (headerH - 44) / 2, right, 44, {
      hint: 'Cambiar sonido',
    });

    const inner = compact ? 10 : 20;
    const ticketH = portrait ? 103 : 64;
    const mediaFooter = isResult ? 137 : (compact ? 54 : 68);
    plaque(frames, x, top, w, h, { color: 0x0b241b, alpha: selecting ? 0.91 : 1 }, bronze, 12);
    artwork.visible = isMedia && artwork.texture !== Texture.EMPTY;
    if (isMedia) {
      const videoH = h - mediaFooter - inner;
      plaque(frames, x + inner, top + inner, w - inner * 2, videoH, 0x061410, null, 7);
      if (artwork.visible) fit(artwork, x + inner, top + inner, w - inner * 2, videoH);
      progressBounds = playing ? { x: x + inner, y: top + inner + videoH - 3, w: w - inner * 2 } : null;
      resume.place('Reproducir carrera', width / 2 - 95, top + inner + videoH / 2 - 22, 190, 44, { visible: canResume, primary: true });
    } else {
      progressBounds = null;
      resume.place('', 0, 0, 0, 0, { visible: false });
    }
    drawProgress();

    const headH = compact ? 58 : 86;
    const cols = portrait ? 2 : 4;
    const rows = 8 / cols;
    const spacing = compact ? 7 : 12;
    const available = h - headH - inner - (withTicket ? ticketH + spacing : 0);
    const cellW = (w - 2 * inner - (cols - 1) * spacing) / cols;
    const cellH = Math.max(44, Math.min((available - (rows - 1) * spacing) / rows, compact ? 85 : 106));
    const gridH = rows * cellH + (rows - 1) * spacing;
    const gridTop = top + headH + Math.max(0, (available - gridH) / 2);
    for (const [index, horse] of horses.entries()) {
      horse.place(names[index], x + inner + (index % cols) * (cellW + spacing),
        gridTop + Math.floor(index / cols) * (cellH + spacing), cellW, cellH, {
          visible: selecting, enabled: player && phase === 'ready',
          selected: selected === index + 1,
          hint: `Caballo ${index + 1}, ${names[index]}`,
        });
    }

    const headingY = selecting ? top + (compact ? 20 : 30) : isMedia ? top + h - mediaFooter + 16 : top + h / 2 - 13;
    caption(heading, selecting && phase === 'ready' ? 'Elige tu caballo' : titleText,
      width / 2, headingY, compact ? 23 : 34, isResult && result?.win ? gold : cream, w - 24);
    const subtitle = selecting && phase === 'ready'
      ? (withTicket || !detailText ? (player ? `Saldo  ${amount} créditos` : titleText) : detailText)
      : phase === 'retry' ? '' : detailText;
    caption(detail, subtitle, width / 2, headingY + (compact ? 21 : 29), compact ? 12 : 15, muted, w - 24);
    caption(balance, isResult ? `Saldo  ${amount}` : '', x + inner + Math.min(66, (w - 2 * inner - 174) / 2),
      top + h - 30, 13, muted, w - 2 * inner - 183);
    caption(podium, isResult ? `1.º  #${result.winner}    ·    2.º  #${result.place}    ·    3.º  #${result.show}` : '',
      width / 2, top + h - 66, 15, gold, w - 24);

    const ticketY = top + h - inner - ticketH;
    if (withTicket) plaque(frames, x + inner, ticketY, w - inner * 2, ticketH, 0x081d16, 0x57705b, 8);
    const ticketLeft = x + inner + 7;
    const controlsY = ticketY + (portrait ? 52 : 10);
    const startW = portrait ? w - 2 * inner - 138 : Math.min(216, w * .31);
    const changing = Boolean(withTicket) && phase !== 'retry';
    less.place('−', ticketLeft, controlsY, 44, 44, { visible: changing, enabled: canLess, hint: 'Reducir apuesta' });
    more.place('+', ticketLeft + 75, controlsY, 44, 44, { visible: changing, enabled: canMore, hint: 'Aumentar apuesta' });
    caption(stake, changing ? bet : '', ticketLeft + 59, controlsY + 22, 13, gold, 31);
    const offerX = portrait ? width / 2 : (ticketLeft + 119 + x + w - inner - startW) / 2;
    caption(payout, withTicket ? detailText : '', offerX, ticketY + (portrait ? 25 : 32),
      compact ? 12 : 15, muted, portrait ? w - 2 * inner - 10 : w - startW - 2 * inner - 142);
    const startX = x + w - inner - startW - 6;
    const resultY = top + h - 52;
    start.place(isResult ? 'Elegir otro caballo' : phase === 'retry' ? 'Reintentar' : 'Iniciar carrera',
      isResult ? x + w - inner - 172 : startX, isResult ? resultY : controlsY, isResult ? 172 : startW, 44,
      { visible: Boolean(withTicket) || isResult, enabled: canStart || isResult, primary: true });
    app.render();
  }

  return {
    update(next) { model = next; draw(); },
    resize: draw,
    setMedia(texture) { artwork.texture = texture ?? Texture.EMPTY; draw(); },
    setProgress(value) { progress = value; drawProgress(); },
  };
}
