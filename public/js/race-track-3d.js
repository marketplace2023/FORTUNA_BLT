import * as T from '/vendor/three/three.module.js';
import { GLTFLoader } from '/vendor/three/GLTFLoader.js';
import { clone } from '/vendor/three/SkeletonUtils.js';
import { prepareHorse, smoothGallop, styleHorse } from './race-horse.js';
import { mountJockey } from './race-jockey.js';
import { addMesh, box, mountRaceScenery } from './race-scenery.js';

const mat = (color, roughness = .8) => new T.MeshStandardMaterial({ color, roughness, metalness: 0 });
const white = mat(0xe9e6d5, .55);
const racePlaybackMs = 22000;
const strideLength = 3.2;
const finishX = 80;
function texture(c) { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
function label(text, background, color = '#fff') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = background; x.fillRect(0, 0, 256, 128); x.fillStyle = color; x.font = 'bold 78px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 68); return texture(c);
}

/** Geometry and cameras only. Arrival times and order always come from the recorded server result. */
export class RaceTrack3D {
  constructor(canvas, onOrder) {
    this.canvas = canvas; this.onOrder = onOrder; this.horses = []; this.actors = []; this.time = 0; this.selected = null; this.running = false; this.cameraMode = 'auto';
    this.photoPoint = new T.Vector3();
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6)); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace; this.renderer.toneMapping = T.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.12;
    this.scene = new T.Scene(); this.scene.background = new T.Color(0x91bcdc); this.scene.fog = new T.Fog(0x6e894d, 92, 237);
    this.camera = new T.PerspectiveCamera(35, 2, .15, 420);
    this.scene.add(new T.HemisphereLight(0xe2edff, 0x6d7842, 1.65));
    const skyFill = new T.DirectionalLight(0xc5dcff, .5);
    skyFill.position.set(8, 14, -24);
    this.scene.add(skyFill);
    this.sun = new T.DirectionalLight(0xffe5ba, 3.8); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -28, right: 28, top: 25, bottom: -25, near: 1, far: 130 });
    this.sun.shadow.bias = -.00026; this.sun.shadow.normalBias = .028; this.sun.shadow.radius = 2.25;
    this.scene.add(this.sun, this.sun.target);
    this.environment();
    this.trackGroup = new T.Group(); this.scene.add(this.trackGroup);
    const textureLoader = new T.TextureLoader();
    mountRaceScenery(this.scene, textureLoader, () => this.draw());
    textureLoader.load('/assets/racing/royale-coat.webp', map => {
      if (this.disposed) return;
      map.colorSpace = T.SRGBColorSpace;
      map.wrapS = map.wrapT = T.MirroredRepeatWrapping;
      map.anisotropy = 4;
      this.coatMap = map;
      for (const actor of this.actors) actor.model.traverse(node => {
        if (!node.material?.vertexColors) return;
        node.material.map = map;
        node.material.needsUpdate = true;
      });
      this.draw();
    });
    this.ready = this.loadHorse().then(() => {
      if (this.disposed) return;
      this.buildHorses();
      this.draw();
    });
    this.ready.catch(() => { this.canvas.dataset.assetError = 'horse'; });
    this.canvas.dataset.renderer = 'webgl';
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.stop(); this.canvas.dataset.contextLost = 'true'; });
    this.canvas.addEventListener('webglcontextrestored', () => { delete this.canvas.dataset.contextLost; this.draw(); });
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas.parentElement); this.resize();
  }
  environment() {
    const rail = mat(0xf4f0df, .48), post = new T.BoxGeometry(.10, 1.39, .13);
    for (const z of [-13, 13]) {
      const posts = new T.InstancedMesh(post, rail, 114), matrix = new T.Matrix4();
      for (let i = 0; i < 114; i++) { matrix.makeTranslation(-169 + i * 3, .695, z); posts.setMatrixAt(i, matrix); }
      posts.castShadow = posts.receiveShadow = true;
      this.scene.add(posts);
      box(this.scene, [342, .085, .13], [0, .90, z], rail);
      box(this.scene, [342, .13, .17], [0, 1.31, z], rail);
    }
    const finish = new T.Group(); finish.position.x = finishX; this.scene.add(finish);
    for (const z of [-13.2, 13.2]) { box(finish, [.45, 5, .45], [0, 2.5, z], white); box(finish, [.5, .65, .5], [0, 4.6, z], mat(0x294c35)); }
    this.finishBeam = box(finish, [.4, .25, 27], [0, 5, 0], white);
    const banner = new T.MeshBasicMaterial({ map: label('META', '#eee9d8', '#20412e'), side: T.DoubleSide });
    addMesh(finish, new T.PlaneGeometry(3.5, 1.2), banner, 0, 4.2, 13.2).rotation.y = Math.PI / 2;
    const stripe = addMesh(this.scene, new T.PlaneGeometry(.14, 26), mat(0xf1ead0), finishX, .025, 0);
    stripe.rotation.x = -Math.PI / 2;
    stripe.castShadow = false;
    this.gates = new T.Group(); this.gates.position.x = -75; this.scene.add(this.gates);
    for (let i = 0; i <= 8; i++) { const z = -9.6 + i * 2.4; box(this.gates, [3.3, .12, .1], [-1, 2.6, z], white); box(this.gates, [.1, 2.6, .1], [-2.6, 1.3, z], white); }
    box(this.gates, [.16, .2, 19.2], [-2.6, 2.7, 0], white);
  }
  async loadHorse() {
    const gltf = await new GLTFLoader().loadAsync('/assets/racing/horse.glb'); this.template = gltf.scene;
    const bounds = new T.Box3().setFromObject(this.template), size = bounds.getSize(new T.Vector3());
    prepareHorse(this.template);
    this.modelScale = 2.7 / Math.max(size.x, size.z); this.modelFloor = bounds.min.y * this.modelScale;
    this.gallop = smoothGallop(gltf.animations.find(a => /Gallop$/.test(a.name)));
    const head = this.template.getObjectByName('Head')?.getWorldPosition(new T.Vector3());
    this.modelAngle = head && Math.abs(head.x) > Math.abs(head.z) ? (head.x >= 0 ? 0 : Math.PI) : head && head.z < 0 ? -Math.PI / 2 : Math.PI / 2;
  }
  buildHorses() {
    if (!this.template) return;
    for (const actor of this.actors) {
      actor.mixer.stopAllAction();
      actor.mixer.uncacheRoot(actor.model);
      const materials = new Set(), skeletons = new Set();
      actor.root.traverse(node => {
        if (node.isSkinnedMesh) skeletons.add(node.skeleton);
        else if (node.geometry && !node.isSprite) node.geometry.dispose();
        if (node.material) materials.add(node.material);
      });
      for (const skeleton of skeletons) skeleton.dispose();
      for (const material of materials) {
        if (material.map !== this.coatMap) material.map?.dispose();
        material.dispose();
      }
    }
    this.trackGroup.clear(); this.actors = [];
    this.horses.forEach((horse, index) => {
      const root = new T.Group(); this.trackGroup.add(root); const model = clone(this.template); model.scale.setScalar(this.modelScale); model.rotation.y = this.modelAngle; model.position.y = -this.modelFloor;
      root.add(model);
      const bit = styleHorse(model, root, index, this.coatMap);
      const poseJockey = mountJockey(root, model, horse, bit);
      const mixer = new T.AnimationMixer(model);
      mixer.clipAction(this.gallop).play();
      const icon = new T.Sprite(new T.SpriteMaterial({ map: label(String(horse.id), horse.color), depthTest: false, toneMapped: false })); icon.scale.set(.55, .28, 1); icon.position.set(.1, 2.75, 0); icon.renderOrder = 10; root.add(icon);
      this.actors.push({ root, model, poseJockey, mixer, icon, horse, bit: bit[0] });
    }); this.canvas.dataset.horses = String(this.actors.length);
  }
  resize() { const r = this.canvas.getBoundingClientRect(); if (!r.width || !r.height) return; this.renderer.setSize(r.width, r.height, false); this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix(); this.draw(); }
  syncHorses() {
    const sameRoster = this.actors.length === this.horses.length && this.horses.every((horse, i) => {
      const previous = this.actors[i].horse;
      return horse.id === previous.id && horse.color === previous.color;
    });
    if (!sameRoster) this.buildHorses();
  }
  setCard(card) { this.stop(); this.result = null; this.photo = null; this.time = 0; this.horses = card.horses; this.syncHorses(); this.draw(); }
  choose(id) {
    if (this.selected === id) return;
    this.selected = id;
    this.draw();
  }
  setCamera(mode) { this.cameraMode = ['auto', 'side', 'front', 'finish'].includes(mode) ? mode : 'auto'; this.draw(); }
  progress(runner, time) { const t = Math.max(0, Math.min(1, time / runner.finishMs)); return t + Math.sin(Math.PI * t) * runner.pace + Math.sin(2 * Math.PI * t) * runner.surge; }
  async play(result, { onProgress, reduced = false } = {}) {
    this.stop(); await this.ready; this.result = result; this.horses = result.card.horses; this.selected = result.selected; this.time = 0; this.duration = Math.max(...result.runners.map(r => r.finishMs));
    this.photo = null;
    this.syncHorses();
    if (reduced) { this.time = this.duration; this.draw(); onProgress?.(1); return; }
    this.running = true;
    return new Promise(resolve => { this.resolve = resolve; const start = performance.now(); const tick = now => {
      const p = Math.min(1, (now - start) / racePlaybackMs); this.time = this.duration * p; this.draw(); onProgress?.(p);
      if (p < 1 && this.running) this.raf = requestAnimationFrame(tick); else { this.running = false; this.resolve = null; resolve(); }
    }; this.raf = requestAnimationFrame(tick); });
  }
  stop() { cancelAnimationFrame(this.raf); this.running = false; if (this.resolve) { this.resolve(); this.resolve = null; } }
  dispose() {
    this.disposed = true;
    this.stop();
    this.observer?.disconnect();
    this.renderer.dispose();
  }
  photoFrame(time, id) {
    this.photo = { id };
    this.time = time;
    this.draw();
  }
  finish() { this.stop(); this.photo = null; if (this.result) this.time = this.duration; this.draw(); }
  draw() {
    if (this.disposed || !this.renderer || !this.camera) return;
    const states = this.horses.map((horse, index) => {
      const runner = this.result?.runners.find(r => r.id === horse.id), p = runner ? this.progress(runner, this.time) : 0;
      const after = runner ? Math.max(0, (this.time - runner.finishMs) / this.duration) * 160 : 0;
      const gathering = 1 - .48 * T.MathUtils.smoothstep(p, 0, .18);
      const distance = p * 160 + after;
      const x = !this.result && horse.id === this.selected ? -65 : -finishX + distance;
      return { horse, index, p, distance, x, z: (-8.4 + index * 2.4) * gathering, finished: runner && this.time >= runner.finishMs };
    });
    const ordered = [...states].sort((a, b) => a.finished && b.finished ? this.result.order.indexOf(a.horse.id) - this.result.order.indexOf(b.horse.id) : b.p - a.p);
    if (!this.photo) this.onOrder?.(ordered.map(r => r.horse.id));
    const lead = ordered[0]?.x || -80, phase = this.result ? this.time / this.duration : 0;
    let shot = this.photo ? 'photo' : this.cameraMode;
    if (shot === 'auto') shot = !this.result ? 'paddock' : phase < .16 ? 'start' : phase < .43 ? 'side' : phase < .62 ? 'front' : phase < .86 ? 'side' : 'finish';
    this.finishBeam.visible = shot !== 'photo';
    for (const s of states) {
      const actor = this.actors[s.index];
      if (!actor) continue;
      actor.root.position.set(s.x, 0, s.z);
      const stridePhase = (s.distance / strideLength + s.index * .27) % 1;
      actor.mixer.setTime(stridePhase * this.gallop.duration);
      // For the photo finish, the recorded distance refers to the muzzle crossing the line.
      if (this.photo) actor.root.position.x += s.x - actor.bit.getWorldPosition(this.photoPoint).x - .08;
      actor.poseJockey();
      actor.icon.visible = this.photo ? s.horse.id === this.photo.id : s.horse.id === this.selected || shot === 'front';
    }
    const narrow = this.camera.aspect < 1.5;
    if (shot === 'photo') {
      this.camera.position.set(finishX, 3.45, 12.3);
      this.camera.lookAt(finishX, 1.2, 0);
      this.camera.fov = narrow ? 58 : 40;
    }
    else if (shot === 'paddock' && this.selected) { const chosen = states.find(s => s.horse.id === this.selected); this.camera.position.set(chosen.x + 4.8, 2.8, chosen.z + 8); this.camera.lookAt(chosen.x + .1, 1.4, chosen.z); this.camera.fov = narrow ? 47 : 34; }
    else if (shot === 'paddock' || shot === 'start') { this.camera.position.set(lead + 12, narrow ? 5.5 : 4.8, narrow ? 22 : 20); this.camera.lookAt(lead - .3, 1.4, 0); this.camera.fov = narrow ? 49 : 42; }
    else if (shot === 'front') { this.camera.position.set(lead + (this.result ? 18 : 29), 2.95, 2.6); this.camera.lookAt(lead - 2, 1.48, 0); this.camera.fov = narrow ? 50 : 35; }
    else if (shot === 'finish' && phase > .83) {
      // Shoot from inside the rail so the near finish post does not hide the pack.
      this.camera.position.set(87, 4.2, 11.8);
      this.camera.lookAt(78, 1.2, 0);
      this.camera.fov = narrow ? 58 : 48;
    }
    else if (shot === 'finish') { this.camera.position.set(lead + 5, 4.8, narrow ? 29 : 27); this.camera.lookAt(lead, 1.1, 0); this.camera.fov = narrow ? 48 : 38; }
    else { this.camera.position.set(lead - 1.5, 3.2, narrow ? 21 : 18.5); this.camera.lookAt(lead - 2.5, 1.4, 1); this.camera.fov = narrow ? 50 : 33; }
    this.camera.updateProjectionMatrix(); this.canvas.dataset.shot = shot; this.sun.position.set(lead - 30, 42, 24); this.sun.target.position.set(lead, 0, 0); this.renderer.render(this.scene, this.camera);
  }
}
