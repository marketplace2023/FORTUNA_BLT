import fs from 'node:fs';
import path from 'node:path';
import { Ledger } from './ledger.js';
import { CashBook } from './cash.js';

const newMeter = () => ({ rounds: 0, coinIn: 0, coinOut: 0, hits: 0, features: 0, maxWin: 0, lastAt: null });
export const newMeters = () => ({ real: newMeter(), demo: newMeter(), games: {}, days: {} });

function addRound(m, e) {
  m.rounds++;
  m.coinIn += e.bet;
  m.coinOut += e.win;
  if (e.win > 0) m.hits++;
  if (e.feat) m.features++;
  if (e.win > m.maxWin) m.maxWin = e.win;
  m.lastAt = e.ts;
}

function recordRound(meters, e) {
  const mode = e.demo ? 'demo' : 'real';
  addRound(meters[mode], e);
  const game = (meters.games[e.gameId] ||= { real: newMeter(), demo: newMeter() });
  addRound(game[mode], e);
  if (!e.demo) addRound((meters.days[e.ts.slice(0, 10)] ||= newMeter()), e);
}

/**
 * Estado del sistema.
 *  - state.json: cuentas, ajustes de juego y del sitio (datos que no son dinero).
 *  - ledger.jsonl: TODO movimiento de dinero y toda acción de administración.
 * Saldos y contadores no se guardan: se reconstruyen leyendo el libro mayor al arrancar,
 * así nunca pueden divergir de él.
 */
export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
    this.file = path.join(dataDir, 'state.json');
    this.state = fs.existsSync(this.file)
      ? JSON.parse(fs.readFileSync(this.file, 'utf8'))
      : { players: {}, admins: {}, games: {}, configs: {} };
    this.state.configs ||= {};
    this.state.terminals ||= {};
    this.ledger = new Ledger(path.join(dataDir, 'ledger.jsonl'));
    this.rebuild();
  }

  rebuild() {
    this.cash = new CashBook();
    this.balances = new Map();
    this.meters = newMeters();
    this.agencyMeters = new Map();
    this.rounds = new Map();
    this.roundRequests = new Map();
    this.raceOffers = new Map();
    this.rectaTickets = new Map();
    this.rectaHistory = new Map();
    this.playSessions = new Map();
    this.currentPlays = new Map();
    this.lastPayouts = new Map();
    this.terminalDisabledGames = new Map();
    this.paymentAccounts = new Map();
    this.rechargePayments = [];
    this.paymentTotals = new Map();
    this.bcvRates = new Map();
    this.currencySettings = new Map();
    this.manualRates = new Map();
    for (const e of this.ledger.entries) this.apply(e);
  }

  apply(e) {
    this.cash.apply(e);
    if (e.type === 'round') {
      this.balances.set(e.playerId, (this.balances.get(e.playerId) || 0) - e.bet + e.win);
      recordRound(this.meters, e);
      if (e.agencyId) {
        if (!this.agencyMeters.has(e.agencyId)) this.agencyMeters.set(e.agencyId, newMeters());
        recordRound(this.agencyMeters.get(e.agencyId), e);
      }
      this.rounds.set(e.roundId, e);
      if (e.requestId) this.roundRequests.set(`${e.playerId}:${e.requestId}`, e);
      if (e.gameId === 'hipodromo-royale' && e.input?.offerId) this.raceOffers.set(`${e.playerId}|${e.input.offerId}`, e);
      if (e.gameId === 'recta-final' && e.input?.program) {
        this.rectaTickets.delete(e.playerId);
        const history = this.rectaHistory.get(e.playerId) ?? [];
        history.push(e);
        this.rectaHistory.set(e.playerId, history);
      }
    } else if (e.type === 'recta_ticket') {
      this.rectaTickets.set(e.playerId, e);
    } else if (e.type === 'credit') {
      this.balances.set(e.playerId, (this.balances.get(e.playerId) || 0) + e.amount);
    } else if (e.type === 'play_open') {
      this.playSessions.set(e.playerId, { ...e, status: 'waiting' });
      this.currentPlays.set(e.terminalId, e.playerId);
      this.balances.set(e.playerId, e.amount);
      if (e.payment) {
        this.rechargePayments.push(e);
        const { accountId, amountCents } = e.payment;
        this.paymentTotals.set(accountId, (this.paymentTotals.get(accountId) ?? 0) + amountCents);
      }
    } else if (e.type === 'play_pin') {
      this.playSessions.get(e.playerId).pinHash = e.pinHash;
    } else if (e.type === 'play_activate') {
      this.playSessions.get(e.playerId).status = 'active';
    } else if (e.type === 'play_cashout') {
      const play = this.playSessions.get(e.playerId);
      Object.assign(play, {
        status: e.amount > 0 ? 'pending' : 'closed', payout: e.amount,
        cashoutSeq: e.seq, closedAt: e.ts, ticket: e.ticket === true,
      });
      this.balances.set(e.playerId, 0);
      this.currentPlays.delete(e.terminalId);
      this.lastPayouts.set(e.terminalId, e.playerId);
    } else if (e.type === 'play_resume') {
      const play = this.playSessions.get(e.playerId);
      Object.assign(play, {
        status: 'active', terminalId: e.terminalId, resumedFrom: e.cashoutSeq, activation: e.seq,
        payout: undefined, cashoutSeq: undefined, closedAt: undefined, ticket: false,
      });
      this.balances.set(e.playerId, e.amount);
      this.currentPlays.set(e.terminalId, e.playerId);
    } else if (e.type === 'play_paid') {
      Object.assign(this.playSessions.get(e.playerId), { status: 'paid', paidAt: e.ts, paidCents: e.cashMovement?.amountCents });
    } else if (e.type === 'admin' && e.action === 'terminal_games') {
      this.terminalDisabledGames.set(e.target, e.detail.after);
    } else if (e.type === 'admin' && (e.action === 'payment_account_create' || e.action === 'payment_account_update')) {
      this.paymentAccounts.set(e.target, e.detail.account);
    } else if (e.type === 'bcv_rates') {
      this.bcvRates.set(e.date, { date: e.date, usd: e.usd, eur: e.eur });
    } else if (e.type === 'admin' && e.action === 'currency_settings') {
      const { settings } = e.detail;
      const previous = this.currencySettings.get(e.agencyId);
      let manualAt = previous?.manualAt ?? null;
      if (settings.source === 'manual' && (previous?.settings.source !== 'manual'
        || previous.settings.manualUnits !== settings.manualUnits)) {
        manualAt = e.ts;
        const history = this.manualRates.get(e.agencyId) ?? [];
        history.push({ date: manualAt, units: settings.manualUnits, source: 'manual' });
        this.manualRates.set(e.agencyId, history);
      }
      this.currencySettings.set(e.agencyId, { settings, manualAt });
    }
  }

  append(entry) {
    const e = this.ledger.append(entry);
    this.apply(e);
    return e;
  }

  availableBalance(playerId) {
    return this.balance(playerId) - (this.rectaTickets.get(playerId)?.bet ?? 0);
  }

  balance(playerId) { return this.balances.get(playerId) || 0; }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }

  gameSettings(id) {
    return (this.state.games[id] ||= { enabled: true, minBet: 0.2, maxBet: 100 });
  }
}
