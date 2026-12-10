import React from 'react';
import {
  Coins,
  Gift,
  Map,
  Paintbrush,
  Play,
  Settings,
  Star,
  Truck,
  Wrench,
} from 'lucide-react';
import { getLevelById } from '../data/levels';
import { DIFFICULTIES, TRUCK_LIST, TRUCKS } from '../data/trucks';
import { SaveData } from '../data/types';
import { audioEngine } from '../engine/AudioEngine';
import { CAREER_MILESTONES, getCompletedCount, getTotalStars } from '../utils/storage';
import { TruckShowcaseCanvas } from './TruckShowcaseCanvas';

interface MainMenuScreenProps {
  saveData: SaveData;
  onPlayNext: () => void;
  onOpenLevels: () => void;
  onOpenGarage: (tab: 'fleet' | 'customise' | 'upgrades') => void;
  onOpenRewards: () => void;
  onOpenSettings: () => void;
}

export const MainMenuScreen: React.FC<MainMenuScreenProps> = ({
  saveData,
  onPlayNext,
  onOpenLevels,
  onOpenGarage,
  onOpenRewards,
  onOpenSettings,
}) => {
  const activeTruck = TRUCKS[saveData.selectedTruck];
  const difficulty = saveData.settings.difficulty ?? 'normal';
  const totalStars = getTotalStars(saveData);
  const completedCount = getCompletedCount(saveData);
  const nextLevel = getLevelById(Math.min(40, saveData.highestUnlockedLevel));

  const todayKey = new Date().toISOString().slice(0, 10);
  const hasDaily = saveData.lastDailyClaimDate !== todayKey;
  const hasMilestone = CAREER_MILESTONES.some(
    (m) => m.check(saveData).unlocked && !saveData.claimedRewards.includes(m.id)
  );
  const hasRewardAlert = hasDaily || hasMilestone;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0f14] text-slate-100">
      {/* Live 3D Interactive Truck Backdrop */}
      <div className="absolute inset-0">
        <TruckShowcaseCanvas
          truckId={saveData.selectedTruck}
          customisation={saveData.truckCustomisations[saveData.selectedTruck]}
          interactive={true}
          cameraOffsetX={-1.15}
        />
        {/* Cinematic Left Vignette so menu buttons pop cleanly while truck shines on right */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090d14]/92 via-[#090d14]/45 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#090d14]/90 to-transparent" />
      </div>

      {/* Foreground HUD Layout */}
      <div className="relative z-10 w-full h-full flex flex-col justify-between p-4 sm:p-6 lg:p-8 short:p-3 pointer-events-none">
        {/* Top Row: Brand Title + Currency & Career Counters */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="short:hidden inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] sm:text-xs font-bold uppercase tracking-widest mb-1.5">
              <Truck className="w-3.5 h-3.5" /> 3D Off-Road & Cargo Simulator
            </div>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl short:text-4xl font-bold tracking-tight text-white leading-none drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)]">
              TRUCK JOURNEY <span className="text-amber-400">3D</span>
            </h1>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              onClick={() => {
                audioEngine.playUiClick();
                onOpenSettings();
              }}
              className={`hud-panel px-3 py-2 rounded-xl text-[11px] font-display font-bold uppercase tracking-widest ${
                difficulty === 'hard' ? 'text-rose-300' : difficulty === 'easy' ? 'text-emerald-300' : 'text-amber-300'
              }`}
              title="Difficulty"
            >
              {DIFFICULTIES[difficulty].label}
            </button>
            <div className="hud-panel px-3 py-2 rounded-xl flex items-center gap-1.5 text-xs font-mono-hud">
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              <span className="font-bold text-white">{totalStars}</span>
              <span className="text-slate-400">/120</span>
            </div>
            <div className="hud-panel px-3.5 py-2 rounded-xl flex items-center gap-1.5 text-xs font-mono-hud">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-amber-300 text-sm">
                {saveData.coins.toLocaleString()}
              </span>
            </div>
            <button
              onClick={() => {
                audioEngine.playUiClick();
                onOpenSettings();
              }}
              className="hud-panel hover:bg-slate-800/90 p-2.5 rounded-xl text-slate-200 transition"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center-Left Primary Navigation Stack */}
        <div className="pointer-events-auto w-full max-w-xs sm:max-w-sm short:max-w-[460px] space-y-2.5 short:space-y-2 my-auto py-3 short:py-1">
          {/* Primary PLAY CTA */}
          <button
            onClick={() => {
              audioEngine.init();
              audioEngine.playUiClick();
              onPlayNext();
            }}
            className="w-full py-4 short:py-2.5 px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 flex items-center justify-between shadow-[0_12px_30px_rgba(245,158,11,0.35)] active:scale-[0.99] transition animate-amber-glow"
          >
            <div className="text-left">
              <div className="font-display font-bold text-2xl tracking-wide leading-none">
                PLAY MISSION
              </div>
              <div className="text-xs font-semibold text-slate-900/80 mt-0.5">
                Level {nextLevel.id}: {nextLevel.name}
              </div>
            </div>
            <Play className="w-7 h-7 fill-current shrink-0" />
          </button>

          {/* Secondary Grid: Levels, Garage, Customise, Rewards */}
          <div className="grid grid-cols-2 short:grid-cols-4 gap-2.5 short:gap-2">
            <button
              onClick={() => {
                audioEngine.init();
                audioEngine.playUiClick();
                onOpenLevels();
              }}
              className="hud-panel hover:border-amber-400/60 p-3.5 short:p-2.5 rounded-2xl text-left transition group"
            >
              <Map className="w-5 h-5 text-emerald-400 mb-1.5 short:mb-1 group-hover:scale-110 transition" />
              <div className="font-display font-bold text-lg short:text-base text-white leading-tight">LEVELS</div>
              <div className="text-[11px] text-slate-400 font-mono-hud">
                {completedCount}/40 Cleared
              </div>
            </button>

            <button
              onClick={() => {
                audioEngine.init();
                audioEngine.playUiClick();
                onOpenGarage('fleet');
              }}
              className="hud-panel hover:border-amber-400/60 p-3.5 short:p-2.5 rounded-2xl text-left transition group"
            >
              <Wrench className="w-5 h-5 text-sky-400 mb-1.5 short:mb-1 group-hover:scale-110 transition" />
              <div className="font-display font-bold text-lg short:text-base text-white leading-tight">GARAGE</div>
              <div className="text-[11px] text-slate-400 font-mono-hud">
                {saveData.unlockedTrucks.length}/{TRUCK_LIST.length} Trucks
              </div>
            </button>

            <button
              onClick={() => {
                audioEngine.init();
                audioEngine.playUiClick();
                onOpenGarage('customise');
              }}
              className="hud-panel hover:border-amber-400/60 p-3.5 short:p-2.5 rounded-2xl text-left transition group"
            >
              <Paintbrush className="w-5 h-5 text-amber-400 mb-1.5 short:mb-1 group-hover:scale-110 transition" />
              <div className="font-display font-bold text-lg short:text-base text-white leading-tight">
                CUSTOMISE
              </div>
              <div className="text-[11px] text-slate-400">Paint, Rims & Gear</div>
            </button>

            <button
              onClick={() => {
                audioEngine.init();
                audioEngine.playUiClick();
                onOpenRewards();
              }}
              className="relative hud-panel hover:border-amber-400/60 p-3.5 short:p-2.5 rounded-2xl text-left transition group"
            >
              {hasRewardAlert && (
                <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
              )}
              {hasRewardAlert && (
                <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-amber-400" />
              )}
              <Gift className="w-5 h-5 text-rose-400 mb-1.5 short:mb-1 group-hover:scale-110 transition" />
              <div className="font-display font-bold text-lg short:text-base text-white leading-tight">REWARDS</div>
              <div className="text-[11px] text-slate-400">
                {hasRewardAlert ? 'Bonus Ready!' : 'Daily & Milestones'}
              </div>
            </button>
          </div>
        </div>

        {/* Bottom Footer: Active Vehicle Banner & Offline Status */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="text-[11px] text-slate-400 short:hidden">
            Controls:{' '}
            <span className="text-slate-200 font-semibold">
              {saveData.settings.controlMode === 'wheel' ? 'Steering Wheel' : 'L/R Buttons'}
            </span>{' '}
            · Works offline
          </div>

          <div className="hud-panel rounded-xl px-3.5 py-2 flex items-center gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">
                Active Rig
              </div>
              <div className="font-display font-bold text-base text-white leading-none">
                {activeTruck.name}
              </div>
            </div>
            <div className="text-right text-[10px] font-mono-hud text-slate-400 short:hidden">
              <div>{activeTruck.subtitle}</div>
              <div>Drag 3D Truck to Inspect</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
