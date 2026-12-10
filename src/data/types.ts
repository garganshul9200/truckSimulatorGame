export type TerrainType = 'plains' | 'mountain' | 'mud' | 'snow' | 'city' | 'desert';

export type WeatherType = 'clear' | 'rain' | 'snow' | 'fog' | 'night';

export type Gear = 'F' | 'N' | 'R';

export type ControlMode = 'wheel' | 'buttons';

export type CameraMode = 'third_person' | 'cabin' | 'cinematic';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type TruckClassId =
  | 'small_delivery'
  | 'medium_transport'
  | 'heavy_cargo'
  | 'city_sprinter'
  | 'ridge_runner'
  | 'road_king';

/** Which 3D body / physics base a truck uses. Several truck classes can share one base. */
export type TruckModel = 'small' | 'medium' | 'heavy';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type RimStyle = 'standard' | 'alloy' | 'heavy_duty' | 'chrome_deep';
export type TyreStyle = 'highway' | 'all_terrain' | 'mud_claw' | 'snow_chain';
export type BumperStyle = 'stock' | 'bullbar' | 'heavy_steel' | 'chrome_guard';
export type RoofAccessory = 'none' | 'beacon' | 'lightbar' | 'roof_rack' | 'air_horns';
export type HeadlightStyle = 'halogen' | 'led_white' | 'amber_fog' | 'xenon_blue';
export type DecalStyle =
  | 'none'
  | 'racing_stripe'
  | 'hazard_chevron'
  | 'mountain_crest'
  | 'fleet_gold'
  | 'desi_art'
  | 'flame_rider'
  | 'desert_camo'
  | 'rescue_check'
  | 'neon_grid'
  | 'tiger_stripe'
  | 'carbon_fiber'
  | 'pixel_storm'
  | 'royal_lotus';

export type MissionType =
  | 'delivery'
  | 'reverse_park'
  | 'precision_park'
  | 'fragile'
  | 'traffic'
  | 'checkpoint_haul'
  | 'trailer_manoeuvre'
  | 'multi_terrain';

export interface TruckCustomisation {
  bodyColor: string;
  cabinColor: string;
  rimStyle: RimStyle;
  tyreStyle: TyreStyle;
  bumperStyle: BumperStyle;
  roofAccessory: RoofAccessory;
  headlightStyle: HeadlightStyle;
  decalStyle: DecalStyle;
}

export interface TruckUpgrades {
  engine: number; // 1..5
  brakes: number; // 1..5
  tyres: number; // 1..5
  suspension: number; // 1..5
  fuel: number; // 1..5
}

export interface TruckConfig {
  id: TruckClassId;
  name: string;
  subtitle: string;
  description: string;
  price: number;
  /** 3D body + physics base */
  model: TruckModel;
  /** Career level that must be reached before the truck can be bought (0 = always) */
  unlockLevel?: number;
  baseStats: {
    enginePower: number; // 1-100 display, maps to physics acceleration force
    maxSpeed: number; // km/h
    braking: number; // 1-100
    handling: number; // 1-100
    grip: number; // 1-100
    cargoCapacityTons: number;
    massKg: number;
    fuelTankLiters: number;
    wheelbase: number;
    length: number;
    width: number;
    height: number;
  };
  defaultCustomisation: TruckCustomisation;
}

export interface TerrainPhysicsConfig {
  id: TerrainType;
  name: string;
  shortLabel: string;
  description: string;
  grip: number; // 0.35 (ice) to 1.0 (asphalt)
  rollingDrag: number; // higher in mud/sand
  brakingFactor: number; // 0.45 on snow/ice to 1.0 on dry asphalt
  bumpiness: number; // suspension bounce intensity
  mudSlowdown: number; // 0 to 0.5
  roadColor: string;
  roadEdgeColor: string;
  groundColor: string;
  groundSecondary: string;
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  fogDensity: number;
  accentColor: string;
  badgeGradient: string;
}

export interface WorldConfig {
  id: number;
  name: string;
  subtitle: string;
  primaryTerrain: TerrainType;
  levelIds: number[];
  accent: string;
}

export interface WaypointDef {
  x: number;
  y: number;
  z: number;
  width?: number;
  surface?: TerrainType;
  isBridge?: boolean;
  isTunnel?: boolean;
  isMudPit?: boolean;
  isIcePatch?: boolean;
  hasCliffDrop?: boolean;
}

export interface LevelConfig {
  id: number;
  worldId: number;
  name: string;
  terrain: TerrainType;
  weather: WeatherType;
  missionType: MissionType;
  objective: string;
  briefing: string;
  tips: string;
  cargoName: string;
  cargoWeightTons: number;
  isFragile: boolean;
  requireReversePark: boolean;
  hasTrailer: boolean;
  trafficCount: number;
  timeLimitSec: number | null; // null = untimed (still graded on parTime)
  parTimeSec: number;
  roadWidth: number;
  baseRewardCoins: number;
  checkpointCount: number;
  routeSeed: number;
  routeLength: number; // approximate meters
  elevationGain: number; // meters climb
  elevationDrop: number; // meters descent
  sharpness: number; // 0.1 to 1.0 turn intensity
  narrowSectionFactor: number; // 0 to 1
  bridgeAtProgress?: number; // 0..1
  tunnelAtProgress?: number; // 0..1
  mudZones?: number[]; // progress 0..1
  iceZones?: number[]; // progress 0..1
  multiTerrainSegments?: TerrainType[]; // for Level 40
  recommendedTruck: TruckClassId;
}

export interface LevelProgress {
  completed: boolean;
  stars: number; // 0..3
  bestTimeSec: number | null;
  bestDamagePct: number | null;
}

export interface SettingsData {
  controlMode: ControlMode;
  steeringSensitivity: number; // 0.5 .. 1.8
  graphicsQuality: GraphicsQuality;
  soundVolume: number; // 0..1
  musicVolume: number; // 0..1
  hapticsEnabled: boolean;
  vibrationEnabled: boolean;
  defaultCamera: CameraMode;
  cameraDistance: number; // 0.8 .. 1.4
  unlockAllMode: boolean;
  difficulty: Difficulty;
}

export interface SaveData {
  coins: number;
  selectedTruck: TruckClassId;
  unlockedTrucks: TruckClassId[];
  truckCustomisations: Record<TruckClassId, TruckCustomisation>;
  truckUpgrades: Record<TruckClassId, TruckUpgrades>;
  ownedItems: string[]; // format: "category:value"
  levelProgress: Record<number, LevelProgress>;
  highestUnlockedLevel: number;
  settings: SettingsData;
  claimedRewards: string[];
  lastDailyClaimDate: string | null;
  dailyStreak: number;
  totalDeliveries: number;
  totalDistanceKm: number;
  /** rewarded-ad views counted toward ad-unlock skins, keyed "category:value" */
  adUnlockProgress: Record<string, number>;
  /** last day (YYYY-MM-DD) and count of "free coins" rewarded ads watched */
  freeCoinsDate: string | null;
  freeCoinsCount: number;
}

export interface HudTelemetry {
  speedKmh: number;
  rpmRatio: number; // 0..1
  gear: Gear;
  shiftingTo: Gear | null;
  shiftWarning: string | null;
  fuelPct: number;
  damagePct: number;
  cargoPct: number;
  distanceRemainingM: number;
  totalDistanceM: number;
  elapsedSec: number;
  timeRemainingSec: number | null;
  checkpointsHit: number;
  totalCheckpoints: number;
  inParkingZone: boolean;
  parkingProgress: number; // 0..1 hold steady to complete
  parkingAlignmentOk: boolean;
  parkingDirectionHint: string | null;
  currentTerrain: TerrainType;
  slopeDegrees: number;
  headlightsOn: boolean;
  cameraMode: CameraMode;
  rollAngleDeg: number;
  isStuckInMud: boolean;
  isSlipping: boolean;
  steerAngleNorm: number; // -1..1
  statusBanner: string | null;
  tipRisk: number; // 0..1.4, >0.85 means the truck is about to roll over
  impactFlash: number; // 0..1 red screen flash after a collision
  isFalling: boolean;
}

export interface MissionResult {
  levelId: number;
  success: boolean;
  failReason?: string;
  stars: number;
  timeSec: number;
  damagePct: number;
  cargoPct: number;
  parkingPrecisionPct: number;
  checkpointsHit: number;
  totalCheckpoints: number;
  baseCoins: number;
  starBonusCoins: number;
  cleanBonusCoins: number;
  totalCoinsEarned: number;
  isNewBest: boolean;
}

export type ActiveScreen =
  | 'menu'
  | 'levels'
  | 'briefing'
  | 'driving'
  | 'garage'
  | 'rewards';
