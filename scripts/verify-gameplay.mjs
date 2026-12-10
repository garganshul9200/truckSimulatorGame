// Headless sanity check for the driving model and all 40 generated roads.
//   node scripts/verify-gameplay.mjs
// - builds every level's road (no WebGL needed) and reports length, max grade, tightest bend, cliffs/guardrails/walls
// - prints 0-30 / 0-50 km/h times and stopping distances for each truck using the engine's drivetrain constants
import { buildSync } from 'esbuild';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const entry = `
export { generateRoute, classifyEdges, mulberry32 } from './src/engine/WorldBuilder.ts';
export { LEVELS } from './src/data/levels.ts';
export { getEffectiveTruckStats } from './src/data/trucks.ts';
`;
const out = buildSync({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false });
const file = path.join(root, 'scripts', '.tmp-verify.mjs');
writeFileSync(file, out.outputFiles[0].text);
const m = await import(pathToFileURL(file).href);
rmSync(file);

let bad = 0;
const rows = [];
for (const lv of m.LEVELS) {
  const s = m.generateRoute(lv, m.mulberry32(lv.routeSeed * 9301 + 49297));
  m.classifyEdges(lv, s);
  let maxGrade = 0;
  let nan = false;
  let maxCurv = 0;
  let cliff = 0;
  let guard = 0;
  let wall = 0;
  for (let i = 1; i < s.length; i++) {
    const ds = Math.hypot(s[i].point.x - s[i - 1].point.x, s[i].point.z - s[i - 1].point.z);
    maxGrade = Math.max(maxGrade, Math.abs(s[i].point.y - s[i - 1].point.y) / Math.max(ds, 0.01));
    if (!Number.isFinite(s[i].point.x + s[i].point.y + s[i].point.z)) nan = true;
    maxCurv = Math.max(maxCurv, s[i].curvature);
    for (const e of [s[i].leftEdge, s[i].rightEdge]) {
      if (e === 'cliff') cliff++;
      if (e === 'guard') guard++;
      if (e === 'wall') wall++;
    }
  }
  const len = s[s.length - 1].dist;
  if (nan || maxGrade > 0.2) bad++;
  rows.push(
    `L${String(lv.id).padStart(2)} ${lv.terrain.padEnd(8)} road ${String(Math.round(len)).padStart(4)} m | max grade ${(maxGrade * 100).toFixed(1).padStart(4)}% | tightest bend r=${(1 / Math.max(maxCurv, 1e-4)).toFixed(0).padStart(4)} m | cliff ${String(cliff).padStart(3)} guard ${String(guard).padStart(3)} wall ${String(wall).padStart(3)}${nan ? '  NaN!' : ''}`
  );
}
console.log(rows.join('\n'));
console.log(bad === 0 ? '\nALL ROUTES VALID\n' : `\n${bad} BAD ROUTES\n`);

const G = 9.81;
const LAUNCH = { small_delivery: 1.9, medium_transport: 1.35, heavy_cargo: 1.0 };
const upg = { engine: 1, brakes: 1, tyres: 1, suspension: 1, fuel: 1 };
for (const id of ['small_delivery', 'medium_transport', 'heavy_cargo']) {
  const st = m.getEffectiveTruckStats(id, upg, {});
  for (const cargo of [2, 12, 24]) {
    const mass = st.massKg + cargo * 1000;
    const pEff = st.powerKw * 1000 * 0.82;
    const aLimit = LAUNCH[id] * Math.min(1.2, Math.max(0.6, Math.pow(8500 / mass, 0.25)));
    const maxV = st.maxSpeedKmh / 3.6;
    let v = 0;
    let t = 0;
    const res = {};
    while (t < 180 && v < maxV * 0.97) {
      const aE = Math.min(pEff / (Math.max(v, 1) * mass), 0.3 * G, aLimit);
      const thr = Math.min(1, t / 0.87); // pedal ramp
      const lim = Math.min(1, Math.max(0, (maxV - v) / (0.12 * maxV)));
      const dec = 0.015 * G + (0.5 * 1.2 * 0.75 * 2.4 * 6 * 0.35 * v * v) / mass;
      v += (aE * thr * lim - dec) * 0.02;
      t += 0.02;
      for (const k of [30, 50]) if (!res[k] && v * 3.6 >= k) res[k] = t.toFixed(1);
    }
    const maxBrake = (3.8 + (st.braking / 100) * 3.4) * Math.pow(8500 / mass, 0.28);
    const v0 = 50 / 3.6;
    console.log(
      `${id.padEnd(17)} ${String(cargo).padStart(2)} t cargo | ${String(Math.round(mass)).padStart(5)} kg ${String(Math.round(st.powerKw)).padStart(3)} kW top ${st.maxSpeedKmh} km/h | 0-30: ${String(res[30] ?? '-').padStart(5)} s  0-50: ${String(res[50] ?? 'never').padStart(5)} s | brake ${maxBrake.toFixed(1)} m/s2, 50->0 in ${((v0 * v0) / (2 * maxBrake)).toFixed(0)} m`
    );
  }
}
