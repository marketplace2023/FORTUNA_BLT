import { api, el, toast } from '/js/api.js';
import { cashOfficeViews } from './cash-office.js';

const currencies = ['VES', 'USD'];
const currencyLabels = { VES: 'Bolívares (VES)', USD: 'Dólares (USD)' };
const tabular = (label) => ({ label, num: true });
const row = (...cells) => ({ cells });
const action = (label, onclick, className = 'btn sm') => el('button', { type: 'button', class: className, onclick }, label);
const chip = (label, state) => el('span', { class: `chip ${state}` }, label);
const post = (path, body) => api(`/admin/api/${path}`, { method: 'POST', body });
const empty = (message) => el('div', { class: 'empty' }, message);
const password = (label) => el('label', {}, label, el('input', {
  name: 'password', type: 'password', minlength: 10, maxlength: 128, autocomplete: 'new-password', required: true,
}));
const moneyInput = (name, min = '0') => el('input', { type: 'number', name, min, step: '0.01', max: '10000000000', required: true });
const cents = (value) => Math.round(Number(value) * 100);
const currencyFields = (inputs) => el('div', { class: 'operations-fields' }, currencies.map((currency) =>
  el('label', {}, currencyLabels[currency], inputs[currency])));
const countedAmounts = (fields) => ({ VES: cents(fields.VES), USD: cents(fields.USD) });

export const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export function operationsViews({ view, modal, openForm, viewHeader, card, table, dt, currencyAmount, cashier }) {
  const moneyCells = (amounts) => currencies.map((currency) => currencyAmount(currency, amounts[currency]));
  const tableBody = (content) => el('div', { class: 'card-b flush' }, content);
  const stacked = (headers, rows) => table(headers, rows, { stacked: true });
  const detailLink = (shift, label = 'Ver turno') => el('a', { class: 'btn sm', href: `#cash/${shift.id}` }, label);
  const { office, transfersCard } = cashOfficeViews({
    view, viewHeader, card, stacked, table, tableBody, form, pagedButton, detailLink, dt, currencyAmount, cashier,
    action, empty, row, tabular, chip, post, moneyInput, cents, moneyCells,
  });

  function form(title, fields, submitLabel, submit, after) {
    openForm(title, fields, submitLabel, async (data) => {
      await submit(data);
      modal.close();
      try { await after(); }
      catch (error) { toast(error.message, 'error'); }
    }, 'form operations-form');
  }

  function pagedButton(label, load) {
    return action(label, async ({ currentTarget }) => {
      currentTarget.disabled = true;
      try { await load(); }
      catch (error) { toast(error.message, 'error'); }
      finally { currentTarget.disabled = false; }
    });
  }

  async function users() {
    const body = tableBody(empty('Cargando cajeros…'));
    const reload = async () => {
      const list = await api('/admin/api/users');
      if (!body.isConnected) return;
      body.replaceChildren(list.length ? stacked(['Nombre', 'Usuario', 'Estado', 'Acciones'], list.map((user) => row(
        el('strong', {}, user.name), user.username,
        chip(user.active ? 'Activo' : 'Inactivo', user.active ? 'good' : 'neutral'),
        el('div', { class: 'row' },
          action('Cambiar contraseña', () => form(`Cambiar contraseña · ${user.name}`, [password('Nueva contraseña')],
            'Guardar contraseña', (fields) => post(`users/${user.username}/password`, fields), () => toast('Contraseña guardada.'))),
          action(user.active ? 'Desactivar' : 'Activar', () => form(`${user.active ? 'Desactivar' : 'Activar'} a ${user.name}`, [
            el('p', {}, user.active ? 'Su acceso terminará de inmediato. Si tiene un turno abierto, puedes cerrarlo desde Caja.'
              : 'Podrá volver a entrar con su contraseña.'),
          ], user.active ? 'Desactivar cajero' : 'Activar cajero',
          () => post(`users/${user.username}/status`, { active: !user.active }), reload))),
      ))) : empty('Agrega un cajero para darle acceso a las terminales y a su turno de caja.'));
    };

    const create = () => form('Agregar cajero', [
      el('label', {}, 'Nombre del cajero', el('input', { name: 'name', maxlength: 60, required: true })),
      el('label', {}, 'Usuario', el('input', { name: 'username', minlength: 3, maxlength: 20, pattern: '[a-zA-Z0-9_]+', autocomplete: 'off', required: true })),
      password('Contraseña inicial'),
    ], 'Crear cajero', (fields) => post('users', fields), reload);

    view.replaceChildren(el('div', { class: 'operations-view' }, viewHeader('Usuarios', action('Agregar cajero', create, 'btn primary')),
      card('Cajeros de la agencia', null, body)));
    await reload();
  }

  function summary(shift) {
    const handover = shift.handover;
    const opening = [row('Fondo inicial contado', ...moneyCells(shift.initial))];
    if (handover) {
      opening.unshift(row('Fondo dejado por el turno anterior', ...moneyCells(handover.expected)));
      opening.push(row('Diferencia de apertura', ...moneyCells(handover.difference).map((amount, i) =>
        handover.difference[currencies[i]] ? chip(amount, 'warn') : amount)));
    }
    const headings = ['Concepto', tabular('Bolívares'), tabular('Dólares')];
    if (!shift.expected) {
      const body = tableBody(table(headings, opening));
      body.classList.add('operations-summary');
      return body;
    }
    const { cashRecharges, manualIn, paidWithdrawals, manualOut } = shift.breakdown;
    const rows = [...opening,
      row('+ Recargas en efectivo', ...moneyCells(cashRecharges)), row('+ Entradas manuales', ...moneyCells(manualIn)),
      row('− Retiros pagados', ...moneyCells(paidWithdrawals)), row('− Salidas manuales', ...moneyCells(manualOut)),
      row(...['Efectivo esperado', ...moneyCells(shift.expected)]
        .map((value) => el('strong', {}, value)))];
    const count = shift.closing ?? shift.pending ?? shift.count;
    if (count) {
      const difference = count.difference ?? Object.fromEntries(currencies.map((currency) =>
        [currency, count.counted[currency] - shift.expected[currency]]));
      rows.push(row('Efectivo contado', ...moneyCells(count.counted)),
        row('Diferencia de cierre', ...moneyCells(difference).map((amount, i) =>
          difference[currencies[i]] ? chip(amount, 'warn') : amount)));
      if (count.retained) rows.push(row('Efectivo entregado', ...moneyCells(count.delivered)),
        row('Fondo para el siguiente turno', ...moneyCells(count.retained)));
    }
    const body = tableBody(table(headings, rows));
    body.classList.add('operations-summary');
    return body;
  }

  function electronicSummary(shift) {
    const body = tableBody(shift.electronic.length
      ? table(['Medio y cuenta', tabular('Cobros'), tabular('Total esperado')], shift.electronic.map((entry) =>
        row(el('div', {}, entry.method, el('div', { class: 'mute' }, entry.accountName ?? 'Cuenta sin identificar')),
          entry.count, currencyAmount(entry.currency, entry.amountCents))))
      : empty('Este turno no tiene recargas electrónicas.'));
    body.classList.add('cash-electronic');
    return body;
  }

  function openShift(drawer, reload) {
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    form(`Abrir turno · ${drawer.name}`, [
      el('p', {}, drawer.hasHandover
        ? 'Cuenta el fondo recibido. Al abrir verás la comparación con el fondo que dejó el turno anterior.'
        : 'Cuenta el fondo inicial. Escribe 0 si no hay efectivo en una moneda.'),
      currencyFields(inputs),
    ], 'Abrir turno', (fields) => post('cash/shifts', { drawerId: drawer.id, initial: countedAmounts(fields) }), reload);
  }

  function adjust(shift, reload, transfer = false) {
    const requestId = newRequestId();
    form(transfer ? 'Entregar efectivo' : 'Registrar movimiento de efectivo', [
      transfer ? null : el('label', {}, 'Movimiento', el('select', { name: 'direction' },
        el('option', { value: 'in' }, 'Entrada de efectivo'), el('option', { value: 'out' }, 'Salida de efectivo'))),
      el('label', {}, 'Moneda', el('select', { name: 'currency' }, currencies.map((currency) =>
        el('option', { value: currency }, currencyLabels[currency])))),
      el('label', {}, 'Importe', moneyInput('amount', '0.01')),
      transfer ? el('label', {}, 'Destino', el('input', { name: 'destination', required: true, maxlength: 80, placeholder: 'Caja fuerte o tesorería' })) : null,
      transfer ? el('label', {}, 'Referencia de entrega (opcional)', el('input', { name: 'reference', maxlength: 120 })) : null,
      el('label', {}, 'Motivo', el('textarea', { name: 'reason', maxlength: 180, rows: 2, required: true })),
    ], transfer ? 'Registrar entrega' : 'Registrar movimiento', ({ direction, currency, amount, reason, destination, reference }) => post(`cash/shifts/${shift.id}/movements`, {
      direction: transfer ? 'out' : direction, currency, amountCents: cents(amount), reason, destination, reference, requestId,
    }), reload);
  }

  function denominationCounter(currency, total) {
    const rows = [];
    const list = el('div', { class: 'cash-denomination-list' });
    const message = el('p', { class: 'operations-help mute', role: 'status' });
    const toggle = el('details', {}, el('summary', {}, `Contar por denominación · ${currency}`));
    const add = action('Agregar denominación', () => {
      const unit = el('input', { type: 'number', min: '0.01', step: '0.01', max: '10000000000', required: true });
      const count = el('input', { type: 'number', min: '1', step: '1', max: '10000000000', required: true });
      const item = { unit, count };
      const line = el('div', { class: 'cash-denomination' }, el('label', {}, 'Valor unitario', unit), el('label', {}, 'Cantidad', count),
        action('Quitar', () => {
          rows.splice(rows.indexOf(item), 1);
          line.remove();
          add.focus();
          sync();
        }));
      rows.push(item);
      list.append(line);
      unit.focus();
      sync();
    });
    function values() {
      return rows.map(({ unit, count }) => ({ unit: cents(unit.value), count: Number(count.value) }));
    }
    function sync() {
      total.readOnly = rows.length > 0;
      if (rows.length) {
        const sum = values().reduce((n, entry) => n + entry.unit * entry.count, 0);
        total.value = sum / 100;
        message.textContent = `Total contado: ${currencyAmount(currency, sum)}`;
      } else message.textContent = '';
      add.disabled = rows.length >= 30;
    }
    list.addEventListener('input', sync);
    list.addEventListener('invalid', () => { toggle.open = true; }, true);
    toggle.append(list, add, message);
    return { toggle, values };
  }

  function closeShift(shift, reload) {
    if (shift.count) return closeReview(shift, reload);
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    const counters = currencies.map((currency) => denominationCounter(currency, inputs[currency]));
    let registered;
    form(`Contar efectivo · ${shift.drawerName}`, [
      el('p', {}, 'Cuenta el efectivo de cada moneda. Al guardar verás la diferencia y se pausarán los movimientos hasta finalizar el cierre.'),
      currencyFields(inputs), ...counters.map(({ toggle }) => toggle),
    ], 'Guardar conteo', async (fields) => {
      const denominations = Object.fromEntries(currencies.map((currency, i) => [currency, counters[i].values()]).filter(([, rows]) => rows.length));
      registered = await post(`cash/shifts/${shift.id}/count`, { revision: shift.revision, counted: countedAmounts(fields), denominations });
    }, async () => {
      await reload();
      closeReview(registered, reload);
    });
  }

  function closeReview(shift, reload) {
    const { counted, seq } = shift.count;
    const difference = currencies.some((currency) => counted[currency] !== shift.expected[currency]);
    const retained = Object.fromEntries(currencies.map((currency) => {
      const input = moneyInput(`retained-${currency}`);
      input.required = false;
      return [currency, input];
    }));
    const destination = el('input', { name: 'destination', maxlength: 80, placeholder: 'Caja fuerte o tesorería' });
    const deliveryReference = el('input', { name: 'deliveryReference', maxlength: 120 });
    const destinationFields = el('div', { class: 'operations-fields' },
      el('label', {}, 'Destino', destination), el('label', {}, 'Referencia de entrega (opcional)', deliveryReference));
    const delivered = el('p', { class: 'operations-help mute', role: 'status' });
    const update = () => {
      const hasFund = currencies.some((currency) => retained[currency].value !== '');
      for (const currency of currencies) {
        retained[currency].required = hasFund;
        retained[currency].setCustomValidity(retained[currency].value && cents(retained[currency].value) > counted[currency]
          ? 'El fondo no puede superar el efectivo contado.' : '');
      }
      const valid = hasFund && currencies.every((currency) => retained[currency].value && retained[currency].validity.valid);
      const amounts = valid ? currencies.map((currency) => counted[currency] - cents(retained[currency].value)) : [];
      const hasDelivery = amounts.some(Boolean);
      destinationFields.hidden = !hasDelivery;
      destination.required = hasDelivery;
      destination.disabled = deliveryReference.disabled = !hasDelivery;
      delivered.textContent = valid ? `Efectivo a entregar ${amounts.map((value, i) =>
        currencyAmount(currencies[i], value)).join(' · ')}` : '';
    };
    for (const input of Object.values(retained)) input.addEventListener('input', update);
    const comparison = el('div', { class: 'operations-summary cash-comparison' }, table(['Concepto', tabular('Bolívares'), tabular('Dólares')], [
      row('Esperado', ...moneyCells(shift.expected).map((value) => el('span', { class: 'cash-amount' }, value))),
      row('Contado', ...moneyCells(counted).map((value) => el('span', { class: 'cash-amount' }, value))),
      row('Diferencia', ...currencies.map((currency) => {
        const delta = counted[currency] - shift.expected[currency];
        const value = currencyAmount(currency, delta);
        return delta ? chip(value, 'warn') : el('span', { class: 'cash-amount' }, value);
      })),
    ]));
    update();
    form(`Revisar cierre · ${shift.drawerName}`, [
      comparison,
      el('label', {}, difference ? 'Motivo de la diferencia' : 'Observación (opcional)',
        el('textarea', { name: 'reason', maxlength: 180, rows: 2, required: difference })),
      el('p', { class: 'operations-help mute' }, 'Indica cuánto quedará en el cajón. Usa 0 para entregar todo. Si dejas los campos en blanco, el conteo completo quedará como fondo del siguiente turno.'),
      el('div', { class: 'operations-fields' }, currencies.map((currency) => el('label', {}, `Fondo siguiente · ${currency}`, retained[currency]))),
      delivered, destinationFields,
    ], 'Confirmar cierre', async (fields) => {
      const result = await post(`cash/shifts/${shift.id}/close`, {
        countSeq: seq, reason: fields.reason,
        retained: retained.VES.value === '' ? undefined : Object.fromEntries(currencies.map((currency) => [currency, cents(retained[currency].value)])),
        destination: fields.destination, deliveryReference: fields.deliveryReference,
      });
      if (result.pending) toast('Arqueo enviado a la administración para aprobación.');
    }, reload);
  }

  function cashPolicy(tolerance, reload) {
    const enabled = el('input', { type: 'checkbox', name: 'enabled', checked: Boolean(tolerance) });
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    const update = () => {
      for (const input of Object.values(inputs)) input.disabled = !enabled.checked;
    };
    for (const currency of currencies) inputs[currency].value = (tolerance?.[currency] ?? 0) / 100;
    enabled.addEventListener('change', update);
    update();
    form('Tolerancia de arqueo', [
      el('label', { class: 'cash-policy-toggle' }, enabled, 'Exigir aprobación si el descuadre supera el límite'),
      el('p', { class: 'operations-help mute' }, 'Un límite de 0 exige aprobación para cualquier diferencia en esa moneda.'),
      currencyFields(inputs),
    ], 'Guardar tolerancia', (fields) => post('cash/policy', { tolerance: enabled.checked ? countedAmounts(fields) : null }), reload);
  }

  async function cash(id) {
    if (id === 'resumen' && !cashier()) return office();
    if (id) return cashDetail(id);
    const content = el('div', {}, empty('Cargando caja…'));
    let history = [];
    let nextBefore = null;
    let filters = new URLSearchParams();
    const drawerFilter = el('select', { name: 'drawer' });
    const exportLink = el('a', { class: 'btn sm', href: '/admin/api/cash/export' }, 'Exportar CSV');
    const filter = el('form', { class: 'filters cash-history-filters' },
      el('label', {}, 'Desde', el('input', { type: 'date', name: 'from' })),
      el('label', {}, 'Hasta', el('input', { type: 'date', name: 'to' })),
      el('label', {}, 'Caja', drawerFilter),
      cashier() ? null : el('label', {}, 'Usuario del cajero', el('input', { name: 'cashier', type: 'search' })),
      el('button', { type: 'submit', class: 'btn sm' }, 'Filtrar'),
      action('Limpiar', async () => {
        filter.reset();
        await applyFilters(new URLSearchParams());
      }), exportLink);
    async function applyFilters(next) {
      const previous = filters;
      filters = next;
      try { await load(); }
      catch (error) {
        if (filters === next) filters = previous;
        toast(error.message, 'error');
      }
    }
    filter.addEventListener('submit', (event) => {
      event.preventDefault();
      const fields = [...new FormData(filter)].map(([key, value]) => [key, value.trim()]);
      void applyFilters(new URLSearchParams(fields.filter(([, value]) => value)));
    });
    const addDrawer = (first) => form('Agregar caja', [
      first ? el('p', {}, 'Al agregar la primera caja, tendrás que abrir un turno para cobrar recargas y pagar retiros.') : null,
      el('label', {}, 'Nombre de la caja', el('input', { name: 'name', maxlength: 40, required: true })),
    ], 'Guardar caja', (fields) => post('cash/drawers', fields), load);

    async function load(before) {
      const selectedFilters = filters;
      const query = new URLSearchParams(filters);
      if (before) query.set('before', before);
      const data = await api(`/admin/api/cash?${query}`);
      if (!content.isConnected || filters !== selectedFilters) return;
      const selectedDrawer = drawerFilter.value;
      drawerFilter.replaceChildren(el('option', { value: '' }, 'Todas'), ...data.drawers.map((drawer) =>
        el('option', { value: drawer.id }, drawer.name)));
      drawerFilter.value = selectedDrawer || filters.get('drawer') || '';
      exportLink.href = `/admin/api/cash/export?${filters}`;
      history = before ? history.concat(data.history) : data.history;
      nextBefore = data.nextBefore;
      const shift = data.shift;
      const drawerRows = data.drawers.map((drawer) => row(
        el('strong', {}, drawer.name),
        drawer.shift?.pending ? chip('Pendiente de aprobación', 'warn')
          : drawer.shift?.count ? chip('Cierre en curso', 'warn')
          : drawer.occupied ? chip('En turno', 'good') : chip('Disponible', 'neutral'),
        drawer.shift?.openedBy ?? '—',
        drawer.shift ? detailLink(drawer.shift) : !shift && !drawer.occupied
          ? action('Abrir turno', () => openShift(drawer, load)) : null,
      ));
      const sections = [
        shift ? card(`Mi turno · ${shift.drawerName}`, `Abierto ${dt(shift.openedAt)}`, summary(shift),
          shift.pending ? detailLink(shift, 'Ver arqueo pendiente')
            : shift.count ? detailLink(shift, 'Continuar cierre')
              : el('div', { class: 'row' }, action('Registrar movimiento', () => adjust(shift, load)),
                action('Entregar efectivo', () => adjust(shift, load, true)),
                action('Cerrar turno', () => closeShift(shift, load), 'btn sm primary'))) : null,
        card('Cajas', !shift && drawerRows.length ? 'Selecciona una caja disponible para iniciar tu turno.' : null,
          tableBody(drawerRows.length ? stacked(['Caja', 'Estado', 'A cargo', 'Acciones'], drawerRows)
            : empty(cashier() ? 'Solicita a la administración que habilite una caja.' : 'Agrega una caja por cada cajón donde se guarda efectivo.')),
          cashier() ? null : el('div', { class: 'row' }, action('Tolerancia de arqueo', () => cashPolicy(data.tolerance, load)),
            action('Agregar caja', () => addDrawer(!data.drawers.length), 'btn primary'))),
        card('Cierres', null, el('div', {}, filter, tableBody(history.length ? stacked(['Caja', 'Cajero', 'Cierre', tabular('Diferencia Bs'),
          tabular('Diferencia USD'), 'Acciones'], history.map((item) => row(
          item.drawerName, item.openedBy, dt(item.closing.ts), ...moneyCells(item.closing.difference), detailLink(item, 'Ver cierre'),
        ))) : empty(filters.size ? 'No hay cierres con estos filtros.' : 'Los cierres de turno aparecerán aquí.')),
        nextBefore ? el('div', { class: 'card-b' }, pagedButton('Cierres anteriores', () => load(nextBefore))) : null)),
      ];
      content.replaceChildren(...sections.filter(Boolean));
    }

    view.replaceChildren(el('div', { class: 'operations-view' }, viewHeader('Caja', el('div', { class: 'row' },
      cashier() ? null : el('a', { class: 'btn sm', href: '#cash/resumen' }, 'Resumen diario'),
      pagedButton('Actualizar', () => load()))), content));
    await load();
  }

  async function cashDetail(id) {
    const content = el('div', { class: 'operations-view' }, viewHeader('Caja'), empty('Cargando turno…'));
    let movements = [];
    async function load(before) {
      const { shift, movements: page, nextBefore, transfers } = await api(`/admin/api/cash/shifts/${encodeURIComponent(id)}${before ? `?before=${before}` : ''}`);
      if (!content.isConnected) return;
      movements = before ? movements.concat(page) : page;
      content.classList.toggle('cash-print-report', Boolean(shift.closing));
      const count = shift.closing ?? shift.pending ?? shift.count;
      const review = (decision) => form(decision === 'approve' ? 'Aprobar cierre' : 'Devolver para recuento', [
        el('p', {}, decision === 'approve' ? 'El arqueo se registrará tal como lo presentó el cajero.'
          : 'El turno volverá a estar disponible para registrar movimientos y presentar otro arqueo.'),
      ], decision === 'approve' ? 'Aprobar cierre' : 'Devolver arqueo',
      () => post(`cash/shifts/${id}/review`, { decision, requestSeq: shift.pending.seq }), () => load());
      const reset = () => form('Autorizar recuento', [
        el('p', {}, 'El conteo anterior quedará en auditoría y el turno volverá a admitir movimientos.'),
        el('label', {}, 'Motivo', el('textarea', { name: 'reason', maxlength: 180, rows: 2, required: true })),
      ], 'Autorizar recuento', (fields) => post(`cash/shifts/${id}/count/reset`, { ...fields, countSeq: shift.count.seq }), () => load());
      const detailTitle = shift.closing ? 'Cierre' : shift.pending ? 'Arqueo pendiente' : shift.count ? 'Cierre en curso' : 'Turno';
      const denominations = count?.denominations ?? {};
      const denominationRows = currencies.flatMap((currency) => (denominations[currency] ?? []).map(({ unit, count: quantity }) =>
        row(currency, currencyAmount(currency, unit), quantity, currencyAmount(currency, unit * quantity))));
      const journalNames = { drawer: 'Caja', difference: 'Diferencias de caja', custody: 'Efectivo entregado' };
      content.replaceChildren(...[
        viewHeader(`${detailTitle} · ${shift.drawerName}`,
        el('div', { class: 'row' }, shift.closing ? null : pagedButton('Actualizar', () => load()),
          shift.closing ? action('Imprimir cierre', () => window.print()) : null,
          el('a', { class: 'btn sm', href: '#cash' }, 'Volver a Caja'))),
      card('Arqueo', `Turno ${shift.id} · Abierto por ${shift.openedBy} · ${dt(shift.openedAt)}`, el('div', {}, summary(shift), count
        ? el('div', { class: 'card-b operations-note' },
          el('p', {}, `${shift.closing ? 'Cerrado' : shift.pending ? 'Presentado' : 'Contado'} por ${count.by} · ${dt(count.ts)}`),
          count.countedBy ? el('p', {}, `Conteo registrado por ${count.countedBy} · ${dt(count.countedAt)}`) : null,
          count.approval ? el('p', {}, `Arqueo presentado por ${count.approval.by} · ${dt(count.approval.ts)}`) : null,
          shift.pending ? el('p', {}, `Límites de aprobación: ${moneyCells(shift.pending.tolerance).join(' · ')}`) : null,
          count.reason ? el('p', {}, el('strong', {}, 'Observación '), count.reason) : null,
          shift.count && cashier() ? el('p', {}, 'Si necesitas corregir el conteo, solicita un recuento a la administración.') : null,
          count.deliveryReference ? el('p', {}, el('strong', {}, 'Referencia de entrega '), count.deliveryReference) : null) : null),
      shift.pending && !cashier() ? el('div', { class: 'row' },
        action('Devolver para recuento', () => review('return')), action('Aprobar cierre', () => review('approve'), 'btn sm primary'))
        : shift.count ? el('div', { class: 'row' },
          cashier() ? null : action('Autorizar recuento', reset),
          action('Continuar cierre', () => closeShift(shift, load), 'btn sm primary'))
          : count ? null : action('Cerrar turno', () => closeShift(shift, load), 'btn sm primary')),
      shift.electronic ? card('Recargas electrónicas', null, electronicSummary(shift)) : null,
      transfers.length ? transfersCard(transfers, () => load()) : null,
      denominationRows.length ? card('Conteo por denominación', null, el('div', { class: 'card-b flush cash-denominations-report' }, table(
        ['Moneda', tabular('Valor unitario'), tabular('Cantidad'), tabular('Subtotal')], denominationRows))) : null,
      shift.closing?.journal?.length ? card('Asientos de cierre', 'Registro interno del ajuste y del efectivo entregado.', tableBody(table(
        ['Debe', 'Haber', tabular('Importe')], shift.closing.journal.map((entry) =>
          row(journalNames[entry.debit], journalNames[entry.credit], currencyAmount(entry.currency, entry.amountCents)))))) : null,
      shift.expected ? el('div', { class: 'cash-movement-detail' }, card('Movimientos', null, el('div', {}, tableBody(movements.length ? stacked(['Fecha', 'Operación', tabular('Importe'), 'Registrado por', 'Detalle'],
        movements.map((entry) => row(dt(entry.ts), entry.type === 'play_open' ? 'Recarga' : entry.type === 'play_paid' ? 'Pago de retiro'
          : entry.direction === 'in' ? 'Entrada de efectivo' : 'Salida de efectivo', currencyAmount(entry.currency, entry.amountCents),
        entry.by, entry.reason || [entry.method, entry.accountName, entry.reference, entry.playerId].filter(Boolean).join(' · ')))) : empty('Este turno aún no tiene movimientos.')),
      nextBefore ? el('div', { class: 'card-b' }, pagedButton('Movimientos anteriores', () => load(nextBefore))) : null))) : null,
      ].filter(Boolean));
    }

    view.replaceChildren(content);
    await load();
  }

  return { users, cash };
}
