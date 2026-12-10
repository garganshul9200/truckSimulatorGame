import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { AdService } from '../ads/AdService';

/**
 * Browser-only stand-in for AdMob full-screen ads so the reward / interstitial flows can be
 * tested with `npm run dev`. Never rendered inside the Android app (real AdMob is used there).
 */
export const MockAdOverlay: React.FC = () => {
  const ad = useSyncExternalStore(
    (cb) => AdService.subscribe(cb),
    () => AdService.mockAd
  );
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!ad) return;
    setLeft(ad.kind === 'rewarded' ? 3 : 2);
    const id = window.setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => window.clearInterval(id);
  }, [ad]);

  if (!ad) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col items-center justify-center gap-3 text-center p-6">
      <div className="text-[10px] uppercase tracking-[0.3em] text-slate-500">Test ad (browser preview)</div>
      <div className="font-display text-4xl font-bold text-white">
        {ad.kind === 'rewarded' ? 'Rewarded video' : 'Interstitial'}
      </div>
      <div className="text-sm text-slate-400">
        {left > 0 ? `Closes in ${left}s` : 'Done - close to continue'}
      </div>
      <div className="flex gap-2 mt-2">
        {ad.kind === 'rewarded' && left > 0 && (
          <button
            onClick={() => ad.resolve(false)}
            className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
          >
            Skip (no reward)
          </button>
        )}
        <button
          disabled={left > 0}
          onClick={() => ad.resolve(ad.kind === 'rewarded')}
          className="px-4 py-2 rounded-xl bg-amber-500 disabled:opacity-40 text-slate-950 text-xs font-bold flex items-center gap-1"
        >
          <X className="w-4 h-4" /> Close
        </button>
      </div>
    </div>
  );
};
