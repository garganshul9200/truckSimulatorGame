import React from 'react';
import { ArrowLeft, Award, Calendar, CheckCircle2, Clapperboard, Coins, Gift, Sparkles } from 'lucide-react';
import { AD_RULES } from '../ads/adConfig';
import { SaveData } from '../data/types';
import { audioEngine } from '../engine/AudioEngine';
import { CAREER_MILESTONES } from '../utils/storage';

interface RewardsScreenProps {
  saveData: SaveData;
  onClaimDaily: (amount: number, dateKey: string) => void;
  onClaimMilestone: (id: string, amount: number) => void;
  onFreeCoins: () => Promise<void>;
  onBack: () => void;
}

export const RewardsScreen: React.FC<RewardsScreenProps> = ({
  saveData,
  onClaimDaily,
  onClaimMilestone,
  onFreeCoins,
  onBack,
}) => {
  const [adBusy, setAdBusy] = React.useState(false);
  const freeUsed = saveData.freeCoinsDate === new Date().toISOString().slice(0, 10) ? saveData.freeCoinsCount : 0;
  const freeLeft = Math.max(0, AD_RULES.freeCoinsPerDay - freeUsed);
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyClaimed = saveData.lastDailyClaimDate === todayKey;
  const nextDailyReward = 250 + Math.min(6, saveData.dailyStreak) * 75;

  return (
    <div className="w-full h-full flex flex-col bg-gradient-to-br from-[#0b1017] via-[#111824] to-[#0b0f16] text-slate-100">
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 short:py-2 border-b border-white/10 bg-slate-950/70 backdrop-blur-md flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-slate-200 transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-none">
              REWARDS & MILESTONES
            </h1>
            <p className="text-xs text-slate-400 short:hidden">
              Earn bonus coins for daily check-ins and career driving achievements
            </p>
          </div>
        </div>

        <div className="hud-panel px-3.5 py-2 rounded-xl flex items-center gap-1.5 font-mono-hud text-sm font-bold text-amber-300">
          <Coins className="w-4 h-4 text-amber-400" />
          {saveData.coins.toLocaleString()}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scroll p-4 sm:p-6 short:p-3">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Daily Login Dispatch Bonus */}
          <div className="cockpit-card rounded-2xl p-5 short:p-4 border-amber-400/40 bg-gradient-to-r from-amber-500/10 via-slate-900/90 to-slate-900/95 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center shrink-0">
                <Calendar className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Daily Dispatch Bonus · Streak{' '}
                  {saveData.dailyStreak}d
                </div>
                <h2 className="font-display text-2xl font-bold text-white">
                  {dailyClaimed ? 'Today’s Bonus Claimed!' : `Claim +${nextDailyReward} Coins`}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Check in each day to increase your driver stipend for truck upgrades & paint jobs.
                </p>
              </div>
            </div>

            <button
              disabled={dailyClaimed}
              onClick={() => {
                audioEngine.playMissionComplete();
                onClaimDaily(nextDailyReward, todayKey);
              }}
              className={`shrink-0 px-5 py-3 rounded-xl font-display font-bold text-base uppercase tracking-wider flex items-center justify-center gap-2 transition ${
                dailyClaimed
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/40 cursor-default'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg'
              }`}
            >
              {dailyClaimed ? (
                <>
                  <CheckCircle2 className="w-5 h-5" /> Claimed
                </>
              ) : (
                <>
                  <Gift className="w-5 h-5" /> Claim Bonus
                </>
              )}
            </button>
          </div>

          {/* Free coins (rewarded ad) */}
          <div className="cockpit-card rounded-2xl p-4 border-emerald-400/30 bg-gradient-to-r from-emerald-500/10 via-slate-900/90 to-slate-900/95 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
                <Clapperboard className="w-6 h-6 text-emerald-300" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">
                  Free Fuel Money · {freeLeft}/{AD_RULES.freeCoinsPerDay} left today
                </div>
                <h2 className="font-display text-2xl font-bold text-white">
                  Watch a short video: +{AD_RULES.freeCoinsAmount} Coins
                </h2>
              </div>
            </div>
            <button
              disabled={freeLeft === 0 || adBusy}
              onClick={async () => {
                setAdBusy(true);
                await onFreeCoins();
                setAdBusy(false);
              }}
              className="relative overflow-hidden shrink-0 px-5 py-3 rounded-xl font-display font-bold text-base uppercase tracking-wider flex items-center justify-center gap-2 transition bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:bg-slate-800 disabled:text-slate-500"
            >
              {freeLeft > 0 && !adBusy && <span className="absolute inset-0 btn-shine pointer-events-none" />}
              <Clapperboard className="w-5 h-5" /> {freeLeft === 0 ? 'Come back tomorrow' : adBusy ? 'Loading...' : 'Watch'}
            </button>
          </div>

          {/* Career Milestones Grid */}
          <div>
            <h3 className="font-display text-xl font-bold text-white mb-3 flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-400" /> Career Milestones
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {CAREER_MILESTONES.map((m) => {
                const status = m.check(saveData);
                const claimed = saveData.claimedRewards.includes(m.id);
                const pct = Math.min(100, Math.round((status.current / status.target) * 100));

                return (
                  <div
                    key={m.id}
                    className={`cockpit-card rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                      claimed ? 'opacity-75 border-emerald-500/30' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="font-display font-bold text-lg text-white leading-tight">
                          {m.title}
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">{m.description}</p>
                      </div>
                      <span className="shrink-0 font-mono-hud text-xs font-bold text-amber-300 bg-amber-500/15 border border-amber-400/30 px-2.5 py-1 rounded-lg flex items-center gap-1">
                        <Coins className="w-3.5 h-3.5" /> +{m.rewardCoins}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono-hud text-slate-400">
                        <span>Progress</span>
                        <span>
                          {status.current} / {status.target}
                        </span>
                      </div>
                      <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            status.unlocked ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {claimed ? (
                        <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1 pt-1">
                          <CheckCircle2 className="w-4 h-4" /> Reward Collected
                        </div>
                      ) : status.unlocked ? (
                        <button
                          onClick={() => {
                            audioEngine.playMissionComplete();
                            onClaimMilestone(m.id, m.rewardCoins);
                          }}
                          className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm uppercase tracking-wider transition"
                        >
                          Claim +{m.rewardCoins} Coins
                        </button>
                      ) : (
                        <div className="text-[11px] text-slate-500 pt-1">
                          Keep driving missions to unlock
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
