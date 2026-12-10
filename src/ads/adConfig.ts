/**
 * AdMob configuration.
 *
 * BEFORE RELEASE:
 *   1. Create the app + 3 ad units in https://admob.google.com (Banner, Interstitial, Rewarded).
 *   2. Paste the ad unit IDs below (PRODUCTION_UNITS).
 *   3. Put your AdMob *App ID* in android/app/src/main/res/values/strings.xml (admob_app_id).
 *   4. Build with test ads OFF:  VITE_ADS_TEST=false npm run android:release
 *
 * While VITE_ADS_TEST is not "false" the game uses Google's official sample units, which always fill
 * and never pay. Never click your own live ads - AdMob will suspend the account.
 */

export const USE_TEST_ADS = import.meta.env.VITE_ADS_TEST !== 'false';

/** Google's public sample ad units (safe for development). */
const TEST_UNITS = {
  banner: 'ca-app-pub-3940256099942544/9214589741', // adaptive banner
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
};

/** TODO: replace with your own AdMob ad unit IDs. */
const PRODUCTION_UNITS = {
  banner: 'ca-app-pub-XXXXXXXXXXXXXXXX/BBBBBBBBBB',
  interstitial: 'ca-app-pub-XXXXXXXXXXXXXXXX/IIIIIIIIII',
  rewarded: 'ca-app-pub-XXXXXXXXXXXXXXXX/RRRRRRRRRR',
};

export const AD_UNITS = USE_TEST_ADS ? TEST_UNITS : PRODUCTION_UNITS;

/** Frequency rules - tuned to earn without driving players away (and to stay within AdMob policy). */
export const AD_RULES = {
  /** No interstitials until the player has finished this many missions in total (good first impression). */
  interstitialAfterMissions: 3,
  /** Show at most one interstitial per this many mission results. */
  interstitialEveryNResults: 3,
  /** Minimum seconds between two interstitials. */
  interstitialMinGapSec: 120,
  /** Skip the interstitial if the player watched a rewarded ad this recently (they already "paid"). */
  rewardedGraceSec: 90,
  /** Daily cap of "free coins" rewarded ads in the Rewards screen. */
  freeCoinsPerDay: 5,
  /** Coins for one "free coins" rewarded ad. */
  freeCoinsAmount: 300,
};
