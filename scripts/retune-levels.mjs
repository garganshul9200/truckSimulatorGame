// One-off retune of src/data/levels.ts for realistic truck speeds and tougher, longer roads.
//  - routes are 1.5x longer, par times / limits follow the slower trucks
//  - curves are tighter, every non-city road gets real climbs and descents, roads are slightly narrower
// Guarded by a marker so it only ever applies once.
import { readFileSync, writeFileSync } from 'node:fs';

const file = 'src/data/levels.ts';
const src = readFileSync(file, 'utf8');
if (src.includes('LEVELS_RETUNED_V2')) {
  console.log('levels.ts already retuned - nothing to do');
  process.exit(0);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (block, field) => {
  const m = block.match(new RegExp(`${field}: ([\\d.]+)`));
  return m ? parseFloat(m[1]) : null;
};
const setNum = (block, field, value) =>
  block.replace(new RegExp(`${field}: [\\d.]+`), `${field}: ${value}`);

const startIdx = src.indexOf('export const LEVELS');
const head = src.slice(0, startIdx);
const body = src.slice(startIdx);
const blocks = body.split(/(?=\n  \{\n    id: \d+,)/);

let count = 0;
const out = blocks.map((b) => {
  if (!/\n    id: \d+,/.test(b)) return b;
  count++;
  const terrain = (b.match(/terrain: '(\w+)'/) || [])[1];
  const city = terrain === 'city';

  const len = Math.round((num(b, 'routeLength') * 1.5) / 10) * 10;
  const gain0 = num(b, 'elevationGain');
  const drop0 = num(b, 'elevationDrop');
  const gain = Math.max(Math.round(gain0 * 1.5), city ? (len > 350 ? 5 : 0) : Math.round(len * 0.035));
  const drop = Math.max(Math.round(drop0 * 1.5), city ? (len > 350 ? 4 : 0) : Math.round(len * 0.02));
  const sharp = clamp(0.28 + num(b, 'sharpness') * 0.7, 0.3, 0.9).toFixed(2);
  const width = Math.max(6.8, Math.round(num(b, 'roadWidth') * 0.9 * 10) / 10);
  const narrow = Math.min(0.7, +(num(b, 'narrowSectionFactor') + (city ? 0.05 : 0.1)).toFixed(2));
  const par = Math.round(num(b, 'parTimeSec') * 1.75);
  const reward = Math.round((num(b, 'baseRewardCoins') * 1.15) / 10) * 10;

  b = setNum(b, 'routeLength', len);
  b = setNum(b, 'elevationGain', gain);
  b = setNum(b, 'elevationDrop', drop);
  b = setNum(b, 'sharpness', sharp);
  b = setNum(b, 'roadWidth', width);
  b = setNum(b, 'narrowSectionFactor', narrow);
  b = setNum(b, 'parTimeSec', par);
  b = setNum(b, 'baseRewardCoins', reward);
  const limit = b.match(/timeLimitSec: (\d+)/);
  if (limit) b = b.replace(/timeLimitSec: \d+/, `timeLimitSec: ${Math.round(parseInt(limit[1], 10) * 1.8)}`);
  return b;
});

writeFileSync(file, `// LEVELS_RETUNED_V2 (realistic speeds, longer + tougher roads)\n${head}${out.join('')}`);
console.log(`Retuned ${count} levels`);
