import { agencyId, payoutCents } from './terminals.js';
import { isCashMethod } from '../public/js/payment-amount.js';

export function setupCashOffice({ book, store, route, fail, requireAdmin, cashDay, zero, cents, cleanText }) {
  const dayOf = (value) => cashDay.format(new Date(value));
  const today = () => dayOf(Date.now());
  const queryOf = (req) => new URL(req.url, 'http://localhost').searchParams;
  const validDay = (day) => {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(day))
      || new Date(day).toISOString().slice(0, 10) !== day || day > today()) fail(400, 'Selecciona una fecha válida hasta hoy.');
    return day;
  };
  const requiredText = (value, label, max = 120) => {
    const result = cleanText(value);
    if (!result || result.length > max) fail(400, `Indica ${label} en hasta ${max} caracteres.`);
    return result;
  };
  const noteFor = (value, difference) => {
    const note = cleanText(value);
    if (note.length > 180 || (difference && !note)) fail(400, 'Explica la diferencia en hasta 180 caracteres.');
    return note;
  };
  const transferView = (transfer) => ({ ...transfer, drawerName: book.drawers.get(book.shifts.get(transfer.shiftId).drawerId).name });

  function paymentGroups(owner) {
    const groups = new Map();
    for (const entry of store.rechargePayments) {
      if (entry.agencyId !== owner || isCashMethod(entry.payment.method)) continue;
      const { accountId, accountName, currency, method, amountCents, reference } = entry.payment;
      const day = dayOf(entry.ts);
      const key = JSON.stringify([owner, day, accountId, currency, method]);
      const id = Buffer.from(key).toString('base64url');
      let group = groups.get(id);
      if (!group) {
        group = { id, day, accountName, currency, method, expectedCents: 0, payments: [] };
        groups.set(id, group);
      }
      group.payments.push({ seq: entry.seq, ts: entry.ts, shiftId: entry.shiftId, amountCents, reference });
      group.expectedCents += amountCents;
      group.revision = entry.seq;
    }
    for (const group of groups.values()) {
      const record = book.reconciliations.get(group.id);
      const current = record?.revision === group.revision;
      group.status = current ? record.data.differenceCents ? 'difference' : 'matched' : 'pending';
      if (record) {
        group.reconciliation = { ...record.data, by: record.by, ts: record.ts, seq: record.seq,
          stale: !current, expectedCents: record.expectedCents };
      }
    }
    return groups;
  }

  route('GET', '/admin/api/cash/office', (req) => {
    const owner = agencyId(requireAdmin(req));
    const query = queryOf(req);
    const currentDay = today();
    const day = validDay(query.get('day') ?? currentDay);
    const closed = [];
    const open = [];
    const shortages = zero();
    const surpluses = zero();
    const openingShortages = zero();
    const openingSurpluses = zero();
    for (const shift of book.shifts.values()) {
      if (shift.agencyId !== owner) continue;
      if (shift.handover && dayOf(shift.openedAt) === day) {
        for (const [currency, delta] of Object.entries(shift.handover.difference)) {
          if (delta < 0) openingShortages[currency] -= delta;
          else openingSurpluses[currency] += delta;
        }
      }
      if (!shift.closing) open.push(book.view(shift));
      else if (dayOf(shift.closing.ts) === day) {
        closed.push(book.view(shift));
        for (const [currency, delta] of Object.entries(shift.closing.difference)) {
          if (delta < 0) shortages[currency] -= delta;
          else surpluses[currency] += delta;
        }
      }
    }
    const pendingReceipt = zero();
    const pendingDeposit = zero();
    const transfers = [];
    for (const transfer of book.transfers.values()) {
      if (transfer.agencyId !== owner) continue;
      if (!transfer.receipt) pendingReceipt[transfer.currency] += transfer.amountCents;
      else if (!transfer.depositClosed) pendingDeposit[transfer.currency] += transfer.receipt.amountCents - (transfer.depositedCents ?? 0);
      if (dayOf(transfer.ts) === day || (transfer.receipt && dayOf(transfer.receipt.ts) === day)
        || transfer.deposits?.some((deposit) => deposit.day === day)
        || (currentDay === day && !transfer.depositClosed && transfer.receipt?.amountCents !== 0)) {
        transfers.push(transferView(transfer));
      }
    }
    const pendingElectronic = zero();
    const reconciliations = [];
    for (const { payments, ...group } of paymentGroups(owner).values()) {
      if (group.status === 'pending') pendingElectronic[group.currency] += group.expectedCents;
      else if (group.status === 'difference') {
        pendingElectronic[group.currency] += Math.max(0, group.reconciliation.differenceCents);
      }
      if (group.day === day || (currentDay === day && group.status !== 'matched')) {
        reconciliations.push({ ...group, paymentCount: payments.length });
      }
    }
    const tickets = { count: 0, amountCents: 0 };
    for (const play of store.playSessions.values()) {
      if (play.agencyId !== owner || play.status !== 'pending') continue;
      tickets.count++;
      tickets.amountCents += payoutCents(play);
    }
    const accounts = [...store.paymentAccounts.values()].filter((account) => account.agencyId === owner && account.active);
    return {
      day, today: currentDay, accounts, tickets, shortages, surpluses, openingShortages, openingSurpluses,
      pendingReceipt, pendingDeposit, pendingElectronic,
      open, closed: closed.sort((a, b) => b.closing.seq - a.closing.seq), transfers: transfers.reverse(), reconciliations: reconciliations.reverse(),
    };
  });

  route('POST', '/admin/api/cash/office/transfers/:id/receive', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const transfer = book.transfers.get(id);
    if (!transfer || transfer.agencyId !== agencyId(admin)) fail(404, 'Entrega no encontrada.');
    const amountCents = cents(body.amountCents, 'efectivo recibido');
    const differenceCents = amountCents - transfer.amountCents;
    const note = noteFor(body.note, differenceCents);
    if (transfer.receipt) {
      if (transfer.receipt.by === admin.username && transfer.receipt.amountCents === amountCents
        && transfer.receipt.note === note) return transferView(transfer);
      fail(409, 'Esta entrega ya tiene una recepción registrada.');
    }
    const data = { amountCents, differenceCents, note, by: admin.username, ts: new Date().toISOString() };
    store.append({ type: 'cash_receive', agencyId: transfer.agencyId, shiftId: transfer.shiftId, transferId: id, by: admin.username, data });
    return transferView(transfer);
  });

  route('POST', '/admin/api/cash/office/transfers/:id/deposit', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const transfer = book.transfers.get(id);
    if (!transfer || transfer.agencyId !== agencyId(admin)) fail(404, 'Entrega no encontrada.');
    if (!transfer.receipt || !transfer.receipt.amountCents) fail(409, 'Registra la recepción del efectivo antes de conciliar el depósito.');
    const amountCents = cents(body.amountCents, 'importe acreditado');
    if (!amountCents) fail(400, 'El importe acreditado debe ser mayor que cero.');
    const reference = requiredText(body.reference, 'la referencia bancaria');
    const day = validDay(body.day);
    const note = noteFor(body.note, 0);
    if (day < dayOf(transfer.ts)) fail(400, 'La fecha de acreditación debe ser igual o posterior a la entrega.');
    if (typeof body.final !== 'boolean') fail(400, 'Indica si el depósito cierra la entrega.');
    const values = { accountId: body.accountId, amountCents, reference, day, note, final: body.final };
    const previous = transfer.deposits?.find((deposit) => deposit.accountId === body.accountId && deposit.reference === reference);
    if (previous) {
      if (previous.by === admin.username && Object.entries(values).every(([key, value]) => previous[key] === value)) return transferView(transfer);
      fail(409, 'La referencia ya está registrada para esta entrega.');
    }
    if (transfer.depositClosed) fail(409, 'El depósito de esta entrega ya se dio por finalizado.');
    if (body.previous !== (transfer.deposits?.length ?? 0)) fail(409, 'Se registró otro depósito. Actualiza la entrega antes de continuar.');
    const remaining = transfer.receipt.amountCents - (transfer.depositedCents ?? 0);
    if (!body.final && amountCents >= remaining) fail(400, 'Si el importe cubre el saldo, marca el depósito como final.');
    const differenceCents = body.final ? amountCents - remaining : 0;
    if (differenceCents && !note) fail(400, 'Explica la diferencia para finalizar el depósito.');
    const account = store.paymentAccounts.get(body.accountId);
    if (!account?.active || account.agencyId !== transfer.agencyId || account.currency !== transfer.currency) {
      fail(400, 'Selecciona una cuenta activa de la misma agencia y moneda.');
    }
    const data = { ...values, differenceCents, accountName: account.name, by: admin.username, ts: new Date().toISOString() };
    store.append({ type: 'cash_deposit', agencyId: transfer.agencyId, shiftId: transfer.shiftId, transferId: id, by: admin.username, data });
    return transferView(transfer);
  });

  route('GET', '/admin/api/cash/office/reconciliations/:id', (req, { id }) => {
    const group = paymentGroups(agencyId(requireAdmin(req))).get(id);
    if (!group) fail(404, 'Grupo de recargas no encontrado.');
    return group;
  });

  route('POST', '/admin/api/cash/office/reconciliations/:id', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const owner = agencyId(admin);
    const group = paymentGroups(owner).get(id);
    if (!group) fail(404, 'Grupo de recargas no encontrado.');
    if (body.revision !== group.revision) fail(409, 'Se registraron más recargas. Actualiza el grupo antes de conciliar.');
    const amountCents = cents(body.amountCents, 'importe acreditado');
    const feeCents = cents(body.feeCents, 'comisiones');
    const differenceCents = group.expectedCents - amountCents - feeCents;
    const note = noteFor(body.note, differenceCents);
    const reference = requiredText(body.reference, 'la referencia del extracto');
    const day = validDay(body.day);
    if (day < group.day) fail(400, 'La fecha de acreditación debe ser igual o posterior a la de las recargas.');
    const data = { amountCents, feeCents, differenceCents, reference, day, note };
    const previous = book.reconciliations.get(id);
    if (previous?.by === admin.username && previous.revision === group.revision
      && Object.entries(data).every(([key, value]) => previous.data[key] === value)) return group;
    if (body.previous !== (previous?.seq ?? null)) fail(409, 'La conciliación cambió. Actualiza el grupo y vuelve a revisar.');
    store.append({ type: 'cash_reconcile', groupId: id, agencyId: owner, by: admin.username,
      revision: group.revision, expectedCents: group.expectedCents, data });
    return paymentGroups(owner).get(id);
  });
}
