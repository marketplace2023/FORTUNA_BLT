import * as T from '/vendor/three/three.module.js';

const assets = '/assets/racing/';
const material = (color, roughness = .82) => new T.MeshStandardMaterial({ color, roughness });

export function addMesh(parent, geometry, surface, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, surface);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function box(parent, size, position, surface) {
  return addMesh(parent, new T.BoxGeometry(...size), surface, ...position);
}

function turf(scene, textures, redraw) {
  const geometry = new T.PlaneGeometry(600, 460, 12, 460);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const across = position.getY(i);
    const mow = .9 + .105 * Math.sin(across * Math.PI / 2.3);
    const wear = .97 + .03 * Math.sin(x * .17 + across * .2);
    colors.set([mow * wear, mow * wear, mow * wear], i * 3);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  const grass = new T.MeshStandardMaterial({ vertexColors: true, color: 0x6c8e29, roughness: .96 });
  const ground = addMesh(scene, geometry, grass);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  textures.load(assets + 'royale-turf.webp', map => {
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.MirroredRepeatWrapping;
    map.repeat.set(150, 115);
    map.anisotropy = 8;
    grass.color.setHex(0xffffff);
    grass.map = map;
    grass.bumpMap = map;
    grass.bumpScale = .018;
    grass.needsUpdate = true;
    redraw();
  });
}

function panorama(scene, textures, redraw) {
  textures.load(assets + 'royale-horizon.webp', map => {
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = T.MirroredRepeatWrapping;
    map.repeat.set(4, 1);
    const horizon = addMesh(scene, new T.CylinderGeometry(212, 212, 105, 96, 1, true),
      new T.MeshBasicMaterial({ map, side: T.BackSide, fog: false, toneMapped: false }), 0, 29, 0);
    horizon.castShadow = horizon.receiveShadow = false;
    redraw();
  });
}

function plantHedges(scene, textures, redraw) {
  textures.load(assets + 'royale-hedge.webp', map => {
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = T.MirroredRepeatWrapping;
    map.repeat.x = 15;
    map.anisotropy = 4;
    const hedge = new T.MeshStandardMaterial({
      map, alphaTest: .46, side: T.DoubleSide, roughness: 1, color: 0xd8dec2,
    });
    const shrubs = addMesh(scene, new T.PlaneGeometry(270, 2.55), hedge, 0, 1.24, -25);
    shrubs.castShadow = false;
    redraw();
  });
}

function grandstand(scene) {
  const stand = new T.Group();
  stand.position.set(52, 0, -34);
  scene.add(stand);
  const stone = material(0xcac0a9), trim = material(0xe8e1ca, .57);
  const steel = material(0x44534b, .44);
  const roof = new T.MeshStandardMaterial({ color: 0x47584e, emissive: 0x242a21, emissiveIntensity: .23, roughness: .59 });
  const glass = new T.MeshPhysicalMaterial({ color: 0x446a6b, roughness: .22, clearcoat: .65 });
  const fixtures = new T.MeshBasicMaterial({ color: 0xffd68c });
  const seat = material(0xffffff, .62);
  const base = addMesh(stand, new T.PlaneGeometry(80, 14), stone, 0, .016, -1);
  base.rotation.x = -Math.PI / 2;
  base.castShadow = false;
  // Continuous concrete risers, with three separate seating blocks and aisles.
  const rows = 8, blocks = 3, seatsPerBlock = 31;
  const seats = new T.InstancedMesh(new T.BoxGeometry(.47, .29, .16), seat, rows * blocks * seatsPerBlock);
  const cushions = new T.InstancedMesh(new T.BoxGeometry(.47, .10, .40), seat, seats.count);
  const matrix = new T.Matrix4();
  const shades = [0x274d3d, 0x315642, 0x365f49, 0x234234].map(color => new T.Color(color));
  let instance = 0;
  for (let row = 0; row < rows; row++) {
    const height = .46 + row * .43;
    const z = -row * .84;
    box(stand, [55, height, .85], [0, height / 2, z], stone);
    for (let block = 0; block < blocks; block++) {
      for (let column = 0; column < seatsPerBlock; column++) {
        const x = (block - 1) * 18 + (column - 15) * .51;
        seats.setMatrixAt(instance, matrix.makeTranslation(x, height + .34, z - .14));
        cushions.setMatrixAt(instance, matrix.makeTranslation(x, height + .14, z + .02));
        const color = shades[(column * 11 + block * 7 + row) % shades.length];
        seats.setColorAt(instance, color);
        cushions.setColorAt(instance, color);
        instance++;
      }
    }
  }
  seats.receiveShadow = cushions.receiveShadow = true;
  stand.add(seats, cushions);
  box(stand, [55, 4.4, 5], [0, 2.2, -9], stone);
  for (let bay = 0; bay < 12; bay++) {
    const x = -25.3 + bay * 4.6;
    box(stand, [4.26, 1.85, .11], [x, 4.45, -7], glass);
    box(stand, [.15, 2.1, .20], [x - 2.19, 4.45, -6.94], trim);
  }
  const canopy = box(stand, [57.5, .26, 10.9], [0, 7.1, -4.55], roof);
  canopy.rotation.x = -.065;
  box(stand, [57.5, .35, .24], [0, 7.43, .83], steel);
  for (let bay = 0; bay < 7; bay++) {
    const x = (bay - 3) * 8.8;
    box(stand, [.19, 4.8, .23], [x, 4.57, -6.7], steel);
    box(stand, [.17, .23, 10.25], [x, 6.94, -4.6], steel).rotation.x = -.065;
    box(stand, [.63, .04, .19], [x + 2.2, 6.96, -.8], fixtures).castShadow = false;
  }
  box(stand, [55, .095, .11], [0, 1.12, 1.6], trim);
  for (let i = 0; i <= 12; i++) box(stand, [.09, 1.12, .09], [(i - 6) * 4.5, .56, 1.6], trim);
}

function sponsorBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#133d30';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#bf9750';
  ctx.lineWidth = 4;
  ctx.strokeRect(9, 9, 494, 142);
  ctx.fillStyle = '#f8dfa0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 66px Georgia, serif';
  ctx.fillText('ROYAL PARK', 256, 84, 436);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return new T.MeshStandardMaterial({ map: texture, roughness: .62, side: T.DoubleSide });
}

export function mountRaceScenery(scene, textures, redraw) {
  turf(scene, textures, redraw);
  panorama(scene, textures, redraw);
  plantHedges(scene, textures, redraw);
  grandstand(scene);
  const board = sponsorBoard();
  const back = material(0x174035, .54);
  for (let i = 0; i < 10; i++) {
    const x = -111 + i * 24;
    const panel = addMesh(scene, new T.PlaneGeometry(5.9, 1.34), board, x, 1.12, -17.5);
    panel.rotation.x = -.06;
    panel.castShadow = false;
    for (const offset of [-2.35, 2.35]) box(scene, [.08, .94, .08], [x + offset, .47, -17.54], back);
  }
}
