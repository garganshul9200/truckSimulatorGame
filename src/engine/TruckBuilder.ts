import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalStyle, HeadlightStyle, TruckClassId, TruckCustomisation } from '../data/types';
import { paintSurface, plankTexture, plateTexture, treadTexture } from './Textures';
import { truckModelOf } from '../data/trucks';

export interface BuiltTruck {
  root: THREE.Group;
  bodyGroup: THREE.Group; // pitches/rolls with suspension
  frontWheelPivots: THREE.Group[];
  allWheelSpinners: THREE.Object3D[];
  cabinSteerWheel: THREE.Group;
  cabinCameraAnchor: THREE.Object3D;
  headlightSpots: THREE.SpotLight[];
  headlightCones: THREE.Mesh[];
  /** Windshield and side glass. Hidden in the cabin camera so the view is not tinted black. */
  cabGlass: THREE.Mesh[];
  brakeLightMats: THREE.MeshStandardMaterial[];
  reverseLightMats: THREE.MeshStandardMaterial[];
  beaconLight: THREE.Object3D | null;
  trailerGroup: THREE.Group | null;
  trailerWheels: THREE.Object3D[];
  hitchPoint: THREE.Vector3;
  length: number;
  width: number;
}

/* ------------------------------------------------------------------------------------------- helpers */

const matCache = new Map<string, THREE.Material>();
function cached<T extends THREE.Material>(key: string, make: () => T): T {
  const hit = matCache.get(key);
  if (hit) return hit as T;
  const m = make();
  matCache.set(key, m);
  return m;
}

const std = (color: THREE.ColorRepresentation, rough: number, metal: number): THREE.MeshStandardMaterial =>
  cached(`std:${new THREE.Color(color).getHexString()}:${rough}:${metal}`, () =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })
  );

const paintMat = (color: string, rough = 0.34): THREE.MeshPhysicalMaterial =>
  cached(`paint:${color}:${rough}`, () =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: rough,
      metalness: 0.16, // a hint of metallic flake, not a metal shell
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.6,
      roughnessMap: paintSurface(),
    })
  );

const glassMat = (): THREE.MeshPhysicalMaterial =>
  cached('glass', () =>
    new THREE.MeshPhysicalMaterial({
      color: 0x16222e,
      roughness: 0.035,
      metalness: 0.25,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      envMapIntensity: 2.6,
    })
  );

const chromeMat = (): THREE.MeshStandardMaterial =>
  cached('chrome', () => new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.12, metalness: 1, envMapIntensity: 2.1 }));
const rubberMat = (): THREE.MeshStandardMaterial => std(0x101113, 0.9, 0.05);
const darkPlastic = (): THREE.MeshStandardMaterial => std(0x17191c, 0.75, 0.15);

const geoCache = new Map<string, THREE.BufferGeometry>();

/**
 * Rounded box with a detail level that matches the part's size, and shared between identical parts.
 *
 * Three subdivisions on a 4 cm tail light cost 1764 vertices and look exactly like 324. Small parts
 * now get one segment, which is where most of the fleet's vertex budget used to go.
 */
function rbox(w: number, h: number, d: number, r = 0.03): THREE.BufferGeometry {
  const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const smallest = Math.min(w, h, d);
  const segments = smallest < 0.3 ? 1 : smallest < 0.9 ? 2 : 3;
  const key = `rb:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}:${radius.toFixed(3)}:${segments}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const g = new RoundedBoxGeometry(w, h, d, segments, radius);
  geoCache.set(key, g);
  return g;
}

/**
 * Collapse a static model into one mesh per material. Vehicles are built from dozens of small
 * boxes; drawn separately that is dozens of draw calls each, which is what a phone actually
 * chokes on. Geometry and materials are untouched, so the result renders identically.
 */
export function mergeStaticParts(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; shadow: boolean; receive: boolean }>();
  const victims: THREE.Mesh[] = [];

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (m.userData.keepSeparate) return;
    if (Array.isArray(m.material)) return;
    const mat = m.material as THREE.Material;
    const g = m.geometry;
    if (!g.getAttribute('position')) return;
    victims.push(m);
    let b = buckets.get(mat);
    if (!b) {
      b = { geos: [], shadow: false, receive: false };
      buckets.set(mat, b);
    }
    const baked = g.clone();
    baked.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    // merging requires one identical attribute set across the group
    for (const name of Object.keys(baked.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') baked.deleteAttribute(name);
    }
    if (!baked.getAttribute('uv')) {
      const count = baked.getAttribute('position').count;
      baked.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!baked.getAttribute('normal')) baked.computeVertexNormals();
    b.geos.push(baked);
    b.shadow = b.shadow || m.castShadow;
    b.receive = b.receive || m.receiveShadow;
  });

  for (const m of victims) m.removeFromParent();
  for (const [mat, b] of buckets) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) {
      // mismatched attributes: fall back to leaving this bucket unmerged
      b.geos.forEach((g) => {
        const mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = b.shadow;
        mesh.receiveShadow = b.receive;
        root.add(mesh);
      });
      continue;
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = b.shadow;
    mesh.receiveShadow = b.receive;
    root.add(mesh);
  }
}

function put(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Extrudes a side-view silhouette (u = forward, v = up) across `width`. After the call the shape's origin sits at z = 0
 * and extends toward -Z (the truck's front), centred on x = 0.
 */
export function extrudeSideProfile(points: Array<[number, number]>, width: number, bevel = 0.05): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([u, v], i) => (i === 0 ? shape.moveTo(u, v) : shape.lineTo(u, v)));
  shape.closePath();
  const depth = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function cylAlong(axis: 'x' | 'y' | 'z', radius: number, length: number, seg = 20): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, length, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return g;
}

function getHeadlightHex(style: HeadlightStyle): number {
  switch (style) {
    case 'led_white': return 0xf8fafc;
    case 'amber_fog': return 0xfbbf24;
    case 'xenon_blue': return 0x9fdcff;
    default: return 0xfff0b0;
  }
}

/* ---------------------------------------------------------------------------------------- textures */

function createBodyTexture(bodyColor: string, decal: DecalStyle, seams: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bodyColor;
  ctx.fillRect(0, 0, 1024, 512);
  const gr = ctx.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, 'rgba(255,255,255,0.10)');
  gr.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 1024, 512);

  if (decal === 'racing_stripe') {
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 190, 1024, 52);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 256, 1024, 24);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 288, 1024, 16);
  } else if (decal === 'hazard_chevron') {
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 350, 1024, 112);
    ctx.fillStyle = '#111827';
    for (let x = -120; x < 1160; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, 350); ctx.lineTo(x + 48, 350); ctx.lineTo(x + 96, 462); ctx.lineTo(x + 48, 462);
      ctx.closePath();
      ctx.fill();
    }
  } else if (decal === 'mountain_crest') {
    ctx.fillStyle = 'rgba(15,23,42,0.38)';
    ctx.beginPath();
    ctx.moveTo(0, 512); ctx.lineTo(260, 220); ctx.lineTo(440, 370); ctx.lineTo(660, 144); ctx.lineTo(880, 350); ctx.lineTo(1024, 240); ctx.lineTo(1024, 512);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(80, 420); ctx.lineTo(260, 220); ctx.lineTo(440, 370); ctx.lineTo(660, 144); ctx.lineTo(950, 420);
    ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 52px sans-serif';
    ctx.fillText('ALPINE CARGO', 330, 462);
  } else if (decal === 'fleet_gold') {
    ctx.fillStyle = '#d97706'; ctx.fillRect(48, 68, 928, 16); ctx.fillRect(48, 428, 928, 16);
    ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 72px sans-serif'; ctx.fillText('TRUCK JOURNEY', 216, 256);
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 40px sans-serif'; ctx.fillText('GRAND LOGISTICS DIVISION', 224, 332);
  } else {
    drawExtraDecal(ctx, decal);
  }
  if (seams) {
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let x = 128; x < 1024; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
      for (let y = 20; y < 512; y += 48) { ctx.beginPath(); ctx.arc(x + 8, y, 2.4, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ------------------------------------------------------------------------------- extra liveries */

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flower(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, petal: string, centre: string): void {
  ctx.fillStyle = petal;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.42, r * 0.22, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = centre;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

/** Extra liveries added for the Play Store release. All drawn procedurally (no image assets). */
function drawExtraDecal(ctx: CanvasRenderingContext2D, decal: DecalStyle): void {
  const rnd = seeded(decal.length * 7919);
  switch (decal) {
    case 'desi_art': {
      // painted folk-art panels: bunting borders, flowers and the classic rear slogan
      const bunt = ['#e11d48', '#f59e0b', '#16a34a', '#2563eb', '#a21caf', '#facc15'];
      for (let x = 0, i = 0; x < 1024; x += 48, i++) {
        ctx.fillStyle = bunt[i % bunt.length];
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 48, 0); ctx.lineTo(x + 24, 46); ctx.closePath(); ctx.fill();
        ctx.fillStyle = bunt[(i + 3) % bunt.length];
        ctx.beginPath(); ctx.moveTo(x, 512); ctx.lineTo(x + 48, 512); ctx.lineTo(x + 24, 466); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(15,23,42,0.85)';
      ctx.fillRect(170, 150, 684, 212);
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 10; ctx.strokeRect(182, 162, 660, 188);
      ctx.fillStyle = '#facc15'; ctx.font = 'bold 86px sans-serif';
      ctx.fillText('HORN OK', 318, 252);
      ctx.fillStyle = '#f472b6'; ctx.font = 'bold 64px sans-serif';
      ctx.fillText('PLEASE', 400, 328);
      flower(ctx, 92, 256, 62, '#f43f5e', '#facc15');
      flower(ctx, 932, 256, 62, '#22c55e', '#f97316');
      flower(ctx, 92, 120, 30, '#38bdf8', '#fde047');
      flower(ctx, 932, 392, 30, '#c084fc', '#fde047');
      break;
    }
    case 'flame_rider': {
      const grad = ctx.createLinearGradient(0, 0, 640, 0);
      grad.addColorStop(0, '#fde047'); grad.addColorStop(0.45, '#f97316'); grad.addColorStop(1, '#dc2626');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 170);
      for (let k = 0; k < 7; k++) {
        const y = 170 + k * 28;
        ctx.quadraticCurveTo(300 + rnd() * 120, y - 40, 520 + k * 55 + rnd() * 80, y + 10);
        ctx.quadraticCurveTo(320, y + 24, 0, y + 28);
      }
      ctx.lineTo(0, 400);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.stroke();
      break;
    }
    case 'desert_camo': {
      const cols = ['#a16207', '#d6b37a', '#78350f', '#e7d3a8'];
      for (let k = 0; k < 70; k++) {
        ctx.fillStyle = cols[k % cols.length];
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        const x = rnd() * 1024, y = rnd() * 512, r = 28 + rnd() * 60;
        ctx.ellipse(x, y, r, r * (0.45 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'rescue_check': {
      const sz = 64;
      for (let row = 0; row < 2; row++) {
        for (let x = 0; x < 1024; x += sz) {
          ctx.fillStyle = (x / sz + row) % 2 === 0 ? '#facc15' : '#1d4ed8';
          ctx.fillRect(x, 300 + row * sz, sz, sz);
        }
      }
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 280, 1024, 14); ctx.fillRect(0, 434, 1024, 14);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 92px sans-serif'; ctx.fillText('RESCUE', 330, 210);
      ctx.fillStyle = '#dc2626'; ctx.fillRect(170, 136, 110, 32); ctx.fillRect(209, 97, 32, 110);
      break;
    }
    case 'neon_grid': {
      ctx.fillStyle = '#0b0420'; ctx.fillRect(0, 0, 1024, 512);
      const sun = ctx.createLinearGradient(0, 80, 0, 300);
      sun.addColorStop(0, '#fde047'); sun.addColorStop(1, '#ec4899');
      ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(512, 290, 170, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0b0420';
      for (let y = 200; y < 290; y += 22) ctx.fillRect(330, y, 364, 6 + (y - 200) / 12);
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 3; ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 12;
      for (let y = 300; y < 512; y += 18 + (y - 300) / 6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke(); }
      for (let x = -600; x <= 1600; x += 90) { ctx.beginPath(); ctx.moveTo(512, 290); ctx.lineTo(x, 512); ctx.stroke(); }
      ctx.shadowBlur = 0;
      break;
    }
    case 'tiger_stripe': {
      ctx.fillStyle = '#111827';
      for (let x = -40; x < 1080; x += 70 + rnd() * 40) {
        const w = 18 + rnd() * 22, top = rnd() * 60, bend = (rnd() - 0.5) * 120;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.quadraticCurveTo(x + bend, 256, x + w * 0.2, 512 - rnd() * 80);
        ctx.lineTo(x + w * 0.2 + 6, 512 - rnd() * 60);
        ctx.quadraticCurveTo(x + bend + w, 256, x + w, top + 30);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'carbon_fiber': {
      ctx.fillStyle = '#18181b'; ctx.fillRect(0, 0, 1024, 512);
      for (let y = 0; y < 512; y += 16) {
        for (let x = 0; x < 1024; x += 16) {
          const on = ((x + y) / 16) % 2 === 0;
          const g = ctx.createLinearGradient(x, y, x + 16, y + 16);
          g.addColorStop(0, on ? '#3f3f46' : '#27272a'); g.addColorStop(1, on ? '#27272a' : '#3f3f46');
          ctx.fillStyle = g; ctx.fillRect(x, y, 16, 16);
        }
      }
      ctx.fillStyle = '#ef4444'; ctx.fillRect(0, 236, 1024, 10);
      break;
    }
    case 'pixel_storm': {
      const pal = ['#22d3ee', '#a855f7', '#f43f5e', '#facc15', '#22c55e', '#0f172a'];
      const px = 32;
      for (let y = 0; y < 512; y += px) {
        for (let x = 0; x < 1024; x += px) {
          const band = Math.sin(x * 0.012 + y * 0.004) * 0.5 + 0.5;
          if (rnd() < 0.25 + band * 0.55) {
            ctx.fillStyle = pal[Math.floor(rnd() * pal.length)];
            ctx.fillRect(x, y, px - 2, px - 2);
          }
        }
      }
      break;
    }
    case 'royal_lotus': {
      ctx.fillStyle = 'rgba(88,28,135,0.88)'; ctx.fillRect(0, 0, 1024, 512);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 8; ctx.strokeRect(24, 24, 976, 464);
      ctx.lineWidth = 3; ctx.strokeRect(42, 42, 940, 428);
      const cx = 512, cy = 256;
      for (let ring = 3; ring >= 1; ring--) {
        const n = 8 * ring, r = 52 * ring;
        ctx.fillStyle = ring % 2 ? '#fbbf24' : '#f59e0b';
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * r * 0.7, cy + Math.sin(a) * r * 0.7, r * 0.32, r * 0.11, a, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.fill();
      for (const x of [150, 874]) flower(ctx, x, cy, 70, '#fbbf24', '#7e22ce');
      break;
    }
    default:
      break;
  }
}

function corrugatedTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 16) {
    const g = ctx.createLinearGradient(x, 0, x + 16, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.18)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.0)');
    g.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 16, 256);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, 512, 6);
  ctx.fillRect(0, 250, 512, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* -------------------------------------------------------------------------------------------- wheels */

function buildWheel(radius: number, width: number, custom: TruckCustomisation, side: number): THREE.Group {
  const spinner = new THREE.Group();
  const wheel = new THREE.Group();
  wheel.rotation.y = side < 0 ? Math.PI : 0; // rim face always points outward
  spinner.add(wheel);

  const hw = width / 2;
  const rimR = radius * 0.56;

  // tyre: lathe profile with rounded shoulders and a tread bump map
  const tp: THREE.Vector2[] = [
    [rimR * 0.98, -hw * 0.9], [radius * 0.78, -hw * 0.99], [radius * 0.93, -hw], [radius * 0.985, -hw * 0.82],
    [radius, -hw * 0.42], [radius, hw * 0.42], [radius * 0.985, hw * 0.82], [radius * 0.93, hw],
    [radius * 0.78, hw * 0.99], [rimR * 0.98, hw * 0.9],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const tyreGeo = new THREE.LatheGeometry(tp, 56);
  tyreGeo.rotateZ(Math.PI / 2);
  const tread = treadTexture();
  tread.repeat.set(14, 1);
  const tyreMat = cached(`tyre:${custom.tyreStyle}`, () =>
    new THREE.MeshStandardMaterial({
      color: custom.tyreStyle === 'mud_claw' ? 0x1b1814 : 0x15161a,
      roughness: 0.94,
      metalness: 0,
      bumpMap: tread,
      bumpScale: custom.tyreStyle === 'highway' ? 0.6 : 1.8,
      side: THREE.DoubleSide,
    })
  );
  const tyre = new THREE.Mesh(tyreGeo, tyreMat);
  tyre.castShadow = true;
  wheel.add(tyre);

  if (custom.tyreStyle === 'mud_claw' || custom.tyreStyle === 'all_terrain') {
    const lugs = custom.tyreStyle === 'mud_claw' ? 18 : 12;
    const lugGeo = rbox(width * 0.9, 0.06, 0.12, 0.02);
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, rubberMat());
      lug.position.set(0, Math.cos(a) * (radius + 0.01), Math.sin(a) * (radius + 0.01));
      lug.rotation.x = a;
      lug.castShadow = true;
      wheel.add(lug);
    }
  } else if (custom.tyreStyle === 'snow_chain') {
    const chainMat = std(0xcfd8e3, 0.3, 0.95);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const link = new THREE.Mesh(rbox(width * 1.02, 0.03, 0.04, 0.01), chainMat);
      link.position.set(0, Math.cos(a) * (radius + 0.012), Math.sin(a) * (radius + 0.012));
      link.rotation.x = a;
      wheel.add(link);
    }
    for (const dx of [-0.3, 0, 0.3]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.01, 0.014, 6, 40), chainMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = dx * width;
      wheel.add(ring);
    }
  }

  // rim barrel
  const rimColor = custom.rimStyle === 'chrome_deep' ? 0xf4f7fb : custom.rimStyle === 'alloy' ? 0xd9dee6 : custom.rimStyle === 'heavy_duty' ? 0x2b333f : 0x9aa4b0;
  const rimMetal = custom.rimStyle === 'standard' ? 0.6 : 0.95;
  const rimMat = std(rimColor, custom.rimStyle === 'chrome_deep' ? 0.06 : 0.28, rimMetal);
  const barrelPts = [
    [rimR * 0.94, -hw * 0.9], [rimR, -hw * 0.8], [rimR * 1.03, -hw * 0.7], [rimR * 0.97, -hw * 0.5],
    [rimR * 0.97, hw * 0.5], [rimR * 1.03, hw * 0.7], [rimR, hw * 0.8], [rimR * 0.94, hw * 0.9],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const barrel = new THREE.LatheGeometry(barrelPts, 40);
  barrel.rotateZ(Math.PI / 2);
  const barrelMat = cached(`barrel:${custom.rimStyle}`, () => rimMat.clone());
  barrelMat.side = THREE.DoubleSide;
  wheel.add(new THREE.Mesh(barrel, barrelMat));

  // brake disc visible through the spokes
  const disc = new THREE.Mesh(cylAlong('x', rimR * 0.82, 0.04, 28), std(0x4a4f57, 0.45, 0.9));
  disc.position.x = -hw * 0.25;
  wheel.add(disc);
  const caliper = new THREE.Mesh(rbox(0.1, rimR * 0.5, 0.22, 0.02), std(0xb3261e, 0.5, 0.2));
  caliper.position.set(-hw * 0.18, rimR * 0.5, 0);
  wheel.add(caliper);

  const faceX = hw * 0.78;
  const hubMat = std(custom.rimStyle === 'heavy_duty' ? 0xf0a30a : 0x222831, 0.35, 0.8);
  const hub = new THREE.Mesh(cylAlong('x', rimR * 0.3, 0.1, 18), hubMat);
  hub.position.x = faceX;
  wheel.add(hub);

  if (custom.rimStyle === 'alloy' || custom.rimStyle === 'chrome_deep') {
    const spokes = custom.rimStyle === 'alloy' ? 5 : 10;
    const spokeGeo = rbox(0.045, rimR * (custom.rimStyle === 'alloy' ? 0.78 : 0.82), custom.rimStyle === 'alloy' ? 0.16 : 0.07, 0.015);
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.position.set(custom.rimStyle === 'chrome_deep' ? hw * 0.55 : faceX, Math.cos(a) * rimR * 0.52, Math.sin(a) * rimR * 0.52);
      sp.rotation.x = a;
      sp.castShadow = true;
      wheel.add(sp);
    }
  } else {
    const face = new THREE.Mesh(cylAlong('x', rimR * 0.93, 0.045, 28), rimMat);
    face.position.x = faceX;
    wheel.add(face);
    const holes = custom.rimStyle === 'heavy_duty' ? 12 : 8;
    for (let i = 0; i < holes; i++) {
      const a = (i / holes) * Math.PI * 2;
      const nut = new THREE.Mesh(cylAlong('x', custom.rimStyle === 'heavy_duty' ? 0.028 : 0.04, 0.06, 8), custom.rimStyle === 'heavy_duty' ? chromeMat() : std(0x20252b, 0.6, 0.6));
      nut.position.set(faceX + 0.03, Math.cos(a) * rimR * (custom.rimStyle === 'heavy_duty' ? 0.9 : 0.62), Math.sin(a) * rimR * (custom.rimStyle === 'heavy_duty' ? 0.9 : 0.62));
      wheel.add(nut);
    }
  }
  // lug nuts around the hub (their asymmetry makes the spin readable)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const nut = new THREE.Mesh(cylAlong('x', 0.022, 0.05, 6), chromeMat());
    nut.position.set(faceX + 0.06, Math.cos(a) * rimR * 0.2, Math.sin(a) * rimR * 0.2);
    wheel.add(nut);
  }
  const valve = new THREE.Mesh(cylAlong('x', 0.012, 0.06, 6), chromeMat());
  valve.position.set(faceX + 0.02, rimR * 0.78, rimR * 0.1);
  wheel.add(valve);
  return spinner;
}

/* -------------------------------------------------------------------------------------------- trucks */

export function buildTruckModel(
  truckId: TruckClassId,
  custom: TruckCustomisation,
  options?: { withTrailer?: boolean; enableSpotLights?: boolean }
): BuiltTruck {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const model = truckModelOf(truckId);
  const small = model === 'small';
  const heavy = model === 'heavy';

  const W = small ? 2.15 : heavy ? 2.6 : 2.38;
  const L = small ? 5.6 : heavy ? 8.4 : 7.1;
  const R = small ? 0.44 : heavy ? 0.62 : 0.52;
  const WW = small ? 0.32 : heavy ? 0.46 : 0.38;
  const chassisY = R + 0.2;
  const wheelX = W * 0.5 - WW * 0.5 + 0.05;

  const cabPaint = paintMat(custom.cabinColor);
  const bodyTex = createBodyTexture(custom.bodyColor, custom.decalStyle, small);
  const bodyPaint = cached(`body:${custom.bodyColor}:${custom.decalStyle}:${small}`, () =>
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: bodyTex, roughness: 0.4, metalness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.12 })
  );
  const frameMat = std(0x15181c, 0.7, 0.6);
  const glass = glassMat();
  const cabGlass: THREE.Mesh[] = [];
  const chrome = chromeMat();

  /* ---- chassis & underbody ---- */
  for (const sx of [-1, 1]) put(body, rbox(0.14, 0.26, L * 0.95, 0.02), frameMat, sx * W * 0.3, chassisY, 0);
  for (const z of [-0.42, -0.21, 0, 0.21, 0.42]) put(body, rbox(W * 0.62, 0.12, 0.14, 0.02), frameMat, 0, chassisY - 0.02, L * z);

  const axleZs = small
    ? [-L * 0.33, L * 0.3]
    : heavy
      ? [-L * 0.34, L * 0.16, L * 0.36]
      : [-L * 0.34, L * 0.28];
  for (const az of axleZs) {
    put(body, cylAlong('x', 0.085, W * 0.9), frameMat, 0, R, az, false);
    put(body, new THREE.SphereGeometry(0.2, 14, 10), std(0x20252b, 0.6, 0.7), 0, R, az, false);
    for (const sx of [-1, 1]) put(body, rbox(0.09, 0.07, 1.0, 0.01), frameMat, sx * W * 0.3, R + 0.22, az, false); // leaf springs
  }
  put(body, cylAlong('z', 0.055, L * 0.42), frameMat, 0, chassisY - 0.06, L * 0.08, false); // drive shaft
  const tankMat = std(0xb9c0c8, 0.3, 0.95);
  const tankZ = (axleZs[0] + axleZs[axleZs.length - 1]) * 0.5 + (heavy ? -0.5 : 0.1);
  put(body, cylAlong('z', 0.27, 1.2, 20), tankMat, -W * 0.37, chassisY - 0.08, tankZ);
  put(body, cylAlong('z', 0.2, 0.9, 16), std(0x2c3138, 0.6, 0.6), W * 0.37, chassisY - 0.1, tankZ); // air tank
  put(body, rbox(W * 0.9, 0.1, 0.12, 0.02), frameMat, 0, chassisY - 0.02, L * 0.5 - 0.1); // rear underrun bar

  /* ---- cab ---- */
  const cabLen = small ? 1.85 : heavy ? 2.5 : 2.15;
  const cabH = small ? 1.75 : heavy ? 2.2 : 1.95;
  const cabW = W * 0.94;
  const hoodLen = heavy ? 1.55 : 0;
  const cabBaseY = chassisY + 0.17;
  const zBack = -L * 0.5 + 0.04 + hoodLen + cabLen;
  const cabProfile: Array<[number, number]> = heavy
    ? [[0, 0], [0, 0.92 * cabH], [0.05 * cabLen, cabH], [0.84 * cabLen, cabH], [0.97 * cabLen, 0.55 * cabH], [cabLen, 0.5 * cabH], [cabLen, 0], [0, 0]]
    : [[0, 0], [0, 0.9 * cabH], [0.04 * cabLen, cabH], [0.8 * cabLen, cabH], [0.975 * cabLen, 0.52 * cabH], [cabLen, 0.46 * cabH], [cabLen, 0.05 * cabH], [0.985 * cabLen, 0], [0, 0]];
  const cabMesh = new THREE.Mesh(extrudeSideProfile(cabProfile, cabW, 0.07), cabPaint);
  cabMesh.position.set(0, cabBaseY, zBack);
  cabMesh.castShadow = true;
  cabMesh.receiveShadow = true;
  body.add(cabMesh);
  const cabZ = zBack - cabLen * 0.5;

  // windshield (plane laid along the raked profile edge)
  const wsTop = heavy ? [0.84 * cabLen, 0.97 * cabH] : [0.8 * cabLen, 0.98 * cabH];
  const wsBot = heavy ? [0.97 * cabLen, 0.55 * cabH] : [0.975 * cabLen, 0.52 * cabH];
  const du = wsBot[0] - wsTop[0];
  const dv = wsBot[1] - wsTop[1];
  const segLen = Math.hypot(du, dv);
  const nU = -dv / segLen;
  const nV = du / segLen;
  const normalWorld = new THREE.Vector3(0, nV, -nU).normalize();
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(cabW * 0.9, segLen * 0.96), glass);
  windshield.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normalWorld);
  windshield.position.set(
    0,
    cabBaseY + (wsTop[1] + wsBot[1]) / 2 + normalWorld.y * 0.012,
    zBack - (wsTop[0] + wsBot[0]) / 2 + normalWorld.z * 0.012
  );
  body.add(windshield);
  cabGlass.push(windshield);

  // side glass
  const sidePts: Array<[number, number]> = [
    [0.22 * cabLen, 0.5 * cabH], [0.22 * cabLen, 0.9 * cabH], [0.8 * cabLen, 0.9 * cabH], [0.93 * cabLen, 0.62 * cabH], [0.93 * cabLen, 0.5 * cabH],
  ];
  const sideShape = new THREE.Shape();
  sidePts.forEach(([u, v], i) => (i === 0 ? sideShape.moveTo(u, v) : sideShape.lineTo(u, v)));
  const sideGeo = new THREE.ShapeGeometry(sideShape);
  sideGeo.rotateY(Math.PI / 2);
  for (const sx of [-1, 1]) {
    const g = new THREE.Mesh(sideGeo, glass);
    g.position.set(sx * (cabW / 2 + 0.014), cabBaseY, zBack);
    body.add(g);
    cabGlass.push(g);
    // door shut lines + handle
    const seam = std(0x0a0b0d, 0.8, 0.1);
    for (const u of [0.2 * cabLen, 0.94 * cabLen]) put(body, rbox(0.012, cabH * 0.86, 0.012, 0.004), seam, sx * (cabW / 2 + 0.006), cabBaseY + cabH * 0.47, zBack - u, false);
    put(body, rbox(0.012, 0.012, cabLen * 0.74, 0.004), seam, sx * (cabW / 2 + 0.006), cabBaseY + cabH * 0.06, zBack - cabLen * 0.57, false);
    put(body, rbox(0.03, 0.04, 0.16, 0.01), chrome, sx * (cabW / 2 + 0.018), cabBaseY + cabH * 0.46, zBack - cabLen * 0.33, false);
    // step
    put(body, rbox(0.3, 0.05, cabLen * 0.5, 0.015), std(0x23272c, 0.6, 0.6), sx * (cabW / 2 + 0.02), chassisY + 0.02, zBack - cabLen * 0.5);
    // mirror
    const mx = sx * (cabW / 2 + 0.28);
    const my = cabBaseY + cabH * 0.62;
    const mz = zBack - cabLen * 0.88;
    put(body, cylAlong('x', 0.015, 0.34, 8), darkPlastic(), sx * (cabW / 2 + 0.14), my, mz, false);
    put(body, rbox(0.1, 0.4, 0.2, 0.03), darkPlastic(), mx, my - 0.02, mz);
    const mg = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.34), std(0xaab6c4, 0.05, 1));
    mg.position.set(mx, my - 0.02, mz - 0.103);
    mg.rotation.y = Math.PI;
    body.add(mg);
  }

  // lower trims, roof deflector
  put(body, rbox(cabW * 1.0, 0.2, cabLen * 0.98, 0.04), darkPlastic(), 0, cabBaseY + 0.08, cabZ);
  if (!small) {
    const deflector = new THREE.Mesh(
      extrudeSideProfile([[0, 0], [0.9, 0], [0.9, 0.12], [0.2, 0.62], [0, 0.62]], cabW * 0.92, 0.04),
      cabPaint
    );
    deflector.position.set(0, cabBaseY + cabH, zBack - cabLen * 0.1);
    deflector.castShadow = true;
    body.add(deflector);
  }

  /* ---- hood (heavy) / front end ---- */
  const frontZ = -L * 0.5;
  if (heavy) {
    const hood = new THREE.Mesh(
      extrudeSideProfile([[0, 0], [0, 0.98], [hoodLen * 0.86, 1.03], [hoodLen, 0.78], [hoodLen, 0], [0, 0]], W * 0.82, 0.08),
      cabPaint
    );
    hood.position.set(0, chassisY + 0.2, frontZ + 0.04 + hoodLen);
    hood.castShadow = true;
    body.add(hood);
    // chrome vertical grille
    put(body, rbox(W * 0.6, 0.78, 0.05, 0.02), std(0x0d0f12, 0.4, 0.7), 0, chassisY + 0.62, frontZ + 0.03);
    for (let i = -4; i <= 4; i++) put(body, rbox(0.035, 0.74, 0.06, 0.01), chrome, i * (W * 0.6) / 10, chassisY + 0.62, frontZ + 0.0, false);
    put(body, new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16).rotateX(Math.PI / 2), chrome, 0, chassisY + 0.98, frontZ - 0.01, false);
    for (const sx of [-1, 1]) {
      put(body, cylAlong('y', 0.075, cabH + 0.7), chrome, sx * (cabW * 0.5 + 0.1), cabBaseY + cabH * 0.5 + 0.2, zBack + 0.04); // exhaust stacks
      put(body, cylAlong('y', 0.095, 0.2), chrome, sx * (cabW * 0.5 + 0.1), cabBaseY + cabH + 0.62, zBack + 0.04);
    }
  } else {
    put(body, rbox(W * 0.7, cabH * 0.32, 0.06, 0.02), std(0x0d0f12, 0.4, 0.7), 0, cabBaseY + cabH * 0.26, frontZ + 0.04);
    for (let i = 0; i < 5; i++) put(body, rbox(W * 0.66, 0.025, 0.07, 0.01), chrome, 0, cabBaseY + cabH * 0.14 + i * (cabH * 0.07), frontZ + 0.02, false);
    put(body, new THREE.CylinderGeometry(0.08, 0.08, 0.02, 18).rotateX(Math.PI / 2), chrome, 0, cabBaseY + cabH * 0.3, frontZ + 0.0, false);
  }

  /* ---- front bumper (customisable) ---- */
  const bumperY = chassisY + 0.02;
  const bz = frontZ - 0.1;
  if (custom.bumperStyle === 'stock') {
    put(body, rbox(W * 1.0, 0.3, 0.26, 0.06), darkPlastic(), 0, bumperY, bz);
    put(body, rbox(W * 0.5, 0.08, 0.1, 0.02), chrome, 0, bumperY + 0.1, bz - 0.12, false);
  } else if (custom.bumperStyle === 'bullbar') {
    put(body, rbox(W * 1.02, 0.34, 0.28, 0.06), darkPlastic(), 0, bumperY, bz);
    const barMat = std(0x303845, 0.3, 0.9);
    for (const x of [-0.7, 0.7]) put(body, cylAlong('y', 0.05, 0.78, 12), barMat, x, bumperY + 0.42, bz - 0.2);
    for (const dy of [0.32, 0.7]) put(body, cylAlong('x', 0.045, W * 0.9, 12), barMat, 0, bumperY + dy, bz - 0.2);
  } else if (custom.bumperStyle === 'heavy_steel') {
    put(body, rbox(W * 1.08, 0.52, 0.4, 0.04), std(0x1d2430, 0.5, 0.85), 0, bumperY + 0.06, bz - 0.06);
    put(body, cylAlong('x', 0.14, 0.56, 14), std(0xf0a30a, 0.4, 0.6), 0, bumperY + 0.16, bz - 0.28);
    for (const x of [-0.9, 0.9]) put(body, new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10).rotateX(Math.PI / 2), std(0x22262c, 0.4, 0.8), x, bumperY + 0.1, bz - 0.28);
  } else {
    put(body, rbox(W * 1.04, 0.4, 0.3, 0.07), chrome, 0, bumperY + 0.02, bz - 0.02);
    put(body, rbox(W * 0.78, 0.66, 0.08, 0.03), chrome, 0, bumperY + 0.42, bz - 0.17);
  }
  const plateZ = bz - 0.2;
  const plateMat = cached('plate-front', () => new THREE.MeshStandardMaterial({ map: plateTexture('TJ 3D 01'), roughness: 0.5 }));
  put(body, new THREE.PlaneGeometry(0.5, 0.125), plateMat, 0, bumperY + 0.02, plateZ - 0.005, false).rotation.y = Math.PI;

  /* ---- cargo area ---- */
  const cargoLen = small ? 3.45 : heavy ? 4.7 : 4.35;
  const cargoZ = L * 0.5 - cargoLen * 0.5 - 0.08;
  const backZ = L * 0.5;
  if (small) {
    const boxH = 2.05;
    const box = put(body, rbox(W, boxH, cargoLen, 0.07), bodyPaint, 0, chassisY + 0.2 + boxH * 0.5, cargoZ);
    box.receiveShadow = true;
    const doorMat = std(0x0a0b0d, 0.8, 0.1);
    put(body, rbox(0.014, boxH * 0.9, 0.014, 0.004), doorMat, 0, chassisY + 0.2 + boxH * 0.5, cargoZ + cargoLen * 0.5 + 0.004, false);
    for (const sx of [-1, 1]) put(body, rbox(0.05, 0.3, 0.04, 0.012), chrome, sx * 0.08, chassisY + 0.2 + boxH * 0.5, cargoZ + cargoLen * 0.5 + 0.02, false);
    put(body, rbox(W * 0.98, 0.1, 0.1, 0.02), std(0x2a2f36, 0.5, 0.7), 0, chassisY + 0.2, backZ + 0.02); // step bumper
    for (let i = 0; i < 4; i++) put(body, rbox(W * 0.92, 0.03, 0.03, 0.01), std(0xcfd5dc, 0.4, 0.8), 0, chassisY + 0.2 + boxH + 0.01, cargoZ - cargoLen * 0.35 + i * (cargoLen * 0.22), false);
  } else {
    const planks = plankTexture();
    const plankMat = cached('planks', () => {
      planks.map.repeat.set(1, cargoLen * 0.6);
      return new THREE.MeshStandardMaterial({ map: planks.map, bumpMap: planks.bump, bumpScale: 1.2, roughness: 0.85 });
    });
    put(body, rbox(W, 0.2, cargoLen, 0.02), plankMat, 0, chassisY + 0.28, cargoZ);
    const railH = heavy ? 0.7 : 0.58;
    for (const sx of [-1, 1]) {
      put(body, rbox(0.08, railH, cargoLen, 0.015), bodyPaint, sx * (W * 0.5 - 0.04), chassisY + 0.38 + railH * 0.5, cargoZ);
      for (let i = 0; i < 5; i++) put(body, rbox(0.12, railH + 0.16, 0.08, 0.015), std(0x2a2f36, 0.5, 0.8), sx * (W * 0.5 - 0.04), chassisY + 0.38 + railH * 0.5, cargoZ - cargoLen * 0.46 + i * (cargoLen * 0.23));
    }
    put(body, rbox(W, railH, 0.08, 0.015), bodyPaint, 0, chassisY + 0.38 + railH * 0.5, cargoZ + cargoLen * 0.5 - 0.04); // tailgate
    put(body, rbox(W, railH + 0.3, 0.08, 0.015), bodyPaint, 0, chassisY + 0.38 + (railH + 0.3) * 0.5, cargoZ - cargoLen * 0.5 + 0.04); // headboard behind the cab

    // tarped load + crates + straps
    const tarp = cached(`tarp:${heavy}`, () => new THREE.MeshStandardMaterial({ color: heavy ? 0x3b5a3a : 0x395a7a, roughness: 0.95, bumpMap: planks.bump, bumpScale: 0.6 }));
    const loadH = heavy ? 1.25 : 0.9;
    put(body, rbox(W * 0.86, loadH, cargoLen * 0.52, 0.2), tarp, 0, chassisY + 0.38 + loadH * 0.5, cargoZ + cargoLen * 0.2);
    const crateMat = cached('crate', () => new THREE.MeshStandardMaterial({ map: planks.map, color: 0xd0a070, roughness: 0.85 }));
    put(body, rbox(W * 0.7, heavy ? 0.9 : 0.75, cargoLen * 0.34, 0.03), crateMat, 0, chassisY + 0.38 + (heavy ? 0.45 : 0.375), cargoZ - cargoLen * 0.28);
    const strap = std(0xf0a30a, 0.6, 0.1);
    for (const off of [-0.2, 0.12, 0.3]) put(body, rbox(W * 0.88, 0.04, 0.1, 0.01), strap, 0, chassisY + 0.4 + loadH + 0.01, cargoZ + off * cargoLen * 0.8, false);
  }
  // mud flaps + side markers
  const amber = cached('amber-marker', () => new THREE.MeshStandardMaterial({ color: 0xff9a00, emissive: 0xff7a00, emissiveIntensity: 0.4, roughness: 0.4 }));
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) put(body, rbox(0.03, 0.06, 0.14, 0.01), amber, sx * (W * 0.5 + 0.01), chassisY + 0.1, cargoZ - cargoLen * 0.4 + i * (cargoLen * 0.27), false);
    const lastAxle = axleZs[axleZs.length - 1];
    put(body, rbox(WW * 0.9, 0.46, 0.025, 0.01), rubberMat(), sx * wheelX, R * 0.55, lastAxle + R + 0.14, false);
  }

  /* ---- bumper-level lights, tail lights ---- */
  const brakeLightMats: THREE.MeshStandardMaterial[] = [];
  const reverseLightMats: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-1, 1]) {
    const bMat = new THREE.MeshStandardMaterial({ color: 0x8a1111, emissive: 0xff2a1a, emissiveIntensity: 0.35, roughness: 0.3 });
    put(body, rbox(0.36, 0.2, 0.08, 0.03), bMat, sx * W * 0.38, chassisY + 0.2, backZ + 0.04);
    brakeLightMats.push(bMat);
    const rMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 });
    put(body, rbox(0.2, 0.14, 0.07, 0.02), rMat, sx * W * 0.2, chassisY + 0.2, backZ + 0.04);
    reverseLightMats.push(rMat);
  }
  const rearPlate = put(body, new THREE.PlaneGeometry(0.5, 0.125), cached('plate-rear', () => new THREE.MeshStandardMaterial({ map: plateTexture('TJ 3D 01'), roughness: 0.5 })), 0, chassisY + 0.14, backZ + 0.09, false);
  rearPlate.rotation.y = 0;

  /* ---- roof accessory ---- */
  const roofY = cabBaseY + cabH;
  let beaconLight: THREE.Object3D | null = null;
  const acc = custom.roofAccessory;
  if (acc === 'beacon') {
    put(body, cylAlong('y', 0.17, 0.08), darkPlastic(), 0, roofY + 0.04, cabZ);
    const spin = new THREE.Group();
    spin.position.set(0, roofY + 0.18, cabZ);
    body.add(spin);
    const amberGlow = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.6, transparent: true, opacity: 0.92, roughness: 0.2 });
    spin.add(new THREE.Mesh(cylAlong('y', 0.13, 0.22, 16), amberGlow));
    const lens = new THREE.Mesh(rbox(0.28, 0.12, 0.06, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe29a, emissiveIntensity: 2.5 }));
    lens.position.set(0, 0, 0.12);
    spin.add(lens);
    beaconLight = spin;
  } else if (acc === 'lightbar') {
    put(body, rbox(W * 0.72, 0.15, 0.2, 0.04), darkPlastic(), 0, roofY + 0.1, cabZ - cabLen * 0.3);
    put(body, rbox(W * 0.66, 0.09, 0.05, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: getHeadlightHex(custom.headlightStyle), emissiveIntensity: 2 }), 0, roofY + 0.1, cabZ - cabLen * 0.3 - 0.1, false);
  } else if (acc === 'roof_rack') {
    const rack = std(0x2a2f36, 0.5, 0.8);
    put(body, rbox(W * 0.8, 0.06, cabLen * 0.8, 0.02), rack, 0, roofY + 0.14, cabZ);
    for (const sx of [-1, 1]) put(body, rbox(0.05, 0.12, cabLen * 0.8, 0.015), rack, sx * W * 0.38, roofY + 0.1, cabZ);
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 24), rubberMat());
    spare.position.set(0, roofY + 0.3, cabZ + 0.1);
    spare.castShadow = true;
    body.add(spare);
  } else if (acc === 'air_horns') {
    for (const x of [-0.5, 0.5]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.7, 14).rotateX(-Math.PI / 2), chrome);
      horn.position.set(x, roofY + 0.16, cabZ - cabLen * 0.15);
      horn.castShadow = true;
      body.add(horn);
    }
  }

  /* ---- headlights (lens + cover + emissive core + volumetric beam + spot) ---- */
  const hlColor = getHeadlightHex(custom.headlightStyle);
  const hlMat = new THREE.MeshStandardMaterial({ color: hlColor, emissive: hlColor, emissiveIntensity: 2.2, roughness: 0.15 });
  const headlightSpots: THREE.SpotLight[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const coneMat = new THREE.MeshBasicMaterial({ color: hlColor, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const hlY = heavy ? chassisY + 0.72 : cabBaseY + cabH * 0.2;
  const hlZ = heavy ? frontZ + 0.04 : frontZ + 0.03;
  for (const sx of [-1, 1]) {
    const lx = sx * W * 0.36;
    put(body, rbox(0.4, 0.22, 0.1, 0.04), darkPlastic(), lx, hlY, hlZ);
    put(body, new THREE.CylinderGeometry(0.075, 0.085, 0.05, 20).rotateX(Math.PI / 2), hlMat, lx - 0.06 * sx, hlY, hlZ - 0.05, false);
    put(body, new THREE.CylinderGeometry(0.05, 0.055, 0.04, 16).rotateX(Math.PI / 2), hlMat, lx + 0.09 * sx, hlY, hlZ - 0.05, false);
    put(body, rbox(0.38, 0.2, 0.02, 0.05), glass, lx, hlY, hlZ - 0.08, false);
    // turn signal
    put(body, rbox(0.12, 0.06, 0.03, 0.01), amber, lx, hlY - 0.15, hlZ - 0.05, false);

    const coneGeo = new THREE.ConeGeometry(1.75, 11, 14, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(lx, hlY - 0.35, frontZ - 5.5);
    cone.visible = false;
    body.add(cone);
    headlightCones.push(cone);

    if (options?.enableSpotLights) {
      const spot = new THREE.SpotLight(hlColor, 0, 62, Math.PI / 4.6, 0.6, 1.2);
      spot.position.set(lx, hlY + 0.2, frontZ - 0.2);
      const target = new THREE.Object3D();
      target.position.set(lx * 0.6, 0, frontZ - 28);
      body.add(target);
      spot.target = target;
      body.add(spot);
      headlightSpots.push(spot);
    }
  }

  /* ---- wheel arches ---- */
  const archGeo = new THREE.CylinderGeometry(R + 0.07, R + 0.07, WW + 0.14, 28, 1, true, 0, Math.PI);
  archGeo.rotateZ(Math.PI / 2);
  for (const az of axleZs) {
    for (const sx of [-1, 1]) {
      const arch = new THREE.Mesh(archGeo, new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.8, side: THREE.DoubleSide }));
      arch.position.set(sx * wheelX, R, az);
      arch.castShadow = true;
      body.add(arch);
    }
  }

  /* ---- cabin interior ---- */
  const dashU = cabLen * 0.78;
  const dashZ = zBack - dashU;
  put(body, rbox(cabW * 0.86, 0.38, 0.5, 0.06), std(0x0d1014, 0.7, 0.1), 0, cabBaseY + cabH * 0.33, dashZ);
  const gauges = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, 256, 128);
    for (const cx of [70, 186]) {
      ctx.strokeStyle = '#d9e2ec';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, 64, 46, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(cx, 64); ctx.lineTo(cx + 26, 40); ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const gaugePanel = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), new THREE.MeshStandardMaterial({ map: gauges, emissive: 0xffffff, emissiveMap: gauges, emissiveIntensity: 0.6 }));
  gaugePanel.position.set(-W * 0.22, cabBaseY + cabH * 0.42, dashZ + 0.255);
  gaugePanel.rotation.y = 0;
  gaugePanel.rotation.x = -0.3;
  body.add(gaugePanel);
  for (const sx of [-1, 1]) put(body, rbox(0.55, 0.12, 0.55, 0.05), std(0x232830, 0.9, 0.05), sx * W * 0.22, cabBaseY + cabH * 0.12, zBack - cabLen * 0.3);
  put(body, rbox(0.5, 0.7, 0.14, 0.05), std(0x2a2f37, 0.9, 0.05), -W * 0.22, cabBaseY + cabH * 0.4, zBack - cabLen * 0.1);

  const cabinSteerWheel = new THREE.Group();
  const ringMat = std(0x1c2027, 0.55, 0.1);
  cabinSteerWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.03, 10, 28), ringMat));
  cabinSteerWheel.add(new THREE.Mesh(rbox(0.38, 0.04, 0.03, 0.01), std(0x4a525e, 0.5, 0.6)));
  cabinSteerWheel.add(new THREE.Mesh(rbox(0.04, 0.2, 0.03, 0.01), std(0x4a525e, 0.5, 0.6)).translateY(-0.1));
  const hubPad = new THREE.Mesh(cylAlong('z', 0.065, 0.05, 16), std(0xf59e0b, 0.4, 0.5));
  cabinSteerWheel.add(hubPad);
  cabinSteerWheel.position.set(-W * 0.22, cabBaseY + cabH * 0.46, dashZ + 0.4);
  cabinSteerWheel.rotation.x = -0.4;
  body.add(cabinSteerWheel);

  const cabinCameraAnchor = new THREE.Object3D();
  // Driver's eye: behind the dash, under the roof, looking out through the windshield.
  cabinCameraAnchor.position.set(-W * 0.2, cabBaseY + cabH * 0.62, zBack - cabLen * 0.45);
  body.add(cabinCameraAnchor);

  /* ---- wheels ---- */
  const frontWheelPivots: THREE.Group[] = [];
  const allWheelSpinners: THREE.Object3D[] = [];
  axleZs.forEach((az, axleIdx) => {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * wheelX, R, az);
      const wheel = buildWheel(R, WW, custom, sx);
      pivot.add(wheel);
      root.add(pivot);
      allWheelSpinners.push(wheel);
      if (axleIdx === 0) frontWheelPivots.push(pivot);
    }
  });

  /* ---- optional articulated trailer ---- */
  let trailerGroup: THREE.Group | null = null;
  const trailerWheels: THREE.Object3D[] = [];
  const hitchPoint = new THREE.Vector3(0, chassisY, backZ + 0.35);
  if (options?.withTrailer) {
    trailerGroup = new THREE.Group();
    const trLen = 5.4;
    const trW = W * 0.96;
    put(trailerGroup, rbox(0.26, 0.2, 1.5, 0.03), frameMat, 0, chassisY, 0.7);
    put(trailerGroup, rbox(trW * 0.7, 0.22, trLen + 0.6, 0.03), frameMat, 0, chassisY, 1.2 + trLen * 0.5);
    const cTex = corrugatedTexture(custom.bodyColor);
    cTex.wrapS = THREE.RepeatWrapping;
    cTex.repeat.set(3, 1);
    const containerMat = new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.55, metalness: 0.5 });
    put(trailerGroup, rbox(trW, 2.3, trLen, 0.05), containerMat, 0, chassisY + 1.38, 1.2 + trLen * 0.5);
    for (const sx of [-1, 1]) put(trailerGroup, rbox(0.03, 2.1, 0.05, 0.01), chrome, sx * 0.05, chassisY + 1.38, 1.2 + trLen + 0.02, false);
    put(trailerGroup, cylAlong('y', 0.08, 0.7), frameMat, -trW * 0.35, chassisY - 0.35, 2.2); // landing gear
    put(trailerGroup, cylAlong('y', 0.08, 0.7), frameMat, trW * 0.35, chassisY - 0.35, 2.2);
    put(trailerGroup, rbox(trW * 0.9, 0.2, 0.08, 0.02), std(0x8a1111, 0.5, 0.2), 0, chassisY + 0.1, 1.2 + trLen + 0.05, false);
    for (const tz of [4.4, 5.65]) {
      put(trailerGroup, cylAlong('x', 0.085, trW * 0.9), frameMat, 0, R * 0.92, tz, false);
      for (const sx of [-1, 1]) {
        const w = buildWheel(R * 0.92, WW, custom, sx);
        w.position.set(sx * (trW * 0.5 - WW * 0.5 + 0.05), R * 0.92, tz);
        trailerGroup.add(w);
        trailerWheels.push(w);
      }
    }
  }

  return {
    root,
    bodyGroup: body,
    frontWheelPivots,
    allWheelSpinners,
    cabinSteerWheel,
    cabinCameraAnchor,
    headlightSpots,
    headlightCones,
    cabGlass,
    brakeLightMats,
    reverseLightMats,
    beaconLight,
    trailerGroup,
    trailerWheels,
    hitchPoint,
    length: L,
    width: W,
  };
}

/* ------------------------------------------------------------------------------------- traffic car */

export function buildTrafficCarModel(colorHex: number): THREE.Group {
  const car = new THREE.Group();
  const L = 4.3;
  const W = 1.8;
  const share = <T extends THREE.BufferGeometry>(key: string, make: () => T): T => {
    const hit = geoCache.get(key);
    if (hit) return hit as T;
    const g = make();
    geoCache.set(key, g);
    return g;
  };
  const paint = cached(`carpaint:${colorHex}`, () => new THREE.MeshPhysicalMaterial({ color: colorHex, roughness: 0.32, metalness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5 }));

  const bodyGeo = share('car:body', () => {
    const g = extrudeSideProfile(
      [[0, 0.32], [0, 0.88], [0.4, 0.96], [1.15, 1.0], [1.55, 1.44], [2.75, 1.46], [3.3, 1.02], [4.3, 0.9], [4.3, 0.42], [4.05, 0.3]],
      W,
      0.08
    );
    g.translate(0, 0, L / 2);
    return g;
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, paint);
  bodyMesh.castShadow = true;
  car.add(bodyMesh);

  const winGeo = share('car:win', () => {
    const winShape = new THREE.Shape();
    [[1.62, 1.04], [1.78, 1.42], [2.72, 1.44], [3.22, 1.04]].forEach(([u, v], i) => (i === 0 ? winShape.moveTo(u, v) : winShape.lineTo(u, v)));
    const g = new THREE.ShapeGeometry(winShape);
    g.rotateY(Math.PI / 2);
    g.translate(0, 0, L / 2);
    return g;
  });
  const glass = glassMat();
  for (const sx of [-1, 1]) {
    const g = new THREE.Mesh(winGeo, glass);
    g.position.x = sx * (W / 2 + 0.02);
    car.add(g);
  }
  // windscreens
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.84, 0.62), glass);
  ws.position.set(0, 1.24, -L / 2 + 3.0);
  ws.rotation.x = -0.82;
  car.add(ws);
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.8, 0.5), glass);
  rw.position.set(0, 1.25, -L / 2 + 1.62);
  rw.rotation.x = 0.7;
  car.add(rw);

  const head = cached('carhead', () => new THREE.MeshStandardMaterial({ color: 0xfff0b0, emissive: 0xfff6c8, emissiveIntensity: 1.6 }));
  car.userData.headlight = head;
  const tail = cached('cartail', () => new THREE.MeshStandardMaterial({ color: 0x8a1111, emissive: 0xff2a1a, emissiveIntensity: 1.1 }));
  for (const sx of [-1, 1]) {
    put(car, rbox(0.38, 0.14, 0.08, 0.03), head, sx * 0.62, 0.68, -L / 2 - 0.01, false);
    put(car, rbox(0.4, 0.14, 0.08, 0.03), tail, sx * 0.62, 0.7, L / 2 + 0.01, false);
    const mirror = put(car, rbox(0.12, 0.1, 0.16, 0.03), paint, sx * (W / 2 + 0.12), 1.08, -L / 2 + 2.9);
    mirror.castShadow = false;
  }
  put(car, rbox(W * 0.98, 0.18, 0.12, 0.05), darkPlastic(), 0, 0.42, -L / 2 - 0.04);
  put(car, rbox(W * 0.98, 0.18, 0.12, 0.05), darkPlastic(), 0, 0.42, L / 2 + 0.04);
  put(car, rbox(0.5, 0.12, 0.02, 0.01), cached('plate-car', () => new THREE.MeshStandardMaterial({ map: plateTexture('CAR 482'), roughness: 0.5 })), 0, 0.58, L / 2 + 0.07, false);

  const tyreGeo = share('car:tyre', () => {
    const g = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 20);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const rimGeo = share('car:rim', () => {
    const g = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  for (const sx of [-1, 1]) {
    for (const z of [-1.3, 1.25]) {
      put(car, tyreGeo, rubberMat(), sx * (W / 2 - 0.1), 0.33, z);
      put(car, rimGeo, std(0xcfd6de, 0.25, 0.95), sx * (W / 2 - 0.09), 0.33, z, false);
    }
  }
  // a traffic car never animates, so it can collapse to one mesh per material
  mergeStaticParts(car);
  return car;
}
