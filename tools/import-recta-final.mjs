import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const source = process.argv[2];
if (!source) throw new Error('Uso: node tools/import-recta-final.mjs <carpeta 4000>');

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const assets = path.join(root, 'public', 'assets', 'recta-final');
const videos = path.join(root, 'public', 'video', 'recta-final');
const manifest = path.join(root, 'server', 'games', 'recta-final-results.json');
const durationsFile = path.join(root, 'server', 'games', 'recta-final-durations.json');
const files = new Map((await readdir(source)).map(name => [name.toLowerCase(), path.join(source, name)]));
const ids = [...files.keys()].flatMap(name => name.match(/^(\d{2})-4\.mpg$/)?.[1] ?? []).sort();
if (ids.length !== 93) throw new Error(`Se esperaban 93 carreras numeradas, se encontraron ${ids.length}`);

const races = await Promise.all(ids.map(async (id, index) => {
  if (Number(id) !== index + 1 || !files.has(`${id}.bmp`) || !files.has(`${id}.json`)) {
    throw new Error(`Falta el video, la foto o el JSON de la carrera ${index + 1}`);
  }
  const { winner, place, show } = JSON.parse(await readFile(files.get(`${id}.json`), 'utf8'));
  const podium = [winner, place, show];
  if (new Set(podium).size !== 3 || podium.some(horse => !Number.isInteger(horse) || horse < 1 || horse > 8)) {
    throw new Error(`Podio inválido en la carrera ${id}`);
  }
  return { id, winner, place, show };
}));

async function convert(input, output, args) {
  const temp = output.replace(/\.(\w+)$/, '.tmp.$1');
  try {
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '1',
      '-i', input, ...args, temp]);
    await rename(temp, output);
  } catch (error) {
    await rm(temp, { force: true });
    throw new Error(`No se pudo convertir ${path.basename(input)}: ${error.stderr || error.message}`);
  }
}

await Promise.all([assets, videos].map(dir => mkdir(dir, { recursive: true })));
let cursor = 0;
const durations = {};
await Promise.all(Array.from({ length: 4 }, async () => {
  while (cursor < races.length) {
    const { id } = races[cursor++];
    const output = path.join(videos, `${id}.mp4`);
    await convert(files.get(`${id}-4.mpg`), output, [
      '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(ih*dar/2)*2:trunc(ih/2)*2,setsar=1',
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '27', '-threads', '2', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '80k', '-movflags', '+faststart',
    ]);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', output]);
    const ms = Math.ceil(Number(stdout.trim()) * 1000);
    if (!(ms > 0 && ms <= 100000)) throw new Error(`La carrera ${id} excede la ventana de reproducción o no tiene duración válida`);
    durations[id] = ms;
    await convert(files.get(`${id}.bmp`), path.join(assets, `${id}.webp`), ['-frames:v', '1', '-quality', '92']);
    console.log(`Carrera ${id} convertida`);
  }
}));

await convert(files.get('01-4.mpg'), path.join(assets, 'portada.webp'), [
  '-ss', '49', '-frames:v', '1', '-vf', 'scale=trunc(ih*dar/2)*2:trunc(ih/2)*2,setsar=1', '-quality', '90',
]);
await writeFile(manifest, `[\n${races.map(race => `  ${JSON.stringify(race)}`).join(',\n')}\n]\n`);
await writeFile(durationsFile, JSON.stringify(Object.fromEntries(ids.map(id => [id, durations[id]])), null, 2) + '\n');
