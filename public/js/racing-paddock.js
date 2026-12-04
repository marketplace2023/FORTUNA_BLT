import { Application, Assets, Sprite } from 'pixi.js';

export async function mountPaddock(host, image) {
  const texture = await Assets.load(image);
  const app = new Application();
  await app.init({
    autoStart: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
  });
  const backdrop = new Sprite(texture);
  backdrop.anchor.set(0.5);
  app.stage.addChild(backdrop);
  host.append(app.canvas);

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    app.renderer.resize(width, height);
    const scale = Math.max(width / texture.width, height / texture.height);
    backdrop.scale.set(scale);
    backdrop.position.set(width / 2, height / 2 + (texture.height * scale - height) * 0.1);
    app.render();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  app.canvas.addEventListener('webglcontextlost', () => { app.canvas.hidden = true; });
  app.canvas.addEventListener('webglcontextrestored', () => {
    app.canvas.hidden = false;
    resize();
  });
  resize();
}
