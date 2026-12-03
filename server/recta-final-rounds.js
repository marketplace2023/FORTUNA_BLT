import { createHmac } from 'node:crypto';
import { RECTA_FINAL_ID } from './games/recta-final.js';
import { Drbg, newSeed } from './rng.js';
import { canonical, sha256, toCredits, toUnits } from './util.js';
import { settleRound } from './games/index.js';
import durations from './games/recta-final-durations.json' with { type: 'json' };

export const ROUND_MS = 100_000;
export const OPEN_MS = ROUND_MS;

export function setupRectaFinal({ store, game, route, fail, requirePlayer, requireTerminalGame, mediaReady, replay, spinView, chips }) {
  if (!store.state.rectaSecret) {
    store.state.rectaSecret = newSeed();
    store.save();
  }
  const stream = (program, cfg) => createHmac('sha256', store.state.rectaSecret)
    .update(`${cfg}:${program}`).digest('hex');
  const draw = (program, g) => g.play(new Drbg(stream(program, g.configHash)));
  const opens = program => program * ROUND_MS;
  const closes = program => opens(program) + OPEN_MS;
  const nowProgram = now => Math.floor(now / ROUND_MS);
  const receipt = e => ({ ...spinView(e, replay(e).result), program: e.input.program });
  const summary = (program, g) => {
    const { raceId, winner, place, show, multiplier } = draw(program, g);
    return { program, raceId, winner, place, show, multiplier, endsAt: closes(program) + durations[raceId] };
  };
  const cancel = playerId => {
    settleDue();
    const entry = store.rectaTickets.get(playerId);
    if (entry?.bet) {
      const { playerId, terminalId, agencyId, demo, program, cfg } = entry;
      store.append({ type: 'recta_ticket', playerId, terminalId, agencyId, demo, program, cfg, bet: 0, tickets: [] });
    }
  };
  function settleDue(now = Date.now()) {
    for (const entry of store.rectaTickets.values()) {
      const { playerId, terminalId, agencyId, demo, cfg, program, bet, tickets } = entry;
      if (now < closes(program)) continue;
      if (!bet) {
        store.rectaTickets.delete(playerId);
        continue;
      }
      const g = game(cfg);
      if (!g) throw new Error('Matemática de Recta Final no disponible');
      const seed = stream(program, cfg);
      const input = { program, tickets };
      const { result, win } = settleRound(g, new Drbg(seed), bet, input);
      store.append({
        type: 'round', ts: new Date(now).toISOString(), roundId: `RF-${program}-${entry.seq}`, playerId, terminalId, agencyId, demo,
        gameId: RECTA_FINAL_ID, cfg, seed, bet, win, bal: store.balance(playerId) - bet + win, input,
        rh: sha256(canonical(result)), feat: result.multiplier > 1 ? 'bonus' : undefined,
      });
    }
  }

  function snapshot(p, now = Date.now()) {
    settleDue(now);
    const program = nowProgram(now);
    const g = game();
    const s = store.gameSettings(RECTA_FINAL_ID);
    const pending = store.rectaTickets.get(p.id);
    const ticket = pending?.program === program ? pending : null;
    const history = store.rectaHistory.get(p.id) ?? [];
    const recent = new Map(history.slice(-6).map(e => [e.input.program, e]));
    const live = program - 1;
    const current = summary(live, g);
    const lastFinished = now >= current.endsAt ? live : live - 1;
    return {
      now, program, openedAt: opens(program), closesAt: closes(program),
      enabled: s.enabled, balance: toCredits(store.balance(p.id)), maxBet: s.maxBet,
      chips: chips.filter(bet => bet >= s.minBet && bet <= s.maxBet),
      revision: ticket?.seq ?? 0, tickets: ticket?.tickets ?? [],
      current: { ...current, ticket: recent.has(live) ? receipt(recent.get(live)) : null },
      recent: Array.from({ length: 5 }, (_, index) => lastFinished - index).map(id =>
        ({ ...summary(id, g), win: recent.has(id) ? toCredits(recent.get(id).win) : null })),
    };
  }

  function player(req) {
    const p = requirePlayer(req);
    requireTerminalGame(p.terminalId, RECTA_FINAL_ID);
    return p;
  }

  route('GET', '/api/recta-final/program', req => snapshot(player(req)));
  route('GET', '/api/recta-final/history', req => {
    const p = player(req);
    const now = Date.now();
    return (store.rectaHistory.get(p.id) ?? []).slice().reverse().map(receipt)
      .filter(e => now >= closes(e.program) + durations[e.result.raceId]);
  });
  route('POST', '/api/recta-final/ticket', (req, _params, body) => {
    const p = player(req);
    const now = Date.now();
    const program = nowProgram(now);
    const settings = store.gameSettings(RECTA_FINAL_ID);
    if (body?.program !== program || now >= closes(program)) fail(409, 'Las apuestas de esa ronda ya cerraron');
    const previous = store.rectaTickets.get(p.id);
    if (body.revision !== (previous?.program === program ? previous.seq : 0)) fail(409, 'El boleto cambió. Consulta la ronda.');
    if (!Array.isArray(body.tickets) || body.tickets.length > 100) fail(400, 'Boleto inválido');
    const denominations = chips.filter(bet => bet >= settings.minBet && bet <= settings.maxBet).map(toUnits);
    // Removing existing chips remains possible even if the bet limits changed while the program was open.
    const remaining = [...(previous?.tickets ?? [])];
    let added = false;
    const tickets = body.tickets.map(ticket => {
      const { first, second, units } = ticket ?? {};
      if (![first, second].every(n => Number.isInteger(n) && n >= 1 && n <= 8)) fail(400, 'Selección inválida');
      const index = remaining.findIndex(t => t.first === first && t.second === second && t.units === units);
      if (index >= 0) remaining.splice(index, 1);
      else {
        if (!denominations.includes(units)) fail(400, 'Ficha no permitida');
        added = true;
      }
      return { first, second, units };
    });
    const bet = tickets.reduce((sum, ticket) => sum + ticket.units, 0);
    const g = game();
    if (added) {
      if (!settings.enabled) fail(403, 'Juego deshabilitado');
      if (bet > toUnits(settings.maxBet)) fail(400, 'Se alcanzó el máximo de la ronda');
      if (!mediaReady(g)) fail(503, 'Los videos de las carreras no están disponibles');
    }
    if (bet > store.balance(p.id)) fail(402, 'Saldo insuficiente');
    if (!Number.isSafeInteger(store.balance(p.id) + bet * Math.ceil(g.par.maxWin))) fail(400, 'Importe fuera de rango');
    store.append({
      type: 'recta_ticket', playerId: p.id, terminalId: p.terminalId, agencyId: p.agencyId, demo: p.demo || undefined,
      ts: new Date(now).toISOString(), program, cfg: g.configHash, bet, tickets,
    });
    return snapshot(p, now);
  });

  return { settleDue, cancel };
}
