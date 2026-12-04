import { Application, Assets, Rectangle, Sprite, Texture } from 'pixi.js';

// Throwaway comparison. Both views receive the same recorded finish times.
const $ = selector => document.querySelector(selector);
const scene = $('#scene');
const stage = $('#sprite-stage');
const modelStage = $('#model-stage');
const variantButtons = [...document.querySelectorAll('[data-variant]')];
const [replay, pause, timeline, timecode, benchmark, metrics, status] =
  ['#replay', '#pause', '#time', '#timecode', '#benchmark', '#metrics', '#status'].map($);
const directory = '/prototype/meta-assets/';
const frameWidth = 320, frameHeight = 240;
const muzzle = [.98034, .98294, .98294, .98034, .98294, .98294, .97773, .97513];
const slowMotion = .64;
const format = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function shadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 5, 32, 32, 32);
  gradient.addColorStop(0, '#111807ad');
  gradient.addColorStop(.54, '#1c241072');
  gradient.addColorStop(1, '#191f0800');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return Texture.from(canvas);
}

async function spriteView(fixture) {
  const app = new Application();
  const paths = ['royale-photo-plate.webp', 'royale-gallop-1.webp', 'royale-gallop-2.webp'].map(file => directory + file);
  const [, textures] = await Promise.all([
    app.init({ autoStart: false, autoDensity: true, preference: 'webgl',
      antialias: true, resolution: Math.min(devicePixelRatio || 1, 1.6), background: '#334a29' }),
    Assets.load(paths),
  ]);
  app.canvas.setAttribute('aria-hidden', 'true');
  stage.append(app.canvas);
  const backdrop = new Sprite(textures[paths[0]]);
  const stripe = new Sprite(Texture.WHITE);
  stripe.anchor.x = .5;
  stripe.tint = 0xfff5d7;
  stripe.alpha = .91;
  app.stage.addChild(backdrop, stripe);
  const shadow = shadowTexture();
  const runners = fixture.card.horses.map((horse, lane) => {
    const atlas = textures[paths[lane < 4 ? 1 : 2]];
    const frames = muzzle.map((_, pose) => new Texture({
      source: atlas.source,
      frame: new Rectangle(pose % 4 * frameWidth, (lane % 4 * 2 + Math.floor(pose / 4)) * frameHeight, frameWidth, frameHeight),
    }));
    const contact = new Sprite(shadow);
    const actor = new Sprite(frames[0]);
    contact.anchor.set(.5);
    app.stage.addChild(contact, actor);
    return { frames, contact, actor, finish: fixture.runners.find(runner => runner.id === horse.id).finishMs };
  });
  return {
    resize() { app.renderer.resize(stage.clientWidth, stage.clientHeight); },
    draw(time) {
      const { width, height } = app.screen;
      backdrop.setSize(width, height);
      stripe.position.set(width / 2, height * .414);
      stripe.setSize(Math.max(1, width * .0021), height * .586);
      runners.forEach(({ finish, frames, actor, contact }, lane) => {
        const pose = Math.floor((time + 47 * lane) / 64) % frames.length;
        const perspective = .70 + lane * .085;
        const nose = width * (.5 + (time - finish) * .000115 * perspective);
        const floor = height * (.499 + lane * .047);
        const scale = width * .182 * perspective / frameWidth;
        actor.texture = frames[pose];
        actor.scale.set(scale);
        actor.position.set(nose - frameWidth * muzzle[pose] * scale, floor - frameHeight * .951 * scale);
        contact.position.set(nose - width * .079 * perspective, floor - height * .012);
        contact.setSize(width * .159 * perspective, height * .081 * perspective);
      });
      app.render();
    },
  };
}

async function start() {
  const response = await fetch(directory + 'finish-fixture.json');
  if (!response.ok) throw new Error('No se pudo cargar la carrera de prueba.');
  const fixture = await response.json();
  const finishTimes = fixture.order.map(id => fixture.runners.find(runner => runner.id === id).finishMs);
  const podium = $('#podium');
  const first = finishTimes[0], end = finishTimes.at(-1) + 1300, beginning = first - 1100;
  const duration = Math.ceil((end - beginning) / slowMotion);
  const views = { '2d': await spriteView(fixture) };
  const params = new URLSearchParams(location.search);
  let variant = '2d', time = finishTimes[1], animation = 0, playing = false, busy = false;
  const podiumButtons = fixture.order.slice(0, 3).map((id, index) => {
    const horse = fixture.card.horses.find(entry => entry.id === id);
    const button = document.createElement('button');
    const caption = document.createElement('span');
    const item = document.createElement('li');
    caption.textContent = `${index + 1}.º · Dorsal ${id}`;
    button.append(caption, horse.name);
    button.addEventListener('click', () => seek(finishTimes[index]));
    item.append(button);
    podium.append(item);
    return button;
  });
  const inputs = [...variantButtons, ...podiumButtons, replay, pause, timeline, benchmark];
  timeline.max = String(end - beginning);

  function draw() {
    const index = Math.max(0, finishTimes.findLastIndex(finish => finish <= time));
    views[variant].draw(time, fixture.order[index]);
    timeline.value = String(Math.round(time - beginning));
    timecode.textContent = `${format.format((time - first) / 1000)} s`;
    podiumButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index && time >= first)));
  }

  function stop() {
    cancelAnimationFrame(animation);
    playing = false;
    pause.textContent = 'Continuar';
  }

  function seek(next) {
    stop();
    time = next;
    draw();
  }

  function play(from) {
    stop();
    playing = true;
    pause.textContent = 'Pausar';
    const started = performance.now();
    const tick = now => {
      time = Math.min(end, from + (now - started) * slowMotion);
      draw();
      if (time < end) animation = requestAnimationFrame(tick);
      else stop();
    };
    animation = requestAnimationFrame(tick);
  }

  function lock(value) {
    busy = value;
    inputs.forEach(input => { input.disabled = value; });
  }

  async function select(next) {
    if (!views[next]) {
      status.textContent = 'Cargando el visor 3D…';
      const { RaceTrack3D } = await import('../js/race-track-3d.js');
      const model = new RaceTrack3D($('#model-canvas'));
      model.setCard(fixture.card);
      await model.ready;
      model.result = fixture;
      model.duration = finishTimes.at(-1);
      views['3d'] = { draw: (at, id) => model.photoFrame(at, id) };
    }
    variant = next;
    stage.classList.toggle('inactive', next !== '2d');
    modelStage.classList.toggle('inactive', next !== '3d');
    variantButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.variant === next)));
    params.set('variant', next);
    history.replaceState(null, '', '?' + params);
    status.textContent = '';
    draw();
  }

  async function action(work) {
    if (busy) return;
    stop();
    lock(true);
    try { await work(); }
    catch (error) { status.textContent = error.message; metrics.textContent = 'Medición interrumpida'; }
    finally { lock(false); }
  }

  function measure() {
    const warmupMs = 850;
    const measureMs = Math.min(4000, duration);
    return new Promise((resolve, reject) => {
      let startAt, prior;
      const width = stage.clientWidth, height = stage.clientHeight;
      let frame;
      const intervals = [];
      function cancelMeasure() {
        cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', cancelMeasure);
        reject(new Error('Mide con la pestaña visible y la ventana al mismo tamaño.'));
      }
      function sample(now) {
        if (document.hidden || stage.clientWidth !== width || stage.clientHeight !== height) {
          cancelMeasure();
          return;
        }
        startAt ??= now;
        const elapsed = now - startAt;
        time = beginning + (elapsed % duration) * slowMotion;
        draw();
        if (elapsed >= warmupMs) {
          if (prior !== undefined) intervals.push(now - prior);
          prior = now;
        }
        if (elapsed < warmupMs + measureMs) {
          frame = requestAnimationFrame(sample);
          return;
        }
        const sum = intervals.reduce((total, interval) => total + interval, 0);
        const fps = sum ? 1000 * intervals.length / sum : 0;
        intervals.sort((a, b) => a - b);
        const p95 = intervals[Math.max(0, Math.ceil(intervals.length * .95) - 1)];
        document.removeEventListener('visibilitychange', cancelMeasure);
        resolve(fps ? `${fps.toFixed(1)} FPS · p95 ${p95.toFixed(1)} ms` : 'sin muestra');
      }
      document.addEventListener('visibilitychange', cancelMeasure);
      frame = requestAnimationFrame(sample);
    });
  }

  variantButtons.forEach(button => button.addEventListener('click', () => action(() => select(button.dataset.variant))));
  $('#variants').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const target = variantButtons.find(button => button.dataset.variant !== variant);
    target.focus();
    target.click();
  });
  replay.addEventListener('click', () => play(beginning));
  pause.addEventListener('click', () => playing ? stop() : play(time < end ? time : beginning));
  timeline.addEventListener('input', () => seek(beginning + Number(timeline.value)));
  benchmark.addEventListener('click', () => action(async () => {
    const previous = variant, position = time;
    metrics.textContent = 'Midiendo 2.5D y 3D…';
    if (!views['3d']) await select('3d');
    await select('2d');
    const sprites = await measure();
    await select('3d');
    const model = await measure();
    time = position;
    await select(previous);
    const canvas = stage.querySelector('canvas');
    metrics.textContent = `2.5D ${sprites} | 3D ${model} · ${canvas.width} × ${canvas.height} px`;
  }));
  new ResizeObserver(() => {
    views['2d'].resize();
    if (!playing && !busy) draw();
  }).observe(scene);
  views['2d'].resize();
  await select(params.get('variant') === '3d' ? '3d' : '2d');
  lock(false);
}

if (import.meta.env.DEV) start().catch(error => { status.textContent = error.message; });
else status.textContent = 'Este prototipo se ejecuta en el servidor de desarrollo.';
