import { api, el, toast } from '/js/api.js';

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
    const { cashRecharges, manualIn, paidWithdrawals, manualOut } = shift.breakdown;
    const rows = [row('Fondo inicial', ...moneyCells(shift.initial)),
      row('+ Recargas en efectivo', ...moneyCells(cashRecharges)), row('+ Entradas manuales', ...moneyCells(manualIn)),
      row('− Retiros pagados', ...moneyCells(paidWithdrawals)), row('− Salidas manuales', ...moneyCells(manualOut)),
      row(...['Efectivo esperado', ...moneyCells(shift.expected)]
        .map((value) => el('strong', {}, value)))];
    const count = shift.closing ?? shift.pending;
    if (count) {
      rows.push(row('Efectivo contado', ...moneyCells(count.counted)),
        row('Diferencia', ...moneyCells(count.difference).map((amount, i) =>
          count.difference[currencies[i]] ? chip(amount, 'warn') : amount)));
      if (count.retained) rows.push(row('Efectivo entregado', ...moneyCells(count.delivered)),
        row('Fondo para el siguiente turno', ...moneyCells(count.retained)));
    }
    const body = tableBody(table(['Concepto', tabular('Bolívares'), tabular('Dólares')], rows));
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
    for (const currency of currencies) {
      if (drawer.retained) inputs[currency].value = drawer.retained[currency] / 100;
    }
    form(`Abrir turno · ${drawer.name}`, [
      el('p', {}, drawer.retained
        ? 'Confirma el fondo que dejó el turno anterior. Si el importe contado es distinto, corrígelo antes de abrir.'
        : 'Indica el efectivo que queda como fondo inicial. Escribe 0 si no hay fondo en una moneda.'),
      currencyFields(inputs),
    ], 'Abrir turno', (fields) => post('cash/shifts', { drawerId: drawer.id, initial: countedAmounts(fields) }), reload);
  }

  function adjust(shift, reload) {
    const requestId = newRequestId();
    form('Registrar movimiento de efectivo', [
      el('label', {}, 'Movimiento', el('select', { name: 'direction' },
        el('option', { value: 'in' }, 'Entrada de efectivo'), el('option', { value: 'out' }, 'Salida de efectivo'))),
      el('label', {}, 'Moneda', el('select', { name: 'currency' }, currencies.map((currency) =>
        el('option', { value: currency }, currencyLabels[currency])))),
      el('label', {}, 'Importe', moneyInput('amount', '0.01')),
      el('label', {}, 'Motivo', el('textarea', { name: 'reason', maxlength: 180, rows: 2, required: true })),
    ], 'Registrar movimiento', ({ direction, currency, amount, reason }) => post(`cash/shifts/${shift.id}/movements`, {
      direction, currency, amountCents: cents(amount), reason, requestId,
    }), reload);
  }

  function denominationCounter(currency, total, update) {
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
      update();
    }
    list.addEventListener('input', sync);
    list.addEventListener('invalid', () => { toggle.open = true; }, true);
    toggle.append(list, add, message);
    return { toggle, values };
  }

  function closeShift(shift, reload) {
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    const retained = Object.fromEntries(currencies.map((currency) => {
      const input = moneyInput(`retained-${currency}`);
      input.required = false;
      return [currency, input];
    }));
    const deliveryReference = el('input', { name: 'deliveryReference', maxlength: 120 });
    const delivered = el('p', { class: 'operations-help mute', role: 'status' });
    const reason = el('textarea', { name: 'reason', maxlength: 180, rows: 2 });
    const difference = el('p', { class: 'operations-help mute', role: 'status' });
    const reasonLabel = el('span', {}, 'Motivo (opcional)');
    const update = () => {
      const valid = currencies.every((currency) => inputs[currency].value && inputs[currency].validity.valid);
      const values = valid && currencies.map((currency) => cents(inputs[currency].value) - shift.expected[currency]);
      difference.textContent = values ? `Diferencia del arqueo: ${values.map((value, i) => currencyAmount(currencies[i], value)).join(' · ')}` : '';
      reason.required = Boolean(values && values.some(Boolean));
      reasonLabel.textContent = reason.required ? 'Motivo de la diferencia' : 'Motivo (opcional)';
      const hasFund = currencies.some((currency) => retained[currency].value !== '');
      for (const currency of currencies) {
        retained[currency].required = hasFund;
        retained[currency].setCustomValidity(retained[currency].value && cents(retained[currency].value) > cents(inputs[currency].value)
          ? 'El fondo no puede superar el efectivo contado.' : '');
      }
      delivered.textContent = valid && hasFund && currencies.every((currency) => retained[currency].value && retained[currency].validity.valid)
        ? `Efectivo a entregar: ${currencies.map((currency) =>
          currencyAmount(currency, cents(inputs[currency].value) - cents(retained[currency].value))).join(' · ')}` : '';
    };
    for (const input of [...Object.values(inputs), ...Object.values(retained)]) input.addEventListener('input', update);
    const counters = currencies.map((currency) => denominationCounter(currency, inputs[currency], update));
    const funds = el('div', { class: 'operations-fields' }, currencies.map((currency) =>
      el('label', {}, `Fondo siguiente · ${currency}`, retained[currency])));
    form(`Cerrar turno · ${shift.drawerName}`, [
      summary(shift),
      el('details', { class: 'cash-close-payments', open: true }, el('summary', {}, 'Recargas electrónicas'), electronicSummary(shift)),
      currencyFields(inputs), ...counters.map(({ toggle }) => toggle), difference,
      el('label', {}, reasonLabel, reason),
      el('div', {}, el('h3', {}, 'Entrega y fondo siguiente'),
        el('p', { class: 'operations-help mute' }, 'Deja ambos importes en blanco si no vas a registrar la entrega. Escribe 0 si vas a entregar todo.')),
      funds, delivered, el('label', {}, 'Referencia de entrega (opcional)', deliveryReference),
    ], 'Confirmar cierre', async (fields) => {
      const denominations = Object.fromEntries(currencies.map((currency, i) => [currency, counters[i].values()]).filter(([, rows]) => rows.length));
      const result = await post(`cash/shifts/${shift.id}/close`, {
        revision: shift.revision, counted: countedAmounts(fields), reason: fields.reason, denominations,
        retained: retained.VES.value === '' ? undefined : Object.fromEntries(currencies.map((currency) => [currency, cents(retained[currency].value)])),
        deliveryReference: fields.deliveryReference,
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
          : drawer.occupied ? chip('En turno', 'good') : chip('Disponible', 'neutral'),
        drawer.shift?.openedBy ?? '—',
        drawer.shift ? detailLink(drawer.shift) : !shift && !drawer.occupied
          ? action('Abrir turno', () => openShift(drawer, load)) : null,
      ));
      const sections = [
        shift ? card(`Mi turno · ${shift.drawerName}`, `Abierto ${dt(shift.openedAt)}`, summary(shift),
          shift.pending ? detailLink(shift, 'Ver arqueo pendiente')
            : el('div', { class: 'row' }, action('Registrar movimiento', () => adjust(shift, load)),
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

    view.replaceChildren(el('div', { class: 'operations-view' }, viewHeader('Caja', pagedButton('Actualizar', () => load())), content));
    await load();
  }

  async function cashDetail(id) {
    const content = el('div', { class: 'operations-view' }, viewHeader('Caja'), empty('Cargando turno…'));
    let movements = [];
    async function load(before) {
      const { shift, movements: page, nextBefore } = await api(`/admin/api/cash/shifts/${encodeURIComponent(id)}${before ? `?before=${before}` : ''}`);
      if (!content.isConnected) return;
      movements = before ? movements.concat(page) : page;
      content.classList.toggle('cash-print-report', Boolean(shift.closing));
      const count = shift.closing ?? shift.pending;
      const review = (decision) => form(decision === 'approve' ? 'Aprobar cierre' : 'Devolver para recuento', [
        el('p', {}, decision === 'approve' ? 'El arqueo se registrará tal como lo presentó el cajero.'
          : 'El turno volverá a estar disponible para registrar movimientos y presentar otro arqueo.'),
      ], decision === 'approve' ? 'Aprobar cierre' : 'Devolver arqueo',
      () => post(`cash/shifts/${id}/review`, { decision, requestSeq: shift.pending.seq }), () => load());
      const detailTitle = shift.closing ? 'Cierre' : shift.pending ? 'Arqueo pendiente' : 'Turno';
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
          el('p', {}, `${shift.closing ? 'Cerrado' : 'Presentado'} por ${count.by} · ${dt(count.ts)}`),
          count.approval ? el('p', {}, `Arqueo presentado por ${count.approval.by} · ${dt(count.approval.ts)}`) : null,
          shift.pending ? el('p', {}, `Límites de aprobación: ${moneyCells(shift.pending.tolerance).join(' · ')}`) : null,
          count.reason ? el('p', {}, el('strong', {}, 'Observación '), count.reason) : null,
          count.deliveryReference ? el('p', {}, el('strong', {}, 'Referencia de entrega '), count.deliveryReference) : null) : null),
      shift.pending && !cashier() ? el('div', { class: 'row' },
        action('Devolver para recuento', () => review('return')), action('Aprobar cierre', () => review('approve'), 'btn sm primary'))
        : count ? null : action('Cerrar turno', () => closeShift(shift, load), 'btn sm primary')),
      card('Recargas electrónicas', null, electronicSummary(shift)),
      denominationRows.length ? card('Conteo por denominación', null, tableBody(table(
        ['Moneda', tabular('Valor unitario'), tabular('Cantidad'), tabular('Subtotal')], denominationRows))) : null,
      shift.closing?.journal?.length ? card('Asientos de cierre', 'Registro interno del ajuste y del efectivo entregado.', tableBody(table(
        ['Debe', 'Haber', tabular('Importe')], shift.closing.journal.map((entry) =>
          row(journalNames[entry.debit], journalNames[entry.credit], currencyAmount(entry.currency, entry.amountCents)))))) : null,
      el('div', { class: 'cash-movement-detail' }, card('Movimientos', null, el('div', {}, tableBody(movements.length ? stacked(['Fecha', 'Operación', tabular('Importe'), 'Registrado por', 'Detalle'],
        movements.map((entry) => row(dt(entry.ts), entry.type === 'play_open' ? 'Recarga' : entry.type === 'play_paid' ? 'Pago de retiro'
          : entry.direction === 'in' ? 'Entrada de efectivo' : 'Salida de efectivo', currencyAmount(entry.currency, entry.amountCents),
        entry.by, entry.reason || [entry.method, entry.accountName, entry.reference, entry.playerId].filter(Boolean).join(' · ')))) : empty('Este turno aún no tiene movimientos.')),
      nextBefore ? el('div', { class: 'card-b' }, pagedButton('Movimientos anteriores', () => load(nextBefore))) : null))),
      ].filter(Boolean));
    }

    view.replaceChildren(content);
    await load();
  }

  return { users, cash };
}
