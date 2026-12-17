import * as THREE from 'three';
import { TerrainType } from '../data/types';

/* -------------------------------------------------------------------------------------------------
 * Procedural PBR texture library. Everything is generated on canvas (no downloads, works offline).
 * Each "set" has an albedo map, a bump map and a roughness map so roads, ground and rock respond
 * to light, rain and the sky reflection like real materials. Results are cached per key.
 * ------------------------------------------------------------------------------------------------- */

export interface PBRSet {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
}

interface Texel {
  r: number;
  g: number;
  b: number;
  h: number;
  rough: number;
}

const cache = new Map<string, unknown>();

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const fract = (x: number): number => x - Math.floor(x);
const gauss = (x: number, c: number, w: number): number => Math.exp(-(((x - c) / w) ** 2));

export function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Tileable value noise (the lattice wraps every `period` cells). */
function tnoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Tileable fractal noise in 0..1 for u,v in 0..1. */
export function tfbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tnoise(u * p, v * p, p, seed + i * 13.37);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Non-tiling smooth noise for geometry (terrain relief, vertex colours). */
export function worldNoise(x: number, z: number, seed: number): number {
  const sx = x * 0.021 + seed;
  const sz = z * 0.021 - seed * 0.7;
  return (
    0.5 +
    0.28 * Math.sin(sx * 1.0 + Math.cos(sz * 1.3)) +
    0.2 * Math.sin(sz * 1.9 + Math.sin(sx * 2.1) * 1.3) +
    0.12 * Math.sin((sx + sz) * 4.3)
  ) * 0.85;
}

function makeTexture(canvas: HTMLCanvasElement, srgb: boolean, repeat: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildSet(
  w: number,
  h: number,
  fn: (u: number, v: number, x: number, y: number, o: Texel) => void
): PBRSet {
  const mk = (): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const cc = mk();
  const bc = mk();
  const rc = mk();
  const cx = cc.getContext('2d')!;
  const bx = bc.getContext('2d')!;
  const rx = rc.getContext('2d')!;
  const ci = cx.createImageData(w, h);
  const bi = bx.createImageData(w, h);
  const ri = rx.createImageData(w, h);
  const o: Texel = { r: 0, g: 0, b: 0, h: 0.5, rough: 0.9 };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      fn(x / w, y / h, x, y, o);
      const i = (y * w + x) * 4;
      ci.data[i] = clamp01(o.r) * 255;
      ci.data[i + 1] = clamp01(o.g) * 255;
      ci.data[i + 2] = clamp01(o.b) * 255;
      ci.data[i + 3] = 255;
      const hv = clamp01(o.h) * 255;
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = hv;
      bi.data[i + 3] = 255;
      const rv = clamp01(o.rough) * 255;
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = rv;
      ri.data[i + 3] = 255;
    }
  }
  cx.putImageData(ci, 0, 0);
  bx.putImageData(bi, 0, 0);
  rx.putImageData(ri, 0, 0);
  return { map: makeTexture(cc, true, true), bump: makeTexture(bc, false, true), rough: makeTexture(rc, false, true) };
}

const TERRAIN_SEED: Record<TerrainType, number> = { plains: 11, mountain: 23, mud: 37, snow: 51, city: 67, desert: 83 };

/* ----------------------------------------------------------------------------------------------- road */

/** Road surface. u runs across the road (0..1), v along it (one tile = ~20 m). */
export function roadTextures(terrain: TerrainType, wet: boolean): PBRSet {
  const key = `road:${terrain}:${wet}`;
  const hit = cache.get(key) as PBRSet | undefined;
  if (hit) return hit;
  const seed = TERRAIN_SEED[terrain];

  const set = buildSet(512, 1024, (u, v, x, y, o) => {
    const n1 = tfbm(u, v, 12, 4, seed);
    const n2 = tfbm(u, v, 48, 2, seed + 5);
    const g = hash2(x, y, seed);
    const tracks = Math.min(1, gauss(u, 0.2, 0.03) + gauss(u, 0.31, 0.03) + gauss(u, 0.69, 0.03) + gauss(u, 0.8, 0.03));

    if (terrain === 'mud') {
      const rut = Math.max(gauss(u, 0.28, 0.07), gauss(u, 0.72, 0.07));
      const edge = 1 - smooth(0.04, 0.14, Math.min(u, 1 - u));
      let r = 0.3 + 0.1 * n1;
      let gg = 0.2 + 0.07 * n1;
      let b = 0.11 + 0.04 * n1;
      const k = 1 - 0.5 * rut;
      r *= k; gg *= k; b *= k;
      const pud = rut * smooth(0.5, 0.62, tfbm(u, v, 8, 3, seed + 3));
      r = mix(r, 0.1, pud); gg = mix(gg, 0.08, pud); b = mix(b, 0.06, pud);
      r = mix(r, 0.2 + 0.1 * n2, edge); gg = mix(gg, 0.3 + 0.1 * n2, edge); b = mix(b, 0.1, edge);
      o.r = r * (0.9 + 0.2 * g); o.g = gg * (0.9 + 0.2 * g); o.b = b * (0.9 + 0.2 * g);
      o.h = 0.55 - 0.45 * rut + 0.2 * (g - 0.5) + 0.2 * n2;
      o.rough = mix(wet ? 0.5 : 0.88, 0.04, pud);
      return;
    }

    if (terrain === 'snow') {
      let r = 0.88 + 0.07 * n1;
      let gg = 0.91 + 0.06 * n1;
      let b = 0.96 + 0.03 * n1;
      const slush = tracks * 0.85;
      r = mix(r, 0.5, slush); gg = mix(gg, 0.52, slush); b = mix(b, 0.56, slush);
      const bank = 1 - smooth(0.03, 0.09, Math.min(u, 1 - u));
      r = mix(r, 1, bank * 0.6); gg = mix(gg, 1, bank * 0.6); b = mix(b, 1, bank * 0.6);
      o.r = r * (0.95 + 0.05 * g); o.g = gg * (0.95 + 0.05 * g); o.b = b * (0.95 + 0.05 * g);
      o.h = 0.6 - 0.25 * slush + 0.25 * (n2 - 0.5) + 0.2 * bank;
      o.rough = 0.62 - 0.4 * slush;
      return;
    }

    if (terrain === 'desert') {
      const rip = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 18 + n1 * 8);
      const compact = smooth(0.25, 0.4, u) * (1 - smooth(0.6, 0.75, u));
      let r = (0.72 + 0.1 * n1) * (0.93 + 0.1 * rip);
      let gg = (0.57 + 0.08 * n1) * (0.93 + 0.1 * rip);
      let b = (0.38 + 0.06 * n1) * (0.93 + 0.1 * rip);
      const dark = 0.85 - 0.12 * compact - 0.2 * tracks;
      r *= dark; gg *= dark; b *= dark;
      if (g > 0.985) { r = 0.4; gg = 0.36; b = 0.3; }
      o.r = r; o.g = gg; o.b = b;
      o.h = 0.45 + 0.3 * rip + 0.25 * (g - 0.5) - 0.2 * tracks;
      o.rough = 0.96;
      return;
    }

    // asphalt (plains, mountain, city)
    let base = 0.15 + 0.1 * n1 + 0.04 * (n2 - 0.5) + 0.04 * (g - 0.5);
    let hgt = 0.5 + 0.3 * (n2 - 0.5) + 0.3 * (g - 0.5);
    let rough = 0.9;
    base *= 1 - 0.28 * tracks;
    rough -= 0.2 * tracks;
    const crack = 1 - smooth(0, 0.018, Math.abs(tfbm(u, v, 9, 3, seed + 31) - 0.5));
    base *= 1 - 0.55 * crack;
    hgt -= 0.35 * crack;
    let rch = 1;
    let bch = 1.05;
    if (u < 0.05 || u > 0.95) {
      base *= 1.55 + 0.6 * n2;
      rch = 1.08;
      bch = 0.9;
      rough = 0.97;
      hgt += 0.2 * g;
    }
    let R = base * rch;
    let G = base;
    let B = base * bch;
    const wear = smooth(0.28, 0.62, tfbm(u, v, 24, 3, seed + 9));
    let paint = 0;
    let yellow = false;
    if ((u > 0.058 && u < 0.068) || (u > 0.932 && u < 0.942)) paint = 1;
    if (terrain === 'mountain') {
      if ((u > 0.486 && u < 0.493) || (u > 0.507 && u < 0.514)) { paint = 1; yellow = true; }
    } else if (u > 0.495 && u < 0.505 && fract(v * 2) < 0.4) paint = 1;
    if (paint > 0) {
      const k = wear * 0.95;
      const sh = 0.8 + 0.2 * g;
      R = mix(R, (yellow ? 0.82 : 0.8) * sh, k);
      G = mix(G, (yellow ? 0.64 : 0.8) * sh, k);
      B = mix(B, (yellow ? 0.12 : 0.76) * sh, k);
      rough = mix(rough, 0.7, k);
    }
    if (wet) {
      const pud = smooth(0.58, 0.7, tfbm(u, v, 7, 3, seed + 21));
      const wetness = 0.45 + 0.55 * pud;
      R *= 1 - 0.35 * wetness; G *= 1 - 0.35 * wetness; B *= 1 - 0.35 * wetness;
      rough = mix(rough * 0.55, 0.05, pud);
    }
    o.r = R; o.g = G; o.b = B; o.h = hgt; o.rough = rough;
  });
  cache.set(key, set);
  return set;
}

/* --------------------------------------------------------------------------------------------- ground */

/** Seamless ground cover. UVs are generated from world distance so ~12 m per tile. */
export function groundTextures(terrain: TerrainType): PBRSet {
  const key = `ground:${terrain}`;
  const hit = cache.get(key) as PBRSet | undefined;
  if (hit) return hit;
  const seed = TERRAIN_SEED[terrain] + 100;

  const set = buildSet(512, 512, (u, v, x, y, o) => {
    const n1 = tfbm(u, v, 6, 5, seed);
    const n2 = tfbm(u, v, 24, 3, seed + 4);
    const g = hash2(x, y, seed);
    let r = 0.4, gg = 0.4, b = 0.4, h = 0.5, rough = 0.95;

    switch (terrain) {
      case 'plains': {
        r = mix(0.16, 0.36, n1); gg = mix(0.3, 0.5, n1); b = mix(0.08, 0.17, n1);
        const blade = 0.85 + 0.3 * g;
        r *= blade * (0.85 + 0.3 * n2); gg *= blade * (0.85 + 0.3 * n2); b *= blade * (0.85 + 0.3 * n2);
        const dirt = smooth(0.66, 0.74, tfbm(u, v, 4, 3, seed + 8));
        r = mix(r, 0.4, dirt); gg = mix(gg, 0.3, dirt); b = mix(b, 0.18, dirt);
        h = 0.45 + 0.4 * g + 0.2 * n2;
        break;
      }
      case 'mountain': {
        const strata = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 10 + n2 * 5);
        const rock = (0.7 + 0.5 * n1) * (1 - 0.15 * strata);
        r = 0.4 * rock; gg = 0.38 * rock; b = 0.35 * rock;
        const moss = smooth(0.58, 0.7, tfbm(u, v, 5, 4, seed + 2));
        r = mix(r, 0.22, moss); gg = mix(gg, 0.3, moss); b = mix(b, 0.13, moss);
        const crack = 1 - smooth(0, 0.012, Math.abs(tfbm(u, v, 8, 3, seed + 12) - 0.5));
        r *= 1 - 0.26 * crack; gg *= 1 - 0.26 * crack; b *= 1 - 0.26 * crack;
        h = 0.5 + 0.35 * strata + 0.3 * (g - 0.5) - 0.2 * crack;
        break;
      }
      case 'mud': {
        r = 0.17 + 0.07 * n1; gg = 0.12 + 0.05 * n1; b = 0.07 + 0.03 * n1;
        if (g > 0.93) { r = 0.38; gg = 0.24; b = 0.08; }
        const moss = smooth(0.6, 0.7, tfbm(u, v, 5, 4, seed + 2));
        r = mix(r, 0.16, moss); gg = mix(gg, 0.26, moss); b = mix(b, 0.09, moss);
        h = 0.45 + 0.3 * n2 + 0.2 * g;
        rough = 0.85;
        break;
      }
      case 'snow': {
        const k = 0.92 + 0.08 * n1;
        r = 0.9 * k; gg = 0.93 * k; b = 0.97 * k;
        const shade = smooth(0.55, 0.75, n1);
        r -= 0.08 * shade; gg -= 0.05 * shade;
        if (g > 0.996) { r = gg = b = 1; }
        h = 0.5 + 0.35 * (n2 - 0.5) + 0.1 * g;
        rough = 0.7;
        break;
      }
      case 'city': {
        const k = 0.8 + 0.3 * n1;
        r = 0.36 * k; gg = 0.36 * k; b = 0.37 * k;
        const crack = 1 - smooth(0, 0.015, Math.abs(tfbm(u, v, 7, 3, seed + 12) - 0.5));
        r *= 1 - 0.5 * crack; gg *= 1 - 0.5 * crack; b *= 1 - 0.5 * crack;
        const grain = 0.9 + 0.2 * g;
        r *= grain; gg *= grain; b *= grain;
        h = 0.5 + 0.3 * (g - 0.5) - 0.3 * crack;
        break;
      }
      case 'desert': {
        const rip = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 14 + n1 * 9);
        const k = (0.9 + 0.2 * n1) * (0.94 + 0.08 * rip);
        r = 0.8 * k; gg = 0.62 * k; b = 0.4 * k;
        if (g > 0.99) { r = 0.35; gg = 0.3; b = 0.26; }
        h = 0.45 + 0.35 * rip + 0.2 * g;
        break;
      }
    }
    o.r = r; o.g = gg; o.b = b; o.h = h; o.rough = rough;
  });
  cache.set(key, set);
  return set;
}

export function rockTexture(): PBRSet {
  const hit = cache.get('rock') as PBRSet | undefined;
  if (hit) return hit;
  const set = buildSet(512, 512, (u, v, x, y, o) => {
    const n1 = tfbm(u, v, 5, 5, 301);
    const strata = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 7 + tfbm(u, v, 4, 3, 302) * 7);
    const g = hash2(x, y, 303);
    const crack = 1 - smooth(0, 0.022, Math.abs(tfbm(u, v, 7, 4, 304) - 0.5));
    const k = (0.62 + 0.45 * n1) * (1 - 0.18 * strata) * (1 - 0.55 * crack) * (0.92 + 0.16 * g);
    o.r = 0.6 * k; o.g = 0.58 * k; o.b = 0.55 * k;
    o.h = 0.5 + 0.35 * strata + 0.35 * (n1 - 0.5) - 0.4 * crack + 0.1 * g;
    o.rough = 0.95;
  });
  cache.set('rock', set);
  return set;
}

export function concreteTexture(): PBRSet {
  const hit = cache.get('concrete') as PBRSet | undefined;
  if (hit) return hit;
  const set = buildSet(512, 512, (u, v, x, y, o) => {
    const n1 = tfbm(u, v, 8, 4, 401);
    const g = hash2(x, y, 402);
    const seam = Math.max(gauss(u, 0.25, 0.004), gauss(u, 0.5, 0.004), gauss(u, 0.75, 0.004), gauss(v, 0.5, 0.004));
    const stain = smooth(0.5, 0.9, tfbm(u * 2, v, 6, 3, 403)) * (1 - v) * 0.4;
    const k = (0.5 + 0.18 * n1) * (0.94 + 0.12 * g) * (1 - 0.45 * seam) * (1 - stain);
    o.r = k; o.g = k * 0.99; o.b = k * 0.96;
    o.h = 0.5 + 0.2 * (g - 0.5) - 0.3 * seam;
    o.rough = 0.88;
  });
  cache.set('concrete', set);
  return set;
}

export function plankTexture(): PBRSet {
  const hit = cache.get('planks') as PBRSet | undefined;
  if (hit) return hit;
  const set = buildSet(256, 256, (u, v, x, y, o) => {
    const idx = Math.floor(v * 8);
    const lv = fract(v * 8);
    const tone = 0.7 + 0.3 * hash2(idx, 7, 501);
    const grain = 0.5 + 0.5 * Math.sin(u * 40 + hash2(idx, 3, 502) * 30 + tfbm(u, v, 6, 3, 503) * 6);
    const gap = 1 - smooth(0, 0.07, Math.min(lv, 1 - lv));
    const k = tone * (0.85 + 0.15 * grain) * (1 - 0.7 * gap);
    o.r = 0.55 * k; o.g = 0.4 * k; o.b = 0.24 * k;
    o.h = 0.55 + 0.15 * grain - 0.5 * gap + 0.1 * hash2(x, y, 504);
    o.rough = 0.85;
  });
  cache.set('planks', set);
  return set;
}

export function treadTexture(): THREE.CanvasTexture {
  const hit = cache.get('tread') as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#202020';
  for (let i = 0; i < 4; i++) ctx.fillRect(0, 8 + i * 14, 128, 4); // circumferential grooves
  ctx.fillStyle = '#dcdcdc';
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(i * 16, 0);
    ctx.transform(1, 0, -0.5, 1, 0, 0);
    ctx.fillRect(2, 0, 7, 64);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cache.set('tread', tex);
  return tex;
}

/* ----------------------------------------------------------------------------------------- buildings */

export type FacadeKind = 'office' | 'brick' | 'warehouse';

export function facadeTextures(kind: FacadeKind): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const key = `facade:${kind}`;
  const hit = cache.get(key) as { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } | undefined;
  if (hit) return hit;
  const S = 512;
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    return [c, c.getContext('2d')!];
  };
  const [cc, cx] = mk();
  const [ec, ex] = mk();
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, S, S);

  const rnd = (i: number, j: number): number => hash2(i, j, kind.length * 7.3);
  if (kind === 'warehouse') {
    for (let x = 0; x < S; x += 8) {
      cx.fillStyle = (x / 8) % 2 === 0 ? '#aeb4ba' : '#9aa1a8';
      cx.fillRect(x, 0, 8, S);
    }
    cx.fillStyle = '#2f5d8a';
    cx.fillRect(0, 150, S, 36);
    cx.fillStyle = '#6f7d8b';
    for (const dx of [70, 300]) {
      cx.fillRect(dx, 300, 140, 212);
      cx.fillStyle = '#58656f';
      for (let y = 308; y < 510; y += 12) cx.fillRect(dx, y, 140, 3);
      cx.fillStyle = '#6f7d8b';
    }
    ex.fillStyle = '#ffe9a8';
    for (const dx of [30, 250, 450]) ex.fillRect(dx, 60, 26, 10);
  } else {
    const brick = kind === 'brick';
    cx.fillStyle = brick ? '#8a3f2f' : '#9aa0a6';
    cx.fillRect(0, 0, S, S);
    if (brick) {
      for (let y = 0; y < S; y += 8) {
        for (let x = (y / 8) % 2 === 0 ? 0 : -16; x < S; x += 32) {
          const t = 0.8 + 0.4 * rnd(x, y);
          cx.fillStyle = `rgb(${Math.round(138 * t)},${Math.round(63 * t)},${Math.round(47 * t)})`;
          cx.fillRect(x + 1, y + 1, 30, 6);
        }
      }
    } else {
      cx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = 0; y < S; y += 64) cx.fillRect(0, y, S, 3);
    }
    const cols = brick ? 5 : 6;
    const rows = brick ? 7 : 9;
    const ww = (S / cols) * 0.58;
    const wh = (S / rows) * 0.62;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.21) * (S / cols);
        const y = (r + 0.2) * (S / rows);
        const grad = cx.createLinearGradient(x, y, x, y + wh);
        grad.addColorStop(0, brick ? '#26333f' : '#2a3a4c');
        grad.addColorStop(1, brick ? '#44586a' : '#5b7590');
        cx.fillStyle = grad;
        cx.fillRect(x, y, ww, wh);
        cx.fillStyle = 'rgba(255,255,255,0.18)';
        cx.fillRect(x, y, ww * 0.35, wh * 0.5);
        cx.fillStyle = brick ? '#d9d2c4' : '#6c7278';
        cx.fillRect(x - 3, y + wh, ww + 6, 4);
        if (rnd(c, r) > 0.62) {
          ex.fillStyle = rnd(r, c) > 0.5 ? '#ffd98a' : '#fff1c9';
          ex.fillRect(x, y, ww, wh);
        }
      }
    }
  }
  const map = makeTexture(cc, true, true);
  const emissive = makeTexture(ec, true, true);
  const out = { map, emissive };
  cache.set(key, out);
  return out;
}

/* ------------------------------------------------------------------------------------- signs + decals */

export function warningSignTexture(direction: 'left' | 'right'): THREE.CanvasTexture {
  const key = `sign:${direction}`;
  const hit = cache.get(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(-82, -82, 164, 164);
  ctx.strokeStyle = '#101010';
  ctx.lineWidth = 8;
  ctx.strokeRect(-76, -76, 152, 152);
  ctx.rotate(-Math.PI / 4);
  const s = direction === 'left' ? -1 : 1;
  ctx.strokeStyle = '#101010';
  ctx.fillStyle = '#101010';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 6, 52);
  ctx.lineTo(-s * 6, 8);
  ctx.quadraticCurveTo(-s * 6, -26, s * 30, -26);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s * 52, -26);
  ctx.lineTo(s * 20, -50);
  ctx.lineTo(s * 20, -2);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function plateTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f3f0e6';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#1b1b1b';
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function bannerTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Painted bay markings (transparent) used as a road decal at the destination. */
export function bayTexture(reverse: boolean): THREE.CanvasTexture {
  const key = `bay:${reverse}`;
  const hit = cache.get(key) as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const col = reverse ? '#f5b50a' : '#ffffff';
  ctx.fillStyle = reverse ? 'rgba(245,158,11,0.16)' : 'rgba(34,197,94,0.14)';
  ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = col;
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 492);
  ctx.fillStyle = col;
  ctx.font = 'bold 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(reverse ? 'REVERSE' : 'DELIVERY', 128, 96);
  ctx.fillText(reverse ? 'DOCK' : 'BAY', 128, 140);
  ctx.lineWidth = 12;
  ctx.strokeStyle = col;
  for (let i = 0; i < 3; i++) {
    const cy = 250 + i * 70;
    ctx.beginPath();
    if (reverse) {
      ctx.moveTo(80, cy - 22);
      ctx.lineTo(128, cy + 14);
      ctx.lineTo(176, cy - 22);
    } else {
      ctx.moveTo(80, cy + 14);
      ctx.lineTo(128, cy - 22);
      ctx.lineTo(176, cy + 14);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export function softSprite(): THREE.CanvasTexture {
  const hit = cache.get('sprite') as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  cache.set('sprite', tex);
  return tex;
}

export function waterBump(): THREE.CanvasTexture {
  const hit = cache.get('water') as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const set = buildSet(256, 256, (u, v, _x, _y, o) => {
    const n = tfbm(u, v, 10, 4, 601);
    o.r = o.g = o.b = n;
    o.h = n;
    o.rough = 0.1;
  });
  set.bump.repeat.set(60, 60);
  cache.set('water', set.bump);
  return set.bump;
}

/**
 * Very low-contrast surface noise for vehicle paint. Used as a roughness map: it breaks up the
 * mirror-perfect clearcoat just enough that large flat panels stop reading as moulded plastic,
 * without being visible as a texture in its own right.
 */
export function paintSurface(): THREE.CanvasTexture {
  const hit = cache.get('paintsurf') as THREE.CanvasTexture | undefined;
  if (hit) return hit;
  const set = buildSet(256, 256, (u, v, x, y, o) => {
    const orangePeel = tfbm(u, v, 18, 3, 909);
    const fine = hash2(x, y, 77);
    const k = 0.78 + 0.3 * orangePeel + 0.08 * fine;
    o.r = o.g = o.b = k;
    o.h = orangePeel;
    o.rough = k;
  });
  set.rough.wrapS = THREE.RepeatWrapping;
  set.rough.wrapT = THREE.RepeatWrapping;
  set.rough.repeat.set(3, 3);
  cache.set('paintsurf', set.rough);
  return set.rough;
}
