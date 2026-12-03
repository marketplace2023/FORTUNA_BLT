/**
 * Verificación independiente del libro mayor.
 *
 *   node tools/verify-ledger.js [ruta/ledger.jsonl] [ruta/state.json]
 *
 * 1. Recalcula la cadena de hashes de todos los asientos.
 * 2. Reproduce CADA ronda desde su semilla con la versión de matemática registrada
 *    y compara el hash del resultado y la ganancia.
 * 3. Recalcula los saldos y comprueba que coinciden con el saldo escrito en cada ronda.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Ledger } from '../server/ledger.js';
import { buildGame, settleRound, ROOT } from '../server/games/index.js';
import { Drbg } from '../server/rng.js';
import { canonical, sha256, toCredits } from '../server/util.js';
import { OPEN_MS, ROUND_MS } from '../server/recta-final-rounds.js';

const ledgerFile = process.argv[2] || path.join(ROOT, 'data', 'ledger.jsonl');
const stateFile = process.argv[3] || path.join(ROOT, 'data', 'state.json');
if (!fs.existsSync(ledgerFile)) { console.error('No existe', ledgerFile); process.exit(1); }
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));

const ledger = new Ledger(ledgerFile);
const chain = ledger.verify();
console.log(chain.ok ? `✓ Cadena íntegra (${chain.count} asientos)` : `✗ Cadena rota en #${chain.badSeq}: ${chain.reason}`);

const builds = new Map();
const gameFor = (hash) => {
  if (!builds.has(hash)) { const a = state.configs?.[hash]; builds.set(hash, a ? buildGame(a.def, a.scale) : null); }
  return builds.get(hash);
};

const bal = new Map();
const plays = new Map();
const occupied = new Map();
const rectaTickets = new Map();
let rounds = 0, bad = 0, balBad = 0;
function badBalance(e, reason) {
  balBad++;
  console.log(`✗ #${e.seq} ${e.playerId}: ${reason}`);
}

for (const e of ledger.entries) {
  if (e.type === 'credit') bal.set(e.playerId, (bal.get(e.playerId) || 0) + e.amount);
  if (e.type === 'play_open') {
    if (plays.has(e.playerId) || occupied.has(e.terminalId) || !Number.isSafeInteger(e.amount) || e.amount <= 0) {
      badBalance(e, 'apertura de sesión inválida');
    }
    plays.set(e.playerId, { terminalId: e.terminalId, agencyId: e.agencyId, status: 'waiting' });
    occupied.set(e.terminalId, e.playerId);
    bal.set(e.playerId, e.amount);
    continue;
  }
  const play = plays.get(e.playerId);
  const sameTerminal = play && play.terminalId === e.terminalId && play.agencyId === e.agencyId;
  if (e.type === 'recta_ticket') {
    const valid = Array.isArray(e.tickets) && e.tickets.every(ticket =>
      [ticket.first, ticket.second].every(n => Number.isInteger(n) && n >= 1 && n <= 8)
      && Number.isSafeInteger(ticket.units) && ticket.units > 0);
    if (!valid || e.bet !== e.tickets.reduce((sum, ticket) => sum + ticket.units, 0)
      || e.bet > (bal.get(e.playerId) ?? 0)
      || (e.bet && (Date.parse(e.ts) < e.program * ROUND_MS || Date.parse(e.ts) >= e.program * ROUND_MS + OPEN_MS))
      || ((play || e.terminalId) && !(sameTerminal && play.status === 'active'))) {
      badBalance(e, 'boleto de Recta Final inválido');
    }
    if (e.bet) rectaTickets.set(e.playerId, e);
    else rectaTickets.delete(e.playerId);
    continue;
  }
  if (e.type === 'play_activate' || e.type === 'play_pin') {
    if (!(sameTerminal && play.status === 'waiting')) badBalance(e, 'la sesión no estaba esperando PIN');
    else if (e.type === 'play_activate') play.status = 'active';
  } else if (e.type === 'play_cashout') {
    if (!(sameTerminal && occupied.get(e.terminalId) === e.playerId && e.amount >= 0
        && e.amount === bal.get(e.playerId) && !rectaTickets.has(e.playerId))) {
      badBalance(e, 'retiro inválido o distinto del saldo disponible');
    } else {
      play.status = e.amount > 0 ? 'pending' : 'closed';
      play.cashoutSeq = e.seq;
      play.payout = e.amount;
      play.ticket = e.ticket === true;
      occupied.delete(e.terminalId);
      bal.set(e.playerId, 0);
    }
  } else if (e.type === 'play_resume') {
    if (!(play?.status === 'pending' && play.ticket && play.agencyId === e.agencyId
      && state.terminals?.[e.terminalId]?.agencyId === e.agencyId && !occupied.has(e.terminalId)
      && e.cashoutSeq === play.cashoutSeq && e.amount === play.payout && bal.get(e.playerId) === 0)) {
      badBalance(e, 'reanudación sin un ticket pendiente por el mismo saldo');
    } else {
      Object.assign(play, { status: 'active', terminalId: e.terminalId });
      occupied.set(e.terminalId, e.playerId);
      bal.set(e.playerId, e.amount);
    }
  } else if (e.type === 'play_paid') {
    if (!(sameTerminal && play.status === 'pending' && (e.cashoutSeq === play.cashoutSeq || (!play.ticket && e.cashoutSeq === undefined)))) {
      badBalance(e, 'pago sin retiro pendiente');
    }
    else play.status = 'paid';
  }
  if (e.type !== 'round') continue;
  const booked = rectaTickets.get(e.playerId);
  if (e.gameId === 'recta-final' && e.input?.program) {
    if (!booked || booked.program !== e.input.program || booked.cfg !== e.cfg || booked.bet !== e.bet
      || canonical(booked.tickets) !== canonical(e.input.tickets)
      || Date.parse(e.ts) < booked.program * ROUND_MS + OPEN_MS) {
      badBalance(e, 'la liquidación no coincide con un boleto cerrado');
    }
    rectaTickets.delete(e.playerId);
  } else if (booked && e.bet + booked.bet > (bal.get(e.playerId) ?? 0)) {
    badBalance(e, 'la apuesta utilizó créditos reservados por Recta Final');
  }
  if ((play || e.terminalId) && !(sameTerminal && play.status === 'active' && bal.get(e.playerId) >= e.bet)) {
    badBalance(e, 'ronda sin sesión activa o con saldo insuficiente');
  }
  rounds++;
  const g = gameFor(e.cfg);
  if (!g || g.configHash !== e.cfg) { bad++; console.log(`✗ ${e.roundId}: versión de matemática ${e.cfg.slice(0, 12)} no archivada`); continue; }
  let matches = false;
  try {
    const { result, win } = settleRound(g, new Drbg(e.seed), e.bet, e.stakes ?? e.input);
    matches = sha256(canonical(result)) === e.rh && win === e.win && result.number === e.number;
  } catch { /* Un asiento inválido se informa junto con las discrepancias. */ }
  if (!matches) { bad++; console.log(`✗ ${e.roundId}: el resultado reproducido no coincide`); }
  const b = (bal.get(e.playerId) || 0) - e.bet + e.win;
  bal.set(e.playerId, b);
  if (b !== e.bal) { balBad++; console.log(`✗ ${e.roundId}: saldo ${toCredits(b)} ≠ registrado ${toCredits(e.bal)}`); }
}
console.log(`${bad ? '✗' : '✓'} Rondas reproducidas: ${rounds}, discrepancias: ${bad}`);
console.log(`${balBad ? '✗' : '✓'} Saldos coherentes con el libro: ${balBad} discrepancias`);
process.exit(chain.ok && !bad && !balBad ? 0 : 1);
