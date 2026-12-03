import { chanceScenes } from './slot-arcade-chance.js';

export const arcadeSkins = {
  'frutas-neon': { sound: 'neon', atlas: 'symbols-v2.png', scene: 'arcade.png' },
  'dragon-jade': { sound: 'dragon', atlas: 'symbols-v2.png', scene: 'sanctuary.png' },
  'templo-jaguar': { sound: 'jaguar', atlas: 'symbols.png', scene: 'temple.png' },
  'oceano-perlas': { sound: 'ocean', atlas: 'symbols.png', scene: 'kingdom.png' },
  'noche-catrinas': { sound: 'catrina', atlas: 'symbols.png', scene: 'plaza.png' },
  'samurai-viento': { sound: 'samurai', atlas: 'symbols.png', scene: 'pass.png', squareCells: true, dismissible: true },
  'faraon-dorado': { sound: 'pharaoh', atlas: 'symbols.png', scene: 'temple.png', squareCells: true, dismissible: true },
  'fiesta-dulce': { sound: 'sweet', atlas: 'symbols.png', scene: 'patisserie.png', squareCells: true, dismissible: true },
  'el-ultimo-atraco': { squareCells: true, dismissible: true },
  'cafe-de-altura': { squareCells: true, dismissible: true },
  'gasolinera-66': { squareCells: true, wildCue: true },
  'jukebox-de-medianoche': { squareCells: true, wildCue: true },
  'forja-de-titanio': { squareCells: true, dismissible: true },
  'relojeria-secreta': { squareCells: true, dismissible: true },
  'arcade-de-bolsillo': { squareCells: true, wildCue: true },
  'estacion-aurora': { squareCells: true, dismissible: true, themeEffect: true },
  'expreso-polar': { squareCells: true, dismissible: true, themeEffect: true },
  'mision-titan': { squareCells: true, dismissible: true, themeEffect: true },
  'ciudad-de-vapor': { squareCells: true, dismissible: true, themeEffect: true },
  'el-palacio-de-cristal': { squareCells: true, dismissible: true, themeEffect: true },
  'volcan-de-obsidiana': { squareCells: true, dismissible: true, themeEffect: true },
  'biblioteca-de-los-mapas-imposibles': { squareCells: true, landscapeCellHeightScale: 1.2, dismissible: true, themeEffect: true },
  'bosque-bioluminiscente': { squareCells: true, dismissible: true, themeEffect: true },
  'caravana-de-las-dunas': { squareCells: true, dismissible: true, themeEffect: true },
  'cumbre-de-los-condores': { squareCells: true, dismissible: true, themeEffect: true },
  'meteoritos-del-canon': { squareCells: true, dismissible: true, themeEffect: true },
  'la-opera-de-las-sombras': { squareCells: true, dismissible: true, themeEffect: true },
  'la-mansion-de-los-espejos': { squareCells: true, landscapeCellHeightScale: 1.25, dismissible: true, themeEffect: true },
  'carnaval-de-barranquilla': { squareCells: true, dismissible: true, themeEffect: true },
  'arepas-de-madrugada': { squareCells: true, dismissible: true, themeEffect: true },
  'cosecha-de-cacao': { squareCells: true, dismissible: true, themeEffect: true },
  'vinilos-del-barrio': { squareCells: true, dismissible: true, themeEffect: true },
  'taller-de-vidrio': { squareCells: true, dismissible: true, themeEffect: true },
  'dinosaurios-de-bolsillo': { squareCells: true, dismissible: true, themeEffect: true },
  'mercado-de-los-alquimistas': { squareCells: true, dismissible: true, themeEffect: true },
  'rescate-en-marte': { squareCells: true, dismissible: true, themeEffect: true },
  'gran-premio-de-karts': { squareCells: true, landscapeCellHeightScale: 1.45, dismissible: true, themeEffect: true },
  'la-noche-de-los-faros': { squareCells: true, landscapeCellHeightScale: 0.6, dismissible: true, themeEffect: true },
  'siete-de-medianoche': { squareCells: true, themeEffect: true },
  'la-ultima-mano': { squareCells: true, themeEffect: true },
  'veintiuno-de-oro': { squareCells: true, themeEffect: true },
  'bingo-de-la-verbena': { squareCells: true, themeEffect: true },
  'la-baraja-de-la-suerte': { squareCells: true, themeEffect: true },
  'raspa-y-brilla': { squareCells: true, themeEffect: true },
  'salon-de-acero': { squareCells: true, themeEffect: true },
  'cara-de-plata': { squareCells: true, themeEffect: true },
  'keno-estelar': { squareCells: true, themeEffect: true },
  'nueve-en-el-salon': { squareCells: true, themeEffect: true },
};

export function multiplierValue(symbol) {
  return symbol?.startsWith('M') ? Number(symbol.slice(1)) : 0;
}

function* cascadeScenes(spin, message, anywhere, free = false) {
  for (const frame of spin.frames) {
    yield {
      frame, free, fresh: free && frame.step === 0,
      message: `${message} · Cascada ${frame.step}${anywhere ? '' : ` · ×${frame.mult}`}`,
    };
  }
  if (anywhere && spin.applied > 1) {
    if (spin.mPos.length) {
      yield { message: `Recogiendo multiplicadores · +${spin.mSum}`, collect: spin.mPos, free };
    }
    yield {
      message: `Multiplicador aplicado · ×${spin.applied}`,
      multiplier: free ? spin.globalMult : spin.applied,
      extraWin: spin.win - spin.raw,
      free,
    };
  }
}

export function* roundScenes(result, { cue, bonusTitle = 'Giros gratis', effect, chance, symbols } = {}) {
  if (result.engine === 'lines') {
    if (chance?.kind === 'poker') {
      const [frame] = result.frames;
      const hand = chance.paytable.find(({ key }) => key === frame.outcome);
      yield { frame, message: hand?.label ?? 'Carta alta', hold: 850 };
      return;
    }
    yield { frame: result.frames[0], message: 'Giro base' };
    const feature = result.feature;
    if (feature?.type === 'craps') {
      const { rolls, point, hit, multiplier, win } = feature;
      for (const [index, dice] of rolls.entries()) {
        const [a, b] = dice;
        const status = index ? `Tirada ${index} · Salió ${a + b}` : 'Punto fijado';
        yield {
          dice, hold: index ? 245 : 550, featureSound: index === 0,
          message: `Punto ${point} · ${status} (${a} y ${b})`,
        };
      }
      const [a, b] = rolls.at(-1);
      yield {
        dice: rolls.at(-1), hold: 1100, extraWin: win,
        message: hit ? `Punto repetido · ×${multiplier}` : a + b === 7 ? 'Salió siete' : 'Se agotaron las tiradas',
      };
    } else if (feature && chance) {
      yield* chanceScenes(result, { cue, symbols });
    } else if (feature?.reels) {
      const columns = feature.reels;
      const grid = result.frames[0].grid.slice();
      const final = result.frames[1];
      for (const col of columns) {
        grid[col] = final.grid[col];
        const last = col === columns.at(-1);
        yield {
          frame: last ? final : { grid: grid.slice(), wins: [], win: 0 },
          wild: col,
          featureSound: col === columns[0],
          message: `${cue ?? 'Descarga WILD'} · Rodillo ${col + 1}`,
        };
      }
    }
    return;
  }

  const anywhere = result.engine === 'anywhere';
  for (const scene of cascadeScenes(result.base, 'Giro base', anywhere)) {
    const orders = effect === 'kitchen' ? scene.frame?.wins.length : 0;
    if (orders) scene.message = `En el pase · ${orders} ${orders === 1 ? 'pedido' : 'pedidos'}`;
    if (scene.extraWin && ['kitchen', 'carnival'].includes(effect)) {
      scene.message = `${cue} · ×${scene.multiplier}`;
    }
    yield scene;
  }
  if (!result.free) return;

  let total = result.free.awarded;
  yield { message: `${bonusTitle} · ${total} giros concedidos`, highlightScatters: true, free: true, multiplier: 0 };
  for (const [index, spin] of result.free.spins.entries()) {
    const position = `Giro gratis ${index + 1} de ${total}`;
    yield* cascadeScenes(spin, position, anywhere, true);
    if (spin.retrigger) {
      total += spin.retrigger;
      yield { message: `¡Más giros! +${spin.retrigger} · ${total} en total`, highlightScatters: true, free: true };
    }
  }
  yield { message: `Fin de giros gratis · ${result.free.spins.length} jugados`, free: true, bonusWin: result.free.win };
}
