import { api, el, toast } from '/js/api.js';

export function cashOfficeViews({
  view, viewHeader, card, stacked, table, tableBody, form, pagedButton, detailLink, dt, currencyAmount, cashier,
  action, empty, row, tabular, chip, post, moneyInput, cents, moneyCells,
}) {
  const path = 'cash/office';
  const note = (label = 'Observación') => el('label', {}, label,
    el('textarea', { name: 'note', rows: 2, maxlength: 180 }));
  const dateInput = (day, max) => el('input', { type: 'date', name: 'day', value: day, max, required: true });
  const referenceInput = (label) => el('label', {}, label, el('input', { name: 'reference', maxlength: 120, required: true }));

  function receive(transfer, reload) {
    form('Confirmar recepción', [
      el('p', {}, `${transfer.destination} · ${currencyAmount(transfer.currency, transfer.amountCents)} entregados por ${transfer.by}`),
      el('label', {}, 'Efectivo recibido', moneyInput('amount')),
      note('Observación (obligatoria si hay diferencia)'),
    ], 'Guardar recepción', ({ amount, note }) => post(`${path}/transfers/${transfer.id}/receive`, {
      amountCents: cents(amount), note,
    }), reload);
  }

  function deposit(transfer, accounts, today, reload) {
    const remaining = transfer.receipt.amountCents - (transfer.depositedCents ?? 0);
    const final = el('input', { type: 'checkbox', name: 'final', checked: true });
    form('Conciliar depósito de efectivo', [
      el('p', {}, `${transfer.destination} · ${currencyAmount(transfer.currency, remaining)} por depositar`),
      el('label', {}, 'Cuenta bancaria', el('select', { name: 'accountId', required: true },
        el('option', { value: '' }, 'Seleccionar cuenta'),
        accounts.map((account) => el('option', { value: account.id }, account.name)))),
      el('label', {}, 'Importe acreditado', moneyInput('amount', '0.01')),
      el('label', {}, 'Fecha de acreditación', dateInput(today, today)),
      referenceInput('Referencia bancaria'),
      el('label', { class: 'check-label' }, final, 'Finalizar depósito de esta entrega'),
      note('Observación (obligatoria si finalizas con diferencia)'),
    ], 'Guardar depósito', ({ amount, ...fields }) => post(`${path}/transfers/${transfer.id}/deposit`, {
      ...fields, amountCents: cents(amount), final: final.checked, previous: transfer.deposits?.length ?? 0,
    }), reload);
  }

  function transfersCard(transfers, reload, officeData) {
    const sub = officeData ? 'Entregas vinculadas a cada turno y depósitos cotejados con el banco.' : null;
    const rows = transfers.map((transfer) => {
      const { receipt, deposits = [], depositClosed, currency } = transfer;
      const accounts = officeData?.accounts.filter((account) => account.currency === currency) ?? [];
      const status = depositClosed ? 'Depósito finalizado' : !receipt ? 'Por recibir' : !receipt.amountCents
        ? 'Recibido sin efectivo' : deposits.length ? 'Depósito parcial' : 'Por depositar';
      const hasDifference = Boolean(receipt?.differenceCents || deposits.some((entry) => entry.differenceCents));
      const money = (amount) => currencyAmount(currency, amount);
      const trail = [receipt && el('div', {},
        `Recibido por ${receipt.by} · ${dt(receipt.ts)} · ${money(receipt.amountCents)}`,
        receipt.differenceCents ? el('div', {}, `Diferencia de recepción ${money(receipt.differenceCents)} · ${receipt.note}`) : receipt.note),
      ...deposits.map((bank) => el('div', {}, `${bank.accountName} · ${bank.day} · ${money(bank.amountCents)} · Ref. ${bank.reference}`,
        el('div', {}, `Conciliado por ${bank.by} · ${dt(bank.ts)}`),
        bank.differenceCents ? el('div', {}, `Diferencia de depósito ${money(bank.differenceCents)} · ${bank.note}`) : bank.note))];
      return row(el('div', {}, el('strong', {}, transfer.destination),
        el('div', { class: 'mute' }, officeData ? el('a', { href: `#cash/${transfer.shiftId}` }, transfer.drawerName) : null,
          officeData ? ' · ' : null, dt(transfer.ts)),
        transfer.reference ? el('div', { class: 'mute' }, `Ref. ${transfer.reference}`) : null),
      el('span', { class: 'cash-amount' }, money(transfer.amountCents)), el('div', {}, `Entregado por ${transfer.by}`,
        el('div', { class: 'cash-trail mute' }, trail.filter(Boolean))),
      chip(status, hasDifference || !receipt ? 'warn' : depositClosed ? 'good' : 'neutral'),
      officeData && !depositClosed && receipt?.amountCents !== 0
        ? !receipt ? action('Confirmar recepción', () => receive(transfer, reload))
          : accounts.length ? action('Conciliar depósito', () => deposit(transfer, accounts, officeData.today, reload))
            : el('a', { href: '#accounting' }, 'Configurar cuenta bancaria')
        : null);
    });
    return card('Entregas de efectivo', sub, tableBody(rows.length ? stacked(
      ['Destino', tabular('Entregado'), 'Seguimiento', 'Estado', 'Acciones'], rows)
      : empty('Las entregas del turno y los depósitos conciliados aparecerán aquí.')),
    officeData || cashier() ? null : el('a', { class: 'btn sm', href: '#cash/resumen' }, 'Gestionar entregas'));
  }

  async function reconcile(id, today, reload) {
    const group = await api(`/admin/api/${path}/reconciliations/${encodeURIComponent(id)}`);
    const previous = group.reconciliation;
    const amount = moneyInput('amount');
    const fees = moneyInput('fee');
    amount.value = previous ? previous.amountCents / 100 : '';
    fees.value = (previous?.feeCents ?? 0) / 100;
    const reference = referenceInput('Referencia del extracto');
    const memo = note('Observación (obligatoria si hay diferencia)');
    reference.querySelector('input').value = previous?.reference ?? '';
    memo.querySelector('textarea').value = previous?.note ?? '';
    const balance = el('p', { class: 'operations-help', role: 'status' });
    const update = () => {
      if (amount.value === '' || fees.value === '' || !amount.validity.valid || !fees.validity.valid) {
        balance.textContent = '';
        return;
      }
      const difference = group.expectedCents - cents(amount.value) - cents(fees.value);
      balance.textContent = `Diferencia por conciliar ${currencyAmount(group.currency, difference)}`;
      memo.querySelector('textarea').required = Boolean(difference);
    };
    amount.addEventListener('input', update);
    fees.addEventListener('input', update);
    update();
    form(`Conciliar · ${group.method}`, [
      el('p', {}, `${group.accountName} · ${group.day} · ${currencyAmount(group.currency, group.expectedCents)} registrados`),
      previous?.stale ? el('p', { class: 'note' }, 'Hay recargas nuevas desde la última revisión. Verifica el total antes de guardar.') : null,
      el('details', {}, el('summary', {}, `Ver recargas (${group.payments.length})`),
        el('ul', { class: 'cash-payment-list' }, group.payments.map((entry) => el('li', {},
          `${dt(entry.ts)} · ${currencyAmount(group.currency, entry.amountCents)}`,
          entry.reference ? ` · Ref. ${entry.reference}` : null,
          entry.shiftId ? el('a', { href: `#cash/${entry.shiftId}`, onclick: ({ currentTarget }) => currentTarget.closest('dialog')?.close() }, 'Ver turno') : null)))),
      el('div', { class: 'operations-fields' }, el('label', {}, 'Importe acreditado', amount),
        el('label', {}, 'Comisiones', fees)),
      balance, el('label', {}, 'Fecha de acreditación', dateInput(previous?.day ?? today, today)),
      reference, memo,
    ], 'Guardar conciliación', ({ amount, fee, ...fields }) => post(`${path}/reconciliations/${encodeURIComponent(id)}`, {
      ...fields, amountCents: cents(amount), feeCents: cents(fee), revision: group.revision, previous: previous?.seq ?? null,
    }), reload);
  }

  async function office() {
    const content = el('div', {}, empty('Cargando resumen de caja…'));
    const date = dateInput('', null);
    const filters = el('form', { class: 'filters cash-office-filters' },
      el('label', {}, 'Fecha operativa', date), el('button', { type: 'submit', class: 'btn sm' }, 'Consultar'));
    async function load(day = date.value) {
      const query = day ? `?day=${encodeURIComponent(day)}` : '';
      const data = await api(`/admin/api/${path}${query}`);
      if (!content.isConnected) return;
      date.value = data.day;
      date.max = data.today;
      const totals = (items) => el('div', { class: 'operations-summary cash-office-totals' },
        table(['Concepto', tabular('Bolívares'), tabular('Dólares')], items));
      const difference = (label, amounts) => row(label, ...['VES', 'USD'].map((currency) => {
        const value = currencyAmount(currency, amounts[currency]);
        return amounts[currency] ? chip(value, 'warn') : value;
      }));
      const queue = (shift) => shift.pending ? chip('Por aprobar', 'warn') : shift.count
        ? chip('Cierre en curso', 'warn') : chip('Abierto', 'good');
      const boxes = [
        ...data.open.map((shift) => row(shift.drawerName, shift.openedBy, queue(shift), detailLink(shift))),
        ...data.closed.map((shift) => row(shift.drawerName, shift.openedBy,
          el('div', {}, chip('Cerrado', 'neutral'), el('div', { class: 'mute' }, dt(shift.closing.ts))), detailLink(shift, 'Ver cierre'))),
      ];
      const groupRows = data.reconciliations.map((group) => {
        const previous = group.reconciliation;
        const money = (value) => value === undefined ? '—' : currencyAmount(group.currency, value);
        const states = { matched: ['Conciliado', 'good'], difference: ['Con diferencia', 'warn'], pending: ['Pendiente', 'neutral'] };
        const display = previous?.stale ? ['Por revisar', 'warn'] : states[group.status];
        return row(el('div', {}, el('strong', {}, group.accountName),
          el('div', { class: 'mute' }, `${group.method} · ${group.day} · ${group.paymentCount} cobros`)),
        money(group.expectedCents), money(previous?.amountCents), money(previous?.feeCents),
        previous?.stale ? '—' : money(previous?.differenceCents),
        el('div', {}, chip(...display), previous ? el('div', { class: 'cash-trail mute' },
          `Ref. ${previous.reference}`, el('div', {}, previous.by)) : null),
        pagedButton(previous ? 'Revisar' : 'Conciliar', () => reconcile(group.id, data.today, load)));
      });
      content.replaceChildren(
        card('Diferencias del día', 'Fecha operativa en hora de Caracas.',
          el('div', {}, filters, totals([
            difference('Faltantes al abrir', data.openingShortages),
            difference('Sobrantes al abrir', data.openingSurpluses),
            difference('Faltantes al cerrar', data.shortages),
            difference('Sobrantes al cerrar', data.surpluses),
          ]))),
        card('Pendientes al momento', 'Incluye pendientes de días anteriores.',
          totals([
            row('Efectivo por recibir', ...moneyCells(data.pendingReceipt)),
            row('Efectivo recibido por depositar', ...moneyCells(data.pendingDeposit)),
            row('Cobros electrónicos por conciliar', ...moneyCells(data.pendingElectronic)),
            row(el('a', { href: '#terminals/retiros' }, `Retiros por pagar (${data.tickets.count})`), currencyAmount('VES', data.tickets.amountCents), '—'),
          ])),
        card('Turnos de caja', `${data.open.length} sin cerrar ahora · ${data.closed.length} cierres en la fecha consultada`,
          tableBody(boxes.length ? stacked(['Caja', 'A cargo', 'Estado', 'Acciones'], boxes) : empty('No hay turnos para mostrar.'))),
        transfersCard(data.transfers, load, data),
        card('Conciliación electrónica', 'Los importes acreditados y las comisiones se cotejan por fecha, medio, cuenta y moneda.',
          tableBody(groupRows.length ? stacked(['Cuenta y medio', tabular('Registrado'), tabular('Acreditado'), tabular('Comisiones'),
            tabular('Diferencia'), 'Estado', 'Acciones'], groupRows) : empty('Las recargas electrónicas aparecerán aquí cuando se registren.'))),
      );
    }
    filters.addEventListener('submit', (event) => {
      event.preventDefault();
      void load().catch((error) => toast(error.message, 'error'));
    });
    view.replaceChildren(el('div', { class: 'operations-view cash-office' },
      viewHeader('Resumen diario de caja', el('div', { class: 'row' },
        el('a', { class: 'btn sm', href: '#cash' }, 'Volver a Caja'), pagedButton('Actualizar', () => load()))), content));
    await load();
  }

  return { office, transfersCard };
}
