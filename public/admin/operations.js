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
    const rows = [row('Fondo inicial', ...moneyCells(shift.initial)), row('Entradas de efectivo', ...moneyCells(shift.inflows)),
      row('Salidas de efectivo', ...moneyCells(shift.outflows)), row(...['Efectivo esperado', ...moneyCells(shift.expected)]
        .map((value) => el('strong', {}, value)))];
    if (shift.closing) rows.push(row('Efectivo contado', ...moneyCells(shift.closing.counted)),
      row('Diferencia', ...moneyCells(shift.closing.difference).map((amount, i) =>
        shift.closing.difference[currencies[i]] ? chip(amount, 'warn') : amount)));
    const body = tableBody(table(['Concepto', tabular('Bolívares'), tabular('Dólares')], rows));
    body.classList.add('operations-summary');
    return body;
  }

  function openShift(drawer, reload) {
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    form(`Abrir turno · ${drawer.name}`, [
      el('p', {}, 'Indica el efectivo que queda como fondo inicial. Escribe 0 si no hay fondo en una moneda.'),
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

  function closeShift(shift, reload) {
    const inputs = { VES: moneyInput('VES'), USD: moneyInput('USD') };
    const reason = el('textarea', { name: 'reason', maxlength: 180, rows: 2 });
    const difference = el('p', { class: 'operations-help mute', role: 'status' });
    const reasonLabel = el('span', {}, 'Motivo (opcional)');
    const update = () => {
      const valid = currencies.every((currency) => inputs[currency].value && inputs[currency].validity.valid);
      const values = valid && currencies.map((currency) => cents(inputs[currency].value) - shift.expected[currency]);
      difference.textContent = values ? `Diferencia del arqueo: ${values.map((value, i) => currencyAmount(currencies[i], value)).join(' · ')}` : '';
      reason.required = Boolean(values && values.some(Boolean));
      reasonLabel.textContent = reason.required ? 'Motivo de la diferencia' : 'Motivo (opcional)';
    };
    for (const input of Object.values(inputs)) input.addEventListener('input', update);
    form(`Cerrar turno · ${shift.drawerName}`, [
      el('p', {}, `Efectivo esperado: ${moneyCells(shift.expected).join(' · ')}. Ingresa los importes contados.`),
      currencyFields(inputs), difference,
      el('label', {}, reasonLabel, reason),
    ], 'Confirmar cierre', (fields) => post(`cash/shifts/${shift.id}/close`, {
      revision: shift.revision, counted: countedAmounts(fields), reason: fields.reason,
    }), reload);
  }

  async function cash(id) {
    if (id) return cashDetail(id);
    const content = el('div', {}, empty('Cargando caja…'));
    let history = [];
    let nextBefore = null;
    const addDrawer = (first) => form('Agregar caja', [
      first ? el('p', {}, 'Al agregar la primera caja, tendrás que abrir un turno para cobrar recargas y pagar retiros.') : null,
      el('label', {}, 'Nombre de la caja', el('input', { name: 'name', maxlength: 40, required: true })),
    ], 'Guardar caja', (fields) => post('cash/drawers', fields), load);

    async function load(before) {
      const data = await api(`/admin/api/cash${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      if (!content.isConnected) return;
      history = before ? history.concat(data.history) : data.history;
      nextBefore = data.nextBefore;
      const shift = data.shift;
      const drawerRows = data.drawers.map((drawer) => row(
        el('strong', {}, drawer.name),
        drawer.occupied ? chip('En turno', 'good') : chip('Disponible', 'neutral'),
        drawer.shift?.openedBy ?? '—',
        drawer.shift ? detailLink(drawer.shift) : !shift && !drawer.occupied
          ? action('Abrir turno', () => openShift(drawer, load)) : null,
      ));
      const sections = [
        shift ? card(`Mi turno · ${shift.drawerName}`, `Abierto ${dt(shift.openedAt)}`, summary(shift),
          el('div', { class: 'row' }, action('Registrar movimiento', () => adjust(shift, load)),
            action('Cerrar turno', () => closeShift(shift, load), 'btn sm primary'))) : null,
        card('Cajas', !shift && drawerRows.length ? 'Selecciona una caja disponible para iniciar tu turno.' : null,
          tableBody(drawerRows.length ? stacked(['Caja', 'Estado', 'A cargo', 'Acciones'], drawerRows)
            : empty(cashier() ? 'Solicita a la administración que habilite una caja.' : 'Agrega una caja por cada cajón donde se guarda efectivo.')),
          cashier() ? null : action('Agregar caja', () => addDrawer(!data.drawers.length), 'btn primary')),
        card('Cierres', null, el('div', {}, tableBody(history.length ? stacked(['Caja', 'Cajero', 'Cierre', tabular('Diferencia Bs'),
          tabular('Diferencia USD'), 'Acciones'], history.map((item) => row(
          item.drawerName, item.openedBy, dt(item.closing.ts), ...moneyCells(item.closing.difference), detailLink(item, 'Ver cierre'),
        ))) : empty('Los cierres de turno aparecerán aquí.')),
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
      content.replaceChildren(viewHeader(`${shift.closing ? 'Cierre' : 'Turno'} · ${shift.drawerName}`,
        el('div', { class: 'row' }, shift.closing ? null : pagedButton('Actualizar', () => load()),
          el('a', { class: 'btn sm', href: '#cash' }, 'Volver a Caja'))),
      card('Arqueo', `Abierto por ${shift.openedBy} · ${dt(shift.openedAt)}`, el('div', {}, summary(shift), shift.closing
        ? el('div', { class: 'card-b operations-note' },
          el('p', {}, `Cerrado por ${shift.closing.by} · ${dt(shift.closing.ts)}`),
          shift.closing.reason ? el('p', {}, el('strong', {}, 'Observación '), shift.closing.reason) : null) : null),
      shift.closing ? null : action('Cerrar turno', () => closeShift(shift, load), 'btn sm primary')),
      card('Recargas por medio de pago', null, tableBody(shift.recharges.length
        ? table(['Medio', 'Moneda', tabular('Total')], shift.recharges.map(({ method, currency, amountCents }) => row(
          method, currency, currencyAmount(currency, amountCents),
        ))) : empty('Este turno aún no tiene recargas.'))),
      card('Movimientos', null, el('div', {}, tableBody(movements.length ? stacked(['Fecha', 'Operación', tabular('Importe'), 'Registrado por', 'Detalle'],
        movements.map((entry) => row(dt(entry.ts), entry.type === 'play_open' ? 'Recarga' : entry.type === 'play_paid' ? 'Pago de retiro'
          : entry.direction === 'in' ? 'Entrada de efectivo' : 'Salida de efectivo', currencyAmount(entry.currency, entry.amountCents),
        entry.by, entry.reason || [entry.method, entry.playerId].filter(Boolean).join(' · ')))) : empty('Este turno aún no tiene movimientos.')),
      nextBefore ? el('div', { class: 'card-b' }, pagedButton('Movimientos anteriores', () => load(nextBefore))) : null)));
    }

    view.replaceChildren(content);
    await load();
  }

  return { users, cash };
}
