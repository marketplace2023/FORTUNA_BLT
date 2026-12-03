export const MAX_RECHARGE = 1_000_000;
export const isCashMethod = (method) => method.normalize('NFC').trim().toLowerCase() === 'efectivo';

function decimalUnits(value, scale) {
  if (typeof value !== 'number') return NaN;
  const units = Math.round(value * scale);
  return Number.isSafeInteger(units) && units > 0 && units / scale === value ? units : NaN;
}

export const rateUnits = (rate) => decimalUnits(rate, 10_000);

export function paymentAmounts(currency, amount, rate) {
  const amountCents = decimalUnits(amount, 100);
  if (!Number.isSafeInteger(amountCents)) {
    throw new RangeError('Introduce un importe mayor que cero, con un máximo de dos decimales.');
  }

  let appliedRate = null;
  let creditCents = BigInt(amountCents);
  if (currency === 'USD') {
    appliedRate = rateUnits(rate);
    if (!Number.isSafeInteger(appliedRate)) {
      throw new RangeError('Introduce una tasa en bolívares por dólar, mayor que cero y con un máximo de cuatro decimales.');
    }
    creditCents = (creditCents * BigInt(appliedRate) + 5000n) / 10_000n;
  }
  if (creditCents < 1n || creditCents > BigInt(MAX_RECHARGE * 100)) {
    throw new RangeError('La recarga debe estar entre Bs 0,01 y Bs 1.000.000.');
  }
  return { amountCents, rateUnits: appliedRate, creditCents: Number(creditCents) };
}
