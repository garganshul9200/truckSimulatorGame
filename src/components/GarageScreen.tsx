import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Coins,
  Lock,
  Paintbrush,
  RotateCw,
  Truck,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  BODY_COLORS,
  BUMPER_OPTIONS,
  CABIN_COLORS,
  CustomOption,
  DECAL_OPTIONS,
  getEffectiveTruckStats,
  HEADLIGHT_OPTIONS,
  RIM_OPTIONS,
  ROOF_OPTIONS,
  TRUCK_LIST,
  TRUCKS,
  TYRE_OPTIONS,
  UPGRADE_CONFIGS,
} from '../data/trucks';
import {
  SaveData,
  TruckClassId,
  TruckCustomisation,
  TruckUpgrades,
} from '../data/types';
import { audioEngine } from '../engine/AudioEngine';
import { TruckShowcaseCanvas } from './TruckShowcaseCanvas';

interface GarageScreenProps {
  saveData: SaveData;
  initialTab?: 'fleet' | 'customise' | 'upgrades';
  onBack: () => void;
  onSelectTruck: (id: TruckClassId) => void;
  onBuyTruck: (id: TruckClassId, price: number) => void;
  onEquipOrBuyCustom: (
    truckId: TruckClassId,
    category: keyof TruckCustomisation,
    value: string,
    price: number
  ) => void;
  onUpgradeTruck: (truckId: TruckClassId, key: keyof TruckUpgrades, price: number) => void;
  onAdUnlock: (
    truckId: TruckClassId,
    category: keyof TruckCustomisation,
    value: string,
    adsNeeded: number
  ) => Promise<void>;
}

type GarageTab = 'fleet' | 'customise' | 'upgrades';
type CustomCategory = keyof TruckCustomisation;

const CUSTOM_CATEGORIES: Array<{
  key: CustomCategory;
  label: string;
  options: CustomOption[];
  isColor?: boolean;
}> = [
  { key: 'cabinColor', label: 'Cabin Paint', options: CABIN_COLORS, isColor: true },
  { key: 'bodyColor', label: 'Body Paint', options: BODY_COLORS, isColor: true },
  { key: 'rimStyle', label: 'Wheels & Rims', options: RIM_OPTIONS },
  { key: 'tyreStyle', label: 'Tyres', options: TYRE_OPTIONS },
  { key: 'bumperStyle', label: 'Front Bumper', options: BUMPER_OPTIONS },
  { key: 'roofAccessory', label: 'Roof Gear', options: ROOF_OPTIONS },
  { key: 'headlightStyle', label: 'Headlights', options: HEADLIGHT_OPTIONS, isColor: true },
  { key: 'decalStyle', label: 'Decals', options: DECAL_OPTIONS },
];

export const GarageScreen: React.FC<GarageScreenProps> = ({
  saveData,
  initialTab = 'fleet',
  onBack,
  onSelectTruck,
  onBuyTruck,
  onEquipOrBuyCustom,
  onUpgradeTruck,
  onAdUnlock,
}) => {
  const [adBusy, setAdBusy] = useState(false);
  const [tab, setTab] = useState<GarageTab>(initialTab);
  const [viewingTruckId, setViewingTruckId] = useState<TruckClassId>(saveData.selectedTruck);
  const [customCat, setCustomCat] = useState<CustomCategory>('cabinColor');

  const truckCfg = TRUCKS[viewingTruckId];
  const isOwned = saveData.unlockedTrucks.includes(viewingTruckId);
  const isSelected = saveData.selectedTruck === viewingTruckId;
  const currentCustom = saveData.truckCustomisations[viewingTruckId];
  const currentUpgrades = saveData.truckUpgrades[viewingTruckId];
  const stats = getEffectiveTruckStats(viewingTruckId, currentUpgrades, currentCustom);

  const activeCategoryObj =
    CUSTOM_CATEGORIES.find((c) => c.key === customCat) || CUSTOM_CATEGORIES[0];

  return (
    <div className="w-full h-full flex flex-col landscape:flex-row lg:flex-row bg-[#0b0f14] text-slate-100 overflow-hidden">
      {/* LEFT / TOP: Interactive 3D Truck Turntable */}
      <div className="relative h-60 sm:h-72 landscape:h-full landscape:w-[46%] lg:h-full lg:w-[54%] shrink-0 border-b landscape:border-b-0 landscape:border-r lg:border-b-0 lg:border-r border-white/10">
        <TruckShowcaseCanvas
          truckId={viewingTruckId}
          customisation={currentCustom}
          interactive={true}
        />

        {/* Top Bar Overlay */}
        <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
          <button
            onClick={onBack}
            className="pointer-events-auto hud-panel hover:bg-slate-800 px-3 py-2 rounded-xl text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>

          <div className="pointer-events-auto hud-panel px-3.5 py-2 rounded-xl flex items-center gap-1.5 font-mono-hud text-sm font-bold text-amber-300">
            <Coins className="w-4 h-4 text-amber-400" />
            {saveData.coins.toLocaleString()}
          </div>
        </div>

        {/* Bottom Truck Title & Live Stat Strip */}
        <div className="absolute bottom-3 left-3 right-3 short:bottom-2 short:left-2 short:right-2 z-10 pointer-events-none flex flex-col sm:flex-row landscape:flex-col sm:items-end landscape:items-start justify-between gap-2 short:gap-1.5">
          <div className="hud-panel rounded-xl px-3.5 py-2.5 short:px-2.5 short:py-1.5 max-w-xs">
            <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
              {truckCfg.subtitle}
            </div>
            <div className="font-display text-2xl short:text-lg font-bold text-white leading-tight">
              {truckCfg.name}
            </div>
            <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
              <RotateCw className="w-3 h-3" /> Drag to rotate 360°
            </div>
          </div>

          {/* Mini Performance Bars */}
          <div className="hud-panel rounded-xl p-2.5 short:p-2 grid grid-cols-2 gap-x-4 gap-y-1.5 short:gap-y-1 min-w-[200px]">
            {[
              { label: 'Engine', val: stats.enginePower, color: 'bg-amber-400' },
              { label: 'Brakes', val: stats.braking, color: 'bg-rose-400' },
              { label: 'Grip', val: stats.grip, color: 'bg-emerald-400' },
              { label: 'Handling', val: stats.handling, color: 'bg-sky-400' },
            ].map((s) => (
              <div key={s.label}>
                <div className="flex justify-between text-[10px] text-slate-300">
                  <span>{s.label}</span>
                  <span className="font-mono-hud font-bold">{Math.round(s.val)}</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden mt-0.5">
                  <div
                    className={`h-full ${s.color} transition-all duration-300`}
                    style={{ width: `${Math.min(100, (s.val / 120) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* RIGHT / BOTTOM: Garage Control Deck */}
      <div className="flex-1 flex flex-col overflow-hidden bg-[#0e141d]">
        {/* Primary Garage Mode Tabs */}
        <div className="p-3 short:p-2 border-b border-white/10 grid grid-cols-3 gap-2 shrink-0 bg-slate-950/60">
          {[
            { id: 'fleet' as GarageTab, label: 'Fleet', icon: Truck },
            { id: 'customise' as GarageTab, label: 'Customise', icon: Paintbrush },
            { id: 'upgrades' as GarageTab, label: 'Upgrades', icon: Wrench },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setTab(t.id);
                }}
                className={`py-2.5 short:py-1.5 rounded-xl font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-1.5 border transition ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-lg'
                    : 'bg-slate-900/80 text-slate-300 border-white/10 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto custom-scroll p-4 short:p-2.5 space-y-3">
          {/* ---------- FLEET SELECTION TAB ---------- */}
          {tab === 'fleet' && (
            <div className="space-y-3">
              {TRUCK_LIST.map((t) => {
                const owned = saveData.unlockedTrucks.includes(t.id);
                const selected = saveData.selectedTruck === t.id;
                const viewing = viewingTruckId === t.id;
                const canAfford = saveData.coins >= t.price;
                const levelLocked = !owned && (t.unlockLevel ?? 0) > saveData.highestUnlockedLevel;

                return (
                  <div
                    key={t.id}
                    onClick={() => setViewingTruckId(t.id)}
                    className={`rounded-2xl p-4 short:p-3 border transition cursor-pointer ${
                      viewing
                        ? 'cockpit-card border-amber-400/70'
                        : 'bg-slate-900/60 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                          {t.subtitle}
                          {t.unlockLevel ? (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40">
                              NEW
                            </span>
                          ) : null}
                        </span>
                        <h3 className="font-display text-xl short:text-lg font-bold text-white leading-tight">{t.name}</h3>
                        <p className="text-xs text-slate-400 mt-1 line-clamp-2">{t.description}</p>
                      </div>

                      {owned ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            audioEngine.playUiClick();
                            setViewingTruckId(t.id);
                            onSelectTruck(t.id);
                          }}
                          className={`shrink-0 px-3.5 py-2 rounded-xl font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1 transition ${
                            selected
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          }`}
                        >
                          {selected ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Active
                            </>
                          ) : (
                            'Select'
                          )}
                        </button>
                      ) : levelLocked ? (
                        <span className="shrink-0 px-3 py-2 rounded-xl bg-slate-800 text-slate-400 text-[11px] font-bold flex items-center gap-1 border border-white/10">
                          <Lock className="w-3.5 h-3.5" /> Reach Lv {t.unlockLevel}
                        </span>
                      ) : (
                        <button
                          disabled={!canAfford}
                          onClick={(e) => {
                            e.stopPropagation();
                            audioEngine.playCheckpoint();
                            onBuyTruck(t.id, t.price);
                            setViewingTruckId(t.id);
                          }}
                          className={`shrink-0 px-3.5 py-2 rounded-xl font-mono-hud font-bold text-xs flex items-center gap-1 transition ${
                            canAfford
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <Coins className="w-3.5 h-3.5" /> {t.price.toLocaleString()}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-2 mt-3 pt-3 short:mt-2 short:pt-2 border-t border-white/10 text-[11px] font-mono-hud text-slate-300">
                      <div>Max: {t.baseStats.maxSpeed} km/h</div>
                      <div>Power: {t.baseStats.enginePower}</div>
                      <div>Cargo: {t.baseStats.cargoCapacityTons} Tons</div>
                      <div>Tank: {t.baseStats.fuelTankLiters} L</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ---------- EXTERIOR CUSTOMISATION TAB ---------- */}
          {tab === 'customise' && (
            <div className="space-y-4">
              {!isOwned && (
                <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl p-3 text-xs text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  Unlock {truckCfg.name} in the Fleet tab to purchase and equip its customisations.
                </div>
              )}

              {/* Category Pills */}
              <div className="flex flex-wrap gap-1.5">
                {CUSTOM_CATEGORIES.map((c) => (
                  <button
                    key={c.key}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setCustomCat(c.key);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      customCat === c.key
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {/* Options Grid */}
              <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 short:gap-2">
                {activeCategoryObj.options.map((opt) => {
                  const itemKey = `${activeCategoryObj.key}:${opt.value}`;
                  const adGated = !!opt.adsToUnlock;
                  const itemOwned = (!adGated && opt.price === 0) || saveData.ownedItems.includes(itemKey);
                  const equipped = currentCustom[activeCategoryObj.key] === opt.value;
                  const canAfford = adGated || saveData.coins >= opt.price;
                  const adProgress = saveData.adUnlockProgress[itemKey] || 0;

                  return (
                    <button
                      key={opt.value}
                      disabled={!isOwned || (!itemOwned && !canAfford) || (adGated && !itemOwned && adBusy)}
                      onClick={async () => {
                        audioEngine.playUiClick();
                        if (adGated && !itemOwned) {
                          setAdBusy(true);
                          await onAdUnlock(viewingTruckId, activeCategoryObj.key, opt.value, opt.adsToUnlock!);
                          setAdBusy(false);
                          return;
                        }
                        onEquipOrBuyCustom(
                          viewingTruckId,
                          activeCategoryObj.key,
                          opt.value,
                          itemOwned ? 0 : opt.price
                        );
                      }}
                      className={`text-left p-3 short:p-2.5 rounded-xl border transition flex flex-col justify-between gap-2 short:gap-1.5 ${
                        equipped
                          ? 'bg-emerald-500/15 border-emerald-400/70'
                          : isOwned && (itemOwned || canAfford)
                            ? 'cockpit-card hover:border-amber-400/60'
                            : 'bg-slate-900/40 border-white/5 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {opt.swatch && (
                            <span
                              className="w-5 h-5 rounded-full border border-white/30 shrink-0 shadow"
                              style={{ backgroundColor: opt.swatch }}
                            />
                          )}
                          <span className="font-semibold text-xs text-white truncate">
                            {opt.label}
                          </span>
                        </div>
                        {opt.tag && !equipped && !itemOwned && (
                          <span
                            className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded ${
                              adGated
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : opt.tag === 'PREMIUM'
                                  ? 'bg-fuchsia-500/20 text-fuchsia-300'
                                  : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {opt.tag}
                          </span>
                        )}
                        {equipped && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                      </div>

                      {opt.description && (
                        <p className="text-[10px] text-slate-400 leading-snug">{opt.description}</p>
                      )}

                      <div className="text-[11px] font-mono-hud">
                        {equipped ? (
                          <span className="text-emerald-300 font-bold">Equipped</span>
                        ) : itemOwned ? (
                          <span className="text-slate-300">Owned · Equip</span>
                        ) : adGated ? (
                          <span className="text-emerald-300 font-bold flex items-center gap-1">
                            <Clapperboard className="w-3 h-3" /> Watch ad {adProgress}/{opt.adsToUnlock}
                          </span>
                        ) : (
                          <span className="text-amber-300 font-bold flex items-center gap-1">
                            <Coins className="w-3 h-3" /> {opt.price}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ---------- PERFORMANCE UPGRADES TAB ---------- */}
          {tab === 'upgrades' && (
            <div className="space-y-3">
              {!isOwned && (
                <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl p-3 text-xs text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  Unlock {truckCfg.name} first to install performance upgrades.
                </div>
              )}

              {UPGRADE_CONFIGS.map((u) => {
                const lvl = currentUpgrades[u.key];
                const isMax = lvl >= 5;
                const nextCost = isMax ? 0 : u.prices[lvl - 1];
                const canAfford = saveData.coins >= nextCost;

                return (
                  <div key={u.key} className="cockpit-card rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Zap className="w-4 h-4 text-amber-400" />
                          <h4 className="font-display font-bold text-base text-white">{u.label}</h4>
                          <span className="text-[11px] font-mono-hud px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">
                            LV {lvl}/5
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{u.description}</p>
                      </div>

                      {isMax ? (
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-xs font-bold uppercase">
                          MAXED
                        </span>
                      ) : (
                        <button
                          disabled={!isOwned || !canAfford}
                          onClick={() => {
                            audioEngine.playCheckpoint();
                            onUpgradeTruck(viewingTruckId, u.key, nextCost);
                          }}
                          className={`shrink-0 px-3 py-1.5 rounded-xl font-mono-hud font-bold text-xs flex items-center gap-1 transition ${
                            isOwned && canAfford
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <Coins className="w-3.5 h-3.5" /> {nextCost}
                        </button>
                      )}
                    </div>

                    {/* 5-segment upgrade bar */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map((step) => (
                        <div
                          key={step}
                          className={`h-2 rounded-full transition-all ${
                            step <= lvl ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.5)]' : 'bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}

              {isOwned && !isSelected && (
                <button
                  onClick={() => onSelectTruck(viewingTruckId)}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-base uppercase tracking-wider transition"
                >
                  Set {truckCfg.name} as Active Truck
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
