import { readFileSync } from 'node:fs';
import { get } from 'node:https';
import tls from 'node:tls';

const url = 'https://www.bcv.org.ve/';
const maxBytes = 1_000_000;
// The BCV sends an incomplete chain. Use the issuer and cross-sign from
// https://www.sectigo.com/knowledge-base/detail/Sectigo-Public-Intermediates-and-Roots
// to build the chain to a trusted root, with hostname verification.
const ca = [
  ...(tls.getCACertificates?.('default') ?? tls.rootCertificates),
  readFileSync(new URL('./certs/bcv-intermediates.pem', import.meta.url), 'utf8'),
];

export function parseBcvRates(html) {
  function rate(id, symbol) {
    const opening = new RegExp(`<div\\b[^>]*\\sid=["']${id}["'][^>]*>`, 'i').exec(html);
    const block = opening && html.slice(opening.index + opening[0].length)
      .split(/<div\b[^>]*\sid=|Fecha\s+Valor:/i, 1)[0];
    const value = block?.match(/<strong\b[^>]*>([^<]+)<\/strong>/i)?.[1].trim();
    if (!block?.includes(symbol) || !/^\d+(?:\.\d{3})*,\d+$/.test(value)) {
      throw new Error(`El BCV no publicó una tasa válida para ${symbol}.`);
    }
    const units = Math.round(Number(value.replaceAll('.', '').replace(',', '.')) * 10_000);
    if (!Number.isSafeInteger(units) || units <= 0) throw new Error(`Tasa del BCV fuera de rango para ${symbol}.`);
    return units;
  }

  const date = html.match(/Fecha\s+Valor:\s*<span\b[^>]*\bcontent=["'](\d{4}-\d{2}-\d{2})T/i)?.[1];
  const day = new Date(date);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    throw new Error('El BCV no publicó una fecha de vigencia válida.');
  }
  return { date, usd: rate('dolar', 'USD'), eur: rate('euro', 'EUR') };
}

export function fetchBcvRates() {
  return new Promise((resolve, reject) => {
    const request = get(url, { ca, signal: AbortSignal.timeout(10_000) }, async (response) => {
      try {
        if (response.statusCode !== 200) throw new Error(`BCV respondió HTTP ${response.statusCode}.`);
        let html = '';
        response.setEncoding('utf8');
        for await (const chunk of response) {
          html += chunk;
          if (html.length > maxBytes) throw new Error('La respuesta del BCV supera el tamaño esperado.');
        }
        resolve(parseBcvRates(html));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.on('error', reject);
  });
}
