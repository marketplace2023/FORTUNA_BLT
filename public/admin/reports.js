import { api, bolivares, el } from '/js/api.js';

const caracasDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' });
const dateLabel = (day) => day.split('-').reverse().join('/');
const number = new Intl.NumberFormat('es-VE');
const count = (value, singular, plural) => `${number.format(value)} ${value === 1 ? singular : plural}`;
const cents = (value) => bolivares(value / 100);
const units = (value) => bolivares(value / 10_000);
const num = (label) => ({ label, num: true });

export async function renderReports({ view, viewHeader, kpi, card, table, currencyAmount, consolidated }) {
  const today = caracasDay.format(new Date());
  const dateInput = (name) => el('input', { type: 'date', name, max: today, value: today, required: true });
  const from = dateInput('from');
  const to = dateInput('to');
  const period = el('select', { name: 'period' },
    el('option', { value: 'daily' }, 'Hoy'),
    el('option', { value: 'weekly' }, 'Esta semana'),
    el('option', { value: 'previous-week' }, 'Semana pasada'),
    el('option', { value: 'last-seven-days' }, 'Últimos 7 días'),
    el('option', { value: 'monthly' }, 'Este mes'),
    el('option', { value: 'custom' }, 'Rango personalizado'));
  const fromField = el('label', {}, 'Desde', from);
  const toField = el('label', {}, 'Hasta', to);
  const submit = el('button', { class: 'btn primary', type: 'submit' }, 'Consultar');
  const filters = el('form', { class: 'filters' }, el('label', {}, 'Período', period), fromField, toField, submit);
  const status = el('p', { class: 'mute report-status', role: 'status' });
  const error = el('p', { class: 'err', role: 'alert', hidden: true });
  const result = el('div');
  let request;

  function updateFields() {
    const custom = period.value === 'custom';
    fromField.hidden = from.disabled = toField.hidden = to.disabled = !custom;
    submit.hidden = !custom;
  }
  period.addEventListener('change', () => {
    updateFields();
    if (period.value !== 'custom') return load();
    request?.abort();
    error.hidden = true;
    result.replaceChildren();
    status.textContent = '';
  });
  filters.addEventListener('submit', (event) => {
    event.preventDefault();
    load();
  });

  const detail = (rows) => el('dl', { class: 'report-detail' }, rows.map(([label, value]) =>
    el('div', {}, el('dt', {}, label), el('dd', {}, value))));
  const balance = (value, format) => el('span', { class: value < 0 ? 'report-negative' : null }, format(value));

  function draw(report) {
    const { summary: s, outstanding, days } = report;
    const span = report.from === report.to ? dateLabel(report.from) : `${dateLabel(report.from)} al ${dateLabel(report.to)}`;
    status.textContent = `${span} · Hora de Venezuela${consolidated ? ' · Todas las agencias' : ''}`;
    const dailyRows = days.map((day) => ({ cells: [
      dateLabel(day.day), cents(day.movedCents), cents(day.receivedEquivalent), cents(day.withdrawnCents),
      balance(day.balanceCents, cents), units(day.wageredUnits), units(day.prizeUnits), balance(day.ggrUnits, units),
    ] }));

    result.replaceChildren(
      el('section', { class: 'kpis', 'aria-label': 'Resumen del período' },
        kpi('Dinero movido', cents(s.movedCents), 'Cobros + retiros pagados'),
        kpi('Dinero recibido', cents(s.receivedEquivalent), count(s.recharges, 'recarga', 'recargas')),
        kpi('Retiros pagados', cents(s.withdrawnCents), `${count(s.withdrawals, 'pago', 'pagos')} a jugadores`),
        kpi('Balance del período', balance(s.balanceCents, cents), 'Cobros − retiros pagados')),
      el('div', { class: 'report-sections' },
        card('Cobros por moneda', 'Importes en su moneda original.',
          detail([
            ['Bolívares', cents(s.receivedVES)],
            ['Dólares', currencyAmount('USD', s.receivedUSD)],
          ])),
        card('Resultado de juego', `${count(s.rounds, 'ronda', 'rondas')} con dinero real`,
          detail([
            ['Total apostado', units(s.wageredUnits)],
            ['Premios acreditados', units(s.prizeUnits)],
            ['Resultado bruto (GGR)', balance(s.ggrUnits, units)],
          ])),
        card('Saldo por liquidar', `Al ${dateLabel(report.to)}`,
          detail([
            ['Saldo en terminales', units(outstanding.balanceUnits)],
            [`Retiros pendientes (${number.format(outstanding.pendingCount)})`, units(outstanding.pendingUnits)],
            ['Total por liquidar', units(outstanding.balanceUnits + outstanding.pendingUnits)],
          ]))),
      card('Detalle diario', 'Los cobros en USD se convierten a la tasa registrada en cada recarga.',
        dailyRows.length
          ? el('div', { class: 'card-b flush', role: 'region', 'aria-label': 'Tabla de movimientos por día', tabindex: 0 },
            table(['Fecha', num('Dinero movido'), num('Recibido'), num('Retiros pagados'), num('Balance'),
              num('Apostado'), num('Premios acreditados'), num('GGR')], dailyRows))
          : el('div', { class: 'empty' }, 'No hubo cobros, retiros pagados ni rondas reales en este período.')));
  }

  async function load() {
    request?.abort();
    const current = new AbortController();
    request = current;
    const query = new URLSearchParams(new FormData(filters));
    submit.disabled = true;
    error.hidden = true;
    result.replaceChildren();
    status.textContent = 'Cargando reporte…';
    try {
      const report = await api(`/admin/api/reports?${query}`, { signal: current.signal });
      if (current.signal.aborted || !filters.isConnected) return;
      from.max = to.max = report.today;
      draw(report);
    } catch (err) {
      if (current.signal.aborted || !filters.isConnected) return;
      status.textContent = '';
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      if (request === current) submit.disabled = false;
    }
  }

  updateFields();
  view.replaceChildren(viewHeader('Reportes'), el('div', { class: 'report-view' }, filters, status, error, result));
  await load();
}
