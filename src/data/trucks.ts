import {
  BumperStyle,
  DecalStyle,
  HeadlightStyle,
  RimStyle,
  RoofAccessory,
  TruckClassId,
  TruckConfig,
  TruckCustomisation,
  TruckModel,
  TruckUpgrades,
  TyreStyle,
  Difficulty,
} from './types';

export const TRUCKS: Record<TruckClassId, TruckConfig> = {
  small_delivery: {
    id: 'small_delivery',
    name: 'Compact Express 350',
    subtitle: 'Small Delivery Truck',
    description:
      'Nimble urban box van with crisp steering, brisk acceleration, and tight turning radius. Ideal for city streets, warehouse bays, and reverse parking.',
    price: 0,
    model: 'small',
    baseStats: {
      enginePower: 66,
      maxSpeed: 76,
      braking: 80,
      handling: 90,
      grip: 74,
      cargoCapacityTons: 4,
      massKg: 4200,
      fuelTankLiters: 110,
      wheelbase: 3.4,
      length: 5.6,
      width: 2.2,
      height: 2.8,
    },
    defaultCustomisation: {
      bodyColor: '#f1f5f9',
      cabinColor: '#e11d48',
      rimStyle: 'standard',
      tyreStyle: 'highway',
      bumperStyle: 'stock',
      roofAccessory: 'none',
      headlightStyle: 'halogen',
      decalStyle: 'none',
    },
  },
  medium_transport: {
    id: 'medium_transport',
    name: 'Alpine Hauler 620',
    subtitle: 'Medium Transport Truck',
    description:
      'Balanced 4x2 flatbed and cargo rig engineered for regional freight, winding mountain grades, and rural country hauls.',
    price: 1800,
    model: 'medium',
    baseStats: {
      enginePower: 78,
      maxSpeed: 66,
      braking: 72,
      handling: 74,
      grip: 80,
      cargoCapacityTons: 12,
      massKg: 8800,
      fuelTankLiters: 185,
      wheelbase: 4.3,
      length: 7.2,
      width: 2.45,
      height: 3.2,
    },
    defaultCustomisation: {
      bodyColor: '#334155',
      cabinColor: '#f59e0b',
      rimStyle: 'alloy',
      tyreStyle: 'all_terrain',
      bumperStyle: 'bullbar',
      roofAccessory: 'beacon',
      headlightStyle: 'led_white',
      decalStyle: 'mountain_crest',
    },
  },
  heavy_cargo: {
    id: 'heavy_cargo',
    name: 'Titan 6x6 Kodiak',
    subtitle: 'Heavy Cargo Truck',
    description:
      'Six-wheel-drive heavy logistics beast with immense torque, high cargo capacity, and unstoppable off-road presence for deep mud, snowstorms, and extreme climbs.',
    price: 4500,
    model: 'heavy',
    baseStats: {
      enginePower: 92,
      maxSpeed: 58,
      braking: 64,
      handling: 58,
      grip: 88,
      cargoCapacityTons: 26,
      massKg: 15400,
      fuelTankLiters: 290,
      wheelbase: 5.1,
      length: 8.6,
      width: 2.65,
      height: 3.65,
    },
    defaultCustomisation: {
      bodyColor: '#1e293b',
      cabinColor: '#0284c7',
      rimStyle: 'heavy_duty',
      tyreStyle: 'mud_claw',
      bumperStyle: 'heavy_steel',
      roofAccessory: 'lightbar',
      headlightStyle: 'xenon_blue',
      decalStyle: 'hazard_chevron',
    },
  },
  city_sprinter: {
    id: 'city_sprinter',
    name: 'Metro Sprint 450',
    subtitle: 'Sport Delivery Truck',
    description:
      'Turbo-charged city van with the quickest launch in the fleet. Fast and agile, but light: it slides on mud and ice and takes hits badly.',
    price: 3200,
    model: 'small',
    unlockLevel: 6,
    baseStats: {
      enginePower: 82,
      maxSpeed: 84,
      braking: 84,
      handling: 94,
      grip: 68,
      cargoCapacityTons: 4,
      massKg: 4000,
      fuelTankLiters: 105,
      wheelbase: 3.4,
      length: 5.6,
      width: 2.2,
      height: 2.8,
    },
    defaultCustomisation: {
      bodyColor: '#0f172a',
      cabinColor: '#facc15',
      rimStyle: 'alloy',
      tyreStyle: 'highway',
      bumperStyle: 'stock',
      roofAccessory: 'none',
      headlightStyle: 'led_white',
      decalStyle: 'racing_stripe',
    },
  },
  ridge_runner: {
    id: 'ridge_runner',
    name: 'Ridge Runner 4x4',
    subtitle: 'All-Terrain Transport',
    description:
      'Raised all-wheel-drive hauler built for mud, snow and steep passes. Superb grip and stability, but slower on open road.',
    price: 5400,
    model: 'medium',
    unlockLevel: 14,
    baseStats: {
      enginePower: 86,
      maxSpeed: 64,
      braking: 78,
      handling: 76,
      grip: 94,
      cargoCapacityTons: 14,
      massKg: 9300,
      fuelTankLiters: 210,
      wheelbase: 4.3,
      length: 7.2,
      width: 2.45,
      height: 3.3,
    },
    defaultCustomisation: {
      bodyColor: '#3f6212',
      cabinColor: '#ea580c',
      rimStyle: 'heavy_duty',
      tyreStyle: 'mud_claw',
      bumperStyle: 'heavy_steel',
      roofAccessory: 'roof_rack',
      headlightStyle: 'amber_fog',
      decalStyle: 'desert_camo',
    },
  },
  road_king: {
    id: 'road_king',
    name: 'Road King V8',
    subtitle: 'Flagship Heavy Hauler',
    description:
      'The most powerful rig on the road. Massive torque hauls any load up any grade, with heavy armour that shrugs off scrapes.',
    price: 9800,
    model: 'heavy',
    unlockLevel: 24,
    baseStats: {
      enginePower: 104,
      maxSpeed: 62,
      braking: 80,
      handling: 62,
      grip: 90,
      cargoCapacityTons: 30,
      massKg: 16200,
      fuelTankLiters: 320,
      wheelbase: 5.1,
      length: 8.6,
      width: 2.65,
      height: 3.65,
    },
    defaultCustomisation: {
      bodyColor: '#7f1d1d',
      cabinColor: '#0f172a',
      rimStyle: 'chrome_deep',
      tyreStyle: 'all_terrain',
      bumperStyle: 'chrome_guard',
      roofAccessory: 'air_horns',
      headlightStyle: 'xenon_blue',
      decalStyle: 'flame_rider',
    },
  },
};

export const TRUCK_LIST: TruckConfig[] = [
  TRUCKS.small_delivery,
  TRUCKS.medium_transport,
  TRUCKS.heavy_cargo,
  TRUCKS.city_sprinter,
  TRUCKS.ridge_runner,
  TRUCKS.road_king,
];

export const TRUCK_IDS: TruckClassId[] = TRUCK_LIST.map((t) => t.id);

/** Base 3D model / physics class for a truck id. */
export function truckModelOf(id: TruckClassId): TruckModel {
  return (TRUCKS[id] ?? TRUCKS.small_delivery).model;
}


export interface CustomOption<T extends string = string> {
  value: T;
  label: string;
  price: number;
  swatch?: string;
  description?: string;
  /** If set, the item is unlocked by watching this many rewarded ads instead of paying coins */
  adsToUnlock?: number;
  /** Tag shown on the card (e.g. NEW, PREMIUM) */
  tag?: string;
}

export const BODY_COLORS: CustomOption[] = [
  { value: '#f1f5f9', label: 'Arctic White', price: 0, swatch: '#f1f5f9' },
  { value: '#334155', label: 'Gunmetal Slate', price: 0, swatch: '#334155' },
  { value: '#1e293b', label: 'Obsidian Steel', price: 0, swatch: '#1e293b' },
  { value: '#dc2626', label: 'Crimson Freight', price: 250, swatch: '#dc2626' },
  { value: '#f59e0b', label: 'Safety Amber', price: 250, swatch: '#f59e0b' },
  { value: '#0284c7', label: 'Pacific Blue', price: 300, swatch: '#0284c7' },
  { value: '#15803d', label: 'Forest Ranger', price: 300, swatch: '#15803d' },
  { value: '#7c3aed', label: 'Royal Violet', price: 450, swatch: '#7c3aed' },
  { value: '#d97706', label: 'Desert Ochre', price: 350, swatch: '#d97706' },
  { value: '#14b8a6', label: 'Glacier Teal', price: 400, swatch: '#14b8a6' },
  { value: '#facc15', label: 'Taxi Yellow', price: 350, swatch: '#facc15', tag: 'NEW' },
  { value: '#ec4899', label: 'Hot Magenta', price: 500, swatch: '#ec4899', tag: 'NEW' },
  { value: '#3f6212', label: 'Army Olive', price: 450, swatch: '#3f6212', tag: 'NEW' },
  { value: '#7f1d1d', label: 'Oxblood', price: 500, swatch: '#7f1d1d', tag: 'NEW' },
  { value: '#0f172a', label: 'Stealth Black', price: 600, swatch: '#0f172a', tag: 'NEW' },
  { value: '#a3e635', label: 'Toxic Lime', price: 0, swatch: '#a3e635', adsToUnlock: 1, tag: 'FREE' },
];

export const CABIN_COLORS: CustomOption[] = [
  { value: '#e11d48', label: 'Signal Red', price: 0, swatch: '#e11d48' },
  { value: '#f59e0b', label: 'Caterpillar Gold', price: 0, swatch: '#f59e0b' },
  { value: '#0284c7', label: 'Alpine Blue', price: 0, swatch: '#0284c7' },
  { value: '#0f172a', label: 'Matte Midnight', price: 300, swatch: '#0f172a' },
  { value: '#16a34a', label: 'Emerald Haul', price: 250, swatch: '#16a34a' },
  { value: '#ea580c', label: 'Canyon Orange', price: 300, swatch: '#ea580c' },
  { value: '#f8fafc', label: 'Pearl White', price: 250, swatch: '#f8fafc' },
  { value: '#b91c1c', label: 'Burgundy Metallic', price: 400, swatch: '#b91c1c' },
  { value: '#eab308', label: 'Hazard Yellow', price: 350, swatch: '#eab308' },
  { value: '#475569', label: 'Titanium Grey', price: 350, swatch: '#475569' },
  { value: '#facc15', label: 'Racing Yellow', price: 350, swatch: '#facc15', tag: 'NEW' },
  { value: '#7c3aed', label: 'Ultra Violet', price: 450, swatch: '#7c3aed', tag: 'NEW' },
  { value: '#06b6d4', label: 'Electric Cyan', price: 450, swatch: '#06b6d4', tag: 'NEW' },
  { value: '#be185d', label: 'Rani Pink', price: 0, swatch: '#be185d', adsToUnlock: 1, tag: 'FREE' },
];

export const RIM_OPTIONS: CustomOption<RimStyle>[] = [
  { value: 'standard', label: 'Standard Steel', price: 0, description: 'Factory painted steel hubs' },
  { value: 'alloy', label: 'Machined Alloy', price: 350, description: 'Lightweight 5-spoke silver alloy' },
  { value: 'heavy_duty', label: 'Heavy Beadlock', price: 500, description: 'Reinforced off-road bolted rims' },
  { value: 'chrome_deep', label: 'Deep Chrome', price: 700, description: 'Mirror-finish highway deep dish' },
];

export const TYRE_OPTIONS: CustomOption<TyreStyle>[] = [
  { value: 'highway', label: 'Highway Rib', price: 0, description: 'Smooth asphalt efficiency' },
  { value: 'all_terrain', label: 'All-Terrain AT', price: 400, description: '+6% mixed terrain grip' },
  { value: 'mud_claw', label: 'Mud-Claw Lug', price: 650, description: '+12% mud & off-road traction' },
  { value: 'snow_chain', label: 'Winter Chain', price: 750, description: '+16% snow & ice grip' },
];

export const BUMPER_OPTIONS: CustomOption<BumperStyle>[] = [
  { value: 'stock', label: 'Factory Bumper', price: 0, description: 'Standard OEM front bumper' },
  { value: 'bullbar', label: 'Tubular Bullbar', price: 400, description: 'Steel grille guard, -8% crash damage' },
  { value: 'heavy_steel', label: 'Off-Road Winch', price: 650, description: 'Heavy plate bumper, -15% crash damage' },
  { value: 'chrome_guard', label: 'Chrome Highway', price: 800, description: 'Polished heavy highway guard' },
];

export const ROOF_OPTIONS: CustomOption<RoofAccessory>[] = [
  { value: 'none', label: 'Clean Roof', price: 0, description: 'Aerodynamic stock cab roof' },
  { value: 'beacon', label: 'Amber Beacon', price: 300, description: 'Rotating hazard safety beacon' },
  { value: 'lightbar', label: 'LED Lightbar', price: 550, description: 'High-output night/fog lightbar' },
  { value: 'roof_rack', label: 'Expedition Rack', price: 500, description: 'Utility steel rack with spare gear' },
  { value: 'air_horns', label: 'Twin Air Horns', price: 450, description: 'Chrome dual highway air horns' },
];

export const HEADLIGHT_OPTIONS: CustomOption<HeadlightStyle>[] = [
  { value: 'halogen', label: 'Warm Halogen', price: 0, swatch: '#fef08a', description: 'Classic warm beams' },
  { value: 'led_white', label: 'Pure White LED', price: 350, swatch: '#f8fafc', description: 'Crisp high-visibility LEDs' },
  { value: 'amber_fog', label: 'Amber Fog Lamps', price: 400, swatch: '#f59e0b', description: 'Cuts through fog & rain' },
  { value: 'xenon_blue', label: 'Ice Xenon HID', price: 600, swatch: '#7dd3fc', description: 'Long-range high-intensity beams' },
];

export const DECAL_OPTIONS: CustomOption<DecalStyle>[] = [
  { value: 'none', label: 'No Decal', price: 0, description: 'Clean solid paint' },
  { value: 'racing_stripe', label: 'Dual Stripes', price: 300, description: 'Twin highway stripes along sides' },
  { value: 'hazard_chevron', label: 'Hazard Chevrons', price: 450, description: 'Industrial safety diagonal bands' },
  { value: 'mountain_crest', label: 'Alpine Crest', price: 500, description: 'Mountain expedition graphics' },
  { value: 'fleet_gold', label: 'Grand Fleet', price: 650, description: 'Gold prestige freight livery' },
  { value: 'desi_art', label: 'Desi Truck Art', price: 900, description: 'Hand-painted folk art with "Horn OK Please"', tag: 'NEW' },
  { value: 'flame_rider', label: 'Flame Rider', price: 800, description: 'Hot-rod flames licking the cargo box', tag: 'NEW' },
  { value: 'desert_camo', label: 'Desert Camo', price: 700, description: 'Military-style sand camouflage', tag: 'NEW' },
  { value: 'rescue_check', label: 'Rescue Squad', price: 750, description: 'High-visibility emergency checkerboard', tag: 'NEW' },
  { value: 'tiger_stripe', label: 'Tiger Stripe', price: 850, description: 'Bold black tiger stripes', tag: 'NEW' },
  { value: 'carbon_fiber', label: 'Carbon Weave', price: 1100, description: 'Woven carbon-fibre wrap', tag: 'PREMIUM' },
  { value: 'neon_grid', label: 'Neon Night', price: 0, description: 'Glowing synthwave grid and sunset', adsToUnlock: 2, tag: 'AD UNLOCK' },
  { value: 'pixel_storm', label: 'Pixel Storm', price: 0, description: 'Retro arcade pixel wrap', adsToUnlock: 2, tag: 'AD UNLOCK' },
  { value: 'royal_lotus', label: 'Royal Lotus', price: 0, description: 'Gold lotus mandala on the box', adsToUnlock: 3, tag: 'AD UNLOCK' },
];

export interface UpgradeConfig {
  key: keyof TruckUpgrades;
  label: string;
  description: string;
  prices: [number, number, number, number]; // cost for L2, L3, L4, L5
}

export const UPGRADE_CONFIGS: UpgradeConfig[] = [
  {
    key: 'engine',
    label: 'Engine Power',
    description: 'Boosts torque, uphill climbing speed, and top velocity.',
    prices: [350, 700, 1200, 2000],
  },
  {
    key: 'brakes',
    label: 'Braking System',
    description: 'Shortens stopping distance on steep descents and wet/icy roads.',
    prices: [300, 600, 1050, 1750],
  },
  {
    key: 'tyres',
    label: 'Tyre Traction',
    description: 'Improves cornering grip and cuts slip in mud, snow, and gravel.',
    prices: [350, 680, 1150, 1900],
  },
  {
    key: 'suspension',
    label: 'Suspension Rig',
    description: 'Stabilizes heavy cargo, absorbs rocky bumps, and resists tipping.',
    prices: [300, 620, 1100, 1800],
  },
  {
    key: 'fuel',
    label: 'Fuel Efficiency',
    description: 'Expands tank endurance for long-haul multi-terrain deliveries.',
    prices: [250, 500, 900, 1500],
  },
];

/** Engine output in kW per point of the engine rating (a Kodiak at rating 92 makes ~350 kW). */
export const KW_PER_RATING: Record<TruckModel, number> = {
  small: 1.65,
  medium: 2.3,
  heavy: 3.8,
};

export interface EffectiveTruckStats {
  enginePower: number;
  powerKw: number;
  maxSpeedKmh: number;
  maxReverseKmh: number;
  braking: number;
  handling: number;
  grip: number;
  suspensionStability: number;
  fuelCapacityLiters: number;
  damageReduction: number;
  massKg: number;
  cargoCapacityTons: number;
}

export function getEffectiveTruckStats(
  truckId: TruckClassId,
  upgrades: TruckUpgrades,
  customisation: TruckCustomisation
): EffectiveTruckStats {
  const base = TRUCKS[truckId].baseStats;

  const engineBonus = (upgrades.engine - 1) * 7.5;
  const brakeBonus = (upgrades.brakes - 1) * 8;
  const tyreBonus = (upgrades.tyres - 1) * 7.5;
  const suspBonus = (upgrades.suspension - 1) * 9;
  const fuelMult = 1 + (upgrades.fuel - 1) * 0.22;

  const tyreStyleGrip =
    customisation.tyreStyle === 'snow_chain'
      ? 6
      : customisation.tyreStyle === 'mud_claw'
        ? 5
        : customisation.tyreStyle === 'all_terrain'
          ? 3
          : 0;

  const bumperDmgReduction =
    customisation.bumperStyle === 'heavy_steel'
      ? 0.16
      : customisation.bumperStyle === 'chrome_guard'
        ? 0.12
        : customisation.bumperStyle === 'bullbar'
          ? 0.08
          : 0;

  return {
    enginePower: Math.min(125, base.enginePower + engineBonus),
    powerKw: Math.min(125, base.enginePower + engineBonus) * KW_PER_RATING[truckModelOf(truckId)],
    maxSpeedKmh: Math.round(base.maxSpeed + (upgrades.engine - 1) * 4),
    maxReverseKmh: Math.round(13 + (upgrades.engine - 1) * 1.2),
    braking: Math.min(125, base.braking + brakeBonus),
    handling: Math.min(115, base.handling + (upgrades.suspension - 1) * 3.5),
    grip: Math.min(125, base.grip + tyreBonus + tyreStyleGrip),
    suspensionStability: 1 + suspBonus / 100,
    fuelCapacityLiters: Math.round(base.fuelTankLiters * fuelMult),
    damageReduction: bumperDmgReduction,
    massKg: base.massKg,
    cargoCapacityTons: base.cargoCapacityTons,
  };
}

/* ------------------------------------------------------------------------------------ difficulty */

export interface DifficultyProfile {
  id: Difficulty;
  label: string;
  description: string;
  /** multiplier on collision + scrape damage */
  damageMult: number;
  /** multiplier on the impact speed that counts as a fatal crash (lower = less forgiving) */
  fatalSpeedMult: number;
  /** multiplier on fuel burn */
  fuelMult: number;
  /** multiplier on timed-mission limits (lower = less time) */
  timeLimitMult: number;
  /** extra traffic vehicles on roads that already have traffic */
  extraTraffic: number;
  /** star thresholds: par time multipliers for 2 and 3 stars, and max damage % for 2 and 3 stars */
  goodTimeMult: number;
  greatTimeMult: number;
  goodDamage: number;
  greatDamage: number;
  /** multiplier on coin rewards */
  rewardMult: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    description: 'Relaxed driving: forgiving crashes and more time. Rewards x0.8',
    damageMult: 0.8,
    fatalSpeedMult: 1.15,
    fuelMult: 0.85,
    timeLimitMult: 1.15,
    extraTraffic: 0,
    goodTimeMult: 1.6,
    greatTimeMult: 1.25,
    goodDamage: 28,
    greatDamage: 12,
    rewardMult: 0.8,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    description: 'The intended challenge: tougher crashes, tighter clocks and stars',
    damageMult: 1.2,
    fatalSpeedMult: 0.92,
    fuelMult: 1.12,
    timeLimitMult: 0.92,
    extraTraffic: 1,
    goodTimeMult: 1.35,
    greatTimeMult: 1.1,
    goodDamage: 20,
    greatDamage: 7,
    rewardMult: 1,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    description: 'For pros: brutal damage, little fuel and time. Rewards x1.4',
    damageMult: 1.5,
    fatalSpeedMult: 0.82,
    fuelMult: 1.3,
    timeLimitMult: 0.84,
    extraTraffic: 2,
    goodTimeMult: 1.25,
    greatTimeMult: 1.04,
    goodDamage: 14,
    greatDamage: 4,
    rewardMult: 1.4,
  },
};
