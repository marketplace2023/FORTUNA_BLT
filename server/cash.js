import { agencyId } from './terminals.js';
import { isCashier } from './staff.js';
import { randomId, validCashRequestId } from './util.js';

const currencies = ['VES', 'USD'];
const zero = () => ({ VES: 0, USD: 0 });
const amounts = (fn) => Object.fromEntries(currencies.map((currency) => [currency, fn(currency)]));
const cleanText = (value) => typeof value === 'string' ? value.trim().normalize('NFC') : '';

export class CashBook {
  drawers = new Map();
  shifts = new Map();
  openByDrawer = new Map();
  openByUser = new Map();
  agencies = new Set();
  recharges = new Map();

  apply(entry) {
    const { type, ts, by, seq, shiftId, agencyId } = entry;
    if (type === 'cash_drawer') {
      this.drawers.set(entry.drawerId, { id: entry.drawerId, agencyId, name: entry.name });
      this.agencies.add(agencyId);
    } else if (type === 'cash_open') {
      const { drawerId, initial } = entry;
      const shift = {
        id: shiftId, drawerId, agencyId, openedBy: by, openedAt: ts, initial,
        movements: [], expected: { ...initial }, revision: seq,
        inflows: zero(), outflows: zero(), recharges: new Map(), adjustments: new Map(),
      };
      this.shifts.set(shiftId, shift);
      this.openByDrawer.set(drawerId, shift);
      this.openByUser.set(by, shift);
    } else if (type === 'cash_close') {
      const shift = this.shifts.get(shiftId);
      shift.closing = { by, ts, seq, counted: entry.counted, difference: entry.difference, reason: entry.reason };
      this.openByDrawer.delete(shift.drawerId);
      this.openByUser.delete(shift.openedBy);
    } else if (type === 'cash_adjust' || type === 'play_open' || type === 'play_paid') {
      if (entry.rechargeRequest) this.recharges.set(`${by}:${entry.rechargeRequest.id}`, entry);
      if (!shiftId) return;
      const shift = this.shifts.get(shiftId);
      const { currency, amountCents, method, cash } = entry.cashMovement;
      const { reason, direction, terminalId, playerId } = entry;
      shift.movements.push({ seq, type, ts, by, currency, amountCents, method, reason, direction, terminalId, playerId });
      shift.revision = seq;
      const outgoing = type === 'play_paid' || direction === 'out';
      if (cash) {
        shift.expected[currency] += outgoing ? -amountCents : amountCents;
        (outgoing ? shift.outflows : shift.inflows)[currency] += amountCents;
      }
      if (type === 'play_open') {
        const key = `${currency}:${method}`;
        const total = shift.recharges.get(key) ?? { currency, method, amountCents: 0 };
        total.amountCents += amountCents;
        shift.recharges.set(key, total);
      } else if (type === 'cash_adjust') {
        shift.adjustments.set(entry.requestId, entry);
      }
    }
  }

  view(shift) {
    const { id, drawerId, openedBy, openedAt, initial, expected, revision, inflows, outflows, recharges, closing } = shift;
    return {
      id, drawerId, drawerName: this.drawers.get(drawerId).name, openedBy, openedAt,
      initial, expected, revision, inflows, outflows, recharges: [...recharges.values()], closing,
    };
  }
}

export function setupCash({ store, route, fail, requireAdmin, requirePanel }) {
  const book = store.cash;
  const required = (admin) => isCashier(admin) || book.agencies.has(agencyId(admin));
  const ownShift = (admin) => book.openByUser.get(admin.username);
  const status = (admin) => {
    const shift = ownShift(admin);
    return { required: required(admin), shift: shift ? book.view(shift) : null };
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
  const outflow = (shift, currency, amount) => {
    if (amount > shift.expected[currency]) fail(409, `El efectivo esperado en ${currency} es insuficiente. Registra una entrada de efectivo antes de continuar.`);
  };
  const requireShift = (admin, id) => {
    const shift = ownShift(admin);
    if (!shift) fail(409, 'Abre un turno en Caja antes de registrar esta operación.');
    if (id !== shift.id) fail(409, 'El turno de caja cambió. Actualiza el panel y vuelve a confirmar la operación.');
    return shift;
  };

  route('GET', '/admin/api/cash', (req) => {
    const admin = requirePanel(req);
    const drawers = [...book.drawers.values()].filter((drawer) => drawer.agencyId === agencyId(admin)).map((drawer) => {
      const shift = book.openByDrawer.get(drawer.id);
      return { id: drawer.id, name: drawer.name, occupied: Boolean(shift), shift: canView(admin, shift) ? book.view(shift) : null };
    });
    const closed = [...book.shifts.values()].filter((shift) => shift.closing && canView(admin, shift))
      .sort((a, b) => b.closing.seq - a.closing.seq);
    const before = new URL(req.url, 'http://localhost').searchParams.get('before');
    const start = before ? closed.findIndex((shift) => shift.id === before) + 1 : 0;
    if (before && !start) fail(400, 'Página de cierres inválida.');
    const history = closed.slice(start, start + 25).map((shift) => book.view(shift));
    return { ...status(admin), drawers, history, nextBefore: closed.length > start + 25 ? history.at(-1).id : null };
  });

  route('GET', '/admin/api/cash/shifts/:id', (req, { id }) => {
    const shift = accessibleShift(requirePanel(req), id);
    const before = Number(new URL(req.url, 'http://localhost').searchParams.get('before') ?? Infinity);
    if (before !== Infinity && (!Number.isSafeInteger(before) || before < 1)) fail(400, 'Página de movimientos inválida.');
    const movements = [];
    for (let i = shift.movements.length - 1; i >= 0 && movements.length <= 50; i--) {
      if (shift.movements[i].seq < before) movements.push(shift.movements[i]);
    }
    return { shift: book.view(shift), movements: movements.slice(0, 50), nextBefore: movements.length > 50 ? movements[49].seq : null };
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
    const shiftId = `cs_${randomId(9)}`;
    store.append({ type: 'cash_open', agencyId: drawer.agencyId, drawerId: drawer.id, shiftId, by: admin.username, initial });
    return book.view(book.shifts.get(shiftId));
  });

  route('POST', '/admin/api/cash/shifts/:id/movements', (req, { id }, body) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    if (shift.openedBy !== admin.username) fail(403, 'Solo la persona a cargo del turno puede registrar movimientos.');
    const { currency, direction, requestId } = body;
    const reason = cleanText(body.reason);
    if (!validCashRequestId(requestId)) fail(400, 'Identificador de movimiento inválido.');
    if (!currencies.includes(currency) || !['in', 'out'].includes(direction)) fail(400, 'Selecciona el tipo de movimiento y la moneda.');
    const amountCents = cents(body.amountCents, currency);
    if (!amountCents || !reason || reason.length > 180) fail(400, 'Indica un importe mayor que cero y un motivo de hasta 180 caracteres.');
    const previous = shift.adjustments.get(requestId);
    if (previous) {
      if (previous.direction !== direction || previous.reason !== reason || previous.cashMovement.currency !== currency
        || previous.cashMovement.amountCents !== amountCents) fail(409, 'Este identificador ya se usó para otro movimiento.');
      return book.view(shift);
    }
    requireShift(admin, id);
    if (direction === 'out') outflow(shift, currency, amountCents);
    store.append({
      type: 'cash_adjust', agencyId: shift.agencyId, shiftId: id, by: admin.username, direction, reason, requestId,
      cashMovement: { currency, amountCents, cash: true },
    });
    return book.view(shift);
  });

  route('POST', '/admin/api/cash/shifts/:id/close', (req, { id }, body) => {
    const admin = requirePanel(req);
    const shift = accessibleShift(admin, id);
    const counted = denominations(body.counted);
    const reason = cleanText(body.reason);
    if (shift.closing) {
      if (shift.closing.by === admin.username && currencies.every((currency) => shift.closing.counted[currency] === counted[currency])
        && shift.closing.reason === reason) return book.view(shift);
      fail(409, 'Este turno ya está cerrado.');
    }
    if (body.revision !== shift.revision) fail(409, 'Se registraron movimientos desde que abriste el arqueo. Actualiza el turno y vuelve a contar.');
    const difference = amounts((currency) => counted[currency] - shift.expected[currency]);
    if (reason.length > 180 || (Object.values(difference).some(Boolean) && !reason)) fail(400, 'Explica la diferencia de caja en hasta 180 caracteres.');
    store.append({ type: 'cash_close', agencyId: shift.agencyId, shiftId: id, by: admin.username, counted, difference, reason });
    return book.view(shift);
  });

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
      shift: shift ? { id: shift.id, drawerName: book.drawers.get(shift.drawerId).name } : null,
    };
  }

  return { checkoutStatus, required, tag };
}
