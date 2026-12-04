export function bindLobbyKey(back = () => document.querySelector('a[aria-label="Volver al lobby"]')?.click()) {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.repeat && (event.key === 'Enter' || event.key === ' ') && event.target.matches('button, a')) {
      event.preventDefault();
      return;
    }
    if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (!event.repeat) back();
  });
}
