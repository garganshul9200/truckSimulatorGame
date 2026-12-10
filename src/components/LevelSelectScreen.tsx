import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CloudFog,
  CloudRain,
  Coins,
  Lock,
  Moon,
  Snowflake,
  Star,
  Sun,
  Truck,
} from 'lucide-react';
import { LEVELS, WORLDS } from '../data/levels';
import { TERRAINS } from '../data/terrains';
import { LevelConfig, SaveData, WeatherType } from '../data/types';
import { getTotalStars } from '../utils/storage';

interface LevelSelectScreenProps {
  saveData: SaveData;
  onSelectLevel: (level: LevelConfig) => void;
  onBack: () => void;
}

const WeatherIcon: React.FC<{ weather: WeatherType; className?: string }> = ({
  weather,
  className = 'w-3.5 h-3.5',
}) => {
  switch (weather) {
    case 'rain':
      return <CloudRain className={`${className} text-sky-300`} />;
    case 'snow':
      return <Snowflake className={`${className} text-cyan-200`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-300`} />;
    case 'night':
      return <Moon className={`${className} text-indigo-300`} />;
    default:
      return <Sun className={`${className} text-amber-300`} />;
  }
};

export const LevelSelectScreen: React.FC<LevelSelectScreenProps> = ({
  saveData,
  onSelectLevel,
  onBack,
}) => {
  // Default to the world containing the highest unlocked level
  const initialWorld =
    WORLDS.find((w) => w.levelIds.includes(saveData.highestUnlockedLevel))?.id || 1;
  const [selectedWorldId, setSelectedWorldId] = useState<number>(initialWorld);

  const world = WORLDS.find((w) => w.id === selectedWorldId) || WORLDS[0];
  const worldLevels = LEVELS.filter((l) => l.worldId === world.id);
  const totalStars = getTotalStars(saveData);

  return (
    <div className="w-full h-full flex flex-col bg-gradient-to-br from-[#0b1017] via-[#111824] to-[#0b0f16] text-slate-100">
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/70 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-slate-200 transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white leading-none">
              MISSION SELECT
            </h1>
            <p className="text-xs text-slate-400">6 Environments · 40 Handcrafted Truck Missions</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hud-panel px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-mono-hud">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
            <span className="font-bold text-white">{totalStars}</span>
            <span className="text-slate-400">/ 120</span>
          </div>
          <div className="hud-panel px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-mono-hud">
            <Coins className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-amber-300">{saveData.coins.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* World Selector Tabs */}
      <div className="px-4 sm:px-6 py-3 border-b border-white/5 overflow-x-auto custom-scroll flex items-center gap-2 shrink-0">
        {WORLDS.map((w) => {
          const active = w.id === selectedWorldId;
          const completedInWorld = w.levelIds.filter(
            (id) => saveData.levelProgress[id]?.completed
          ).length;
          const terrain = TERRAINS[w.primaryTerrain];
          return (
            <button
              key={w.id}
              onClick={() => setSelectedWorldId(w.id)}
              className={`shrink-0 px-3.5 py-2 rounded-xl border text-left transition flex items-center gap-2.5 ${
                active
                  ? 'bg-amber-500/15 border-amber-400/70 shadow-[0_0_16px_rgba(245,158,11,0.18)]'
                  : 'bg-slate-900/70 border-white/10 hover:bg-slate-800/80'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg bg-gradient-to-br ${terrain.badgeGradient} flex items-center justify-center font-display font-bold text-white text-sm shadow`}
              >
                W{w.id}
              </div>
              <div>
                <div
                  className={`font-display font-bold text-sm leading-tight ${
                    active ? 'text-amber-300' : 'text-slate-200'
                  }`}
                >
                  {w.name}
                </div>
                <div className="text-[10px] text-slate-400 font-mono-hud">
                  {completedInWorld}/{w.levelIds.length} Cleared
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* World Banner + Level Cards Grid */}
      <div className="flex-1 overflow-y-auto custom-scroll p-4 sm:p-6">
        <div className="max-w-6xl mx-auto">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                World {world.id}: {world.name}
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">{world.subtitle}</p>
            </div>
            {saveData.settings.unlockAllMode && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-semibold">
                All 40 Levels Unlocked (Test Mode Active)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {worldLevels.map((lvl) => {
              const prog = saveData.levelProgress[lvl.id];
              const isUnlocked =
                saveData.settings.unlockAllMode || lvl.id <= saveData.highestUnlockedLevel;
              const terrainCfg = TERRAINS[lvl.terrain];

              return (
                <button
                  key={lvl.id}
                  disabled={!isUnlocked}
                  onClick={() => onSelectLevel(lvl)}
                  className={`group text-left rounded-2xl overflow-hidden border transition flex flex-col ${
                    isUnlocked
                      ? 'cockpit-card hover:border-amber-400/70 hover:-translate-y-0.5 cursor-pointer'
                      : 'bg-slate-900/50 border-white/5 opacity-60 cursor-not-allowed'
                  }`}
                >
                  {/* Terrain Visual Thumbnail Header */}
                  <div
                    className={`relative h-20 w-full bg-gradient-to-br ${terrainCfg.badgeGradient} p-3 flex flex-col justify-between overflow-hidden`}
                  >
                    {/* Subtle stylized road graphic */}
                    <div className="absolute -right-6 -bottom-6 w-28 h-28 rounded-full bg-black/20 blur-xl" />
                    <div className="flex items-center justify-between relative z-10">
                      <span className="px-2 py-0.5 rounded-md bg-slate-950/60 backdrop-blur-sm font-mono-hud text-xs font-bold text-white">
                        LVL {lvl.id.toString().padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="p-1 rounded-md bg-slate-950/55">
                          <WeatherIcon weather={lvl.weather} />
                        </span>
                        {prog?.completed && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-300 drop-shadow" />
                        )}
                        {!isUnlocked && <Lock className="w-4 h-4 text-slate-200" />}
                      </div>
                    </div>

                    <div className="relative z-10 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-white/90 bg-black/30 px-2 py-0.5 rounded">
                        {lvl.multiTerrainSegments ? 'Multi-Terrain' : terrainCfg.shortLabel}
                      </span>
                      {lvl.requireReversePark && (
                        <span className="text-[10px] font-bold uppercase bg-amber-500 text-slate-950 px-1.5 py-0.5 rounded">
                          Reverse
                        </span>
                      )}
                      {lvl.hasTrailer && !lvl.requireReversePark && (
                        <span className="text-[10px] font-bold uppercase bg-sky-400 text-slate-950 px-1.5 py-0.5 rounded">
                          Trailer
                        </span>
                      )}
                      {lvl.isFragile && !lvl.requireReversePark && !lvl.hasTrailer && (
                        <span className="text-[10px] font-bold uppercase bg-rose-500 text-white px-1.5 py-0.5 rounded">
                          Fragile
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Details */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <h3 className="font-display font-bold text-base text-white group-hover:text-amber-300 transition leading-tight">
                        {lvl.name}
                      </h3>
                      <p className="text-[11px] text-slate-400 line-clamp-2 mt-1">
                        {lvl.objective}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                      {/* 3-Star Rating */}
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3].map((s) => (
                          <Star
                            key={s}
                            className={`w-4 h-4 ${
                              s <= (prog?.stars || 0)
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-slate-700'
                            }`}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-mono-hud">
                        <span className="flex items-center gap-0.5 text-slate-400">
                          <Truck className="w-3 h-3" /> {lvl.cargoWeightTons}t
                        </span>
                        <span className="flex items-center gap-0.5 text-amber-300 font-semibold">
                          <Coins className="w-3 h-3" /> {lvl.baseRewardCoins}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
