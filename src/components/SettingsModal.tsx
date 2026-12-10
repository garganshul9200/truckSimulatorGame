import React from 'react';
import {
  Camera,
  Flame,
  Gamepad2,
  ShieldCheck,
  Monitor,
  Sliders,
  Trash2,
  Unlock,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react';
import { CameraMode, ControlMode, Difficulty, GraphicsQuality, SettingsData } from '../data/types';
import { DIFFICULTIES } from '../data/trucks';
import { AdService } from '../ads/AdService';
import { APP_VERSION, PRIVACY_POLICY_URL } from '../appInfo';
import { audioEngine } from '../engine/AudioEngine';

interface SettingsModalProps {
  settings: SettingsData;
  onChange: (updated: SettingsData) => void;
  onResetProgress: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onResetProgress,
  onClose,
}) => {
  const update = <K extends keyof SettingsData>(key: K, val: SettingsData[K]) => {
    const next = { ...settings, [key]: val };
    onChange(next);
    audioEngine.setVolumes(next.soundVolume, next.musicVolume);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
      <div className="cockpit-card rounded-2xl w-full max-w-xl max-h-[94vh] flex flex-col overflow-hidden border-white/15">
        {/* Header */}
        <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-2xl font-bold text-white tracking-wide">SETTINGS</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scroll p-5 space-y-5 text-sm">
          {/* Difficulty */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-rose-400" /> Difficulty
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => {
                const prof = DIFFICULTIES[d];
                const active = (settings.difficulty ?? 'normal') === d;
                return (
                  <button
                    key={d}
                    onClick={() => update('difficulty', d)}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      active
                        ? d === 'hard'
                          ? 'bg-rose-500/20 border-rose-400 text-white'
                          : 'bg-amber-500/20 border-amber-400 text-white'
                        : 'bg-slate-900/70 border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="font-display font-bold text-sm uppercase tracking-wider">{prof.label}</div>
                    <div className="text-[10px] opacity-75 mt-0.5 leading-snug">{prof.description}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-500">Applies from the next mission you start.</p>
          </div>

          {/* Steering Control Mode */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Gamepad2 className="w-4 h-4 text-amber-400" /> Steering Control Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'wheel', label: 'Virtual Steering Wheel', sub: 'Drag & auto-center' },
                  { id: 'buttons', label: 'Left / Right Buttons', sub: 'Hold to steer smoothly' },
                ] as Array<{ id: ControlMode; label: string; sub: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => update('controlMode', m.id)}
                  className={`p-3 rounded-xl border text-left transition ${
                    settings.controlMode === m.id
                      ? 'bg-amber-500/20 border-amber-400 text-white'
                      : 'bg-slate-900/70 border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="font-semibold text-xs">{m.label}</div>
                  <div className="text-[10px] opacity-75 mt-0.5">{m.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Steering Sensitivity */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-bold uppercase tracking-wider text-slate-300">
                Steering Sensitivity
              </span>
              <span className="font-mono-hud text-amber-300">
                {Math.round(settings.steeringSensitivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.8}
              step={0.05}
              value={settings.steeringSensitivity}
              onChange={(e) => update('steeringSensitivity', parseFloat(e.target.value))}
              className="w-full accent-amber-500"
            />
          </div>

          {/* Graphics Quality */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Monitor className="w-4 h-4 text-sky-400" /> Graphics Quality (Mobile Optimised)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  onClick={() => update('graphicsQuality', q)}
                  className={`py-2.5 rounded-xl border font-display font-bold uppercase tracking-wider text-sm transition ${
                    settings.graphicsQuality === q
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-slate-900/70 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Camera Mode & Distance */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-emerald-400" /> Default Camera View
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'third_person', label: 'Third-Person' },
                  { id: 'cabin', label: 'Cabin POV' },
                  { id: 'cinematic', label: 'Cinematic' },
                ] as Array<{ id: CameraMode; label: string }>
              ).map((c) => (
                <button
                  key={c.id}
                  onClick={() => update('defaultCamera', c.id)}
                  className={`py-2 rounded-xl border text-xs font-semibold transition ${
                    settings.defaultCamera === c.id
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900/70 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="pt-1 space-y-1">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Third-Person Camera Distance</span>
                <span className="font-mono-hud text-slate-200">
                  {Math.round(settings.cameraDistance * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.8}
                max={1.4}
                step={0.05}
                value={settings.cameraDistance}
                onChange={(e) => update('cameraDistance', parseFloat(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>

          {/* Audio Sliders */}
          <div className="space-y-3 pt-1 border-t border-white/10">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Volume2 className="w-4 h-4 text-amber-400" /> Audio Levels
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Engine & Sound Effects</span>
                <span className="font-mono-hud text-slate-200">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.soundVolume}
                onChange={(e) => update('soundVolume', parseFloat(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Menu Background Music</span>
                <span className="font-mono-hud text-slate-200">
                  {Math.round(settings.musicVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.musicVolume}
                onChange={(e) => update('musicVolume', parseFloat(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          {/* Haptics, Vibration & Test Unlock */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            {[
              {
                key: 'hapticsEnabled' as const,
                label: 'Haptic Feedback (Gear Shift & Checkpoints)',
                icon: Vibrate,
              },
              {
                key: 'vibrationEnabled' as const,
                label: 'Collision Vibration Alerts',
                icon: Vibrate,
              },
              ...(import.meta.env.DEV
                ? [
                    {
                      key: 'unlockAllMode' as const,
                      label: 'DEV: Unlock All 40 Levels',
                      icon: Unlock,
                    },
                  ]
                : []),
            ].map((item) => {
              const Icon = item.icon;
              const val = settings[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between bg-slate-900/65 border border-white/10 rounded-xl px-3.5 py-2.5"
                >
                  <span className="text-xs text-slate-200 flex items-center gap-2">
                    <Icon className="w-4 h-4 text-amber-400" />
                    {item.label}
                  </span>
                  <button
                    onClick={() => update(item.key, !val)}
                    className={`w-11 h-6 rounded-full transition relative ${
                      val ? 'bg-amber-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                        val ? 'left-5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Privacy */}
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
            {AdService.isPrivacyOptionsRequired && (
              <button
                onClick={() => void AdService.openPrivacyOptions()}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Ad Privacy Choices
              </button>
            )}
            <a
              href={PRIVACY_POLICY_URL}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400" /> Privacy Policy
            </a>
          </div>

          {/* Danger Zone: Reset Local Save */}
          <div className="pt-2 border-t border-white/10 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">Version {APP_VERSION} · Progress saved on this device</span>
            <button
              onClick={onResetProgress}
              className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Trash2 className="w-3.5 h-3.5" /> Reset Save Data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
