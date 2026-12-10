import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';
import { TRUCK_IDS, TRUCK_LIST, TRUCKS } from '../data/trucks';
import { SaveData, SettingsData, TruckClassId, TruckCustomisation, TruckUpgrades } from '../data/types';

const STORAGE_KEY = 'truck_journey_3d_save_v1';

/** Local dev and debug APKs can open every mission. Store release builds stay locked. */
export function testingUnlocksAllLevels(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_UNLOCK_ALL === 'true';
}

/** First-launch graphics tier from what the browser / WebView can tell us about the phone. */
function detectGraphicsQuality(): SettingsData['graphicsQuality'] {
  if (typeof navigator === 'undefined') return 'high';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (!mobile) return 'high';
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (mem <= 3 || cores <= 4) return 'low';
  return 'medium';
}

export const DEFAULT_SETTINGS: SettingsData = {
  controlMode: 'wheel',
  steeringSensitivity: 1.0,
  graphicsQuality: detectGraphicsQuality(),
  soundVolume: 0.75,
  musicVolume: 0.35,
  hapticsEnabled: true,
  vibrationEnabled: true,
  defaultCamera: 'third_person',
  cameraDistance: 1.0,
  unlockAllMode: false,
  difficulty: 'normal',
};

const defaultUpgrades = (): TruckUpgrades => ({
  engine: 1,
  brakes: 1,
  tyres: 1,
  suspension: 1,
  fuel: 1,
});

export function createDefaultSaveData(): SaveData {
  return {
    coins: 750,
    selectedTruck: 'small_delivery',
    unlockedTrucks: ['small_delivery'],
    truckCustomisations: Object.fromEntries(
      TRUCK_IDS.map((id) => [id, { ...TRUCKS[id].defaultCustomisation }])
    ) as Record<TruckClassId, TruckCustomisation>,
    truckUpgrades: Object.fromEntries(TRUCK_IDS.map((id) => [id, defaultUpgrades()])) as Record<
      TruckClassId,
      TruckUpgrades
    >,
    ownedItems: [
      ...factoryItemsFor('small_delivery'),
      'bodyColor:#f1f5f9',
      'bodyColor:#334155',
      'bodyColor:#1e293b',
      'cabinColor:#e11d48',
      'cabinColor:#f59e0b',
      'cabinColor:#0284c7',
      'rimStyle:standard',
      'tyreStyle:highway',
      'bumperStyle:stock',
      'roofAccessory:none',
      'headlightStyle:halogen',
      'decalStyle:none',
    ],
    levelProgress: {},
    highestUnlockedLevel: 1,
    settings: { ...DEFAULT_SETTINGS },
    claimedRewards: [],
    lastDailyClaimDate: null,
    dailyStreak: 0,
    totalDeliveries: 0,
    totalDistanceKm: 0,
    adUnlockProgress: {},
    freeCoinsDate: null,
    freeCoinsCount: 0,
  };
}

/** Items that come free with a truck (its factory livery) so equipping them never costs coins. */
export function factoryItemsFor(id: TruckClassId): string[] {
  const c = TRUCKS[id].defaultCustomisation;
  return (Object.keys(c) as Array<keyof TruckCustomisation>).map((k) => `${k}:${c[k]}`);
}

export function loadSaveData(): SaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSaveData();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const defaults = createDefaultSaveData();

    const mergedCustomisations = Object.fromEntries(
      TRUCK_IDS.map((id) => [
        id,
        { ...defaults.truckCustomisations[id], ...(parsed.truckCustomisations?.[id] || {}) },
      ])
    ) as Record<TruckClassId, TruckCustomisation>;

    const mergedUpgrades = Object.fromEntries(
      TRUCK_IDS.map((id) => [id, { ...defaults.truckUpgrades[id], ...(parsed.truckUpgrades?.[id] || {}) }])
    ) as Record<TruckClassId, TruckUpgrades>;

    const unlocked = (parsed.unlockedTrucks || []).filter((id) => TRUCK_IDS.includes(id));

    return {
      ...defaults,
      ...parsed,
      truckCustomisations: mergedCustomisations,
      truckUpgrades: mergedUpgrades,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
        // the level-unlock cheat only exists in dev builds
        unlockAllMode: testingUnlocksAllLevels(),
      },
      ownedItems: Array.from(
        new Set([...defaults.ownedItems, ...(unlocked.length ? unlocked : defaults.unlockedTrucks).flatMap(factoryItemsFor), ...(parsed.ownedItems || [])])
      ),
      unlockedTrucks: unlocked.length > 0 ? unlocked : defaults.unlockedTrucks,
      selectedTruck:
        parsed.selectedTruck && unlocked.includes(parsed.selectedTruck)
          ? parsed.selectedTruck
          : defaults.selectedTruck,
      adUnlockProgress: parsed.adUnlockProgress || {},
      levelProgress: parsed.levelProgress || {},
      claimedRewards: parsed.claimedRewards || [],
    };
  } catch {
    return createDefaultSaveData();
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors in restricted sandboxes
  }
}

export function getTotalStars(data: SaveData): number {
  return Object.values(data.levelProgress).reduce((sum, p) => sum + (p.stars || 0), 0);
}

export function getCompletedCount(data: SaveData): number {
  return Object.values(data.levelProgress).filter((p) => p.completed).length;
}

export interface CareerMilestone {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  check: (data: SaveData) => { current: number; target: number; unlocked: boolean };
}

export const CAREER_MILESTONES: CareerMilestone[] = [
  {
    id: 'first_haul',
    title: 'Rookie Hauler',
    description: 'Complete your very first delivery mission.',
    rewardCoins: 300,
    check: (d) => {
      const c = getCompletedCount(d);
      return { current: Math.min(c, 1), target: 1, unlocked: c >= 1 };
    },
  },
  {
    id: 'world1_clear',
    title: 'Countryside Veteran',
    description: 'Complete all 7 Countryside & Basic Driving missions.',
    rewardCoins: 650,
    check: (d) => {
      const c = [1, 2, 3, 4, 5, 6, 7].filter((id) => d.levelProgress[id]?.completed).length;
      return { current: c, target: 7, unlocked: c >= 7 };
    },
  },
  {
    id: 'stars_15',
    title: 'Precision Driver',
    description: 'Earn 15 total stars across missions.',
    rewardCoins: 750,
    check: (d) => {
      const s = getTotalStars(d);
      return { current: Math.min(s, 15), target: 15, unlocked: s >= 15 };
    },
  },
  {
    id: 'world2_clear',
    title: 'Alpine Conqueror',
    description: 'Complete all 7 Mountain Roads missions.',
    rewardCoins: 1000,
    check: (d) => {
      const c = [8, 9, 10, 11, 12, 13, 14].filter((id) => d.levelProgress[id]?.completed).length;
      return { current: c, target: 7, unlocked: c >= 7 };
    },
  },
  {
    id: 'mud_master',
    title: 'Off-Road Mudder',
    description: 'Complete all 6 Mud & Rain missions.',
    rewardCoins: 1100,
    check: (d) => {
      const c = [15, 16, 17, 18, 19, 20].filter((id) => d.levelProgress[id]?.completed).length;
      return { current: c, target: 6, unlocked: c >= 6 };
    },
  },
  {
    id: 'winter_king',
    title: 'Ice Road Legend',
    description: 'Complete all 7 Snow & Ice missions.',
    rewardCoins: 1300,
    check: (d) => {
      const c = [21, 22, 23, 24, 25, 26, 27].filter((id) => d.levelProgress[id]?.completed).length;
      return { current: c, target: 7, unlocked: c >= 7 };
    },
  },
  {
    id: 'fleet_owner',
    title: 'Fleet Commander',
    description: 'Own 3 different trucks in the Garage.',
    rewardCoins: 1500,
    check: (d) => {
      const c = d.unlockedTrucks.length;
      return { current: Math.min(c, 3), target: 3, unlocked: c >= 3 };
    },
  },
  {
    id: 'full_fleet',
    title: 'Logistics Tycoon',
    description: `Own every truck in the fleet (${TRUCK_LIST.length}).`,
    rewardCoins: 4000,
    check: (d) => {
      const c = d.unlockedTrucks.length;
      return { current: c, target: TRUCK_LIST.length, unlocked: c >= TRUCK_LIST.length };
    },
  },
  {
    id: 'stars_60',
    title: 'Star Collector',
    description: 'Earn 60 total stars across missions.',
    rewardCoins: 2200,
    check: (d) => {
      const s = getTotalStars(d);
      return { current: Math.min(s, 60), target: 60, unlocked: s >= 60 };
    },
  },
  {
    id: 'grand_delivery',
    title: 'Grand Expedition Champion',
    description: 'Complete Level 40: Final Grand Delivery.',
    rewardCoins: 3000,
    check: (d) => {
      const ok = Boolean(d.levelProgress[40]?.completed);
      return { current: ok ? 1 : 0, target: 1, unlocked: ok };
    },
  },
];

export function triggerHaptic(enabled: boolean, pattern: number | number[] = 18): void {
  if (!enabled) return;
  try {
    if (Capacitor.isNativePlatform()) {
      // native vibrator: one pulse for the summed "on" time of the pattern
      const ms = Array.isArray(pattern) ? pattern.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0) : pattern;
      void Haptics.vibrate({ duration: Math.min(400, Math.max(10, ms)) });
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported platforms
  }
}
