/** UI and wallet regression checks using Playwright, Edge and a temporary ledger. */
import { arcadeSkins } from '../public/js/slot-arcade-round.js';

const gameId = process.argv[2] ?? 'koi-dorado';
if (['koi-dorado', 'panda-zen'].includes(gameId)) await import('./test-koi-arcade.mjs');
else if (arcadeSkins[gameId]) await import('./test-themed-arcade.mjs');
else throw new Error(`No hay prueba de gabinete para ${gameId}`);
