import { FillGradient } from 'pixi.js';

const vertical = (...colors) => new FillGradient({
  end: { x: 0, y: 1 },
  colorStops: colors.map((color, i) => ({ color, offset: i / (colors.length - 1) })),
});

export const night = vertical(0x06132d, 0x04192e, 0x031326);
export const panel = vertical(0x0c3055, 0x04152a, 0x071e38);
export const steel = vertical(0xf7ffff, 0xccebf6, 0xa3cbe2, 0xd7f4ff);
export const turquoise = vertical(0xc0fff7, 0x22f7e2, 0x00b3aa, 0x50ffe3);
export const prize = vertical(0xfff4cc, 0xffd467, 0xd58a25, 0xffe6a3);
export const brass = vertical(0xfff0b1, 0xfabd54, 0x97500f, 0xe5942c, 0xffe3a3);
export const buttonBlue = vertical(0x347ab0, 0x0d4679, 0x03162f, 0x092c53);
export const buttonDark = vertical(0x243953, 0x132740, 0x091a32);
export const buttonTeal = vertical(0x23eadc, 0x008b94, 0x004553, 0x008892);
export const buttonPink = vertical(0xf94ca7, 0xa80455, 0x56052a, 0xb90052);
export const dormantTeal = vertical(0x237b81, 0x15525e, 0x092d39, 0x124956);
export const dormantPink = vertical(0x963b6a, 0x692343, 0x351529, 0x682344);

const hues = [
  [0xff5b8d, 0xd81459, 0x6e0832], [0x55b5ff, 0x0060d3, 0x082c78],
  [0x43f8e6, 0x008c84, 0x004d4e], [0xffc151, 0xda7000, 0x813800],
  [0xa2ed46, 0x4e9600, 0x1e4804], [0xd277ff, 0x7906c9, 0x420368],
  [0xff6d64, 0xd31823, 0x720b14], [0x4de7f9, 0x087483, 0x063a4b],
];
export const lanes = hues.map(([light, mid, dark]) => ({
  light, fill: vertical(light, mid, dark, mid),
}));

const chipTones = [
  [0x53c4ff, 0x087ad8, 0x003975], [0xc775ff, 0x8d21d0, 0x4a0d78],
  [0xff696e, 0xd5192c, 0x800819], [0x65de84, 0x0a9e55, 0x015535],
  [0xffc057, 0xf08510, 0x9c3500], [0xa2bfda, 0x516780, 0x263242],
  [0xff65bd, 0xd81182, 0x780747], [0xaaf151, 0x58a909, 0x235d05],
  [0xfbd05f, 0xb97c10, 0x624108],
];
const chipIvory = vertical(0xffffff, 0xffffff, 0xadbed1, 0xf1d9af);
const chips = chipTones.map(([light, mid, dark]) => ({
  light, dark, rim: vertical(light, mid, dark, light), center: vertical(mid, dark, mid),
}));

export function plate(g, x, y, w, h, fill, stroke, radius = 7, line = 1) {
  if (w <= 0 || h <= 0) return;
  g.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2)).fill(fill);
  if (stroke) g.stroke({ color: stroke, width: line, alignment: 1 });
}

export function enamel(g, x, y, w, h, fill, edge, radius, bright = false) {
  plate(g, x, y, w, h, fill, edge, radius, bright ? 1.8 : 1.2);
  if (w < 18 || h < 10) return;
  g.roundRect(x + 2, y + 2, w - 4, h - 4, Math.max(2, radius - 2))
    .stroke({ color: 0xffffff, alpha: bright ? .45 : .23, width: 1, alignment: 1 });
  g.moveTo(x + radius, y + 3).lineTo(x + w - radius, y + 3)
    .stroke({ color: 0xffffff, alpha: bright ? .64 : .26, width: 1 });
}

export function gilded(g, x, y, w, h, fill, radius, rim = 5, hot = true) {
  plate(g, x, y + Math.min(5, rim), w, h, 0x261305, null, radius);
  plate(g, x, y, w, h, brass, hot ? 0xffe2a0 : 0xc78e4e, radius, hot ? 1.5 : 1);
  const inset = rim / 2;
  g.roundRect(x + inset, y + inset, w - rim, h - rim, Math.max(2, radius - inset))
    .stroke({ color: hot ? 0xffffdc : 0x8b5729, alpha: .76, width: 1.2, alignment: 1 });
  enamel(g, x + rim, y + rim, w - 2 * rim, h - 2 * rim, fill, 0x6b360d, Math.max(3, radius - rim));
}

export function glint(g, x, y, size) {
  g.ellipse(x, y, size * 1.6, size * .28).fill({ color: 0xffac50, alpha: .28 });
  g.poly([x-size, y, x-2, y-1, x, y-size*.65, x+2, y-1, x+size, y,
    x+2, y+1, x, y+size*.65, x-2, y+1]).fill({ color: 0xffecc0, alpha: .88 });
}

export function drawChip(g, x, y, r, index, selected = false, reflection = false) {
  const { rim, dark, light, center } = chips[index % chips.length];
  if (reflection) {
    g.ellipse(x, y + r * 1.08, r * 1.08, r * .24).fill({ color: light, alpha: .22 });
    g.ellipse(x, y + r * 1.16, r * .57, r * .10).fill({ color: light, alpha: .66 });
  }
  g.circle(x, y + r * .12, r).fill(dark).stroke({ color: 0x050d1c, width: 1 });
  if (selected) {
    g.circle(x, y, r + 3).fill({ color: 0x54fff0, alpha: .24 })
      .stroke({ color: 0x5ffff0, width: 1.5 });
  }
  g.circle(x, y, r).fill(rim).stroke({ color: light, width: 1.2, alignment: 1 });
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 - Math.PI / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const outer = r * .95;
    const inner = r * .72;
    const half = r * .14;
    g.poly([
      x + c * outer - s * half, y + s * outer + c * half,
      x + c * outer + s * half, y + s * outer - c * half,
      x + c * inner + s * half, y + s * inner - c * half,
      x + c * inner - s * half, y + s * inner + c * half,
    ]).fill(chipIvory);
  }
  g.circle(x, y, r * .73).stroke({ color: 0xfcf4d9, width: 1, alpha: .68 });
  g.circle(x, y, r * .66).fill(center).stroke({ color: dark, width: 1.5 });
}

export function drawIcon(g, key, x, y, size, color, muted) {
  const left = x - size / 2;
  const top = y - size / 2;
  const line = (points, closed = false) => g.poly(points.map((v, i) => (
    (i % 2 ? top : left) + v * size / 24
  )), closed).stroke({ color, width: Math.max(1.2, size / 11), cap: 'round', join: 'round' });
  switch (key) {
    case 'help':
      line([12, 6, 8, 3, 2, 3, 2, 19, 8, 19, 12, 22, 16, 19, 22, 19, 22, 3, 16, 3, 12, 6, 12, 22]);
      line([5, 8, 8, 8, 9, 9]); line([15, 9, 16, 8, 19, 8]);
      break;
    case 'sound':
      line([3, 9, 7, 9, 12, 4, 12, 20, 7, 15, 3, 15], true);
      if (muted) {
        line([16, 9, 22, 15]); line([16, 15, 22, 9]);
      } else {
        line([16, 7, 18, 12, 16, 17]); line([20, 4, 23, 12, 20, 20]);
      }
      break;
    case 'lobby':
      line([12, 3, 3, 3, 3, 21, 12, 21]); line([9, 12, 22, 12, 17, 7]); line([22, 12, 17, 17]);
      break;
    case 'video':
      g.circle(x, y, size / 2).stroke({ color, width: 1.8 });
      g.poly([x-size*.12, y-size*.23, x+size*.23, y, x-size*.12, y+size*.23]).fill(color);
      break;
    case 'history':
      g.rect(left, y, size*.23, size*.47).fill(color);
      g.rect(left+size*.34, top, size*.23, size*.97).fill(color);
      g.rect(left+size*.68, top+size*.27, size*.23, size*.70).fill(color);
      break;
    case 'undo':
      line([9, 5, 3, 11, 9, 17]);
      g.moveTo(left+size*.13, y-size*.04).lineTo(x+size*.09, y-size*.04)
        .quadraticCurveTo(x+size*.57, y-size*.04, x+size*.43, y+size*.45)
        .stroke({ color, width: size*.12, cap: 'round' });
      break;
    case 'clear':
      line([3, 6, 21, 6]); line([8, 6, 8, 3, 16, 3, 16, 6]);
      line([5, 7, 6, 22, 18, 22, 19, 7]); line([10, 10, 10, 18]); line([14, 10, 14, 18]);
      break;
  }
}
