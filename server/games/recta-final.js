import races from './recta-final-results.json' with { type: 'json' };
import { canonical, sha256 } from '../util.js';

export const RECTA_FINAL_ID = 'recta-final';
export const RECTA_FINAL_ASSETS = '/assets/recta-final';
export const RECTA_FINAL_VIDEOS = '/video/recta-final';

export const RECTA_FINAL_DEF = {
  id: RECTA_FINAL_ID,
  name: 'Recta Final',
  engine: 'race',
  tag: '8 caballos · Ganador y Exacta',
  blurb: 'Coloca fichas a ganador o acierta los dos primeros en orden.',
  theme: {
    bg1: '#08132c', bg2: '#244888', accent: '#71f6ef', ink: '#effaff',
    art: `${RECTA_FINAL_ASSETS}/portada.webp`,
  },
  cover: [],
  recordedRace: { version: 2, returnBps: 9600, bonus: { double: 400, triple: 100 }, races },
};

export function buildRecordedRace(def) {
  const { races, returnBps, bonus } = def.recordedRace;
  const math = { id: def.id, engine: def.engine, recordedRace: def.recordedRace };
  const horses = Array.from({ length: 8 }, (_, index) => index + 1);
  const bonusWeight = 10000 + (bonus ? bonus.double + 2 * bonus.triple : 0);
  const rows = horses.flatMap(horse => (bonus ? horses : [horse]).map(second => {
    const exact = second !== horse;
    const wins = races.filter(race => race.winner === horse && (!exact || race.place === second)).length;
    if (!wins) throw new Error(`La selección ${horse} → ${second} no figura en el archivo`);
    const cents = Math.floor(returnBps * races.length * 100 / (wins * bonusWeight));
    return { horse, second, label: exact ? `Exacta ${horse} → ${second}` : `Ganador · Caballo ${horse}`,
      payout: cents / 100, cents, hitRate: 100 * wins / races.length,
      rtp: cents * wins * bonusWeight / (races.length * 10000) };
  }));
  const quotes = new Map(rows.map(row => [`${row.horse}:${row.second}`, row]));
  const par = {
    rows, rtp: Math.min(...rows.map(row => row.rtp)), maxRtp: Math.max(...rows.map(row => row.rtp)),
    maxWin: Math.max(...rows.map(row => row.payout)) * (bonus ? 3 : 1),
  };

  return {
    def, math, par, scale: 1, configHash: sha256(canonical(math)),
    play(rng, input) {
      const selected = input?.horseId;
      if (!bonus && (!Number.isInteger(selected) || !rows[selected - 1])) throw new Error('Caballo inválido');
      const { id, winner, place, show } = races[rng.int(races.length)];
      if (bonus) {
        const draw = rng.int(10000);
        const multiplier = draw < bonus.triple ? 3 : draw < bonus.triple + bonus.double ? 2 : 1;
        const tickets = (input?.tickets ?? []).map(ticket => {
          const quote = quotes.get(`${ticket.first}:${ticket.second}`);
          if (!quote) throw new Error('Selección inválida');
          const hit = ticket.first === winner && (ticket.second === ticket.first || ticket.second === place);
          const paid = hit ? Math.floor(ticket.units * quote.cents * multiplier / 100) : 0;
          return { ...ticket, payout: quote.payout, paid };
        });
        return { engine: 'race', raceId: id, winner, place, show, multiplier, tickets,
          paid: tickets.reduce((sum, ticket) => sum + ticket.paid, 0) };
      }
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
    payouts: game.par.rows.filter(row => row.horse === row.second).map(row => row.payout),
    quotes: game.par.rows.map(({ horse, second, payout }) => ({ first: horse, second, payout })),
  };
}
