let playSession;
const gamePage = location.pathname.startsWith('/play/');

export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (playSession) headers['X-Play-Session'] = playSession;
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers,
    signal,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 423 && gamePage) location.replace('/terminal');
    const err = new Error(data?.error || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (gamePage && path === '/api/me') {
    if (playSession && data?.sessionId !== playSession) location.replace('/terminal');
    if (!playSession && data?.sessionId) {
      playSession = data.sessionId;
      for (const link of document.querySelectorAll('a[href="/"]')) link.href = '/terminal';
      const check = () => api('/api/me').catch(() => {});
      window.addEventListener('pageshow', check);
      window.addEventListener('focus', check);
      setInterval(() => { if (!document.hidden) check(); }, 4000);
    }
  }
  return data;
}

const nf = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n) => nf.format(n ?? 0);
const cash = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const bolivares = (n) => `Bs ${cash.format(n)}`;

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}

export function toast(msg, kind = 'info', { replaceDuplicate = false } = {}) {
  let box = document.querySelector('.toasts');
  if (!box) { box = el('div', { class: 'toasts' }); document.body.append(box); }
  const t = el('div', { class: `toast toast-${kind}` }, msg);
  const duplicate = replaceDuplicate && Array.from(box.children)
    .find((item) => item.classList.contains(`toast-${kind}`) && item.textContent === t.textContent);
  if (duplicate) duplicate.replaceWith(t);
  else box.append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}
