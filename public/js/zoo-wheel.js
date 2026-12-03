import { Application, Sprite, Texture } from 'pixi.js';

const TAU = Math.PI * 2;
const STEP = TAU / 40;
const mod = angle => (angle % TAU + TAU) % TAU;

export class ZooWheel {
  constructor(host, order, onTick) {
    this.host = host;
    this.order = order;
    this.onTick = onTick;
    this.angle = 0;
    this.ready = this.init();
  }

  async init() {
    const images = await Promise.all(['a', 'b'].map(async letter => {
      const image = new Image();
      image.src = `/assets/zoo/animals-${letter}-v2.png`;
      await image.decode();
      return image;
    }));

    this.app = new Application();
    await this.app.init({
      backgroundAlpha: 0,
      autoDensity: true,
      autoStart: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });
    this.canvas = this.app.canvas;
    this.canvas.id = 'wheel';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Ruleta con cuarenta animales numerados del uno al cuarenta');
    this.disk = new Sprite(Texture.from(this.paint(images)));
    this.disk.anchor.set(.5);
    this.app.stage.addChild(this.disk);
    this.host.append(this.canvas);
    new ResizeObserver(() => this.resize()).observe(this.host);
    this.resize();
  }

  resize() {
    const size = this.host.clientWidth;
    if (!size) return;
    this.app.renderer.resize(size, size);
    this.disk.position.set(size / 2);
    this.disk.width = this.disk.height = size;
    this.draw();
  }

  paint(images) {
    // Bake the detailed rim and atlas art once, then rotate that texture in Pixi.
    const texture = document.createElement('canvas');
    const size = texture.width = texture.height = 1536;
    const ctx = texture.getContext('2d');
    const radius = size * .485;
    ctx.translate(size / 2, size / 2);
    const rim = ctx.createRadialGradient(0, -radius * .2, radius * .55, 0, 0, radius);
    for (const [stop, color] of [[0, '#a37128'], [.88, '#f0c774'], [.94, '#755526'], [.975, '#ffe4a2'], [1, '#88642c']]) {
      rim.addColorStop(stop, color);
    }
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fillStyle = rim;
    ctx.fill();

    this.order.forEach((number, index) => {
      const start = -Math.PI / 2 + index * STEP;
      const end = start + STEP;
      const center = start + STEP / 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius * .956, start, end);
      ctx.arc(0, 0, radius * .445, end, start, true);
      ctx.closePath();
      ctx.fillStyle = index % 2 ? '#124a34' : '#b9442b';
      ctx.fill();
      ctx.strokeStyle = '#dbb66b';
      ctx.lineWidth = size / 900;
      ctx.stroke();

      ctx.save();
      ctx.clip();
      ctx.rotate(center + Math.PI / 2);
      ctx.fillStyle = '#fff3d7';
      ctx.font = `700 ${size * .027}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(number).padStart(2, '0'), 0, -radius * .884);
      const image = images[Math.floor((number - 1) / 20)];
      const local = (number - 1) % 20;
      const cellWidth = image.naturalWidth / 5;
      const cellHeight = image.naturalHeight / 4;
      const width = size * .064;
      const height = width * .9;
      ctx.drawImage(image,
        (local % 5 + .07) * cellWidth, (Math.floor(local / 5) + .04) * cellHeight,
        cellWidth * .86, cellHeight * .92, -width / 2, -radius * .716 - height / 2, width, height);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(Math.cos(center) * radius * .986, Math.sin(center) * radius * .986, size * .0022, 0, TAU);
      ctx.fillStyle = '#fff2c0';
      ctx.fill();
    });

    ctx.beginPath();
    ctx.arc(0, 0, radius * .455, 0, TAU);
    ctx.fillStyle = '#174d30';
    ctx.fill();
    ctx.strokeStyle = '#e8c67c';
    ctx.lineWidth = size * .006;
    ctx.stroke();
    return texture;
  }

  draw() {
    this.disk.rotation = this.angle;
    this.canvas.dataset.pocket = String(this.order[Math.floor(mod(-this.angle) / STEP) % this.order.length]);
    this.app.render();
  }

  async spin(number, { reduced = false } = {}) {
    await this.ready;
    this.finish();
    const index = this.order.indexOf(number);
    if (index < 0) throw Error('Animal fuera de la rueda');

    const landing = mod(-(index + .5) * STEP);
    const from = this.angle;
    const distance = 7 * TAU + mod(landing - from);
    this.target = landing;
    if (reduced) {
      this.finish();
      return;
    }

    return new Promise(resolve => {
      this.resolve = resolve;
      const start = performance.now();
      let lastPocket;
      const tick = now => {
        const progress = Math.min(1, (now - start) / 7800);
        if (progress === 1) {
          this.finish();
          return;
        }
        this.angle = from + distance * (1 - (1 - progress) ** 5);
        this.draw();
        const pocket = this.canvas.dataset.pocket;
        if (pocket !== lastPocket) {
          lastPocket = pocket;
          this.onTick?.();
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    });
  }

  finish() {
    cancelAnimationFrame(this.raf);
    if (this.target !== undefined) {
      this.angle = this.target;
      this.target = undefined;
      this.draw();
    }
    this.resolve?.();
    this.resolve = undefined;
  }
}
