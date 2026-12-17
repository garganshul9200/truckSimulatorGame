import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from './Textures';

/* -------------------------------------------------------------------------------------------------
 * Foliage system.
 *
 * Trees are built the way real-time games build them: a cheap solid core for silhouette plus
 * alpha-cut "cards" carrying a painted leaf / needle texture. Everything shares ONE atlas and
 * therefore ONE material, so a whole forest still renders in a couple of draw calls through
 * InstancedMesh.
 *
 * Canopy normals are re-pointed outwards from the centre of the crown instead of straight off the
 * card, which is what stops flat quads from reading as flat quads under a moving sun.
 * ------------------------------------------------------------------------------------------------- */

export type UVRect = readonly [number, number, number, number]; // u0, v0, u1, v1

export const ATLAS: Record<'leaf' | 'needle' | 'bark' | 'grass' | 'shrub' | 'dry' | 'solid', UVRect> = {
  leaf: [0.0, 0.5, 0.5, 1.0],
  needle: [0.5, 0.5, 1.0, 1.0],
  bark: [0.0, 0.0, 0.5, 0.5],
  grass: [0.5, 0.0, 0.75, 0.25],
  shrub: [0.5, 0.25, 0.75, 0.5],
  dry: [0.75, 0.0, 1.0, 0.25],
  solid: [0.75, 0.25, 1.0, 0.5],
};

const ATLAS_PX = 1024;
let atlasTex: THREE.CanvasTexture | null = null;

/* ------------------------------------------------------------------------------------ atlas paint */

/** Canvas rect (y grows downwards) for an atlas UV rect. */
function px(rect: UVRect): { x: number; y: number; w: number; h: number } {
  const [u0, v0, u1, v1] = rect;
  return {
    x: u0 * ATLAS_PX,
    y: (1 - v1) * ATLAS_PX,
    w: (u1 - u0) * ATLAS_PX,
    h: (v1 - v0) * ATLAS_PX,
  };
}

const leafGreen = (n: number, m: number): string => {
  const hue = 82 + n * 46;
  const sat = 30 + m * 32;
  const lig = 15 + m * 26;
  return `hsl(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${lig.toFixed(0)}%)`;
};

/** One leaf: a pointed ellipse with a midrib, drawn at the current transform. */
function leafShape(ctx: CanvasRenderingContext2D, len: number, wide: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.5);
  ctx.bezierCurveTo(wide, -len * 0.18, wide, len * 0.28, 0, len * 0.5);
  ctx.bezierCurveTo(-wide, len * 0.28, -wide, -len * 0.18, 0, -len * 0.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = Math.max(0.6, len * 0.035);
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.42);
  ctx.lineTo(0, len * 0.44);
  ctx.stroke();
}

/** A broadleaf cluster: many small leaves massed into an irregular, gappy blob. */
function paintLeafCluster(ctx: CanvasRenderingContext2D, rect: UVRect, seed: number): void {
  const { x, y, w, h } = px(rect);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const R = Math.min(w, h) * 0.46;
  // back layer (dark, in shadow) then front layer (lit) so the card has internal depth
  for (let pass = 0; pass < 2; pass++) {
    const count = pass === 0 ? 260 : 320;
    for (let i = 0; i < count; i++) {
      const a = hash2(i, pass * 3 + 1, seed) * Math.PI * 2;
      const rr = Math.sqrt(hash2(i, pass * 7 + 2, seed)) * R;
      // irregular silhouette: pull the rim in and out so it never reads as a disc
      const wobble = 0.74 + 0.3 * Math.sin(a * 3.1 + seed) + 0.16 * Math.sin(a * 7.7 - seed * 2);
      if (rr > R * wobble) continue;
      const lx = cx + Math.cos(a) * rr;
      const ly = cy + Math.sin(a) * rr * 0.92;
      const n = hash2(i, pass * 11 + 5, seed);
      const m = pass === 0 ? hash2(i, 31, seed) * 0.42 : 0.38 + hash2(i, 37, seed) * 0.62;
      const len = (pass === 0 ? 34 : 29) * (0.7 + n * 0.8);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(hash2(i, pass * 13 + 9, seed) * Math.PI * 2);
      leafShape(ctx, len, len * 0.34, leafGreen(n, m));
      ctx.restore();
    }
  }
}

/** A conifer spray: a woody stem with needle fans along it, tapering to the tip. */
function paintNeedleSpray(ctx: CanvasRenderingContext2D, rect: UVRect, seed: number): void {
  const { x, y, w, h } = px(rect);
  // stem runs from the bottom edge (attached to trunk) to the top edge (tip)
  const x0 = x + w / 2;
  const y0 = y + h * 0.99;
  const y1 = y + h * 0.04;
  ctx.strokeStyle = '#4a3a24';
  ctx.lineWidth = w * 0.022;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0, y1);
  ctx.stroke();

  const rows = 34;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const sy = y0 + (y1 - y0) * t;
    const spread = (1 - t * 0.86) * w * 0.47; // wide at the base, narrow at the tip
    for (const side of [-1, 1]) {
      // a small branch off the main stem
      const bl = spread * (0.72 + hash2(i, side + 3, seed) * 0.42);
      const droop = h * 0.055 * (0.5 + hash2(i, side + 11, seed));
      const bx = x0 + side * bl;
      const by = sy + droop;
      ctx.strokeStyle = '#473620';
      ctx.lineWidth = w * 0.012;
      ctx.beginPath();
      ctx.moveTo(x0, sy);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // needles along that branch
      const needles = 16;
      for (let k = 1; k <= needles; k++) {
        const kt = k / needles;
        const nx = x0 + (bx - x0) * kt;
        const ny = sy + (by - sy) * kt;
        const n = hash2(i * 31 + k, side, seed);
        const len = w * 0.055 * (0.55 + n * 0.75) * (1 - t * 0.45);
        for (const d of [-1, 1]) {
          const ang = side * (0.5 + n * 0.5) + d * (0.55 + n * 0.4);
          ctx.strokeStyle = `hsl(${(96 + n * 36).toFixed(0)}, ${(34 + n * 26).toFixed(0)}%, ${(13 + n * 20).toFixed(0)}%)`;
          ctx.lineWidth = w * 0.0075;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.sin(ang) * len, ny - Math.cos(ang) * len * 0.75);
          ctx.stroke();
        }
      }
    }
  }
}

/** Upright blades for ground tufts. */
function paintGrass(ctx: CanvasRenderingContext2D, rect: UVRect, seed: number, dry: boolean): void {
  const { x, y, w, h } = px(rect);
  const base = y + h;
  for (let i = 0; i < 90; i++) {
    const n = hash2(i, 2, seed);
    const m = hash2(i, 5, seed);
    const bx = x + w * (0.04 + n * 0.92);
    const bh = h * (0.34 + m * 0.62);
    const lean = (hash2(i, 9, seed) - 0.5) * w * 0.3;
    const wdt = w * (0.012 + m * 0.016);
    ctx.fillStyle = dry
      ? `hsl(${(38 + n * 16).toFixed(0)}, ${(20 + m * 18).toFixed(0)}%, ${(22 + m * 20).toFixed(0)}%)`
      : `hsl(${(84 + n * 38).toFixed(0)}, ${(22 + m * 20).toFixed(0)}%, ${(19 + m * 22).toFixed(0)}%)`;
    ctx.beginPath();
    ctx.moveTo(bx - wdt, base);
    ctx.quadraticCurveTo(bx - wdt * 0.5 + lean * 0.4, base - bh * 0.6, bx + lean, base - bh);
    ctx.quadraticCurveTo(bx + wdt * 0.6 + lean * 0.4, base - bh * 0.55, bx + wdt, base);
    ctx.closePath();
    ctx.fill();
  }
}

/** Dense low shrub leaves. */
function paintShrub(ctx: CanvasRenderingContext2D, rect: UVRect, seed: number): void {
  const { x, y, w, h } = px(rect);
  const base = y + h;
  for (let i = 0; i < 150; i++) {
    const n = hash2(i, 3, seed);
    const m = hash2(i, 8, seed);
    const a = hash2(i, 17, seed) * Math.PI * 2;
    const rr = Math.sqrt(hash2(i, 23, seed));
    const lx = x + w * 0.5 + Math.cos(a) * rr * w * 0.46;
    const ly = base - h * (0.08 + rr * 0.0) - Math.abs(Math.sin(a)) * rr * h * 0.72 - h * 0.06;
    if (ly < y) continue;
    const len = h * 0.16 * (0.6 + n * 0.8);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate((hash2(i, 29, seed) - 0.5) * 2.2);
    leafShape(ctx, len, len * 0.42, leafGreen(n, 0.25 + m * 0.6));
    ctx.restore();
  }
}

/** Vertical bark: fibrous streaks with deep cracks. Fully opaque. */
function paintBark(ctx: CanvasRenderingContext2D, rect: UVRect, seed: number): void {
  const { x, y, w, h } = px(rect);
  ctx.fillStyle = '#4a3724';
  ctx.fillRect(x, y, w, h);
  for (let i = 0; i < 260; i++) {
    const n = hash2(i, 2, seed);
    const m = hash2(i, 6, seed);
    const sx = x + n * w;
    const sw = w * (0.004 + m * 0.03);
    const l = (0.2 + m * 0.8) * h;
    const sy = y + hash2(i, 12, seed) * h;
    const shade = 0.5 + m * 0.75;
    ctx.fillStyle = `rgb(${Math.round(74 * shade)}, ${Math.round(55 * shade)}, ${Math.round(36 * shade)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + (n - 0.5) * w * 0.04, sy + l * 0.5, sx + (m - 0.5) * w * 0.05, sy + l);
    ctx.lineWidth = sw;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.stroke();
  }
  // a few deep vertical cracks for relief
  for (let i = 0; i < 26; i++) {
    const n = hash2(i, 77, seed);
    ctx.strokeStyle = 'rgba(16,10,5,0.75)';
    ctx.lineWidth = w * (0.006 + n * 0.012);
    ctx.beginPath();
    const sx = x + n * w;
    ctx.moveTo(sx, y);
    ctx.quadraticCurveTo(sx + (hash2(i, 81, seed) - 0.5) * w * 0.07, y + h * 0.5, sx + (hash2(i, 83, seed) - 0.5) * w * 0.09, y + h);
    ctx.stroke();
  }
}

/** The shared foliage atlas: leaves, needles, bark, grass, shrub and one opaque white patch. */
export function foliageAtlas(): THREE.CanvasTexture {
  if (atlasTex) return atlasTex;
  const c = document.createElement('canvas');
  c.width = ATLAS_PX;
  c.height = ATLAS_PX;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, ATLAS_PX, ATLAS_PX);

  paintLeafCluster(ctx, ATLAS.leaf, 17);
  paintNeedleSpray(ctx, ATLAS.needle, 31);
  paintBark(ctx, ATLAS.bark, 7);
  paintGrass(ctx, ATLAS.grass, 51, false);
  paintGrass(ctx, ATLAS.dry, 67, true);
  paintShrub(ctx, ATLAS.shrub, 83);

  // opaque white: solid geometry (tree cores, snow caps) samples the middle of this block and is
  // tinted entirely by its vertex colours.
  const s = px(ATLAS.solid);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(s.x, s.y, s.w, s.h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  atlasTex = tex;
  return tex;
}

/** Shared wind clock. Driven once per frame by the world update; the sway itself costs no CPU. */
export const windUniforms = {
  uWindTime: { value: 0 },
  uWindAmp: { value: 1 },
};

/**
 * One material for every plant in the world. Alpha-cut, so it still writes depth and casts shadows.
 *
 * The vertex shader bends each plant by its height above its own base, phase-shifted by where the
 * instance stands, so a forest never moves in lockstep. Entirely GPU-side.
 */
export function foliageMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: foliageAtlas(),
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWindAmp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 wOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 wOrigin = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
          #endif
          float phase = wOrigin.x * 0.31 + wOrigin.z * 0.24;
          float h = max(transformed.y, 0.0);
          float gust = 0.72 + 0.28 * sin(uWindTime * 0.37 + phase * 0.5);
          float amp = uWindAmp * gust * h * 0.022;
          transformed.x += sin(uWindTime * 1.5 + phase) * amp;
          transformed.z += sin(uWindTime * 1.17 + phase * 1.6 + 1.3) * amp * 0.8;
        }`
      );
  };
  return mat;
}

/* -------------------------------------------------------------------------------- geometry helpers */

const _c = new THREE.Color();

/** Write vertex colours without destroying UVs (unlike the opaque-prop helper). */
function paint(
  geo: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => THREE.Color
): THREE.BufferGeometry {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const col = fn(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i));
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Remap a geometry's UVs into an atlas rect (optionally mirrored for variety). */
function setUV(geo: THREE.BufferGeometry, rect: UVRect, flipU = false): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = rect;
  const uv = geo.getAttribute('uv');
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) {
    const u = flipU ? 1 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, u0 + u * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geo;
}

/** Collapse every UV onto the middle of the opaque white patch (for solid, vertex-coloured parts). */
function solidUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = ATLAS.solid;
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  const count = geo.getAttribute('position').count;
  const arr = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    arr[i * 2] = cu;
    arr[i * 2 + 1] = cv;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  return geo;
}

/**
 * Re-point normals away from `centre`, blended with the card's own normal. Flat cards then shade
 * like one rounded mass instead of a stack of billboards.
 */
function domeNormals(geo: THREE.BufferGeometry, centre: THREE.Vector3, blend = 0.82): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i) - centre.x, pos.getY(i) - centre.y, pos.getZ(i) - centre.z);
    if (v.lengthSq() < 1e-6) v.set(0, 1, 0);
    v.normalize();
    const nx = nor.getX(i) * (1 - blend) + v.x * blend;
    const ny = nor.getY(i) * (1 - blend) + v.y * blend;
    const nz = nor.getZ(i) * (1 - blend) + v.z * blend;
    const len = Math.hypot(nx, ny, nz) || 1;
    nor.setXYZ(i, nx / len, ny / len, nz / len);
  }
  nor.needsUpdate = true;
  return geo;
}

/** A textured quad standing in the XY plane, centred on the origin. */
function card(w: number, h: number, rect: UVRect, flipU = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 1, 1);
  setUV(g, rect, flipU);
  return g;
}

/** A trunk or branch: tapered cylinder wearing the bark patch. */
function woodGeo(rBottom: number, rTop: number, height: number, seg: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, height, seg, 1, true);
  setUV(g, ATLAS.bark);
  return paint(g, (_x, y) => {
    const k = 0.72 + 0.46 * hash2(Math.round(y * 6), seed, seed);
    return _c.setRGB(k, k * 0.98, k * 0.95);
  });
}

/* ----------------------------------------------------------------------------------------- trees */

/**
 * Conifer: a slim solid core for silhouette and shadow, wrapped in drooping needle sprays.
 * Overall size matches the old low-poly pine so collision radii stay valid.
 */
export type FoliageDetail = 'low' | 'medium' | 'high';

export function makePineGeometry(seed: number, snow: boolean, detail: FoliageDetail = 'high'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const H = 7.4;

  const trunk = woodGeo(0.21, 0.08, 2.9, 7, seed);
  trunk.translate(0, 1.45, 0);
  parts.push(trunk);

  // solid inner cone: keeps a dense centre so you never see daylight through the trunk
  const coreH = H - 1.5;
  const core = new THREE.ConeGeometry(1.42, coreH, 9, 1);
  solidUV(core);
  core.translate(0, 1.5 + coreH / 2, 0);
  parts.push(
    paint(core, (x, y, z, _nx, ny) => {
      const n = hash2(Math.round(x * 3), Math.round(z * 3), seed);
      const t = (y - 1.5) / coreH;
      _c.setHSL(0.3 - n * 0.02, 0.4 + n * 0.1, 0.16 + t * 0.07 + n * 0.03);
      if (snow && ny > 0.1) _c.lerp(new THREE.Color(0xeef4fb), 0.55);
      return _c;
    })
  );

  // needle sprays, widest at the bottom
  const layers = detail === 'low' ? 4 : detail === 'medium' ? 5 : 6;
  const centre = new THREE.Vector3(0, H * 0.52, 0);
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const r = 2.25 - t * 1.62;
    const y = 1.55 + t * (H - 2.5);
    const perLayer = detail === 'low' ? 3 : i < 2 ? 5 : 4;
    for (let k = 0; k < perLayer; k++) {
      const n = hash2(i * 17 + k, seed, seed + 3);
      const ang = (k / perLayer) * Math.PI * 2 + i * 1.1 + n * 0.5;
      const w = r * (1.5 + n * 0.45);
      const h = r * (1.18 + n * 0.3);
      const g = card(w, h, ATLAS.needle, n > 0.5);
      // lie it flat, then droop the tip
      g.rotateX(-Math.PI / 2 + (0.3 + n * 0.22));
      g.translate(0, y, -h * 0.46);
      g.rotateY(ang);
      paint(g, (x, py, z, _nx, ny) => {
        // ambient occlusion by hand: tips and crown catch light, the inside of the tree stays dim
        const d = Math.min(1, Math.hypot(x, z) / Math.max(r, 0.001));
        const nn = hash2(i * 7 + k, Math.round(x * 2), seed);
        const k2 = (0.72 + 0.42 * d + ((py - 1.5) / H) * 0.34) * (0.88 + nn * 0.26);
        _c.setRGB(k2 * 0.94, k2 * 1.04, k2 * 0.82);
        if (snow && ny > 0) _c.lerp(new THREE.Color(0xdde8f6), 0.5 * Math.min(1, d + 0.3));
        return _c;
      });
      domeNormals(g, centre, 0.55);
      parts.push(g);
    }
  }
  return mergeGeometries(parts, false)!;
}

/** Broadleaf: trunk, a few real branches, and a cloud of leaf cards shaded as one crown. */
export function makeBroadleafGeometry(seed: number, detail: FoliageDetail = 'high'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crownY = 4.05;
  const crownR = 2.2;
  const centre = new THREE.Vector3(0, crownY, 0);

  const trunk = woodGeo(0.34, 0.2, 3.4, 8, seed);
  trunk.translate(0, 1.7, 0);
  parts.push(trunk);

  for (let b = 0; b < 4; b++) {
    const n = hash2(b, seed, seed + 1);
    const ang = (b / 4) * Math.PI * 2 + n;
    const len = 1.5 + n * 0.8;
    const g = woodGeo(0.12, 0.05, len, 5, seed + b);
    g.translate(0, len / 2, 0);
    g.rotateZ(0.6 + n * 0.3);
    g.rotateY(ang);
    g.translate(0, 3.1, 0);
    parts.push(g);
  }

  // leaf cloud: cards scattered through the crown volume at free orientations
  const cards = detail === 'low' ? 10 : detail === 'medium' ? 16 : 22;
  for (let i = 0; i < cards; i++) {
    const n = hash2(i, seed, seed + 5);
    const m = hash2(i, seed + 9, seed + 2);
    const o = hash2(i, seed + 13, seed + 4);
    const a = n * Math.PI * 2;
    const rr = Math.pow(m, 0.55) * crownR * 0.72;
    const px2 = Math.cos(a) * rr;
    const pz = Math.sin(a) * rr * 0.95;
    const py = crownY + (o - 0.5) * crownR * 1.25;
    const size = crownR * (1.0 + n * 0.6);
    const g = card(size * 1.15, size, ATLAS.leaf, m > 0.5);
    g.rotateZ((n - 0.5) * 1.1);
    g.rotateX((m - 0.5) * 1.5);
    g.rotateY(a + (o - 0.5) * 1.2);
    g.translate(px2, py, pz);
    paint(g, (x, y, z) => {
      // light pools at the top and outside of a real crown, shadow gathers underneath
      const dy = (y - crownY) / crownR;
      const d = Math.min(1.1, Math.hypot(x, z) / crownR);
      const nn = hash2(i, Math.round(x * 2) + Math.round(z * 2), seed);
      const k2 = (0.74 + 0.3 * dy + 0.26 * d) * (0.9 + nn * 0.3);
      _c.setRGB(k2 * (1 + nn * 0.08), k2 * 1.03, k2 * (0.84 - nn * 0.06));
      return _c;
    });
    domeNormals(g, centre, 0.85);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/** Low shrub: a handful of crossed leaf cards. */
export function makeBushGeometry(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const centre = new THREE.Vector3(0, 0.42, 0);
  for (let i = 0; i < 5; i++) {
    const n = hash2(i, seed, seed + 2);
    const m = hash2(i, seed + 7, seed + 3);
    const g = card(1.35 + n * 0.5, 0.95 + m * 0.4, ATLAS.shrub, n > 0.5);
    g.translate(0, (0.95 + m * 0.4) * 0.42, 0);
    g.rotateY((i / 5) * Math.PI * 2 + n * 0.6);
    g.translate((n - 0.5) * 0.4, 0, (m - 0.5) * 0.4);
    paint(g, (x, y, z) => {
      const nn = hash2(i, Math.round(x * 3) + Math.round(z * 3), seed);
      const k2 = (0.7 + y * 0.42 + nn * 0.22);
      _c.setRGB(k2 * 0.98, k2 * 1.04, k2 * 0.86);
      return _c;
    });
    domeNormals(g, centre, 0.7);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/** A tuft of ground grass: three crossed blade cards. Used in dense bands along the verge. */
export function makeGrassTuftGeometry(seed: number, dry: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rect = dry ? ATLAS.dry : ATLAS.grass;
  for (let i = 0; i < 3; i++) {
    const n = hash2(i, seed, seed + 1);
    const h = 0.42 + n * 0.3;
    const g = card(0.78 + n * 0.3, h, rect, n > 0.5);
    g.translate(0, h * 0.5, 0);
    g.rotateY((i / 3) * Math.PI + n * 0.4);
    paint(g, (_x, y) => {
      const nn = hash2(i, Math.round(y * 8), seed);
      // dark at the root, lit at the tip
      const k = 0.46 + y * 0.6 + nn * 0.14;
      return _c.setRGB(k * 0.98, k, k * 0.9);
    });
    // grass should read as lit from above, not as two-sided cards
    const nor = g.getAttribute('normal');
    for (let v = 0; v < nor.count; v++) {
      const nx = nor.getX(v) * 0.25;
      const nz = nor.getZ(v) * 0.25;
      const len = Math.hypot(nx, 1, nz);
      nor.setXYZ(v, nx / len, 1 / len, nz / len);
    }
    nor.needsUpdate = true;
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}
