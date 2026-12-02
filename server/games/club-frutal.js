const weights = { cherry: 27, orange: 24, grapes: 20, pineapple: 14, bell: 10, seven: 5 };

export const CLUB_FRUTAL_DEF = {
  id: 'club-frutal',
  name: 'Club Frutal',
  engine: 'lines',
  tag: 'Arcade · 10 líneas fijas',
  blurb: 'Combina de tres a cinco símbolos iguales desde el primer rodillo.',
  cols: 5,
  rows: 3,
  minMatch: 3,
  theme: {
    bg1: '#061110', bg2: '#264943', accent: '#e8b469', ink: '#ffe9c7',
    symbolArt: '/assets/club-frutal',
  },
  cover: ['🍒', '🍊', '🍇', '🍍'],
  symbols: {
    cherry: { g: '🍒', n: 'Cerezas', t: 'low' },
    orange: { g: '🍊', n: 'Naranja', t: 'low' },
    grapes: { g: '🍇', n: 'Uvas', t: 'low' },
    pineapple: { g: '🍍', n: 'Piña', t: 'high' },
    bell: { g: '🔔', n: 'Campana', t: 'high' },
    seven: { g: '7', n: 'Siete', t: 'high' },
  },
  pay: {
    cherry: [0.7, 2.85, 8.6],
    orange: [0.7, 3.55, 11.5],
    grapes: [1.45, 5.7, 17.2],
    pineapple: [2.15, 8.6, 25.8],
    bell: [3.55, 14.3, 42.9],
    seven: [7.15, 28.6, 85.8],
  },
  payDiv: 1,
  lines: [
    [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2],
    [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [0, 0, 1, 2, 2], [2, 2, 1, 0, 0],
    [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 1, 1, 2],
  ],
  reels: { base: Array.from({ length: 5 }, () => ({ ...weights })) },
  maxWin: 858,
  targetRtp: 96.2,
};
