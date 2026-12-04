import { Application, Assets, Container, Graphics, Rectangle, Sprite, Texture, TilingSprite } from 'pixi.js';

const folder = '/assets/racing/sprites/';
const frameWidth = 256;
const frameHeight = 192;
const sideNose = [.98034, .98294, .98294, .98034, .98294, .98294, .97773, .97513];
const shots = ['side', 'front', 'start'];

async function loadSceneArt() {
  const files = {
    side: 'gallop-side.webp', front: 'gallop-front.webp', start: 'gallop-start.webp',
    metaPlate: 'meta.webp', frontPlate: 'straight.webp', startPlate: 'start.webp',
    pan: 'tracking.webp', turf: 'tracking-turf.webp', stall: 'starting-stall.webp', ready: 'gallop-ready.webp',
  };
  const result = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key, file]) => {
    try {
      return [key, await Assets.load(folder + file)];
    } catch {
      return [key, null];
    }
  })));
  result.side ??= await Assets.load('/assets/racing/gallop.png');
  result.metaPlate ??= await Assets.load('/assets/racing/grounds.png');
  return result;
}

function frames(texture, horseIndex) {
  if (!texture) return null;
  const fullAtlas = texture.width === frameWidth * 8 && texture.height === frameHeight * 8;
  const w = fullAtlas ? frameWidth : texture.width / 4;
  const h = fullAtlas ? frameHeight : texture.height / 2;
  return Array.from({ length: 8 }, (_, i) => new Texture({
    source: texture.source,
    frame: new Rectangle(fullAtlas ? i * w : (i % 4) * w,
      fullAtlas ? horseIndex * h : Math.floor(i / 4) * h, w, h),
  }));
}

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paint(ctx);
  return Texture.from(canvas);
}

function silhouetteShadow() {
  return canvasTexture(96, 64, ctx => {
    ctx.scale(1.5, 1);
    const glow = ctx.createRadialGradient(32, 32, 5, 32, 32, 31);
    glow.addColorStop(0, '#14220abc');
    glow.addColorStop(.55, '#16220878');
    glow.addColorStop(1, '#16220800');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function badgeTexture(horse) {
  return canvasTexture(58, 42, ctx => {
    ctx.beginPath();
    ctx.roundRect(2, 2, 54, 38, 9);
    ctx.fillStyle = horse.color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffe2a1';
    ctx.stroke();
    ctx.font = 'bold 26px Georgia';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff7dc';
    ctx.fillText(horse.id, 29, 23);
  });
}

function stallDoor() {
  const door = new Graphics().roundRect(-.024, -.29, .048, .29, .008).fill(0x174d36);
  for (const x of [.046, .091, .136, .18]) door.rect(x, -.287, .014, .287).fill(0xcfd2b9);
  for (const y of [-.29, -.16, -.016]) {
    door.roundRect(0, y, .194, .022, .007).fill(0x174d36);
    door.rect(.006, y + .002, .181, .005).fill(0x90b794);
  }
  return door;
}

function mountStall(field, texture) {
  const layer = new Container();
  const frame = new Sprite(texture);
  frame.anchor.set(.56, 1);
  frame.setSize(.83, .91);
  frame.position.set(-.10, .065);
  const near = stallDoor(), far = stallDoor();
  near.position.set(-.051, -.015);
  far.position.set(.247, -.115);
  layer.addChild(frame, far, near);
  field.addChild(layer);
  return { layer, near, far };
}

export function projectRaceRunner(entry, scene, camera, w, h) {
  const { lane, distance, finishMs } = entry;
  const { leader, time, firstCrossing } = scene;
  const perspective = .74 + lane * .079;
  const span = Math.min(w, h * 2.12);
  const laneStep = Math.min(h * .047, span * .034);
  if (camera === 'meta') {
    const x = w / 2 + span * (time - finishMs) * .000115 * perspective;
    return { x, y: h * .49 + laneStep * lane, size: span * .174 * perspective };
  }
  if (camera === 'front') {
    // A fixed camera projects each lane away from the vanishing point as its
    // runner approaches. Changes in the leader's pace cannot pull it backwards.
    const approach = Math.max(0, Math.min(1, distance / 160));
    const depth = .65 / (1 - .40 * approach);
    return {
      x: w / 2 + span * (lane - 3.5) * .112 * depth,
      y: h * .46 + depth * Math.min(h * .39, span * .30),
      size: span * .192 * depth,
    };
  }
  if (camera === 'start') {
    // Across the track projects toward the lower left. The race axis projects
    // toward the lower right. Every lane starts at the same race distance.
    const across = lane - 3.5;
    const travel = span * distance * .014;
    return {
      x: w / 2 - span * (.09 + across * .075) + travel,
      y: h * .655 + across * Math.min(h * .047, span * .031) + travel * .16,
      size: span * .173 * perspective,
    };
  }
  const trail = Math.min(12, Math.max(0, leader - distance));
  const approach = scene.shot === 'finish' && firstCrossing;
  const frame = approach ? .59 : .73;
  return {
    x: w / 2 + span * (frame - .5 - trail * .049 + (lane - 3.5) * .045),
    y: h * .508 + laneStep * lane,
    size: span * .169 * perspective,
  };
}

export async function mountRaceSprites(canvas, canvasOnly) {
  const art = await loadSceneArt();
  const app = new Application();
  await app.init({
    canvas, autoStart: false, autoDensity: true, antialias: false, background: '#2e5221',
    resolution: Math.min(window.devicePixelRatio || 1, 1.25),
    preference: canvasOnly ? ['canvas'] : ['webgl', 'canvas'],
  });

  const plate = new Sprite(art.metaPlate);
  plate.anchor.set(.5);
  const horizon = new TilingSprite({ texture: art.pan ?? art.metaPlate });
  const turf = new TilingSprite({ texture: art.turf ?? art.metaPlate });
  const stripe = new Graphics();
  const field = new Container();
  field.sortableChildren = true;
  app.stage.addChild(plate, horizon, turf, stripe, field);
  const shade = silhouetteShadow();
  const actors = new Map();

  function actorFor(horse) {
    if (actors.has(horse.id)) return actors.get(horse.id);
    const bank = Object.fromEntries(shots.map(shot => [shot, frames(art[shot], horse.id - 1)]));
    const sprite = new Sprite(bank.side[0]);
    const contact = new Sprite(shade);
    contact.anchor.set(.5);
    const number = new Sprite(badgeTexture(horse));
    number.anchor.set(.5, 1);
    const layer = new Container();
    layer.addChild(contact, sprite, number);
    field.addChild(layer);
    const idle = art.ready && new Texture({ source: art.ready.source,
      frame: new Rectangle((horse.id - 1) % 4 * frameWidth, Math.floor((horse.id - 1) / 4) * frameHeight,
        frameWidth, frameHeight) });
    const stall = art.stall && mountStall(field, art.stall);
    if (stall) stall.layer.visible = false;
    const actor = { bank, layer, sprite, contact, number, idle, stall };
    actors.set(horse.id, actor);
    return actor;
  }

  function resize() {
    const rect = canvas.parentElement?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const w = Math.round(rect.width), h = Math.round(rect.height);
    app.renderer.resize(w, h);
    stripe.clear().poly([w / 2 - 1, h * .415, w / 2 + 1, h * .415,
      w / 2 + Math.max(2, w * .0025), h, w / 2 - Math.max(2, w * .0025), h]).fill(0xfff6dc);
  }

  resize();

  return {
    backend: app.renderer.name,
    resize,
    destroy() {
      const badges = [...actors.values()].map(({ number }) => number.texture);
      app.destroy(false, { children: true, context: true });
      shade.destroy(true);
      badges.forEach(texture => texture.destroy(true));
      for (const { bank, idle } of actors.values()) {
        idle?.destroy();
        for (const textures of Object.values(bank)) textures?.forEach(texture => texture.destroy());
      }
    },
    draw(scene) {
      const { width: w, height: h } = app.screen;
      const meta = scene.shot === 'photo' ||
        (scene.shot === 'finish' && scene.firstCrossing && scene.time >= scene.firstCrossing - 2600);
      const camera = meta ? 'meta' : scene.shot === 'finish' ? 'side' : scene.shot;
      const scroll = camera === 'side' && art.pan && art.turf;
      stripe.visible = Boolean(meta);
      horizon.visible = turf.visible = Boolean(scroll);
      plate.visible = !scroll;
      if (scroll) {
        const skyline = h * .443;
        horizon.setSize(w, skyline + 1);
        horizon.tileScale.set(skyline / horizon.texture.height);
        horizon.tilePosition.x = -scene.leader * w * .017;
        turf.position.y = skyline;
        turf.setSize(w, h - skyline);
        turf.tileScale.set((h - skyline) / turf.texture.height);
        turf.tilePosition.x = -scene.leader * w * .044;
      } else {
        const texture = camera === 'front' ? art.frontPlate : camera === 'start' ? art.startPlate : art.metaPlate;
        plate.texture = texture ?? art.metaPlate;
        const scale = Math.max(w / plate.texture.width, h / plate.texture.height);
        plate.scale.set(scale);
        plate.position.set(w / 2, h / 2);
      }

      for (const entry of scene.entries) {
        const { layer, sprite, bank, contact, number, idle, stall } = actorFor(entry.horse);
        const bankName = camera === 'front' || camera === 'start' ? camera : 'side';
        const atlas = bank[bankName] ?? bank.side;
        const pose = Math.floor(Math.max(0, entry.distance) / 3.2 * 8 + entry.lane * 2.15) % 8;
        const inStall = camera === 'start' && scene.gateOpening != null;
        const waiting = inStall && scene.time === 0 && idle;
        sprite.texture = waiting ? idle : atlas[pose];
        const { x, y, size } = projectRaceRunner(entry, scene, camera, w, h);
        const fit = size / sprite.texture.width;
        const center = bankName === 'front' ? .5 : bankName === 'start' ? .78 : sideNose[pose];
        sprite.anchor.set(center, camera === 'front' ? .928 : .951);
        sprite.scale.set(fit);
        const horseCenter = camera === 'front' ? 0 : -size * (camera === 'start' ? .18 : .46);
        layer.position.set(x, y);
        layer.zIndex = y;
        if (stall) {
          stall.layer.visible = inStall && scene.phase < .16;
          if (stall.layer.visible) {
            const start = projectRaceRunner({ ...entry, distance: 0 }, scene, 'start', w, h);
            // Align the midpoint between the two hinges across all eight lanes.
            // Their local midpoint is (.098, -.065) in units of sprite size.
            const span = Math.min(w, h * 2.12);
            stall.layer.position.set(start.x + span * .028 - size * .098, start.y - span * .009 + size * .065);
            stall.layer.scale.set(size);
            stall.layer.zIndex = start.y + .5;
            const swing = Math.sin(scene.gateOpening * Math.PI / 2);
            stall.near.scale.x = .79 - swing * .70;
            stall.far.scale.x = -.79 + swing * 1.50;
            stall.near.skew.y = -.31 + swing * .46;
            stall.far.skew.y = -.31 + swing * .61;
          }
        }
        contact.position.set(horseCenter, -size * .025);
        contact.setSize(size * (camera === 'front' ? .55 : .89), size * .21);
        number.visible = entry.horse.id === scene.selected || (camera === 'front' && w >= 560);
        if (number.visible) {
          number.position.set(horseCenter, -sprite.height * .94);
          const labelWidth = Math.max(17, Math.min(34, size * .135));
          number.setSize(labelWidth, labelWidth * 42 / 58);
        }
      }
      app.render();
    },
  };
}
