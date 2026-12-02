export const arcadeSkins = {
  'frutas-neon': { sound: 'neon', atlas: 'symbols-v2.png', scene: 'arcade.png' },
  'dragon-jade': { sound: 'dragon', atlas: 'symbols-v2.png', scene: 'sanctuary.png' },
  'templo-jaguar': { sound: 'jaguar', atlas: 'symbols.png', scene: 'temple.png' },
  'oceano-perlas': { sound: 'ocean', atlas: 'symbols.png', scene: 'kingdom.png' },
  'noche-catrinas': { sound: 'catrina', atlas: 'symbols.png', scene: 'plaza.png' },
};

export function* roundScenes(result) {
  if (result.engine === 'lines') {
    yield { frame: result.frames[0], message: 'Giro base' };
    if (result.feature) {
      const columns = result.feature.reels;
      const grid = result.frames[0].grid.slice();
      const final = result.frames[1];
      for (const col of columns) {
        grid[col] = final.grid[col];
        const last = col === columns.at(-1);
        yield {
          frame: last ? final : { grid: grid.slice(), wins: [], win: 0 },
          wild: col,
          featureSound: col === columns[0],
          message: `Descarga WILD · Rodillo ${col + 1}`,
        };
      }
    }
    return;
  }

  for (const frame of result.base.frames) {
    yield { frame, message: `Giro base · Cascada ${frame.step} · ×${frame.mult}` };
  }
  if (!result.free) return;

  let total = result.free.awarded;
  yield { message: `Giros gratis · ${total} concedidos`, highlightScatters: true, free: true };
  for (const [index, spin] of result.free.spins.entries()) {
    const position = `Giro gratis ${index + 1} de ${total}`;
    for (const frame of spin.frames) {
      yield {
        frame, free: true, fresh: frame.step === 0,
        message: `${position} · Cascada ${frame.step} · ×${frame.mult}`,
      };
    }
    if (spin.retrigger) {
      total += spin.retrigger;
      yield { message: `¡Más giros! +${spin.retrigger} · ${total} en total`, highlightScatters: true, free: true };
    }
  }
  yield { message: `Fin de giros gratis · ${result.free.spins.length} jugados`, free: true, bonusWin: result.free.win };
}
