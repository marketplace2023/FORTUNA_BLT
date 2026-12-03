import { fetchBcvRates } from './bcv.js';
import { agencyId } from './terminals.js';
import { rateUnits } from '../public/js/payment-amount.js';

const sources = new Set(['bcv-usd', 'bcv-eur', 'manual']);
const defaults = { primary: 'VES', source: 'bcv-usd', effectiveOnly: false, manualUnits: null };
const caracasDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit',
});
const syncInterval = 15 * 60_000;

export function setupCurrency({ store, route, fail, requireAdmin, requirePanel = requireAdmin, fetchRates = fetchBcvRates, now = () => new Date() }) {
  let inFlight;
  let attemptedAt = null;
  let syncedAt = null;
  let unavailable = false;

  async function sync() {
    if (inFlight) return inFlight;
    if (attemptedAt !== null && now().getTime() - attemptedAt < 60_000) return;
    attemptedAt = now().getTime();
    inFlight = Promise.resolve().then(async () => {
      try {
        const { date, usd, eur } = await fetchRates();
        const previous = store.bcvRates.get(date);
        if (previous?.usd !== usd || previous?.eur !== eur) {
          store.append({ type: 'bcv_rates', date, usd, eur });
        }
        syncedAt = now().toISOString();
        unavailable = false;
      } catch (error) {
        if (!unavailable) console.warn('No se pudo consultar la tasa del BCV:', error.message);
        unavailable = true;
      } finally {
        inFlight = null;
      }
    });
    return inFlight;
  }

  function forAgency(id) {
    const saved = store.currencySettings.get(id);
    const settings = saved?.settings ?? defaults;
    const official = [...store.bcvRates.values()].sort((a, b) => b.date.localeCompare(a.date));
    const latest = official[0] ?? null;
    const selected = settings.effectiveOnly
      ? official.find((entry) => entry.date <= caracasDay.format(now()))
      : latest;
    const source = settings.source;
    const active = source === 'manual'
      ? { source, units: settings.manualUnits, date: saved.manualAt }
      : selected && { source, units: source === 'bcv-usd' ? selected.usd : selected.eur, date: selected.date };
    return { settings, active: active ?? null, latest, official, configured: Boolean(saved) };
  }

  function snapshot(id) {
    const { official, ...current } = forAgency(id);
    const history = official.slice(0, 15).flatMap(({ date, usd, eur }) => [
      { date, units: usd, source: 'bcv-usd' },
      { date, units: eur, source: 'bcv-eur' },
    ]);
    history.push(...(store.manualRates.get(id) ?? []).slice(-30));
    const dayKey = (entry) => entry.source === 'manual' ? caracasDay.format(new Date(entry.date)) : entry.date;
    history.sort((a, b) => dayKey(b).localeCompare(dayKey(a)) || b.date.localeCompare(a.date));
    return { ...current, history: history.slice(0, 30), syncedAt, unavailable };
  }

  route('GET', '/admin/api/currency', (req) => snapshot(agencyId(requirePanel(req))));
  route('POST', '/admin/api/currency/refresh', async (req) => {
    const id = agencyId(requireAdmin(req));
    await sync();
    return snapshot(id);
  });
  route('POST', '/admin/api/currency', (req, _params, body) => {
    const admin = requireAdmin(req);
    const id = agencyId(admin);
    const { primary, source, effectiveOnly, manualRate } = body;
    if ((primary !== 'USD' && primary !== 'VES') || !sources.has(source) || typeof effectiveOnly !== 'boolean') {
      fail(400, 'Selecciona una moneda y una fuente de tasa válidas.');
    }
    const previous = store.currencySettings.get(id)?.settings;
    const manualUnits = source === 'manual' ? rateUnits(manualRate) : previous?.manualUnits ?? null;
    if (source === 'manual' && !Number.isSafeInteger(manualUnits)) {
      fail(400, 'Introduce una tasa mayor que cero, con un máximo de cuatro decimales.');
    }
    const settings = { primary, source, effectiveOnly, manualUnits };
    if (!previous || Object.keys(settings).some((key) => settings[key] !== previous[key])) {
      store.append({
        type: 'admin', action: 'currency_settings', target: id, by: admin.username, agencyId: id,
        detail: { settings },
      });
    }
    return snapshot(id);
  });

  function start() {
    void sync();
    return setInterval(sync, syncInterval).unref();
  }

  return { forAgency, start };
}
