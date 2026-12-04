import crypto from 'node:crypto';
import { RateLimit, hashPassword, checkPassword } from './auth.js';
import { canonical, randomId, sha256, toCredits, UNIT, validCashRequestId } from './util.js';
import { isCashMethod } from '../public/js/payment-amount.js';

export const agencyId = (admin) => admin.agencyId || `owner:${admin.username}`;
export const isOwner = (admin) => admin.role === 'owner';
export const visibleTo = (admin, entry) => isOwner(admin) || entry.agencyId === agencyId(admin);
export const catalogVersion = (ids) => sha256(ids.join(','));
const nameKey = (name) => name.normalize('NFC').trim().toLowerCase();

function migrateTerminalNames(store) {
  const used = new Map();
  const legacy = [];
  let changed = false;
  for (const t of Object.values(store.state.terminals)) {
    if (!used.has(t.agencyId)) used.set(t.agencyId, new Set());
    const names = used.get(t.agencyId);
    if (t.name && !names.has(nameKey(t.name))) names.add(nameKey(t.name));
    else legacy.push(t);
  }
  for (const t of legacy) {
    const names = used.get(t.agencyId);
    const base = t.name || `Terminal ${t.number}`;
    let name = base;
    for (let n = 2; names.has(nameKey(name)); n++) {
      const suffix = ` (${n})`;
      name = base.slice(0, 40 - suffix.length) + suffix;
    }
    t.name = name;
    names.add(nameKey(name));
    changed = true;
  }
  for (const t of Object.values(store.state.terminals)) {
    if (Object.hasOwn(t, 'number')) { delete t.number; changed = true; }
  }
  if (changed) store.save();
}

const receiptDisplayMs = 3 * 60e3;
const shortTicketAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const isOpen = (play) => play?.status === 'waiting' || play?.status === 'active';
const reference = (seq) => `R-${seq}`;
const activation = (p) => p.activation ?? p.seq;
export const payoutCents = (p) => Math.round(p.payout / (UNIT / 100));

export function setupTerminals({ store, accounting, cash, catalog, route, fail, sessionCookies, requireAdmin, requirePanel, loginLimit, ip, beforeCashout }) {
  migrateTerminalNames(store);
  const gameIds = new Set(catalog.map((game) => game.id));
  // La vinculación sobrevive al reinicio, pero el jugador vuelve a introducir su PIN o ticket.
  const devices = new WeakMap();
  const pinLimit = new RateLimit(5, 5 * 60e3);
  const ticketLimit = new RateLimit(10, 5 * 60e3);
  const getTerminal = (id) => Object.hasOwn(store.state.terminals, id) ? store.state.terminals[id] : null;
  const device = (req) => {
    const session = sessionCookies.get(req, 'tsid');
    if (!session || !getTerminal(session.subject)) return null;
    if (!devices.has(session)) devices.set(session, { terminalId: session.subject });
    return devices.get(session);
  };
  const disabledGames = (terminalId) => store.terminalDisabledGames.get(terminalId) ?? [];
  const allowsGame = (terminalId, gameId) => !store.terminalDisabledGames.get(terminalId)?.includes(gameId);
  const availableGameIds = (terminalId) => [...gameIds]
    .filter((id) => store.gameSettings(id).enabled && allowsGame(terminalId, id));
  const currentPlay = (id) => store.playSessions.get(store.currentPlays.get(id));
  const grant = (d) => {
    const play = currentPlay(d.terminalId);
    return play?.status === 'active' && play.playerId === d.playId && activation(play) === d.activation ? play : null;
  };
  const admit = (d, p) => {
    d.playId = p.playerId;
    d.activation = activation(p);
    d.accessId = randomId();
    delete d.receipt;
  };
  const ticketCode = (e) => {
    const hmac = crypto.createHmac('sha256', store.state.pinSecret);
    if (e.ticketVersion === 2) {
      const bytes = hmac.update(`ticket-v2:${e.seq}:${e.playerId}`).digest().subarray(0, 6);
      return Array.from(bytes, (byte) => shortTicketAlphabet[byte % shortTicketAlphabet.length]).join('');
    }
    return hmac.update(`ticket:${e.seq}:${e.playerId}`).digest('hex').slice(0, 20).toUpperCase();
  };
  const matchesCode = (e, value) => {
    const code = typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '';
    const input = Buffer.from(code);
    const expected = Buffer.from(ticketCode(e));
    return input.length === expected.length && crypto.timingSafeEqual(input, expected);
  };
  const playView = (p) => {
    const t = getTerminal(p.terminalId);
    return {
      id: p.playerId, terminalId: p.terminalId, name: t?.name ?? p.terminalId,
      status: p.status, initial: toCredits(p.amount), balance: toCredits(store.balance(p.playerId)),
      payout: p.payout === undefined ? undefined : toCredits(p.payout),
      paidCents: p.paidCents,
      openedAt: p.ts, closedAt: p.closedAt, paidAt: p.paidAt,
      reference: p.cashoutSeq === undefined ? undefined : reference(p.cashoutSeq),
      ticket: p.ticket === true, activation: activation(p),
      usesTicket: Boolean(p.resumedFrom),
    };
  };
  const terminalView = (t, payoutPending = false) => ({
    id: t.id, name: t.name, agency: t.agency, payoutPending,
    disabledGameIds: disabledGames(t.id),
    play: currentPlay(t.id) ? playView(currentPlay(t.id)) : null,
  });
  const player = (d) => {
    const p = grant(d);
    return p ? {
      id: p.playerId, sessionId: d.accessId, username: getTerminal(p.terminalId).name,
      terminalId: p.terminalId, agencyId: p.agencyId, demo: false, balance: toCredits(store.balance(p.playerId)),
    } : null;
  };
  const receiptFor = (d) => {
    const last = d.receipt;
    if (!last || last.expiresAt <= Date.now()) return null;
    const p = store.playSessions.get(d.playId);
    if (p?.cashoutSeq !== last.seq || p.status === 'paid') return null;
    const event = store.ledger.entries[last.seq - 1];
    const code = p.ticket ? ticketCode(event) : undefined;
    return {
      ...playView(p), agency: getTerminal(p.terminalId).agency,
      code: code && event.ticketVersion !== 2 ? code.match(/.{4}/g).join('-') : code,
    };
  };
  const state = (d) => {
    if (!d) return null;
    const t = getTerminal(d.terminalId);
    const play = currentPlay(t.id);
    const active = player(d);
    return {
      name: t.name,
      status: active ? 'active' : play?.resumedFrom ? 'ticket' : play ? 'pin' : 'locked',
      sessionId: play?.playerId,
      receipt: receiptFor(d),
      player: active,
      catalogVersion: active ? catalogVersion(availableGameIds(t.id)) : undefined,
    };
  };
  const requireDevice = (req) => {
    const d = device(req);
    if (!d) fail(401, 'Inicia sesión con las credenciales de la terminal');
    return d;
  };
  const ownedTerminal = (a, id) => {
    const t = getTerminal(id);
    if (!t || t.agencyId !== agencyId(a)) fail(404, 'Terminal no encontrada');
    return t;
  };
  const ownedPlay = (a, id) => {
    const p = store.playSessions.get(id);
    if (!p || p.agencyId !== agencyId(a)) fail(404, 'Sesión no encontrada');
    return p;
  };
  const eventsFor = (p) => ({ playerId: p.playerId, terminalId: p.terminalId, agencyId: p.agencyId });
  const pinDigest = (id, pin) => crypto.createHmac('sha256', store.state.pinSecret).update(`${id}:${pin}`).digest('hex');
  const checkoutPin = (id, offset) => {
    const initial = crypto.createHmac('sha256', store.state.pinSecret).update(`checkout:${id}`).digest().readUInt32BE();
    return ((initial + offset) % 10000).toString().padStart(4, '0');
  };
  function newPin(terminal, checkoutId) {
    const open = Array.from(store.currentPlays.values(), (id) => store.playSessions.get(id))
      .filter((p) => p.agencyId === terminal.agencyId);
    const last = store.playSessions.get(store.lastPayouts.get(terminal.id));
    if (last) open.push(last);
    if (checkoutId) {
      for (let offset = 0; offset < 10000; offset++) {
        const pin = checkoutPin(checkoutId, offset);
        if (open.every((p) => p.pinHash !== pinDigest(p.playerId, pin))) return { pin, offset };
      }
      fail(409, 'No hay otro PIN disponible en este momento');
    }
    const candidates = Array.from({ length: 10000 }, (_, i) => i);
    while (candidates.length) {
      const index = crypto.randomInt(candidates.length);
      const pin = candidates[index].toString().padStart(4, '0');
      if (open.every((p) => p.pinHash !== pinDigest(p.playerId, pin))) return pin;
      const last = candidates.pop();
      if (index < candidates.length) candidates[index] = last;
    }
    fail(409, 'No hay otro PIN disponible en este momento');
  }
  route('GET', '/api/terminal', (req) => state(device(req)));

  route('POST', '/api/terminal/login', (req, _params, body, res) => {
    if (device(req)) fail(409, 'Desvincula esta terminal antes de iniciar sesión en otra');
    if (!loginLimit.allow('terminal|' + ip(req))) fail(429, 'Demasiados intentos, espera unos minutos');
    const agency = String(body.agency || '').trim().toLowerCase();
    const name = typeof body.name === 'string' ? nameKey(body.name) : '';
    const t = Object.values(store.state.terminals).find((t) => t.agency === agency && nameKey(t.name) === name);
    if (!t || !checkPassword(String(body.password || ''), t)) fail(401, 'Credenciales de terminal incorrectas');
    sessionCookies.start(req, res, 'tsid', t.id, { clear: ['sid', 'asid'], replaceSubject: true });
    return state({ terminalId: t.id });
  });

  route('POST', '/api/terminal/logout', (req, _params, body, res) => {
    const d = requireDevice(req);
    if (!loginLimit.allow(`terminal-logout|${d.terminalId}`)) fail(429, 'Demasiados intentos, espera unos minutos');
    if (!checkPassword(String(body.password || ''), getTerminal(d.terminalId))) fail(401, 'Contraseña de terminal incorrecta');
    sessionCookies.end(req, res, 'tsid');
    return { ok: true };
  });

  route('POST', '/api/terminal/unlock', (req, _params, body) => {
    const d = requireDevice(req);
    const p = currentPlay(d.terminalId);
    if (!p) fail(409, 'Pide a la agencia que abra una sesión en esta terminal');
    if (p.playerId !== body.sessionId) fail(409, 'La sesión cambió. Introduce el PIN de la sesión actual.');
    if (p.resumedFrom) fail(409, 'Introduce el ticket con el que reanudaste esta sesión');
    if (grant(d)) return state(d);
    if (typeof body.pin !== 'string' || !/^\d{4}$/.test(body.pin)) fail(400, 'Escribe los cuatro dígitos del PIN');
    if (!pinLimit.allow(d.terminalId)) fail(429, 'Demasiados intentos. Espera cinco minutos o avisa a la agencia.');
    const digest = pinDigest(p.playerId, body.pin);
    if (!crypto.timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(p.pinHash, 'hex'))) fail(403, 'PIN incorrecto');
    if (p.status === 'waiting') store.append({ type: 'play_activate', ...eventsFor(p) });
    admit(d, p);
    return state(d);
  });

  route('POST', '/api/terminal/cashout', (req, _params, body) => {
    const d = requireDevice(req);
    if (!d.accessId || d.accessId !== body.sessionId) fail(409, 'La sesión de juego cambió');
    const p = grant(d);
    if (p) {
      beforeCashout?.(p.playerId);
      const amount = store.balance(p.playerId);
      const e = store.append({
        type: 'play_cashout', ...eventsFor(p), by: d.terminalId, amount,
        ticket: amount > 0, ticketVersion: amount > 0 ? 2 : undefined,
      });
      d.receipt = { seq: e.seq, expiresAt: Date.now() + receiptDisplayMs };
    } else if (!receiptFor(d)) {
      fail(409, 'La sesión de juego cambió');
    }
    return state(d);
  });

  route('POST', '/api/terminal/dismiss-receipt', (req, _params, body) => {
    const d = requireDevice(req);
    if (d.receipt && reference(d.receipt.seq) === body.reference) delete d.receipt;
    return state(d);
  });

  route('POST', '/api/terminal/resume', (req, _params, body) => {
    const d = requireDevice(req);
    const t = getTerminal(d.terminalId);
    const current = currentPlay(t.id);
    const ref = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
    if (!/^R-[1-9]\d{0,15}$/.test(ref)) fail(400, 'Introduce la referencia del ticket, por ejemplo R-123');
    if (!ticketLimit.allow(t.id)) fail(429, 'Demasiados intentos. Espera cinco minutos o avisa a la agencia.');
    const seq = Number(ref.slice(2));
    const e = store.ledger.entries[seq - 1];
    if (!e?.ticket || e.type !== 'play_cashout' || e.agencyId !== t.agencyId || !matchesCode(e, body.code)) {
      fail(403, 'Referencia o código de ticket incorrectos');
    }
    const p = store.playSessions.get(e.playerId);
    if (current === p && p.resumedFrom === seq) {
      if (!grant(d)) admit(d, p);
    } else {
      if (p.status !== 'pending' || p.cashoutSeq !== seq) fail(409, 'Este ticket ya fue utilizado');
      if (current) fail(409, 'Esta terminal está ocupada. Usa una terminal libre de la agencia.');
      store.append({ type: 'play_resume', ...eventsFor(p), terminalId: t.id, cashoutSeq: seq, amount: p.payout });
      admit(d, p);
    }
    ticketLimit.reset(t.id);
    return state(d);
  });

  route('GET', '/admin/api/terminals', (req) => {
    const a = requirePanel(req);
    const plays = Array.from(store.playSessions.values()).reverse()
      .filter((p) => p.agencyId === agencyId(a) && !isOpen(p));
    const pending = plays.filter((p) => p.status === 'pending');
    const pendingTerminals = new Set(pending.map((p) => p.terminalId));
    const terminals = Object.values(store.state.terminals)
      .filter((t) => t.agencyId === agencyId(a))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
      .map((t) => terminalView(t, pendingTerminals.has(t.id)));
    return {
      terminals,
      pending: pending.map((p) => ({ ...playView(p), payoutCents: payoutCents(p) })),
      recent: plays.filter((p) => p.status !== 'pending').slice(0, 50).map(playView),
      cash: cash.checkoutStatus(a),
    };
  });

  route('POST', '/admin/api/terminals', (req, _params, body) => {
    const a = requireAdmin(req);
    const password = body.password;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 40) fail(400, 'Introduce un nombre de terminal de 1 a 40 caracteres');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) fail(400, 'La contraseña debe tener entre 8 y 128 caracteres');
    const owner = agencyId(a);
    if (Object.values(store.state.terminals).some((t) => t.agencyId === owner && nameKey(t.name) === nameKey(name))) fail(409, 'Ese nombre de terminal ya existe');
    const t = { id: 't_' + randomId(9), agencyId: owner, agency: a.username, name, ...hashPassword(password) };
    store.state.terminals[t.id] = t;
    try { store.save(); } catch (err) { delete store.state.terminals[t.id]; throw err; }
    store.append({ type: 'admin', action: 'terminal_create', target: t.id, detail: { name }, by: a.username, agencyId: owner });
    return terminalView(t);
  });

  route('POST', '/admin/api/terminals/:id/games', (req, { id }, { disabledGameIds }) => {
    const a = requireAdmin(req);
    const t = ownedTerminal(a, id);
    if (!Array.isArray(disabledGameIds) || disabledGameIds.some((id) => !gameIds.has(id))) {
      fail(400, 'Selecciona juegos del catálogo');
    }
    const before = disabledGames(id);
    const next = [...new Set(disabledGameIds)].sort();
    if (next.length === before.length && next.every((id, index) => id === before[index])) {
      return { disabledGameIds: before };
    }
    store.append({
      type: 'admin', action: 'terminal_games', target: id, by: a.username, agencyId: t.agencyId,
      detail: { before, after: next },
    });
    return { disabledGameIds: next };
  });

  route('GET', '/admin/api/terminals/:id/payment-accounts', (req, { id }) => {
    const t = ownedTerminal(requirePanel(req), id);
    return accounting.accountsFor(t.agencyId);
  });

  route('POST', '/admin/api/terminals/:id/sessions', (req, { id }, body) => {
    const a = requirePanel(req);
    const t = ownedTerminal(a, id);
    const { requestId, shiftId, accountId, method, reference, rate, expectedRateUnits } = body;
    if ((requestId !== undefined || cash.required(a)) && !validCashRequestId(requestId)) fail(400, 'Identificador de cobro inválido.');
    const signature = requestId && sha256(canonical({ id, shiftId, accountId, method, reference, rate, expectedRateUnits, amount: body.amount }));
    const previous = requestId && store.cash.recharges.get(`${a.username}:${requestId}`);
    if (previous) {
      if (previous.rechargeRequest.signature !== signature) fail(409, 'Este identificador ya se usó para otro cobro.');
      const play = store.playSessions.get(previous.playerId);
      const pin = play.status === 'waiting' && play.pinHash === previous.pinHash
        ? checkoutPin(play.playerId, previous.rechargeRequest.pinOffset) : undefined;
      return { ...playView(play), pin, alreadyRegistered: true };
    }
    if (currentPlay(id)) fail(409, 'La terminal ya tiene una sesión abierta');
    const { amount, payment } = accounting.paymentFor(t.agencyId, body);
    const cashEntry = cash.tag(a, shiftId, {
      currency: payment.currency, amountCents: payment.amountCents, method: payment.method, cash: isCashMethod(payment.method),
    });
    if (!store.state.pinSecret) {
      store.state.pinSecret = randomId(32);
      try { store.save(); } catch (err) { delete store.state.pinSecret; throw err; }
    }
    const playerId = 'S-' + randomId(8).toUpperCase();
    const { pin, offset } = requestId ? newPin(t, playerId) : { pin: newPin(t) };
    const entry = store.append({
      type: 'play_open', playerId, terminalId: id, agencyId: t.agencyId, by: a.username,
      amount, payment, pinHash: pinDigest(playerId, pin),
      ...cashEntry, ...(requestId && { rechargeRequest: { id: requestId, signature, pinOffset: offset } }),
    });
    pinLimit.reset(id);
    return { ...playView(store.playSessions.get(entry.playerId)), pin };
  });

  route('POST', '/admin/api/play-sessions/:id/pin', (req, { id }) => {
    const a = requirePanel(req);
    const p = ownedPlay(a, id);
    if (p.status !== 'waiting') fail(409, 'Solo se puede renovar el PIN antes de iniciar el juego');
    const pin = newPin(getTerminal(p.terminalId));
    const pinHash = pinDigest(id, pin);
    store.append({ type: 'play_pin', ...eventsFor(p), by: a.username, pinHash });
    pinLimit.reset(p.terminalId);
    return { ...playView(p), pin };
  });

  route('POST', '/admin/api/play-sessions/:id/recover-pin', (req, { id }) => {
    const a = requirePanel(req);
    const p = ownedPlay(a, id);
    if (!isOpen(p) || currentPlay(p.terminalId) !== p) fail(409, 'La sesión ya no está abierta. Actualiza el panel de terminales.');
    if (p.resumedFrom) fail(409, 'Usa el ticket con el que se reanudó esta sesión.');

    // Match the current verifier so existing and renewed PINs need no migration.
    for (let value = 0; value < 10000; value++) {
      const pin = value.toString().padStart(4, '0');
      if (pinDigest(p.playerId, pin) !== p.pinHash) continue;
      store.append({ type: 'admin', action: 'terminal_pin_recover', ...eventsFor(p), target: id, by: a.username });
      return { pin };
    }
    fail(409, 'No se pudo recuperar el PIN de esta sesión.');
  });

  route('POST', '/admin/api/play-sessions/:id/cashout', (req, { id }, body) => {
    const a = requirePanel(req);
    const p = ownedPlay(a, id);
    if (body.activation !== activation(p)) fail(409, 'La sesión cambió. Actualiza el panel de terminales.');
    if (isOpen(p)) {
      beforeCashout?.(p.playerId);
      store.append({ type: 'play_cashout', ...eventsFor(p), by: a.username, amount: store.balance(p.playerId) });
    }
    return playView(p);
  });

  route('POST', '/admin/api/play-sessions/:id/recover-ticket', (req, { id }, body) => {
    const a = requireAdmin(req);
    const p = ownedPlay(a, id);
    if (p.status !== 'pending' || !p.ticket || body.reference !== reference(p.cashoutSeq)) {
      fail(409, 'El ticket ya no está pendiente. Actualiza la lista de retiros.');
    }
    const code = ticketCode(store.ledger.entries[p.cashoutSeq - 1]);
    store.append({
      type: 'admin', action: 'terminal_ticket_recover', ...eventsFor(p), target: id, by: a.username,
      detail: { reference: body.reference },
    });
    return { code };
  });

  route('POST', '/admin/api/play-sessions/:id/pay', (req, { id }, body) => {
    const a = requirePanel(req);
    const p = ownedPlay(a, id);
    if (p.cashoutSeq === undefined || body.reference !== reference(p.cashoutSeq)) {
      fail(409, 'El retiro cambió. Actualiza la lista de retiros pendientes.');
    }
    if (p.ticket && !matchesCode(store.ledger.entries[p.cashoutSeq - 1], body.code)) fail(403, 'Código de ticket incorrecto');
    if (p.status === 'paid') return { ...playView(p), alreadyPaid: true };
    if (p.status !== 'pending') fail(409, 'Esta sesión no tiene un retiro pendiente');
    const cashEntry = cash.tag(a, body.shiftId, {
      currency: 'VES', amountCents: payoutCents(p), method: 'Efectivo', cash: true,
    }, true);
    store.append({ type: 'play_paid', ...eventsFor(p), by: a.username, cashoutSeq: p.cashoutSeq, ...cashEntry });
    return playView(p);
  });

  return { device, player, allowsGame, availableGameIds };
}
