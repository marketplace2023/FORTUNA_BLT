import { api, bolivares, el } from './api.js';

export async function initTerminal(renderGames) {
  const $ = (selector) => document.querySelector(selector);
  const panel = $('#terminalPanel');
  const games = $('#juegos');
  const grid = $('#grid');
  const login = $('#terminalLogin');
  const pin = $('#terminalPin');
  const operator = $('#terminalOperator');
  const receipt = $('#terminalReceipt');
  const ticketAccess = $('#ticketAccess');
  const ticketForm = $('#ticketForm');
  const printTicket = $('#printTicket');
  const cashout = $('#cashoutDialog');
  const error = $('#terminalError');
  let current;
  let catalog;
  let submitting = false;
  let refreshing = false;
  let revision = 0;
  let cashoutSession;

  function updateCatalog(state) {
    if (state?.status !== 'active') {
      if (current?.status === 'active') renderGames(null);
      catalog = null;
      return;
    }
    const sessionId = state.player.sessionId;
    const version = state.catalogVersion;
    if (catalog?.sessionId === sessionId && catalog.version === version) return;
    if (current?.player?.sessionId !== sessionId) renderGames(null);
    const request = { sessionId, version };
    catalog = request;
    api(`/api/games?version=${version}`).then((list) => {
      if (catalog === request) renderGames(list);
    }).catch((err) => {
      if (catalog !== request) return;
      catalog = null;
      if (err.status !== 409) grid.textContent = err.message;
    });
  }

  function render(state) {
    updateCatalog(state);
    if (JSON.stringify(current) === JSON.stringify(state)) return;
    if (current === undefined || state?.sessionId !== current?.sessionId || state?.status !== current?.status) {
      pin.reset();
      ticketForm.reset();
      ticketAccess.open = state?.status === 'ticket';
      if (!submitting) error.textContent = '';
    }
    current = state;
    const active = state?.status === 'active';
    panel.hidden = active;
    games.hidden = !active;
    document.body.classList.toggle('terminal-cabinet', active);
    if (cashout.open && (!active || cashoutSession !== state.player.sessionId)) {
      cashout.close();
    } else if (cashout.open) {
      $('#cashoutAmount').textContent = `Saldo disponible ${bolivares(state.player.balance)}`;
    }
    const last = state?.receipt;
    const showTicket = !!last?.ticket;
    $('#terminalTitle').textContent = state?.name || 'Activar terminal';
    $('#terminalMessage').textContent = !state ? 'Usa las credenciales asignadas en la agencia.'
      : last?.ticket ? 'Toma una foto del ticket completo antes de pulsar Listo.'
      : last ? 'Sesión cerrada sin saldo para retirar.'
      : state.status === 'pin' ? 'Introduce el PIN de cuatro dígitos que te entregaron en la agencia.'
      : state.status === 'ticket' ? 'Introduce el ticket con el que reanudaste esta sesión.'
      : 'Terminal bloqueada. Introduce el PIN que te entregaron en la agencia.';
    login.hidden = !!state;
    pin.hidden = showTicket || (state?.status !== 'locked' && state?.status !== 'pin');
    ticketAccess.hidden = !state || active || showTicket;
    operator.hidden = !state || active || showTicket;
    $('#terminalHome').hidden = !!state;

    receipt.hidden = !showTicket;
    document.body.classList.toggle('ticket-visible', showTicket);
    $('#ticketCopy').replaceChildren(...(showTicket ? [
      el('h2', {}, 'Ticket de saldo'),
      el('strong', { class: 'ticket-amount' }, bolivares(last.payout)),
      el('div', { class: 'ticket-credentials' },
        el('div', {}, el('span', {}, 'Referencia'), el('code', { id: 'ticketReference' }, last.reference)),
        el('div', {}, el('span', {}, 'Código'), el('code', { id: 'ticketCode' }, last.code)),
      ),
      el('dl', { class: 'ticket-meta' },
        el('dt', {}, 'Agencia'), el('dd', {}, last.agency),
        el('dt', {}, 'Terminal'), el('dd', {}, last.name),
        el('dt', {}, 'Emitido'), el('dd', {}, new Date(last.closedAt).toLocaleString('es-VE')),
      ),
      el('p', {}, 'Úsalo una sola vez para reanudar en una terminal libre de esta agencia o para cobrar en caja. Guarda el código en privado.'),
    ] : []));
    $('#account').replaceChildren(...(active ? [
      el('span', { class: 'user' }, state.name),
      el('span', { class: 'balance' }, bolivares(state.player.balance)),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => showCashout(state.player) }, 'Retirar saldo'),
    ] : []));
  }

  function showCashout(player) {
    cashoutSession = player.sessionId;
    $('#cashoutAmount').textContent = `Saldo disponible ${bolivares(player.balance)}`;
    $('#cashoutError').textContent = '';
    cashout.showModal();
  }

  async function refresh() {
    if (submitting || refreshing) return;
    refreshing = true;
    const started = revision;
    try {
      const state = await api('/api/terminal');
      if (started === revision) render(state);
    } finally {
      refreshing = false;
    }
  }

  function submit(form, action, feedback = error) {
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submitting) return;
      submitting = true;
      revision++;
      feedback.textContent = '';
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await action(new FormData(form));
        form.reset();
      } catch (err) {
        feedback.textContent = err.message;
      } finally {
        submitting = false;
        button.disabled = false;
        refresh().catch(() => {});
      }
    };
  }
  const post = (action, body) => api(`/api/terminal/${action}`, { method: 'POST', body });
  printTicket.onclick = () => window.print();
  submit(login, async (fields) => render(await post('login', Object.fromEntries(fields))));
  submit(pin, async (fields) => render(await post('unlock', { pin: fields.get('pin'), sessionId: current.sessionId })));
  submit(ticketForm, async (fields) => render(await post('resume', Object.fromEntries(fields))));
  submit($('#dismissTicket'), async () => render(await post('dismiss-receipt', { reference: current.receipt?.reference })));
  submit($('#terminalLogout'), async (fields) => {
    await post('logout', Object.fromEntries(fields));
    operator.open = false;
    render(null);
  });
  submit($('#cashoutForm'), async () => render(await post('cashout', { sessionId: cashoutSession })), $('#cashoutError'));

  const site = await api('/api/site');
  document.querySelector('[data-site]').textContent = site.name;
  document.title = `Terminal · ${site.name}`;
  const check = () => refresh().catch((err) => {
    if (current === undefined) {
      error.textContent = err.message;
      panel.hidden = false;
    }
  });
  await check();
  setInterval(() => { if (!document.hidden) check(); }, 2500);
  window.addEventListener('pageshow', check);
}
