import { payoutCents, visibleTo } from './terminals.js';
import { UNIT } from './util.js';

const timeZone = 'America/Caracas';
const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone });
const dayMs = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);
const unitsPerCent = UNIT / 100;

function reportPeriod(query, today, fail) {
  const period = query.get('period') ?? 'daily';
  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') || value < '0001-01-01' || value > today) {
      fail(400, 'Selecciona una fecha válida hasta hoy.');
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime()) || isoDay(parsed) !== value) fail(400, 'Selecciona una fecha válida hasta hoy.');
    return parsed;
  }

  if (period === 'custom') {
    const from = isoDay(date(query.get('from')));
    const to = isoDay(date(query.get('to')));
    if (from > to) fail(400, 'La fecha inicial debe ser igual o anterior a la fecha final.');
    return { period, from, to };
  }
  if (!['daily', 'weekly', 'previous-week', 'last-seven-days', 'monthly'].includes(period)) {
    fail(400, 'Selecciona un período válido.');
  }
  const anchor = date(query.get('date') ?? today);
  const from = new Date(anchor);
  const to = new Date(anchor);
  if (period === 'weekly' || period === 'previous-week') {
    const daysSinceMonday = (anchor.getUTCDay() + 6) % 7;
    from.setUTCDate(anchor.getUTCDate() - daysSinceMonday - (period === 'previous-week' ? 7 : 0));
    to.setTime(from.getTime() + 6 * dayMs);
  } else if (period === 'last-seven-days') {
    from.setUTCDate(anchor.getUTCDate() - 6);
  } else if (period === 'monthly') {
    from.setUTCDate(1);
    to.setUTCMonth(to.getUTCMonth() + 1, 0);
  }
  return { period, from: isoDay(from), to: isoDay(to) > today ? today : isoDay(to) };
}

const metrics = () => ({
  receivedVES: 0, receivedUSD: 0, receivedEquivalent: 0,
  withdrawnCents: 0, recharges: 0, withdrawals: 0,
  wageredUnits: 0, prizeUnits: 0, rounds: 0,
});

function totals(values) {
  return {
    ...values,
    movedCents: values.receivedEquivalent + values.withdrawnCents,
    balanceCents: values.receivedEquivalent - values.withdrawnCents,
    ggrUnits: values.wageredUnits - values.prizeUnits,
  };
}

function summarize(entries, admin, { from, to }) {
  const days = new Map();
  const pending = new Map();
  let balanceUnits = 0;
  let pendingUnits = 0;

  for (const entry of entries) {
    const { type, playerId, amount } = entry;
    if (!['play_open', 'play_cashout', 'play_resume', 'play_paid', 'round'].includes(type)
      || entry.demo || !visibleTo(admin, entry)) continue;
    const day = localDay.format(new Date(entry.ts));
    if (day > to) continue;
    const inPeriod = day >= from;
    let values = inPeriod ? days.get(day) : null;
    if (!values && inPeriod && ['play_open', 'play_paid', 'round'].includes(type)) {
      values = metrics();
      days.set(day, values);
    }

    if (type === 'play_open') {
      balanceUnits += amount;
      if (!inPeriod) continue;
      const creditCents = Math.round(amount / unitsPerCent);
      const { currency, amountCents } = entry.payment ?? { currency: 'VES', amountCents: creditCents };
      values[currency === 'USD' ? 'receivedUSD' : 'receivedVES'] += amountCents;
      values.receivedEquivalent += currency === 'USD' ? creditCents : amountCents;
      values.recharges++;
    } else if (type === 'round') {
      if (entry.terminalId) balanceUnits += entry.win - entry.bet;
      if (!inPeriod) continue;
      values.wageredUnits += entry.bet;
      values.prizeUnits += entry.win;
      values.rounds++;
    } else if (type === 'play_cashout') {
      balanceUnits -= amount;
      if (amount > 0) {
        pending.set(playerId, amount);
        pendingUnits += amount;
      }
    } else {
      const payout = pending.get(playerId) ?? 0;
      pending.delete(playerId);
      pendingUnits -= payout;
      if (type === 'play_resume') {
        balanceUnits += amount;
      } else if (inPeriod) {
        // Los pagos anteriores a Caja llevan el importe en el asiento de retiro.
        const cents = entry.cashMovement?.amountCents ?? payoutCents({ payout });
        values.withdrawnCents += cents;
        values.withdrawals++;
      }
    }
  }

  const summary = metrics();
  for (const values of days.values()) {
    for (const key of Object.keys(summary)) summary[key] += values[key];
  }
  return {
    summary: totals(summary),
    outstanding: { balanceUnits, pendingUnits, pendingCount: pending.size },
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, values]) => ({ day, ...totals(values) })),
  };
}

export function setupReports({ store, route, fail, requireAdmin }) {
  route('GET', '/admin/api/reports', (req) => {
    const admin = requireAdmin(req);
    const query = new URL(req.url, 'http://localhost').searchParams;
    const today = localDay.format(new Date());
    const period = reportPeriod(query, today, fail);
    return { ...period, today, timeZone, ...summarize(store.ledger.entries, admin, period) };
  });
}
