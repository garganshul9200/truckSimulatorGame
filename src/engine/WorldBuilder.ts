import * as THREE from 'three';
import { GraphicsQuality, LevelConfig, TerrainType } from '../data/types';
import { Atmosphere, SkyDome, buildEnvironmentMap, getAtmosphere } from './Environment';
import {
  Batch,
  makeBarn,
  makeBoulderGeometry,
  makeBuilding,
  makeCactusGeometry,
  makeDelineatorGeometry,
  makeFenceGeometry,
  makeGuardPostGeometry,
  makeLampGeometry,
  makeLampGlowGeometry,
  makeMountainGeometry,
  makePoleGeometry,
  makeSnowbankGeometry,
  makeWarningSign,
} from './Props';
import { type ChunkedBatch } from './Props';
import { windUniforms, foliageMaterial, makeBroadleafGeometry, makeBushGeometry, makeGrassTuftGeometry, makePineGeometry } from './Foliage';
import { bannerTexture, bayTexture, concreteTexture, groundTextures, hash2, roadTextures, softSprite, waterBump, worldNoise } from './Textures';
import { buildTrafficCarModel } from './TruckBuilder';
import type { FacadeKind } from './Textures';

/* -------------------------------------------------------------------------------------------------
 * Procedural level generator.
 *  - tough, winding roads with real climbs (grade-limited), hairpins, tunnels and bridges
 *  - every road edge is one of: open shoulder, guardrail, rock wall or an unprotected CLIFF
 *  - textured PBR road + terrain with relief, cliffs, valley river, scenery, weather and traffic
 * ------------------------------------------------------------------------------------------------- */

export type EdgeType = 'open' | 'guard' | 'wall' | 'cliff';

export interface RouteSample {
  t: number;
  dist: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  width: number;
  terrain: TerrainType;
  isBridge: boolean;
  isTunnel: boolean;
  isMudPit: boolean;
  isIcePatch: boolean;
  leftEdge: EdgeType;
  rightEdge: EdgeType;
  curvature: number; // rad per metre
  curveSign: number; // +1 right turn, -1 left turn
}

export interface ObstacleCollider {
  x: number;
  y: number;
  z: number;
  radius: number;
  label: string;
}

export interface CheckpointObj {
  index: number;
  t: number;
  position: THREE.Vector3;
  mesh: THREE.Group;
  hit: boolean;
}

export interface TrafficCar {
  mesh: THREE.Group;
  t: number;
  speed: number;
  /** Cruise speed the car returns to after yielding. */
  baseSpeed: number;
  laneOffset: number;
  direction: 1 | -1;
  radius: number;
  /** Holding back and flashing headlights so it does not run into the player from behind. */
  waiting: boolean;
  headlight: THREE.MeshStandardMaterial | null;
}

export interface BuiltWorld {
  samples: RouteSample[];
  totalLength: number;
  startPos: THREE.Vector3;
  startHeading: number;
  destPos: THREE.Vector3;
  destHeading: number;
  destZoneMesh: THREE.Group;
  checkpoints: CheckpointObj[];
  obstacles: ObstacleCollider[];
  traffic: TrafficCar[];
  atmosphere: Atmosphere;
  sun: THREE.DirectionalLight;
  /** Terrain height relative to the road surface, `d` metres outside the road edge on `side` (-1 left / +1 right). */
  groundOffset: (sampleIdx: number, side: number, d: number) => number;
  update: (dt: number, focus: THREE.Vector3, camera: THREE.Camera) => void;
  dispose: () => void;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function terrainAtProgress(level: LevelConfig, t: number): TerrainType {
  if (level.multiTerrainSegments && level.multiTerrainSegments.length > 0) {
    return level.multiTerrainSegments[Math.min(level.multiTerrainSegments.length - 1, Math.floor(t * level.multiTerrainSegments.length))];
  }
  return level.terrain;
}

/* ------------------------------------------------------------------------------------------ route */

export function generateRoute(level: LevelConfig, rand: () => number): RouteSample[] {
  const len = level.routeLength;
  const segCount = Math.max(12, Math.round(len / 24));
  const stepLen = len / segCount;
  const ctrl: THREE.Vector3[] = [new THREE.Vector3(0, 0, 14), new THREE.Vector3(0, 0, 0)];

  const rugged = level.terrain === 'mountain' || level.terrain === 'desert';
  const amp = (rugged ? 3.0 : level.terrain === 'city' ? 0.5 : 2.0) * (level.id <= 7 ? 0.5 : 1); // gentler hills while learning
  const phase = rand() * Math.PI * 2;
  const hillScale = level.id <= 7 ? 0.55 : 1; // tutorial missions keep the climbs gentle
  const maxStep = 0.115 * stepLen; // keeps the steepest ramp near 13 %

  let x = 0;
  let z = 0;
  let heading = 0;
  let y = 0;
  let turnDir = rand() > 0.5 ? 1 : -1;
  const nearSpecial = (p: number): boolean =>
    (level.bridgeAtProgress !== undefined && Math.abs(p - level.bridgeAtProgress) < 0.09) ||
    (level.tunnelAtProgress !== undefined && Math.abs(p - level.tunnelAtProgress) < 0.09);

  for (let i = 1; i <= segCount; i++) {
    const progress = i / segCount;
    let turn = 0;
    if (i > 1 && i < segCount - 1) {
      if (level.sharpness > 0.72 && i % 3 === 0) {
        turnDir *= -1;
        turn = turnDir * (0.62 + rand() * 0.35);
      } else {
        if (rand() > 0.5) turnDir *= -1;
        turn = turnDir * level.sharpness * (0.3 + rand() * 0.65);
      }
      if (nearSpecial(progress)) turn *= 0.15;
    }
    heading = clamp(heading + turn, -1.25, 1.25);
    x += Math.sin(heading) * stepLen;
    z -= Math.cos(heading) * stepLen;

    const target = Math.max(
      -45,
      Math.sin(progress * Math.PI * 0.85) * level.elevationGain * hillScale -
        Math.pow(progress, 1.3) * level.elevationDrop * hillScale +
        Math.sin(progress * Math.PI * 5 + phase) * amp +
        Math.sin(progress * Math.PI * 11) * amp * 0.35
    );
    if (i < segCount - 1) y += clamp(target - y, -maxStep, maxStep);
    ctrl.push(new THREE.Vector3(x, y, z));
  }
  const last = ctrl[ctrl.length - 1];
  const prev = ctrl[ctrl.length - 2];
  const endDir = new THREE.Vector3().subVectors(last, prev).setY(0).normalize();
  ctrl.push(last.clone().addScaledVector(endDir, 18));

  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.42);
  const count = Math.max(140, Math.round(len / 2.2));
  const samples: RouteSample[] = [];
  let dist = 0;
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const flat = new THREE.Vector3(tangent.x, 0, tangent.z).normalize();
    const right = new THREE.Vector3().crossVectors(flat, up).normalize();
    if (i > 0) dist += point.distanceTo(samples[i - 1].point);

    const isBridge = level.bridgeAtProgress !== undefined && Math.abs(t - level.bridgeAtProgress) < 0.065;
    const isTunnel = level.tunnelAtProgress !== undefined && Math.abs(t - level.tunnelAtProgress) < 0.055;
    const isMudPit = Boolean(level.mudZones && level.mudZones.some((m) => Math.abs(t - m) < 0.048));
    const isIcePatch = Boolean(level.iceZones && level.iceZones.some((m) => Math.abs(t - m) < 0.052));

    let width = level.roadWidth;
    if (isBridge) width = Math.min(width, 7.2);
    else if (level.narrowSectionFactor > 0.3 && t > 0.25 && t < 0.8) {
      width = level.roadWidth * (1 - 0.18 * level.narrowSectionFactor * Math.sin(t * Math.PI));
    }
    if (t < 0.07 || t > 0.91) width = Math.max(width, 10.6);

    samples.push({
      t, dist, point, tangent, right, width,
      terrain: terrainAtProgress(level, t),
      isBridge, isTunnel, isMudPit, isIcePatch,
      leftEdge: 'open', rightEdge: 'open', curvature: 0, curveSign: 0,
    });
  }

  // curvature (for warning signs & HUD hints)
  for (let i = 3; i < samples.length - 3; i++) {
    const a = samples[i - 3].tangent;
    const b = samples[i + 3].tangent;
    const ang = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
    const ds = Math.max(1, samples[i + 3].dist - samples[i - 3].dist);
    samples[i].curvature = Math.abs(ang) / ds;
    samples[i].curveSign = ang >= 0 ? 1 : -1;
  }
  return samples;
}

interface GroundWeights {
  wallL: Float32Array;
  wallR: Float32Array;
  cliffL: Float32Array;
  cliffR: Float32Array;
  tun: Float32Array;
}

function blur(arr: Float32Array, radius: number, passes: number): Float32Array {
  let src = arr;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      let sum = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        const j = i + k;
        if (j >= 0 && j < src.length) { sum += src[j]; n++; }
      }
      out[i] = sum / n;
    }
    src = out;
  }
  return src;
}

/** Decides, per stretch of road, what lines each side: guardrail, rock wall, open shoulder or a deadly cliff. */
export function classifyEdges(level: LevelConfig, samples: RouteSample[]): GroundWeights {
  const n = samples.length;
  const wallL = new Float32Array(n);
  const wallR = new Float32Array(n);
  const cliffL = new Float32Array(n);
  const cliffR = new Float32Array(n);
  const tun = new Float32Array(n);
  const cliffProb = level.id === 14 ? 0.92 : 0.72;
  const guardProb = level.id === 14 ? 0.2 : 0.5;
  const hb = (b: number, k: number): number => hash2(b, k, level.routeSeed);

  samples.forEach((s, i) => {
    const cliffy = s.terrain === 'mountain' || ((s.terrain === 'snow' || s.terrain === 'desert') && level.elevationGain >= 30);
    const zone = cliffy && s.t > 0.12 && s.t < 0.9 && !s.isBridge && !s.isTunnel;
    const block = Math.floor(i / 26);

    if (s.isBridge) {
      s.leftEdge = s.rightEdge = 'guard';
      cliffL[i] = cliffR[i] = 1;
    } else if (s.isTunnel) {
      s.leftEdge = s.rightEdge = 'wall';
      tun[i] = 1;
    } else if (zone) {
      const r1 = hb(block, 1);
      const side = hb(block, 2) < 0.5 ? -1 : 1;
      if (r1 < cliffProb) {
        const guarded = hb(block, 3) < guardProb;
        if (side < 0) {
          s.leftEdge = guarded ? 'guard' : 'cliff'; cliffL[i] = 1;
          s.rightEdge = 'wall'; wallR[i] = 1;
        } else {
          s.rightEdge = guarded ? 'guard' : 'cliff'; cliffR[i] = 1;
          s.leftEdge = 'wall'; wallL[i] = 1;
        }
      } else if (side < 0) {
        s.leftEdge = 'wall'; wallL[i] = 1;
        s.rightEdge = 'guard'; // valley side is always protected
      } else {
        s.rightEdge = 'wall'; wallR[i] = 1;
        s.leftEdge = 'guard';
      }
    }
  });

  return {
    wallL: blur(wallL, 5, 2),
    wallR: blur(wallR, 5, 2),
    cliffL: blur(cliffL, 5, 2),
    cliffR: blur(cliffR, 5, 2),
    tun: blur(tun, 4, 2),
  };
}

/* ----------------------------------------------------------------------------------------- terrain */

// Control points the terrain profile is authored against.
const BASE_STATIONS = [0, 1.3, 5, 15, 80];
// Stations the mesh is actually built on. Resampled from BASE_STATIONS, so the macro shape (and
// therefore groundY, prop placement and every collision) is unchanged - there are simply enough
// vertices between 15 m and 80 m for the terrain noise to show as real rolling ground instead of
// one dead flat quad running to the horizon.
const STATIONS = [0, 1.3, 3, 5, 8, 11.5, 15, 21, 29, 40, 56, 80];
/** How strongly broad green patches show through each terrain's ground texture. */
const VEGETATION: Record<TerrainType, number> = {
  plains: 0.6,
  mud: 0.72,
  mountain: 0.42,
  desert: 0.16,
  city: 0,
  snow: 0,
};
const TUNNEL_H = 8.6;
const TUNNEL_PROFILE = [TUNNEL_H, TUNNEL_H, TUNNEL_H + 2, TUNNEL_H + 9, TUNNEL_H + 30];

/** Read a BASE_STATIONS-indexed profile at an arbitrary lateral distance. */
function sampleProfile(profile: number[], d: number): number {
  if (d <= 0) return profile[0];
  for (let j = 1; j < BASE_STATIONS.length; j++) {
    if (d <= BASE_STATIONS[j]) {
      return lerp(profile[j - 1], profile[j], (d - BASE_STATIONS[j - 1]) / (BASE_STATIONS[j] - BASE_STATIONS[j - 1]));
    }
  }
  return profile[profile.length - 1];
}

function stationHeights(wallW: number, cliffW: number, tunW: number, tunRaw: number, valley: boolean): number[] {
  const open = valley ? [-0.25, -0.5, -3.2, -9, -26] : [-0.25, -0.35, -0.7, -1.4, -2.0];
  const wall = [-0.25, 0.1, 2.8, 12, 36];
  const cliff = [-0.25, -0.3, -9, -26, -48];
  const w = clamp(wallW, 0, 1);
  const c = clamp(cliffW, 0, 1 - w);
  const base = open.map((o, j) => {
    const h = o * (1 - w - c) + wall[j] * w + cliff[j] * c;
    // the roof over the road (stations 0 and 1.3) only exists over the lined tunnel => a sharp portal face;
    // further out the hillside rises smoothly toward the tunnel mouth
    return lerp(h, TUNNEL_PROFILE[j], clamp(j <= 1 ? tunRaw : tunW, 0, 1));
  });
  return STATIONS.map((d) => sampleProfile(base, d));
}

function interpStation(h: number[], d: number): number {
  if (d <= 0) return h[0];
  for (let j = 1; j < STATIONS.length; j++) {
    if (d <= STATIONS[j]) return lerp(h[j - 1], h[j], (d - STATIONS[j - 1]) / (STATIONS[j] - STATIONS[j - 1]));
  }
  return h[h.length - 1];
}

function ribbon(
  samples: RouteSample[],
  i0: number,
  i1: number,
  profileFn: (s: RouteSample) => Array<[number, number]>,
  uScale: number,
  vScale: number
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let n = 0;
  for (let i = i0; i <= i1; i++) {
    const s = samples[i];
    const prof = profileFn(s);
    if (i === i0) n = prof.length;
    let arc = 0;
    for (let k = 0; k < n; k++) {
      const [lat, y] = prof[k];
      if (k > 0) arc += Math.hypot(lat - prof[k - 1][0], y - prof[k - 1][1]);
      pos.push(s.point.x + s.right.x * lat, s.point.y + y, s.point.z + s.right.z * lat);
      uv.push(arc * uScale, s.dist * vScale);
    }
    if (i < i1) {
      const b = (i - i0) * n;
      for (let k = 0; k < n - 1; k++) idx.push(b + k, b + k + n, b + k + 1, b + k + 1, b + k + n, b + k + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function runsOf(samples: RouteSample[], pred: (s: RouteSample, i: number) => boolean): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  samples.forEach((s, i) => {
    const on = pred(s, i);
    if (on && start < 0) start = i;
    if ((!on || i === samples.length - 1) && start >= 0) {
      runs.push([start, on ? i : i - 1]);
      start = -1;
    }
  });
  return runs;
}

/* -------------------------------------------------------------------------------------------- build */

export function buildWorldForLevel(
  scene: THREE.Scene,
  level: LevelConfig,
  quality: GraphicsQuality,
  renderer: THREE.WebGLRenderer
): BuiltWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const rand = mulberry32(level.routeSeed * 9301 + 49297);
  const seed = level.routeSeed;
  const group = new THREE.Group();
  scene.add(group);

  /* ---- atmosphere, sky, lights, reflections ---- */
  const atm = getAtmosphere(level.weather, level.terrain, level.routeSeed);
  const sky = new SkyDome();
  sky.apply(atm);
  scene.add(sky.mesh);
  scene.background = atm.horizon.clone();
  scene.fog = new THREE.FogExp2(atm.horizon.clone().lerp(atm.top, 0.12).getHex(), atm.fogDensity);
  const envTex = buildEnvironmentMap(renderer, atm);
  scene.environment = envTex;
  scene.environmentIntensity = atm.envIntensity;
  disposables.push(sky, envTex);

  const hemi = new THREE.HemisphereLight(atm.hemiSky, atm.hemiGround, atm.hemiIntensity);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity);
  sun.position.copy(atm.sunDir).multiplyScalar(120);
  if (quality !== 'low') {
    sun.castShadow = true;
    const size = quality === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(size, size);
    const d = quality === 'high' ? 48 : 62;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 320;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.06;
  }
  group.add(sun);
  group.add(sun.target);

  /* ---- route + edge classification ---- */
  const samples = generateRoute(level, rand);
  const gw = classifyEdges(level, samples);
  const n = samples.length;
  const totalLength = samples[n - 1].dist;

  // per-sample, per-side station heights (shared by the mesh and by prop placement)
  const hsL: number[][] = [];
  const hsR: number[][] = [];
  samples.forEach((s, i) => {
    const valley = s.terrain === 'mountain';
    hsL.push(stationHeights(gw.wallL[i], gw.cliffL[i], gw.tun[i], s.isTunnel ? 1 : 0, valley));
    hsR.push(stationHeights(gw.wallR[i], gw.cliffR[i], gw.tun[i], s.isTunnel ? 1 : 0, valley));
  });
  const hillAmp = (t: TerrainType): number => (t === 'city' ? 0 : t === 'mountain' ? 3 : t === 'mud' ? 4 : 6);
  const hill = (i: number, side: number, d: number, x: number, z: number): number => {
    const open = 1 - (side < 0 ? gw.wallL[i] + gw.cliffL[i] : gw.wallR[i] + gw.cliffR[i]) - gw.tun[i];
    return (worldNoise(x, z, seed * 0.13) - 0.5) * 2 * hillAmp(samples[i].terrain) * smoothstep(10, 60, d) * clamp(open, 0, 1);
  };
  const groundY = (i: number, side: number, d: number, x: number, z: number): number =>
    samples[i].point.y + interpStation(side < 0 ? hsL[i] : hsR[i], d) + hill(i, side, d, x, z);

  // Hairpins (level 9 and later) fold the road back on itself. A skirt or a mountain
  // offset along the local "right" vector then lands on the pavement of the next bend.
  const turnRadius = new Float32Array(n);
  const insideSide = new Int8Array(n);
  const maxOutL = new Float32Array(n).fill(1e6);
  const maxOutR = new Float32Array(n).fill(1e6);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 3);
    const i1 = Math.min(n - 1, i + 3);
    const a = samples[i0].tangent;
    const b = samples[i1].tangent;
    const cross = a.x * b.z - a.z * b.x;
    const dot = a.x * b.x + a.z * b.z;
    const ang = Math.abs(Math.atan2(cross, dot));
    const ds = Math.max(0.5, samples[i1].dist - samples[i0].dist);
    turnRadius[i] = ang < 0.025 ? 1e6 : ds / ang;
    const ahead = samples[i1].point;
    const s = samples[i];
    const lateral = (ahead.x - s.point.x) * s.right.x + (ahead.z - s.point.z) * s.right.z;
    insideSide[i] = lateral >= 0 ? 1 : -1;
    if (turnRadius[i] < 90) samples[i].width = Math.min(samples[i].width, Math.max(5.4, turnRadius[i] * 1.2));
    if (turnRadius[i] < 220) {
      const limit = Math.max(0.35, turnRadius[i] - samples[i].width * 0.5 - 0.9);
      if (insideSide[i] < 0) maxOutL[i] = limit;
      else maxOutR[i] = limit;
    }
  }
  // Spread each bend's limit along the approach so a skirt triangle cannot slash across the lanes.
  for (const arr of [maxOutL, maxOutR]) {
    const raw = Float32Array.from(arr);
    for (let i = 0; i < n; i++) {
      let m = raw[i];
      for (let k = -10; k <= 10; k++) {
        const j = i + k;
        if (j >= 0 && j < n) m = Math.min(m, raw[j]);
      }
      arr[i] = m;
    }
  }
  const routeBlocked = (x: number, z: number, clearance: number, selfIdx: number, selfWindow: number): boolean => {
    for (let j = 0; j < n; j++) {
      if (Math.abs(j - selfIdx) <= selfWindow) continue;
      const dx = samples[j].point.x - x;
      const dz = samples[j].point.z - z;
      const lim = samples[j].width * 0.5 + clearance;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  };

  /* ---- road + terrain meshes, one set per terrain run (multi-terrain level changes surface live) ---- */
  const wet = level.weather === 'rain';
  let runStart = 0;
  const runs: Array<[number, number]> = [];
  for (let i = 1; i < n; i++) {
    if (samples[i].terrain !== samples[runStart].terrain) {
      runs.push([runStart, i]);
      runStart = i;
    }
  }
  runs.push([runStart, n - 1]);

  for (const [a, b] of runs) {
    const terrain = samples[a].terrain;
    const roadTex = roadTextures(terrain, wet);
    const gTex = groundTextures(terrain);

    // road ribbon
    const rPos: number[] = [];
    const rUv: number[] = [];
    const rIdx: number[] = [];
    for (let i = a; i <= b; i++) {
      const s = samples[i];
      const half = s.width / 2;
      rPos.push(s.point.x - s.right.x * half, s.point.y + 0.06, s.point.z - s.right.z * half);
      rPos.push(s.point.x + s.right.x * half, s.point.y + 0.06, s.point.z + s.right.z * half);
      rUv.push(0, s.dist / 20, 1, s.dist / 20);
      if (i < b) {
        const k = (i - a) * 2;
        rIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); // counter-clockwise seen from above (normal points up)
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    rg.setIndex(rIdx);
    rg.computeVertexNormals();
    const rm = new THREE.MeshStandardMaterial({
      map: roadTex.map,
      bumpMap: roadTex.bump,
      bumpScale: terrain === 'snow' ? 1.2 : 1.8,
      roughnessMap: roadTex.rough,
      roughness: 1,
      metalness: 0,
      envMapIntensity: wet ? 1.4 : 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const roadMesh = new THREE.Mesh(rg, rm);
    roadMesh.renderOrder = 1;
    roadMesh.receiveShadow = true;
    group.add(roadMesh);
    disposables.push(rg, rm);

    // terrain skirt (10 columns per sample: 5 left, 5 right)
    const K = STATIONS.length;
    const C = K * 2; // both verges, far edge -> road -> far edge
    const sPos: number[] = [];
    const sUv: number[] = [];
    const sCol: number[] = [];
    const sIdx: number[] = [];
    for (let i = a; i <= b; i++) {
      const s = samples[i];
      const half = s.width / 2;
      let arc = 0;
      let px = 0;
      let py = 0;
      let pz = 0;
      for (let c = 0; c < C; c++) {
        const side = c < K ? -1 : 1;
        const j = c < K ? K - 1 - c : c - K;
        let d = STATIONS[j];
        d = Math.min(d, side < 0 ? maxOutL[i] : maxOutR[i]);
        const lat = side * (half + d);
        const x = s.point.x + s.right.x * lat;
        const z = s.point.z + s.right.z * lat;
        const y = groundY(i, side, d, x, z);
        sPos.push(x, y, z);
        if (c > 0) arc += Math.hypot(x - px, y - py, z - pz);
        px = x; py = y; pz = z;
        sUv.push(s.dist * 0.08, arc * 0.08);
        // three scales of noise: fine grain, metre-scale mottling and broad patches. The broad
        // layer is what stops distant ground from flattening into one colour as mips kick in.
        const nz = worldNoise(x * 0.6, z * 0.6, seed);
        const nMeso = worldNoise(x * 0.3, z * 0.3, seed + 7.7);
        const nMacro = worldNoise(x * 0.11, z * 0.11, seed + 3.1);
        let shade = terrain === 'snow' ? 0.9 + 0.1 * nz : 0.66 + 0.26 * nz + 0.26 * nMacro;
        if (y < s.point.y - 6) shade *= 0.82;
        let cr = shade;
        let cg = shade;
        let cb = shade;
        const vegetation = VEGETATION[terrain];
        if (vegetation > 0) {
          const veg = clamp((nMacro * 0.62 + nMeso * 0.38 - 0.34) * 2.3, 0, 1) * vegetation;
          cr *= lerp(1, 0.68, veg);
          cg *= lerp(1, 1.1, veg);
          cb *= lerp(1, 0.72, veg);
          const bare = clamp((0.44 - nMeso) * 2.4, 0, 1) * 0.45;
          cr *= lerp(1, 1.16, bare);
          cb *= lerp(1, 0.76, bare);
        }
        sCol.push(cr, cg, cb);
      }
      if (i < b) {
        const base = (i - a) * C;
        for (let c = 0; c < C - 1; c++) {
          // keep the strip above the road open where the tunnel starts / ends (the portal wall frames the opening)
          if (c === K - 1 && s.isTunnel !== samples[i + 1].isTunnel) continue;
          sIdx.push(base + c, base + c + C, base + c + 1, base + c + 1, base + c + C, base + c + C + 1);
        }
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
    sg.setIndex(sIdx);
    sg.computeVertexNormals();
    const sm = new THREE.MeshStandardMaterial({
      map: gTex.map,
      bumpMap: gTex.bump,
      bumpScale: 2.2,
      roughnessMap: gTex.rough,
      roughness: 1,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const skirt = new THREE.Mesh(sg, sm);
    skirt.receiveShadow = true;
    group.add(skirt);
    disposables.push(sg, sm);
  }

  /* ---- valley floor: river under bridges, rock bed otherwise ---- */
  const mid = samples[Math.floor(n / 2)].point;
  const hasBridge = level.bridgeAtProgress !== undefined;
  let waterMat: THREE.MeshStandardMaterial | null = null;
  const floorGeo = new THREE.PlaneGeometry(3200, 3200);
  floorGeo.rotateX(-Math.PI / 2);
  if (hasBridge) {
    waterMat = new THREE.MeshStandardMaterial({ color: 0x2a6b86, roughness: 0.08, metalness: 0.15, bumpMap: waterBump(), bumpScale: 0.5, envMapIntensity: 1.6 });
  }
  const floorMat = waterMat ?? new THREE.MeshStandardMaterial({ map: groundTextures('mountain').map, color: 0x9a9a9a, roughness: 1 });
  if (!hasBridge) floorMat.map!.repeat.set(160, 160);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(mid.x, hasBridge ? -41 : -50, mid.z);
  floor.receiveShadow = true;
  group.add(floor);
  disposables.push(floorGeo, floorMat);

  /* ---- shared materials ---- */
  const conc = concreteTexture();
  const concreteMat = new THREE.MeshStandardMaterial({ map: conc.map, bumpMap: conc.bump, bumpScale: 0.6, roughness: 0.92, side: THREE.DoubleSide });
  disposables.push(concreteMat);

  /* ---- tunnels: concrete lining with lamps (the hillside above is part of the terrain skirt) ---- */
  const lampStrip = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffe6a0, emissiveIntensity: 2.4 });
  const tunnelLamps = new Batch(new THREE.BoxGeometry(0.3, 0.1, 1.6), lampStrip, false);
  for (const [a, b] of runsOf(samples, (s) => s.isTunnel)) {
    const g = ribbon(samples, a, b, (s) => {
      const R = s.width / 2 + 0.9;
      const pts: Array<[number, number]> = [[-R, 0], [-R, 2.2]];
      for (let k = 1; k < 16; k++) {
        const ang = Math.PI - (k / 16) * Math.PI;
        pts.push([R * Math.cos(ang), 2.2 + R * Math.sin(ang)]);
      }
      pts.push([R, 2.2], [R, 0]);
      return pts;
    }, 0.2, 0.2);
    const m = new THREE.Mesh(g, concreteMat);
    m.receiveShadow = true;
    group.add(m);
    disposables.push(g);
    for (let i = a; i <= b; i += 3) {
      const s = samples[i];
      const R = s.width / 2 + 0.9;
      tunnelLamps.add(s.point.x, s.point.y + 2.2 + R - 0.12, s.point.z, Math.atan2(-s.tangent.x, -s.tangent.z), 1);
    }
  }
  tunnelLamps.build(group);

  // portal walls: concrete face with an arch-shaped opening at both ends of every tunnel
  const portalTex = conc.map.clone();
  portalTex.repeat.set(0.25, 0.25);
  portalTex.needsUpdate = true;
  const portalMat = new THREE.MeshStandardMaterial({ map: portalTex, roughness: 0.92, side: THREE.DoubleSide });
  disposables.push(portalMat);
  for (const [a, b] of runsOf(samples, (s) => s.isTunnel)) {
    for (const idx of [a, b]) {
      const s = samples[idx];
      const R = s.width / 2 + 0.9;
      const shape = new THREE.Shape();
      const outerHalf = R + 3.4;
      shape.moveTo(-outerHalf, -0.8);
      shape.lineTo(outerHalf, -0.8);
      shape.lineTo(outerHalf, TUNNEL_H + 0.2);
      shape.lineTo(-outerHalf, TUNNEL_H + 0.2);
      shape.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-R, 0);
      hole.lineTo(-R, 2.2);
      for (let k = 1; k < 16; k++) {
        const ang = Math.PI - (k / 16) * Math.PI;
        hole.lineTo(R * Math.cos(ang), 2.2 + R * Math.sin(ang));
      }
      hole.lineTo(R, 2.2);
      hole.lineTo(R, 0);
      hole.closePath();
      shape.holes.push(hole);
      const pg = new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false });
      pg.translate(0, 0, -0.5);
      const pm = new THREE.Mesh(pg, portalMat);
      pm.position.copy(s.point);
      pm.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      pm.castShadow = true;
      pm.receiveShadow = true;
      group.add(pm);
      disposables.push(pg);
    }
  }

  /* ---- bridges: deck slab, parapets, piers ---- */
  const pierBatch = new Batch(new THREE.CylinderGeometry(0.9, 1.1, 1, 14), concreteMat, true);
  for (const [a, b] of runsOf(samples, (s) => s.isBridge)) {
    const slab = ribbon(samples, a, b, (s) => {
      const h = s.width / 2 + 0.45;
      return [[-h, 0.02], [-h, -1.3], [h, -1.3], [h, 0.02]];
    }, 0.3, 0.3);
    const slabMesh = new THREE.Mesh(slab, concreteMat);
    slabMesh.castShadow = true;
    slabMesh.receiveShadow = true;
    group.add(slabMesh);
    disposables.push(slab);
    for (const side of [-1, 1]) {
      const para = ribbon(samples, a, b, (s) => {
        const h = s.width / 2;
        return [[side * (h + 0.45), 0.02], [side * (h + 0.45), 1.0], [side * (h - 0.05), 1.0], [side * (h - 0.05), 0.02]];
      }, 0.3, 0.3);
      const pm = new THREE.Mesh(para, concreteMat);
      pm.castShadow = true;
      group.add(pm);
      disposables.push(para);
    }
    for (let i = a; i <= b; i += 8) {
      const s = samples[i];
      const depth = s.point.y + (hasBridge ? 41 : 50);
      pierBatch.add(s.point.x, s.point.y - 1.3 - depth / 2, s.point.z, 0, 1, depth, 1);
    }
  }
  pierBatch.build(group);

  /* ---- guardrails (W-beam + posts) and cliff delineators ---- */
  const railMat = new THREE.MeshStandardMaterial({ color: 0xc3cad1, roughness: 0.38, metalness: 0.9, side: THREE.DoubleSide });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8e969e, roughness: 0.5, metalness: 0.85 });
  const guardPosts = new Batch(makeGuardPostGeometry(), postMat, false);
  const delineators = new Batch(makeDelineatorGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0x330000, emissiveIntensity: 0.15 }), false);
  disposables.push(railMat, postMat);
  for (const side of [-1, 1]) {
    const edgeOf = (s: RouteSample): EdgeType => (side < 0 ? s.leftEdge : s.rightEdge);
    for (const [a, b] of runsOf(samples, (s) => edgeOf(s) === 'guard' && !s.isBridge)) {
      if (b - a < 2) continue;
      const g = ribbon(samples, a, b, (s) => {
        const base = side * (s.width / 2 + 0.3);
        const o = side * 0.045;
        return [[base, 0.4], [base + o, 0.5], [base, 0.6], [base + o, 0.7], [base, 0.8]];
      }, 1, 0.5);
      const m = new THREE.Mesh(g, railMat);
      m.castShadow = true;
      group.add(m);
      disposables.push(g);
      for (let i = a; i <= b; i += 2) {
        const s = samples[i];
        guardPosts.add(s.point.x + s.right.x * side * (s.width / 2 + 0.38), s.point.y - 0.05, s.point.z + s.right.z * side * (s.width / 2 + 0.38), 0, 1);
      }
    }
    for (let i = 4; i < n - 6; i += 4) {
      const s = samples[i];
      if (edgeOf(s) === 'cliff') {
        delineators.add(s.point.x + s.right.x * side * (s.width / 2 + 0.9), s.point.y, s.point.z + s.right.z * side * (s.width / 2 + 0.9), 0, 1);
      }
    }
  }
  guardPosts.build(group);
  delineators.build(group);

  /* ---- scenery (instanced) ---- */
  const obstacles: ObstacleCollider[] = [];
  const night = level.weather === 'night';
  const propStep = quality === 'low' ? 5 : quality === 'medium' ? 3 : 2;
  const desertTint = level.terrain === 'desert';

  const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const plantMat = foliageMaterial(); // alpha-cut leaves / needles / grass (shared atlas)
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, color: desertTint ? 0xd49a6a : 0xffffff });
  const lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 });
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffe9a0, emissiveIntensity: night ? 3.2 : 0.8 });
  const mountainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, fog: true });
  disposables.push(foliageMat, plantMat, rockMat, lampMat, lampGlow, mountainMat);

  const pines = [0, 1, 2].map((i) => new Batch(makePineGeometry(i * 7 + 1, false, quality), plantMat));
  const snowPines = [0, 1, 2].map((i) => new Batch(makePineGeometry(i * 7 + 3, true, quality), plantMat));
  const leafy = [0, 1, 2].map((i) => new Batch(makeBroadleafGeometry(i * 9 + 2, quality), plantMat));
  const boulders = [0, 1, 2].map((i) => new Batch(makeBoulderGeometry(i * 11 + 5), rockMat));
  const bushes = [0, 1].map((i) => new Batch(makeBushGeometry(i * 5 + 1), plantMat, false));
  const cacti = new Batch(makeCactusGeometry(), foliageMat);
  const lamps = new Batch(makeLampGeometry(), lampMat, false);
  const lampGlows = new Batch(makeLampGlowGeometry(), lampGlow, false);
  const poles = new Batch(makePoleGeometry(), foliageMat, false);
  const fences = new Batch(makeFenceGeometry(), foliageMat, false);
  const snowBanks = new Batch(makeSnowbankGeometry(3), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), false);
  const peaks = [0, 1, 2, 3].map((i) => new Batch(makeMountainGeometry(i * 13 + 4, desertTint, level.terrain === 'snow' || level.weather === 'snow', quality), mountainMat, false));
  const poleSpots: THREE.Vector3[] = [];
  const buildingGroup = new THREE.Group();
  group.add(buildingGroup);

  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

  for (let i = 4; i < n - 6; i += propStep) {
    const s = samples[i];
    if (s.isBridge || s.isTunnel) continue;
    const half = s.width / 2;
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);

    for (const side of [-1, 1]) {
      const cliffW = side < 0 ? gw.cliffL[i] : gw.cliffR[i];
      const wallW = side < 0 ? gw.wallL[i] : gw.wallR[i];
      if (cliffW > 0.35) continue; // nothing grows on the edge of a drop
      const isWall = wallW > 0.5;
      const dist = (isWall ? 4 : 2.8) + rand() * (isWall ? 22 : 16);
      const px = s.point.x + s.right.x * side * (half + dist);
      const pz = s.point.z + s.right.z * side * (half + dist);
      if (routeBlocked(px, pz, 1.8, i, 14)) continue;
      const py = groundY(i, side, dist, px, pz);
      const roll = rand();
      const near = dist < 4.4;

      switch (s.terrain) {
        case 'city': {
          if (roll > 0.3 && dist > 4) {
            const lat = 6 + rand() * 8;
            const along = 8 + rand() * 10;
            const h = 6 + rand() * 20;
            const kind: FacadeKind = pick(['office', 'brick', 'warehouse']);
            const b = makeBuilding(kind, lat, h, along, night);
            const cx = s.point.x + s.right.x * side * (half + dist + lat / 2);
            const cz = s.point.z + s.right.z * side * (half + dist + lat / 2);
            b.position.set(cx, s.point.y - 0.2, cz);
            b.rotation.y = yaw + Math.PI / 2;
            buildingGroup.add(b);
            if (dist < 8) obstacles.push({ x: cx, y: py, z: cz, radius: Math.max(lat, along) * 0.45, label: 'Building' });
          } else {
            const lx = s.point.x + s.right.x * side * (half + 1.9);
            const lz = s.point.z + s.right.z * side * (half + 1.9);
            const rot = Math.atan2(side * s.right.z, -side * s.right.x);
            lamps.add(lx, s.point.y - 0.2, lz, rot, 1);
            lampGlows.add(lx, s.point.y - 0.2, lz, rot, 1);
            obstacles.push({ x: lx, y: py, z: lz, radius: 0.35, label: 'Lamp post' });
          }
          break;
        }
        case 'desert': {
          if (roll > 0.38) {
            const sc = 1 + rand() * 3;
            pick(boulders).add(px, py + sc * 0.3, pz, rand() * 6.28, sc, sc * (0.8 + rand() * 0.8), sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: sc * 0.95, label: 'Boulder' });
          } else if (roll > 0.15) {
            cacti.add(px, py, pz, rand() * 6.28, 0.8 + rand() * 0.6);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: 0.5, label: 'Cactus' });
          } else {
            bushes[0].add(px, py, pz, rand() * 6.28, 0.7 + rand() * 0.5);
          }
          break;
        }
        case 'mountain': {
          if (isWall && roll < 0.4) {
            const sc = 1.2 + rand() * 3.2;
            pick(boulders).add(px, py + sc * 0.25, pz, rand() * 6.28, sc, sc * 0.9, sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: sc * 0.95, label: 'Boulder' });
          } else {
            const sc = 0.8 + rand() * 0.9;
            pick(pines).add(px, py - 0.1, pz, rand() * 6.28, sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: 0.9, label: 'Pine tree' });
          }
          break;
        }
        case 'snow': {
          if (roll > 0.18) {
            const sc = 0.8 + rand() * 0.9;
            pick(snowPines).add(px, py - 0.1, pz, rand() * 6.28, sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: 0.9, label: 'Snow-laden tree' });
          } else {
            const sc = 1 + rand() * 2;
            pick(boulders).add(px, py + sc * 0.3, pz, rand() * 6.28, sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: sc * 0.95, label: 'Boulder' });
          }
          break;
        }
        default: {
          if (s.terrain === 'plains' && roll > 0.93 && dist > 9) {
            const barn = makeBarn();
            barn.position.set(px, py - 0.1, pz);
            barn.rotation.y = yaw + (rand() - 0.5) * 0.4;
            buildingGroup.add(barn);
            obstacles.push({ x: px, y: py, z: pz, radius: 4.2, label: 'Barn' });
          } else if (roll > 0.82) {
            bushes[Math.floor(rand() * 2)].add(px, py, pz, rand() * 6.28, 0.8 + rand() * 0.8);
          } else {
            const sc = 0.8 + rand() * 0.7;
            if (s.terrain === 'mud' && roll < 0.5) pick(pines).add(px, py - 0.1, pz, rand() * 6.28, sc);
            else pick(leafy).add(px, py - 0.1, pz, rand() * 6.28, sc);
            if (near) obstacles.push({ x: px, y: py, z: pz, radius: 0.9, label: 'Tree' });
          }
        }
      }
    }
  }

  // continuous detail: fences + utility poles (plains), snowbanks (snow), distant mountain ranges
  for (let i = 4; i < n - 6; i++) {
    const s = samples[i];
    if (s.isBridge || s.isTunnel) continue;
    const half = s.width / 2;
    const block = Math.floor(i / 26);
    if ((s.terrain === 'plains' || s.terrain === 'mud') && i % 2 === 0) {
      const side = hash2(block, 7, seed) < 0.5 ? -1 : 1;
      const edge = side < 0 ? s.leftEdge : s.rightEdge;
      if (edge === 'open' && hash2(block, 8, seed) < 0.55 && s.terrain === 'plains') {
        const x = s.point.x + s.right.x * side * (half + 2.3);
        const z = s.point.z + s.right.z * side * (half + 2.3);
        fences.add(x, groundY(i, side, 2.3, x, z), z, Math.atan2(-s.tangent.z, s.tangent.x), 1);
      }
    }
    if (s.terrain === 'plains' && i % 18 === 0) {
      const x = s.point.x + s.right.x * (half + 3.6);
      const z = s.point.z + s.right.z * (half + 3.6);
      const y = groundY(i, 1, 3.6, x, z);
      poles.add(x, y, z, Math.atan2(-s.tangent.z, s.tangent.x) + Math.PI / 2, 1);
      poleSpots.push(new THREE.Vector3(x, y, z));
      if (s.rightEdge === 'open') obstacles.push({ x, y, z, radius: 0.3, label: 'Utility pole' });
    }
    if (s.terrain === 'snow' && i % 3 === 0) {
      for (const side of [-1, 1]) {
        if ((side < 0 ? gw.cliffL[i] : gw.cliffR[i]) > 0.3) continue;
        const d = 1.6 + rand() * 1.2;
        const x = s.point.x + s.right.x * side * (half + d);
        const z = s.point.z + s.right.z * side * (half + d);
        if (routeBlocked(x, z, 1.4, i, 12)) continue;
        snowBanks.add(x, groundY(i, side, d, x, z), z, Math.atan2(-s.tangent.z, s.tangent.x), 0.8 + rand() * 0.9, 0.8 + rand() * 0.6, 0.8 + rand() * 0.6);
      }
    }
    if (level.terrain !== 'city' && i % 11 === 0) {
      for (const side of [-1, 1]) {
        const big = s.terrain === 'mountain' || s.terrain === 'snow' || s.terrain === 'desert';
        let r = (big ? 48 : 36) + rand() * (big ? 70 : 50);
        let h = big ? 60 + rand() * 90 : 24 + rand() * 36;
        for (let attempt = 0; attempt < 5; attempt++) {
          const d = (big ? 170 : 100) + attempt * 55 + rand() * 30;
          const x = s.point.x + s.right.x * side * (half + d);
          const z = s.point.z + s.right.z * side * (half + d);
          // Cone radius grows with the ridge displacement, so keep that footprint off every lane.
          if (routeBlocked(x, z, r * 1.35 + 12, -999, 0)) {
            r *= 0.7;
            h *= 0.7;
            continue;
          }
          pick(peaks).add(x, s.point.y - 30, z, rand() * 6.28, r, h, r);
          break;
        }
      }
    }
  }

  /* ---- verge grass ----------------------------------------------------------------------------
   * Dense tufts along the roadside: the single biggest cure for "flat green band" ground. Placed
   * from hash noise rather than rand(), so adding or tuning it can never shift prop or obstacle
   * placement (and therefore never changes collisions).
   */
  const grassTufts = [0, 1, 2].map((i) => new Batch(makeGrassTuftGeometry(i * 3 + 1, false), plantMat, false));
  const dryTufts = [0, 1].map((i) => new Batch(makeGrassTuftGeometry(i * 3 + 2, true), plantMat, false));
  if (quality !== 'low') {
    const grassStep = quality === 'high' ? 1 : 2;
    const perSample = quality === 'high' ? 4 : 2;
    for (let i = 4; i < n - 6; i += grassStep) {
      const s2 = samples[i];
      if (s2.isBridge || s2.isTunnel) continue;
      if (s2.terrain === 'city' || s2.terrain === 'snow') continue;
      const arid = s2.terrain === 'desert';
      const half = s2.width / 2;
      for (const side of [-1, 1]) {
        if ((side < 0 ? gw.cliffL[i] : gw.cliffR[i]) > 0.3) continue;
        for (let k = 0; k < perSample; k++) {
          const h1 = hash2(i * 3 + k, side * 11, seed);
          const h2 = hash2(i * 5 + k, side * 17 + 3, seed);
          if (arid && h1 > 0.45) continue; // desert is sparse
          const d = 0.55 + h1 * 6.5;
          const x = s2.point.x + s2.right.x * side * (half + d) + s2.tangent.x * (h2 - 0.5) * 1.6;
          const z = s2.point.z + s2.right.z * side * (half + d) + s2.tangent.z * (h2 - 0.5) * 1.6;
          if (routeBlocked(x, z, 0.3, i, 10)) continue;
          const y = groundY(i, side, d, x, z);
          const sc = 0.46 + h2 * 0.46;
          const dryHere = arid ? h1 > 0.25 : s2.terrain === 'mountain' ? h1 > 0.55 : h1 > 0.88;
          const batch = dryHere ? dryTufts[Math.floor(h2 * dryTufts.length) % dryTufts.length] : grassTufts[Math.floor(h2 * grassTufts.length) % grassTufts.length];
          batch.add(x, y - 0.04, z, h1 * 6.28, sc, sc * (0.8 + h1 * 0.5), sc);
        }
      }
    }
  }

  // ground cover lives in chunks so it can be dropped once it is well behind the truck
  const grassChunks: ChunkedBatch[] = [];
  for (const b of [...grassTufts, ...dryTufts]) grassChunks.push(...b.buildChunked(group, 44));

  const scenery = [...pines, ...snowPines, ...leafy, ...boulders, ...bushes, cacti, lamps, lampGlows, poles, fences, snowBanks, ...peaks];
  scenery.forEach((b) => b.build(group));

  // overhead wires between utility poles
  if (poleSpots.length > 1) {
    const wirePts: number[] = [];
    for (let k = 0; k < poleSpots.length - 1; k++) {
      const a = poleSpots[k];
      const b = poleSpots[k + 1];
      for (const off of [-0.95, 0, 0.95]) {
        let prev: THREE.Vector3 | null = null;
        const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
        const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(off);
        for (let seg = 0; seg <= 8; seg++) {
          const u = seg / 8;
          const p = new THREE.Vector3(lerp(a.x, b.x, u), lerp(a.y, b.y, u) + 8.6 - Math.sin(u * Math.PI) * 1.1, lerp(a.z, b.z, u)).add(perp);
          if (prev) wirePts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
          prev = p;
        }
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x111111 }));
    group.add(wires);
    disposables.push(wg);
  }

  // curve warning signs ~45 m before every real bend
  let lastSign = -100;
  for (let i = 24; i < n - 24; i++) {
    const s = samples[i];
    if (s.curvature < 0.017 || i - lastSign < 38) continue;
    let isPeak = true;
    for (let k = -8; k <= 8; k++) if (samples[i + k].curvature > s.curvature) isPeak = false;
    if (!isPeak) continue;
    lastSign = i;
    const j = i - 20;
    const sj = samples[j];
    const sign = makeWarningSign(s.curveSign > 0 ? 'right' : 'left');
    const lat = sj.width / 2 + 1.7;
    const sx = sj.point.x + sj.right.x * lat;
    const sz = sj.point.z + sj.right.z * lat;
    if (sj.rightEdge === 'cliff' || sj.isBridge || sj.isTunnel) continue;
    const sy = groundY(j, 1, 1.7, sx, sz);
    sign.position.set(sx, sy, sz);
    sign.rotation.y = Math.atan2(-sj.tangent.x, -sj.tangent.z);
    group.add(sign);
    obstacles.push({ x: sx, y: sy, z: sz, radius: 0.25, label: 'Road sign' });
  }

  /* ---- mud + ice decals on the road ---- */
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 1.6 });
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xcfe9f6, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 1.8 });
  const discGeo = new THREE.CircleGeometry(1, 28);
  discGeo.rotateX(-Math.PI / 2);
  disposables.push(puddleMat, iceMat, discGeo);
  const decalRuns: Array<[number, number, boolean]> = [
    ...runsOf(samples, (s) => s.isMudPit).map(([a, b]) => [a, b, true] as [number, number, boolean]),
    ...runsOf(samples, (s) => s.isIcePatch).map(([a, b]) => [a, b, false] as [number, number, boolean]),
  ];
  for (const [a, b, isMud] of decalRuns) {
    const cnt = Math.ceil((b - a) / 2) + 3;
    for (let k = 0; k < cnt; k++) {
      const i = clamp(Math.round(lerp(a, b, rand())), a, b);
      const s = samples[i];
      const lat = (rand() - 0.5) * s.width * (isMud ? 0.66 : 0.5);
      const disc = new THREE.Mesh(discGeo, isMud ? puddleMat : iceMat);
      disc.position.set(s.point.x + s.right.x * lat, s.point.y + 0.05, s.point.z + s.right.z * lat);
      disc.scale.set(isMud ? 1.3 + rand() * 1.6 : 2.4 + rand() * 2.2, 1, isMud ? 2.5 + rand() * 3 : 3 + rand() * 3);
      disc.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      disc.receiveShadow = true;
      group.add(disc);
    }
  }

  /* ---- checkpoints ---- */
  const checkpoints: CheckpointObj[] = [];
  const postMetal = new THREE.MeshStandardMaterial({ color: 0xf0a30a, roughness: 0.35, metalness: 0.7, emissive: 0xf59e0b, emissiveIntensity: 0.5 });
  const glowPlane = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
  disposables.push(postMetal, glowPlane);
  for (let c = 1; c <= level.checkpointCount; c++) {
    const t = (c / (level.checkpointCount + 1)) * 0.88 + 0.05;
    const idx = Math.min(n - 1, Math.floor(t * (n - 1)));
    const s = samples[idx];
    const gate = new THREE.Group();
    const hw = s.width * 0.52;
    for (const x of [-hw, hw]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 5, 10), postMetal);
      post.position.set(x, 2.5, 0);
      post.castShadow = true;
      gate.add(post);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(hw * 2 + 0.4, 0.9, 0.2),
      new THREE.MeshStandardMaterial({ map: bannerTexture(`CHECKPOINT ${c}`, '#38bdf8'), emissive: 0xffffff, emissiveIntensity: 0.55, emissiveMap: bannerTexture(`CHECKPOINT ${c}`, '#38bdf8') })
    );
    banner.position.y = 5.1;
    gate.add(banner);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.9, 4.4), glowPlane);
    glow.position.y = 2.3;
    gate.add(glow);
    gate.position.copy(s.point);
    gate.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
    group.add(gate);
    checkpoints.push({ index: c, t, position: s.point.clone(), mesh: gate, hit: false });
  }

  /* ---- start yard + destination bay ---- */
  const startSample = samples[2];
  const destSample = samples[n - 5];
  const startHeading = Math.atan2(-startSample.tangent.x, -startSample.tangent.z);
  const destHeading = Math.atan2(-destSample.tangent.x, -destSample.tangent.z);

  const garage = makeBuilding('warehouse', 12, 6.4, 14, night);
  garage.position.copy(startSample.point).addScaledVector(startSample.right, -(startSample.width / 2 + 17)).addScaledVector(startSample.tangent, 6);
  garage.position.y = startSample.point.y - 0.3;
  garage.rotation.y = startHeading + Math.PI / 2;
  buildingGroup.add(garage);
  obstacles.push({ x: garage.position.x, y: startSample.point.y, z: garage.position.z, radius: 7, label: 'Garage' });
  const startLine = new THREE.Mesh(new THREE.PlaneGeometry(startSample.width * 0.9, 0.45), new THREE.MeshBasicMaterial({ color: 0xf2f2f2, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  startLine.rotation.x = -Math.PI / 2;
  startLine.rotation.z = startHeading;
  startLine.position.copy(startSample.point).addScaledVector(startSample.tangent, -3);
  startLine.position.y += 0.06;
  group.add(startLine);

  const zoneW = clamp(destSample.width * 0.58, 4.6, 5.8);
  const zoneL = 10.6;
  const zoneColor = level.requireReversePark ? 0xf5b50a : 0x22c55e;
  const destZoneMesh = new THREE.Group();
  const bay = new THREE.Mesh(
    new THREE.PlaneGeometry(zoneW, zoneL),
    new THREE.MeshBasicMaterial({ map: bayTexture(level.requireReversePark), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
  );
  bay.rotation.x = -Math.PI / 2;
  bay.position.y = 0.07;
  destZoneMesh.add(bay);
  const bollardMat = new THREE.MeshStandardMaterial({ color: zoneColor, emissive: zoneColor, emissiveIntensity: 0.9, roughness: 0.4 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 });
  for (const [px, pz] of [[-zoneW / 2, -zoneL / 2], [zoneW / 2, -zoneL / 2], [-zoneW / 2, zoneL / 2], [zoneW / 2, zoneL / 2]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.1, 12), bollardMat);
    b.position.set(px, 0.55, pz);
    b.castShadow = true;
    destZoneMesh.add(b);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.12, 12), bandMat);
    band.position.set(px, 0.78, pz);
    destZoneMesh.add(band);
  }
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 34, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: zoneColor, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
  );
  beam.position.y = 17;
  destZoneMesh.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.13, 8, 28), new THREE.MeshBasicMaterial({ color: zoneColor, transparent: true, opacity: 0.8 }));
  ring.name = 'zoneBeacon';
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 6.2;
  destZoneMesh.add(ring);
  destZoneMesh.position.copy(destSample.point);
  destZoneMesh.rotation.y = destHeading;
  group.add(destZoneMesh);

  const depot = makeBuilding('warehouse', 16, 7, 10, night);
  depot.position.copy(destSample.point).addScaledVector(destSample.tangent, 14.5);
  depot.position.y = destSample.point.y - 0.2;
  depot.rotation.y = destHeading + Math.PI / 2;
  buildingGroup.add(depot);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 1.5),
    new THREE.MeshStandardMaterial({ map: bannerTexture(level.requireReversePark ? 'LOADING DOCK' : 'DEPOT', '#f59e0b'), emissive: 0xffffff, emissiveMap: bannerTexture(level.requireReversePark ? 'LOADING DOCK' : 'DEPOT', '#f59e0b'), emissiveIntensity: 0.7 })
  );
  sign.position.copy(destSample.point).addScaledVector(destSample.tangent, 9.4);
  sign.position.y = destSample.point.y + 5.6;
  sign.rotation.y = destHeading;
  group.add(sign);
  const dock = new THREE.Mesh(new THREE.BoxGeometry(16, 1.1, 2), concreteMat);
  dock.position.copy(destSample.point).addScaledVector(destSample.tangent, 9.9);
  dock.position.y = destSample.point.y + 0.45;
  dock.rotation.y = destHeading;
  group.add(dock);
  obstacles.push({ x: depot.position.x, y: destSample.point.y, z: depot.position.z, radius: 6.2, label: 'Depot' });

  /* ---- AI traffic ---- */
  const traffic: TrafficCar[] = [];
  const carColors = [0xc42626, 0x2459c9, 0xe6b21a, 0x1f9d4f, 0x7a3ad1, 0xdfe3e8, 0xe56a1a, 0x23272e];
  for (let i = 0; i < level.trafficCount; i++) {
    const t = 0.14 + (i / Math.max(1, level.trafficCount)) * 0.72;
    const direction: 1 | -1 = i % 2 === 0 ? -1 : 1;
    const mesh = buildTrafficCarModel(carColors[i % carColors.length]);
    group.add(mesh);
    const baseSpeed = 7 + (i % 3) * 2.5;
    traffic.push({
      mesh,
      t,
      speed: baseSpeed,
      baseSpeed,
      laneOffset: direction === 1 ? 2.15 : -2.15,
      direction,
      radius: 1.9,
      waiting: false,
      headlight: (mesh.userData.headlight as THREE.MeshStandardMaterial) ?? null,
    });
  }

  /* ---- weather particles ---- */
  const isRain = level.weather === 'rain';
  const isSnow = level.weather === 'snow';
  let weatherGroup: THREE.Group | null = null;
  let rainHeads: Float32Array | null = null;
  let rainSpeeds: Float32Array | null = null;
  let rainGeo: THREE.BufferGeometry | null = null;
  let snowGeo: THREE.BufferGeometry | null = null;
  let snowSpeeds: Float32Array | null = null;
  const pCount = (isRain ? 1 : 0.7) * (quality === 'low' ? 500 : quality === 'medium' ? 1100 : 2000);
  if (isRain || isSnow) {
    weatherGroup = new THREE.Group();
    scene.add(weatherGroup);
    if (isRain) {
      rainHeads = new Float32Array(Math.round(pCount) * 3);
      rainSpeeds = new Float32Array(Math.round(pCount));
      const lines = new Float32Array(Math.round(pCount) * 6);
      for (let i = 0; i < pCount; i++) {
        rainHeads[i * 3] = (Math.random() - 0.5) * 60;
        rainHeads[i * 3 + 1] = Math.random() * 26;
        rainHeads[i * 3 + 2] = (Math.random() - 0.5) * 60;
        rainSpeeds[i] = 24 + Math.random() * 10;
      }
      rainGeo = new THREE.BufferGeometry();
      rainGeo.setAttribute('position', new THREE.BufferAttribute(lines, 3));
      const rainMat = new THREE.LineBasicMaterial({ color: 0xc7dbf2, transparent: true, opacity: 0.4, depthWrite: false });
      weatherGroup.add(new THREE.LineSegments(rainGeo, rainMat));
      disposables.push(rainGeo, rainMat);
    } else {
      const pos = new Float32Array(Math.round(pCount) * 3);
      snowSpeeds = new Float32Array(Math.round(pCount));
      for (let i = 0; i < pCount; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 60;
        pos[i * 3 + 1] = Math.random() * 26;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
        snowSpeeds[i] = 2.4 + Math.random() * 2;
      }
      snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const snowMat = new THREE.PointsMaterial({ map: softSprite(), color: 0xffffff, size: 0.28, transparent: true, opacity: 0.92, depthWrite: false, sizeAttenuation: true });
      weatherGroup.add(new THREE.Points(snowGeo, snowMat));
      disposables.push(snowGeo, snowMat);
    }
  }

  /* ---- per-frame update ---- */
  let elapsed = 0;
  const GRASS_VIEW = 78; // metres; beyond this a tuft is a couple of pixels and not worth the fill
  const GRASS_VIEW_SQ = GRASS_VIEW * GRASS_VIEW;
  // stronger air in bad weather, still air in a city street
  const windStrength =
    level.weather === 'snow' ? 1.5 : level.weather === 'rain' ? 1.35 : level.terrain === 'city' ? 0.5 : 1;
  const update = (dt: number, focus: THREE.Vector3, camera: THREE.Camera): void => {
    elapsed += dt;
    windUniforms.uWindTime.value = elapsed;
    windUniforms.uWindAmp.value = windStrength;
    for (const c of grassChunks) {
      const dx = c.cx - focus.x;
      const dz = c.cz - focus.z;
      c.mesh.visible = dx * dx + dz * dz < GRASS_VIEW_SQ;
    }
    sky.update(camera.position, dt);
    sun.position.copy(focus).addScaledVector(atm.sunDir, 120);
    sun.target.position.copy(focus);
    sun.target.updateMatrixWorld();
    if (waterMat && waterMat.bumpMap) {
      waterMat.bumpMap.offset.x = elapsed * 0.012;
      waterMat.bumpMap.offset.y = elapsed * 0.007;
    }
    if (weatherGroup) {
      weatherGroup.position.copy(focus);
      if (rainGeo && rainHeads && rainSpeeds) {
        const arr = (rainGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
        for (let i = 0; i < rainSpeeds.length; i++) {
          rainHeads[i * 3 + 1] -= rainSpeeds[i] * dt;
          if (rainHeads[i * 3 + 1] < -3) {
            rainHeads[i * 3 + 1] = 22 + Math.random() * 6;
            rainHeads[i * 3] = (Math.random() - 0.5) * 60;
            rainHeads[i * 3 + 2] = (Math.random() - 0.5) * 60;
          }
          const x = rainHeads[i * 3];
          const y = rainHeads[i * 3 + 1];
          const z = rainHeads[i * 3 + 2];
          arr[i * 6] = x; arr[i * 6 + 1] = y; arr[i * 6 + 2] = z;
          arr[i * 6 + 3] = x + 0.04; arr[i * 6 + 4] = y + 0.9 + rainSpeeds[i] * 0.02; arr[i * 6 + 5] = z;
        }
        (rainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
      if (snowGeo && snowSpeeds) {
        const attr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < snowSpeeds.length; i++) {
          arr[i * 3 + 1] -= snowSpeeds[i] * dt;
          arr[i * 3] += Math.sin(elapsed * 1.6 + i) * 0.9 * dt;
          if (arr[i * 3 + 1] < -3) {
            arr[i * 3 + 1] = 22 + Math.random() * 6;
            arr[i * 3] = (Math.random() - 0.5) * 60;
            arr[i * 3 + 2] = (Math.random() - 0.5) * 60;
          }
        }
        attr.needsUpdate = true;
      }
    }
  };

  return {
    samples,
    totalLength,
    startPos: startSample.point.clone(),
    startHeading,
    destPos: destSample.point.clone(),
    destHeading,
    destZoneMesh,
    checkpoints,
    obstacles,
    traffic,
    atmosphere: atm,
    sun,
    groundOffset: (i, side, d) => interpStation(side < 0 ? hsL[clamp(i, 0, n - 1)] : hsR[clamp(i, 0, n - 1)], d),
    update,
    dispose: () => {
      scene.remove(group);
      scene.remove(sky.mesh);
      if (weatherGroup) scene.remove(weatherGroup);
      scene.environment = null;
      scene.fog = null;
      disposables.forEach((d) => d.dispose());
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    },
  };
}
