import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { AD_RULES } from './ads/adConfig';
import { AdService } from './ads/AdService';
import { MockAdOverlay } from './components/MockAdOverlay';
import { Toast } from './components/Toast';
import { DrivingView } from './components/DrivingView';
import { GarageScreen } from './components/GarageScreen';
import { LevelSelectScreen } from './components/LevelSelectScreen';
import { MainMenuScreen } from './components/MainMenuScreen';
import { MissionBriefingScreen } from './components/MissionBriefingScreen';
import { RewardsScreen } from './components/RewardsScreen';
import { SettingsModal } from './components/SettingsModal';
import { getLevelById } from './data/levels';
import { TRUCKS } from './data/trucks';
import {
  ActiveScreen,
  LevelConfig,
  MissionResult,
  SaveData,
  SettingsData,
  TruckClassId,
  TruckCustomisation,
  TruckUpgrades,
} from './data/types';
import { audioEngine } from './engine/AudioEngine';
import { createDefaultSaveData, factoryItemsFor, loadSaveData, persistSaveData } from './utils/storage';

export function App() {
  const [saveData, setSaveData] = useState<SaveData>(() => loadSaveData());
  const [screen, setScreen] = useState<ActiveScreen>('menu');
  const [previousScreen, setPreviousScreen] = useState<ActiveScreen>('menu');
  const [garageInitialTab, setGarageInitialTab] = useState<'fleet' | 'customise' | 'upgrades'>(
    'fleet'
  );
  const [activeLevel, setActiveLevel] = useState<LevelConfig>(() =>
    getLevelById(Math.min(40, loadSaveData().highestUnlockedLevel))
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const bannerHeight = useSyncExternalStore(
    (cb) => AdService.subscribe(cb),
    () => AdService.bannerHeight
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2200);
  }, []);

  // ---- native start-up: ads + consent, splash
  useEffect(() => {
    void AdService.init();
    if (Capacitor.isNativePlatform()) {
      window.setTimeout(() => void SplashScreen.hide({ fadeOutDuration: 250 }), 150);
    }
  }, []);

  // ---- banner only on calm menu screens (never while driving or in the garage)
  useEffect(() => {
    const bannerScreens: ActiveScreen[] = ['menu', 'levels', 'rewards', 'briefing'];
    if (bannerScreens.includes(screen) && !settingsOpen) void AdService.showBanner();
    else void AdService.hideBanner();
  }, [screen, settingsOpen]);

  // ---- silence audio when the app goes to the background.
  // Android WebView keeps AudioContext suspended until a real gesture, even when
  // media playback is allowed without one — resume on the first touch or key.
  useEffect(() => {
    const onVis = () => (document.hidden ? audioEngine.suspend() : audioEngine.resume());
    const unlock = () => audioEngine.init();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // ---- Android hardware back button
  const navRef = useRef({ screen, settingsOpen, previousScreen });
  navRef.current = { screen, settingsOpen, previousScreen };
  const lastBackRef = useRef(0);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapApp.addListener('backButton', () => {
      const n = navRef.current;
      if (AdService.mockAd) return;
      if (n.settingsOpen) return setSettingsOpen(false);
      switch (n.screen) {
        case 'driving':
          window.dispatchEvent(new CustomEvent('tj-back'));
          return;
        case 'garage':
          return setScreen(n.previousScreen);
        case 'briefing':
          return setScreen('levels');
        case 'levels':
        case 'rewards':
          return setScreen('menu');
        default: {
          const now = Date.now();
          if (now - lastBackRef.current < 2000) void CapApp.exitApp();
          else {
            lastBackRef.current = now;
            showToast('Press back again to exit');
          }
        }
      }
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, [showToast]);

  // Persist save data to localStorage on every update
  useEffect(() => {
    persistSaveData(saveData);
    audioEngine.setVolumes(saveData.settings.soundVolume, saveData.settings.musicVolume);
  }, [saveData]);

  // Manage subtle ambient menu music outside driving mode
  useEffect(() => {
    if (screen === 'driving') {
      audioEngine.stopMenuMusic();
    } else {
      audioEngine.startMenuMusic();
    }
    return () => {
      if (screen === 'driving') audioEngine.stopMenuMusic();
    };
  }, [screen]);

  const handleSelectTruck = useCallback((truckId: TruckClassId) => {
    setSaveData((prev) => {
      if (!prev.unlockedTrucks.includes(truckId)) return prev;
      return { ...prev, selectedTruck: truckId };
    });
  }, []);

  const handleBuyTruck = useCallback((truckId: TruckClassId, price: number) => {
    setSaveData((prev) => {
      if (prev.unlockedTrucks.includes(truckId) || prev.coins < price) return prev;
      if ((TRUCKS[truckId].unlockLevel ?? 0) > prev.highestUnlockedLevel) return prev;
      return {
        ...prev,
        coins: prev.coins - price,
        unlockedTrucks: [...prev.unlockedTrucks, truckId],
        ownedItems: Array.from(new Set([...prev.ownedItems, ...factoryItemsFor(truckId)])),
        selectedTruck: truckId,
      };
    });
  }, []);

  const handleEquipOrBuyCustom = useCallback(
    (
      truckId: TruckClassId,
      category: keyof TruckCustomisation,
      value: string,
      price: number
    ) => {
      setSaveData((prev) => {
        if (!prev.unlockedTrucks.includes(truckId)) return prev;
        const itemKey = `${category}:${value}`;
        const alreadyOwned = price === 0 || prev.ownedItems.includes(itemKey);
        if (!alreadyOwned && prev.coins < price) return prev;

        return {
          ...prev,
          coins: alreadyOwned ? prev.coins : prev.coins - price,
          ownedItems: alreadyOwned ? prev.ownedItems : [...prev.ownedItems, itemKey],
          truckCustomisations: {
            ...prev.truckCustomisations,
            [truckId]: {
              ...prev.truckCustomisations[truckId],
              [category]: value,
            },
          },
        };
      });
    },
    []
  );

  const handleUpgradeTruck = useCallback(
    (truckId: TruckClassId, key: keyof TruckUpgrades, price: number) => {
      setSaveData((prev) => {
        if (!prev.unlockedTrucks.includes(truckId)) return prev;
        const curLvl = prev.truckUpgrades[truckId][key];
        if (curLvl >= 5 || prev.coins < price) return prev;

        return {
          ...prev,
          coins: prev.coins - price,
          truckUpgrades: {
            ...prev.truckUpgrades,
            [truckId]: {
              ...prev.truckUpgrades[truckId],
              [key]: curLvl + 1,
            },
          },
        };
      });
    },
    []
  );

  const handleMissionComplete = useCallback((result: MissionResult): MissionResult => {
    if (!result.success) return result;

    let isNewBest = false;
    setSaveData((prev) => {
      const existing = prev.levelProgress[result.levelId];
      const bestStars = Math.max(existing?.stars || 0, result.stars);
      const bestTime =
        existing?.bestTimeSec != null
          ? Math.min(existing.bestTimeSec, result.timeSec)
          : result.timeSec;
      const bestDamage =
        existing?.bestDamagePct != null
          ? Math.min(existing.bestDamagePct, result.damagePct)
          : result.damagePct;

      if (!existing || result.stars > existing.stars) {
        isNewBest = true;
      }

      const nextHighest = Math.min(40, Math.max(prev.highestUnlockedLevel, result.levelId + 1));
      const lvlCfg = getLevelById(result.levelId);

      return {
        ...prev,
        coins: prev.coins + result.totalCoinsEarned,
        highestUnlockedLevel: nextHighest,
        totalDeliveries: prev.totalDeliveries + 1,
        totalDistanceKm: +(prev.totalDistanceKm + lvlCfg.routeLength / 1000).toFixed(2),
        levelProgress: {
          ...prev.levelProgress,
          [result.levelId]: {
            completed: true,
            stars: bestStars,
            bestTimeSec: bestTime,
            bestDamagePct: bestDamage,
          },
        },
      };
    });

    return { ...result, isNewBest };
  }, []);

  const handleClaimDaily = useCallback((amount: number, dateKey: string) => {
    setSaveData((prev) => {
      if (prev.lastDailyClaimDate === dateKey) return prev;
      const y = new Date(dateKey);
      y.setDate(y.getDate() - 1);
      const consecutive = prev.lastDailyClaimDate === y.toISOString().slice(0, 10);
      return {
        ...prev,
        coins: prev.coins + amount,
        lastDailyClaimDate: dateKey,
        dailyStreak: consecutive ? prev.dailyStreak + 1 : 1,
      };
    });
  }, []);

  const handleClaimMilestone = useCallback((id: string, amount: number) => {
    setSaveData((prev) => {
      if (prev.claimedRewards.includes(id)) return prev;
      return {
        ...prev,
        coins: prev.coins + amount,
        claimedRewards: [...prev.claimedRewards, id],
      };
    });
  }, []);

  /** Extra coins from a rewarded ad (2x mission reward). */
  const handleBonusCoins = useCallback((amount: number) => {
    setSaveData((prev) => ({ ...prev, coins: prev.coins + Math.max(0, Math.round(amount)) }));
  }, []);

  /** "Free coins" rewarded ad in the Rewards screen, capped per day. */
  const handleFreeCoins = useCallback(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const used = saveData.freeCoinsDate === today ? saveData.freeCoinsCount : 0;
    if (used >= AD_RULES.freeCoinsPerDay) return;
    const ok = await AdService.showRewarded();
    if (!ok) {
      showToast('Ad not available right now - try again in a minute');
      return;
    }
    setSaveData((prev) => {
      const prevUsed = prev.freeCoinsDate === today ? prev.freeCoinsCount : 0;
      return {
        ...prev,
        coins: prev.coins + AD_RULES.freeCoinsAmount,
        freeCoinsDate: today,
        freeCoinsCount: prevUsed + 1,
      };
    });
    showToast(`+${AD_RULES.freeCoinsAmount} coins!`);
  }, [saveData.freeCoinsDate, saveData.freeCoinsCount, showToast]);

  /** Watch-ad-to-unlock cosmetics. Each rewarded view adds one step; equips when complete. */
  const handleAdUnlock = useCallback(
    async (truckId: TruckClassId, category: keyof TruckCustomisation, value: string, adsNeeded: number) => {
      const ok = await AdService.showRewarded();
      if (!ok) {
        showToast('Ad not available right now - try again in a minute');
        return;
      }
      const key = `${category}:${value}`;
      setSaveData((prev) => {
        const progress = (prev.adUnlockProgress[key] || 0) + 1;
        const done = progress >= adsNeeded;
        return {
          ...prev,
          adUnlockProgress: { ...prev.adUnlockProgress, [key]: progress },
          ownedItems: done && !prev.ownedItems.includes(key) ? [...prev.ownedItems, key] : prev.ownedItems,
          truckCustomisations: done
            ? {
                ...prev.truckCustomisations,
                [truckId]: { ...prev.truckCustomisations[truckId], [category]: value },
              }
            : prev.truckCustomisations,
        };
      });
    },
    [showToast]
  );

  const handleSettingsChange = useCallback((updated: SettingsData) => {
    setSaveData((prev) => ({
      ...prev,
      settings: updated,
    }));
  }, []);

  const handleResetProgress = useCallback(() => {
    if (window.confirm('Reset ALL progress, coins, trucks and stars? This cannot be undone.')) {
      const fresh = createDefaultSaveData();
      setSaveData(fresh);
      setActiveLevel(getLevelById(1));
      setSettingsOpen(false);
      setScreen('menu');
    }
  }, []);

  const openGarage = (tab: 'fleet' | 'customise' | 'upgrades', from: ActiveScreen) => {
    setPreviousScreen(from);
    setGarageInitialTab(tab);
    setScreen('garage');
  };

  return (
    <div
      className="w-full h-full overflow-hidden bg-[#0b0f14] safe-x box-border"
      style={{ paddingBottom: bannerHeight }}
    >
      {screen === 'menu' && (
        <MainMenuScreen
          saveData={saveData}
          onPlayNext={() => {
            const nextLvl = getLevelById(Math.min(40, saveData.highestUnlockedLevel));
            setActiveLevel(nextLvl);
            setScreen('briefing');
          }}
          onOpenLevels={() => setScreen('levels')}
          onOpenGarage={(tab) => openGarage(tab, 'menu')}
          onOpenRewards={() => setScreen('rewards')}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {screen === 'levels' && (
        <LevelSelectScreen
          saveData={saveData}
          onSelectLevel={(lvl) => {
            audioEngine.playUiClick();
            setActiveLevel(lvl);
            setScreen('briefing');
          }}
          onBack={() => setScreen('menu')}
        />
      )}

      {screen === 'briefing' && (
        <MissionBriefingScreen
          level={activeLevel}
          saveData={saveData}
          onSelectTruck={handleSelectTruck}
          onOpenGarage={() => openGarage('upgrades', 'briefing')}
          onStartMission={() => {
            audioEngine.init();
            audioEngine.playUiClick();
            setScreen('driving');
          }}
          onBack={() => setScreen('levels')}
        />
      )}

      {screen === 'driving' && (
        <DrivingView
          level={activeLevel}
          truckId={saveData.selectedTruck}
          customisation={saveData.truckCustomisations[saveData.selectedTruck]}
          upgrades={saveData.truckUpgrades[saveData.selectedTruck]}
          settings={saveData.settings}
          onMissionComplete={handleMissionComplete}
          onBonusCoins={handleBonusCoins}
          missionsPlayed={saveData.totalDeliveries}
          onNextLevel={() => {
            if (activeLevel.id < 40) {
              setActiveLevel(getLevelById(activeLevel.id + 1));
              setScreen('briefing');
            } else {
              setScreen('levels');
            }
          }}
          onExitToMenu={() => setScreen('menu')}
          onOpenSettings={() => setSettingsOpen(true)}
          hasNextLevel={activeLevel.id < 40}
        />
      )}

      {screen === 'garage' && (
        <GarageScreen
          saveData={saveData}
          initialTab={garageInitialTab}
          onBack={() => setScreen(previousScreen)}
          onSelectTruck={handleSelectTruck}
          onBuyTruck={handleBuyTruck}
          onEquipOrBuyCustom={handleEquipOrBuyCustom}
          onUpgradeTruck={handleUpgradeTruck}
          onAdUnlock={handleAdUnlock}
        />
      )}

      {screen === 'rewards' && (
        <RewardsScreen
          saveData={saveData}
          onClaimDaily={handleClaimDaily}
          onClaimMilestone={handleClaimMilestone}
          onFreeCoins={handleFreeCoins}
          onBack={() => setScreen('menu')}
        />
      )}



      <div className="rotate-overlay fixed inset-0 z-[60] bg-[#0b0f14] flex-col items-center justify-center gap-4 text-center p-8">
        <div className="text-5xl rotate-90">📱</div>
        <div className="font-display text-3xl font-bold text-white">Rotate to landscape</div>
        <p className="text-sm text-slate-400 max-w-xs">
          Truck Journey 3D is a landscape game. Turn your device sideways to drive.
        </p>
      </div>

      <MockAdOverlay />
      {toast && <Toast message={toast} />}

      {settingsOpen && (
        <SettingsModal
          settings={saveData.settings}
          onChange={handleSettingsChange}
          onResetProgress={handleResetProgress}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
