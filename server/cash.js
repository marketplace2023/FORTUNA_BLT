import { agencyId } from './terminals.js';
import { isCashier } from './staff.js';
import { randomId, validCashRequestId } from './util.js';
import { setupCashOffice } from './cash-office.js';

const currencies = ['VES', 'USD'];
const zero = () => ({ VES: 0, USD: 0 });
const amounts = (fn) => Object.fromEntries(currencies.map((currency) => [currency, fn(currency)]));
const cleanText = (value) => typeof value === 'string' ? value.trim().normalize('NFC') : '';
const cashDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' });
const cashKinds = ['cashRecharges', 'manualIn', 'paidWithdrawals', 'manualOut'];
const journalNames = { drawer: 'Caja', custody: 'Efectivo entregado', difference: 'Diferencias de caja' };
const closingData = (entry) => ({
  counted: entry.counted, difference: entry.difference, reason: entry.reason,
  denominations: entry.denominations ?? {}, retained: entry.retained ?? null, delivered: entry.delivered ?? null,
  deliveryReference: entry.deliveryReference ?? '', journal: entry.journal ?? [],
  ...(entry.countSeq && { countSeq: entry.countSeq, countedBy: entry.countedBy, countedAt: entry.countedAt }),
  ...(entry.destination && { destination: entry.destination }),
});
const csvCell = (value) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};

export class CashBook {
  drawers = new Map();
  shifts = new Map();
  openByDrawer = new Map();
  openByUser = new Map();
  agencies = new Set();
  recharges = new Map();
  policies = new Map();
  lastClosed = new Map();
  transfers = new Map();
  reconciliations = new Map();

  addTransfer(entry, currency, amountCents, destination, reference) {
    const { seq, agencyId, shiftId } = entry;
    const id = `${seq}-${currency}`;
    const by = entry.approval?.by ?? entry.by;
    const ts = entry.approval?.ts ?? entry.ts;
    this.transfers.set(id, { id, seq, ts, agencyId, shiftId, by, currency, amountCents, destination, reference });
    this.shifts.get(shiftId).transferIds.push(id);
  }

  apply(entry) {
    const { type, ts, by, seq, shiftId, agencyId } = entry;
    if (type === 'cash_policy') {
      this.policies.set(agencyId, entry.tolerance);
    } else if (type === 'cash_drawer') {
      this.drawers.set(entry.drawerId, { id: entry.drawerId, agencyId, name: entry.name });
      this.agencies.add(agencyId);
    } else if (type === 'cash_open') {
      const { drawerId, initial } = entry;
      const shift = {
        id: shiftId, drawerId, agencyId, openedBy: by, openedAt: ts, initial,
        movements: [], expected: { ...initial }, revision: seq, transferIds: [],
        ...(entry.handover && { handover: entry.handover }),
        inflows: zero(), outflows: zero(), recharges: new Map(), electronic: new Map(), adjustments: new Map(),
        breakdown: Object.fromEntries(cashKinds.map((kind) => [kind, zero()])),
      };
      this.shifts.set(shiftId, shift);
      this.openByDrawer.set(drawerId, shift);
      this.openByUser.set(by, shift);
    } else if (type === 'cash_count') {
      const shift = this.shifts.get(shiftId);
      shift.count = { seq, by, ts, counted: entry.counted, denominations: entry.denominations };
      shift.revision = seq;
    } else if (type === 'cash_count_reset') {
      const shift = this.shifts.get(shiftId);
      delete shift.count;
      shift.revision = seq;
    } else if (type === 'cash_close_request') {
      const shift = this.shifts.get(shiftId);
      shift.pending = { ...closingData(entry), by, ts, seq, tolerance: entry.tolerance };
      delete shift.count;
    } else if (type === 'cash_close_return') {
      const shift = this.shifts.get(shiftId);
      delete shift.pending;
      shift.revision = seq;
    } else if (type === 'cash_close') {
      const shift = this.shifts.get(shiftId);
      shift.closing = { ...closingData(entry), by, ts, seq, ...(entry.approval && { approval: entry.approval }) };
      delete shift.count;
      delete shift.pending;
      this.lastClosed.set(shift.drawerId, { ...shift.closing, shiftId });
      for (const currency of currencies) {
        if (entry.delivered?.[currency]) {
          this.addTransfer(entry, currency, entry.delivered[currency],
            entry.destination ?? 'Destino sin registrar', entry.deliveryReference ?? '');
        }
      }
      this.openByDrawer.delete(shift.drawerId);
      this.openByUser.delete(shift.openedBy);
    } else if (type === 'cash_receive' || type === 'cash_deposit') {
      const transfer = this.transfers.get(entry.transferId);
      if (type === 'cash_receive') transfer.receipt = entry.data;
      else {
        (transfer.deposits ??= []).push(entry.data);
        transfer.depositedCents = (transfer.depositedCents ?? 0) + entry.data.amountCents;
        transfer.depositClosed = entry.data.final;
      }
    } else if (type === 'cash_reconcile') {
      this.reconciliations.set(entry.groupId, entry);
    } else if (type === 'cash_adjust' || type === 'play_open' || type === 'play_paid') {
      if (entry.rechargeRequest) this.recharges.set(`${by}:${entry.rechargeRequest.id}`, entry);
      if (!shiftId) return;
      const shift = this.shifts.get(shiftId);
      const { currency, amountCents, method, cash } = entry.cashMovement;
      const { reason, direction, terminalId, playerId } = entry;
      const { accountId, accountName, reference } = entry.payment ?? {};
      shift.movements.push({ seq, type, ts, by, currency, amountCents, method, reason, direction, terminalId, playerId, accountName, reference });
      shift.revision = seq;
      const outgoing = type === 'play_paid' || direction === 'out';
      if (cash) {
        shift.expected[currency] += outgoing ? -amountCents : amountCents;
        (outgoing ? shift.outflows : shift.inflows)[currency] += amountCents;
        const kind = type === 'play_open' ? 'cashRecharges' : type === 'play_paid' ? 'paidWithdrawals' : outgoing ? 'manualOut' : 'manualIn';
        shift.breakdown[kind][currency] += amountCents;
      }
      if (type === 'play_open') {
        const key = `${currency}:${method}`;
        const total = shift.recharges.get(key) ?? { currency, method, amountCents: 0 };
        total.amountCents += amountCents;
        shift.recharges.set(key, total);
        if (!cash) {
          const accountKey = JSON.stringify([currency, method, accountId ?? accountName]);
          const group = shift.electronic.get(accountKey) ?? { currency, method, accountName, amountCents: 0, count: 0 };
          group.count++;
          group.amountCents += amountCents;
          shift.electronic.set(accountKey, group);
        }
      } else if (type === 'cash_adjust') {
        shift.adjustments.set(entry.requestId, entry);
        if (entry.destination) this.addTransfer(entry, currency, amountCents, entry.destination, entry.reference);
      }
    }
  }

  view(shift, blind = false) {
    const { id, drawerId, openedBy, openedAt, initial, handover, expected, revision, inflows, outflows, recharges, electronic, breakdown, count, pending, closing } = shift;
    return {
      id, drawerId, drawerName: this.drawers.get(drawerId).name, openedBy, openedAt,
      initial, revision, ...(handover && { handover }), ...(count && { count }),
      ...(pending && { pending }), ...(closing && { closing }),
      ...(!blind || count || pending || closing ? {
        expected, inflows, outflows, breakdown, recharges: [...recharges.values()], electronic: [...electronic.values()],
      } : {}),
    };
  }
}

export function setupCash({ store, route, fail, requireAdmin, requirePanel }) {
  const book = store.cash;
  const required = (admin) => isCashier(admin) || book.agencies.has(agencyId(admin));
  const ownShift = (admin) => book.openByUser.get(admin.username);
  const view = (admin, shift) => book.view(shift, isCashier(admin));
  const status = (admin) => {
    const shift = ownShift(admin);
    return { required: required(admin), shift: shift ? view(admin, shift) : null };
  };
  const canView = (admin, shift) => shift?.agencyId === agencyId(admin)
    && (!isCashier(admin) || shift.openedBy === admin.username);
  const accessibleShift = (admin, id) => {
    const shift = book.shifts.get(id);
    if (!canView(admin, shift)) fail(404, 'Turno no encontrado.');
    return shift;
  };
  const cents = (value, label) => {
    if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000_000) {
      fail(400, `Introduce un importe válido para ${label}, con hasta dos decimales.`);
    }
    return value;
  };
  const denominations = (value) => amounts((currency) => cents(value?.[currency], currency));
  const countBreakdown = (value, counted) => {
    const result = {};
    for (const currency of currencies) {
      const rows = value?.[currency];
      if (rows === undefined) continue;
      if (!Array.isArray(rows) || !rows.length || rows.length > 30) fail(400, 'Introduce entre 1 y 30 denominaciones por moneda.');
      const units = new Set();
      let total = 0;
      result[currency] = rows.map((item) => {
        const unit = cents(item?.unit, currency);
        const count = cents(item?.count, 'cantidad');
        if (!unit || !count || units.has(unit) || unit * count > counted[currency]) {
          fail(400, 'Revisa las cantidades y elimina denominaciones repetidas.');
        }
        units.add(unit);
        total += unit * count;
        return { unit, count };
      });
      if (total !== counted[currency]) fail(400, 'El desglose por denominación debe coincidir con el efectivo contado.');
    }
    return result;
  };
  const outflow = (shift, currency, amount) => {
    if (amount > shift.expected[currency]) fail(409, `El efectivo esperado en ${currency} es insuficiente. Registra una entrada de efectivo antes de continuar.`);
  };
  const requireShift = (admin, id) => {
    const shift = ownShift(admin);
    if (!shift) fail(409, 'Abre un turno en Caja antes de registrar esta operación.');
    if (id !== shift.id) fail(409, 'El turno de caja cambió. Actualiza el panel y vuelve a confirmar la operación.');
    if (shift.pending) fail(409, 'El arqueo está pendiente de aprobación. Solicita a la administración que lo revise.');
    if (shift.count) fail(409, 'El conteo de cierre ya se registró. Continúa el cierre o solicita un recuento.');
    return shift;
  };

  function closedShifts(admin, query) {
    const { from, to, drawer, cashier } = Object.fromEntries(query);
    for (const day of [from, to].filter(Boolean)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(day))
        || new Date(day).toISOString().slice(0, 10) !== day) fail(400, 'Introduce una fecha válida.');
    }
    if (from && to && from > to) fail(400, 'La fecha inicial debe ser anterior o igual a la final.');
    return [...book.shifts.values()].filter((shift) => {
      if (!shift.closing || !canView(admin, shift) || (drawer && shift.drawerId !== drawer)
        || (cashier && shift.openedBy !== cashier)) return false;
      const day = from || to ? cashDay.format(new Date(shift.closing.ts)) : '';
      return (!from || day >= from) && (!to || day <= to);
    }).sort((a, b) => b.closing.seq - a.closing.seq);
  }

  route('GET', '/admin/api/cash', (req) => {
    const admin = requirePanel(req);
    const drawers = [...book.drawers.values()].filter((drawer) => drawer.agencyId === agencyId(admin)).map((drawer) => {
      const shift = book.openByDrawer.get(drawer.id);
      return { id: drawer.id, name: drawer.name, occupied: Boolean(shift), shift: canView(admin, shift) ? view(admin, shift) : null,
        hasHandover: Boolean(!shift && book.lastClosed.get(drawer.id)?.retained) };
    });
    const query = new URL(req.url, 'http://localhost').searchParams;
    const closed = closedShifts(admin, query);
    const before = query.get('before');
    const start = before ? closed.findIndex((shift) => shift.id === before) + 1 : 0;
    if (before && !start) fail(400, 'Página de cierres inválida.');
    const history = closed.slice(start, start + 25).map((shift) => book.view(shift));
    return { ...status(admin), drawers, history, tolerance: book.policies.get(agencyId(admin)) ?? null,
      nextBefore: closed.length > start + 25 ? history.at(-1).id : null };
  });

  route('GET', '/admin/api/cash/export', (req, _params, _body, res) => {
    const admin = requirePanel(req);
    const query = new URL(req.url, 'http://localhost').searchParams;
    const shifts = closedShifts(admin, query);
    const headers = ['Tipo', 'Turno', 'Caja', 'Abierto por', 'Apertura', 'Cerrado por', 'Cierre', 'Moneda',
      'Fondo inicial', 'Recargas en efectivo', 'Entradas manuales', 'Retiros pagados', 'Salidas manuales',
      'Esperado', 'Contado', 'Diferencia', 'Entregado', 'Fondo siguiente', 'Referencia de entrega', 'Observación',
      'Medio', 'Cuenta', 'Operaciones', 'Importe electrónico', 'Solicitado por', 'Denominaciones', 'Asientos internos',
      'Fondo dejado por el turno anterior', 'Diferencia de apertura', 'Destino de entrega'];
    const decimal = (value) => value === undefined ? '' : value / 100;
    const lines = [headers.map(csvCell).join(',')];
    for (const shift of shifts) {
      const { closing } = shift;
      const info = [shift.id, book.drawers.get(shift.drawerId).name, shift.openedBy, shift.openedAt, closing.by, closing.ts];
      const approval = closing.approval?.by;
      for (const currency of currencies) {
        const counts = (closing.denominations[currency] ?? []).map(({ unit, count }) => `${count} × ${decimal(unit)}`).join(' | ');
        const postings = closing.journal.filter((entry) => entry.currency === currency).map((entry) =>
          `Debe ${journalNames[entry.debit]} / Haber ${journalNames[entry.credit]}: ${decimal(entry.amountCents)}`).join(' | ');
        lines.push(['Efectivo', ...info, currency, decimal(shift.initial[currency]),
          ...cashKinds.map((kind) => decimal(shift.breakdown[kind][currency])),
          ...[shift.expected, closing.counted, closing.difference, closing.delivered, closing.retained].map((entry) => decimal(entry?.[currency])),
          closing.deliveryReference, closing.reason, '', '', '', '', approval, counts, postings,
          decimal(shift.handover?.expected[currency]), decimal(shift.handover?.difference[currency]), closing.destination].map(csvCell).join(','));
      }
      for (const entry of shift.electronic.values()) {
        lines.push(['Electrónico', ...info, entry.currency, ...Array(12).fill(''),
          entry.method, entry.accountName, entry.count, decimal(entry.amountCents), approval, '', '', '', '', ''].map(csvCell).join(','));
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="cierres-de-caja.csv"', 'Cache-Control': 'no-store' });
    res.end('\uFEFF' + lines.join('\r\n') + '\r\n');
  });

  route('POST', '/admin/api/cash/policy', (req, _params, body) => {
    const admin = requireAdmin(req);
    const tolerance = body.tolerance === null ? null : denominations(body.tolerance);
    store.append({ type: 'cash_policy', agencyId: agencyId(admin), by: admin.username, tolerance });
    return { tolerance };
  });

  route('GET', '/admin/api/cash/shifts/:id', (req, { id }) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    const before = Number(new URL(req.url, 'http://localhost').searchParams.get('before') ?? Infinity);
    if (before !== Infinity && (!Number.isSafeInteger(before) || before < 1)) fail(400, 'Página de movimientos inválida.');
    const movements = [];
    for (let i = shift.movements.length - 1; i >= 0 && movements.length <= 50; i--) {
      if (shift.movements[i].seq < before) movements.push(shift.movements[i]);
    }
    const summary = view(admin, shift);
    return { shift: summary, movements: summary.expected ? movements.slice(0, 50) : [],
      nextBefore: summary.expected && movements.length > 50 ? movements[49].seq : null,
      transfers: shift.transferIds.map((transferId) => book.transfers.get(transferId)) };
  });

  route('POST', '/admin/api/cash/drawers', (req, _params, body) => {
    const admin = requireAdmin(req);
    const owner = agencyId(admin);
    const name = cleanText(body.name);
    if (!name || name.length > 40) fail(400, 'Introduce un nombre de caja de 1 a 40 caracteres.');
    if ([...book.drawers.values()].some((drawer) => drawer.agencyId === owner && drawer.name.toLowerCase() === name.toLowerCase())) {
      fail(409, 'Ya existe una caja con ese nombre.');
    }
    const drawerId = `c_${randomId(9)}`;
    store.append({ type: 'cash_drawer', agencyId: owner, drawerId, name, by: admin.username });
    return book.drawers.get(drawerId);
  });

  route('POST', '/admin/api/cash/shifts', (req, _params, body) => {
    const admin = requirePanel(req);
    const drawer = book.drawers.get(body.drawerId);
    if (!drawer || drawer.agencyId !== agencyId(admin)) fail(404, 'Caja no encontrada.');
    if (ownShift(admin)) fail(409, 'Ya tienes un turno abierto.');
    if (book.openByDrawer.has(drawer.id)) fail(409, 'Esta caja ya tiene un turno abierto.');
    const initial = denominations(body.initial);
    const previous = book.lastClosed.get(drawer.id);
    const handover = previous?.retained ? { shiftId: previous.shiftId, expected: previous.retained,
      difference: amounts((currency) => initial[currency] - previous.retained[currency]) } : undefined;
    const shiftId = `cs_${randomId(9)}`;
    store.append({ type: 'cash_open', agencyId: drawer.agencyId, drawerId: drawer.id, shiftId, by: admin.username, initial, handover });
    return view(admin, book.shifts.get(shiftId));
  });

  route('POST', '/admin/api/cash/shifts/:id/movements', (req, { id }, body) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    if (shift.openedBy !== admin.username) fail(403, 'Solo la persona a cargo del turno puede registrar movimientos.');
    const { currency, direction, requestId } = body;
    const reason = cleanText(body.reason);
    const destination = cleanText(body.destination);
    const reference = cleanText(body.reference);
    if (!validCashRequestId(requestId)) fail(400, 'Identificador de movimiento inválido.');
    if (!currencies.includes(currency) || !['in', 'out'].includes(direction)) fail(400, 'Selecciona el tipo de movimiento y la moneda.');
    const amountCents = cents(body.amountCents, currency);
    if (!amountCents || !reason || reason.length > 180) fail(400, 'Indica un importe mayor que cero y un motivo de hasta 180 caracteres.');
    if (destination.length > 80 || reference.length > 120 || (destination && direction !== 'out')
      || (reference && !destination)) fail(400, 'Revisa el destino y la referencia de la entrega.');
    const previous = shift.adjustments.get(requestId);
    if (previous) {
      if (previous.direction !== direction || previous.reason !== reason || previous.cashMovement.currency !== currency
        || previous.cashMovement.amountCents !== amountCents || (previous.destination ?? '') !== destination
        || (previous.reference ?? '') !== reference) fail(409, 'Este identificador ya se usó para otro movimiento.');
      return view(admin, shift);
    }
    requireShift(admin, id);
    if (direction === 'out') outflow(shift, currency, amountCents);
    store.append({
      type: 'cash_adjust', agencyId: shift.agencyId, shiftId: id, by: admin.username, direction, reason, requestId,
      ...(destination && { destination, reference }),
      cashMovement: { currency, amountCents, cash: true },
    });
    return view(admin, shift);
  });

  route('POST', '/admin/api/cash/shifts/:id/count', (req, { id }, body) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    if (shift.pending || shift.closing) fail(409, 'Este turno ya tiene un cierre presentado.');
    const counted = denominations(body.counted);
    const detail = countBreakdown(body.denominations, counted);
    if (shift.count && shift.count.by === admin.username && JSON.stringify(shift.count.counted) === JSON.stringify(counted)
      && JSON.stringify(shift.count.denominations) === JSON.stringify(detail)) return view(admin, shift);
    if (shift.count) fail(409, 'Ya hay un conteo registrado. Solicita a la administración un recuento si necesitas corregirlo.');
    if (body.revision !== shift.revision) fail(409, 'Se registraron movimientos mientras contabas. Actualiza el turno y vuelve a contar.');
    store.append({ type: 'cash_count', agencyId: shift.agencyId, shiftId: id, by: admin.username, counted, denominations: detail });
    return view(admin, shift);
  });

  route('POST', '/admin/api/cash/shifts/:id/count/reset', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const shift = accessibleShift(admin, id);
    const reason = cleanText(body.reason);
    if (!shift.count || shift.count.seq !== body.countSeq) fail(409, 'El conteo cambió. Actualiza el turno.');
    if (!reason || reason.length > 180) fail(400, 'Indica el motivo del recuento en hasta 180 caracteres.');
    store.append({ type: 'cash_count_reset', agencyId: shift.agencyId, shiftId: id, by: admin.username, countSeq: shift.count.seq, reason });
    return view(admin, shift);
  });

  route('POST', '/admin/api/cash/shifts/:id/close', (req, { id }, body) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    const reason = cleanText(body.reason);
    const retainedInput = body.retained === undefined ? null : denominations(body.retained);
    const deliveryReference = cleanText(body.deliveryReference);
    const destination = cleanText(body.destination);
    if (deliveryReference.length > 120) fail(400, 'La referencia de entrega debe tener hasta 120 caracteres.');
    const matches = (entry) => entry.countSeq === body.countSeq && entry.reason === reason
      && (entry.deliveryReference ?? '') === deliveryReference && (entry.destination ?? '') === destination
      && JSON.stringify(entry.retained) === JSON.stringify(retainedInput ?? entry.counted)
      && Number.isSafeInteger(body.countSeq);
    if (shift.closing) {
      if ((shift.closing.by === admin.username || shift.closing.approval?.by === admin.username)
        && matches(shift.closing)) return book.view(shift);
      fail(409, 'Este turno ya está cerrado.');
    }
    if (shift.pending) {
      if (shift.pending.by === admin.username && matches(shift.pending)) return book.view(shift);
      fail(409, 'Ya hay un arqueo pendiente de revisión.');
    }
    if (!shift.count || body.countSeq !== shift.count.seq) fail(409, 'Registra el conteo de cierre antes de confirmar.');
    const { counted, denominations: countedDenominations } = shift.count;
    const retained = retainedInput ?? counted;
    if (currencies.some((currency) => retained[currency] > counted[currency])) {
      fail(400, 'El fondo para el siguiente turno no puede superar el efectivo contado.');
    }
    const delivered = amounts((currency) => counted[currency] - retained[currency]);
    const hasDelivery = currencies.some((currency) => delivered[currency] > 0);
    if ((hasDelivery && !destination) || destination.length > 80 || (!hasDelivery && (destination || deliveryReference))) {
      fail(400, 'Indica el destino del efectivo entregado. El destino admite hasta 80 caracteres.');
    }
    const difference = amounts((currency) => counted[currency] - shift.expected[currency]);
    if (reason.length > 180 || (Object.values(difference).some(Boolean) && !reason)) fail(400, 'Explica la diferencia de caja en hasta 180 caracteres.');
    const journal = currencies.flatMap((currency) => {
      const delta = difference[currency];
      const entries = [];
      if (delta) entries.push({ currency, amountCents: Math.abs(delta), debit: delta > 0 ? 'drawer' : 'difference',
        credit: delta > 0 ? 'difference' : 'drawer' });
      if (delivered?.[currency]) entries.push({ currency, amountCents: delivered[currency], debit: 'custody', credit: 'drawer' });
      return entries;
    });
    const tolerance = book.policies.get(shift.agencyId);
    const approvalRequired = isCashier(admin) && tolerance
      && currencies.some((currency) => Math.abs(difference[currency]) > tolerance[currency]);
    const data = { agencyId: shift.agencyId, shiftId: id, by: admin.username, countSeq: body.countSeq,
      countedBy: shift.count.by, countedAt: shift.count.ts,
      counted, difference, reason, denominations: countedDenominations, retained, delivered, deliveryReference, destination, journal };
    store.append(approvalRequired ? { ...data, type: 'cash_close_request', tolerance } : { ...data, type: 'cash_close' });
    return view(admin, shift);
  });

  route('POST', '/admin/api/cash/shifts/:id/review', (req, { id }, body) => {
    const admin = requireAdmin(req);
    const shift = accessibleShift(admin, id);
    const pending = shift.pending;
    if (body.decision === 'approve' && shift.closing?.approval && shift.closing.approval.seq === body.requestSeq
      && shift.closing?.by === admin.username) return book.view(shift);
    if (!pending || pending.seq !== body.requestSeq) fail(409, 'La solicitud de cierre cambió. Actualiza el turno.');
    const data = { agencyId: shift.agencyId, shiftId: id, by: admin.username };
    if (body.decision === 'approve') {
      store.append({ ...data, type: 'cash_close', ...closingData(pending), approval: { by: pending.by, ts: pending.ts, seq: pending.seq, tolerance: pending.tolerance } });
    } else if (body.decision === 'return') {
      store.append({ ...data, type: 'cash_close_return', requestSeq: pending.seq });
    } else fail(400, 'Selecciona una decisión válida.');
    return book.view(shift);
  });

  setupCashOffice({ book, store, route, fail, requireAdmin, cashDay, zero, cents, cleanText });

  function tag(admin, id, movement, outgoing = false) {
    if (!required(admin)) return {};
    const shift = requireShift(admin, id);
    if (outgoing) outflow(shift, movement.currency, movement.amountCents);
    return { shiftId: shift.id, cashMovement: movement };
  }

  function checkoutStatus(admin) {
    const shift = ownShift(admin);
    return {
      required: required(admin),
      shift: shift ? { id: shift.id, drawerName: book.drawers.get(shift.drawerId).name,
        status: shift.pending ? 'pending' : shift.count ? 'counted' : 'open' } : null,
    };
  }

  return { checkoutStatus, required, tag };
}
