const lines = [
  [1, 1, 1, 1], [0, 0, 0, 0], [2, 2, 2, 2],
  [0, 1, 1, 2], [2, 1, 1, 0], [0, 1, 1, 0], [2, 1, 1, 2],
  [1, 0, 0, 1], [1, 2, 2, 1], [0, 0, 1, 2], [2, 2, 1, 0],
  [0, 1, 2, 2], [2, 1, 0, 0],
];

const pokerPay = {
  pair: [0.6, 'Pareja'], twoPair: [4, 'Doble pareja'], three: [8, 'Trío'],
  straight: [18, 'Escalera'], flush: [24, 'Color'], full: [50, 'Full'],
  four: [140, 'Póquer'], straightFlush: [400, 'Escalera de color'], royal: [1400, 'Escalera real'],
};

function cabinet({ id, name, kind, tag, rules, colors, icons, effect, trigger, awards = {}, maxWin = 1000, ...mechanic }) {
  const poker = kind === 'poker';
  const keys = poker ? ['W', 'H1', 'H2', 'H3', 'H4', 'L1', 'L2'] : ['W', 'H1', 'H2', 'H3', 'L1', 'L2', 'L3'];
  const symbols = Object.fromEntries(icons.map(([g, n], i) => [
    keys[i], { g, n, t: keys[i] === 'W' && !poker ? 'wild' : keys[i].startsWith('H') ? 'high' : 'low' },
  ]));
  const [bg1, bg2, accent, tile2] = colors;
  const weights = { W: 4, H1: 3, H2: 4, H3: 6, L1: 7, L2: 8, L3: 9 };
  return {
    id, name, engine: 'lines', tag: `${poker ? '5' : '4'}×3 · ${tag}`, blurb: rules[0],
    cols: poker ? 5 : 4, rows: 3,
    theme: {
      bg1, bg2, accent, tile2, effect, ink: '#fff3dc', tile: '#fff1d4', cue: tag,
      art: `/assets/expansion/${id}.webp`,
      symbolArt: `/assets/expansion/${id}`,
    },
    cover: icons.slice(0, 4).map(([g]) => g),
    symbols, lines: poker ? [[1, 1, 1, 1, 1]] : lines,
    pay: poker ? {} : { W: [100], H1: [52], H2: [30], H3: [17], L1: [9], L2: [6], L3: [4] },
    payDiv: poker ? 1 : lines.length,
    fullScreenMult: poker ? null : 4,
    reels: poker ? {} : { base: [
      weights,
      { ...weights, W: 5, H2: 5, L3: 8 },
      { ...weights, H1: 4, L2: 7 },
      { ...weights, W: 5, H3: 5 },
    ] },
    chance: {
      kind,
      math: { version: 1, kind, ...trigger, ...mechanic },
      pay: Object.fromEntries(Object.entries(awards).map(([key, [value]]) => [key, value])),
      labels: Object.fromEntries(Object.entries(awards).map(([key, [, label]]) => [key, label])),
      rules,
    },
    maxWin,
    targetRtp: 96,
  };
}

export const CHANCE_SLOTS = [
  cabinet({
    id: 'siete-de-medianoche', name: 'Siete de Medianoche', kind: 'craps', tag: 'Dados del punto',
    colors: ['#09291f', '#315346', '#fed18a', '#769b79'], effect: 'warm',
    icons: [['🎲', 'Dados del punto'], ['🎲', 'Dado rubí'], ['🎲', 'Dado marfil'], ['🎲', 'Dado esmeralda'],
      ['⚪', 'Fichas de marfil'], ['🥃', 'Cubilete de latón'], ['🟢', 'Ficha verde']],
    trigger: { per10k: 320 }, maxRolls: 64, multipliers: { 4: 3, 5: 2, 6: 1.5, 8: 1.5, 9: 2, 10: 3 },
    awards: { point: [4, 'Premio base del punto'] },
    rules: ['Dos dados fijan un punto. Si vuelve a salir antes del 7, el premio se multiplica.',
      'Los puntos 4 y 10 pagan ×3, el 5 y el 9 pagan ×2, y el 6 y el 8 pagan ×1,5 sobre el premio base del punto.',
      'El 7 cierra el bono sin premio. Se permiten hasta 64 tiradas para repetir el punto.'],
  }),
  cabinet({
    id: 'la-ultima-mano', name: 'La Última Mano', kind: 'poker', tag: 'Póquer de cinco cartas',
    colors: ['#251527', '#64313e', '#ffce94', '#ba7e90'], effect: 'opera',
    icons: [['♠️', 'Ficha del salón'], ['♠️', 'Picas'], ['♥️', 'Corazones'], ['♣️', 'Tréboles'], ['♦️', 'Diamantes'],
      ['⚫', 'Fichas negras'], ['🟡', 'Botón del crupier']],
    awards: pokerPay,
    maxWin: 2500,
    rules: ['Cinco cartas en la fila central forman una mano de póquer. Pagan las jugadas desde pareja hasta escalera real.',
      'Se reparte de una baraja de 52 cartas, sin repetir cartas dentro del giro. Solo se paga la jugada más alta de la fila central.',
      'El as puede cerrar una escalera alta o abrir la escalera A, 2, 3, 4, 5.'],
  }),
  cabinet({
    id: 'veintiuno-de-oro', name: 'Veintiuno de Oro', kind: 'blackjack', tag: 'Rodillo del 21',
    colors: ['#22180e', '#685026', '#ffdb82', '#c89644'], effect: 'vault',
    icons: [['🃏', 'Veintiuno dorado'], ['🂠', 'Carta dorada'], ['♥️', 'As rojo'], ['♠️', 'Carta de picas'],
      ['🟡', 'Fichas de oro'], ['🃏', 'Zapato del crupier'], ['💳', 'Placa de apuesta']],
    trigger: { per10k: 510 }, cols: 4,
    rules: ['El crupier revela cartas. Si llega a 21 exactos, un rodillo al azar se convierte en comodín.',
      'El crupier roba por debajo de 17 y se planta a partir de 17. Las figuras valen 10 y el as vale 1 u 11.',
      'El giro se liquida con los rodillos en su posición final.'],
  }),
  cabinet({
    id: 'bingo-de-la-verbena', name: 'Bingo de la Verbena', kind: 'bingo', tag: 'Cartón de la verbena',
    colors: ['#193330', '#52654c', '#ffdf7d', '#91ad76'], effect: 'carnival',
    icons: [['🎉', 'Bombo de la verbena'], ['🔴', 'Bola roja'], ['🟢', 'Bola turquesa'], ['🔵', 'Bola azul'],
      ['🟡', 'Bola amarilla'], ['🟣', 'Bola morada'], ['🎟️', 'Cartón de bingo']],
    trigger: { per10k: 350 }, pool: 75, draws: 48,
    awards: { full: [12, 'Cartón lleno'] },
    rules: ['Las bolas de los rodillos y del bombo marcan el cartón. Una línea da un giro gratis y el cartón lleno da tres giros y un premio.',
      'Se extraen 48 números distintos del 1 al 75. Valen filas, columnas y diagonales.',
      'Varios aciertos de línea dan un solo giro gratis. El cartón lleno reemplaza ese premio.'],
  }),
  cabinet({
    id: 'la-baraja-de-la-suerte', name: 'La Baraja de la Suerte', kind: 'loteria', tag: 'Lotería ilustrada',
    colors: ['#293425', '#7a5330', '#fff098', '#dcac67'], effect: 'dunes',
    icons: [['🌞', 'El Sol Dorado'], ['🪀', 'El Trompo'], ['🪁', 'La Cometa'], ['🐦', 'El Colibrí'],
      ['🪭', 'El Abanico'], ['🌵', 'La Tuna'], ['🏮', 'El Farol']],
    trigger: { per10k: 320 }, draws: 4,
    awards: { line: [2, 'Cada fila o columna completa'], full: [10, 'Extra por tablero lleno'] },
    rules: ['El pregonero canta cuatro cartas de la baraja ilustrada. Cada fila o columna completa del tablero de 2×2 paga.',
      'El tablero lleno paga sus cuatro líneas y un premio adicional.'],
  }),
  cabinet({
    id: 'raspa-y-brilla', name: 'Raspa y Brilla', kind: 'scratch', tag: 'Boleto raspable',
    colors: ['#331440', '#723969', '#eaff86', '#e08cbf'], effect: 'neon',
    icons: [['🌟', 'Boleto estrella'], ['🎟️', 'Boleto plateado'], ['🎫', 'Boleto rosa'], ['🟢', 'Boleto lima'],
      ['🔷', 'Boleto turquesa'], ['🪙', 'Moneda para raspar'], ['🎁', 'Caja de premios']],
    trigger: { symbol: 'W', min: 3 },
    ticketWeights: { small: 65, medium: 24, large: 9, jackpot: 2 },
    awards: { small: [1.25, 'Premio pequeño'], medium: [3, 'Premio mediano'], large: [8, 'Premio grande'], jackpot: [25, 'Premio mayor'] },
    rules: ['Tres boletos estrella en cualquier posición abren un boleto de nueve casillas. Tres importes iguales revelan el premio.',
      'Puedes raspar las casillas o usar el botón para revelar el boleto completo. En giro automático se revela solo.'],
  }),
  cabinet({
    id: 'salon-de-acero', name: 'Salón de Acero', kind: 'pachinko', tag: 'Tablero de pachinko',
    colors: ['#102e37', '#345b65', '#a2eeef', '#86b5c4'], effect: 'metal',
    icons: [['🔮', 'Esfera cromada'], ['⚪', 'Bola de acero'], ['🟠', 'Bola de cobre'], ['🟡', 'Bola de oro'],
      ['🔩', 'Clavijas'], ['🧲', 'Canal de bolas'], ['🔴', 'Lanzador']],
    trigger: { per10k: 290 }, rows: 8, balls: 3, maxBalls: 4,
    bins: [{ mult: 3 }, { pay: 'gold' }, { pay: 'copper' }, { pay: 'steel' }, { extra: true },
      { pay: 'steel' }, { pay: 'copper' }, { pay: 'gold' }, { mult: 3 }],
    awards: { steel: [0.75, 'Casilla de acero'], copper: [2, 'Casilla de cobre'], gold: [6, 'Casilla de oro'] },
    rules: ['Tres bolas bajan entre clavijas hasta las casillas de premios, multiplicadores o bola extra.',
      'Los extremos multiplican ×3 el total del tablero por cada bola que caiga allí. La casilla central puede añadir una cuarta bola.',
      'Los multiplicadores se aplican al final y solo a los premios de este tablero.'],
  }),
  cabinet({
    id: 'cara-de-plata', name: 'Cara de Plata', kind: 'coins', tag: 'Respins de cara o cruz',
    colors: ['#162834', '#465663', '#d8f4ff', '#9cabb4'], effect: 'metal',
    icons: [['🪙', 'Moneda del águila'], ['🪙', 'Cara de plata'], ['✖️', 'Cruz de plata'], ['🟤', 'Cara de bronce'],
      ['⬜', 'Lingote de plata'], ['⚒️', 'Cuño'], ['⚪', 'Pila de monedas']],
    trigger: { per10k: 300 }, minCoins: 3, maxCoins: 5, maxValue: 4, crossMult: 2,
    awards: { unit: [0.55, 'Valor por unidad de cara'] },
    rules: ['Se bloquean de tres a cinco monedas. Cada respin voltea una moneda, las caras suman y las cruces duplican.',
      'Cada moneda vale de 1 a 4 unidades. Solo cuentan los valores de las caras. Cada cruz multiplica ×2 esa suma.'],
  }),
  cabinet({
    id: 'keno-estelar', name: 'Keno Estelar', kind: 'keno', tag: 'Sorteo de 80 números',
    colors: ['#171e45', '#3f407b', '#b5fcff', '#9b97d8'], effect: 'meteor',
    icons: [['🌟', 'Esfera estelar'], ['🔵', 'Bola azul'], ['⚪', 'Bola blanca'], ['🟣', 'Bola morada'],
      ['💠', 'Bola cian'], ['🟡', 'Bola dorada'], ['🎟️', 'Boleto de keno']],
    trigger: { per10k: 330 }, pool: 80, picks: 10, draws: 20,
    maxWin: 2500,
    awards: {
      3: [1, '3 aciertos'], 4: [3, '4 aciertos'], 5: [8, '5 aciertos'], 6: [24, '6 aciertos'],
      7: [60, '7 aciertos'], 8: [150, '8 aciertos'], 9: [350, '9 aciertos'], 10: [800, '10 aciertos'],
    },
    rules: ['Los rodillos marcan 10 números de un tablero de 80. Un sorteo de 20 bolas paga según los aciertos.',
      'Los números no se repiten en la jugada ni en el sorteo. El premio comienza en tres coincidencias.'],
  }),
  cabinet({
    id: 'nueve-en-el-salon', name: 'Nueve en el Salón', kind: 'baccarat', tag: 'Bacará de salón',
    colors: ['#321821', '#693d42', '#ffda95', '#c58d73'], effect: 'opera',
    icons: [['👑', 'Nueve coronado'], ['♥️', 'Carta del jugador'], ['♠️', 'Carta de la banca'], ['🂠', 'Reverso dorado'],
      ['💳', 'Placa ámbar'], ['🔴', 'Fichas burdeos'], ['🃏', 'Zapato lacado']],
    trigger: { per10k: 330 },
    awards: { player: [2.8, 'Gana jugador'], banker: [2.65, 'Gana banca'], tie: [8, 'Empate'] },
    rules: ['El crupier reparte a jugador y banca. La mano más cerca de nueve activa su columna de premios. El empate tiene su propio pago.',
      'Se reparte de una baraja de 52 cartas. Las figuras y los dieces valen cero. Solo cuentan las unidades de la suma.',
      'Un ocho o nueve natural cierra el reparto. Los demás casos siguen las reglas de tercera carta del bacará.'],
  }),
];
