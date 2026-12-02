import crypto from 'node:crypto';
import fs from 'node:fs';
import { sha256 } from './util.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function checkPassword(password, rec) {
  if (!rec?.salt || !rec?.hash) return false;
  const a = crypto.scryptSync(password, rec.salt, 64);
  const b = Buffer.from(rec.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const sessionAge = Object.freeze({ sid: 12 * 3600, asid: 4 * 3600, tsid: 30 * 86400 });
const sessionKey = (kind, token) => sha256(`${kind}:${token}`);

/** Guarda los accesos de una instancia sin almacenar los tokens de las cookies. */
export class Sessions {
  #file;
  #entries;

  constructor(file) {
    this.#file = file;
    const entries = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    const now = Date.now();
    this.#entries = new Map(entries.filter(([, entry]) => entry.exp > now));
  }

  #save(next) {
    const now = Date.now();
    for (const [key, entry] of next) {
      if (entry.exp <= now) next.delete(key);
    }
    const temp = this.#file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify([...next]), { mode: 0o600, flush: true });
    fs.renameSync(temp, this.#file);
    this.#entries = next;
  }

  create(kind, subject, { revoke = [], replaceSubject = false } = {}) {
    const next = new Map(this.#entries);
    for (const [name, token] of revoke) next.delete(sessionKey(name, token));
    if (replaceSubject) {
      for (const [key, entry] of next) {
        if (entry.kind === kind && entry.subject === subject) next.delete(key);
      }
    }
    const token = crypto.randomBytes(32).toString('base64url');
    next.set(sessionKey(kind, token), { kind, subject, exp: Date.now() + sessionAge[kind] * 1000 });
    this.#save(next);
    return token;
  }

  get(kind, token) {
    if (!token) return null;
    const key = sessionKey(kind, token);
    const entry = this.#entries.get(key);
    if (entry && entry.exp > Date.now()) return entry;
    this.#entries.delete(key);
    return null;
  }

  destroy(kind, token) {
    if (!token) return;
    const key = sessionKey(kind, token);
    if (!this.#entries.has(key)) return;
    const next = new Map(this.#entries);
    next.delete(key);
    this.#save(next);
  }
}

/** Limitador simple por clave (IP + ruta). */
export class RateLimit {
  constructor(max, windowMs) { this.max = max; this.win = windowMs; this.hits = new Map(); }
  allow(key) {
    const now = Date.now();
    const h = this.hits.get(key);
    if (!h || h.reset < now) { this.hits.set(key, { n: 1, reset: now + this.win }); return true; }
    h.n++;
    return h.n <= this.max;
  }
  reset(key) { this.hits.delete(key); }
}
