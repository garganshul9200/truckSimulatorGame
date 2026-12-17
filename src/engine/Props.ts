import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FacadeKind, concreteTexture, facadeTextures, hash2, warningSignTexture } from './Textures';

/* -------------------------------------------------------------------------------------------------
 * Scenery generators. Everything is built from procedural geometry with vertex colours and rendered
 * with InstancedMesh, so hundreds of trees / rocks cost only a handful of draw calls.
 * ------------------------------------------------------------------------------------------------- */

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export interface ChunkedBatch {
  mesh: THREE.InstancedMesh;
  cx: number;
  cz: number;
}

export class Batch {
  private readonly matrices: THREE.Matrix4[] = [];
  constructor(
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly castShadow = true
  ) {}

  add(x: number, y: number, z: number, rotY: number, sx: number, sy = sx, sz = sx): void {
    _e.set(0, rotY, 0);
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    this.matrices.push(new THREE.Matrix4().compose(_p, _q, _s));
  }

  get count(): number {
    return this.matrices.length;
  }

  build(parent: THREE.Object3D): THREE.InstancedMesh | null {
    if (this.matrices.length === 0) return null;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // instances span the whole route
    parent.add(mesh);
    return mesh;
  }

  /**
   * Build as a grid of chunks instead of one route-long mesh, so each chunk can be culled on its
   * own. Used for ground cover, which is far too numerous to keep drawing once it is behind you.
   */
  buildChunked(parent: THREE.Object3D, chunkSize: number): ChunkedBatch[] {
    const grid = new Map<string, THREE.Matrix4[]>();
    for (const m of this.matrices) {
      const key = `${Math.floor(m.elements[12] / chunkSize)},${Math.floor(m.elements[14] / chunkSize)}`;
      const list = grid.get(key);
      if (list) list.push(m);
      else grid.set(key, [m]);
    }
    const out: ChunkedBatch[] = [];
    for (const list of grid.values()) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, list.length);
      let cx = 0;
      let cz = 0;
      list.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        cx += m.elements[12];
        cz += m.elements[14];
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = this.castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // visibility is driven by distance below
      parent.add(mesh);
      out.push({ mesh, cx: cx / list.length, cz: cz / list.length });
    }
    return out;
  }
}

type ColorFn = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => THREE.Color;

function colored(geo: THREE.BufferGeometry, fn: ColorFn): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = fn(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i));
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function tint(hex: number, jitter: number, n: number): THREE.Color {
  const c = new THREE.Color(hex);
  const k = 1 + (n - 0.5) * jitter;
  return c.multiplyScalar(k);
}

function noisyIco(radius: number, detail: number, amp: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = hash2(Math.round(x * 4) + seed, Math.round(y * 4) + Math.round(z * 4), seed) - 0.5;
    const k = 1 + n * amp * 2 + Math.sin(x * 3 + seed) * amp * 0.5;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

export function makePineGeometry(seed: number, snow: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.2, 2.4, 7);
  trunk.translate(0, 1.2, 0);
  parts.push(colored(trunk, (_x, y) => tint(0x4a3320, 0.25, y * 0.37)));

  for (let i = 0; i < 4; i++) {
    const r = 2.3 - i * 0.5;
    const h = 2.6 - i * 0.2;
    const y0 = 1.3 + i * 1.25;
    const cone = new THREE.ConeGeometry(r, h, 10, 2);
    const pos = cone.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      const a = Math.atan2(z, x);
      const k = 1 + 0.2 * Math.sin(a * 5 + seed + i * 2) + 0.08 * Math.sin(a * 11 + seed);
      pos.setXYZ(v, x * k, pos.getY(v) + 0.1 * Math.sin(a * 3 + i), z * k);
    }
    cone.computeVertexNormals();
    cone.translate(0, y0 + h / 2, 0);
    parts.push(
      colored(cone, (x, y, z, _nx, ny) => {
        const c = tint(0x1d4a28, 0.35, hash2(Math.round(x * 3), Math.round(z * 3), seed + i));
        c.lerp(new THREE.Color(0x2f6b3a), (y - y0) / h * 0.5);
        if (snow && ny > 0.15) c.lerp(new THREE.Color(0xf2f6fb), 0.8);
        return c;
      })
    );
  }
  return mergeGeometries(parts, false)!;
}

export function makeBroadleafGeometry(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.32, 3.0, 8);
  trunk.translate(0, 1.5, 0);
  parts.push(colored(trunk, (_x, y) => tint(0x5a3d26, 0.3, y * 0.31)));
  const blobs: Array<[number, number, number, number]> = [
    [0, 4.3, 0, 1.9], [0.95, 3.7, 0.4, 1.4], [-0.95, 3.6, -0.3, 1.5], [0.2, 5.3, -0.3, 1.3], [-0.3, 3.5, 1.05, 1.3],
  ];
  blobs.forEach(([x, y, z, r], i) => {
    const g = noisyIco(r, 1, 0.14, seed + i * 5);
    g.translate(x, y, z);
    parts.push(
      colored(g, (vx, vy, vz, _nx, ny) => {
        const c = tint(0x3b7d2c, 0.45, hash2(Math.round(vx * 2), Math.round(vz * 2), seed + i));
        c.multiplyScalar(0.7 + 0.45 * (ny * 0.5 + 0.5));
        c.lerp(new THREE.Color(0x5b9a38), Math.max(0, (vy - 3.5) / 3) * 0.4);
        return c;
      })
    );
  });
  return mergeGeometries(parts, false)!;
}

export function makeBoulderGeometry(seed: number): THREE.BufferGeometry {
  const g = noisyIco(1, 2, 0.2, seed);
  g.scale(1.15, 0.78, 1);
  return colored(g, (x, y, z, _nx, ny) => {
    const strata = 0.5 + 0.5 * Math.sin(y * 7 + seed);
    const c = new THREE.Color(0xb0b2b5).multiplyScalar(0.62 + 0.3 * hash2(Math.round(x * 5), Math.round(z * 5), seed) + 0.1 * strata);
    c.multiplyScalar(0.8 + 0.3 * ny);
    return c;
  });
}

export function makeBushGeometry(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = noisyIco(0.55 + i * 0.1, 1, 0.16, seed + i);
    g.translate((i - 1) * 0.5, 0.45, (i % 2) * 0.3);
    parts.push(colored(g, (x, y, z) => tint(0x365f2a, 0.5, hash2(Math.round(x * 4), Math.round(z * 4), seed + i)).multiplyScalar(0.7 + y * 0.4)));
  }
  return mergeGeometries(parts, false)!;
}

export function makeCactusGeometry(): THREE.BufferGeometry {
  const green = (_x: number, y: number): THREE.Color => tint(0x3a7a3a, 0.3, y * 0.5);
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CapsuleGeometry(0.28, 2.4, 4, 10);
  body.translate(0, 1.5, 0);
  parts.push(colored(body, green));
  for (const sx of [-1, 1]) {
    const arm = new THREE.CapsuleGeometry(0.17, 0.8, 4, 8);
    arm.translate(sx * 0.62, 1.9 + (sx > 0 ? 0.3 : 0), 0);
    parts.push(colored(arm, green));
    const elbow = new THREE.CapsuleGeometry(0.15, 0.4, 4, 8);
    elbow.rotateZ(Math.PI / 2);
    elbow.translate(sx * 0.4, 1.45 + (sx > 0 ? 0.3 : 0), 0);
    parts.push(colored(elbow, green));
  }
  return mergeGeometries(parts, false)!;
}

export function makeLampGeometry(): THREE.BufferGeometry {
  const grey = (): THREE.Color => new THREE.Color(0x777f88);
  const pole = new THREE.CylinderGeometry(0.06, 0.09, 6.4, 8);
  pole.translate(0, 3.2, 0);
  const arm = new THREE.BoxGeometry(1.5, 0.08, 0.08);
  arm.translate(0.7, 6.35, 0);
  const head = new THREE.BoxGeometry(0.55, 0.12, 0.28);
  head.translate(1.4, 6.3, 0);
  return mergeGeometries([colored(pole, grey), colored(arm, grey), colored(head, () => new THREE.Color(0x3b4148))], false)!;
}

export function makeLampGlowGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.46, 0.04, 0.22);
  g.translate(1.4, 6.22, 0);
  return g;
}

export function makePoleGeometry(): THREE.BufferGeometry {
  const wood = (_x: number, y: number): THREE.Color => tint(0x5d4631, 0.3, y * 0.4);
  const pole = new THREE.CylinderGeometry(0.11, 0.16, 9.2, 8);
  pole.translate(0, 4.6, 0);
  const cross = new THREE.BoxGeometry(2.3, 0.12, 0.12);
  cross.translate(0, 8.5, 0);
  const parts = [colored(pole, wood), colored(cross, wood)];
  for (const x of [-1, 0, 1]) {
    const ins = new THREE.CylinderGeometry(0.05, 0.07, 0.2, 6);
    ins.translate(x * 0.95, 8.68, 0);
    parts.push(colored(ins, () => new THREE.Color(0x8aa8a0)));
  }
  return mergeGeometries(parts, false)!;
}

export function makeFenceGeometry(): THREE.BufferGeometry {
  const wood = (_x: number, y: number): THREE.Color => tint(0x7a5c3c, 0.35, y * 3 + 0.2);
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-2, 2]) {
    const post = new THREE.BoxGeometry(0.12, 1.25, 0.12);
    post.translate(x, 0.62, 0);
    parts.push(colored(post, wood));
  }
  for (const y of [0.45, 0.95]) {
    const rail = new THREE.BoxGeometry(4.1, 0.1, 0.06);
    rail.translate(0, y, 0);
    parts.push(colored(rail, wood));
  }
  return mergeGeometries(parts, false)!;
}

export function makeSnowbankGeometry(seed: number): THREE.BufferGeometry {
  const g = noisyIco(1.2, 1, 0.12, seed);
  g.scale(2.4, 0.62, 1.4);
  return colored(g, (_x, y, _z, _nx, ny) => new THREE.Color(0xeef3fa).multiplyScalar(0.85 + 0.15 * ny + y * 0.05));
}

export function makeDelineatorGeometry(): THREE.BufferGeometry {
  const post = new THREE.CylinderGeometry(0.035, 0.04, 0.95, 6);
  post.translate(0, 0.47, 0);
  const cap = new THREE.CylinderGeometry(0.045, 0.045, 0.16, 6);
  cap.translate(0, 0.85, 0);
  return mergeGeometries([colored(post, () => new THREE.Color(0xf2f2ee)), colored(cap, () => new THREE.Color(0xd8281c))], false)!;
}

export function makeGuardPostGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.1, 0.95, 0.1);
  g.translate(0, 0.45, 0);
  return g;
}

/** Large background mountain: displaced cone with rock -> forest -> snow vertex colours. */
export function makeMountainGeometry(
  seed: number,
  desert: boolean,
  snowy: boolean,
  detail: 'low' | 'medium' | 'high' = 'high'
): THREE.BufferGeometry {
  // ridge count is what sells the silhouette, so spend segments radially before vertically
  const radial = detail === 'low' ? 34 : detail === 'medium' ? 44 : 56;
  const vertical = detail === 'low' ? 13 : detail === 'medium' ? 17 : 22;
  const g = new THREE.ConeGeometry(1, 1, radial, vertical, true);
  g.translate(0, 0.5, 0);
  const pos = g.getAttribute('position');

  // Fractal ridges. A single low-frequency wobble gives a smooth cone that reads as a paper
  // triangle on the horizon; stacking octaves and cutting erosion gullies gives a real skyline.
  const ridgeAt = (a: number, y: number): number => {
    let k = 1;
    k += 0.3 * Math.sin(a * 3 + seed);
    k += 0.17 * Math.sin(a * 6.3 - seed * 1.7);
    k += 0.1 * Math.sin(a * 11.1 + seed * 0.6);
    k += 0.055 * Math.sin(a * 21.7 - seed * 2.3);
    k += 0.09 * (hash2(Math.round(a * 14), Math.round(y * 18), seed) - 0.5);
    // gullies deepen towards the base, where water would have cut them
    const gully = Math.sin(a * 8.5 + seed * 3) * Math.sin(a * 3.2 - seed);
    k -= 0.11 * Math.max(0, gully) * (1 - y) * (1 - y);
    // shoulders flare out near the foot
    k *= 1 + 0.26 * Math.pow(1 - y, 2.2);
    return k;
  };

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = ridgeAt(a, y);
    // vertical relief: benches and crags rather than a straight profile
    const dy =
      0.035 * Math.sin(a * 7 + seed) * (1 - y) +
      0.022 * Math.sin(y * 23 + a * 4 + seed * 2) +
      0.03 * (hash2(Math.round(a * 11), Math.round(y * 26), seed + 5) - 0.5);
    pos.setXYZ(i, x * k, Math.min(1, Math.max(0, y + dy)), z * k);
  }
  g.computeVertexNormals();

  return colored(g, (x, y, z, _nx, ny) => {
    const a = Math.atan2(z, x);
    const n = hash2(Math.round(x * 20), Math.round(z * 20), seed);
    const fine = hash2(Math.round(x * 60), Math.round(z * 60), seed + 11);
    // ny is the upward component of the face normal: low = cliff, high = ledge
    const steep = 1 - Math.min(1, Math.max(0, ny));
    let c: THREE.Color;
    if (desert) {
      c = new THREE.Color(0x8d6440).lerp(new THREE.Color(0xd2a675), y * 0.8 + fine * 0.2);
      c.lerp(new THREE.Color(0x6b4a2e), steep * 0.45);
    } else if (y < 0.26 - n * 0.05 && !snowy) {
      // forested skirt
      c = new THREE.Color(0x2f4a30).lerp(new THREE.Color(0x44603f), fine);
      c.lerp(new THREE.Color(0x5d5b54), steep * 0.55);
    } else {
      c = new THREE.Color(0x585d64).lerp(new THREE.Color(0x8d9099), y * 0.55 + fine * 0.45);
      c.lerp(new THREE.Color(0x3c4046), steep * 0.5); // cliffs read darker
    }
    c.multiplyScalar(0.82 + 0.3 * n);
    if (!desert) {
      // snow settles on ledges and in gullies, not on vertical rock
      const snowLine = snowy ? 0.2 : 0.58;
      const lie = (1 - steep) * 0.9 + 0.1;
      const wobble = (n - 0.5) * 0.1 + Math.sin(a * 5 + seed) * 0.035;
      const cover = smoothstep(snowLine + wobble, snowLine + wobble + 0.17, y) * lie;
      c.lerp(new THREE.Color(0xeef3fa), Math.min(1, cover * 1.15));
    }
    return c;
  });
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/* -------------------------------------------------------------------------------------- buildings */

const buildingMatCache = new Map<string, THREE.Material[]>();

function buildingMaterials(kind: FacadeKind, night: boolean): THREE.Material[] {
  const key = `${kind}:${night}`;
  const hit = buildingMatCache.get(key);
  if (hit) return hit;
  const f = facadeTextures(kind);
  const side = new THREE.MeshStandardMaterial({
    map: f.map,
    emissiveMap: f.emissive,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: night ? 1.4 : 0.0,
    roughness: kind === 'warehouse' ? 0.55 : 0.8,
    metalness: kind === 'warehouse' ? 0.5 : 0.05,
  });
  const concrete = concreteTexture();
  const roof = new THREE.MeshStandardMaterial({ map: concrete.map, roughness: 0.95, color: 0x777777 });
  const mats = [side, side, roof, roof, side, side]; // +x -x +y -y +z -z
  buildingMatCache.set(key, mats);
  return mats;
}

export function makeBuilding(kind: FacadeKind, w: number, h: number, d: number, night: boolean): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv');
  const nor = geo.getAttribute('normal');
  const TILE_W = 14;
  const TILE_H = 22;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (ny > 0.5) uv.setXY(i, (uv.getX(i) * w) / TILE_W, (uv.getY(i) * d) / TILE_W);
    else if (nx > 0.5) uv.setXY(i, (uv.getX(i) * d) / TILE_W, (uv.getY(i) * h) / TILE_H);
    else uv.setXY(i, (uv.getX(i) * w) / TILE_W, (uv.getY(i) * h) / TILE_H);
  }
  const mesh = new THREE.Mesh(geo, buildingMaterials(kind, night));
  mesh.position.y = h / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.9 }));
  rim.position.y = h + 0.25;
  rim.castShadow = true;
  group.add(rim);
  const ac = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3, w * 0.25), 1.2, Math.min(2.4, d * 0.2)), new THREE.MeshStandardMaterial({ color: 0xaab2ba, roughness: 0.5, metalness: 0.6 }));
  ac.position.set(w * 0.2, h + 1.0, d * 0.15);
  ac.castShadow = true;
  group.add(ac);
  return group;
}

export function makeBarn(): THREE.Group {
  const g = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: 0x8a2f24, roughness: 0.85 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x4b4f55, roughness: 0.6, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.6, 8), wall);
  body.position.y = 1.8;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const shape = new THREE.Shape([new THREE.Vector2(-3.4, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(0, 2.4)]);
  const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 8.4, bevelEnabled: false }), roof);
  gable.position.set(0, 3.6, -4.2);
  gable.castShadow = true;
  g.add(gable);
  const door = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 0.1), new THREE.MeshStandardMaterial({ color: 0xe9e3d3, roughness: 0.8 }));
  door.position.set(0, 1.3, 4.04);
  g.add(door);
  return g;
}

export function makeWarningSign(direction: 'left' | 'right'): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8), new THREE.MeshStandardMaterial({ color: 0x9aa3ac, metalness: 0.8, roughness: 0.4 }));
  pole.position.y = 1.3;
  pole.castShadow = true;
  g.add(pole);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 1.0),
    new THREE.MeshStandardMaterial({ map: warningSignTexture(direction), transparent: false, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide })
  );
  plate.position.set(0, 2.45, 0.06);
  plate.castShadow = true;
  g.add(plate);
  return g;
}
