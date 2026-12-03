import races from './recta-final-results.json' with { type: 'json' };
import { canonical, sha256 } from '../util.js';

export const RECTA_FINAL_ID = 'recta-final';
export const RECTA_FINAL_ASSETS = '/assets/recta-final';
export const RECTA_FINAL_VIDEOS = '/video/recta-final';

export const RECTA_FINAL_DEF = {
  id: RECTA_FINAL_ID,
  name: 'Recta Final',
  engine: 'race',
  tag: '8 caballos · Carreras grabadas',
  blurb: 'Elige el número ganador y sigue la carrera hasta la foto de llegada.',
  theme: {
    bg1: '#09241e', bg2: '#214638', accent: '#e4bc77', ink: '#fff2d6',
    art: `${RECTA_FINAL_ASSETS}/portada.webp`,
  },
  cover: [],
  recordedRace: { version: 1, returnBps: 9600, races },
};

export function buildRecordedRace(def) {
  const { races, returnBps } = def.recordedRace;
  const math = { id: def.id, engine: def.engine, recordedRace: def.recordedRace };
  const rows = Array.from({ length: 8 }, (_, index) => {
    const horse = index + 1;
    const wins = races.filter(race => race.winner === horse).length;
    if (!wins) throw new Error(`El caballo ${horse} no figura como ganador en ninguna carrera`);
    const cents = Math.floor(returnBps * races.length / (100 * wins));
    return { horse, label: `Caballo ${horse} · Ganador`, payout: cents / 100,
      hitRate: 100 * wins / races.length, rtp: cents * wins / races.length };
  });
  const par = {
    rows, rtp: Math.min(...rows.map(row => row.rtp)), maxRtp: Math.max(...rows.map(row => row.rtp)),
    maxWin: Math.max(...rows.map(row => row.payout)),
  };

  return {
    def, math, par, scale: 1, configHash: sha256(canonical(math)),
    play(rng, input) {
      const selected = input?.horseId;
      if (!Number.isInteger(selected) || !rows[selected - 1]) throw new Error('Caballo inválido');
      const { id, winner, place, show } = races[rng.int(races.length)];
      return {
        engine: 'race', raceId: id, selected, winner, place, show,
        win: selected === winner ? rows[selected - 1].payout : 0,
      };
    },
  };
}

export function recordedRaceInfo(game, settings, bets) {
  const { id, name, engine, tag, blurb, theme, cover } = game.def;
  return {
    id, name, engine, tag, blurb, theme, cover, configHash: game.configHash,
    rtp: game.par.rtp, maxRtp: game.par.maxRtp, maxWin: game.par.maxWin, rtpSource: 'exact',
    bets: bets.filter(bet => bet >= settings.minBet && bet <= settings.maxBet),
    payouts: game.par.rows.map(row => row.payout),
  };
}
