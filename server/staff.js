import { hashPassword } from './auth.js';
import { agencyId } from './terminals.js';
import { randomId } from './util.js';

export const isCashier = (user) => user.role === 'cashier';
export const panelSubject = (user) => isCashier(user) ? `${user.username}:${user.sessionVersion}` : user.username;

export function setupStaff({ store, route, fail, requireAdmin, adminLog }) {
  const users = store.state.admins;
  const view = ({ username, name, active, createdAt }) => ({ username, name, active, createdAt });
  const cashierFor = (admin, username) => {
    const user = Object.hasOwn(users, username) ? users[username] : null;
    if (!user || !isCashier(user) || user.agencyId !== agencyId(admin)) fail(404, 'Cajero no encontrado.');
    return user;
  };

  function credentials(password) {
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
      fail(400, 'La contraseña debe tener entre 10 y 128 caracteres.');
    }
    return { ...hashPassword(password), sessionVersion: randomId() };
  }

  function save(admin, user, action) {
    const previous = Object.hasOwn(users, user.username) ? users[user.username] : null;
    Object.defineProperty(users, user.username, { value: user, enumerable: true, configurable: true, writable: true });
    try { store.save(); } catch (err) {
      if (previous) users[user.username] = previous;
      else delete users[user.username];
      throw err;
    }
    adminLog(admin, action, user.username, view(user));
    return view(user);
  }

  route('GET', '/admin/api/users', (req) => {
    const admin = requireAdmin(req);
    return Object.values(users).filter((user) => isCashier(user) && user.agencyId === agencyId(admin))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')).map(view);
  });

  route('POST', '/admin/api/users', (req, _params, body) => {
    const admin = requireAdmin(req);
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!/^[a-z0-9_]{3,20}$/.test(username)) fail(400, 'Usa entre 3 y 20 letras, números o guiones bajos para el usuario.');
    if (!name || name.length > 60) fail(400, 'Introduce un nombre de hasta 60 caracteres.');
    if (Object.hasOwn(users, username)) fail(409, 'Ese usuario ya existe.');
    return save(admin, {
      username, name, agencyId: agencyId(admin), role: 'cashier', active: true,
      createdAt: new Date().toISOString(), ...credentials(body.password),
    }, 'cashier_create');
  });

  route('POST', '/admin/api/users/:username/status', (req, { username }, { active }) => {
    const admin = requireAdmin(req);
    const user = cashierFor(admin, username);
    if (typeof active !== 'boolean') fail(400, 'Selecciona un estado válido.');
    if (active === user.active) return view(user);
    return save(admin, { ...user, active, sessionVersion: randomId() }, active ? 'cashier_enable' : 'cashier_disable');
  });

  route('POST', '/admin/api/users/:username/password', (req, { username }, { password }) => {
    const admin = requireAdmin(req);
    const user = cashierFor(admin, username);
    return save(admin, { ...user, ...credentials(password) }, 'cashier_password_reset');
  });
}
