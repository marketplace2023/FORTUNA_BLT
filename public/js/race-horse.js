import * as T from '/vendor/three/three.module.js';
import { mergeGeometries, mergeVertices } from '/vendor/three/BufferGeometryUtils.js';

const coats = [
  0x854425, 0xcec8bd, 0x3b3029, 0x965838,
  0xb48050, 0x633622, 0xdfdcd0, 0x744327,
];
const coatPart = name => name.startsWith('Main') || name === 'Muzzle';

export function smoothGallop(clip) {
  const subdivisions = 6;
  const firstTrack = clip.tracks[0];
  const frameStep = clip.duration / (firstTrack.times.length - 1);
  const duration = Math.fround(clip.duration + frameStep);
  const tracks = clip.tracks.map(track => {
    const count = track.times.length;
    const size = track.getValueSize();
    const frames = count * subdivisions;
    const times = new Float32Array(frames + 1);
    const values = new Float32Array((frames + 1) * size);
    const source = track.values;
    const quaternion = track instanceof T.QuaternionKeyframeTrack;
    const sign = (a, b) => {
      if (!quaternion) return 1;
      let dot = 0;
      for (let i = 0; i < size; i++) dot += source[a + i] * source[b + i];
      return dot < 0 ? -1 : 1;
    };

    // The original clip ends one frame before returning to its starting pose.
    // Use cyclic Catmull–Rom tangents and add that closing interval explicitly.
    for (let key = 0; key < count; key++) {
      const a = (key + count - 1) % count * size;
      const b = key * size;
      const c = (key + 1) % count * size;
      const d = (key + 2) % count * size;
      const signA = sign(b, a), signC = sign(b, c), signD = signC * sign(c, d);
      const start = track.times[key], end = track.times[key + 1] ?? duration;
      for (let sub = 0; sub < subdivisions; sub++) {
        const frame = key * subdivisions + sub;
        const t = sub / subdivisions;
        times[frame] = T.MathUtils.lerp(start, end, t);
        let lengthSquared = 0;
        for (let i = 0; i < size; i++) {
          const p0 = source[a + i] * signA, p1 = source[b + i];
          const p2 = source[c + i] * signC, p3 = source[d + i] * signD;
          const startTangent = (p2 - p0) / 2, endTangent = (p3 - p1) / 2;
          const quadratic = 3 * (p2 - p1) - 2 * startTangent - endTangent;
          const cubic = 2 * (p1 - p2) + startTangent + endTangent;
          const value = p1 + t * (startTangent + t * (quadratic + t * cubic));
          values[frame * size + i] = value;
          lengthSquared += value * value;
        }
        if (quaternion) {
          const length = Math.sqrt(lengthSquared);
          for (let i = 0; i < size; i++) values[frame * size + i] /= length;
        }
      }
    }
    times[frames] = duration;
    values.set(values.subarray(0, size), frames * size);
    return new track.constructor(track.name, times, values);
  });
  return new T.AnimationClip(clip.name, duration, tracks);
}

function subdivideCoat(geometry) {
  // Insert a curved midpoint once per edge. Average the skin weights so the added
  // vertices follow the same animation, including across the face material seams.
  const { position, normal, color, uv, skinIndex, skinWeight } = geometry.attributes;
  const points = Array.from(position.array), normals = Array.from(normal.array);
  const colors = Array.from(color.array), uvs = Array.from(uv.array);
  const joints = Array.from(skinIndex.array), weights = Array.from(skinWeight.array);
  const edgeVertices = new Map();
  const aPoint = new T.Vector3(), bPoint = new T.Vector3(), midpoint = new T.Vector3();
  const aNormal = new T.Vector3(), bNormal = new T.Vector3(), displacement = new T.Vector3();
  const edge = new T.Vector3();
  function split(a, b) {
    const first = Math.min(a, b), second = Math.max(a, b);
    const key = first * position.count + second;
    if (edgeVertices.has(key)) return edgeVertices.get(key);
    const vertex = points.length / 3;
    edgeVertices.set(key, vertex);
    aPoint.fromBufferAttribute(position, a);
    bPoint.fromBufferAttribute(position, b);
    aNormal.fromBufferAttribute(normal, a);
    bNormal.fromBufferAttribute(normal, b);
    edge.subVectors(bPoint, aPoint);
    midpoint.copy(aPoint).addScaledVector(edge, .5);
    displacement.copy(aNormal).multiplyScalar(-.25 * edge.dot(aNormal))
      .addScaledVector(bNormal, .25 * edge.dot(bNormal))
      .clampLength(0, edge.length() * .095);
    points.push(...midpoint.add(displacement).toArray());
    normals.push(...aNormal.add(bNormal).normalize().toArray());
    colors.push((color.getX(a) + color.getX(b)) / 2, (color.getY(a) + color.getY(b)) / 2, (color.getZ(a) + color.getZ(b)) / 2);
    uvs.push((uv.getX(a) + uv.getX(b)) / 2, (uv.getY(a) + uv.getY(b)) / 2);
    const influences = new Map();
    for (const point of [a, b]) {
      for (let i = 0; i < 4; i++) {
        const joint = joints[point * 4 + i];
        const weight = weights[point * 4 + i];
        if (weight > 0) influences.set(joint, (influences.get(joint) ?? 0) + weight);
      }
    }
    const best = [...influences].sort((left, right) => right[1] - left[1] || left[0] - right[0]).slice(0, 4);
    const total = best.reduce((sum, [, weight]) => sum + weight, 0);
    for (let i = 0; i < 4; i++) {
      joints.push(best[i]?.[0] ?? 0);
      weights.push(best[i] ? best[i][1] / total : 0);
    }
    return vertex;
  }

  const indices = [];
  const source = geometry.index.array;
  for (let i = 0; i < source.length; i += 3) {
    const [a, b, c] = source.subarray(i, i + 3);
    const ab = split(a, b), bc = split(b, c), ca = split(c, a);
    indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
}

// The glTF separates the head and body by material. Match their normals at the shared edges.
export function prepareHorse(template) {
  const normals = new Map();
  const coat = [];
  const key = (x, y, z) => [x, y, z].map(n => Math.round(n * 1e6)).join('/');
  template.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const source = node.geometry.clone();
    source.deleteAttribute('normal');
    const geometry = mergeVertices(source, .0001);
    source.dispose();
    geometry.computeVertexNormals();
    node.geometry = geometry;
    if (!coatPart(node.material.name)) return;

    const { position, normal } = geometry.attributes;
    const keys = [];
    const colors = new Float32Array(position.count * 3);
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const id = key(x, y, z);
      const n = normals.get(id) ?? new T.Vector3();
      n.add(new T.Vector3().fromBufferAttribute(normal, i));
      normals.set(id, n);
      keys.push(id);

      // Coordinates are in the asset's bind pose, with Z up and -Y forward.
      const stockings = 1 - T.MathUtils.smoothstep(z, .003, .018);
      const muzzle = 1 - T.MathUtils.smoothstep(y, -.034, -.029);
      const topline = T.MathUtils.smoothstep(z, .025, .038) * (1 - T.MathUtils.smoothstep(Math.abs(x), .002, .006));
      const flank = Math.sin(235 * y + 480 * z) * Math.cos(210 * z - 120 * y);
      const light = 1 - .50 * stockings - .37 * muzzle - .16 * topline + .09 * flank;
      colors.set([light, light * (.98 - .04 * topline), light * (.97 - .04 * flank)], i * 3);
      // Share a bind-pose projection across the face and body so the strands stay with the skin.
      uv.set([y * 75, (z + .24 * Math.abs(x)) * 122], i * 2);
    }
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
    coat.push({ geometry, normal, keys });
  });
  for (const n of normals.values()) n.normalize();
  for (const { geometry, normal, keys } of coat) {
    keys.forEach((id, i) => {
      const { x, y, z } = normals.get(id);
      normal.setXYZ(i, x, y, z);
    });
    subdivideCoat(geometry);
  }
}

function strip(points, crosswise, width) {
  const path = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)));
  const vertices = [];
  const indices = [];
  const segments = 16;
  for (let i = 0; i <= segments; i++) {
    const point = path.getPoint(i / segments);
    const edge = crosswise(path.getTangent(i / segments)).normalize().multiplyScalar(width / 2);
    vertices.push(...point.clone().sub(edge).toArray(), ...point.add(edge).toArray());
    if (i < segments) {
      const a = 2 * i;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function bridle(model, root) {
  model.updateWorldMatrix(true, true);
  const head = model.getObjectByName('Head');
  const tack = new T.Group();
  tack.name = 'Bridle';
  // Fit the leather in normalized race coordinates, then let the Head bone carry it.
  tack.matrixAutoUpdate = false;
  tack.matrix.copy(head.matrixWorld).invert().multiply(root.matrixWorld);
  head.add(tack);
  const straps = [
    strip([
      [1.49, 1.752, -.077], [1.491, 1.82, -.077], [1.491, 1.904, -.043],
      [1.493, 1.927, .013], [1.496, 1.905, .073], [1.498, 1.816, .105], [1.50, 1.746, .088],
    ], () => new T.Vector3(1, -1.45, 0), .032),
    strip([
      [1.232, 2.065, -.12], [1.307, 2.102, -.105], [1.336, 2.147, -.053],
      [1.335, 2.154, .013], [1.332, 2.146, .071], [1.30, 2.104, .133], [1.235, 2.065, .147],
    ], () => new T.Vector3(1, -.3, 0), .035),
  ];
  const anchors = [];
  const metal = new T.MeshStandardMaterial({ color: 0xb5ada3, roughness: .34, metalness: .45 });
  for (const side of [-1, 1]) {
    const point = (x, y, width) => [x, y, .014 + side * width];
    const end = point(1.549, 1.725, .089);
    straps.push(strip([
      point(1.186, 2.144, .107), point(1.230, 2.067, .139),
      point(1.255, 1.961, .155), point(1.325, 1.855, .151),
      point(1.438, 1.779, .092), end,
    ], tangent => new T.Vector3(0, 0, side).cross(tangent), .036));
    const ring = new T.Mesh(new T.TorusGeometry(.022, .0055, 5, 12), metal);
    ring.name = 'Bit';
    ring.position.set(...end);
    tack.add(ring);
    anchors.push(ring);
  }
  const leather = new T.MeshStandardMaterial({ color: 0x271b16, roughness: .62, side: T.DoubleSide });
  const rigging = new T.Mesh(mergeGeometries(straps), leather);
  rigging.castShadow = true;
  tack.add(rigging);
  for (const strap of straps) strap.dispose();
  return anchors;
}

// Apply race colors to this clone and return the two animated bit anchors, left then right.
export function styleHorse(model, root, index, coatMap) {
  model.traverse(node => {
    if (!node.isSkinnedMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    node.frustumCulled = false;
    const { name } = node.material;
    if (coatPart(name)) {
      const material = new T.MeshPhysicalMaterial({
        name, color: coats[index], map: coatMap ?? null, vertexColors: true,
        roughness: name === 'Muzzle' ? .52 : .44,
        clearcoat: .16, clearcoatRoughness: .4, specularIntensity: .61,
      });
      if (name === 'Muzzle') material.color.lerp(new T.Color(0x51423b), .34);
      node.material = material;
      return;
    }
    const material = node.material.clone();
    material.metalness = 0;
    material.roughness = .66;
    if (name === 'Hair') {
      material.color.setHex(index === 6 ? 0x68625c : 0x2e2723);
      material.roughness = .54;
    } else if (name === 'Hooves') {
      material.color.setHex(index === 1 || index === 6 ? 0x545251 : 0x302b26);
      material.roughness = .55;
    } else if (name === 'Eye_Black') {
      material.roughness = .21;
    }
    node.material = material;
  });
  return bridle(model, root);
}
