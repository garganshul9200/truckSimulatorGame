import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AdService } from '../ads/AdService';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Coins,
  Compass,
  Flag,
  Fuel,
  Gauge,
  Home,
  Lightbulb,
  Package,
  Pause,
  Play,
  RotateCcw,
  Settings,
  ShieldAlert,
  Star,
  Volume2,
} from 'lucide-react';
import { TERRAINS } from '../data/terrains';
import {
  Gear,
  HudTelemetry,
  LevelConfig,
  MissionResult,
  SettingsData,
  TruckClassId,
  TruckCustomisation,
  TruckUpgrades,
} from '../data/types';
import { GameEngine } from '../engine/GameEngine';
import { SteeringWheelControl } from './SteeringWheelControl';

interface DrivingViewProps {
  level: LevelConfig;
  truckId: TruckClassId;
  customisation: TruckCustomisation;
  upgrades: TruckUpgrades;
  settings: SettingsData;
  onMissionComplete: (result: MissionResult) => MissionResult;
  onBonusCoins: (amount: number) => void;
  missionsPlayed: number;
  onNextLevel: () => void;
  onExitToMenu: () => void;
  onOpenSettings: () => void;
  hasNextLevel: boolean;
}

const INITIAL_HUD: HudTelemetry = {
  speedKmh: 0,
  rpmRatio: 0,
  gear: 'F',
  shiftingTo: null,
  shiftWarning: null,
  fuelPct: 100,
  damagePct: 0,
  cargoPct: 100,
  distanceRemainingM: 0,
  totalDistanceM: 100,
  elapsedSec: 0,
  timeRemainingSec: null,
  checkpointsHit: 0,
  totalCheckpoints: 0,
  inParkingZone: false,
  parkingProgress: 0,
  parkingAlignmentOk: false,
  parkingDirectionHint: null,
  currentTerrain: 'plains',
  slopeDegrees: 0,
  headlightsOn: false,
  cameraMode: 'third_person',
  rollAngleDeg: 0,
  isStuckInMud: false,
  isSlipping: false,
  steerAngleNorm: 0,
  statusBanner: null,
  tipRisk: 0,
  impactFlash: 0,
  isFalling: false,
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const DrivingView: React.FC<DrivingViewProps> = ({
  level,
  truckId,
  customisation,
  upgrades,
  settings,
  onMissionComplete,
  onBonusCoins,
  missionsPlayed,
  onNextLevel,
  onExitToMenu,
  onOpenSettings,
  hasNextLevel,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [runKey, setRunKey] = useState(0);

  const [hud, setHud] = useState<HudTelemetry>({
    ...INITIAL_HUD,
    currentTerrain: level.terrain,
    distanceRemainingM: level.routeLength,
    totalDistanceM: level.routeLength,
    totalCheckpoints: level.checkpointCount,
  });
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<MissionResult | null>(null);
  const [bonusClaimed, setBonusClaimed] = useState(false);
  const [adBusy, setAdBusy] = useState(false);
  const [canRevive, setCanRevive] = useState(false);
  const rewardedAvailable = useSyncExternalStore(
    (cb) => AdService.subscribe(cb),
    () => AdService.hasRewarded
  );

  // Active pedal & button states for visual feedback
  const [gasPressed, setGasPressed] = useState(false);
  const [brakePressed, setBrakePressed] = useState(false);
  const [leftPressed, setLeftPressed] = useState(false);
  const [rightPressed, setRightPressed] = useState(false);

  // Mutable input state shared between keyboard and touch
  const keyStateRef = useRef({
    left: false,
    right: false,
    gas: false,
    brake: false,
  });
  const touchStateRef = useRef({
    wheelSteer: 0,
    btnLeft: false,
    btnRight: false,
    gas: false,
    brake: false,
  });

  const syncEngineInputs = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const k = keyStateRef.current;
    const t = touchStateRef.current;

    let steer = t.wheelSteer;
    const btnSteer = (t.btnRight || k.right ? 1 : 0) - (t.btnLeft || k.left ? 1 : 0);
    if (btnSteer !== 0) steer = btnSteer;

    const throttle = t.gas || k.gas ? 1 : 0;
    const brake = t.brake || k.brake ? 1 : 0;

    engine.setInputs({ steer, throttle, brake });
  }, []);

  // Capture the pointer so a finger that slides off the pedal (common on a phone)
  // keeps steering or throttle until it actually lifts.
  const holdControl = (
    e: React.PointerEvent,
    key: 'btnLeft' | 'btnRight' | 'gas' | 'brake',
    setHeld: (held: boolean) => void
  ) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    touchStateRef.current[key] = true;
    setHeld(true);
    syncEngineInputs();
  };
  const releaseControl = (
    e: React.PointerEvent,
    key: 'btnLeft' | 'btnRight' | 'gas' | 'brake',
    setHeld: (held: boolean) => void
  ) => {
    const el = e.currentTarget as HTMLElement;
    if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }
    touchStateRef.current[key] = false;
    setHeld(false);
    syncEngineInputs();
  };

  // Mount & run Three.js GameEngine
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    setResult(null);
    setPaused(false);
    setBonusClaimed(false);

    const engine = new GameEngine({
      container,
      level,
      truckId,
      customisation,
      upgrades,
      settings,
      onTelemetry: (t) => setHud(t),
      onComplete: (rawResult) => {
        const finalized = onMissionComplete(rawResult);
        setBonusClaimed(false);
        setCanRevive(!rawResult.success && engine.canRevive());
        setResult(finalized);
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level.id, truckId, runKey]);

  // Live settings sync (control mode, volume, sensitivity) without restarting level
  useEffect(() => {
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Pause sync
  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  // Android back button toggles the pause menu; leaving the app pauses the drive
  useEffect(() => {
    const onBack = () => {
      if (result) return;
      setPaused((p) => !p);
    };
    const onVis = () => {
      if (document.hidden && !result) setPaused(true);
    };
    window.addEventListener('tj-back', onBack);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('tj-back', onBack);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [result]);

  /** Leave the result screen; a capped interstitial may show at this natural break. */
  const leaveResult = async (action: () => void) => {
    if (adBusy) return;
    setAdBusy(true);
    try {
      await AdService.maybeShowInterstitial(missionsPlayed);
    } finally {
      setAdBusy(false);
      action();
    }
  };

  const handleDoubleCoins = async () => {
    if (!result || bonusClaimed || adBusy) return;
    setAdBusy(true);
    const ok = await AdService.showRewarded();
    setAdBusy(false);
    if (ok) {
      onBonusCoins(result.totalCoinsEarned);
      setBonusClaimed(true);
    }
  };

  const handleSecondChance = async () => {
    if (!result || adBusy) return;
    setAdBusy(true);
    const ok = await AdService.showRewarded();
    setAdBusy(false);
    if (ok && engineRef.current?.revive()) {
      keyStateRef.current = { left: false, right: false, gas: false, brake: false };
      touchStateRef.current = { ...touchStateRef.current, btnLeft: false, btnRight: false, gas: false, brake: false };
      setGasPressed(false);
      setBrakePressed(false);
      setCanRevive(false);
      setResult(null);
    }
  };

  // Keyboard driving controls for desktop playability
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (result) return;
      const code = e.code;
      if (code === 'Escape' || code === 'KeyP') {
        setPaused((p) => !p);
        return;
      }
      if (paused) return;

      if (code === 'ArrowLeft' || code === 'KeyA') {
        keyStateRef.current.left = true;
        setLeftPressed(true);
        syncEngineInputs();
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        keyStateRef.current.right = true;
        setRightPressed(true);
        syncEngineInputs();
      } else if (code === 'ArrowUp' || code === 'KeyW') {
        keyStateRef.current.gas = true;
        setGasPressed(true);
        syncEngineInputs();
      } else if (code === 'ArrowDown' || code === 'KeyS' || code === 'Space') {
        keyStateRef.current.brake = true;
        setBrakePressed(true);
        syncEngineInputs();
      } else if (code === 'Digit1' || code === 'KeyF') {
        engineRef.current?.requestGear('F');
      } else if (code === 'Digit2' || code === 'KeyN') {
        engineRef.current?.requestGear('N');
      } else if (code === 'Digit3' || code === 'KeyR') {
        engineRef.current?.requestGear('R');
      } else if (code === 'KeyC') {
        engineRef.current?.cycleCamera();
      } else if (code === 'KeyL') {
        engineRef.current?.toggleHeadlights();
      } else if (code === 'KeyH') {
        engineRef.current?.honkHorn();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'ArrowLeft' || code === 'KeyA') {
        keyStateRef.current.left = false;
        setLeftPressed(false);
        syncEngineInputs();
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        keyStateRef.current.right = false;
        setRightPressed(false);
        syncEngineInputs();
      } else if (code === 'ArrowUp' || code === 'KeyW') {
        keyStateRef.current.gas = false;
        setGasPressed(false);
        syncEngineInputs();
      } else if (code === 'ArrowDown' || code === 'KeyS' || code === 'Space') {
        keyStateRef.current.brake = false;
        setBrakePressed(false);
        syncEngineInputs();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [paused, result, syncEngineInputs]);

  const handleRestart = () => {
    setResult(null);
    setPaused(false);
    setRunKey((k) => k + 1);
  };

  const handleWheelSteer = useCallback(
    (val: number) => {
      touchStateRef.current.wheelSteer = val;
      syncEngineInputs();
    },
    [syncEngineInputs]
  );

  const terrainInfo = TERRAINS[hud.currentTerrain];
  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((1 - hud.distanceRemainingM / Math.max(1, hud.totalDistanceM)) * 100))
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950 select-none">
      {/* 3D WebGL Canvas Mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* collision flash: red vignette that fades after every impact */}
      <div
        className="pointer-events-none fixed inset-0 z-10"
        style={{
          background: `radial-gradient(ellipse at center, rgba(220,38,38,0) 42%, rgba(220,38,38,${Math.min(0.65, hud.impactFlash * 0.7)}) 100%)`,
        }}
      />
      {hud.isFalling && (
        <div className="pointer-events-none fixed inset-0 z-10 bg-gradient-to-b from-transparent via-transparent to-black/50" />
      )}

      {/* ==================== TOP TELEMETRY BAR (Compact, Unobtrusive) ==================== */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 z-20 hud-edge-top p-2 sm:p-3 flex items-start justify-between gap-2">
        {/* Left: Speedometer + Gear + Terrain Tag */}
        <div className="pointer-events-auto hud-panel rounded-xl px-3 py-2 short:px-2 short:py-1.5 flex items-center gap-3 short:gap-2 shadow-lg shrink-0">
          <div className="flex flex-col items-center leading-none">
            <span className="font-mono-hud text-2xl sm:text-3xl font-bold text-white tracking-tight">
              {hud.speedKmh}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-slate-400">KM/H</span>
            <div className="mt-1 w-12 h-1 bg-slate-800 rounded-full overflow-hidden" title="Engine RPM">
              <div
                className={`h-full ${hud.rpmRatio > 0.88 ? 'bg-red-500' : 'bg-sky-400'}`}
                style={{ width: `${Math.round(hud.rpmRatio * 100)}%` }}
              />
            </div>
          </div>

          <div className="h-8 w-px bg-white/10" />

          {/* Active Gear Pill */}
          <div className="flex flex-col items-center">
            <span
              className={`font-display text-lg font-bold w-8 h-8 rounded-lg flex items-center justify-center border ${
                hud.gear === 'F'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                  : hud.gear === 'R'
                    ? 'bg-amber-500/25 text-amber-300 border-amber-400/60'
                    : 'bg-slate-600/30 text-slate-200 border-slate-400/40'
              }`}
            >
              {hud.shiftingTo ? '·' : hud.gear}
            </span>
            <span className="text-[9px] text-slate-400 mt-0.5 uppercase">
              {hud.shiftingTo ? 'SHIFT' : 'GEAR'}
            </span>
          </div>

          {/* Fuel / Hull / Cargo Mini Bars */}
          <div className="hidden md:flex flex-col gap-1 min-w-[116px]">
            <div className="flex items-center gap-1.5 text-[10px]">
              <Fuel className="w-3 h-3 text-amber-400 shrink-0" />
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${hud.fuelPct < 20 ? 'bg-red-500' : 'bg-amber-400'}`}
                  style={{ width: `${hud.fuelPct}%` }}
                />
              </div>
              <span className="font-mono-hud text-slate-300 w-7 text-right">{hud.fuelPct}%</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${hud.damagePct > 65 ? 'bg-red-500' : 'bg-emerald-400'}`}
                  style={{ width: `${100 - hud.damagePct}%` }}
                />
              </div>
              <span className="font-mono-hud text-slate-300 w-7 text-right">
                {100 - hud.damagePct}%
              </span>
            </div>
            {level.isFragile && (
              <div className="flex items-center gap-1.5 text-[10px]">
                <Package className="w-3 h-3 text-sky-400 shrink-0" />
                <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${hud.cargoPct < 60 ? 'bg-amber-500' : 'bg-sky-400'}`}
                    style={{ width: `${hud.cargoPct}%` }}
                  />
                </div>
                <span className="font-mono-hud text-slate-300 w-7 text-right">{hud.cargoPct}%</span>
              </div>
            )}
          </div>
        </div>

        {/* Center: Mission Objective, Distance & Route Progress */}
        <div className="hud-panel rounded-xl px-3.5 py-2 short:px-2.5 short:py-1.5 flex flex-col items-center max-w-md flex-1 min-w-0">
          <div className="w-full flex items-center justify-between gap-2 text-xs">
            <span className="font-display font-bold text-amber-400 uppercase tracking-wide truncate">
              L{level.id} · {level.name}
            </span>
            <div className="flex items-center gap-2 shrink-0 font-mono-hud text-[11px]">
              <span className="flex items-center gap-1 text-sky-300">
                <Compass className="w-3.5 h-3.5" />
                {hud.distanceRemainingM}m
              </span>
              <span className="flex items-center gap-1 text-slate-300">
                <Flag className="w-3 h-3 text-amber-400" />
                {hud.checkpointsHit}/{hud.totalCheckpoints}
              </span>
              <span
                className={`flex items-center gap-1 ${
                  hud.timeRemainingSec !== null && hud.timeRemainingSec < 15
                    ? 'text-red-400 animate-pulse font-bold'
                    : 'text-slate-300'
                }`}
              >
                <Clock className="w-3 h-3" />
                {hud.timeRemainingSec !== null
                  ? formatTime(hud.timeRemainingSec)
                  : formatTime(hud.elapsedSec)}
              </span>
            </div>
          </div>

          <div className="w-full h-1.5 bg-slate-800/90 rounded-full overflow-hidden mt-1.5">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="w-full flex items-center justify-between mt-1 text-[10px] text-slate-300 short:hidden">
            <span className="truncate pr-2">
              {level.requireReversePark ? '↩ Reverse-Park Mission' : level.objective}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded bg-gradient-to-r ${terrainInfo.badgeGradient} text-white font-semibold uppercase tracking-wider shrink-0`}
            >
              {terrainInfo.shortLabel}
            </span>
          </div>
        </div>

        {/* Right: Quick Action Buttons (Camera, Headlights, Horn, Pause) */}
        <div className="pointer-events-auto grid grid-cols-2 lg:flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => engineRef.current?.cycleCamera()}
            title="Switch Camera (C)"
            className="hud-panel hover:bg-slate-800/90 active:scale-95 transition p-2.5 short:p-2 rounded-xl text-slate-200 flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4 text-sky-400" />
            <span className="hidden lg:inline text-[11px] font-semibold uppercase">
              {hud.cameraMode === 'third_person'
                ? 'Chase'
                : hud.cameraMode === 'cabin'
                  ? 'Cabin'
                  : 'Cine'}
            </span>
          </button>

          <button
            onClick={() => engineRef.current?.toggleHeadlights()}
            title="Toggle Headlights (L)"
            className={`hud-panel active:scale-95 transition p-2.5 short:p-2 rounded-xl ${
              hud.headlightsOn
                ? 'border-amber-400/70 text-amber-300 bg-amber-500/15'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Lightbulb className="w-4 h-4" />
          </button>

          <button
            onClick={() => engineRef.current?.honkHorn()}
            title="Air Horn (H)"
            className="hud-panel hover:bg-slate-800/90 active:scale-95 transition p-2.5 short:p-2 rounded-xl text-slate-200"
          >
            <Volume2 className="w-4 h-4 text-amber-400" />
          </button>

          <button
            onClick={() => setPaused(true)}
            title="Pause (Esc)"
            className="hud-panel hover:bg-slate-800/90 active:scale-95 transition p-2.5 short:p-2 rounded-xl text-white border-white/20"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Mobile Fuel/Damage Strip under Left Telemetry */}
      <div className="md:hidden pointer-events-none fixed top-[68px] hud-safe-left z-20 flex items-center gap-2 hud-panel rounded-lg px-2 py-1 text-[10px]">
        <span className="flex items-center gap-1 text-amber-300 font-mono-hud">
          <Fuel className="w-3 h-3" /> {hud.fuelPct}%
        </span>
        <span className="flex items-center gap-1 text-emerald-300 font-mono-hud">
          <ShieldAlert className="w-3 h-3" /> {100 - hud.damagePct}%
        </span>
        {level.isFragile && (
          <span className="flex items-center gap-1 text-sky-300 font-mono-hud">
            <Package className="w-3 h-3" /> {hud.cargoPct}%
          </span>
        )}
      </div>

      {/* ==================== DYNAMIC ALERTS & PARKING GUIDANCE ==================== */}
      <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 w-full max-w-md px-3">
        {hud.statusBanner && (
          <div className="hud-panel px-4 py-1.5 rounded-full border-amber-400/50 text-amber-300 font-display font-bold tracking-wider text-sm uppercase shadow-lg">
            {hud.statusBanner}
          </div>
        )}

        {hud.shiftWarning && (
          <div className="bg-rose-950/90 border border-rose-500/60 text-rose-200 px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-lg">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            {hud.shiftWarning}
          </div>
        )}

        {(hud.isSlipping || hud.isStuckInMud || hud.tipRisk > 0.75 || Math.abs(hud.slopeDegrees) >= 9) && (
          <div className="flex items-center gap-2">
            {hud.tipRisk > 0.75 && (
              <span className="bg-rose-950/90 border border-rose-400/70 text-rose-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide animate-pulse">
                ⚠ Rollover Risk — Slow Down
              </span>
            )}
            {hud.isSlipping && (
              <span className="bg-sky-950/85 border border-sky-400/50 text-sky-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide">
                ❄ Low Grip — Slippery
              </span>
            )}
            {hud.isStuckInMud && (
              <span className="bg-amber-950/85 border border-amber-500/50 text-amber-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide">
                Deep Mud — Keep Momentum
              </span>
            )}
            {Math.abs(hud.slopeDegrees) >= 9 && (
              <span className="bg-slate-900/85 border border-white/20 text-slate-200 px-2.5 py-0.5 rounded-full text-[11px] font-mono-hud">
                Slope {hud.slopeDegrees > 0 ? `+${hud.slopeDegrees}°` : `${hud.slopeDegrees}°`}
              </span>
            )}
          </div>
        )}

        {(hud.inParkingZone || hud.parkingDirectionHint) && (
          <div className="hud-panel px-4 py-2 rounded-xl border-emerald-400/50 flex flex-col items-center gap-1.5 shadow-xl">
            <span className="text-xs font-semibold text-white">
              {hud.parkingDirectionHint || 'Hold steady inside bay!'}
            </span>
            {hud.inParkingZone && (
              <div className="w-44 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.parkingAlignmentOk ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${Math.round(hud.parkingProgress * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* ==================== BOTTOM CONTROLS (LEFT: STEERING | RIGHT: GEAR + PEDALS) ==================== */}
      {!paused && !result && (
        <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 hud-edge-bottom p-3 sm:p-5 flex items-end justify-between">
          {/* LEFT SIDE: Virtual Steering Wheel OR Left/Right Steering Buttons */}
          <div className="pointer-events-auto flex items-end gap-2">
            {settings.controlMode === 'wheel' ? (
              <SteeringWheelControl
                onSteerChange={handleWheelSteer}
                externalSteerNorm={hud.steerAngleNorm}
              />
            ) : (
              <div className="flex items-center gap-2.5 pb-1">
                <button
                  onPointerDown={(e) => holdControl(e, 'btnLeft', setLeftPressed)}
                  onPointerUp={(e) => releaseControl(e, 'btnLeft', setLeftPressed)}
                  onPointerCancel={(e) => releaseControl(e, 'btnLeft', setLeftPressed)}
                  className={`touch-control w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border flex items-center justify-center transition ${
                    leftPressed
                      ? 'bg-amber-500/35 border-amber-400 text-amber-200 scale-95'
                      : 'hud-panel text-slate-100 border-white/20'
                  }`}
                  aria-label="Steer Left"
                >
                  <ChevronLeft className="w-9 h-9" />
                </button>
                <button
                  onPointerDown={(e) => holdControl(e, 'btnRight', setRightPressed)}
                  onPointerUp={(e) => releaseControl(e, 'btnRight', setRightPressed)}
                  onPointerCancel={(e) => releaseControl(e, 'btnRight', setRightPressed)}
                  className={`touch-control w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border flex items-center justify-center transition ${
                    rightPressed
                      ? 'bg-amber-500/35 border-amber-400 text-amber-200 scale-95'
                      : 'hud-panel text-slate-100 border-white/20'
                  }`}
                  aria-label="Steer Right"
                >
                  <ChevronRight className="w-9 h-9" />
                </button>
              </div>
            )}
          </div>

          {/* Subtle Desktop Keyboard Hint in bottom center */}
          <div className="hidden xl:flex items-center gap-3 hud-panel px-3 py-1 rounded-full text-[10px] text-slate-400 mb-1">
            <span>WASD / Arrows: Drive</span>
            <span>·</span>
            <span>F / N / R (1/2/3): Gears</span>
            <span>·</span>
            <span>C: Camera</span>
            <span>·</span>
            <span>L: Lights</span>
            <span>·</span>
            <span>H: Horn</span>
          </div>

          {/* RIGHT SIDE: Functional F / N / R Gear Shifter + Brake & Accelerator Pedals */}
          <div className="pointer-events-auto flex items-end gap-2.5 sm:gap-3.5">
            {/* F / N / R Shifter Column */}
            <div className="hud-panel rounded-2xl p-1.5 flex flex-col gap-1 border-white/15">
              {(['F', 'N', 'R'] as Gear[]).map((g) => {
                const active = hud.gear === g && !hud.shiftingTo;
                const pending = hud.shiftingTo === g;
                return (
                  <button
                    key={g}
                    onClick={() => engineRef.current?.requestGear(g)}
                    className={`w-10 h-9 sm:w-11 sm:h-10 rounded-xl font-display font-bold text-base transition flex items-center justify-center border ${
                      active
                        ? g === 'F'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                          : g === 'R'
                            ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.5)]'
                            : 'bg-slate-200 text-slate-950 border-white'
                        : pending
                          ? 'bg-amber-500/30 text-amber-200 border-amber-400 animate-pulse'
                          : 'bg-slate-900/75 text-slate-400 border-white/10 hover:text-white'
                    }`}
                    title={g === 'F' ? 'Forward Gear' : g === 'N' ? 'Neutral' : 'Reverse Gear'}
                  >
                    {g}
                  </button>
                );
              })}
            </div>

            {/* Brake Pedal */}
            <button
              onPointerDown={(e) => holdControl(e, 'brake', setBrakePressed)}
              onPointerUp={(e) => releaseControl(e, 'brake', setBrakePressed)}
              onPointerCancel={(e) => releaseControl(e, 'brake', setBrakePressed)}
              className={`touch-control w-16 h-24 sm:w-20 sm:h-28 rounded-2xl border-2 flex flex-col items-center justify-between py-2.5 transition ${
                brakePressed
                  ? 'bg-rose-600/75 border-rose-300 translate-y-1 scale-95 shadow-[0_0_20px_rgba(244,63,94,0.5)]'
                  : 'bg-gradient-to-b from-slate-800/90 to-slate-950/95 border-rose-500/50'
              }`}
              aria-label="Brake Pedal"
            >
              <div className="w-10 space-y-1 opacity-55">
                <div className="h-1 bg-rose-300 rounded" />
                <div className="h-1 bg-rose-300 rounded" />
                <div className="h-1 bg-rose-300 rounded" />
              </div>
              <span className="font-display font-bold text-xs tracking-wider uppercase text-rose-200">
                BRAKE
              </span>
            </button>

            {/* Accelerator Pedal */}
            <button
              onPointerDown={(e) => holdControl(e, 'gas', setGasPressed)}
              onPointerUp={(e) => releaseControl(e, 'gas', setGasPressed)}
              onPointerCancel={(e) => releaseControl(e, 'gas', setGasPressed)}
              className={`touch-control w-16 h-28 sm:w-20 sm:h-36 rounded-2xl border-2 flex flex-col items-center justify-between py-3 transition ${
                gasPressed
                  ? 'bg-emerald-500/75 border-emerald-200 translate-y-1 scale-95 shadow-[0_0_24px_rgba(16,185,129,0.55)]'
                  : 'bg-gradient-to-b from-slate-800/90 to-slate-950/95 border-emerald-500/55'
              }`}
              aria-label="Accelerator Pedal"
            >
              <div className="w-9 space-y-1.5 opacity-60">
                <div className="h-1 bg-emerald-300 rounded" />
                <div className="h-1 bg-emerald-300 rounded" />
                <div className="h-1 bg-emerald-300 rounded" />
                <div className="h-1 bg-emerald-300 rounded" />
              </div>
              <span className="font-display font-bold text-xs tracking-wider uppercase text-emerald-200">
                GAS
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== PAUSE MENU MODAL ==================== */}
      {paused && !result && (
        <div className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="cockpit-card rounded-2xl w-full max-w-sm p-6 text-center">
            <div className="inline-flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest mb-1">
              <Gauge className="w-4 h-4" /> Mission Paused
            </div>
            <h2 className="font-display text-3xl font-bold text-white mb-1">
              Level {level.id}: {level.name}
            </h2>
            <p className="text-xs text-slate-400 mb-6">{level.objective}</p>

            <div className="space-y-2.5">
              <button
                onClick={() => setPaused(false)}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-lg tracking-wide flex items-center justify-center gap-2 transition"
              >
                <Play className="w-5 h-5 fill-current" /> RESUME DRIVE
              </button>
              <button
                onClick={handleRestart}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm flex items-center justify-center gap-2 border border-white/10 transition"
              >
                <RotateCcw className="w-4 h-4" /> Restart Mission
              </button>
              <button
                onClick={onOpenSettings}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm flex items-center justify-center gap-2 border border-white/10 transition"
              >
                <Settings className="w-4 h-4" /> Controls & Settings
              </button>
              <button
                onClick={onExitToMenu}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 font-semibold text-sm flex items-center justify-center gap-2 border border-white/10 transition"
              >
                <Home className="w-4 h-4" /> Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MISSION RESULT SCREEN ==================== */}
      {result && (
        <div className="fixed inset-0 z-40 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto">
          <div className="cockpit-card rounded-2xl w-full max-w-2xl p-4 sm:p-5 border-white/15 animate-pop-in my-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              {/* left: verdict + stars + stats */}
              <div>
                <div className="text-center sm:text-left">
                  <span
                    className={`inline-block px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest mb-1 ${
                      result.success
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                    }`}
                  >
                    {result.success ? 'Delivery Complete' : 'Mission Failed'}
                  </span>
                  <h2 className="font-display text-2xl font-bold text-white leading-tight">
                    Level {level.id}: {level.name}
                  </h2>
                  {!result.success && result.failReason && (
                    <p className="text-xs text-rose-300 mt-0.5">{result.failReason}</p>
                  )}
                </div>

                <div className="flex items-center justify-center sm:justify-start gap-2 my-2.5">
                  {[1, 2, 3].map((idx) => (
                    <Star
                      key={idx}
                      style={{ transitionDelay: `${idx * 160}ms` }}
                      className={`w-9 h-9 transition-all duration-500 ${
                        idx <= result.stars
                          ? 'text-amber-400 fill-amber-400 drop-shadow-[0_0_14px_rgba(245,158,11,0.7)] scale-110'
                          : 'text-slate-700 fill-slate-800/60'
                      }`}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {[
                    { k: 'Time', v: formatTime(result.timeSec), c: 'text-white' },
                    {
                      k: 'Damage',
                      v: `${result.damagePct}%`,
                      c: result.damagePct <= 10 ? 'text-emerald-400' : 'text-amber-300',
                    },
                    { k: 'Cargo', v: `${result.cargoPct}%`, c: 'text-sky-300' },
                    { k: 'Parking', v: `${result.parkingPrecisionPct}%`, c: 'text-emerald-300' },
                  ].map((row) => (
                    <div
                      key={row.k}
                      className="bg-slate-900/80 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between"
                    >
                      <span className="text-slate-400">{row.k}</span>
                      <span className={`font-mono-hud font-bold ${row.c}`}>{row.v}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* right: rewards + actions */}
              <div className="space-y-2.5">
                {result.success ? (
                  <div className="relative bg-amber-500/10 border border-amber-400/35 rounded-xl p-3 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-amber-200">Reward</div>
                      <div className="text-[10px] text-slate-400">
                        Base {result.baseCoins} + Stars {result.starBonusCoins}
                        {result.cleanBonusCoins > 0 ? ` + Clean ${result.cleanBonusCoins}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono-hud text-xl font-bold text-amber-400">
                      <Coins className="w-5 h-5" /> +{result.totalCoinsEarned * (bonusClaimed ? 2 : 1)}
                    </div>
                    {bonusClaimed && (
                      <span className="absolute -top-2 right-3 px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-bold">
                        2x CLAIMED
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="bg-rose-500/10 border border-rose-400/30 rounded-xl p-3 text-[11px] text-rose-200">
                    Tip: {level.tips}
                  </div>
                )}

                {/* Rewarded ad offers */}
                {result.success && !bonusClaimed && result.totalCoinsEarned > 0 && rewardedAvailable && (
                  <button
                    disabled={adBusy}
                    onClick={handleDoubleCoins}
                    className="relative overflow-hidden w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 disabled:opacity-60 transition"
                  >
                    <span className="absolute inset-0 btn-shine pointer-events-none" />
                    <Clapperboard className="w-4 h-4" /> WATCH AD: 2x COINS (+{result.totalCoinsEarned})
                  </button>
                )}
                {!result.success && canRevive && rewardedAvailable && (
                  <button
                    disabled={adBusy}
                    onClick={handleSecondChance}
                    className="relative overflow-hidden w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 disabled:opacity-60 transition"
                  >
                    <span className="absolute inset-0 btn-shine pointer-events-none" />
                    <Clapperboard className="w-4 h-4" /> SECOND CHANCE: CONTINUE (AD)
                  </button>
                )}

                <div className="flex items-center gap-2">
                  <button
                    disabled={adBusy}
                    onClick={() => void leaveResult(onExitToMenu)}
                    className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm border border-white/10 transition"
                    title="Main Menu"
                  >
                    <Home className="w-4 h-4" />
                  </button>
                  <button
                    disabled={adBusy}
                    onClick={() => void leaveResult(handleRestart)}
                    className={`flex-1 py-3 rounded-xl font-semibold text-sm border flex items-center justify-center gap-2 transition ${
                      result.success
                        ? 'bg-slate-800 hover:bg-slate-700 text-white border-white/10'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-300 font-display font-bold text-base'
                    }`}
                  >
                    <RotateCcw className="w-4 h-4" /> {result.success ? 'Replay' : 'RETRY'}
                  </button>
                  {result.success && hasNextLevel && (
                    <button
                      disabled={adBusy}
                      onClick={() => void leaveResult(onNextLevel)}
                      className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base tracking-wide flex items-center justify-center gap-1.5 transition"
                    >
                      NEXT <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
