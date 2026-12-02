import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setupAccounting } from '../server/accounting.js';
import { parseBcvRates } from '../server/bcv.js';
import { setupCurrency } from '../server/currency.js';
import { Store } from '../server/store.js';

test('lee las dos tasas del BCV y valida la fecha de valor', () => {
  const usd = '<div id="dolar"><span>USD</span><strong class="strong-tb">932,08640000</strong></div>';
  const eur = '<div id="euro"><span>EUR</span><strong>1.012,29243472</strong></div>';
  const day = 'Fecha Valor: <span content="2026-12-02T00:00:00-04:00">2 Diciembre</span>';
  assert.deepEqual(parseBcvRates(eur + usd + day), { date: '2026-12-02', usd: 9320864, eur: 10122924 });
  assert.throws(() => parseBcvRates(eur.replace(/<strong>.*<\/strong>/, '') + usd + day), /EUR/);
  assert.throws(() => parseBcvRates(eur + usd + day.replace('12-02', '02-30')), /fecha/);
});

test('sincroniza, conserva la tasa en una caída y aplica la configuración por agencia', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fortuna-currency-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  const routes = new Map();
  const route = (method, url, handler) => routes.set(method + ' ' + url, handler);
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const requireAdmin = ({ admin }) => admin || fail(401, 'Sesión requerida');
  let date = new Date('2026-12-02T23:00:00-04:00');
  let next = { date: '2026-12-02', usd: 9320864, eur: 10122924 };
  let calls = 0;
  const fetchRates = async () => {
    calls++;
    if (!next) throw new Error('BCV fuera de línea');
    return next;
  };
  const currency = setupCurrency({ store, route, fail, requireAdmin, fetchRates, now: () => date });
  const accounting = setupAccounting({ store, route, fail, requireAdmin, currency });
  const admin = { username: 'agencia', agencyId: 'a' };
  const other = { username: 'otra', agencyId: 'b' };
  const read = (user = admin) => routes.get('GET /admin/api/currency')({ admin: user });
  const save = (settings) => routes.get('POST /admin/api/currency')({ admin }, {}, settings);
  const refresh = () => routes.get('POST /admin/api/currency/refresh')({ admin });
  const account = routes.get('POST /admin/api/accounting/accounts')({ admin }, {}, {
    name: 'Cuenta USD', currency: 'USD', methods: ['Zelle'],
  });
  const payment = (extra) => accounting.paymentFor('a', { accountId: account.id, method: 'Zelle', amount: 2, ...extra });

  assert.throws(() => routes.get('GET /admin/api/currency')({}), { status: 401 });
  assert.equal(read().active, null);
  await Promise.all([refresh(), refresh()]);
  assert.equal(calls, 1);
  assert.equal(read().active.units, 9320864);
  assert.equal(payment({ expectedRateUnits: 9320864 }).payment.rateSource, 'bcv-usd');

  next = { date: '2026-12-03', usd: 9330000, eur: 10139999 };
  date = new Date('2026-12-02T23:30:00-04:00');
  await refresh();
  assert.equal(read().active.units, 9330000);
  const choices = { primary: 'USD', source: 'bcv-eur', effectiveOnly: true };
  assert.equal(save(choices).active.units, 10122924);
  assert.equal(read(other).settings.primary, 'VES');
  assert.throws(() => payment({ expectedRateUnits: 9330000 }), { status: 409 });
  assert.equal(payment({ rate: 1 }).payment.rateUnits, 10122924);

  date = new Date('2026-12-03T00:01:00-04:00');
  next = null;
  await refresh();
  assert.equal(read().unavailable, true);
  assert.equal(read().active.units, 10139999);
  assert.throws(() => save({ ...choices, source: 'manual', manualRate: 1.00001 }), { status: 400 });
  save({ ...choices, source: 'manual', manualRate: 900.125 });
  save({ ...choices, primary: 'VES', source: 'manual', manualRate: 900.125 });
  assert.equal(read().history.filter((row) => row.source === 'manual').length, 1);
  assert.equal(read(other).history.some((row) => row.source === 'manual'), false);
  assert.equal(payment({ expectedRateUnits: 9001250 }).payment.rateUnits, 9001250);

  const replay = new Store(dir);
  assert.equal(replay.bcvRates.size, 2);
  assert.equal(replay.currencySettings.get('a').settings.manualUnits, 9001250);
  assert.equal(replay.ledger.verify().ok, true);
});
