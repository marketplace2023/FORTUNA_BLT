import { api, bolivares, el } from './api.js';

export async function initTerminal(loadGames) {
  const $ = (selector) => document.querySelector(selector);
  const panel = $('#terminalPanel');
  const games = $('#juegos');
  const login = $('#terminalLogin');
  const pin = $('#terminalPin');
  const operator = $('#terminalOperator');
  const receipt = $('#terminalReceipt');
  const cashout = $('#cashoutDialog');
  const error = $('#terminalError');
  let current;
  let catalog;
  let submitting = false;
  let refreshing = false;
  let revision = 0;
  let cashoutSession;

  function render(state) {
    if (JSON.stringify(current) === JSON.stringify(state)) return;
    if (current === undefined || state?.sessionId !== current?.sessionId) {
      pin.reset();
      if (!submitting) error.textContent = '';
    }
    current = state;
    const active = state?.status === 'active';
    panel.hidden = active;
    games.hidden = !active;
    if (active) {
      catalog ??= loadGames().catch((err) => {
        catalog = null;
        $('#grid').textContent = err.message;
      });
    } else {
      catalog = null;
      $('#grid').replaceChildren();
    }
    if (cashout.open && (!active || cashoutSession !== state.sessionId)) {
      cashout.close();
    } else if (cashout.open) {
      $('#cashoutAmount').textContent = `Saldo disponible ${bolivares(state.player.balance)}`;
    }
    $('#terminalTitle').textContent = state?.name || 'Activar terminal';
    $('#terminalMessage').textContent = !state ? 'Usa las credenciales asignadas en la agencia.'
      : state.status === 'pin' ? 'Introduce el PIN de cuatro dígitos que te entregaron en la agencia.'
      : state.receipt ? 'Sesión de juego cerrada.' : 'Terminal bloqueada. Pide una sesión en la agencia.';
    login.hidden = !!state;
    pin.hidden = state?.status !== 'pin';
    operator.hidden = !state || active;
    $('#terminalHome').hidden = !!state;

    const last = state?.receipt;
    receipt.hidden = !last;
    if (last) {
      receipt.replaceChildren(
        el('strong', {}, bolivares(last.payout)),
        el('span', {}, last.status === 'pending' ? `Para cobrar, indica en la agencia el nombre de la máquina: ${state.name}.`
          : last.status === 'paid' ? 'Retiro pagado en la agencia.' : 'Sesión cerrada sin saldo para retirar.'),
        el('code', {}, last.id),
      );
    }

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
  submit(login, async (fields) => render(await post('login', Object.fromEntries(fields))));
  submit(pin, async (fields) => render(await post('unlock', { pin: fields.get('pin'), sessionId: current.sessionId })));
  submit($('#terminalLogout'), async (fields) => {
    await post('logout', Object.fromEntries(fields));
    operator.open = false;
    render(null);
  });
  submit($('#cashoutForm'), async () => {
    const result = await post('cashout', { sessionId: cashoutSession });
    render({ name: result.name, status: 'locked', receipt: result, player: null });
  }, $('#cashoutError'));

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
