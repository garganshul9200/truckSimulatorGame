// Exports the web prototype's game data (levels, worlds, terrains, trucks) to the JSON
// consumed by the Unity project (Assets/Resources/Data/gamedata.json).
//
// Usage:  node scripts/export-unity-data.mjs
//
// Enum fields are exported as integers because Unity's JsonUtility serialises enums as ints.
import { buildSync } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const entry = `
export { TERRAINS } from './src/data/terrains.ts';
export { TRUCKS } from './src/data/trucks.ts';
export { LEVELS, WORLDS } from './src/data/levels.ts';
`;

const bundled = buildSync({
  stdin: { contents: entry, resolveDir: root, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});

const tmpFile = path.join(root, 'scripts', '.tmp-export.mjs');
writeFileSync(tmpFile, bundled.outputFiles[0].text);
const data = await import(pathToFileURL(tmpFile).href);
rmSync(tmpFile);

const TERRAIN_IDS = ['plains', 'mountain', 'mud', 'snow', 'city', 'desert'];
const WEATHER_IDS = ['clear', 'rain', 'snow', 'fog', 'night'];
const MISSION_IDS = [
  'delivery',
  'reverse_park',
  'precision_park',
  'fragile',
  'traffic',
  'checkpoint_haul',
  'trailer_manoeuvre',
  'multi_terrain',
];
const TRUCK_IDS = ['small_delivery', 'medium_transport', 'heavy_cargo'];

const idx = (list, value, label) => {
  const i = list.indexOf(value);
  if (i < 0) throw new Error(`Unknown ${label}: ${value}`);
  return i;
};

const terrains = TERRAIN_IDS.map((id) => {
  const t = data.TERRAINS[id];
  return {
    terrain: idx(TERRAIN_IDS, id, 'terrain'),
    name: t.name,
    shortLabel: t.shortLabel,
    description: t.description,
    grip: t.grip,
    rollingDrag: t.rollingDrag,
    brakingFactor: t.brakingFactor,
    bumpiness: t.bumpiness,
    mudSlowdown: t.mudSlowdown,
    roadColor: t.roadColor,
    roadEdgeColor: t.roadEdgeColor,
    groundColor: t.groundColor,
    groundSecondary: t.groundSecondary,
    skyTop: t.skyTop,
    skyBottom: t.skyBottom,
    fogColor: t.fogColor,
    fogDensity: t.fogDensity,
    accentColor: t.accentColor,
  };
});

const trucks = TRUCK_IDS.map((id) => {
  const t = data.TRUCKS[id];
  const s = t.baseStats;
  const c = t.defaultCustomisation;
  return {
    truckClass: idx(TRUCK_IDS, id, 'truck'),
    name: t.name,
    subtitle: t.subtitle,
    description: t.description,
    price: t.price,
    enginePower: s.enginePower,
    maxSpeed: s.maxSpeed,
    braking: s.braking,
    handling: s.handling,
    grip: s.grip,
    cargoCapacityTons: s.cargoCapacityTons,
    massKg: s.massKg,
    fuelTankLiters: s.fuelTankLiters,
    wheelbase: s.wheelbase,
    length: s.length,
    width: s.width,
    height: s.height,
    bodyColor: c.bodyColor,
    cabinColor: c.cabinColor,
    rimStyle: c.rimStyle,
    tyreStyle: c.tyreStyle,
    bumperStyle: c.bumperStyle,
    roofAccessory: c.roofAccessory,
    headlightStyle: c.headlightStyle,
    decalStyle: c.decalStyle,
  };
});

const worlds = data.WORLDS.map((w) => ({
  id: w.id,
  name: w.name,
  subtitle: w.subtitle,
  primaryTerrain: idx(TERRAIN_IDS, w.primaryTerrain, 'terrain'),
  accent: w.accent,
  levelIds: w.levelIds,
}));

const levels = data.LEVELS.map((l) => ({
  id: l.id,
  worldId: l.worldId,
  name: l.name,
  terrain: idx(TERRAIN_IDS, l.terrain, 'terrain'),
  weather: idx(WEATHER_IDS, l.weather, 'weather'),
  missionType: idx(MISSION_IDS, l.missionType, 'mission'),
  objective: l.objective,
  briefing: l.briefing,
  tips: l.tips,
  cargoName: l.cargoName,
  cargoWeightTons: l.cargoWeightTons,
  isFragile: l.isFragile,
  requireReversePark: l.requireReversePark,
  hasTrailer: l.hasTrailer,
  trafficCount: l.trafficCount,
  timeLimitSec: l.timeLimitSec ?? 0,
  parTimeSec: l.parTimeSec,
  roadWidth: l.roadWidth,
  baseRewardCoins: l.baseRewardCoins,
  checkpointCount: l.checkpointCount,
  routeSeed: l.routeSeed,
  routeLength: l.routeLength,
  elevationGain: l.elevationGain,
  elevationDrop: l.elevationDrop,
  sharpness: l.sharpness,
  narrowSectionFactor: l.narrowSectionFactor,
  bridgeAtProgress: l.bridgeAtProgress ?? -1,
  tunnelAtProgress: l.tunnelAtProgress ?? -1,
  mudZones: l.mudZones ?? [],
  iceZones: l.iceZones ?? [],
  multiTerrainSegments: (l.multiTerrainSegments ?? []).map((t) => idx(TERRAIN_IDS, t, 'terrain')),
  recommendedTruck: idx(TRUCK_IDS, l.recommendedTruck, 'truck'),
}));

if (levels.length < 40) throw new Error(`Expected at least 40 levels, found ${levels.length}`);
const ids = new Set(levels.map((l) => l.id));
for (let i = 1; i <= levels.length; i++) {
  if (!ids.has(i)) throw new Error(`Level id ${i} missing`);
}

const outDir = path.join(root, 'unity', 'TruckJourney3D', 'Assets', 'Resources', 'Data');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'gamedata.json');
writeFileSync(outFile, JSON.stringify({ worlds, terrains, trucks, levels }, null, 2));
console.log(
  `Exported ${levels.length} levels, ${worlds.length} worlds, ${terrains.length} terrains, ${trucks.length} trucks -> ${path.relative(root, outFile)}`
);
