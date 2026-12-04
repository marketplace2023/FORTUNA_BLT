import { Application, Sprite, Texture } from 'pixi.js';

const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;
const SIZE = 600;
const CENTER = SIZE / 2;
const PALETTE = {
  red: ['#d51b24', '#65050e'],
  black: ['#292f33', '#070b0e'],
  green: ['#26a15f', '#03442f'],
};

function paintLayer(width, draw) {
  const surface = document.createElement('canvas');
  surface.width = surface.height = Math.ceil(width * 1.5);
  const ctx = surface.getContext('2d');
  const density = surface.width / width;
  ctx.setTransform(density, 0, 0, density, surface.width / 2, surface.height / 2);
  draw(ctx);
  return { surface, ctx, width };
}

function radial(ctx, radius, stops, x = 0, y = 0) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  stops.forEach(([position, color]) => gradient.addColorStop(position, color));
  return gradient;
}

function disc(ctx, radius, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function sector(ctx, mid, half, inner, outer, fill, stroke) {
  ctx.beginPath();
  ctx.arc(0, 0, outer, mid - half, mid + half);
  ctx.arc(0, 0, inner, mid + half, mid - half, true);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function brass(ctx, radius) {
  const finish = ctx.createConicGradient(-Math.PI / 3, 0, 0);
  ['#ffdd8a', '#743708', '#f3a831', '#fff5c4', '#a65107', '#ffbb50', '#522605',
    '#f8b34d', '#fff5c4', '#a65b14', '#fff0a4', '#ffdd8a']
    .forEach((color, i, colors) => finish.addColorStop(i / (colors.length - 1), color));
  disc(ctx, radius, finish, '#ffe299', 1.5);
}

function paintBezel(ctx) {
  brass(ctx, 294);
  disc(ctx, 289, null, '#fff5c3', 2);
  disc(ctx, 283, null, '#703504', 3);
  disc(ctx, 269, radial(ctx, 269, [[.86, '#080c10'], [.94, '#0a2929'], [.985, '#286a62'], [1, '#032524']]), '#ffdb82', 2);
  disc(ctx, 251, null, '#b48340', 2);
  disc(ctx, 244, null, '#f6c671');
  for (let i = 0; i < 12; i++) {
    ctx.save();
    ctx.rotate(i * TAU / 12);
    ctx.translate(277, 0);
    disc(ctx, 19, radial(ctx, 19, [[0, '#fff8d5'], [.22, '#ffcf55'], [.5, '#ff971d77'], [1, '#ff920400']]));
    disc(ctx, 3.9, '#fffdea', '#ffc34b');
    ctx.restore();
  }
  ctx.fillStyle = '#ffd478';
  ctx.beginPath();
  ctx.moveTo(-8, -258);
  ctx.lineTo(0, -249);
  ctx.lineTo(8, -258);
  ctx.lineTo(0, -267);
  ctx.closePath();
  ctx.fill();
}

function paintHub(ctx) {
  disc(ctx, 117, radial(ctx, 117, [[.3, '#037c73'], [.75, '#033538'], [.91, '#041619'], [1, '#1b685b']]), '#f1ba58', 2);
  brass(ctx, 79);
  disc(ctx, 73, null, '#fff1ad');
  disc(ctx, 60, radial(ctx, 60, [[0, '#1f9a8f'], [.54, '#075453'], [.84, '#062a2b'], [1, '#030c0d']]), '#713606', 2);
  brass(ctx, 22);
  disc(ctx, 16, radial(ctx, 24, [[0, '#fff3a4'], [.36, '#e89923'], [.76, '#804006'], [1, '#dd9321']], -6, -8), '#ffe7a3');
}

export async function createWheel(canvas, { wheel, colors }) {
  const step = TAU / wheel.length;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mod = (n) => (n % TAU + TAU) % TAU;
  let angle = 0;

  function paintRotor(ctx, boosts = new Map(), landed = null) {
    ctx.clearRect(-CENTER, -CENTER, SIZE, SIZE);
    disc(ctx, 240, '#061215', '#ffcd76', 3);
    wheel.forEach((number, i) => {
      const mid = TOP + i * step;
      const [bright, dark] = PALETTE[colors[number]];
      const fill = radial(ctx, 240, [[.72, dark], [.83, boosts.has(number) ? '#9d5308' : bright], [1, dark]]);
      sector(ctx, mid, step / 2, 174, 238, fill, '#f2c470');
      if (number === landed) sector(ctx, mid, step / 2 - .009, 174, 238, '#ffd793c0', '#fff1bd');
      ctx.save();
      ctx.rotate(mid - TOP);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = number === landed ? '#291504' : '#fff8df';
      ctx.font = '800 22px system-ui';
      ctx.fillText(number, 0, -218);
      if (boosts.has(number)) {
        ctx.font = '800 12px system-ui';
        ctx.fillText('×' + boosts.get(number), 0, -189);
      }
      ctx.restore();
    });
    disc(ctx, 175, radial(ctx, 175, [[.65, '#041416'], [.88, '#0a3c3b'], [1, '#010709']]), '#f6cb78', 2);
    for (let i = 0; i < 28; i++) {
      const mid = i * TAU / 28;
      const face = radial(ctx, 164, [[.74, '#673009'], [.87, '#ffe193'], [1, '#b77019']]);
      sector(ctx, mid, .038, 121, 164, face, '#e7a941');
    }
  }

  const app = new Application();
  await app.init({
    canvas,
    width: SIZE,
    height: SIZE,
    resolution: 1.5,
    backgroundAlpha: 0,
    autoStart: false,
    preference: ['webgl', 'canvas'],
  });

  function createSprite({ surface, width }) {
    const sprite = new Sprite({ texture: Texture.from(surface, true), anchor: .5 });
    sprite.setSize(width, width);
    sprite.position.set(CENTER, CENTER);
    return sprite;
  }

  const rotorLayer = paintLayer(SIZE, paintRotor);
  const rotor = createSprite(rotorLayer);
  const ball = createSprite(paintLayer(32, (ctx) => {
    disc(ctx, 14, radial(ctx, 14, [[.38, '#000a'], [1, '#0000']]), null);
    disc(ctx, 8, radial(ctx, 11, [[0, '#fff'], [.47, '#fff5d1'], [1, '#8c7552']], -2, -3), '#fff5d9');
  }));
  ball.visible = false;
  app.stage.addChild(createSprite(paintLayer(SIZE, paintBezel)), rotor, createSprite(paintLayer(240, paintHub)), ball);
  app.render();

  function draw(wheelAngle, ballAngle, ballRadius) {
    rotor.rotation = wheelAngle;
    ball.position.set(CENTER + Math.cos(ballAngle) * ballRadius, CENTER + Math.sin(ballAngle) * ballRadius);
    app.render();
  }

  return {
    async spin({ number, boosts }) {
      const initial = angle;
      const target = mod(-wheel.indexOf(number) * step);
      const travel = 3 * TAU + mod(target - initial);
      const marked = new Map(boosts.map((b) => [b.number, b.mult]));
      ball.visible = true;
      const duration = reduced.matches || document.hidden ? 0 : 2700;
      if (duration) {
        paintRotor(rotorLayer.ctx, marked);
        rotor.texture.source.update();
        const start = performance.now();
        await new Promise((resolve) => {
          const frame = (now) => {
            const t = Math.min((now - start) / duration, 1);
            if (t >= 1) {
              resolve();
              return;
            }
            const wheelEase = 1 - (1 - t) ** 3;
            const ballEase = 1 - (1 - t) ** 2.2;
            draw(initial + travel * wheelEase, TOP - 6 * TAU * ballEase, 256 - 55 * Math.max(0, (t - .72) / .28) ** 1.25);
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
      }
      angle = target;
      paintRotor(rotorLayer.ctx, marked, number);
      rotor.texture.source.update();
      draw(angle, TOP, 201);
    },
  };
}
