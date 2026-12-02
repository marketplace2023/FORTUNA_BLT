import { paymentAmounts } from '../public/js/payment-amount.js';
import { agencyId, visibleTo } from './terminals.js';
import { randomId, toCredits, toUnits } from './util.js';

const currencies = new Set(['VES', 'USD']);
const trim = (value) => typeof value === 'string' ? value.trim().normalize('NFC') : '';
const key = (value) => value.toLocaleLowerCase('es');
const pageSize = 50;

export function setupAccounting({ store, route, fail, requireAdmin, currency }) {
  const accounts = store.paymentAccounts;
  const accountsFor = (owner) => [...accounts.values()]
    .filter((account) => account.agencyId === owner && account.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  function saveAccount(admin, body, previous) {
    const owner = agencyId(admin);
    const name = trim(body.name);
    const bank = trim(body.bank);
    const currency = body.currency;
    const methods = Array.isArray(body.methods) ? body.methods.map(trim) : [];
    const active = body.active ?? previous?.active ?? true;
    if (!name || name.length > 60) fail(400, 'Introduce un nombre de cuenta de 1 a 60 caracteres.');
    if (bank.length > 60) fail(400, 'El nombre de la entidad debe tener hasta 60 caracteres.');
    if (!currencies.has(currency) || (previous && currency !== previous.currency)) {
      fail(400, 'Selecciona una moneda válida para la cuenta.');
    }
    if (typeof active !== 'boolean') fail(400, 'Selecciona un estado válido para la cuenta.');
    if (methods.length < 1 || methods.length > 12 || methods.some((method) => !method || method.length > 40 || method.includes(','))) {
      fail(400, 'Introduce entre 1 y 12 tipos de pago de hasta 40 caracteres cada uno.');
    }
    if (new Set(methods.map(key)).size !== methods.length) fail(400, 'Cada tipo de pago debe aparecer una sola vez.');
    if ([...accounts.values()].some((account) => account.agencyId === owner && account.id !== previous?.id
      && account.currency === currency && key(account.name) === key(name))) {
      fail(409, 'Ya existe una cuenta con ese nombre y moneda.');
    }
    const account = { id: previous?.id ?? 'bank_' + randomId(9), agencyId: owner, agency: admin.username, name, bank, currency, methods, active };
    store.append({
      type: 'admin', action: previous ? 'payment_account_update' : 'payment_account_create',
      target: account.id, agencyId: owner, by: admin.username, detail: { account },
    });
    return account;
  }

  route('POST', '/admin/api/accounting/accounts', (req, _params, body) => saveAccount(requireAdmin(req), body));

  route('POST', '/admin/api/accounting/accounts/:id', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const account = accounts.get(id);
    if (!account || account.agencyId !== agencyId(admin)) fail(404, 'Cuenta no encontrada.');
    return saveAccount(admin, body, account);
  });

  route('GET', '/admin/api/accounting', (req) => {
    const admin = requireAdmin(req);
    const query = new URL(req.url, 'http://localhost').searchParams;
    const accountId = query.get('account');
    const before = query.has('before') ? Number(query.get('before')) : store.ledger.seq + 1;
    if (!Number.isSafeInteger(before) || before < 1) fail(400, 'Página de cobros inválida.');
    const account = accounts.get(accountId);
    if (accountId && (!account || !visibleTo(admin, account))) fail(404, 'Cuenta no encontrada.');

    const payments = [];
    for (let i = store.rechargePayments.length - 1; i >= 0 && payments.length <= pageSize; i--) {
      const entry = store.rechargePayments[i];
      if (entry.seq >= before || !visibleTo(admin, entry) || (accountId && entry.payment.accountId !== accountId)) continue;
      payments.push({
        ...entry.payment, seq: entry.seq, ts: entry.ts, sessionId: entry.playerId, by: entry.by,
        terminal: store.state.terminals[entry.terminalId]?.name ?? entry.terminalId,
        credits: toCredits(entry.amount),
      });
    }
    const nextBefore = payments.length > pageSize ? payments[pageSize - 1].seq : null;
    return {
      primaryCurrency: currency.forAgency(agencyId(admin)).settings.primary,
      accounts: [...accounts.values()].filter((item) => visibleTo(admin, item))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
        .map((item) => ({
          ...item, editable: item.agencyId === agencyId(admin),
          receivedCents: store.paymentTotals.get(item.id) ?? 0,
        })),
      payments: payments.slice(0, pageSize),
      nextBefore,
    };
  });

  function paymentFor(owner, body) {
    const account = accounts.get(body.accountId);
    if (!account || account.agencyId !== owner || !account.active) fail(400, 'Selecciona una cuenta activa de esta agencia.');
    const method = body.method;
    if (!account.methods.includes(method)) fail(400, 'Selecciona un tipo de pago habilitado para esta cuenta.');
    const reference = trim(body.reference);
    if (reference.length > 80) fail(400, 'La referencia debe tener hasta 80 caracteres.');
    let quote = null;
    if (account.currency === 'USD') {
      const { active, configured } = currency.forAgency(owner);
      // Preserve per-payment rates for legacy callers until the agency saves its settings.
      if (configured || !Object.hasOwn(body, 'rate')) {
        if (!active) fail(409, 'No hay una tasa disponible. Revísala en Configuración → Moneda.');
        if (body.expectedRateUnits !== undefined && body.expectedRateUnits !== active.units) {
          fail(409, 'La tasa cambió. Vuelve a abrir la recarga para confirmar el nuevo importe.');
        }
        quote = active;
      }
    }
    let amounts;
    try {
      amounts = paymentAmounts(account.currency, body.amount, quote ? quote.units / 10_000 : body.rate);
    } catch (error) {
      fail(400, error.message);
    }
    return {
      amount: toUnits(amounts.creditCents / 100),
      payment: {
        accountId: account.id, accountName: account.name, currency: account.currency, method, reference,
        amountCents: amounts.amountCents, rateUnits: amounts.rateUnits,
        ...(quote && { rateSource: quote.source, rateDate: quote.date }),
      },
    };
  }

  return { accountsFor, paymentFor };
}
