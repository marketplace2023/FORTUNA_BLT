const directions = {
  ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1],
};

const groupSelector = '[data-arrow-nav]';

export const shortcuts = [
  ['H', '#keyboardHelp', 'Ver atajos'],
  ['M', '#menuBtn', 'Abrir el menú'],
  ['S', '#soundBtn', 'Activar o silenciar el sonido'],
  ['G', '#spin', 'Girar o recuperar un giro pendiente'],
  ['U', '#undo', 'Deshacer'],
  ['D', '#double', 'Doblar'],
  ['R', '#repeat', 'Repetir'],
  ['L', '#clear', 'Limpiar'],
];

function selectTabStop(group, selected) {
  for (const button of group.querySelectorAll('button')) button.tabIndex = button === selected ? 0 : -1;
}

export function updateBettingTabStops(board) {
  for (const group of board.querySelectorAll(groupSelector)) {
    const enabled = [...group.querySelectorAll('button:enabled')];
    if (!enabled.length) continue;
    const selected = enabled.find((button) => button.tabIndex === 0)
      ?? enabled.find((button) => button.getAttribute('aria-pressed') === 'true') ?? enabled[0];
    selectTabStop(group, selected);
  }
}

function moveFocus(group, current, [axis, sign]) {
  const horizontal = axis === 'x';
  const origin = current.getBoundingClientRect();
  let nearest, best = Infinity;
  for (const button of group.querySelectorAll('button:enabled')) {
    if (button === current) continue;
    const rect = button.getBoundingClientRect();
    const distance = horizontal
      ? (rect.left + rect.width / 2) - (origin.left + origin.width / 2)
      : (rect.top + rect.height / 2) - (origin.top + origin.height / 2);
    if (distance * sign <= 1) continue;
    const drift = horizontal
      ? Math.max(0, origin.top - rect.bottom, rect.top - origin.bottom)
      : Math.max(0, origin.left - rect.right, rect.left - origin.right);
    const centerDrift = horizontal
      ? (rect.top + rect.height / 2) - (origin.top + origin.height / 2)
      : (rect.left + rect.width / 2) - (origin.left + origin.width / 2);
    const score = Math.abs(distance) + 4 * drift + .25 * Math.abs(centerDrift);
    if (score < best) { nearest = button; best = score; }
  }
  nearest?.focus();
}

export function bindRouletteKeyboard(game, board) {
  const actions = new Map(shortcuts.map(([key, selector]) => {
    const button = game.querySelector(selector);
    button.setAttribute('aria-keyshortcuts', `Shift+${key}`);
    return [key, button];
  }));

  board.addEventListener('focusin', ({ target }) => {
    const group = target.closest(groupSelector);
    if (group && target.matches('button')) selectTabStop(group, target);
  });

  document.addEventListener('keydown', (event) => {
    const { target, key } = event;
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
      document.querySelector('dialog[open]') || target.closest('select, input, textarea, [contenteditable]')) return;
    if (target !== document.body && !game.contains(target)) return;

    const group = target.closest(groupSelector);
    const direction = directions[key];
    if (!event.shiftKey && Array.isArray(direction) && group && target.matches('button')) {
      event.preventDefault();
      moveFocus(group, target, direction);
      return;
    }

    const chip = !event.shiftKey && group && /^[1-9]$/.test(key)
      ? board.querySelectorAll('#chips button')[Number(key) - 1] : null;
    const button = chip ?? (event.shiftKey ? actions.get(key.toUpperCase()) : null);
    if (!button) return;
    event.preventDefault();
    if (!event.repeat && !button.disabled) button.click();
  });
}
