import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Store, newMeters } from './store.js';
import { Sessions, sessionAge, RateLimit, hashPassword, checkPassword } from './auth.js';
import { loadGames, buildGame, publicInfo, readPar, settleRound, ROOT } from './games/index.js';
import { CATALOG, BETS } from './games/catalog.js';
import { normalizeRouletteBets } from './engine/roulette.js';
import { Drbg, newSeed } from './rng.js';
import { UNIT, toUnits, toCredits, canonical, sha256, randomId } from './util.js';
import { RACING_ID, RACING_PLACES, raceCard } from './games/racing.js';
import { RECTA_FINAL_ID, RECTA_FINAL_ASSETS, RECTA_FINAL_VIDEOS } from './games/recta-final.js';
import { setupRectaFinal } from './recta-final-rounds.js';
import { setupTerminals, agencyId, isOwner, visibleTo, catalogVersion } from './terminals.js';
import { setupAccounting } from './accounting.js';
import { setupReports } from './reports.js';
import { setupCurrency } from './currency.js';
import { isCashier, panelSubject, setupStaff } from './staff.js';
import { setupCash } from './cash.js';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const mode = process.argv[2];
const production = mode === '--production';
const PUBLIC_DIR = path.join(ROOT, production ? 'dist' : 'public');
const SITE_NAME = process.env.SITE_NAME || 'VLT Royale';
const DEMO_CREDITS = 2000;

if (production && !fs.existsSync(path.join(PUBLIC_DIR, 'index.html'))) {
  console.error('Falta la compilación del frontend. Ejecuta npm run build antes de npm start.');
  process.exit(1);
}

const store = new Store(DATA_DIR);
let games = loadGames();
const sessions = new Sessions(path.join(DATA_DIR, 'sessions.json'));
const loginLimit = new RateLimit(10, 10 * 60e3);
const demoLimit = new RateLimit(20, 60 * 60e3);
const raceCardLimit = new RateLimit(120, 60e3);
const offerSecret = crypto.randomBytes(32);

// ───────────── Arranque: archivo de versiones de matemática y administrador inicial ─────────────
function archiveConfigs() {
  let changed = false;
  for (const g of games.values()) {
    if (!store.state.configs[g.configHash]) {
      store.state.configs[g.configHash] = { id: g.def.id, scale: g.scale, def: JSON.parse(JSON.stringify(g.def)), since: new Date().toISOString() };
      changed = true;
    }
  }
  if (changed) store.save();
}
archiveConfigs();

if (!Object.keys(store.state.admins).length) {
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  store.state.admins.admin = { username: 'admin', role: 'owner', ...hashPassword(password), createdAt: new Date().toISOString() };
  store.save();
  fs.writeFileSync(path.join(DATA_DIR, 'admin-credentials.txt'), `usuario: admin\ncontraseña: ${password}\n\nCambia la contraseña desde el panel y borra este archivo.\n`);
  console.log(`\n  Administrador creado → usuario: admin  contraseña: ${password}\n  (guardado también en data/admin-credentials.txt)\n`);
}

// ───────────── Utilidades HTTP ─────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string';
  const data = isBuf ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...headers,
  });
  res.end(data);
}

function cookies(req) {
  const out = Object.create(null);
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const setCookie = (name, value, maxAge) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

const sessionCookies = {
  get(req, kind) {
    return sessions.get(kind, cookies(req)[kind]);
  },
  start(req, res, kind, subject, { clear = [], replaceSubject = false } = {}) {
    const current = cookies(req);
    const revoke = [kind, ...clear].filter((name) => current[name]).map((name) => [name, current[name]]);
    const token = sessions.create(kind, subject, { revoke, replaceSubject });
    res.setHeader('Set-Cookie', [setCookie(kind, token, sessionAge[kind]), ...clear.map((name) => setCookie(name, '', 0))]);
  },
  end(req, res, kind) {
    sessions.destroy(kind, cookies(req)[kind]);
    res.setHeader('Set-Cookie', setCookie(kind, '', 0));
  },
};

async function readJson(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  if (!(req.headers['content-type'] || '').includes('application/json')) fail(415, 'Se espera JSON');
  let size = 0;
  const chunks = [];
  for await (const c of req) { size += c.length; if (size > 64 * 1024) fail(413, 'Cuerpo demasiado grande'); chunks.push(c); }
  if (!chunks.length) return {};
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'JSON inválido'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Se espera un objeto JSON');
  return data;
}

const ip = (req) => req.socket.remoteAddress || '?';

// ───────────── Router ─────────────
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
}

// ───────────── Helpers de dominio ─────────────
function currentPlayer(req) {
  const id = sessionCookies.get(req, 'sid')?.subject;
  const p = id && store.state.players[id];
  return p?.demo ? p : null;
}
function requirePlayer(req) {
  const d = terminals.device(req);
  if (d) {
    const p = terminals.player(d);
    if (!p || p.sessionId !== req.headers['x-play-session']) fail(423, 'La sesión de juego cambió o la terminal está bloqueada');
    return p;
  }
  if (req.headers['x-play-session']) fail(423, 'La sesión de la terminal venció');
  const p = currentPlayer(req);
  if (!p) fail(401, 'Inicia sesión para jugar');
  if (p.blocked) fail(403, 'Cuenta bloqueada. Contacta con soporte.');
  return p;
}
function currentAdmin(req) {
  if (terminals.device(req)) return null;
  const subject = sessionCookies.get(req, 'asid')?.subject;
  const username = subject?.split(':')[0];
  const user = username && Object.hasOwn(store.state.admins, username) ? store.state.admins[username] : null;
  return user && user.active !== false && panelSubject(user) === subject ? user : null;
}
function requirePanel(req) {
  const a = currentAdmin(req);
  if (!a) fail(401, 'Inicia sesión en el panel');
  return a;
}
function requireAdmin(req) {
  const a = requirePanel(req);
  if (isCashier(a)) fail(403, 'Acción reservada a la administración de la agencia');
  return a;
}
function requireOwner(req) {
  const a = requireAdmin(req);
  if (!isOwner(a)) fail(403, 'Acción reservada al administrador del sistema');
  return a;
}
const playerView = (p) => ({ id: p.id, username: p.username, demo: !!p.demo, blocked: !!p.blocked, balance: toCredits(store.balance(p.id)) });

function adminLog(admin, action, target, detail) {
  store.append({ type: 'admin', by: admin.username, agencyId: agencyId(admin), action, target, detail });
}

setupStaff({ store, route, fail, requireAdmin, adminLog });
const cash = setupCash({ store, route, fail, requireAdmin, requirePanel });
const currency = setupCurrency({ store, route, fail, requireAdmin, requirePanel });
const accounting = setupAccounting({ store, route, fail, requireAdmin, currency });
setupReports({ store, route, fail, requireAdmin });
const terminals = setupTerminals({
  accounting, cash,
  store, catalog: CATALOG, route, fail, sessionCookies, requireAdmin, requirePanel, loginLimit, ip,
  beforeCashout: playerId => recta.cancel(playerId),
});
const roundAccount = (p) => ({ playerId: p.id, terminalId: p.terminalId, agencyId: p.agencyId, demo: p.demo || undefined });
function roundName(e) {
  if (!e.terminalId) return store.state.players[e.playerId]?.username;
  const terminal = store.state.terminals[e.terminalId];
  return terminal?.name ?? e.terminalId;
}

const archivedBuilds = new Map();
function gameForHash(gameId, hash) {
  const cur = games.get(gameId);
  if (cur && cur.configHash === hash) return cur;
  if (archivedBuilds.has(hash)) return archivedBuilds.get(hash);
  const a = store.state.configs[hash];
  if (!a) return null;
  const g = buildGame(a.def, a.scale);
  archivedBuilds.set(hash, g);
  return g;
}

/** Reproduce una ronda desde su semilla y comprueba resultado y ganancia. */
function replay(e) {
  const g = gameForHash(e.gameId, e.cfg);
  if (!g) return { ok: false, reason: 'No se encontró la versión de matemática de esta ronda' };
  let settled;
  try { settled = settleRound(g, new Drbg(e.seed), e.bet, e.stakes ?? e.input); }
  catch { return { ok: false, reason: 'No se pudieron reproducir las apuestas registradas' }; }
  const { result, win } = settled;
  const rh = sha256(canonical(result));
  const ok = rh === e.rh && win === e.win && g.configHash === e.cfg && result.number === e.number;
  return { ok, reason: ok ? 'Resultado idéntico al registrado' : 'El resultado NO coincide', resultHash: rh, recordedHash: e.rh, win, recordedWin: e.win, result };
}

const roundView = (e) => ({
  roundId: e.roundId, seq: e.seq, ts: e.ts, playerId: e.playerId, terminalId: e.terminalId, username: roundName(e),
  demo: !!e.demo, gameId: e.gameId, bet: toCredits(e.bet), win: toCredits(e.win), balance: toCredits(e.bal),
  feat: e.feat || null, cfg: e.cfg, seed: e.seed, rh: e.rh, hash: e.hash, prev: e.prev, number: e.number, stakes: e.stakes,
});

const spinView = (e, result) => ({
  roundId: e.roundId, seq: e.seq, hash: e.hash, configHash: e.cfg, seed: e.seed, resultHash: e.rh,
  bet: toCredits(e.bet), win: toCredits(e.win), balance: toCredits(e.bal), result, ts: e.stakes ? e.ts : undefined,
});

const mediaAvailable = g => g.def.recordedRace.races.every(({ id }) =>
  fs.existsSync(path.join(PUBLIC_DIR, RECTA_FINAL_VIDEOS, `${id}.mp4`))
  && fs.existsSync(path.join(PUBLIC_DIR, RECTA_FINAL_ASSETS, `${id}.webp`)));
const recta = setupRectaFinal({
  store, game: cfg => cfg ? gameForHash(RECTA_FINAL_ID, cfg) : games.get(RECTA_FINAL_ID),
  route, fail, requirePlayer, requireTerminalGame, mediaReady: mediaAvailable, replay, spinView, chips: BETS,
});

// ───────────── API pública ─────────────
route('GET', '/api/site', () => ({ name: SITE_NAME }));

function requireUnlockedTerminal(req) {
  const d = terminals.device(req);
  if (d && !terminals.player(d)) fail(423, 'Terminal bloqueada');
  return d;
}

function requireTerminalGame(terminalId, gameId) {
  if (!terminals.allowsGame(terminalId, gameId)) fail(403, 'Juego deshabilitado en esta terminal');
}

route('GET', '/api/games', (req) => {
  const d = requireUnlockedTerminal(req);
  const ids = terminals.availableGameIds(d?.terminalId);
  const version = new URL(req.url, 'http://x').searchParams.get('version');
  if (d && version && version !== catalogVersion(ids)) fail(409, 'El catálogo cambió');
  return ids.map((id) => {
    const info = publicInfo(games.get(id), store.gameSettings(id));
    return { id: info.id, name: info.name, engine: info.engine, tag: info.tag, blurb: info.blurb, theme: info.theme, rtp: info.rtp, maxRtp: info.maxRtp, volatility: info.volatility, maxWin: info.maxWin, cover: info.cover ?? Object.values(info.symbols).filter((x) => x.t !== 'blank' && x.t !== 'mult').slice(0, 4).map((x) => x.g) };
  });
});

route('GET', '/api/games/:id', (req, { id }) => {
  const d = requireUnlockedTerminal(req);
  const g = games.get(id);
  if (!g) fail(404, 'Juego no encontrado');
  const s = store.gameSettings(id);
  if (!s.enabled) fail(403, 'Juego deshabilitado');
  requireTerminalGame(d?.terminalId, id);
  return publicInfo(g, s);
});

function registerAgency(req, _p, body, res) {
  if (terminals.device(req)) fail(403, 'El registro se realiza desde el panel de agencias');
  if (!loginLimit.allow('reg|' + ip(req))) fail(429, 'Demasiados intentos, espera unos minutos');
  const username = String(body.username || '').trim().toLowerCase();
  const password = body.password;
  if (!/^[a-z0-9_]{3,20}$/.test(username)) fail(400, 'Usuario: 3-20 caracteres (letras, números, _)');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) fail(400, 'La contraseña debe tener entre 8 y 128 caracteres');
  if (Object.hasOwn(store.state.admins, username)) fail(409, 'Ese usuario ya existe');
  const a = { username, role: 'agency', agencyId: 'a_' + randomId(9), ...hashPassword(password), createdAt: new Date().toISOString() };
  Object.defineProperty(store.state.admins, username, { value: a, enumerable: true, configurable: true, writable: true });
  try { store.save(); } catch (err) { delete store.state.admins[username]; throw err; }
  adminLog(a, 'agency_register', a.agencyId);
  sessionCookies.start(req, res, 'asid', username);
  return { username, role: a.role, site: SITE_NAME };
}
route('POST', '/api/auth/register', registerAgency);
route('POST', '/admin/api/register', registerAgency);

route('POST', '/api/auth/demo', async (req, _p, _b, res) => {
  if (terminals.device(req)) fail(423, 'La terminal requiere una sesión abierta por la agencia');
  if (!demoLimit.allow('demo|' + ip(req))) fail(429, 'Demasiadas cuentas demo desde esta red');
  const id = 'd_' + randomId(6);
  store.state.players[id] = { id, username: 'demo_' + id.slice(2, 8), demo: true, createdAt: new Date().toISOString() };
  store.save();
  store.append({ type: 'player', action: 'demo', playerId: id, username: store.state.players[id].username });
  store.append({ type: 'credit', playerId: id, amount: toUnits(DEMO_CREDITS), demo: true, by: 'system', note: 'Saldo demo inicial' });
  sessionCookies.start(req, res, 'sid', id);
  return playerView(store.state.players[id]);
});

route('POST', '/api/auth/logout', (req, _p, _b, res) => {
  const p = currentPlayer(req);
  if (p) recta.cancel(p.id);
  sessionCookies.end(req, res, 'sid');
  return { ok: true };
});

route('GET', '/api/me', (req) => {
  const d = terminals.device(req);
  if (d) {
    const p = terminals.player(d);
    if (!p) fail(423, 'Terminal bloqueada');
    return p;
  }
  const p = currentPlayer(req);
  return p ? playerView(p) : null;
});

route('POST', '/api/spin', async (req, _p, body) => {
  const p = requirePlayer(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Apuesta inválida');
  const g = games.get(String(body.gameId));
  if (!g) fail(404, 'Juego no encontrado');
  const recorded = g.def.recordedRace;
  const roulette = g.def.engine === 'roulette';
  if (g.def.engine === 'race' && !recorded) fail(400, 'Elige un caballo desde el hipódromo');
  const s = store.gameSettings(g.def.id);
  let stakes, input, requestId, previous, bet;
  if (roulette || recorded) {
    requestId = body.requestId;
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) fail(400, 'Identificador de giro inválido');
    previous = store.roundRequests.get(`${p.id}:${requestId}`);
    if (previous && previous.gameId !== g.def.id) fail(409, 'El identificador ya corresponde a otro giro');
  }
  if (roulette) {
    const version = previous ? gameForHash(previous.gameId, previous.cfg) : g;
    if (!version) fail(500, 'No se pudo recuperar la versión de la ronda');
    try { stakes = normalizeRouletteBets(version.math, body.bets); }
    catch (err) { fail(400, err.message); }
    if (previous) {
      if (canonical(previous.stakes) !== canonical(stakes)) fail(409, 'El identificador ya corresponde a otra apuesta');
      const r = replay(previous);
      if (!r.ok) fail(500, 'No se pudo recuperar la ronda');
      return spinView(previous, r.result);
    }
    bet = stakes.reduce((total, stake) => total + stake.units, 0);
    if (bet < toUnits(s.minBet)) fail(400, 'El total es menor que la apuesta mínima');
  } else {
    const betC = Number(body.bet);
    if (recorded) {
      const horseId = body.horseId;
      if (!Number.isInteger(horseId) || horseId < 1 || horseId > 8) fail(400, 'Caballo inválido');
      input = { horseId };
      if (previous) {
        if (previous.input.horseId !== horseId || toCredits(previous.bet) !== betC) fail(409, 'El identificador ya corresponde a otra apuesta');
        const receipt = replay(previous);
        if (!receipt.ok) fail(500, 'No se pudo recuperar la carrera');
        return { ...spinView(previous, receipt.result), balance: toCredits(store.balance(p.id)) };
      }
      fail(400, 'Coloca las fichas en el tablero de Recta Final');
    }
    if (!BETS.includes(betC) || betC < s.minBet || betC > s.maxBet) fail(400, 'Apuesta no permitida');
    bet = toUnits(betC);
  }
  if (!s.enabled) fail(403, 'Juego deshabilitado');
  requireTerminalGame(p.terminalId, g.def.id);
  const before = store.availableBalance(p.id);
  if (before < bet) fail(402, 'Saldo insuficiente');
  if (stakes && !Number.isSafeInteger(before - bet + bet * g.par.maxWin)) {
    fail(400, 'El importe supera la precisión admitida para liquidar la ronda');
  }

  const seed = newSeed();
  const { result, win } = settleRound(g, new Drbg(seed), bet, stakes ?? input);
  if (!Number.isSafeInteger(store.balance(p.id) - bet + win)) fail(400, 'El saldo supera la precisión admitida para liquidar la ronda');
  const rh = sha256(canonical(result));
  const feat = result.free ? 'free' : result.feature ? result.feature.type : undefined;
  const roundId = 'R' + Date.now().toString(36).toUpperCase() + randomId(3).toUpperCase();
  const e = store.append({
    type: 'round', roundId, ...roundAccount(p), gameId: g.def.id, cfg: g.configHash,
    bet, win, bal: store.balance(p.id) - bet + win, seed, rh, feat, stakes, input, requestId, number: result.number,
  });
  return spinView(e, result);
});

function raceReceipt(e) {
  const g = gameForHash(e.gameId, e.cfg);
  return { roundId: e.roundId, configHash: e.cfg, seed: e.seed, resultHash: e.rh, bet: toCredits(e.bet), win: toCredits(e.win), balance: toCredits(store.balance(e.playerId)), result: g.play(new Drbg(e.seed), e.input) };
}

route('GET', '/api/racing/card', (req) => {
  if (terminals.device(req) || req.headers['x-play-session']) {
    const p = requirePlayer(req);
    requireTerminalGame(p.terminalId, RACING_ID);
  }
  if (!raceCardLimit.allow(ip(req))) fail(429, 'Espera un momento antes de pedir otro programa');
  const g = games.get(RACING_ID), s = store.gameSettings(RACING_ID);
  if (!s.enabled) fail(403, 'Hipódromo deshabilitado');
  const payload = { offerSeed: newSeed(), expiresAt: Date.now() + 300000, cfg: g.configHash };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const token = data + '.' + crypto.createHmac('sha256', offerSecret).update(data).digest('hex');
  return { token, expiresAt: payload.expiresAt, configHash: g.configHash, ...raceCard(g.def, payload.offerSeed), bets: BETS.filter(b => b >= s.minBet && b <= s.maxBet) };
});

route('POST', '/api/racing/bet', (req, _params, body) => {
  const p = requirePlayer(req);
  const token = body.token;
  if (typeof token !== 'string' || token.length > 2048) fail(400, 'Programa inválido');
  const offerId = sha256(token);
  const betC = Number(body.bet), horseId = Number(body.horseId);
  const betType = body.betType === undefined ? 'win' : body.betType;
  if (typeof betType !== 'string' || !Object.hasOwn(RACING_PLACES, betType)) fail(400, 'Tipo de apuesta inválido');
  const previous = store.raceOffers.get(`${p.id}|${offerId}`);
  if (previous) {
    if (betC !== toCredits(previous.bet) || horseId !== previous.input.horseId || betType !== (previous.input.betType ?? 'win')) fail(409, 'Este programa ya tiene una apuesta registrada');
    return raceReceipt(previous);
  }
  requireTerminalGame(p.terminalId, RACING_ID);
  const [data, signature, extra] = token.split('.');
  const expected = crypto.createHmac('sha256', offerSecret).update(data).digest('hex');
  if (extra || !signature || !/^[a-f0-9]{64}$/.test(signature) || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) fail(409, 'El programa venció. Actualiza la carrera');
  let offer;
  try { offer = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')); } catch { fail(400, 'Programa inválido'); }
  const g = games.get(RACING_ID), s = store.gameSettings(RACING_ID);
  if (offer.expiresAt < Date.now() || offer.cfg !== g.configHash) fail(409, 'El programa venció. Actualiza la carrera');
  if (!s.enabled) fail(403, 'Hipódromo deshabilitado');
  if (typeof body.horseId !== 'number' || !Number.isInteger(horseId) || !g.def.model.horses.some(h => h.id === horseId)) fail(400, 'Caballo inválido');
  if (typeof body.bet !== 'number' || !BETS.includes(betC) || betC < s.minBet || betC > s.maxBet) fail(400, 'Apuesta no permitida');
  const bet = toUnits(betC), before = store.balance(p.id);
  if (store.availableBalance(p.id) < bet) fail(402, 'Saldo insuficiente');
  const seed = newSeed(), input = { offerSeed: offer.offerSeed, offerId, horseId, betType };
  const result = g.play(new Drbg(seed), input);
  const win = Math.floor(result.win * bet + 1e-6);
  if (!Number.isSafeInteger(before - bet + win)) fail(400, 'El saldo supera la precisión admitida para liquidar la ronda');
  const e = store.append({ type: 'round', roundId: 'H' + Date.now().toString(36).toUpperCase() + randomId(3).toUpperCase(), ...roundAccount(p), gameId: RACING_ID, cfg: g.configHash, bet, win, bal: before - bet + win, seed, input, rh: sha256(canonical(result)) });
  return raceReceipt(e);
});

route('GET', '/api/racing/rounds/:id', (req, { id }) => {
  const p = requirePlayer(req), e = store.rounds.get(id);
  if (!e || e.playerId !== p.id || e.gameId !== RACING_ID) fail(404, 'Carrera no encontrada');
  return raceReceipt(e);
});

route('GET', '/api/history', (req) => {
  const p = requirePlayer(req);
  const url = new URL(req.url, 'http://x');
  const gameId = url.searchParams.get('game');
  const out = [];
  const entries = store.ledger.entries;
  for (let i = entries.length - 1; i >= 0 && out.length < 50; i--) {
    const e = entries[i];
    if (e.type === 'round' && e.playerId === p.id && (!gameId || e.gameId === gameId)) out.push(roundView(e));
  }
  return out;
});

route('GET', '/api/rounds/:id/verify', (req, { id }) => {
  const p = requirePlayer(req);
  const e = store.rounds.get(id);
  if (!e || e.playerId !== p.id) fail(404, 'Ronda no encontrada');
  const r = replay(e);
  return { round: roundView(e), ok: r.ok, reason: r.reason, resultHash: r.resultHash, recordedHash: r.recordedHash, result: r.result };
});

// ───────────── API de administración ─────────────
function loginAdmin(req, _p, body, res) {
  if (terminals.device(req)) fail(403, 'El panel de la agencia se abre fuera del modo terminal');
  if (!loginLimit.allow('admin|' + ip(req))) fail(429, 'Demasiados intentos, espera unos minutos');
  const username = String(body.username || '').trim().toLowerCase();
  const a = Object.hasOwn(store.state.admins, username) && store.state.admins[username];
  if (!a || a.active === false || !checkPassword(String(body.password || ''), a)) fail(401, 'Credenciales incorrectas');
  sessionCookies.start(req, res, 'asid', panelSubject(a));
  adminLog(a, 'login', ip(req));
  return { username: a.username, role: a.role };
}
route('POST', '/admin/api/login', loginAdmin);
route('POST', '/api/auth/login', loginAdmin);

route('POST', '/admin/api/logout', (req, _p, _b, res) => {
  sessionCookies.end(req, res, 'asid');
  return { ok: true };
});

route('GET', '/admin/api/me', (req) => {
  const a = currentAdmin(req);
  return a ? { username: a.username, role: a.role, site: SITE_NAME } : null;
});

route('POST', '/admin/api/password', (req, _p, body, res) => {
  const a = requirePanel(req);
  if (!checkPassword(String(body.current || ''), a)) fail(400, 'La contraseña actual no es correcta');
  const pw = String(body.next || '');
  if (pw.length < 10 || pw.length > 128) fail(400, 'Usa entre 10 y 128 caracteres');
  const previous = { ...a };
  Object.assign(a, hashPassword(pw));
  if (isCashier(a)) a.sessionVersion = randomId();
  try { store.save(); } catch (err) { Object.assign(a, previous); throw err; }
  if (isCashier(a)) sessionCookies.start(req, res, 'asid', panelSubject(a));
  adminLog(a, 'password_change', a.username);
  return { ok: true };
});

const meterView = (m) => ({ rounds: m.rounds, coinIn: toCredits(m.coinIn), coinOut: toCredits(m.coinOut), ggr: toCredits(m.coinIn - m.coinOut), rtp: m.coinIn ? (m.coinOut / m.coinIn) * 100 : null, hitRate: m.rounds ? (m.hits / m.rounds) * 100 : null, features: m.features, maxWin: toCredits(m.maxWin), lastAt: m.lastAt });

route('GET', '/admin/api/dashboard', (req) => {
  const a = requireAdmin(req);
  const meters = isOwner(a) ? store.meters : store.agencyMeters.get(agencyId(a)) ?? newMeters();
  const devices = Object.values(store.state.terminals).filter((t) => visibleTo(a, t));
  const occupied = devices.filter((t) => store.currentPlays.has(t.id));
  const today = new Date().toISOString().slice(0, 10);
  let liability = 0;
  for (const t of occupied) liability += store.balance(store.currentPlays.get(t.id));
  for (const p of store.playSessions.values()) {
    if (p.status === 'pending' && visibleTo(a, p)) liability += p.payout;
  }
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10);
    const m = meters.days[d];
    days.push({ day: d, ...(m ? meterView(m) : meterView({ rounds: 0, coinIn: 0, coinOut: 0, hits: 0, features: 0, maxWin: 0 })) });
  }
  const perGame = CATALOG.map((d) => {
    const m = meters.games[d.id];
    const par = readPar(d.id);
    return { id: d.id, name: d.name, enabled: store.gameSettings(d.id).enabled, theoreticalRtp: games.get(d.id).par?.rtp ?? par?.rtp ?? d.targetRtp, real: m ? meterView(m.real) : null, demo: m ? meterView(m.demo) : null };
  });
  const recent = [];
  for (let i = store.ledger.entries.length - 1; i >= 0 && recent.length < 12; i--) {
    const e = store.ledger.entries[i];
    if (e.type === 'round' && visibleTo(a, e)) recent.push(roundView(e));
  }
  return {
    real: meterView(meters.real),
    demo: isOwner(a) ? meterView(meters.demo) : null,
    today: meters.days[today] ? meterView(meters.days[today]) : null,
    terminals: { total: devices.length, occupied: occupied.length },
    liability: toCredits(liability),
    ledger: isOwner(a) ? { entries: store.ledger.seq, head: store.ledger.lastHash } : null,
    days, perGame, recent,
  };
});

route('GET', '/admin/api/rounds', (req) => {
  const a = requireAdmin(req);
  const url = new URL(req.url, 'http://x');
  const player = url.searchParams.get('player');
  const game = url.searchParams.get('game');
  const q = (url.searchParams.get('q') || '').trim();
  const demo = url.searchParams.get('demo');
  const minWin = Number(url.searchParams.get('minWin') || 0);
  const limit = Math.min(500, Number(url.searchParams.get('limit') || 100));
  const out = [];
  const E = store.ledger.entries;
  for (let i = E.length - 1; i >= 0 && out.length < limit; i--) {
    const e = E[i];
    if (e.type !== 'round' || !visibleTo(a, e)) continue;
    if (player && e.playerId !== player) continue;
    if (game && e.gameId !== game) continue;
    if (demo === '0' && e.demo) continue;
    if (demo === '1' && !e.demo) continue;
    if (minWin && e.win < toUnits(minWin)) continue;
    if (q && ![e.roundId, e.playerId, roundName(e)].some((v) => v?.toLowerCase().includes(q.toLowerCase()))) continue;
    out.push(roundView(e));
  }
  return out;
});

route('GET', '/admin/api/rounds/:id', (req, { id }) => {
  const a = requireAdmin(req);
  const e = store.rounds.get(id);
  if (!e || !visibleTo(a, e)) fail(404, 'Ronda no encontrada');
  const g = games.get(e.gameId);
  return { round: roundView(e), replay: replay(e), game: g ? { name: g.def.name, symbols: g.def.symbols, cols: g.def.cols, rows: g.def.rows } : null };
});

route('GET', '/admin/api/games', (req) => {
  requireAdmin(req);
  return CATALOG.map((d) => {
    const g = games.get(d.id);
    const s = store.gameSettings(d.id);
    const par = readPar(d.id);
    return {
      id: d.id, name: d.name, engine: d.engine, tag: d.tag, theme: d.theme, ...s, maxBet: d.engine === 'roulette' ? null : s.maxBet,
      configHash: g.configHash, scale: g.scale, targetRtp: g.par?.rtp ?? d.targetRtp, maxWin: g.par?.maxWin ?? d.maxWin,
      par: g.par ? { exact: true, rtp: g.par.rtp, maxRtp: g.par.maxRtp, matches: true } : par ? { rtp: par.rtp, ci95: par.ci95, hitRate: par.hitRate, featureEvery: par.featureEvery, volatility: par.volatility, spins: par.spins, generatedAt: par.generatedAt, matches: par.configHash === g.configHash } : null,
      cover: d.cover ?? Object.values(d.symbols).filter((x) => x.t !== 'blank').slice(0, 3).map((x) => x.g),
    };
  });
});

route('POST', '/admin/api/games/:id', async (req, { id }, body) => {
  const a = requireOwner(req);
  if (!games.has(id)) fail(404, 'Juego no encontrado');
  const s = store.gameSettings(id);
  const before = { ...s };
  const next = { ...s };
  const isRoulette = games.get(id).def.engine === 'roulette';
  if (body.enabled !== undefined) next.enabled = !!body.enabled;
  if (body.minBet !== undefined) { if (!BETS.includes(Number(body.minBet))) fail(400, 'Apuesta mínima inválida'); next.minBet = Number(body.minBet); }
  if (body.maxBet !== undefined) {
    if (isRoulette) fail(400, 'El máximo de la ruleta corresponde al saldo disponible');
    if (!BETS.includes(Number(body.maxBet))) fail(400, 'Apuesta máxima inválida');
    next.maxBet = Number(body.maxBet);
  }
  if (!isRoulette && next.minBet > next.maxBet) fail(400, 'La mínima no puede superar la máxima');
  Object.assign(s, next);
  store.save();
  adminLog(a, 'game_settings', id, { before, after: { ...s } });
  return isRoulette ? { ...s, maxBet: null } : s;
});

route('GET', '/admin/api/par/:id', (req, { id }) => {
  requireAdmin(req);
  const g = games.get(id);
  if (g?.par) return { ...g.par, exact: true, name: g.def.name, configHash: g.configHash, matches: true, boost: g.math.boost };
  const par = readPar(id);
  if (!par) fail(404, 'Sin hoja PAR. Ejecuta: npm run sim');
  return { ...par, currentConfigHash: g?.configHash, matches: par.configHash === g?.configHash, bets: BETS };
});

route('GET', '/admin/api/ledger', (req) => {
  const a = requireAdmin(req);
  const url = new URL(req.url, 'http://x');
  const type = url.searchParams.get('type');
  const limit = Math.min(500, Number(url.searchParams.get('limit') || 100));
  const out = [];
  const E = store.ledger.entries;
  for (let i = E.length - 1; i >= 0 && out.length < limit; i--) {
    const { pinHash, ...e } = E[i];
    if (!visibleTo(a, e)) continue;
    if (type && e.type !== type) continue;
    if (!type && e.type === 'round') continue; // por defecto: todo menos rondas
    out.push({ ...e, username: e.playerId ? roundName(e) : undefined, amount: e.amount !== undefined ? toCredits(e.amount) : undefined, bet: e.bet !== undefined ? toCredits(e.bet) : undefined, win: e.win !== undefined ? toCredits(e.win) : undefined, bal: e.bal !== undefined ? toCredits(e.bal) : undefined });
  }
  return out;
});

route('GET', '/admin/api/ledger/verify', (req) => {
  const a = requireOwner(req);
  const r = store.ledger.verify();
  // Además reproducimos las últimas 200 rondas desde su semilla.
  let replayed = 0, mismatches = [];
  const E = store.ledger.entries;
  for (let i = E.length - 1; i >= 0 && replayed < 200; i--) {
    if (E[i].type !== 'round') continue;
    replayed++;
    if (!replay(E[i]).ok) mismatches.push(E[i].roundId);
  }
  adminLog(a, 'ledger_verify', 'ledger', { ok: r.ok, count: r.count, replayed, mismatches: mismatches.length });
  return { ...r, replayed, mismatches };
});

route('GET', '/admin/api/ledger/export', (req, _p, _b, res) => {
  const a = requireOwner(req);
  adminLog(a, 'ledger_export', 'ledger', { entries: store.ledger.seq });
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Content-Disposition': `attachment; filename="ledger-${new Date().toISOString().slice(0, 10)}.jsonl"`, 'Cache-Control': 'no-store' });
  fs.createReadStream(store.ledger.file).pipe(res);
  return undefined;
});

// ───────────── Estáticos ─────────────
const migratedSlotPages = new Map([
  ['samurai-viento', 'samurai.html'],
  ['faraon-dorado', 'pharaoh.html'],
  ['fiesta-dulce', 'sweet.html'],
  ['el-ultimo-atraco', 'el-ultimo-atraco.html'],
  ['cafe-de-altura', 'cafe-de-altura.html'],
  ['gasolinera-66', 'gasolinera-66.html'],
  ['jukebox-de-medianoche', 'jukebox-de-medianoche.html'],
  ['forja-de-titanio', 'forja-de-titanio.html'],
  ['relojeria-secreta', 'relojeria-secreta.html'],
  ['arcade-de-bolsillo', 'arcade-de-bolsillo.html'],
  ['estacion-aurora', 'estacion-aurora.html'],
  ['expreso-polar', 'expreso-polar.html'],
  ['mision-titan', 'mision-titan.html'],
  ['ciudad-de-vapor', 'ciudad-de-vapor.html'],
  ['el-palacio-de-cristal', 'el-palacio-de-cristal.html'],
  ['volcan-de-obsidiana', 'volcan-de-obsidiana.html'],
  ['biblioteca-de-los-mapas-imposibles', 'biblioteca-de-los-mapas-imposibles.html'],
  ['bosque-bioluminiscente', 'bosque-bioluminiscente.html'],
  ['caravana-de-las-dunas', 'caravana-de-las-dunas.html'],
  ['cumbre-de-los-condores', 'cumbre-de-los-condores.html'],
  ['meteoritos-del-canon', 'meteoritos-del-canon.html'],
  ['la-opera-de-las-sombras', 'la-opera-de-las-sombras.html'],
  ['la-mansion-de-los-espejos', 'la-mansion-de-los-espejos.html'],
  ['carnaval-de-barranquilla', 'carnaval-de-barranquilla.html'],
  ['arepas-de-madrugada', 'arepas-de-madrugada.html'],
  ['cosecha-de-cacao', 'cosecha-de-cacao.html'],
  ['vinilos-del-barrio', 'vinilos-del-barrio.html'],
  ['taller-de-vidrio', 'taller-de-vidrio.html'],
  ['dinosaurios-de-bolsillo', 'dinosaurios-de-bolsillo.html'],
  ['mercado-de-los-alquimistas', 'mercado-de-los-alquimistas.html'],
  ['rescate-en-marte', 'rescate-en-marte.html'],
  ['gran-premio-de-karts', 'gran-premio-de-karts.html'],
  ['la-noche-de-los-faros', 'la-noche-de-los-faros.html'],
  ['siete-de-medianoche', 'siete-de-medianoche.html'],
  ['la-ultima-mano', 'la-ultima-mano.html'],
  ['veintiuno-de-oro', 'veintiuno-de-oro.html'],
  ['bingo-de-la-verbena', 'bingo-de-la-verbena.html'],
  ['la-baraja-de-la-suerte', 'la-baraja-de-la-suerte.html'],
  ['raspa-y-brilla', 'raspa-y-brilla.html'],
  ['salon-de-acero', 'salon-de-acero.html'],
  ['cara-de-plata', 'cara-de-plata.html'],
  ['keno-estelar', 'keno-estelar.html'],
  ['nueve-en-el-salon', 'nueve-en-el-salon.html'],
]);
const gamePages = new Map([
  ['club-frutal', 'club-frutal.html'],
  ['koi-dorado', 'koi.html'],
  ['frutas-neon', 'neon.html'],
  ['dragon-jade', 'dragon.html'],
  ['noche-catrinas', 'catrina.html'],
  ['oceano-perlas', 'ocean.html'],
  ['templo-jaguar', 'jaguar.html'],
  ...migratedSlotPages,
  ['panda-zen', 'panda.html'],
  ['fortunazoo', 'zoo.html'],
  [RACING_ID, 'racing.html'],
  [RECTA_FINAL_ID, 'recta-final.html'],
]);
const gameIdsByFile = new Map(Array.from(gamePages, ([id, file]) => [file, id]));
let vite;

async function serveStatic(req, res, pathname) {
  pathname = decodeURIComponent(pathname);
  if (pathname === '/club-frutal.html') {
    res.writeHead(302, { Location: '/play/club-frutal', 'Cache-Control': 'no-store' }).end();
    return;
  }
  const d = terminals.device(req);
  const adminPage = /^\/admin(?:\/index\.html|\/)?$/.test(pathname);
  const gameId = pathname.match(/^\/play\/([\w-]+)\/?$/)?.[1];
  if (d && (pathname === '/' || pathname === '/index.html' || adminPage || (/^\/play(?:\/|\.html)/.test(pathname) && !terminals.player(d)))) {
    res.writeHead(302, { Location: '/terminal', 'Cache-Control': 'no-store' }).end();
    return;
  }
  let file;
  if (pathname === '/' || pathname === '/terminal' || pathname === '/terminal/') file = 'index.html';
  else if (gameId) file = gamePages.get(gameId) ?? (games.get(gameId)?.def.engine === 'roulette' ? 'roulette.html' : 'play.html');
  else if (pathname === '/admin' || pathname === '/admin/') file = 'admin/index.html';
  else file = pathname.replace(/^\/+/, '');
  if (d && file.endsWith('.html') && file !== 'index.html' && !terminals.player(d)) {
    res.writeHead(302, { Location: '/terminal', 'Cache-Control': 'no-store' }).end();
    return;
  }
  const full = path.resolve(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Prohibido');
  const requestedGame = gameId ?? gameIdsByFile.get(path.relative(PUBLIC_DIR, full).toLowerCase());
  if (d && requestedGame && !terminals.allowsGame(d.terminalId, requestedGame)) {
    res.writeHead(302, { Location: '/terminal', 'Cache-Control': 'no-store' }).end();
    return;
  }
  if (!gameId && migratedSlotPages.has(requestedGame)) {
    res.writeHead(302, { Location: `/play/${requestedGame}`, 'Cache-Control': 'no-store' }).end();
    return;
  }
  const extension = path.extname(full);
  if (vite && (extension === '.js' || extension === '.css' || /^\/@(?:vite|fs|id)\//.test(pathname))) {
    return vite.middlewares(req, res, (err) => {
      if (err) return handleError(res, err);
      send(res, 404, 'No encontrado');
    });
  }
  const stats = await fs.promises.stat(full).catch(() => null);
  if (!stats?.isFile()) return send(res, 404, 'No encontrado');
  const headers = {
    'Content-Type': MIME[extension] || 'application/octet-stream',
    'Cache-Control': d && extension === '.html' ? 'no-store' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  if (vite && extension === '.html') {
    const pageUrl = '/' + path.relative(PUBLIC_DIR, full).split(path.sep).join('/');
    const html = await fs.promises.readFile(full, 'utf8');
    return send(res, 200, await vite.transformIndexHtml(pageUrl, html, req.url), headers);
  }
  let status = 200;
  let range;
  headers['Content-Length'] = stats.size;
  if (extension === '.mp4') {
    headers['Accept-Ranges'] = 'bytes';
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      const start = match?.[1] ? Number(match[1]) : Math.max(0, stats.size - Number(match?.[2]));
      const end = match?.[1] && match[2] ? Math.min(Number(match[2]), stats.size - 1) : stats.size - 1;
      if (!match || (!match[1] && !match[2]) || start > end) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stats.size}`, 'Content-Length': 0 }).end();
        return;
      }
      status = 206;
      range = { start, end };
      headers['Content-Range'] = `bytes ${start}-${end}/${stats.size}`;
      headers['Content-Length'] = end - start + 1;
    }
  }
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(full, range);
  res.on('close', () => stream.destroy());
  stream.on('error', (err) => res.destroy(err)).pipe(res);
}

function handleError(res, err) {
  if (err instanceof HttpError) return send(res, err.status, { error: err.message });
  console.error(err);
  if (res.headersSent) return res.destroy(err);
  send(res, 500, { error: 'Error interno' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  try {
    if (pathname.startsWith('/api/') || pathname.startsWith('/admin/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const body = await readJson(req);
        recta.settleDue();
        const out = await r.handler(req, params, body, res);
        if (out !== undefined && !res.headersSent) send(res, 200, out ?? null);
        else if (out === undefined && !res.headersSent) send(res, 200, null);
        return;
      }
      return send(res, 404, { error: 'Ruta no encontrada' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido');
    await serveStatic(req, res, pathname);
  } catch (err) {
    handleError(res, err);
  }
});

if (mode === '--dev') {
  const { createServer } = await import('vite');
  vite = await createServer({
    configFile: path.join(ROOT, 'vite.config.js'),
    // Keep Node's watcher from restarting the server when Vite removes its temporary config bundle.
    configLoader: 'native',
    server: { middlewareMode: true, ws: { server } },
  });
}

server.listen(PORT, () => {
  const currencyTimer = currency.start();
  const rectaTimer = setInterval(() => {
    try { recta.settleDue(); } catch (error) { console.error(error); }
  }, 1000);
  server.once('close', () => {
    clearInterval(currencyTimer);
    clearInterval(rectaTimer);
  });
  console.log(`${SITE_NAME} en http://localhost:${PORT}`);
  console.log(`  Panel:   http://localhost:${PORT}/admin`);
  console.log(`  Libro:   ${store.ledger.seq} asientos · cabeza ${store.ledger.lastHash.slice(0, 16)}…`);
});

export { UNIT };
