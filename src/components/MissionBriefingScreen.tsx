import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Coins,
  Compass,
  Info,
  Package,
  Play,
  Truck,
  Wrench,
} from 'lucide-react';
import { TERRAINS } from '../data/terrains';
import { DIFFICULTIES, getEffectiveTruckStats, TRUCK_LIST } from '../data/trucks';
import { LevelConfig, SaveData, TruckClassId } from '../data/types';
import { TruckShowcaseCanvas } from './TruckShowcaseCanvas';

interface MissionBriefingScreenProps {
  level: LevelConfig;
  saveData: SaveData;
  onSelectTruck: (truckId: TruckClassId) => void;
  onOpenGarage: () => void;
  onStartMission: () => void;
  onBack: () => void;
}

export const MissionBriefingScreen: React.FC<MissionBriefingScreenProps> = ({
  level,
  saveData,
  onSelectTruck,
  onOpenGarage,
  onStartMission,
  onBack,
}) => {
  const terrain = TERRAINS[level.terrain];
  const diff = DIFFICULTIES[saveData.settings.difficulty ?? 'normal'];
  const selectedTruck = saveData.selectedTruck;
  const stats = getEffectiveTruckStats(
    selectedTruck,
    saveData.truckUpgrades[selectedTruck],
    saveData.truckCustomisations[selectedTruck]
  );

  return (
    <div className="relative w-full h-full flex flex-col landscape:flex-row lg:flex-row bg-[#0b0f14] overflow-hidden">
      {/* Left / Top: 3D Live Preview of Selected Truck */}
      <div className="relative h-52 sm:h-64 landscape:h-full landscape:w-[42%] lg:h-full lg:w-1/2 shrink-0 border-b landscape:border-b-0 landscape:border-r lg:border-b-0 lg:border-r border-white/10">
        <TruckShowcaseCanvas
          truckId={selectedTruck}
          customisation={saveData.truckCustomisations[selectedTruck]}
          interactive={true}
        />

        {/* Back button floating top-left */}
        <button
          onClick={onBack}
          className="absolute top-3 left-3 z-10 hud-panel px-3 py-2 rounded-xl text-slate-200 hover:bg-slate-800 flex items-center gap-1.5 text-xs font-semibold transition"
        >
          <ArrowLeft className="w-4 h-4" /> Levels
        </button>

        {/* Floating Truck Selector Pills */}
        <div className="absolute bottom-3 left-3 right-3 short:bottom-2 short:left-2 short:right-2 z-10 flex flex-col items-start gap-2">
          <div className="flex items-center gap-1.5 max-w-full overflow-x-auto custom-scroll pb-1">
            {TRUCK_LIST.map((t) => {
              const unlocked = saveData.unlockedTrucks.includes(t.id);
              const active = selectedTruck === t.id;
              return (
                <button
                  key={t.id}
                  disabled={!unlocked}
                  onClick={() => onSelectTruck(t.id)}
                  className={`shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                    active
                      ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-lg'
                      : unlocked
                      ? 'hud-panel text-slate-200 hover:border-amber-400/50'
                      : 'bg-slate-950/75 text-slate-500 border-white/5 cursor-not-allowed'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{t.name.split(' ')[0]}</span>
                  {!unlocked && <span className="text-[10px]">🔒</span>}
                </button>
              );
            })}
          </div>

          <button
            onClick={onOpenGarage}
            className="hud-panel hover:border-amber-400/60 px-3 py-1.5 rounded-xl text-xs font-semibold text-amber-300 flex items-center gap-1.5 transition"
          >
            <Wrench className="w-3.5 h-3.5" /> Customise / Upgrade
          </button>
        </div>
      </div>

      {/* Right / Bottom: Mission Dossier */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 overflow-y-auto custom-scroll p-4 sm:p-6 short:p-3 flex flex-col justify-between gap-4">
          <div className="space-y-4 short:space-y-2.5">
            {/* Header Badge */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-lg bg-gradient-to-r ${terrain.badgeGradient} text-white font-display font-bold text-xs uppercase tracking-wider`}
                >
                  {level.multiTerrainSegments ? 'Multi-Terrain Expedition' : terrain.name}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-white/10 text-slate-300 text-xs font-semibold uppercase">
                  Weather: {level.weather}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold uppercase ${
                    diff.id === 'hard'
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : diff.id === 'easy'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                  }`}
                >
                  {diff.label}
                </span>
              </div>
              <span className="font-mono-hud text-xs text-amber-400 flex items-center gap-1 font-bold">
                <Coins className="w-4 h-4" /> Base Reward:{' '}
                {Math.round(level.baseRewardCoins * diff.rewardMult)}
              </span>
            </div>

            <div>
              <div className="text-xs font-mono-hud text-amber-400 uppercase tracking-widest">
                Mission Briefing · Level {level.id} of 40
              </div>
              <h1 className="font-display text-3xl sm:text-4xl short:text-2xl font-bold text-white leading-tight">
                {level.name}
              </h1>
              <p className="text-sm short:text-xs text-slate-300 mt-1.5 short:mt-1 leading-relaxed">
                {level.briefing}
              </p>
            </div>

            {/* Spec Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="cockpit-card rounded-xl p-3 short:p-2">
                <div className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
                  <Package className="w-3 h-3 text-amber-400" /> Cargo
                </div>
                <div className="text-xs font-bold text-white mt-1 truncate">{level.cargoName}</div>
                <div className="text-[11px] font-mono-hud text-slate-400">{level.cargoWeightTons} Tons</div>
              </div>
              <div className="cockpit-card rounded-xl p-3 short:p-2">
                <div className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
                  <Compass className="w-3 h-3 text-sky-400" /> Route
                </div>
                <div className="text-xs font-bold text-white mt-1 font-mono-hud">~{level.routeLength} m</div>
                <div className="text-[11px] text-slate-400">{level.checkpointCount} Checkpoints</div>
              </div>
              <div className="cockpit-card rounded-xl p-3 short:p-2">
                <div className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-400" /> Target Time
                </div>
                <div className="text-xs font-bold text-white mt-1 font-mono-hud">{level.parTimeSec}s Par</div>
                <div className="text-[11px] text-slate-400">
                  {level.timeLimitSec
                    ? `Limit ${Math.round(level.timeLimitSec * diff.timeLimitMult)}s`
                    : 'Untimed'}
                </div>
              </div>
              <div className="cockpit-card rounded-xl p-3 short:p-2">
                <div className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
                  <Truck className="w-3 h-3 text-indigo-400" /> Vehicle
                </div>
                <div className="text-xs font-bold text-white mt-1 font-mono-hud">
                  {stats.maxSpeedKmh} km/h
                </div>
                <div className="text-[11px] text-slate-400">Cap {stats.cargoCapacityTons}t</div>
              </div>
            </div>

            {/* Special Conditions & Driver Tip */}
            <div className="space-y-2">
              {(level.requireReversePark ||
                level.isFragile ||
                level.hasTrailer ||
                level.trafficCount > 0) && (
                <div className="bg-amber-500/10 border border-amber-400/35 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-2">
                    {level.requireReversePark && (
                      <span className="font-semibold">• Reverse Parking Required (Use R Gear)</span>
                    )}
                    {level.isFragile && (
                      <span className="font-semibold">• Fragile Cargo — Avoid Bumps & Impacts</span>
                    )}
                    {level.hasTrailer && (
                      <span className="font-semibold">• Articulated Trailer Attached</span>
                    )}
                    {level.trafficCount > 0 && (
                      <span className="font-semibold">
                        • Active Traffic ({level.trafficCount + diff.extraTraffic} Vehicles)
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="bg-slate-900/80 border border-white/10 rounded-xl p-3 flex items-start gap-2.5 text-xs text-slate-300">
                <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Driver Tip:</strong> {level.tips}
                </span>
              </div>
            </div>
          </div>
        </div>
        {/* Start Mission CTA (always visible) */}
        <div className="shrink-0 p-3 pt-2 border-t border-white/10 bg-[#0b0f14]/95">
          <button
            onClick={onStartMission}
            className="w-full py-4 short:py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-display font-bold text-xl tracking-wider flex items-center justify-center gap-2.5 shadow-[0_10px_28px_rgba(245,158,11,0.35)] active:scale-[0.99] transition animate-amber-glow"
          >
            <Play className="w-6 h-6 fill-current" /> START MISSION
          </button>
        </div>
      </div>
    </div>
  );
};
